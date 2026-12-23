/*
 * Tells the model when an app already shows a tool result to the user, and
 * asks it to offer a next step (see next-steps.ts).
 *
 * Without this the model does not know the result is on screen, so it repeats
 * the assets in its reply, often as markdown images that the chat cannot load.
 *
 * A client that declared MCP Apps support is told that the view is open. When
 * the server cannot tell (see clientAppSupport), the note says what to do with
 * a view and without one. A client that declared no support gets no note: the
 * server instructions alone ask for the offer there.
 * A tool that opens no app but makes an image gets the offer only.
 * It goes in a second text item: the apps read only the first one, which keeps
 * the JSON they need unchanged.
 *
 * upload-from-computer is the exception: its view is a file picker, not a
 * result, so its whole text is replaced: by one that says the picker is open
 * and nothing was uploaded yet, or, when the server cannot tell, by one that
 * says what to do with a view and without one.
 */

import {
  CLIENT_CAPABILITIES_META_KEY,
  type McpServer,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { isRemoteMCP } from "../../hooks/runtimeMode.js";
import {
  PICKER_OPEN_TEXT,
  PICKER_UNKNOWN_TEXT_HOSTED,
  PICKER_UNKNOWN_TEXT_LOCAL,
  UPLOAD_FROM_COMPUTER_TOOL,
} from "./upload-from-computer.js";
import { nextStepOffer, TOOLS_WITHOUT_APP } from "./next-steps.js";
import { MCP_APP_MIME_TYPE } from "./uri.js";

// The key a client uses in `capabilities.extensions` to declare MCP Apps.
const UI_EXTENSION_ID = "io.modelcontextprotocol/ui";

export const APP_SHOWN_HINT =
  "Note for the assistant (not part of the data): the user already sees this result in an interactive Cloudinary view in the chat. "
  + "Do not show it again in your reply: no markdown images, no image links and no list of the assets. "
  + "Reply with one short sentence, and give details only if the user asks for them.";

// For a client whose capabilities the server does not know: true whether or
// not the view opens.
export const APP_MAYBE_SHOWN_HINT =
  "Note for the assistant (not part of the data): if an interactive Cloudinary view in the chat shows this result, do not show it again in your reply: "
  + "no markdown images, no image links and no list of the assets, only one short sentence. "
  + "If no view is shown, present the result as usual.";

// For a tool that opens no view.
const NO_VIEW_HINT =
  "Note for the assistant (not part of the data): give the user the result.";

export type AppSupport = "yes" | "no" | "unknown";

/**
 * Whether the client can show MCP App views: "yes", "no", or "unknown" when
 * no client capabilities at all are available for this request.
 *
 * - Protocol 2026-07-28: every request carries the client's capabilities in
 *   its own `_meta` envelope, which the SDK lifts into ctx.mcpReq.envelope.
 * - 2025-era connection: the client declares them once, in initialize. Over
 *   stdio the same server keeps them, so they are known after the handshake.
 *   getClientCapabilities() is the only accessor for them (it is marked
 *   deprecated in favour of the envelope, which these requests do not have).
 * - Unknown: a 2025-era request on the hosted server, which answers each
 *   request with a new server that never saw initialize, and a request sent
 *   before initialize.
 *
 * Capabilities without the UI extension, `{}` included, are a known "no".
 */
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

// The note for a tool result, or undefined when it gets none.
function resultNote(
  tool: string,
  opensApp: boolean,
  support: AppSupport,
): string | undefined {
  if (support === "no") return undefined;
  const offer = nextStepOffer(tool);
  if (!opensApp) return offer && `${NO_VIEW_HINT} ${offer}`;
  const hint = support === "yes" ? APP_SHOWN_HINT : APP_MAYBE_SHOWN_HINT;
  return offer ? `${hint} ${offer}` : hint;
}

// Adds the note after the result's own content. Errors and results without
// text are returned as they are: the app has nothing to show for them.
export function withNote<R extends object>(result: R, note: string): R {
  const { content, isError } = result as { content?: unknown; isError?: unknown };
  if (isError === true || !Array.isArray(content)) return result;
  if (!content.some((c) => (c as { type?: unknown } | null)?.type === "text")) {
    return result;
  }
  return { ...result, content: [...content, { type: "text", text: note }] };
}

// Replaces the text of upload-from-computer.
export function withPickerText<R extends object>(result: R, text: string): R {
  if ((result as { isError?: unknown }).isError === true) return result;
  return { ...result, content: [{ type: "text", text }] };
}

export function attachAppShownHint(
  server: McpServer,
  appTools: ReadonlySet<string>,
): void {
  if (appTools.size === 0) return;
  server.server.use("tools/call", async (request, ctx, next) => {
    const result = await next(request, ctx);
    const name = (request.params as { name?: unknown } | undefined)?.name;
    if (typeof name !== "string") return result;
    const support = clientAppSupport(server, ctx);
    if (name === UPLOAD_FROM_COMPUTER_TOOL && appTools.has(name)) {
      if (support === "yes") return withPickerText(result, PICKER_OPEN_TEXT);
      if (support === "unknown") {
        return withPickerText(
          result,
          isRemoteMCP() ? PICKER_UNKNOWN_TEXT_HOSTED : PICKER_UNKNOWN_TEXT_LOCAL,
        );
      }
      // "no": the tool's own text for a client that cannot show the picker.
      return result;
    }
    // With its app turned off, a tool that has one gets no note.
    const opensApp = appTools.has(name);
    if (!opensApp && !TOOLS_WITHOUT_APP.has(name)) return result;
    const note = resultNote(name, opensApp, support);
    return note ? withNote(result, note) : result;
  });
}
