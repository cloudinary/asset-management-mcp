/*
 * Server metadata and instructions returned in the MCP initialize response.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import type { Implementation } from "@modelcontextprotocol/sdk/types.js";
import { isRemoteMCP } from "../hooks/runtimeMode.js";

const ICON_BASE =
  "https://cloudinary-res.cloudinary.com/image/upload/docsite/brand-assets";

export const serverInfo: Omit<Implementation, "name" | "version"> = {
  title: "Cloudinary Asset Management",
  description:
    "Upload, generate, organize, search, and transform images, videos, and files with AI-powered tools.",
  websiteUrl: "https://cloudinary.com/documentation/cloudinary_llm_mcp",
  icons: [32, 96, 192].map((size) => ({
    src: `${ICON_BASE}/cloudinary_favicon_${size}x${size}.png`,
    mimeType: "image/png",
    sizes: [`${size}x${size}`],
  })),
};

// When the server lists upload-from-computer, a file on the user's computer
// goes through it in both modes: it opens a view where the user picks the
// files, and upload-asset refuses local paths (apps/local-file-guard.ts).
// Without it (upload app off, --tool, dynamic mode) local mode reads a
// file:// path and a hosted server cannot reach the file at all.
function uploadGuidance(uploadFromComputer: boolean): string {
  const hosted = isRemoteMCP();
  const localFile = uploadFromComputer
    ? "For a file on the user's computer, always call upload-from-computer: it opens a view in the chat where the user picks the files, and the view uploads them. "
      + "It uploads nothing by itself, so tell the user in one short sentence to choose the files there, and do not say that anything was uploaded."
    : hosted
    ? "This server cannot read files on the user's computer: ask the user for a public HTTPS URL of the file."
    : "For a local file, pass its path as file:///absolute/path.";
  return "- Uploading: upload-asset accepts an HTTPS URL, a private S3 or Google Storage bucket URL, or an FTP address. "
    + localFile
    + (hosted ? " Paths inside the assistant's own sandbox are not reachable." : "");
}

// The tools that can show their result in a view, in the order the
// instructions name them. upload-from-computer has its own line above.
const VIEW_TOOLS = [
  "list-images",
  "list-videos",
  "list-files",
  "search-assets",
  "get-asset-details",
  "upload-asset",
];

const listed = (names: string[]): string =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

// Only for the tools whose app this server offers: with the apps turned off
// (--mcp-apps) no result opens in a view, and the line is left out.
function viewGuidance(viewTools: ReadonlySet<string>): string {
  const names = VIEW_TOOLS.filter((name) => viewTools.has(name));
  if (names.length === 0) return "";
  return `\n- Interactive views: on a host that supports MCP Apps, ${listed(names)} can show their result to the user in an interactive view. When the view is shown, the user already sees everything in it, so do not repeat the result in your reply: no markdown images, no image links, no table and no list of the assets. The whole reply is one short, inviting sentence that offers a next step. On a host without that view, present the result as usual.`;
}

export function buildInstructions(
  opts: { uploadFromComputer: boolean; viewTools?: ReadonlySet<string> },
): string {
  const viewTools = opts.viewTools ?? new Set(VIEW_TOOLS);
  // "Click one" fits only a server that shows the gallery.
  const example = viewTools.has("list-images") || viewTools.has("search-assets")
    ? "Here are your latest images. Click one you like and tell me what you'd like to do with it, maybe a crop for Instagram?"
    : "Want me to crop one of them for Instagram?";
  return `Cloudinary Asset Management: store, find, edit, transform and generate images and videos in the user's Cloudinary account.

- Creating images: when the user wants a new image or a variation of an existing one, use generate-image (from a text prompt) or generate-image-from-images (a prompt plus up to 4 reference images by URL or asset_id). The result is saved directly to the account, ready to deliver and transform, with no separate upload step. Use model.mode "auto" unless the user names a model.
${uploadGuidance(opts.uploadFromComputer)}
- Finding: search-assets is the main entry point (tags, folder, format, metadata, dates) and returns the asset_id and public_id other tools need. visual-search-assets finds images by a text description or a similar image. list-images, list-videos and list-files are for plain listing.
- Identifiers: get-asset-details, asset-update and delete-asset take asset_id; manage-asset-tags, asset-rename and transform-asset take public_id.
- Transforming: transform-asset creates derived versions (resize, crop, format, effects). Call get-tx-reference once per session first for valid syntax.${viewGuidance(viewTools)}
- Next steps: after you show, find, upload, generate or transform assets, offer one next step as a question, for example "${example}" Fit it to what this user has been doing in the conversation and what you know about how they work; with nothing to go on, offer to transform, tag or share. Offer only what your available tools can do. Skip the offer after an error or an empty result, or when the user already said what comes next, and wait for the answer before you start.
- Overwrites: upload-asset replaces an existing public_id by default, and delete-asset is permanent. Confirm with the user first.
- Docs: https://cloudinary.com/documentation/llms.txt indexes all Cloudinary docs; append .md to a documentation URL for Markdown.`;
}

// What the server starts with (server.ts). registerMCPExtensions swaps in
// the text for the tools the server really lists, with attachInstructions.
export const instructions = buildInstructions({ uploadFromComputer: true });

// Answers initialize (and server/discover, its 2026-07-28 counterpart) with
// these instructions. The generated server.ts passes the constructor a fixed
// text, before it is known which tools get registered.
export function attachInstructions(server: McpServer, text: string): void {
  for (const method of ["initialize", "server/discover"]) {
    server.server.use(method, async (request, ctx, next) => ({
      ...await next(request, ctx),
      instructions: text,
    }));
  }
}
