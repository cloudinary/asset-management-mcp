/*
 * App-only tool behind the gallery's Download button for several assets.
 */

import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { CloudinaryAssetMgmtCore } from "../../core.js";
import { assetsGenerateArchive } from "../../funcs/assetsGenerateArchive.js";
import { uploadDestroyAsset } from "../../funcs/uploadDestroyAsset.js";
import { apiBaseOf } from "../apiBase.js";
import type { ConsoleLogger } from "../console-logger.js";
import type { ToolDefinition } from "../tools.js";
import { signingCredentials } from "./signed-thumbnails.js";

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
  return `${apiBase}/v1_1/${encodeURIComponent(creds.cloudName)}/${path}?${query}`;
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

/** A link that downloads a stored ZIP through the API. */
export function signedStoredDownloadUrl(
  publicId: string,
  creds: ApiCredentials,
  apiBase: string,
  now: number,
): string {
  return signedApiUrl(apiBase, "raw/download", {
    public_id: publicId,
    type: STORED_TYPE,
    // Download it, do not show it in the browser.
    attachment: "true",
    timestamp: now,
    expires_at: now + LINK_TTL_SECONDS,
  }, creds);
}

// Nobody can open a stored ZIP without a signed link.
const STORED_TYPE = "authenticated";

/** How long a stored ZIP stays in the account. */
export const STORED_TTL_MS = 5 * 60 * 1000;
/** How long after a delete that did not work the second and last one runs. */
export const DELETE_RETRY_MS = 60 * 1000;

type DeleteOutcome = "deleted" | "not found" | "failed";

// Deletes a stored ZIP. The API answers an unknown name with "not found". Never throws.
async function deleteStoredArchive(
  client: CloudinaryAssetMgmtCore,
  publicId: string,
  type: string,
): Promise<DeleteOutcome> {
  try {
    const sent = await uploadDestroyAsset(client, "raw", {
      public_id: publicId,
      type: type as typeof STORED_TYPE,
      invalidate: true,
    });
    if (!sent.ok || !sent.value.ok) return "failed";
    const { result } = await sent.value.json() as { result?: unknown };
    return result === "ok" ? "deleted" : result === "not found" ? result : "failed";
  } catch {
    return "failed";
  }
}

// One ZIP and the delete that waits for it.
type StoredZip = {
  client: CloudinaryAssetMgmtCore;
  publicId: string;
  type: string;
  // False until the API says that it stored the ZIP: until then it may still be on its way.
  answered: boolean;
  restarted: boolean;
  logger: Pick<ConsoleLogger, "error">;
  timer?: ReturnType<typeof setTimeout>;
};

// The ZIPs that wait for their delete, by account, API key and public ID.
const waiting = new Map<string, StoredZip>();

const waitingKey = ({ cloudName, apiKey }: ApiCredentials, publicId: string) =>
  [cloudName, apiKey, publicId].join("\n");

function wait(ms: number, run: () => void): ReturnType<typeof setTimeout> {
  const timer = setTimeout(run, ms);
  // A pending delete never keeps the server running.
  timer.unref();
  return timer;
}

async function deleteNow(zip: StoredZip, last = false): Promise<void> {
  const { client, publicId, type, answered, logger } = zip;
  const outcome = await deleteStoredArchive(client, publicId, type);
  if (outcome === "deleted" || (outcome === "not found" && (answered || last))) return;
  if (!last) {
    wait(DELETE_RETRY_MS, () => void deleteNow(zip, true));
    return;
  }
  // Without the name: whoever has it and the account's key can open the file.
  logger.error("A ZIP that the asset gallery stored for a download was not deleted from the account");
}

function deleteLater(key: string, zip: StoredZip): void {
  clearTimeout(waiting.get(key)?.timer);
  zip.timer = wait(STORED_TTL_MS, () => {
    waiting.delete(key);
    void deleteNow(zip);
  });
  waiting.set(key, zip);
}

function stopWaiting(key: string): void {
  clearTimeout(waiting.get(key)?.timer);
  waiting.delete(key);
}

