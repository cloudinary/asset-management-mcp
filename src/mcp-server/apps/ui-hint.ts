/*
 * Tells the model when an app already shows a tool result to the user.
 *
 * Without this the model does not know the result is on screen, so it repeats
 * the assets in its reply, often as markdown images that the chat cannot load.
 *
 * The note is added only when the client declared MCP Apps support and the
 * tool opens an enabled app, so it is never sent to a host that shows nothing.
 * It goes in a second text item: the apps read only the first one, which keeps
 * the JSON they need unchanged.
 *
 * upload-from-computer is the exception: its view is a file picker, not a
 * result, so its whole text is replaced by one that says the picker is open
 * and nothing was uploaded yet.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import {
  PICKER_OPEN_TEXT,
  UPLOAD_FROM_COMPUTER_TOOL,
} from "./upload-from-computer.js";
import { MCP_APP_MIME_TYPE } from "./uri.js";

// The key a client uses in `capabilities.extensions` to declare MCP Apps.
const UI_EXTENSION_ID = "io.modelcontextprotocol/ui";

export const APP_SHOWN_HINT =
  "Note for the assistant (not part of the data): the user already sees this result in an interactive Cloudinary view in the chat. "
  + "Do not show it again in your reply: no markdown images, no image links and no list of the assets. "
  + "Reply with one short sentence, and give details only if the user asks for them.";

// True when the client said it can show MCP App views.
export function clientShowsApps(capabilities: unknown): boolean {
  const extensions = (capabilities as { extensions?: Record<string, unknown> } | undefined)
    ?.extensions;
  const ui = extensions?.[UI_EXTENSION_ID] as { mimeTypes?: unknown } | undefined;
  return Array.isArray(ui?.mimeTypes) && ui.mimeTypes.includes(MCP_APP_MIME_TYPE);
}

// Adds the note after the result's own content. Errors and results without
// text are returned as they are: the app has nothing to show for them.
export function withAppShownHint<R extends object>(result: R): R {
  const { content, isError } = result as { content?: unknown; isError?: unknown };
  if (isError === true || !Array.isArray(content)) return result;
  if (!content.some((c) => (c as { type?: unknown } | null)?.type === "text")) {
    return result;
  }
  return { ...result, content: [...content, { type: "text", text: APP_SHOWN_HINT }] };
}

// The text of upload-from-computer for a client that shows its file picker.
export function withPickerOpenText<R extends object>(result: R): R {
  if ((result as { isError?: unknown }).isError === true) return result;
  return { ...result, content: [{ type: "text", text: PICKER_OPEN_TEXT }] };
}

export function attachAppShownHint(
  server: McpServer,
  appTools: ReadonlySet<string>,
): void {
  if (appTools.size === 0) return;
  server.server.use("tools/call", async (request, ctx, next) => {
    const result = await next(request, ctx);
    const name = (request.params as { name?: unknown } | undefined)?.name;
    if (typeof name !== "string" || !appTools.has(name)) return result;
    if (!clientShowsApps(server.server.getClientCapabilities())) return result;
    if (name === UPLOAD_FROM_COMPUTER_TOOL) return withPickerOpenText(result);
    return withAppShownHint(result);
  });
}
