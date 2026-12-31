/*
 * Where the file picker is listed, and what its call answers.
 */

import type { CallToolResult } from "@modelcontextprotocol/server";
import { UPLOAD_FROM_DEVICE_TOOL } from "./upload-from-device.js";
import { calledTool, localFileText, type UploadContext, uploadRoutesOf } from "./upload-routes.js";

// Facts only: what to tell the user is in the tool's description and in the server instructions.
export const PICKER_OPEN_TEXT =
  "A file picker is now open in an interactive Cloudinary view in the chat. Nothing has been uploaded yet. "
  + "The view uploads the files the user chooses there by itself, so upload-asset is not needed for them.";

// For a client that does not say whether it shows apps.
const PICKER_IF_SHOWN =
  "Nothing has been uploaded yet. If a file picker is shown in the chat, it uploads the files the user chooses there by itself. If none is shown, upload the file another way. ";

const NO_VIEW = "This client can't show the file picker, so nothing was uploaded. ";
const NO_SIGNING = "The file picker can't upload on this connection, so nothing was uploaded. ";

const answer = (text: string, isError: boolean): CallToolResult => ({
  content: [{ type: "text", text }],
  ...(isError ? { isError } : {}),
});

/** Lists the picker only where it can open and upload, and says in its answer what happens next. */
export function attachPicker(context: UploadContext): void {
  const { server } = context.server;

  server.use("tools/list", async (request, ctx, next) => {
    const result = await next(request, ctx);
    const tools = (result as { tools?: unknown }).tools;
    if (!Array.isArray(tools) || (await uploadRoutesOf(context, ctx)).picker) return result;
    return { ...result, tools: tools.filter((tool) => tool.name !== UPLOAD_FROM_DEVICE_TOOL) };
  });

  server.use("tools/call", async (request, ctx, next) => {
    if (calledTool(request.params, context)?.name !== UPLOAD_FROM_DEVICE_TOOL) return next(request, ctx);
    const routes = await uploadRoutesOf(context, ctx);
    if (!routes.picker) {
      return routes.views === "no"
        ? answer(NO_VIEW + localFileText(routes), false)
        : answer(NO_SIGNING + localFileText(routes), true);
    }
    const result = await next(request, ctx);
    if ((result as CallToolResult).isError) return result;
    const text = routes.views === "yes" ? PICKER_OPEN_TEXT : PICKER_IF_SHOWN + localFileText({ ...routes, picker: false });
    return { ...result, content: [{ type: "text", text }] };
  });
}