/** The download of a stored ZIP has started: its delete waits the full time again, once. */
export function restartStoredArchiveTimer(creds: ApiCredentials, publicId: string): boolean {
  const key = waitingKey(creds, publicId);
  const zip = waiting.get(key);
  if (!zip || zip.restarted) return false;
  deleteLater(key, { ...zip, restarted: true });
  return true;
}

type ArchiveStatus = "download" | "stored" | "unavailable";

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

async function credentialsOf(client: CloudinaryAssetMgmtCore): Promise<ApiCredentials | null> {
  try {
    return await signingCredentials(client);
  } catch {
    // The settings can't be read, so nothing can be signed.
    return null;
  }
}

// Reads the name and the delivery type of the ZIP from the API's answer.
function storedZipOf(text: string): { publicId?: string; type?: string } {
  try {
    const stored = JSON.parse(text) as { public_id?: unknown; type?: unknown } | null;
    return {
      ...(typeof stored?.public_id === "string" ? { publicId: stored.public_id } : {}),
      ...(typeof stored?.type === "string" ? { type: stored.type } : {}),
    };
  } catch {
    return {};
  }
}

/** The tool, with the logger that hears of a ZIP that stays in the account. */
export const archiveDownloadTool = (
  logger: Pick<ConsoleLogger, "error">,
): ToolDefinition<typeof archiveArgs> => ({
  name: ARCHIVE_DOWNLOAD_TOOL,
  description:
    "Used by the asset gallery app only. Signs a link that downloads the selected assets as one ZIP; it needs an API key and secret. A selection too long for a link is stored in the account as an authenticated ZIP, and deleted about five minutes after the download starts.",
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
  tool: async (client, { assets, download_started }, ctx) => {
    const creds = await credentialsOf(client);
    if (download_started !== undefined) {
      if (creds) restartStoredArchiveTimer(creds, download_started);
      return { content: [{ type: "text" as const, text: JSON.stringify({ status: "noted" }) }] };
    }
    if (!assets) return failure("No assets to download.");
    // Without a secret there is no signed link, and a ZIP must not be public.
    if (!creds) return answer("unavailable", null);

    const apiBase = apiBaseOf(client);
    const now = () => Math.floor(Date.now() / 1000);
    const url = signedArchiveDownloadUrl(assets, creds, apiBase, now());
    if (url.length <= MAX_DOWNLOAD_URL_LENGTH) return answer("download", url);

    // The API adds the extension to the name it is given.
    const targetId = STORED_PREFIX + randomUUID();
    const zip: StoredZip = {
      client, publicId: `${targetId}.zip`, type: STORED_TYPE, answered: false, restarted: false, logger,
    };
    // Before the request: the API may store the ZIP even when this call gets no answer.
    const asked = waitingKey(creds, zip.publicId);
    deleteLater(asked, zip);

    const [result] = await assetsGenerateArchive(client, "all", {
      mode: "create",
      target_format: "zip",
      target_public_id: targetId,
      type: STORED_TYPE,
      fully_qualified_public_ids: fullyQualifiedIds(assets),
    }, { fetchOptions: { signal: ctx.signal } }).$inspect();
    if (!result.ok) return failure(result.error.message);
    const text = await result.value.text();
    if (!result.value.ok) return failure(text);

    // The answer must name the ZIP this call asked for: only that one is ever deleted.
    const { publicId, type = STORED_TYPE } = storedZipOf(text);
    if (!publicId?.startsWith(targetId)) {
      return failure("The archive was created, but the answer does not name it.");
    }
    const stored: StoredZip = { ...zip, publicId, type, answered: true };
    stopWaiting(asked);
    if (type !== STORED_TYPE) {
      await deleteNow(stored);
      return failure("The archive could not be stored safely.");
    }
    deleteLater(waitingKey(creds, publicId), stored);
    return answer("stored", signedStoredDownloadUrl(publicId, creds, apiBase, now()), publicId);
  },
});
