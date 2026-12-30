/*
 * App-only tool behind the gallery's Download button for several assets.
 */

import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { CloudinaryAssetMgmtCore } from "../../core.js";
import { assetsGenerateArchive } from "../../funcs/assetsGenerateArchive.js";
import { uploadDestroyAsset } from "../../funcs/uploadDestroyAsset.js";
import { serverURLFromOptions } from "../../lib/config.js";
import type { ToolDefinition } from "../tools.js";
import { signingCredentials } from "./signed-thumbnails.js";
import { tokenCloudName } from "./tool-hooks.js";

export const ARCHIVE_DOWNLOAD_TOOL = "get-archive-download";

/** Where the link is in the tool result's _meta. */
export const ARCHIVE_URL_META_KEY = "cloudinary/archiveUrl";
/** Where the public ID of a stored ZIP is in the tool result's _meta. */
export const ARCHIVE_ID_META_KEY = "cloudinary/archiveId";

// The API's limit of assets in one archive.
const MAX_ASSETS = 1000;

// A signed link stops working this long after it is made.
const LINK_TTL_SECONDS = 10 * 60;

// A longer URL takes the stored path.
export const MAX_DOWNLOAD_URL_LENGTH = 12000;

// The file name of a ZIP that is not stored.
const DOWNLOAD_NAME = "cloudinary-assets";
// The public ID prefix of a ZIP that is stored.
const STORED_PREFIX = "mcp-gallery-archive-";

const PROBE_TIMEOUT_MS = 10000;

const assetSchema = z.object({
  public_id: z.string().min(1),
  resource_type: z.enum(["image", "video", "raw"]),
  type: z.string().regex(/^[a-z0-9_]+$/),
});

type ArchiveAsset = z.infer<typeof assetSchema>;
type ApiCredentials = { cloudName: string; apiKey: string; apiSecret: string };
type Params = Record<string, string | number | string[]>;

export function fullyQualifiedIds(assets: ArchiveAsset[]): string[] {
  return assets.map((a) => `${a.resource_type}/${a.type}/${a.public_id}`);
}

/** Signs API parameters: https://cloudinary.com/documentation/authentication_signatures */
export function apiSignature(params: Params, apiSecret: string): string {
  const toSign = Object.keys(params).sort().map((k) => {
    const v = params[k];
    const text = Array.isArray(v) ? v.join(",") : String(v);
    return `${k}=${text.replace(/&/g, "%26")}`;
  }).join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

function signedApiUrl(
  apiBase: string,
  path: string,
  params: Params,
  creds: ApiCredentials,
): string {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) v.forEach((item) => query.append(`${k}[]`, item));
    else query.append(k, String(v));
  }
  query.append("signature", apiSignature(params, creds.apiSecret));
  query.append("api_key", creds.apiKey);
  const base = apiBase.replace(/\/+$/, "");
  return `${base}/v1_1/${encodeURIComponent(creds.cloudName)}/${path}?${query}`;
}

/** A link that builds the ZIP when it is opened and stores nothing. */
export function signedArchiveDownloadUrl(
  assets: ArchiveAsset[],
  creds: ApiCredentials,
  apiBase: string,
  now: number,
): string {
  return signedApiUrl(apiBase, "all/generate_archive", {
    mode: "download",
    target_format: "zip",
    target_public_id: DOWNLOAD_NAME,
    fully_qualified_public_ids: fullyQualifiedIds(assets),
    timestamp: now,
    expires_at: now + LINK_TTL_SECONDS,
  }, creds);
}

/** A link that downloads a stored raw file through the API. */
export function signedStoredDownloadUrl(
  publicId: string,
  creds: ApiCredentials,
  apiBase: string,
  now: number,
  type: StoredType = "upload",
): string {
  return signedApiUrl(apiBase, "raw/download", {
    public_id: publicId,
    type,
    // Download it, do not show it in the browser.
    attachment: "true",
    timestamp: now,
    expires_at: now + LINK_TTL_SECONDS,
  }, creds);
}

type StoredType = "upload" | "authenticated";

/** How long a stored ZIP stays in the account. */
export const STORED_TTL_MS = 5 * 60 * 1000;

