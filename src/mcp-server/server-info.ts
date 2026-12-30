/*
 * Server metadata and instructions returned in the MCP initialize response.
 */

import type { Implementation } from "@modelcontextprotocol/sdk/types.js";
import {
  localFileText,
  NO_PICKER_WARNING,
  type UploadContext,
  uploadRoutesOf,
} from "./apps/upload-routes.js";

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

const REMOTE_SOURCES =
  "upload-asset accepts an HTTPS URL, a private S3 or Google Storage bucket URL, or an FTP address.";

// The tools that can show their result in a view, in the order the instructions name them. upload-from-device has its own line above.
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

// Only for the tools whose app this server offers: with the apps turned off (--mcp-apps) no result opens in a view, and the line is left out.
function viewGuidance(viewTools: ReadonlySet<string>): string {
  const names = VIEW_TOOLS.filter((name) => viewTools.has(name));
  if (names.length === 0) return "";
  return `\n- Interactive views: on a host that supports MCP Apps, ${listed(names)} can show their result to the user in an interactive view. When the view is shown, the user already sees everything in it, so do not repeat the result in your reply: no markdown images, no image links, no table and no list of the assets. The whole reply is one short, inviting sentence that offers a next step. On a host without that view, present the result as usual.`;
}

export function buildInstructions(
  viewTools: ReadonlySet<string> = new Set(),
  uploading: string = REMOTE_SOURCES,
): string {
  // "Click one" fits only a server that shows the gallery.
  const example = viewTools.has("list-images") || viewTools.has("search-assets")
    ? "Here are your latest images. Click one you like and tell me what you'd like to do with it, maybe a crop for Instagram?"
    : "Want me to crop one of them for Instagram?";
  return `Cloudinary Asset Management: store, find, edit, transform and generate images and videos in the user's Cloudinary account.

- Creating images: when the user wants a new image or a variation of an existing one, use generate-image (from a text prompt) or generate-image-from-images (a prompt plus up to 4 reference images by URL or asset_id). The result is saved directly to the account, ready to deliver and transform, with no separate upload step. Use model.mode "auto" unless the user names a model.
- Uploading: ${uploading}
- Finding: search-assets is the main entry point (tags, folder, format, metadata, dates) and returns the asset_id and public_id other tools need. visual-search-assets finds images by a text description or a similar image. list-images, list-videos and list-files are for plain listing.
- Identifiers: get-asset-details, asset-update and delete-asset take asset_id; manage-asset-tags, asset-rename and transform-asset take public_id.
- Transforming: transform-asset creates derived versions (resize, crop, format, effects). Call get-tx-reference once per session first for valid syntax.${viewGuidance(viewTools)}
- Next steps: after you show, find, upload, generate or transform assets, offer one next step as a question, for example "${example}" Fit it to what this user has been doing in the conversation and what you know about how they work; with nothing to go on, offer to transform, tag or share. Offer only what your available tools can do. Make no offer in the middle of a larger task, after an error or an empty result, or when the user already said what comes next, and wait for the answer before you start.
- Overwrites: upload-asset replaces an existing public_id by default, and delete-asset is permanent. Confirm with the user first.
- Docs: https://cloudinary.com/documentation/llms.txt indexes all Cloudinary docs; append .md to a documentation URL for Markdown.`;
}

// What a server says until a client connects (server.ts).
export const instructions = buildInstructions();

// Writes the instructions when a client connects: only then the server knows its tools, its sign-in and what the client shows.
export function attachInstructions(uploads: UploadContext, viewTools: ReadonlySet<string>): void {
  for (const method of ["initialize", "server/discover"] as const) {
    uploads.server.server.use(method, async (request, ctx, next) => {
      const result = await next(request, ctx);
      const routes = await uploadRoutesOf(uploads, ctx);
      const uploading = [
        ...(routes.upload ? [REMOTE_SOURCES] : []),
        localFileText(routes),
        // A client that says so only here has a tool list that still shows the picker.
        ...(method === "initialize" && routes.views === "no" && routes.pickerListed ? [NO_PICKER_WARNING] : []),
      ].join(" ");
      return { ...result, instructions: buildInstructions(routes.views === "no" ? new Set() : viewTools, uploading) };
    });
  }
}
