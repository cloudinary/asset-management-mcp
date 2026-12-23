/*
 * App-only tool that signs preview URLs for assets of the `authenticated`
 * delivery type: the asset gallery's card thumbnails, and the large preview
 * of the asset details screen and of the upload screen's result.
 *
 * A preview is the asset's delivery URL with a transformation added. For an
 * authenticated asset that URL needs a signature, and the signature needs the
 * API secret, which the app must never hold. So the server signs, and only for
 * a closed list of fixed transformations (the variants below): never a
 * transformation or size the caller chooses.
 */

import { createHash } from "node:crypto";
import { z } from "zod";
import type { CloudinaryAssetMgmtCore } from "../../core.js";
import { CloudConfig } from "../../hooks/cloudConfig.js";
import type { ToolDefinition } from "../tools.js";

export const SIGNED_THUMBNAILS_TOOL = "get-signed-thumbnails";

// The gallery card thumbnail size (thumbUrl(url, 300, 225, r) in the app).
const THUMB_W = 300;
const THUMB_H = 225;

// The details view's preview (previewUrl in SHARED_JS_DETAILS_VIEW,
// app-shared.ts): the longest side, and the size of an audio waveform.
const PREVIEW_MAX = 1000;
const WAVEFORM_W = 1000;
const WAVEFORM_H = 200;

/** What a call signs: the gallery thumbnail (the default) or the details preview. */
export const SIGN_VARIANTS = ["thumbnail", "preview"] as const;
export type SignVariant = typeof SIGN_VARIANTS[number];

// The API's own max_results limit, so one call covers any page.
const MAX_ASSETS = 500;

const assetSchema = z.object({
  public_id: z.string().min(1),
  resource_type: z.string(),
  type: z.string(),
  version: z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)])
    .optional(),
  format: z.string().regex(/^[A-Za-z0-9]+$/).optional(),
  is_audio: z.boolean().optional(),
});

type ThumbAsset = z.infer<typeof assetSchema>;

// File extensions Cloudinary delivers as video or audio.
const MEDIA_FORMATS: ReadonlySet<string> = new Set([
  "3g2", "3gp", "avi", "flv", "m2ts", "m3u8", "m4v", "mkv", "mov", "mp4",
  "mpd", "mpeg", "mpg", "mts", "mxf", "ogv", "ts", "webm", "wmv",
  "aac", "aiff", "amr", "flac", "m4a", "mp3", "ogg", "opus", "wav", "wma",
]);

/**
 * A delivery URL signature, as documented in
 * https://cloudinary.com/documentation/delivery_url_signatures: the URL part
 * that follows the signature, then the API secret, hashed with SHA-1 (the SDK
 * default; Cloudinary accepts SHA-1 and SHA-256), URL-safe base64, first 8
 * characters.
 */
export function deliverySignature(toSign: string, apiSecret: string): string {
  return createHash("sha1").update(toSign + apiSecret).digest("base64url")
    .slice(0, 8);
}