/** Deletes a stored ZIP. Never throws: a failed delete leaves the file. */
export async function deleteStoredArchive(
  client: CloudinaryAssetMgmtCore,
  publicId: string,
  type: StoredType | "private",
): Promise<boolean> {
  try {
    const result = await uploadDestroyAsset(client, "raw", {
      public_id: publicId,
      type,
      invalidate: true,
    });
    return result.ok;
  } catch {
    return false;
  }
}

// The stored ZIPs that wait for their delete, by account and public ID.
const waiting = new Map<string, {
  client: CloudinaryAssetMgmtCore;
  type: StoredType;
  timer: ReturnType<typeof setTimeout>;
  restarted: boolean;
}>();

// The key of a stored ZIP: its account and public ID.
async function waitingKey(
  client: CloudinaryAssetMgmtCore,
  publicId: string,
): Promise<string> {
  const account = (await tokenCloudName(client))
    ?? client._options.cloud_name ?? "";
  return `${account}\n${publicId}`;
}

function deleteStoredArchiveLater(
  client: CloudinaryAssetMgmtCore,
  key: string,
  publicId: string,
  type: StoredType,
  restarted = false,
): void {
  const before = waiting.get(key);
  if (before) clearTimeout(before.timer);
  const timer = setTimeout(() => {
    waiting.delete(key);
    void deleteStoredArchive(client, publicId, type);
  }, STORED_TTL_MS);
  // unref: a pending delete never keeps the server running.
  timer.unref();
  waiting.set(key, { client, type, timer, restarted });
}

/** The download of a stored ZIP has started: its delete waits the full time again, once, so a ZIP lives ten minutes at most. */
export async function restartStoredArchiveTimer(
  caller: CloudinaryAssetMgmtCore,
  publicId: string,
): Promise<boolean> {
  const key = await waitingKey(caller, publicId);
  const entry = waiting.get(key);
  if (!entry || entry.restarted) return false;
  deleteStoredArchiveLater(entry.client, key, publicId, entry.type, true);
  return true;
}

// The host a stored ZIP is delivered from.
function isCloudinaryHost(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "cloudinary.com" || host.endsWith(".cloudinary.com");
  } catch {
    return false;
  }
}

/** An asset whose delivery needs a signature or a token. */
export function isRestrictedType(type: string): boolean {
  return type === "authenticated" || type === "private";
}

/** Whether the delivery URL of a stored ZIP answers. null when the check itself could not run. */
async function isDelivered(
  url: string,
  signal: AbortSignal | undefined,
): Promise<boolean | null> {
  try {
    const timeout = AbortSignal.timeout(PROBE_TIMEOUT_MS);
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    // A redirect says nothing about the ZIP itself: the check did not run.
    if (res.status >= 300 && res.status < 400) return null;
    return res.ok;
  } catch {
    return null;
  }
}

type ArchiveStatus = "download" | "stored" | "blocked" | "restricted";

// The content is all the model could ever see: no link in it, and no public ID of a stored ZIP.
function answer(
  status: ArchiveStatus,
  url: string | null,
  storedPublicId?: string,
) {
  const meta = {
    ...(url ? { [ARCHIVE_URL_META_KEY]: url } : {}),
    ...(storedPublicId ? { [ARCHIVE_ID_META_KEY]: storedPublicId } : {}),
  };
  return {
    content: [{ type: "text" as const, text: JSON.stringify({ status }) }],
    ...(Object.keys(meta).length ? { _meta: meta } : {}),
  };
}

function failure(text: string) {
  return { content: [{ type: "text" as const, text }], isError: true };
}

const archiveArgs = {
  assets: z.array(assetSchema).min(1).max(MAX_ASSETS).optional().describe(
    "Assets as the list or search result returned them",
  ),
  download_started: z.string().max(200).optional().describe(
    "The archive ID of an earlier answer, sent alone when its link was opened",
  ),
};

