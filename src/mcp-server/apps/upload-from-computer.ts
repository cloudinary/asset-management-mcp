/*
 * Model-visible tool that opens the upload app as a file picker.
 *
 * Why a tool: an MCP App opens only through a tool call, and a host shows it
 * only for a call that succeeded (seen in Claude Desktop). upload-asset
 * cannot be that call for a file on the user's computer: a hosted server has
 * no access to the user's disk, so the call fails and no view opens. This
 * tool succeeds at once and uploads nothing. The user picks or drops files in
 * the view, and the view posts each one straight to the Cloudinary Upload API
 * with a signature from the sign-upload tool. The file never passes through
 * this server (see sign-upload.ts).
 *
 * The result is text for the model only. By default it is the text for a
 * client that cannot show the view. When the client called the tool by its
 * own name, ui-hint.ts swaps in the "picker is open" text if the client
 * declared MCP Apps support, or a text for both kinds of client if the server
 * cannot tell (a 2025-era client of the hosted server: see clientAppSupport).
 * A call through the dynamic mode's execute_tool therefore keeps the
 * fallback text, which is right: no view opens there.
 */

import * as z from "zod";
import { isRemoteMCP } from "../../hooks/runtimeMode.js";
import type { ToolDefinition } from "../tools.js";
import { appUri } from "./uri.js";

export const UPLOAD_FROM_COMPUTER_TOOL = "upload-from-computer";

/**
 * The largest file the picker takes, in megabytes. The app checks it before
 * it uploads the file (MAX_FILE_BYTES in asset-upload-app.ts), and the drop
 * zone and this tool's description name it.
 *
 * The file goes from the app straight to the Upload API in one request, and
 * the Upload API takes up to 100 MB in one request: a larger file needs a
 * chunked upload
 * (https://cloudinary.com/documentation/image_upload_api_reference_upload).
 * The account's plan can set a lower limit; Cloudinary's answer then says so.
 */
export const PICKER_MAX_FILE_MB = 100;

// The offer comes before the upload: when it ends the view can only leave a
// note for the user's next message, so the assistant cannot offer it then.
const AFTER_UPLOAD_OFFER =
  "In the same sentence, name one or two things you can do with the files once they are uploaded, chosen from what this user did or asked for in this conversation, or else transform, tag or share them. ";

export const PICKER_OPEN_TEXT =
  "Note for the assistant: a file picker is now open in an interactive Cloudinary view in the chat. Nothing has been uploaded yet. "
  + "Tell the user, in one short sentence, to choose or drop their files in that view. "
  + AFTER_UPLOAD_OFFER
  + "The view uploads the files itself: do not call upload-asset for them, and do not say that anything was uploaded.";

export const NO_PICKER_TEXT_LOCAL =
  "This client cannot show the file picker, so nothing was uploaded. "
  + "Upload the file with upload-asset instead and pass its path as file:///absolute/path. Ask the user for the path if you do not have it.";

export const NO_PICKER_TEXT_HOSTED =
  "This client cannot show the file picker, and this server cannot read files on the user's computer, so nothing was uploaded. "
  + "Ask the user for a public HTTPS URL of the file and pass it to upload-asset.";

// For a client whose capabilities the server does not know: true whether or
// not the view opens, and it says what to do in each case.
const PICKER_IF_SHOWN =
  "Note for the assistant: nothing has been uploaded yet. "
  + "If a file picker view is shown in the chat, tell the user in one short sentence to choose their files there. "
  + AFTER_UPLOAD_OFFER
  + "The view uploads them itself: do not call upload-asset for them, and do not say that anything was uploaded. ";

export const PICKER_UNKNOWN_TEXT_LOCAL = PICKER_IF_SHOWN
  + "If no view is shown, this client cannot show it: upload the file with upload-asset and pass its path as file:///absolute/path. "
  + "Ask the user for the path if you do not have it.";

export const PICKER_UNKNOWN_TEXT_HOSTED = PICKER_IF_SHOWN
  + "If no view is shown, this client cannot show it, and this server cannot read files on the user's computer: "
  + "ask the user for a public HTTPS URL of the file and pass it to upload-asset.";

const args = {
  asset_folder: z.string().optional().describe(
    "Folder to put the uploaded files in. Leave it out unless the user named a folder.",
  ),
  tags: z.array(z.string()).optional().describe(
    "Tags to add to every uploaded file. Leave it out unless the user asked for tags.",
  ),
};

export const tool$uploadFromComputer: ToolDefinition<typeof args> = {
  name: UPLOAD_FROM_COMPUTER_TOOL,
  description:
    "Opens a file picker in the chat so the user can upload files from their own computer to Cloudinary.\n\n"
    + "Use it whenever the user asks to upload a file that is on their computer or device: a local file, a path on their machine, a file on their desktop, or a chat attachment you cannot reach. "
    + "It uploads nothing itself and returns at once. The user picks or drops one or several files in the view, and the view sends them straight to Cloudinary "
    + `(up to ${PICKER_MAX_FILE_MB} MB each).\n\n`
    + "After calling it, tell the user in one short sentence to choose the files in the view. Do not say that anything was uploaded.\n\n"
    + "For a file that is already at a URL, use upload-asset.",
  // Same scopes as upload-asset: the flow it starts adds files to the account.
  scopes: ["librarian", "builder"],
  args,
  annotations: {
    title: "Upload From Computer",
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    // The call itself changes nothing, but the flow it starts adds files to
    // the account, so it is not offered as a read-only tool.
    readOnlyHint: false,
  },
  _meta: {
    ui: { resourceUri: appUri("asset-upload", UPLOAD_FROM_COMPUTER_TOOL) },
  },
  tool: () => ({
    content: [{
      type: "text",
      text: isRemoteMCP() ? NO_PICKER_TEXT_HOSTED : NO_PICKER_TEXT_LOCAL,
    }],
  }),
};
