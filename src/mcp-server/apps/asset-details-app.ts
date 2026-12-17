/*
 * MCP App that shows one Cloudinary asset. Attached to the
 * get-asset-details tool.
 *
 * Layout: the name and the main actions, a large preview next to the four
 * facts people look for first, then five closed rows (Links, Metadata,
 * Analysis, Versions and derived assets, JSON) that hold everything else.
 * Colors, font and theme follow the host, like the gallery.
 */

import {
  SHARED_CSS_TOKENS,
  SHARED_CSS_COMPONENTS,
  SHARED_CSS_HOST_COLORS,
  SHARED_JS_ICONS,
  SHARED_JS_MCP_CLIENT,
  SHARED_JS_HELPERS,
  SHARED_JS_HOST_CONTEXT,
  SHARED_JS_ASSET_ACTIONS,
  SHARED_JS_TELEMETRY,
} from "./app-shared.js";
import { injectToolName } from "./uri.js";

export function getAssetDetailsHtml(toolName?: string): string {
  return injectToolName(ASSET_DETAILS_HTML, toolName);
}

const ASSET_DETAILS_CSS = /* css */ `
:root { --app-link: var(--cld-accent); --app-on-accent: #ffffff; }
/* The dark accent is a light blue: dark text on it reads better than white. */
[data-theme="dark"] { --app-link: var(--cld-primary-light); --app-on-accent: #06121f; }
body { padding: var(--cld-sp-lg); }
button { font: inherit; cursor: pointer; }
a { color: var(--app-link); }
button:focus-visible, a:focus-visible, .json:focus-visible {
  outline: 2px solid var(--cld-accent); outline-offset: 2px;
}
svg.ic {
  width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2;
  stroke-linecap: round; stroke-linejoin: round; flex: none;
}

.details {
  max-width: 860px; margin: 0 auto;
  display: flex; flex-direction: column; gap: var(--cld-sp-lg);
}

/* ── Header ── */
.head {
  display: flex; flex-wrap: wrap; gap: var(--cld-sp-sm);
  align-items: center; justify-content: space-between;
}
.head-text { min-width: 0; flex: 1 1 260px; }
.name {
  font-size: 20px; line-height: 28px; font-weight: 600;
  color: var(--app-text); overflow-wrap: anywhere;
}
.sub { color: var(--app-text2); font-size: 13px; }
.head-actions { display: flex; gap: var(--cld-sp-xs); }
.btn {
  height: 40px; border-radius: var(--cld-radius); font-weight: 600;
  display: inline-flex; align-items: center; justify-content: center;
  white-space: nowrap;
}
.btn-primary {
  padding: 0 var(--cld-sp-md); border: 0;
  background: var(--cld-accent); color: var(--app-on-accent);
}
.btn-primary:hover { background: var(--cld-primary-light); }
.btn-icon {
  width: 40px; padding: 0; border: 1px solid var(--app-border);
  background: transparent; color: var(--app-text);
}
.btn-icon:hover, .btn-icon[aria-expanded="true"] { background: var(--app-sunken); }
.btn-small {
  height: 32px; padding: 0 var(--cld-sp-sm); border-radius: var(--cld-radius);
  border: 1px solid var(--app-border); background: transparent;
  color: var(--app-text); font-size: 13px; font-weight: 500; white-space: nowrap;
}
.btn-small:hover { background: var(--app-sunken); }

/* ── Preview and facts ── */
.top { display: flex; flex-wrap: wrap; gap: var(--cld-sp-lg); }
.preview {
  flex: 3 1 320px; min-width: 0; aspect-ratio: 3 / 2;
  border-radius: var(--cld-radius); background: var(--app-sunken); overflow: hidden;
  display: flex; align-items: center; justify-content: center;
}
.preview-media { width: 100%; height: 100%; object-fit: contain; display: block; }
video.preview-media { background: #000; }
.audio-wrap {
  width: 100%; padding: var(--cld-sp-md);
  display: flex; flex-direction: column; align-items: center; gap: var(--cld-sp-sm);
}
.audio-wrap img { width: 100%; max-height: 120px; object-fit: contain; display: block; }
.audio-wrap audio { width: 100%; max-width: 480px; }
.no-preview, .lock {
  display: flex; flex-direction: column; align-items: center; gap: var(--cld-sp-xs);
  padding: var(--cld-sp-md); text-align: center; color: var(--app-text2);
}
.no-preview svg.ic, .lock svg.ic { width: 32px; height: 32px; stroke-width: 1.6; }
.no-preview .file-icon svg { width: 48px; height: 48px; }
.lock-title { font-weight: 600; color: var(--app-text); }
.lock-note { font-size: 13px; max-width: 220px; }

.facts, .fact-list {
  min-width: 0; display: flex; flex-direction: column; gap: var(--cld-sp-md);
}
.facts { flex: 2 1 220px; }
.fact dt { font-size: 12px; color: var(--app-text2); }
.fact dd { overflow-wrap: anywhere; }
.tags { list-style: none; display: flex; flex-wrap: wrap; gap: var(--cld-sp-xs); }
.tag {
  padding: 2px 10px; border-radius: var(--cld-radius-lg); font-size: 13px;
  background: var(--cld-chip-tag-bg); color: var(--cld-chip-tag-fg);
}

/* ── Rows ── */
.rows { border-top: 1px solid var(--app-border); }
.row { border-bottom: 1px solid var(--app-border); }
.row h2 { font: inherit; }
.row-btn {
  width: 100%; min-height: 48px; padding: 0 4px; border: 0; background: transparent;
  color: var(--app-text); display: flex; align-items: center; gap: var(--cld-sp-sm);
  text-align: left;
}
.row-btn svg.ic { width: 16px; height: 16px; transition: transform 0.15s; }
.row-btn[aria-expanded="true"] svg.ic { transform: rotate(90deg); }
.row-title { font-weight: 600; flex: 1 1 auto; }
.row-sum { color: var(--app-text2); font-size: 13px; text-align: right; }
.panel { padding: 0 4px var(--cld-sp-md) 32px; }
.group-title { font-size: 12px; font-weight: 600; color: var(--app-text); padding-top: var(--cld-sp-sm); }
.kv-row { display: flex; justify-content: space-between; gap: var(--cld-sp-md); padding: var(--cld-sp-xs) 0; }
.kv-row dt { color: var(--app-text2); min-width: 0; max-width: 50%; overflow-wrap: anywhere; }
.kv-row dd { text-align: right; min-width: 0; overflow-wrap: anywhere; }
.kv-row dd.with-action {
  display: flex; align-items: center; justify-content: flex-end;
  gap: var(--cld-sp-xs); flex-wrap: wrap; flex: none;
}
.kv-row.code { align-items: center; }
.kv-row.code dt { font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; }
.link-row {
  display: grid; grid-template-columns: 88px minmax(0, 1fr) auto;
  grid-template-areas: "label url copy";
  gap: var(--cld-sp-sm); align-items: center; padding: var(--cld-sp-xs) 0;
}
.link-row .label { grid-area: label; color: var(--app-text2); }
.link-row a { grid-area: url; overflow-wrap: anywhere; }
.link-row button { grid-area: copy; }
/* A narrow frame: the URL gets its own line under the label and button. */
@media (max-width: 520px) {
  .link-row {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "label copy" "url url";
  }
}
.swatches { display: flex; flex-wrap: wrap; gap: var(--cld-sp-sm); padding-top: var(--cld-sp-xs); }
.swatch { display: flex; align-items: center; gap: var(--cld-sp-xs); font-size: 13px; }
.swatch-box {
  width: 24px; height: 24px; border-radius: var(--cld-radius-sm);
  border: 1px solid var(--app-border); flex: none;
}
.swatch-share { color: var(--app-text2); }
.more-row { padding-top: var(--cld-sp-xs); }
.json-actions { display: flex; justify-content: flex-end; padding-top: var(--cld-sp-xs); }
.json {
  margin-top: var(--cld-sp-xs); padding: var(--cld-sp-sm); border-radius: var(--cld-radius);
  background: var(--app-sunken); color: var(--app-text); overflow: auto; max-height: 420px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12.5px; line-height: 1.5; white-space: pre;
}

/* ── More actions menu ── */
.menu {
  position: absolute; z-index: 1000; min-width: 200px;
  background: var(--app-bg); border: 1px solid var(--app-border);
  border-radius: var(--cld-radius); padding: 4px;
  box-shadow: 0 8px 28px rgba(0,0,0,0.25);
}
.menu-item {
  display: flex; align-items: center; width: 100%; padding: 8px 12px;
  border: 0; background: none; border-radius: var(--cld-radius-sm);
  color: var(--app-text); text-align: left; white-space: nowrap;
}
.menu-item:hover, .menu-item:focus-visible { background: var(--app-sunken); outline: none; }

/* ── Toast ── placed next to the control that raised it */
.toast {
  position: absolute; top: 0; right: 8px; z-index: 1001;
  background: #1a1d24; color: #fff; padding: 8px 16px; border-radius: 24px;
  font-size: 13px; font-weight: 600; box-shadow: 0 4px 16px rgba(0,0,0,0.25);
  opacity: 0; transform: translateY(-4px); pointer-events: none;
  transition: opacity 0.2s, transform 0.2s; max-width: calc(100% - 16px);
}
.toast.show { opacity: 1; transform: translateY(0); }
`;

