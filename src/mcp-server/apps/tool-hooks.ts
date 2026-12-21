/*
 * Hooks wired into tools.ts to gate App UI metadata on the --mcp-apps flag,
 * and to put what an app needs next to its tool's result (_meta).
 * Tool identity is conveyed via the per-tool resource URI itself (the
 * gallery/details/upload apps inject window.__MCP_TOOL_NAME__ into their HTML
 * at serve time), so we no longer stamp the tool name onto CallToolResult.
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

// The gallery keeps "how many pages were loaded" in the browser, so that a
// reloaded app frame can load them again. It needs a name for "this view"
// that stays the same across the reload: the host hands the app the same
// tool result again, so a random ID stamped on the result does that. Two
// calls with the same arguments get two IDs. (MCP Apps "persisting view
// state" pattern: _meta.viewUUID.)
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

// The apps put the account's cloud name in their usage analytics events. The
// local server writes it into the app's HTML (telemetry.ts). A hosted server
// serves many accounts and has none to write, so it hands the app the cloud
// name of the account that made the call, next to the result, under this key.
export const CLOUD_NAME_META_KEY = "cloudinary/cloudName";

// Lowercase letters, digits, "-" and "_", and short. Anything else is dropped,
// not cleaned up. The apps check a value the same way.
const CLOUD_NAME_PATTERN = /^[a-z0-9_-]{1,64}$/;

export function validCloudName(value: unknown): string | undefined {
  return typeof value === "string" && CLOUD_NAME_PATTERN.test(value)
    ? value
    : undefined;
}

/**
 * The cloud name of the account whose OAuth access token authenticates the
 * call: the token carries it in its `ext.cloud_name` claim. Undefined for a
 * call with an API key, a token without that claim or a malformed token.
 * Only the checked cloud name leaves this function: the token and its other
 * claims never do.
 */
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

// Adds the cloud name to the result of a call to a tool that opens an
// enabled app, when the call is authenticated with an OAuth token that
// carries one. Errors and every other tool get nothing.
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
