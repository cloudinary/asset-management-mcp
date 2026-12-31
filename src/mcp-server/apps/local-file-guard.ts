/*
 * A path that upload-asset cannot read is refused before anything is sent, with what works instead.
 */

import type { CallToolResult } from "@modelcontextprotocol/server";
import { UPLOAD_ASSET_TOOL } from "./upload-from-device.js";
import {
  calledTool,
  localFileText,
  otherWaysText,
  readsPaths,
  type UploadContext,
  uploadDefinition,
  type UploadRoutes,
  uploadRoutesOf,
  uploadSchema,
} from "./upload-routes.js";

type JsonObject = Record<string, unknown>;

const asObject = (value: unknown): JsonObject | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as JsonObject : undefined;

// Longer than any path a file system takes in practice.
const MAX_PATH_CHARS = 1000;

/** True for a file: or sandbox: URL and for a path. Data and every other URL are not local. */
export function isLocalFileReference(file: string): boolean {
  const value = file.trim();
  if (value === "") return false;
  // One letter before the colon is a Windows drive.
  const scheme = /^([a-z][a-z0-9+.-]+):/i.exec(value)?.[1]?.toLowerCase();
  if (scheme) return scheme === "file" || scheme === "sandbox";
  // File content as base64, without the data: prefix.
  return value.length <= MAX_PATH_CHARS || !/^[A-Za-z0-9+/=\s]+$/.test(value);
}

/** The local file a call of upload-asset names, if any. */
export function localFileReference(args: unknown): string | undefined {
  const file = asObject(asObject(args)?.["upload_request"])?.["file"];
  return typeof file === "string" && isLocalFileReference(file) ? file : undefined;
}

// The file could not be read, the source was not accepted, or the file is too large.
const ANOTHER_WAY_HELPS =
  /failed to read file|\be(?:noent|acces|perm|isdir)\b|unsupported source url|invalid file parameter|too large|\b413\b/i;

const FULL_PATH = /^(?:\/|[a-z]:[\\/])/i;

const refusal = (text: string): CallToolResult => ({ content: [{ type: "text", text }], isError: true });

const textOf = (result: unknown): string =>
  ((result as { content?: { type?: string; text?: string }[] }).content ?? [])
    .map((c) => c.type === "text" ? c.text ?? "" : "").join("\n");

const isError = (result: unknown) => (result as { isError?: unknown }).isError === true;

function withLine<R extends object>(result: R, text: string): R {
  const { content } = result as { content?: unknown[] };
  return { ...result, content: [...(content ?? []), { type: "text", text }] };
}

// The answers of the dynamic tools that describe the others, with the text for this connection.
function describedHere<R extends object>(tool: "list_tools" | "describe_tool_input", result: R, routes: UploadRoutes): R {
  const rewrite = tool === "list_tools"
    ? (text: string) => {
      const tools = JSON.parse(text) as { name: string; description?: string }[];
      return JSON.stringify(tools.map((def) => uploadDefinition(def.name, def, routes)), null, 2);
    }
    : (text: string) =>
      text.replace(
        /(<input_schema tool="upload-asset">\s*)(\{[\s\S]*?\})(\s*<\/input_schema>)/,
        (_all, open: string, schema: string, close: string) =>
          open + JSON.stringify(uploadSchema(JSON.parse(schema), routes), null, 2) + close,
      );
  // A part that is no JSON stays as it is.
  const rewritten = (text: string) => {
    try {
      return rewrite(text);
    } catch {
      return text;
    }
  };
  const { content } = result as { content?: { type: string; text?: string }[] };
  return {
    ...result,
    content: (content ?? []).map((part) =>
      part.type === "text" && typeof part.text === "string" ? { ...part, text: rewritten(part.text) } : part
    ),
  };
}

/** Puts the text for this connection on the listed upload tools, and answers a call that cannot work. */
export function attachUploadRoutes(context: UploadContext): void {
  const { server } = context.server;

  server.use("tools/list", async (request, ctx, next) => {
    const result = await next(request, ctx);
    const tools = (result as { tools?: unknown }).tools;
    if (!Array.isArray(tools)) return result;
    const routes = await uploadRoutesOf(context, ctx);
    return { ...result, tools: tools.map((tool) => uploadDefinition(tool.name, tool, routes)) };
  });

  // Runs before the arguments are checked and before a request is built, so a refused call sends nothing.
  server.use("tools/call", async (request, ctx, next) => {
    const called = calledTool(request.params, context);
    if (context.dynamicTools && (called?.name === "list_tools" || called?.name === "describe_tool_input")) {
      const result = await next(request, ctx);
      return isError(result) ? result : describedHere(called.name, result, await uploadRoutesOf(context, ctx));
    }
    const file = called?.name === UPLOAD_ASSET_TOOL ? localFileReference(called.args) : undefined;
    if (file === undefined) return next(request, ctx);

    const routes = await uploadRoutesOf(context, ctx);
    if (!readsPaths(routes) && routes.signIn !== "unreadable") return refusal(localFileText(routes));
    const result = await next(request, ctx);
    if (routes.signIn === "unreadable" || !isError(result) || !ANOTHER_WAY_HELPS.test(textOf(result))) return result;
    return withLine(result, FULL_PATH.test(file) ? `Pass it as file://${file}` : otherWaysText(routes));
  });
}
