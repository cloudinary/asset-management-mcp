/*
 * Tells the model when an app already shows a tool result to the user.
 */

import {
  CLIENT_CAPABILITIES_META_KEY,
  type McpServer,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { UPLOAD_FROM_DEVICE_TOOL } from "./upload-from-device.js";
import { MCP_APP_MIME_TYPE } from "./uri.js";

// The key a client uses in `capabilities.extensions` to declare MCP Apps.
const UI_EXTENSION_ID = "io.modelcontextprotocol/ui";

// A plain fact, with no orders in it: a result is data, and a model is right to distrust orders it finds there.
export const APP_SHOWN_HINT =
  "The user sees this result in an interactive Cloudinary view in the chat.";

export type AppSupport = "yes" | "no" | "unknown";

/** Whether the client shows apps; "unknown" when the request does not say. */
export function clientAppSupport(
  server: McpServer,
  ctx: Pick<ServerContext, "mcpReq">,
): AppSupport {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  const capabilities = envelope?.[CLIENT_CAPABILITIES_META_KEY]
    ?? server.server.getClientCapabilities();
  if (typeof capabilities !== "object" || capabilities === null) return "unknown";
  return clientShowsApps(capabilities) ? "yes" : "no";
}

// True when the capabilities say the client can show MCP App views.
function clientShowsApps(capabilities: object): boolean {
  const extensions = (capabilities as { extensions?: Record<string, unknown> })
    .extensions;
  const ui = extensions?.[UI_EXTENSION_ID] as { mimeTypes?: unknown } | undefined;
  return Array.isArray(ui?.mimeTypes) && ui.mimeTypes.includes(MCP_APP_MIME_TYPE);
}

// Adds the note after the result's own content.
export function withAppShownHint<R extends object>(result: R): R {
  const { content, isError } = result as { content?: unknown; isError?: unknown };
  if (isError === true || !Array.isArray(content)) return result;
  if (!content.some((c) => (c as { type?: unknown } | null)?.type === "text")) {
    return result;
  }
  return { ...result, content: [...content, { type: "text", text: APP_SHOWN_HINT }] };
}

export function attachAppShownHint(
  server: McpServer,
  appTools: ReadonlySet<string>,
): void {
  if (appTools.size === 0) return;
  server.server.use("tools/call", async (request, ctx, next) => {
    const result = await next(request, ctx);
    const name = (request.params as { name?: unknown } | undefined)?.name;
    // The picker says by itself what is open.
    if (typeof name !== "string" || !appTools.has(name) || name === UPLOAD_FROM_DEVICE_TOOL) return result;
    return clientAppSupport(server, ctx) === "yes" ? withAppShownHint(result) : result;
  });
}
