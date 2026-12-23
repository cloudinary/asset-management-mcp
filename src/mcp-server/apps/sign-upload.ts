/*
 * App-only tool behind the upload app's file picker, for local mode: it signs
 * the parameters of an upload that the app sends straight to the Cloudinary
 * Upload API.
 *
 * Why: the picker posts each file straight to the Upload API, so a file
 * never passes through the MCP server. A signed upload needs a signature
 * made with the API secret, which the app must never hold. So the app asks
 * this tool to sign, then posts the file with the parameters, the API key
 * and the signature.
 *
 * Cloudinary's hosted server has a tool with the same name and input. Its
 * result is a JSON array in the text, with the same fields per entry, but an
 * entry may have no host; the app then uploads to api.cloudinary.com. The
 * app reads both answers with one code path. This one is registered only in
 * local mode (server.extensions.ts).
 *
 * A signature covers the parameters it signs, not the endpoint, and is valid
 * for one hour from its timestamp
 * (https://cloudinary.com/documentation/authentication_signatures). So the
 * tool signs only parameters that mean nothing outside an upload: never
 * public_id, which with the timestamp alone is also a valid request to
 * delete that asset or to download it. Every signature also covers
 * use_filename=true and the file's name (filename_override), so no signature
 * is made of parameters that another API method shares, such as tags alone.
 * unique_filename is never signed: with it off, the file name would pick the
 * public ID, and an upload could replace a chosen asset.
 */

import { z } from "zod";
import { serverURLFromOptions } from "../../lib/config.js";
import type { CloudinaryAssetMgmtCore } from "../../core.js";
import type { ToolDefinition } from "../tools.js";
import { apiSignature } from "./archive-download.js";
import { signingCredentials } from "./signed-thumbnails.js";

export const SIGN_UPLOAD_TOOL = "sign-upload";

/**
 * The Upload API origins the upload app may post a file to: the default
 * region, Europe and Asia Pacific. The upload app's CSP lists them as
 * connectDomains (extensions.ts), and the app refuses any other host, which
 * the chat would block anyway.
 */
export const UPLOAD_API_ORIGINS: readonly string[] = [
  "https://api.cloudinary.com",
  "https://api-eu.cloudinary.com",
  "https://api-ap.cloudinary.com",
];

const DEFAULT_API_HOST = "api.cloudinary.com";

// The picker signs one file per call; this leaves room for a whole pick.
const MAX_UPLOADS = 20;

// The parameters the picker uses, and no others.
// Strict: anything else is refused. public_id, overwrite and unique_filename
// are left out on purpose (see above; the picker names an asset by its file
// name, Cloudinary adds random characters to it, and so an upload never
// replaces an asset). file goes in the upload itself, resource_type is part
// of the upload URL, and api_key and signature are added by this tool.
const uploadSchema = z.strictObject({
  asset_folder: z.string().optional(),
  tags: z.union([z.string(), z.array(z.string())]).optional(),
  // Always signed as true; the picker sends it, and false is refused.
  use_filename: z.literal(true).optional(),
  display_name: z.string().optional(),
  filename_override: z.string().min(1),
});

type SignableUpload = z.infer<typeof uploadSchema>;

/**
 * The parameters to sign and send, all as text: a list is joined with
 * commas and a boolean is "true" or "false", as Cloudinary signs them. An
 * empty value is left out, as the SDKs leave it out of the signature.
 * `timestamp` is the current time in seconds.
 */
export function uploadParams(
  upload: SignableUpload,
  timestamp: number,
): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(upload)) {
    if (value === undefined || value === null) continue;
    const text = Array.isArray(value) ? value.join(",") : String(value);
    if (text !== "") params[key] = text;
  }
  params["use_filename"] = "true";
  params["timestamp"] = String(timestamp);
  return params;
}

/**
 * The host of the Upload API for this server: the one the API calls use
 * (the region or custom server set on the command line), else the default.
 */
function uploadApiHost(client: CloudinaryAssetMgmtCore): string {
  try {
    return serverURLFromOptions(client._options)?.host || DEFAULT_API_HOST;
  } catch {
    return DEFAULT_API_HOST;
  }
}

const signArgs = {
  uploads: z.array(uploadSchema).min(1).max(MAX_UPLOADS).describe(
    "One entry per file to upload: the upload parameters to sign. Never file, resource_type, api_key or signature.",
  ),
};

export const tool$signUpload: ToolDefinition<typeof signArgs> = {
  name: SIGN_UPLOAD_TOOL,
  description:
    "Used by the asset upload app only. Signs the parameters of uploads that the app sends straight to the Cloudinary Upload API. "
    + "Returns one credential object per entry, in order: upload_params (send each one as a form field, unchanged, including timestamp), api_key, signature, host and cloud_name. "
    + "The upload goes to https://<host>/v1_1/<cloud_name>/auto/upload. The API secret stays on this server.",
  // Same scopes as upload-asset: what it signs adds files to the account.
  scopes: ["librarian", "builder"],
  args: signArgs,
  annotations: {
    title: "Sign Upload",
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
    // The call changes nothing, but what it signs adds files to the account.
    readOnlyHint: false,
  },
  // MCP Apps (2026-01-26): a host keeps an app-only tool out of the model's
  // tool list and lets only this server's app call it.
  _meta: { ui: { visibility: ["app"] } },
  tool: async (client, args) => {
    let creds: Awaited<ReturnType<typeof signingCredentials>>;
    try {
      creds = await signingCredentials(client);
    } catch {
      creds = null;
    }
    if (!creds || !creds.apiKey) {
      return {
        content: [{
          type: "text",
          text: "Signing an upload needs the API key and secret on this server.",
        }],
        isError: true,
      };
    }
    const { cloudName, apiKey, apiSecret } = creds;
    const host = uploadApiHost(client);
    const timestamp = Math.floor(Date.now() / 1000);
    const uploads = args.uploads.map((upload) => {
      const params = uploadParams(upload, timestamp);
      return {
        upload_params: params,
        api_key: apiKey,
        signature: apiSignature(params, apiSecret),
        host,
        cloud_name: cloudName,
      };
    });
    return { content: [{ type: "text", text: JSON.stringify({ uploads }) }] };
  },
};
