/*
 * How a file from the user's device can be uploaded on this connection, and the one text that says it.
 */

import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import type { CloudinaryAssetMgmtCore } from "../../core.js";
import { isRemoteMCP } from "../../hooks/runtimeMode.js";
import type { McpApp } from "./config.js";
import { signInOf } from "./signed-thumbnails.js";
import { type AppSupport, clientAppSupport } from "./ui-hint.js";
import { SIGN_UPLOAD_TOOL, UPLOAD_ASSET_TOOL, UPLOAD_FROM_DEVICE_TOOL } from "./upload-from-device.js";

export type UploadRoutes = {
  // How the server signs in to Cloudinary. A hosted server takes care of it by itself.
  signIn: "hosted" | "key" | "oauth" | "none" | "unreadable";
  // What a server that is not signed in has to be given.
  missing: readonly string[];
  // Whether the client shows views.
  views: AppSupport;
  // The upload tools that the model can use here.
  upload: boolean;
  sign: boolean;
  picker: boolean;
  // Whether the picker is listed for a client that did not say what it shows.
  pickerListed: boolean;
  // Whether the tools run through execute_tool.
  dynamic: boolean;
};

// What the routes of a connection are read from.
export type UploadContext = {
  server: McpServer;
  getClient: () => CloudinaryAssetMgmtCore;
  apps: ReadonlySet<McpApp>;
  // The tools that execute_tool runs. Not set without the dynamic mode.
  dynamicTools?: { has(name: string): boolean } | undefined;
};

type RequestContext = Pick<ServerContext, "mcpReq">;

/** The dynamic tool that runs the others. */
export const EXECUTE_TOOL = "execute_tool";

async function signInHere(
  getClient: () => CloudinaryAssetMgmtCore,
): Promise<Pick<UploadRoutes, "signIn" | "missing">> {
  // A hosted server signs by itself.
  if (isRemoteMCP()) return { signIn: "hosted", missing: [] };
  try {
    const { kind, missing } = await signInOf(getClient());
    return { signIn: kind, missing };
  } catch {
    // A broken setting, such as a malformed CLOUDINARY_URL, must not break the tool list.
    return { signIn: "unreadable", missing: [] };
  }
}

/** Reads what works for one request: the tools the server has now, its sign-in and the client. */
export async function uploadRoutesOf(context: UploadContext, ctx: RequestContext): Promise<UploadRoutes> {
  const { server, getClient, apps, dynamicTools } = context;
  const lists = (name: string) => server.toolInputSchemaJson(name) !== undefined;
  const { signIn, missing } = await signInHere(getClient);
  const views = clientAppSupport(server, ctx);
  const canSign = (signIn === "hosted" || signIn === "key") && lists(SIGN_UPLOAD_TOOL);
  // A tool that runs through execute_tool opens no view.
  const pickerListed = canSign && !dynamicTools && apps.has("asset-upload") && lists(UPLOAD_FROM_DEVICE_TOOL);
  return {
    signIn,
    missing,
    views,
    upload: signIn !== "none" && signIn !== "unreadable"
      && (lists(UPLOAD_ASSET_TOOL) || dynamicTools?.has(UPLOAD_ASSET_TOOL) === true),
    // On a local server the tool is the picker's own helper, which the model does not see.
    sign: canSign && signIn === "hosted",
    picker: pickerListed && views !== "no",
    pickerListed,
    dynamic: dynamicTools !== undefined,
  };
}

/** True where upload-asset reads a path: on a local server with an API key and secret. */
export function readsPaths({ signIn, upload }: UploadRoutes): boolean {
  return signIn === "key" && upload;
}

const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;

const OWN_FILES_ONLY = "Upload only a file the user named or one you made.";

// The ways that need no path, best first.
function waysWithoutPath({ upload, sign, picker, dynamic }: UploadRoutes): string {
  if (upload && !sign && !picker) return "ask the user for a public link and pass it to upload-asset.";
  const ways = [
    ...(upload ? ["if the file has a public link, pass that to upload-asset"] : []),
    ...(picker ? ["call upload-from-device, which opens a file picker in the chat, unless you made the file yourself"] : []),
    ...(sign ? [`use sign-upload, if you can post files yourself${dynamic ? " (call it directly, not through execute_tool)" : ""}`] : []),
    ...(upload ? ["ask the user for a public link"] : []),
  ];
  if (ways.length < 2) return `${ways.join()}.`;
  return `take the first that works: ${ways.map((way, i) => `(${i + 1}) ${way}`).join("; ")}.`;
}