export const tool$getArchiveDownload: ToolDefinition<typeof archiveArgs> = {
  name: ARCHIVE_DOWNLOAD_TOOL,
  description:
    "Used by the asset gallery app only. Prepares a ZIP download of the selected assets. When the server cannot sign a download link, it stores the ZIP in the account as a raw asset and deletes it five minutes after the download starts.",
  // Same scope as generate-archive.
  scopes: ["librarian"],
  args: archiveArgs,
  annotations: {
    title: "Prepare Gallery Download",
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
    // It can store a ZIP in the account, and deletes only that ZIP.
    readOnlyHint: false,
  },
  // MCP Apps (2026-01-26): a host keeps an app-only tool out of the model's tool list and lets only this server's app call it.
  _meta: { ui: { visibility: ["app"] } },
  tool: async (client, args, ctx) => {
    if (args.download_started !== undefined) {
      await restartStoredArchiveTimer(client, args.download_started);
      return { content: [{ type: "text" as const, text: JSON.stringify({ status: "noted" }) }] };
    }
    const assets = args.assets;
    if (!assets) return failure("No assets to download.");

    let creds: ApiCredentials | null;
    try {
      const found = await signingCredentials(client);
      creds = found && found.apiKey ? found : null;
    } catch {
      creds = null;
    }
    const apiBase = serverURLFromOptions(client._options)?.toString() ??
      "https://api.cloudinary.com";
    const now = () => Math.floor(Date.now() / 1000);

    if (creds) {
      const url = signedArchiveDownloadUrl(assets, creds, apiBase, now());
      if (url.length <= MAX_DOWNLOAD_URL_LENGTH) return answer("download", url);
    }

    const restricted = assets.some((a) => isRestrictedType(a.type));
    // Without the secret the ZIP has a public URL, so restricted assets are left out.
    if (restricted && !creds) return answer("restricted", null);
    // With the secret the ZIP is always behind a signed link.
    const storedType: StoredType = creds ? "authenticated" : "upload";
    const targetId = STORED_PREFIX + randomUUID();

    const [result] = await assetsGenerateArchive(client, "all", {
      mode: "create",
      target_format: "zip",
      target_public_id: targetId,
      type: storedType,
      fully_qualified_public_ids: fullyQualifiedIds(assets),
    }, { fetchOptions: { signal: ctx.signal } }).$inspect();
    if (!result.ok) return failure(result.error.message);
    const response = result.value;
    const text = await response.text();
    if (!response.ok) return failure(text);

    let publicId = "";
    let deliveryUrl = "";
    let answeredType = "";
    try {
      const stored = JSON.parse(text);
      if (typeof stored?.public_id === "string") publicId = stored.public_id;
      if (typeof stored?.secure_url === "string") deliveryUrl = stored.secure_url;
      if (typeof stored?.type === "string") answeredType = stored.type;
    } catch { /* handled below */ }
    // The answer must name the ZIP this call asked for: only that ID is ever deleted.
    if (!publicId.startsWith(targetId)) {
      return failure("The archive was created, but the answer does not name it.");
    }
    // From here on the ZIP exists, so every way out deletes it, now or later.
    if (answeredType && answeredType !== storedType) {
      if (
        answeredType === "upload" || answeredType === "authenticated"
        || answeredType === "private"
      ) {
        await deleteStoredArchive(client, publicId, answeredType);
      }
      return failure("The archive could not be stored safely.");
    }

    const key = await waitingKey(client, publicId);
    if (creds) {
      // The signed link is built here, so the answer's URL is not used.
      deleteStoredArchiveLater(client, key, publicId, storedType);
      return answer(
        "stored",
        signedStoredDownloadUrl(publicId, creds, apiBase, now(), storedType),
        publicId,
      );
    }
    // The URL is requested by this server and handed to the user, so it must be on a Cloudinary host.
    if (!deliveryUrl.startsWith("https://") || !isCloudinaryHost(deliveryUrl)) {
      await deleteStoredArchive(client, publicId, storedType);
      return failure("The archive was created, but the answer has no URL.");
    }
    // Only a clear refusal counts as blocked.
    const delivered = await isDelivered(deliveryUrl, ctx.signal);
    if (delivered === false) {
      // Nobody can download it: it goes now.
      await deleteStoredArchive(client, publicId, storedType);
      return answer("blocked", null);
    }
    deleteStoredArchiveLater(client, key, publicId, storedType);
    return answer("stored", deliveryUrl, publicId);
  },
};
