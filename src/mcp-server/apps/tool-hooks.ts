/*
 * Hooks wired into tools.ts to gate App UI metadata on the --mcp-apps flag.
 * Tool identity is conveyed via the per-tool resource URI itself (the
 * gallery/details/upload apps inject window.__MCP_TOOL_NAME__ into their HTML
 * at serve time), so we no longer stamp the tool name onto CallToolResult.
 */

import { randomUUID } from "node:crypto";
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