/** What the model is told about a file on the user's device or one it made. It names only what works here. */
export function localFileText(routes: UploadRoutes): string {
  const { signIn, missing, upload, sign, picker } = routes;
  if (signIn === "unreadable") {
    return "This server can't upload yet: its Cloudinary credentials can't be read. Tell the user to check its settings.";
  }
  if (signIn === "none") {
    return `This server can't upload yet: it has no ${listed(missing)}. Tell the user to add ${missing.length > 1 ? "them" : "it"} to its settings.`;
  }
  if (!upload && !sign && !picker) return "This connection has no way to upload a file from the user's device.";
  if (readsPaths(routes)) {
    return "For a file on the user's device, pass its path to upload-asset: file:// and then the path exactly as it is, not URL-encoded, "
      + "such as file:///Users/maya/my photo.png or file://C:\\Users\\maya\\photo.png. "
      + (picker
        ? "If you don't have the path, call upload-from-device, which opens a file picker in the chat, and if no picker appears, ask the user for the path. "
        : "If you don't have the path, ask the user for it. ")
      + OWN_FILES_ONLY;
  }
  const intro = signIn === "hosted"
    ? "This server can't read files on the user's device, and this replaces any other advice about them: "
    : signIn === "oauth"
    ? "With this sign-in the server can't read files on the user's device: "
    : "For a file on the user's device, ";
  return `${intro}${waysWithoutPath(routes)}${sign ? ` ${OWN_FILES_ONLY}` : ""}`;
}

/** What is left when the server could not read a path it was given, or the source was refused. */
export function otherWaysText(routes: UploadRoutes): string {
  return `Otherwise ${waysWithoutPath(routes)}`;
}

/** For a client that says it has no views only when it connects: its later tool lists may still show the picker. */
export const NO_PICKER_WARNING = "This chat can't show a file picker, so don't call upload-from-device, even if it is listed.";

// ── The definitions of the upload tools ────────────────────────────

// The generated text about local paths. It is true only for some servers.
const GENERATED_LOCAL_PATH_LINE =
  "- Local file paths (SDKs/MCP server only). For MCP server path MUST start with file://\n";
const GENERATED_FILE_FIELD_ITEM = "- Local file path starting with file://.\n";
const FILE_FIELD_ITEM = "- Local file: file:// and then the path exactly as it is, not URL-encoded.\n";

// After the first paragraph, as a client may cut a long description short.
export function afterFirstParagraph(description: string, text: string): string {
  const end = description.indexOf("\n\n");
  return end < 0
    ? `${description.trimEnd()}\n\n${text}`
    : `${description.slice(0, end)}\n\n${text}${description.slice(end)}`;
}

type JsonObject = Record<string, unknown>;

const asObject = (value: unknown): JsonObject | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as JsonObject : undefined;

/** The input schema of upload-asset, with what is true here about a local path. */
export function uploadSchema<S>(schema: S, routes: UploadRoutes): S {
  const request = asObject(asObject(asObject(schema)?.["properties"])?.["upload_request"]);
  const file = asObject(asObject(request?.["properties"])?.["file"]);
  const description = file?.["description"];
  if (typeof description !== "string" || !description.includes(GENERATED_FILE_FIELD_ITEM)) return schema;
  const shown = {
    ...file,
    description: description.replace(GENERATED_FILE_FIELD_ITEM, readsPaths(routes) ? FILE_FIELD_ITEM : ""),
  };
  return {
    ...schema,
    properties: {
      ...asObject(asObject(schema)?.["properties"]),
      upload_request: { ...request, properties: { ...asObject(request?.["properties"]), file: shown } },
    },
  };
}

/** The definition of an upload tool with the text above; any other tool as it is. */
export function uploadDefinition<D extends { description?: string; inputSchema?: unknown }>(
  name: string,
  definition: D,
  routes: UploadRoutes,
): D {
  const { description = "" } = definition;
  if (name === UPLOAD_ASSET_TOOL) {
    return {
      ...definition,
      description: afterFirstParagraph(description.replace(GENERATED_LOCAL_PATH_LINE, ""), localFileText(routes)),
      ...(definition.inputSchema === undefined ? {} : { inputSchema: uploadSchema(definition.inputSchema, routes) }),
    };
  }
  if (name === UPLOAD_FROM_DEVICE_TOOL || (name === SIGN_UPLOAD_TOOL && routes.sign)) {
    return { ...definition, description: afterFirstParagraph(description, localFileText(routes)) };
  }
  return definition;
}

// ── The tool a call runs ───────────────────────────────────────────

/** The tool a call runs, by its name or through execute_tool, and the arguments it gets. */
export function calledTool(
  params: unknown,
  { dynamicTools }: Pick<UploadContext, "dynamicTools">,
): { name: string; args: unknown } | undefined {
  const { name, arguments: args } =
    (params ?? {}) as { name?: unknown; arguments?: { name?: unknown; arguments?: unknown } };
  if (typeof name !== "string") return undefined;
  if (!dynamicTools || name !== EXECUTE_TOOL) return { name, args };
  return typeof args?.name === "string" && dynamicTools.has(args.name)
    ? { name: args.name, args: args.arguments }
    : undefined;
}
