/*
 * A file on the user's device goes through upload-from-device, not upload-asset, whenever the server lists upload-from-device.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import { isRemoteMCP } from "../../hooks/runtimeMode.js";
import { clientAppSupport } from "./ui-hint.js";
import { UPLOAD_FROM_DEVICE_TOOL } from "./upload-from-device.js";

export const UPLOAD_ASSET_TOOL = "upload-asset";

export const LOCAL_FILE_REFUSAL =
  "This is a file on the user's device. "
  + `Call ${UPLOAD_FROM_DEVICE_TOOL}: it opens a view where the user picks the files, and the view uploads them. `
  + `Do not retry ${UPLOAD_ASSET_TOOL} with this path.`;

// A hosted server, for a client whose capabilities it does not know.
export const LOCAL_FILE_REFUSAL_UNKNOWN =
  "This is a file on the user's device, which this server cannot read. "
  + `Call ${UPLOAD_FROM_DEVICE_TOOL}, and if no file picker view appears, ask the user for a public HTTPS URL of the file. `
  + `Do not retry ${UPLOAD_ASSET_TOOL} with this path.`;

// The generated text this module rewrites.
const GENERATED_LOCAL_PATH_LINE =
  "- Local file paths (SDKs/MCP server only). For MCP server path MUST start with file://\n";
const GENERATED_FILE_FIELD_LOCAL_ITEM = "- Local file path starting with file://.\n";
const GENERATED_SOURCES_END = "- FTP addresses\n";

const USE_PICKER =
  `For a file on the user's device, call ${UPLOAD_FROM_DEVICE_TOOL}: it opens a view where the user picks the files. `
  + "Don't pass a local path here.";

/** True for a file: URL, an absolute path or a relative path. */
export function isLocalFileReference(file: string): boolean {
  const value = file.trim();
  if (value === "") return false;
  const scheme = /^([a-z][a-z0-9+.-]+):/i.exec(value)?.[1];
  if (scheme) return scheme.toLowerCase() === "file";
  return true;
}

export function pickerDescription(description: string): string {
  return description
    .replace(GENERATED_LOCAL_PATH_LINE, "")
    .replace(GENERATED_SOURCES_END, `${GENERATED_SOURCES_END}\n${USE_PICKER}\n`);
}

export function pickerFileFieldDescription(description: string): string {
  return description.replace(
    GENERATED_FILE_FIELD_LOCAL_ITEM,
    `\n${USE_PICKER}\n`,
  );
}

type JsonObject = Record<string, unknown>;

const asObject = (value: unknown): JsonObject | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as JsonObject
    : undefined;

// upload-asset as tools/list lists it, with the texts above.
export function withPickerTexts(tool: JsonObject): JsonObject {
  const out: JsonObject = { ...tool };
  if (typeof tool["description"] === "string") {
    out["description"] = pickerDescription(tool["description"]);
  }
  const schema = asObject(tool["inputSchema"]);
  const request = asObject(asObject(schema?.["properties"])?.["upload_request"]);
  const file = asObject(asObject(request?.["properties"])?.["file"]);
  if (schema && request && file && typeof file["description"] === "string") {
    out["inputSchema"] = {
      ...schema,
      properties: {
        ...asObject(schema["properties"]),
        upload_request: {
          ...request,
          properties: {
            ...asObject(request["properties"]),
            file: {
              ...file,
              description: pickerFileFieldDescription(file["description"]),
            },
          },
        },
      },
    };
  }
  return out;
}

function localFileOf(args: unknown): string | undefined {
  const file = asObject(asObject(args)?.["upload_request"])?.["file"];
  return typeof file === "string" && isLocalFileReference(file)
    ? file
    : undefined;
}

export function attachLocalFileGuard(server: McpServer): void {
  server.server.use("tools/list", async (request, ctx, next) => {
    const result = await next(request, ctx);
    const tools = (result as { tools?: unknown }).tools;
    if (!Array.isArray(tools)) return result;
    return {
      ...result,
      tools: tools.map((tool) =>
        asObject(tool)?.["name"] === UPLOAD_ASSET_TOOL
          ? withPickerTexts(tool as JsonObject)
          : tool
      ),
    };
  });

  // Runs before the SDK validates the arguments and before upload-asset builds its request, so a refused call sends nothing.
  server.server.use("tools/call", async (request, ctx, next) => {
    const params = request.params as { name?: unknown; arguments?: unknown } | undefined;
    if (
      params?.name === UPLOAD_ASSET_TOOL
      && localFileOf(params.arguments) !== undefined
    ) {
      const support = clientAppSupport(server, ctx);
      const refusal = support === "yes"
        ? LOCAL_FILE_REFUSAL
        : support === "unknown" && isRemoteMCP()
        ? LOCAL_FILE_REFUSAL_UNKNOWN
        : undefined;
      if (refusal !== undefined) {
        return { content: [{ type: "text", text: refusal }], isError: true };
      }
    }
    return next(request, ctx);
  });
}