const ASSET_DETAILS_JS = /* js */ `
var LOG_PREFIX = "[details]";
var MIN_HEIGHT = 120;
var BODY_PADDING = 20;          // px around the screen; matches the CSS
var SIGN_TOOL = "get-signed-thumbnails";
var TRACK_APP = "asset-details";
var TRACK_TOOLS = ["get-asset-details"];
var displayMode = "inline";
var pendingCall = { name: "get-asset-details", args: null };
var current = null;             // the asset on screen
var _renderTracked = false;

var app = new MCPApp({ name: "Cloudinary Asset Details", version: "1.0.0" });
// No theme switch: the screen follows the host's theme, or the system's when
// the host sends none, like the gallery. Drop a choice saved by older versions.
renderThemeToggle = function() {};
setupHostContext(app);
_themeOverride = null;
applyTheme();

var _sharedHostContextChanged = app.onhostcontextchanged;
app.onhostcontextchanged = function(ctx) {
  _sharedHostContextChanged(ctx);
  // The shared handler sets the padding to the safe-area insets alone.
  if (ctx.safeAreaInsets) {
    var s = ctx.safeAreaInsets;
    document.body.style.padding = [s.top, s.right, s.bottom, s.left].map(function(v) {
      return (BODY_PADDING + (v || 0)) + "px";
    }).join(" ");
  }
  for (var k in ctx) app.hostContext[k] = ctx[k];
  if (ctx.displayMode) displayMode = ctx.displayMode;
};

function icon(svg) { return svg.replace("<svg ", '<svg class="ic" aria-hidden="true" '); }
function plural(n, one, many) { return n + " " + (n === 1 ? one : (many || one + "s")); }
function hasValue(v) { return v !== null && v !== undefined && v !== ""; }
function assetUrl(r) { return r.secure_url || r.url || ""; }

// ── Header ──
function assetKind(r) {
  if (isAudioResource(r)) return "audio";
  if (r.resource_type === "image") return "image";
  if (r.resource_type === "video") return "video";
  return "file";
}

// "JPG image, 2400×1600, 1.8 MB"; video and audio add the duration.
function subtitle(r) {
  var fmt = String(r.format || "").toUpperCase();
  var kind = assetKind(r);
  var parts = [fmt ? fmt + " " + kind : kind.charAt(0).toUpperCase() + kind.slice(1)];
  if (r.width && r.height && kind !== "audio") parts.push(r.width + "\\u00d7" + r.height);
  if (r.duration) parts.push(fmtDuration(r.duration));
  if (r.bytes) parts.push(fmtBytes(r.bytes));
  return parts.join(", ");
}

// ── Facts ──
function folderLabel(r) {
  var f = r.asset_folder != null ? r.asset_folder : r.folder;
  if (f == null) return "";
  return f === "" ? "Home" : String(f);
}

function accessLabel(r) {
  if (r.type === "authenticated" || r.type === "private") return "Restricted (" + r.type + ")";
  if (r.access_mode === "authenticated") return "Restricted (authenticated)";
  if (isRestricted(r)) return "Restricted (token)";
  return "Public";
}

function factsHtml(r) {
  var facts = [
    ["Public ID", r.public_id],
    ["Folder", folderLabel(r)],
    ["Created", fmtDate(r.created_at)],
    ["Access", accessLabel(r)],
  ];
  var h = '<dl class="fact-list">';
  facts.forEach(function(f) {
    if (!hasValue(f[1])) return;
    h += '<div class="fact"><dt>' + esc(f[0]) + '</dt><dd>' + esc(String(f[1])) + '</dd></div>';
  });
  h += '</dl>';
  var tags = Array.isArray(r.tags) ? r.tags : [];
  if (tags.length) {
    h += '<ul class="tags" aria-label="Tags">';
    tags.forEach(function(t) { h += '<li class="tag">' + esc(String(t)) + '</li>'; });
    h += '</ul>';
  }
  return h;
}

// ── Preview ──
// One fixed size, large enough for the preview at twice the screen density.
// Keep in step with the "preview" variant in signed-thumbnails.ts, which
// signs the same URL for authenticated assets.
var PREVIEW_MAX = 1000;
function previewUrl(r) {
  var url = assetUrl(r);
  if (!url || r.resource_type === "raw") return "";
  var limit = "c_limit,w_" + PREVIEW_MAX + ",h_" + PREVIEW_MAX;
  if (isAudioResource(r)) {
    return insertTransformation(url.replace(/\\.[^/.]+$/, ".png"), "c_scale,w_1000,h_200/fl_waveform,b_transparent,co_rgb:3448c5", r);
  }
  if (r.resource_type === "video") return insertTransformation(url, limit + ",so_auto,f_jpg,q_auto", r);
  if (String(r.format || "").toLowerCase() === "pdf") return insertTransformation(url, limit + ",pg_1,f_auto,q_auto", r);
  return insertTransformation(url, limit + ",f_auto,q_auto", r);
}

function lockHtml() {
  var note = current && (current.asset_id || current.public_id)
    ? "No preview here. Open it in the Console to see it."
    : "No preview here.";
  return '<div class="lock">' + icon(IC.lock) +
    '<div class="lock-title">Restricted</div><div class="lock-note">' + note + '</div></div>';
}

function previewHtml(r) {
  var url = assetUrl(r);
  var name = assetName(r);
  if (!url || r.resource_type === "raw") {
    var fmt = String(r.format || "file").toUpperCase();
    return '<div class="no-preview"><div class="file-icon">' + fileTypeIcon(r.format) +
      '<div class="file-icon-label">' + esc(fmt) + '</div></div></div>';
  }
  // An authenticated asset waits for its signed preview, see signPreview. Its
  // own URL carries a signature, so the player uses it as is.
  var auth = needsSignedThumb(r);
  var still = auth ? "" : previewUrl(r);
  var media = auth ? url : mediaUrl(url, r);
  if (isAudioResource(r)) {
    var h = '<div class="audio-wrap">';
    h += '<img id="preview-still" alt=""' + (still ? ' src="' + esc(still) + '"' : ' hidden') + '>';
    h += '<audio id="preview-player" controls preload="metadata" src="' + esc(media) + '" aria-label="Audio: ' + esc(name) + '"></audio>';
    return h + '</div>';
  }
  if (r.resource_type === "video") {
    return '<video id="preview-player" class="preview-media" controls playsinline preload="metadata"' +
      (still ? ' poster="' + esc(still) + '"' : '') + ' src="' + esc(media) + '" aria-label="Video: ' + esc(name) + '"></video>';
  }
  return '<img id="preview-still" class="preview-media" alt="Preview of ' + esc(name) + '"' +
    (still ? ' src="' + esc(still) + '"' : ' hidden') + '>';
}

// The preview failed. A restricted asset shows the lock, with no player: it
// would fail the same way. Anything else shows a plain placeholder.
var _lockTracked = false;
function previewFailed(r) {
  var box = document.getElementById("preview");
  if (!box || current !== r) return;
  if (isRestricted(r)) {
    box.innerHTML = lockHtml();
    if (!_lockTracked) { _lockTracked = true; track("error", { error_code: "preview_restricted" }); }
  } else {
    box.innerHTML = '<div class="no-preview">' + icon(IC.image) + '<div>No preview</div></div>';
  }
}

function wirePreview(r) {
  var still = document.getElementById("preview-still");
  var player = document.getElementById("preview-player");
  // An image failure matters only where the image is the preview; a missing
  // waveform leaves a working audio player.
  if (still && !player) still.addEventListener("error", function() { previewFailed(r); });
  if (still && player) still.addEventListener("error", function() { still.hidden = true; });
  if (player) {
    // A restricted asset that won't play shows the lock instead of a dead
    // player. Any other asset keeps the player and its own error state.
    player.addEventListener("error", function() { if (isRestricted(r)) previewFailed(r); });
    player.addEventListener("play", function() {
      if (player.dataset.tracked) return;
      player.dataset.tracked = "1";
      trackAction("play", 1);
    });
  }
  if (needsSignedThumb(r) && (still || player)) signPreview(r);
}

// The server signs the preview URL of an authenticated asset; the app never
// holds the API secret. If the call fails, an image shows the lock and a
// video keeps its player without a poster.
function signPreview(r) {
  app.callServerTool({
    name: SIGN_TOOL,
    arguments: {
      variant: "preview",
      assets: [{
        public_id: r.public_id, resource_type: r.resource_type || "image", type: r.type,
        version: r.version, format: r.format, is_audio: isAudioResource(r)
      }]
    },
  }).then(function(res) {
    var data = ingestResult(res);
    var u = data && Array.isArray(data.urls) ? data.urls[0] : null;
    return typeof u === "string" && u.indexOf("https://") === 0 ? u : "";
  }, function(e) {
    console.warn(LOG_PREFIX, "signed preview failed:", e && e.message ? e.message : e);
    return "";
  }).then(function(signed) {
    if (current !== r) return;
    var still = document.getElementById("preview-still");
    var player = document.getElementById("preview-player");
    if (player && player.tagName === "VIDEO") {
      if (signed) player.poster = signed;
      return;
    }
    if (!still) return;
    if (signed) { still.hidden = false; still.src = signed; }
    else if (!player) previewFailed(r);
  });
}

// ── Rows ──
// Each builder returns null when its group has no data, so the row is left out.
function kvRows(rows, cls) {
  var h = "";
  rows.forEach(function(row) {
    h += '<div class="kv-row' + (cls ? " " + cls : "") + '"><dt>' + esc(row[0]) + '</dt><dd>' + row[1] + '</dd></div>';
  });
  return h;
}

// rows: [label, plain text value]. Empty values are dropped.
function group(title, rows, cls) {
  var kept = rows.filter(function(row) { return hasValue(row[1]); });
  if (!kept.length) return { count: 0, html: "" };
  var html = (title ? '<h3 class="group-title">' + esc(title) + '</h3>' : "") +
    '<dl>' + kvRows(kept.map(function(row) { return [row[0], esc(String(row[1]))]; }), cls) + '</dl>';
  return { count: kept.length, html: html };
}

function linksSection(r) {
  var url = assetUrl(r);
  if (!url) return null;
  var links = [["original", "Original", url]];
  if (canOptimize(r)) links.push(["optimized", "Optimized", optimizedUrl(url, r)]);
  if (r.playback_url) links.push(["playback", "Playback", r.playback_url]);
  var body = "";
  links.forEach(function(l) {
    body += '<div class="link-row"><span class="label">' + l[1] + '</span>' +
      '<a href="' + esc(l[2]) + '" data-open-link target="_blank" rel="noopener">' + esc(l[2]) + '</a>' +
      '<button class="btn-small" data-copy="' + l[0] + '" aria-label="Copy ' + l[1].toLowerCase() + ' URL">Copy</button></div>';
  });
  var names = links.map(function(l, i) { return i ? l[1].toLowerCase() : l[1]; });
  var summary = names.length === 1 ? names[0]
    : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  return { summary: summary, body: body };
}

function assetInfoRows(r) {
  var lu = r.last_updated && typeof r.last_updated === "object" ? r.last_updated : {};
  var rows = [
    ["Asset ID", r.asset_id],
    ["Format", String(r.format || "").toUpperCase()],
    ["Resource type", r.resource_type],
    ["Delivery type", r.type],
    ["Dimensions", r.width && r.height ? r.width + " \\u00d7 " + r.height : ""],
    ["Duration", r.duration ? fmtDuration(r.duration) + " (" + Number(r.duration).toFixed(2) + " s)" : ""],
    ["Size", r.bytes ? fmtBytes(r.bytes) + " (" + Number(r.bytes).toLocaleString("en-US") + " bytes)" : ""],
    ["Version", r.version],
    ["Version ID", r.version_id],
    ["Access mode", r.access_mode],
    ["Last updated", fmtDate(lu.updated_at)],
    ["Uploaded", fmtDate(r.uploaded_at)],
    ["Filename", r.filename],
    ["Original filename", r.original_filename],
    ["Status", r.status],
    ["Substatus", r.substatus],
    ["Subtype", r.resource_subtype],
    ["Pages", r.pages],
    ["Pixels", r.pixels ? Number(r.pixels).toLocaleString("en-US") : ""],
    ["Bit rate", r.bit_rate ? Math.round(r.bit_rate / 1000) + " kbps" : ""],
    ["Animated", r.animated != null ? String(r.animated) : ""],
    ["Placeholder", r.placeholder != null ? String(r.placeholder) : ""],
    ["Backup", r.backup != null ? String(r.backup) : ""],
    ["Backup size", r.backup_bytes ? fmtBytes(r.backup_bytes) : ""],
    ["Illustration score", r.illustration_score],
    ["Semi-transparent", r.semi_transparent != null ? String(r.semi_transparent) : ""],
    ["Grayscale", r.grayscale != null ? String(r.grayscale) : ""],
    ["ETag", r.etag],
  ];
  // The other "last updated" dates: tags, context, metadata and so on.
  Object.keys(lu).forEach(function(k) {
    if (k === "updated_at") return;
    var label = k.replace(/_at$/, "").replace(/_/g, " ");
    rows.push([label.charAt(0).toUpperCase() + label.slice(1), fmtDate(lu[k])]);
  });
  return rows;
}

function plainValue(v) {
  if (Array.isArray(v)) return v.map(plainValue).join(", ");
  if (v && typeof v === "object") return JSON.stringify(v);
  return v == null ? "" : String(v);
}

function objectRows(obj) {
  if (!obj || typeof obj !== "object") return [];
  return Object.keys(obj).map(function(k) { return [prettyKey(k), plainValue(obj[k])]; });
}

function contextRows(ctx) {
  if (!ctx || typeof ctx !== "object") return [];
  var pairs = ctx.custom && typeof ctx.custom === "object" ? ctx.custom : ctx;
  var names = { alt: "Alt text", caption: "Caption" };
  return Object.keys(pairs).map(function(k) { return [names[k] || prettyKey(k), plainValue(pairs[k])]; });
}

function audioRows(r) {
  var a = r.audio || (r.video_metadata && r.video_metadata.audio) || {};
  var ch = a.channels || r.channels || "";
  var layout = a.channel_layout || r.channel_layout || "";
  var bitRate = a.bit_rate || r.audio_bit_rate || "";
  var freq = a.frequency || r.audio_frequency || "";
  return [
    ["Codec", a.codec || r.audio_codec || ""],
    ["Bit rate", bitRate ? Math.round(Number(bitRate) / 1000) + " kbps" : ""],
    ["Frequency", freq ? Number(freq).toLocaleString("en-US") + " Hz" : ""],
    ["Channels", layout ? ch + " (" + layout + ")" : ch],
  ];
}

function videoRows(r) {
  var v = r.video || (r.video_metadata && r.video_metadata.video) || {};
  var vbr = v.bit_rate || r.video_bit_rate || "";
  return [
    ["Codec", v.codec || r.codec || ""],
    ["Profile", v.profile || r.profile || ""],
    ["Level", v.level || r.level || ""],
    ["Pixel format", v.pix_format || r.pix_format || ""],
    ["Bit rate", vbr ? Math.round(Number(vbr) / 1000) + " kbps" : ""],
    ["Aspect ratio", v.dar || r.dar || ""],
    ["Time base", v.time_base || r.time_base || ""],
    ["Frame rate", r.frame_rate ? r.frame_rate + " fps" : ""],
    ["Frames", r.nb_frames],
    ["Rotation", r.rotation ? r.rotation + "\\u00b0" : ""],
  ];
}

function sectionFrom(groups, summaryOf) {
  var count = 0, body = "";
  groups.forEach(function(g) { count += g.count; body += g.html; });
  if (!count) return null;
  return { summary: summaryOf(count), body: body };
}

function metadataSection(r) {
  return sectionFrom([
    group("Asset info", assetInfoRows(r)),
    group("Context", contextRows(r.context)),
    group("Structured metadata", objectRows(r.metadata)),
    group("Embedded in the file", objectRows(r.image_metadata || r.media_metadata)),
    group("Audio", audioRows(r)),
    group("Video", videoRows(r)),
  ], function(n) { return plural(n, "field"); });
}

function swatchesHtml(list) {
  var h = '<div class="swatches">';
  list.forEach(function(c) {
    var color = String(c[0] || "");
    var share = c[1] != null ? parseFloat(c[1]).toFixed(1).replace(/\\.0$/, "") + "%" : "";
    h += '<div class="swatch">';
    // Predominant colors can be names such as "white"; only a hex value is drawn.
    if (color.charAt(0) === "#") h += '<span class="swatch-box" aria-hidden="true" style="background:' + esc(color) + '"></span>';
    h += '<span>' + esc(color) + (share ? ' <span class="swatch-share">' + esc(share) + '</span>' : "") + '</span></div>';
  });
  return h + '</div>';
}

function infoText(v) {
  if (v === null || typeof v !== "object") return plainValue(v);
  if (v.status) return String(v.status);
  var parts = [];
  Object.keys(v).forEach(function(k) {
    var sv = v[k];
    if (sv === null || sv === undefined) return;
    parts.push(prettyKey(k) + ": " + infoText(sv));
  });
  var s = parts.join(", ");
  return s.length > 300 ? s.slice(0, 297) + "\\u2026" : s;
}

function regionsText(list) {
  if (!list.length) return "";
  var shown = list.slice(0, 5).filter(function(c) { return c && c.length >= 4; })
    .map(function(c) { return "[" + c.slice(0, 4).join(", ") + "]"; }).join(" ");
  return plural(list.length, "region") + (shown ? ": " + shown : "") + (list.length > 5 ? " \\u2026" : "");
}

// Each group that has data adds one short fact to the row's summary, in the
// order people ask about them.
function analysisSection(r) {
  var groups = [], bits = [];
  function add(g, bit) {
    if (!g.count) return;
    groups.push(g);
    bits.push({ order: bit[0], text: bit[1] });
  }

  var qa = r.quality_analysis && typeof r.quality_analysis === "object" ? r.quality_analysis : {};
  var qRows = [["Quality score", r.quality_score]];
  Object.keys(qa).forEach(function(k) {
    var v = qa[k];
    qRows.push([prettyKey(k), typeof v === "number" ? v.toFixed(2) : plainValue(v)]);
  });
  add(group("Quality", qRows), [0, r.quality_score != null ? "Quality " + r.quality_score : "Quality analysis"]);

  var aa = r.accessibility_analysis && typeof r.accessibility_analysis === "object" ? r.accessibility_analysis : {};
  var cba = aa.colorblind_accessibility_analysis || {};
  add(group("Accessibility", [
    ["Color-blind accessibility score", aa.colorblind_accessibility_score],
    ["Distinct edges", cba.distinct_edges],
    ["Distinct colors", cba.distinct_colors],
    ["Most indistinct pair", Array.isArray(cba.most_indistinct_pair) ? cba.most_indistinct_pair.join(" and ") : ""],
  ]), [5, aa.colorblind_accessibility_score != null ? "Color-blind score " + aa.colorblind_accessibility_score : "Accessibility"]);

  var faces = (r.coordinates && r.coordinates.faces) || r.faces || [];
  var custom = (r.coordinates && r.coordinates.custom) || [];
  add(group("Faces and regions", [["Faces", regionsText(faces)], ["Custom regions", regionsText(custom)]]),
    [2, faces.length ? plural(faces.length, "face") : plural(custom.length, "region")]);

  var mod = Array.isArray(r.moderation) ? r.moderation : [];
  var modRows = mod.map(function(m) {
    return [prettyKey(m.kind || "moderation"), (m.status ? prettyKey(m.status) : "") + (m.updated_at ? ", " + fmtDate(m.updated_at) : "")];
  });
  if (!mod.length && (r.moderation_kind || r.moderation_status)) {
    modRows.push([prettyKey(r.moderation_kind || "moderation"), r.moderation_status ? prettyKey(r.moderation_status) : ""]);
  }
  var modStatus = String((mod[0] && mod[0].status) || r.moderation_status || "").toLowerCase();
  add(group("Moderation", modRows), [3, "Moderation" + (modStatus ? " " + modStatus : "")]);

  var info = r.info && typeof r.info === "object" ? r.info : {};
  var infoKeys = Object.keys(info);
  add(group("Add-ons", infoKeys.map(function(k) { return [prettyKey(k), infoText(info[k])]; })),
    [4, plural(infoKeys.length, "add-on")]);

  // Swatches come last, as in the design: rows first, then colors.
  var colors = Array.isArray(r.colors) ? r.colors : [];
  var pred = r.predominant && typeof r.predominant === "object" ? r.predominant : {};
  var colorHtml = "";
  if (colors.length) colorHtml += '<h3 class="group-title">Colors</h3>' + swatchesHtml(colors);
  Object.keys(pred).forEach(function(k) {
    if (!Array.isArray(pred[k]) || !pred[k].length) return;
    colorHtml += '<h3 class="group-title">Predominant colors (' + esc(prettyKey(k)) + ')</h3>' + swatchesHtml(pred[k]);
  });
  add({ count: colorHtml ? 1 : 0, html: colorHtml }, [1, colors.length ? plural(colors.length, "color") : "Predominant colors"]);

  bits.sort(function(a, b) { return a.order - b.order; });
  return sectionFrom(groups, function() { return summarize(bits.map(function(b) { return b.text; })); });
}

// The first two facts of a row, and how many more there are.
function summarize(bits) {
  return bits.slice(0, 2).join(", ") + (bits.length > 2 ? ", +" + (bits.length - 2) + " more" : "");
}

function openButton(url, what) {
  return url ? '<button class="btn-small" data-open-url="' + esc(url) + '" aria-label="Open ' + esc(what) + '">Open</button>' : "";
}

function derivedRow(d) {
  var url = d.secure_url || d.url || "";
  var meta = [String(d.format || "").toUpperCase(), d.bytes ? fmtBytes(d.bytes) : ""].filter(Boolean).join(", ");
  return '<div class="kv-row code"><dt>' + esc(d.transformation || d.id || "") + '</dt><dd class="with-action">' +
    (meta ? '<span>' + esc(meta) + '</span>' : "") + openButton(url, "derived asset " + (d.transformation || "")) + '</dd></div>';
}

function versionsSection(r) {
  var groups = [], bits = [];
  var versions = Array.isArray(r.versions) ? r.versions : [];
  if (versions.length) {
    groups.push(group("Versions", versions.map(function(v, i) {
      var parts = [];
      if (v.format) parts.push(String(v.format).toUpperCase());
      if (v.size) parts.push(fmtBytes(v.size));
      if (v.restorable != null) parts.push(v.restorable ? "restorable" : "not restorable");
      return [fmtDate(v.time) || String(v.version_id || v.version || "#" + (i + 1)), parts.join(", ") || "\\u2014"];
    })));
    bits.push(plural(versions.length, "version"));
  }

  var derived = Array.isArray(r.derived) ? r.derived : [];
  if (derived.length) {
    var dh = '<h3 class="group-title">Derived assets</h3><dl id="derived-list">' + derived.map(derivedRow).join("") + '</dl>';
    if (r.derived_next_cursor && r.asset_id) {
      dh += '<div class="more-row"><button class="btn-small" id="more-derived" data-cursor="' + esc(r.derived_next_cursor) + '">Load more derived assets</button></div>';
    }
    groups.push({ count: derived.length, html: dh });
    bits.push(derived.length + (r.derived_next_cursor ? "+" : "") + " derived");
  }

  var derivatives = Array.isArray(r.derivatives) ? r.derivatives : [];
  if (derivatives.length) {
    groups.push({ count: derivatives.length, html: '<h3 class="group-title">Derivatives</h3><dl>' + derivatives.map(function(d) {
      return '<div class="kv-row code"><dt>' + esc(d.transformation || "") + '</dt><dd class="with-action">' +
        (d.id ? '<span>' + esc(String(d.id)) + '</span>' : "") + openButton(d.secure_url || "", "derivative " + (d.transformation || "")) + '</dd></div>';
    }).join("") + '</dl>' });
    bits.push(plural(derivatives.length, "derivative"));
  }

  var related = Array.isArray(r.related_assets) ? r.related_assets : [];
  if (related.length) {
    groups.push(group("Related assets", related.map(function(a, i) {
      var parts = [String(a.format || "").toUpperCase(), a.resource_type, a.bytes ? fmtBytes(a.bytes) : ""].filter(Boolean);
      return [a.public_id || a.asset_id || "#" + (i + 1), parts.join(", ") || "\\u2014"];
    })));
    bits.push(related.length + " related");
  }

  var eager = Array.isArray(r.eager) ? r.eager : [];
  if (eager.length) {
    groups.push({ count: eager.length, html: '<h3 class="group-title">Eager transformations</h3><dl>' + eager.map(function(e) {
      var meta = [String(e.format || "").toUpperCase(), e.width && e.height ? e.width + "\\u00d7" + e.height : "", e.bytes ? fmtBytes(e.bytes) : ""].filter(Boolean).join(", ");
      return '<div class="kv-row code"><dt>' + esc(e.transformation || "") + '</dt><dd class="with-action">' +
        (meta ? '<span>' + esc(meta) + '</span>' : "") + openButton(e.secure_url || e.url || "", "eager transformation " + (e.transformation || "")) + '</dd></div>';
    }).join("") + '</dl>' });
    bits.push(eager.length + " eager");
  }

  var acl = Array.isArray(r.access_control) ? r.access_control : [];
  if (acl.length) {
    groups.push(group("Access control", acl.map(function(rule) {
      var parts = [];
      if (rule.start) parts.push("from " + fmtDate(typeof rule.start === "number" ? rule.start * 1000 : rule.start));
      if (rule.end) parts.push("until " + fmtDate(typeof rule.end === "number" ? rule.end * 1000 : rule.end));
      if (rule.key) parts.push("key " + rule.key);
      return [prettyKey(rule.access_type || "rule"), parts.join(", ") || "\\u2014"];
    })));
    bits.push(plural(acl.length, "access rule"));
  }
  return sectionFrom(groups, function() { return summarize(bits); });
}

function jsonSection(r) {
  return {
    summary: plural(Object.keys(r).length, "field"),
    body: '<div class="json-actions"><button class="btn-small" data-copy="json">Copy JSON</button></div>' +
      '<pre class="json" tabindex="0" aria-label="Asset JSON">' + esc(JSON.stringify(r, null, 2)) + '</pre>',
  };
}

var SECTIONS = [
  { id: "links", title: "Links", build: linksSection },
  { id: "metadata", title: "Metadata", build: metadataSection },
  { id: "analysis", title: "Analysis", build: analysisSection },
  { id: "versions", title: "Versions and derived assets", build: versionsSection },
  { id: "json", title: "JSON", build: jsonSection },
];

function rowsHtml(r) {
  var h = '<div class="rows">';
  SECTIONS.forEach(function(s) {
    var built = s.build(r);
    if (!built) return;
    h += '<div class="row" data-section="' + s.id + '">';
    h += '<h2><button class="row-btn" id="row-' + s.id + '" aria-expanded="false" aria-controls="panel-' + s.id + '">';
    h += icon(IC.chevronRight) + '<span class="row-title">' + esc(s.title) + '</span>';
    if (built.summary) h += '<span class="row-sum">' + esc(built.summary) + '</span>';
    h += '</button></h2>';
    h += '<div class="panel" id="panel-' + s.id + '" role="region" aria-labelledby="row-' + s.id + '" hidden>' + built.body + '</div>';
    h += '</div>';
  });
  return h + '</div>';
}

// One row is open at a time; opening one closes the other.
function toggleSection(id) {
  var btns = document.querySelectorAll(".row-btn");
  var opening = false;
  for (var i = 0; i < btns.length; i++) {
    var b = btns[i];
    var sid = b.id.replace("row-", "");
    var open = sid === id && b.getAttribute("aria-expanded") !== "true";
    if (open) opening = true;
    b.setAttribute("aria-expanded", open ? "true" : "false");
    document.getElementById("panel-" + sid).hidden = !open;
  }
  if (opening) track("action", { action: "section_opened", section: id, count_bucket: countBucket(1) });
}

// Arrow keys, Home and End move between the row buttons.
function rowKeydown(e) {
  var btns = Array.prototype.slice.call(document.querySelectorAll(".row-btn"));
  var at = btns.indexOf(e.target);
  if (at < 0) return;
  var to = -1;
  if (e.key === "ArrowDown") to = Math.min(at + 1, btns.length - 1);
  else if (e.key === "ArrowUp") to = Math.max(at - 1, 0);
  else if (e.key === "Home") to = 0;
  else if (e.key === "End") to = btns.length - 1;
  if (to < 0) return;
  e.preventDefault();
  btns[to].focus();
}

// ── Actions ──
function canOptimize(r) {
  // An authenticated URL with an added transformation needs a new signature,
  // which only the server can make: no optimized URL for it here.
  return r.resource_type !== "raw" && r.type !== "authenticated";
}

var _toastTimer;
function showToast(msg, anchor) {
  var t = document.getElementById("details-toast");
  if (!t) return;
  var a = anchor && document.body.contains(anchor) ? anchor : document.getElementById("more-btn");
  if (a) {
    var rect = a.getBoundingClientRect();
    t.style.top = (rect.bottom + window.scrollY + 8) + "px";
    t.style.right = Math.max(8, document.documentElement.clientWidth - rect.right - window.scrollX) + "px";
  }
  // Cleared first, so the same message twice is read out twice.
  t.textContent = "";
  setTimeout(function() { t.textContent = msg; }, 30);
  t.classList.add("show");
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(function() { t.classList.remove("show"); }, 2000);
}

function copyAndSay(text, msg, action, anchor) {
  if (!text) return;
  if (action) trackAction(action, 1);
  copyText(text).then(function() { showToast(msg, anchor); }).catch(function(e) {
    track("error", { error_code: "copy_failed" });
    showError("Copy Failed", e && e.message ? e.message : String(e));
  });
}

function openLink(url) {
  return app._rpc("ui/open-link", { url: url }).catch(function(e) {
    track("error", { error_code: "open_link_failed" });
    showError("Could Not Open the Link", e && e.message ? e.message : String(e));
  });
}

function runAction(act, anchor) {
  var r = current;
  if (!r) return;
  var url = assetUrl(r);
  if (act === "open") {
    trackAction("open_in_console", 1);
    openLink(consoleUrl(r));
  } else if (act === "original") {
    copyAndSay(url, "URL copied", "copy_url", anchor);
  } else if (act === "optimized") {
    copyAndSay(optimizedUrl(url, r), "Optimized URL copied", "copy_optimized_url", anchor);
  } else if (act === "playback") {
    copyAndSay(r.playback_url, "Playback URL copied", null, anchor);
  } else if (act === "download") {
    // An authenticated URL breaks with an added flag: it opens as it is.
    var dl = r.type === "authenticated" ? url : downloadUrl(url, r);
    if (!dl) return;
    trackAction("download", 1);
    openLink(dl);
    showToast("Downloading " + assetName(r), anchor);
  } else if (act === "json") {
    copyAndSay(JSON.stringify(r, null, 2), "JSON copied", "copy_json", anchor);
  }
}

// ── More actions menu ──
// Only actions that run right away and change nothing. Same keys as the
// gallery's menu: arrows, Home and End move, Escape and Tab close it.
var _menu = null;
function menuItems(r) {
  var items = [];
  if (assetUrl(r)) {
    items.push(["original", "Copy URL"]);
    if (canOptimize(r)) items.push(["optimized", "Copy optimized URL"]);
    items.push(["download", "Download"]);
  }
  items.push(["json", "Copy JSON"]);
  return items;
}

function closeMenu(refocus) {
  if (!_menu) return;
  var m = _menu;
  _menu = null;
  m.el.remove();
  m.anchor.setAttribute("aria-expanded", "false");
  if (refocus && document.body.contains(m.anchor)) m.anchor.focus();
}

function openMenu(anchor, focusLast) {
  if (_menu) { closeMenu(true); return; }
  if (!current) return;
  var el = document.createElement("div");
  el.className = "menu";
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "More actions");
  el.innerHTML = menuItems(current).map(function(it) {
    return '<button class="menu-item" role="menuitem" data-act="' + it[0] + '">' + esc(it[1]) + '</button>';
  }).join("");
  document.body.appendChild(el);
  var rect = anchor.getBoundingClientRect();
  var x = Math.max(4, Math.min(rect.right - el.offsetWidth, document.documentElement.clientWidth - el.offsetWidth - 4));
  el.style.top = (rect.bottom + window.scrollY + 4) + "px";
  el.style.left = (x + window.scrollX) + "px";
  anchor.setAttribute("aria-expanded", "true");
  _menu = { el: el, anchor: anchor };

  el.addEventListener("click", function(e) {
    var item = e.target.closest("[data-act]");
    if (!item || !_menu) return;
    closeMenu(true);
    runAction(item.dataset.act, anchor);
  });
  el.addEventListener("keydown", function(e) {
    var items = Array.prototype.slice.call(el.querySelectorAll(".menu-item"));
    var at = items.indexOf(document.activeElement);
    var to = -1;
    if (e.key === "ArrowDown") to = (at + 1) % items.length;
    else if (e.key === "ArrowUp") to = (at - 1 + items.length) % items.length;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = items.length - 1;
    else if (e.key === "Tab") { e.preventDefault(); closeMenu(true); return; }
    if (to < 0) return;
    e.preventDefault();
    items[to].focus();
  });
  var items = el.querySelectorAll(".menu-item");
  if (items.length) items[focusLast ? items.length - 1 : 0].focus();
}

document.addEventListener("click", function(e) {
  if (!_menu) return;
  if (_menu.el.contains(e.target) || _menu.anchor.contains(e.target)) return;
  closeMenu();
});
document.addEventListener("keydown", function(e) {
  if (e.key === "Escape" && _menu) { e.preventDefault(); closeMenu(true); }
});

// ── Load more derived assets ──
async function loadMoreDerived(btn) {
  var r = current;
  var cursor = btn.dataset.cursor;
  if (!r || !cursor || !r.asset_id) return;
  btn.textContent = "Loading\\u2026";
  btn.disabled = true;
  try {
    var res = await app.callServerTool({
      name: "get-asset-details",
      arguments: { asset_id: r.asset_id, derived_next_cursor: cursor },
    });
    var data = ingestResult(res);
    var more = data && Array.isArray(data.derived) ? data.derived : [];
    var list = document.getElementById("derived-list");
    if (list && more.length) {
      list.insertAdjacentHTML("beforeend", more.map(derivedRow).join(""));
      r.derived = (r.derived || []).concat(more);
    }
    r.derived_next_cursor = (data && data.derived_next_cursor) || null;
    if (r.derived_next_cursor && more.length) {
      btn.dataset.cursor = r.derived_next_cursor;
      btn.textContent = "Load more derived assets";
      btn.disabled = false;
      btn.focus();
    } else {
      var row = btn.parentElement;
      // The button had the focus: hand it to the row's own button.
      document.getElementById("row-versions").focus();
      row.remove();
    }
    if (more.length) showToast(plural(more.length, "more derived asset"), list);
  } catch (e) {
    track("error", { error_code: "load_more_failed" });
    showError("Load Failed", e && e.message ? e.message : String(e));
    btn.textContent = "Load more derived assets";
    btn.disabled = false;
  }
}

// ── Render ──
function renderPage(r) {
  closeMenu();
  current = r;
  var name = assetName(r);
  var h = '<main class="details" aria-label="Asset details">';
  h += '<header class="head"><div class="head-text">';
  h += '<h1 class="name">' + esc(name) + '</h1>';
  h += '<p class="sub">' + esc(subtitle(r)) + '</p>';
  h += '</div><div class="head-actions">';
  if (r.asset_id || r.public_id) h += '<button class="btn btn-primary" id="open-console">Open in Console</button>';
  h += '<button class="btn btn-icon" id="more-btn" title="More actions" aria-label="More actions" aria-haspopup="menu" aria-expanded="false">' + icon(IC.more) + '</button>';
  h += '</div></header>';
  h += '<div class="top"><div class="preview" id="preview">' + previewHtml(r) + '</div>';
  h += '<div class="facts">' + factsHtml(r) + '</div></div>';
  h += rowsHtml(r);
  h += '</main>';
  document.getElementById("app").innerHTML = h;
  wirePreview(r);
  if (!_renderTracked) { _renderTracked = true; track("rendered", { count_bucket: countBucket(1) }); }
  requestAnimationFrame(function() {
    app.reportSize(Math.max(contentHeight(), MIN_HEIGHT));
  });
}

// One-time event delegation (survives re-renders)
(function attachEvents() {
  var root = document.getElementById("app");
  root.addEventListener("click", function(e) {
    var el = e.target.closest ? e.target.closest("button, a") : null;
    if (!el || !root.contains(el)) return;
    if (el.id === "open-console") { runAction("open", el); return; }
    if (el.id === "more-btn") { openMenu(el); return; }
    if (el.classList.contains("row-btn")) { toggleSection(el.id.replace("row-", "")); return; }
    if (el.id === "more-derived") { loadMoreDerived(el); return; }
    if (el.dataset.copy) { runAction(el.dataset.copy, el); return; }
    if (el.dataset.openUrl) { openLink(el.dataset.openUrl); return; }
    // Links open through the host: the app's frame cannot navigate.
    if (el.hasAttribute("data-open-link")) { e.preventDefault(); openLink(el.getAttribute("href")); }
  });
  root.addEventListener("keydown", function(e) {
    if (e.target.classList && e.target.classList.contains("row-btn")) { rowKeydown(e); return; }
    if (e.target.id === "more-btn" && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      if (!_menu) openMenu(e.target, e.key === "ArrowUp");
    }
  });
})();

// ── Host messages ──
function showFetchPrompt() {
  var root = document.getElementById("app");
  var h = '<div class="prompt">';
  h += '<div class="prompt-icon">\\u{1F4E6}</div>';
  h += '<div class="prompt-title">Could Not Display Results</div>';
  h += '<div class="prompt-desc">';
  h += "The response from <strong>get-asset-details</strong> could not be rendered. ";
  h += "You can try fetching the data directly from the server.";
  h += "</div>";
  h += '<div class="prompt-actions">';
  h += '<button class="prompt-btn prompt-btn-primary" id="fetch-direct-btn">Fetch Directly</button>';
  h += "</div></div>";
  root.innerHTML = h;
  document.getElementById("fetch-direct-btn").addEventListener("click", function() { fetchDirect(); });
}

function showData(data) {
  if (data && !data._error && !data._truncated && !data._parseError) renderPage(data);
  else if (data && data._error) showPersistentError("Error", data._message || JSON.stringify(data));
  else if (data && data._parseError) showPersistentError("Parse Error", data._message || "Could not parse response.");
  else if (data && data._truncated) showPersistentError("Truncated", "Response was truncated: " + (data._message || "").substring(0, 200));
  else showPersistentError("No Data", "Server returned no asset details.");
}

async function fetchDirect() {
  var args = pendingCall.args || {};
  closeMenu();
  document.getElementById("app").innerHTML = '<div class="status">Fetching asset details\\u2026</div>';
  try {
    showData(ingestResult(await app.callServerTool({ name: pendingCall.name, arguments: args })));
  } catch (e) {
    showPersistentError("Fetch Failed", e && e.message ? e.message : String(e));
  }
}

app.ontoolinput = function(params) {
  if (params.arguments) pendingCall.args = params.arguments;
  showReadyPrompt(pendingCall, fetchDirect);
};

app.ontoolcancelled = function(params) {
  console.log(LOG_PREFIX, "tool cancelled:", params && params.reason);
  showCancelledPrompt(pendingCall, fetchDirect);
};

app.ontoolresult = function(result) {
  var data = ingestResult(result);
  if (data && !data._error && !data._truncated && !data._parseError) { renderPage(data); return; }
  if (data && data._error) { showPersistentError("Error", data._message || JSON.stringify(data)); return; }
  console.warn(LOG_PREFIX, "host result unusable:", data && data._message ? data._message.substring(0, 200) : "null");
  showFetchPrompt();
};

app.connect().then(function() {
  console.log(LOG_PREFIX, "ready");
  // The host sends its theme and style variables in the ui/initialize
  // result; apply them the same way as a later change.
  app.onhostcontextchanged(app.hostContext);
  setupResize(app, MIN_HEIGHT, contentHeight);
}).catch(function(err) {
  showError("Connection Failed", err && err.message ? err.message : String(err));
});
`;

const ASSET_DETAILS_HTML = /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Cloudinary Asset Details</title>
<style>
${SHARED_CSS_TOKENS}
${SHARED_CSS_COMPONENTS}
${SHARED_CSS_HOST_COLORS}
${ASSET_DETAILS_CSS}
</style>
</head>
<body>
<div id="app"><div class="status">Loading asset details&hellip;</div></div>
<div class="toast" id="details-toast" role="status" aria-live="polite"></div>

<script>
${SHARED_JS_ICONS}
${SHARED_JS_MCP_CLIENT}
${SHARED_JS_HELPERS}
${SHARED_JS_HOST_CONTEXT}
${SHARED_JS_ASSET_ACTIONS}
${SHARED_JS_TELEMETRY}
${ASSET_DETAILS_JS}
</script>
</body>
</html>`;
