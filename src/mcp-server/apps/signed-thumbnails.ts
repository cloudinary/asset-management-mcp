/*
 * App-only tool that signs the asset gallery's thumbnail URLs for assets of
 * the `authenticated` delivery type.
 *
 * A thumbnail is the asset's delivery URL with a transformation added. For an
 * authenticated asset that URL needs a signature, and the signature needs the
 * API secret, which the app must never hold. So the server signs, and only for
 * the fixed gallery thumbnail transformation.
 */

import { createHash } from "node:crypto";
import { z } from "zod";
import type { CloudinaryAssetMgmtCore } from "../../core.js";
import { CloudConfig } from "../../hooks/cloudConfig.js";
import type { ToolDefinition } from "../tools.js";

export const SIGNED_THUMBNAILS_TOOL = "get-signed-thumbnails";

// The gallery card thumbnail size (thumbUrl(url, 300, 225, r) in the app).
const THUMB_W = 300;
const THUMB_H = 225;

// The API's own max_results limit, so one call covers any page.
const MAX_ASSETS = 500;

const assetSchema = z.object({
  public_id: z.string().min(1),
  resource_type: z.string(),
  type: z.string(),
  version: z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)])
    .optional(),
  format: z.string().regex(/^[A-Za-z0-9]+$/).optional(),
  is_audio: z.boolean().optional(),
});

type ThumbAsset = z.infer<typeof assetSchema>;

/**
 * A delivery URL signature, as documented in
 * https://cloudinary.com/documentation/delivery_url_signatures: the URL part
 * that follows the signature, then the API secret, hashed with SHA-1 (the SDK
 * default; Cloudinary accepts SHA-1 and SHA-256), URL-safe base64, first 8
 * characters.
 */
export function deliverySignature(toSign: string, apiSecret: string): string {
  return createHash("sha1").update(toSign + apiSecret).digest("base64url")
    .slice(0, 8);
}

// The public ID as Cloudinary writes it in its own URLs: the signature covers
// the path exactly as it appears there. Only / and : stay as they are.
// encodeURIComponent leaves ! ' ( ) * ~ unescaped, but Cloudinary encodes
// them, so they are encoded here too.
function encodePublicId(publicId: string): string {
  return encodeURIComponent(publicId)
    .replace(/%2F/gi, "/")
    .replace(/%3A/gi, ":")
    .replace(
      /[!'()*~]/g,
      (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
    );
}

/**
 * The URL part after the signature: transformation, version, public ID and
 * extension. Keep the transformations in step with thumbUrl in app-shared.ts.
 */
function thumbnailPath(asset: ThumbAsset): string | null {
  const size = `w_${THUMB_W},h_${THUMB_H}`;
  const format = (asset.format ?? "").toLowerCase();
  let tx: string;
  let ext = format;
  if (asset.resource_type === "video" && asset.is_audio) {
    tx = `c_scale,${size}/fl_waveform,b_transparent,co_rgb:3448c5`;
    ext = "png";
  } else if (asset.resource_type === "video") {
    tx = `c_fill,g_auto,${size},so_auto,f_jpg,q_auto`;
  } else if (asset.resource_type === "image" && format === "pdf") {
    tx = `c_fill,${size},pg_1,f_auto,q_auto`;
  } else if (asset.resource_type === "image") {
    tx = `c_fill,g_auto,${size},f_auto,q_auto`;
  } else {
    return null;
  }
  const parts = [tx];
  if (asset.version != null) parts.push(`v${asset.version}`);
  parts.push(encodePublicId(asset.public_id) + (ext ? `.${ext}` : ""));
  return parts.join("/");
}

export function signedThumbnailUrl(
  asset: ThumbAsset,
  cloudName: string,
  apiSecret: string,
): string | null {
  // Only the authenticated type is opened by a signature. Private assets and
  // access-controlled assets need other credentials.
  if (asset.type !== "authenticated") return null;
  const path = thumbnailPath(asset);
  if (!path) return null;
  const sig = deliverySignature(path, apiSecret);
  return `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/${asset.resource_type}/authenticated/s--${sig}--/${path}`;
}

/**
 * The cloud name and API secret, with the same precedence as
 * CloudinaryAuthHook: an OAuth token wins (and has no secret), then the
 * server's own credentials override the environment.
 */
async function signingCredentials(
  client: CloudinaryAssetMgmtCore,
): Promise<{ cloudName: string; apiSecret: string } | null> {
  const config = new CloudConfig();
  const source = client._options.security;
  const security = typeof source === "function" ? await source() : source;
  if (security?.oauth2) return null;
  const apiSecret = security?.cloudinaryAuth?.api_secret || config.apiSecret;
  const cloudName = client._options.cloud_name || config.cloudName;
  if (!apiSecret || !cloudName) return null;
  return { cloudName, apiSecret };
}

export const tool$getSignedThumbnails: ToolDefinition<{
  assets: z.ZodArray<typeof assetSchema>;
}> = {
  name: SIGNED_THUMBNAILS_TOOL,
  description:
    "Used by the asset gallery app only. Returns signed thumbnail URLs for assets of the authenticated delivery type, in the order given, with null for an asset it cannot sign.",
  // Same scope as the gallery's list tools, so it exists wherever they do.
  scopes: ["librarian"],
  args: {
    assets: z.array(assetSchema).min(1).max(MAX_ASSETS).describe(
      "Assets as the list or search result returned them",
    ),
  },
  annotations: {
    title: "Sign Gallery Thumbnails",
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: true,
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
    if (!creds) {
      return {
        content: [{
          type: "text",
          text:
            "Signed thumbnails need the API key and secret on this server (local mode).",
        }],
        isError: true,
      };
    }
    const { cloudName, apiSecret } = creds;
    const urls = args.assets.map((a) =>
      signedThumbnailUrl(a, cloudName, apiSecret)
    );
    return { content: [{ type: "text", text: JSON.stringify({ urls }) }] };
  },
};
