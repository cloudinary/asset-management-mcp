/*
 * Puts what an app needs next to its tool's result, for enabled apps only.
 */

import { randomUUID } from "node:crypto";
import type { CloudinaryAssetMgmtCore } from "../../core.js";
import { readExtClaim } from "../../hooks/tokenClaims.js";
import { appUriPrefix } from "./uri.js";

export function shouldForwardToolMeta(
  meta: Record<string, unknown> | undefined,
  enabledUriPrefixes: readonly string[],
): boolean {
  if (!meta) return false;
  const ui = (meta as { ui?: { resourceUri?: unknown } }).ui;
  const uri = ui && typeof ui.resourceUri === "string"
    ? ui.resourceUri
    : undefined;
  if (!uri) return true;
  return enabledUriPrefixes.some((p) => uri.startsWith(p));
}

// The gallery keeps "how many pages were loaded" in the browser, so that a reloaded app frame can load them again.
export function withViewId<
  R extends { isError?: boolean | undefined; _meta?: Record<string, unknown> | undefined },
>(
  toolMeta: Record<string, unknown> | undefined,
  enabledUriPrefixes: readonly string[],
  result: R,
): R {
  const uri = (toolMeta as { ui?: { resourceUri?: unknown } } | undefined)?.ui
    ?.resourceUri;
  const gallery = appUriPrefix("asset-gallery");
  if (
    typeof uri !== "string" || !uri.startsWith(gallery)
    || !enabledUriPrefixes.includes(gallery)
    || result.isError || result._meta?.["viewUUID"] != null
  ) {
    return result;
  }
  return { ...result, _meta: { ...result._meta, viewUUID: randomUUID() } };
}

// The apps put the account's cloud name in their usage analytics events.
export const CLOUD_NAME_META_KEY = "cloudinary/cloudName";

// Lowercase letters, digits, "-" and "_", and short.
const CLOUD_NAME_PATTERN = /^[a-z0-9_-]{1,64}$/;

export function validCloudName(value: unknown): string | undefined {
  return typeof value === "string" && CLOUD_NAME_PATTERN.test(value)
    ? value
    : undefined;
}

/** The cloud name in the caller's OAuth token. */
export async function tokenCloudName(
  client: CloudinaryAssetMgmtCore,
): Promise<string | undefined> {
  try {
    const source = client._options.security;
    const security = typeof source === "function" ? await source() : source;
    const token = security?.oauth2;
    if (typeof token !== "string" || !token) return undefined;
    return validCloudName(
      readExtClaim(token.replace(/^Bearer\s+/i, ""), "cloud_name"),
    );
  } catch {
    return undefined;
  }
}

// Adds the caller's cloud name to the result of a tool that opens an enabled app.
export async function withCloudName<
  R extends { isError?: boolean | undefined; _meta?: Record<string, unknown> | undefined },
>(
  toolMeta: Record<string, unknown> | undefined,
  enabledUriPrefixes: readonly string[],
  client: CloudinaryAssetMgmtCore,
  result: R,
): Promise<R> {
  const uri = (toolMeta as { ui?: { resourceUri?: unknown } } | undefined)?.ui
    ?.resourceUri;
  if (
    typeof uri !== "string"
    || !enabledUriPrefixes.some((p) => uri.startsWith(p))
    || result.isError || result._meta?.[CLOUD_NAME_META_KEY] != null
  ) {
    return result;
  }
  const cloudName = await tokenCloudName(client);
  if (!cloudName) return result;
  return { ...result, _meta: { ...result._meta, [CLOUD_NAME_META_KEY]: cloudName } };
}