// The public ID as Cloudinary writes it in its own URLs: the signature covers
// the path exactly as it appears there. Only / and : stay as they are.
// encodeURIComponent leaves ! ' ( ) * ~ unescaped, but Cloudinary encodes
// them, so they are encoded here too.
function encodePublicId(publicId: string): string {
  return encodeURIComponent(publicId)
    .replace(/%2F/gi, "/")
    .replace(/%3A/gi, ":")
    .replace(
      /[!'()*~]/g,
      (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
    );
}

// Formats that can be transparent: their still is a PNG, the rest a JPEG.
const ALPHA_FORMATS: ReadonlySet<string> = new Set([
  "png", "gif", "webp", "avif", "svg", "ico", "tiff", "tif", "psd", "ai", "eps",
]);

/**
 * The delivery format of a signed image: always a fixed still format, never
 * f_auto. A signature covers the path after it, not the resource type before
 * it, so the same signed path also works under /video/. With f_auto that
 * could deliver a whole video; with f_jpg or f_png it is one frame at most,
 * whatever the public ID and the extension say.
 */
function stillFormat(format: string): string {
  return ALPHA_FORMATS.has(format) ? "f_png" : "f_jpg";
}

/**
 * The transformation of the gallery card thumbnail: thumbUrl in app-shared.ts
 * with a fixed still format in place of f_auto.
 */
function thumbnailTransformation(asset: ThumbAsset, format: string): string | null {
  const size = `w_${THUMB_W},h_${THUMB_H}`;
  if (asset.resource_type === "video" && asset.is_audio) {
    return `c_scale,${size}/fl_waveform,b_transparent,co_rgb:3448c5`;
  }
  if (asset.resource_type === "video") return `c_fill,g_auto,${size},so_auto,f_jpg,q_auto`;
  if (asset.resource_type === "image" && format === "pdf") return `c_fill,${size},pg_1,f_jpg,q_auto`;
  if (asset.resource_type === "image") return `c_fill,g_auto,${size},${stillFormat(format)},q_auto`;
  return null;
}

/**
 * The transformation of the details view's preview: the whole asset within
 * a fixed box, never cropped: previewUrl in SHARED_JS_DETAILS_VIEW
 * (app-shared.ts) with a fixed still format in place of f_auto.
 */
function previewTransformation(asset: ThumbAsset, format: string): string | null {
  const limit = `c_limit,w_${PREVIEW_MAX},h_${PREVIEW_MAX}`;
  if (asset.resource_type === "video" && asset.is_audio) {
    return `c_scale,w_${WAVEFORM_W},h_${WAVEFORM_H}/fl_waveform,b_transparent,co_rgb:3448c5`;
  }
  if (asset.resource_type === "video") return `${limit},so_auto,f_jpg,q_auto`;
  if (asset.resource_type === "image" && format === "pdf") return `${limit},pg_1,f_jpg,q_auto`;
  if (asset.resource_type === "image") return `${limit},${stillFormat(format)},q_auto`;
  return null;
}

/**
 * The URL part after the signature: transformation, version, public ID and
 * extension.
 */
function signedPath(asset: ThumbAsset, variant: SignVariant): string | null {
  // Without a version segment the public ID would follow the transformation
  // directly, and a public ID that starts like a transformation ("e_blur/id")
  // would be signed as one. Every list, search, details and upload result
  // carries a version, so an asset without one is not signed.
  if (asset.version == null) return null;
  const format = (asset.format ?? "").toLowerCase();
  // A signature covers the path after it, not the resource type before it.
  // An "image" with a video or audio extension would be signed with the
  // image transformation, and that signature also opens the same path under
  // /video/: the whole video, not a frame of it. So it is not signed.
  if (asset.resource_type === "image" && MEDIA_FORMATS.has(format)) return null;
  const tx = variant === "preview"
    ? previewTransformation(asset, format)
    : thumbnailTransformation(asset, format);
  if (!tx) return null;
  // A waveform is a picture of the sound, delivered as PNG.
  const ext = asset.resource_type === "video" && asset.is_audio ? "png" : format;
  const id = encodePublicId(asset.public_id) + (ext ? `.${ext}` : "");
  return [tx, `v${asset.version}`, id].join("/");
}

export function signedThumbnailUrl(
  asset: ThumbAsset,
  cloudName: string,
  apiSecret: string,
  variant: SignVariant = "thumbnail",
): string | null {
  // Only the authenticated type is opened by a signature. Private assets and
  // access-controlled assets need other credentials.
  if (asset.type !== "authenticated") return null;
  const path = signedPath(asset, variant);
  if (!path) return null;
  const sig = deliverySignature(path, apiSecret);
  return `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/${asset.resource_type}/authenticated/s--${sig}--/${path}`;
}

/**
 * The cloud name, API key and API secret, with the same precedence as
 * CloudinaryAuthHook: an OAuth token wins (and has no secret), then the
 * server's own credentials override the environment.
 */
export async function signingCredentials(
  client: CloudinaryAssetMgmtCore,
): Promise<{ cloudName: string; apiKey: string; apiSecret: string } | null> {
  const config = new CloudConfig();
  const source = client._options.security;
  const security = typeof source === "function" ? await source() : source;
  if (security?.oauth2) return null;
  const apiSecret = security?.cloudinaryAuth?.api_secret || config.apiSecret;
  const apiKey = security?.cloudinaryAuth?.api_key || config.apiKey;
  const cloudName = client._options.cloud_name || config.cloudName;
  if (!apiSecret || !cloudName) return null;
  return { cloudName, apiKey, apiSecret };
}

const signArgs = {
  assets: z.array(assetSchema).min(1).max(MAX_ASSETS).describe(
    "Assets as the list, search or details result returned them",
  ),
  variant: z.enum(SIGN_VARIANTS).optional().describe(
    "thumbnail: the gallery card (the default). preview: the larger preview of the asset details view.",
  ),
};

export const tool$getSignedThumbnails: ToolDefinition<typeof signArgs> = {
  name: SIGNED_THUMBNAILS_TOOL,
  description:
    "Used by the asset gallery, asset details and asset upload apps only. Returns signed thumbnail or preview URLs for assets of the authenticated delivery type, in the order given, with null for an asset it cannot sign.",
  // Same scope as the tools that open the gallery and the details screen.
  // upload-asset needs librarian too, so it exists wherever that does.
  scopes: ["librarian"],
  args: signArgs,
  annotations: {
    title: "Sign App Previews",
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: true,
  },
  // MCP Apps (2026-01-26): a host keeps an app-only tool out of the model's
  // tool list and lets only this server's app call it.
  _meta: { ui: { visibility: ["app"] } },
  tool: async (client, args) => {
    let creds: Awaited<ReturnType<typeof signingCredentials>>;
    try {
      creds = await signingCredentials(client);
    } catch {
      creds = null;
    }
    if (!creds) {
      return {
        content: [{
          type: "text",
          text:
            "Signed thumbnails need the API key and secret on this server (local mode).",
        }],
        isError: true,
      };
    }
    const { cloudName, apiSecret } = creds;
    const variant = args.variant ?? "thumbnail";
    const urls = args.assets.map((a) =>
      signedThumbnailUrl(a, cloudName, apiSecret, variant)
    );
    return { content: [{ type: "text", text: JSON.stringify({ urls }) }] };
  },
};
