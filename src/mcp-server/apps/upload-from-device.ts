/*
 * Model-visible tool that opens the upload app as a file picker.
 */

import * as z from "zod";
import type { ToolDefinition } from "../tools.js";
import { appUri } from "./uri.js";

export const UPLOAD_FROM_DEVICE_TOOL = "upload-from-device";

/** The tool that signs the picker's uploads (server.extensions.ts). */
export const SIGN_UPLOAD_TOOL = "sign-upload";

export const UPLOAD_ASSET_TOOL = "upload-asset";

/** The largest file the picker takes, in megabytes. */
export const PICKER_MAX_FILE_MB = 100;

const args = {
  asset_folder: z.string().optional().describe(
    "Folder to put the uploaded files in. Leave it out unless the user named a folder.",
  ),
  tags: z.array(z.string()).optional().describe(
    "Tags to add to every uploaded file. Leave it out unless the user asked for tags.",
  ),
};

// The tool's app, spread in so it compiles against the generated tool type.
const uploadApp = {
  _meta: { ui: { resourceUri: appUri("asset-upload", UPLOAD_FROM_DEVICE_TOOL) } },
};

export const tool$uploadFromDevice: ToolDefinition<typeof args> = {
  name: UPLOAD_FROM_DEVICE_TOOL,
  description:
    "Opens a file picker in the chat, where the user chooses files from their own device, such as a computer or a phone, and uploads them to Cloudinary.\n\n"
    + "It uploads nothing itself and returns at once. The user picks or drops one or several files in the view, and the view sends them straight to Cloudinary "
    + `(up to ${PICKER_MAX_FILE_MB} MB each).\n\n`
    + "After calling it, tell the user in one short sentence to choose the files in the view. Do not say that anything was uploaded.",
  // Same scopes as upload-asset: the flow it starts adds files to the account.
  scopes: ["librarian", "builder"],
  args,
  annotations: {
    title: "Upload From Device",
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    // The call itself changes nothing, but the flow it starts adds files to the account, so it is not offered as a read-only tool.
    readOnlyHint: false,
  },
  ...uploadApp,
  // picker.ts writes what the model reads.
  tool: () => ({ content: [{ type: "text", text: "Nothing has been uploaded yet." }] }),
};
