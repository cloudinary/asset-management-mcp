/*
 * Model-visible tool that opens the upload app as a file picker.
 */

import * as z from "zod";
import { isRemoteMCP } from "../../hooks/runtimeMode.js";
import type { ToolDefinition } from "../tools.js";
import { appUri } from "./uri.js";

export const UPLOAD_FROM_DEVICE_TOOL = "upload-from-device";

/** The largest file the picker takes, in megabytes. */
export const PICKER_MAX_FILE_MB = 100;

// Facts only: what to tell the user is in the tool's description and in the server instructions.
export const PICKER_OPEN_TEXT =
  "A file picker is now open in an interactive Cloudinary view in the chat. Nothing has been uploaded yet. "
  + "The view uploads the files the user chooses there by itself, so upload-asset is not needed for them.";

export const NO_PICKER_TEXT_LOCAL =
  "This client cannot show the file picker, so nothing was uploaded. "
  + "Upload the file with upload-asset instead and pass its path as file:///absolute/path. Ask the user for the path if you do not have it.";

export const NO_PICKER_TEXT_HOSTED =
  "This client cannot show the file picker, and this server cannot read files on the user's device, so nothing was uploaded. "
  + "Ask the user for a public HTTPS URL of the file and pass it to upload-asset.";

// For a client that does not say whether it shows apps.
const PICKER_IF_SHOWN =
  "Nothing has been uploaded yet. "
  + "If a file picker view is shown in the chat, it uploads the files the user chooses there by itself, so upload-asset is not needed for them. ";

export const PICKER_UNKNOWN_TEXT_LOCAL = PICKER_IF_SHOWN
  + "If no view is shown, this client cannot show it: upload the file with upload-asset and pass its path as file:///absolute/path. "
  + "Ask the user for the path if you do not have it.";

export const PICKER_UNKNOWN_TEXT_HOSTED = PICKER_IF_SHOWN
  + "If no view is shown, this client cannot show it, and this server cannot read files on the user's device: "
  + "ask the user for a public HTTPS URL of the file and pass it to upload-asset.";

const args = {
  asset_folder: z.string().optional().describe(
    "Folder to put the uploaded files in. Leave it out unless the user named a folder.",
  ),
  tags: z.array(z.string()).optional().describe(
    "Tags to add to every uploaded file. Leave it out unless the user asked for tags.",
  ),
};

export const tool$uploadFromDevice: ToolDefinition<typeof args> = {
  name: UPLOAD_FROM_DEVICE_TOOL,
  description:
    "Opens a file picker in the chat so the user can upload files from their own device, such as a computer or a phone, to Cloudinary.\n\n"
    + "Use it whenever the user asks to upload a file that is on their computer, phone or other device: a local file, a path on their machine, a file on their desktop, or a chat attachment you cannot reach. "
    + "It uploads nothing itself and returns at once. The user picks or drops one or several files in the view, and the view sends them straight to Cloudinary "
    + `(up to ${PICKER_MAX_FILE_MB} MB each).\n\n`
    + "After calling it, tell the user in one short sentence to choose the files in the view. Do not say that anything was uploaded.\n\n"
    + "For a file that is already at a URL, use upload-asset.",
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
  _meta: {
    ui: { resourceUri: appUri("asset-upload", UPLOAD_FROM_DEVICE_TOOL) },
  },
  tool: () => ({
    content: [{
      type: "text",
      text: isRemoteMCP() ? NO_PICKER_TEXT_HOSTED : NO_PICKER_TEXT_LOCAL,
    }],
  }),
};
