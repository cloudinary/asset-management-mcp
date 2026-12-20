/*
 * MCP App for uploading assets to Cloudinary. Attached to the upload-asset
 * tool.
 *
 * Screens: choose a file (a drop zone, or a link); ready (the file, then
 * Name, Folder and Tags, and every other upload option inside one closed
 * "More options" row); uploading; error (with retry); and done, which shows
 * the uploaded asset in the same details view as the details app
 * (SHARED_JS_DETAILS_VIEW). Colors, font and theme follow the host.
 *
 * The options are generated at build time from the upload Zod schema, so the
 * form offers every field the upload-asset tool takes. When the assistant
 * calls the tool, its values fill the form; a file:// path the server can't
 * read asks the user to drop that file instead.
 */

import { toJSONSchema } from "zod";
import {
  SHARED_CSS_TOKENS,
  SHARED_CSS_COMPONENTS,
  SHARED_CSS_HOST_COLORS,
  SHARED_CSS_DETAILS,
  SHARED_JS_ICONS,
  SHARED_JS_MCP_CLIENT,
  SHARED_JS_HELPERS,
  SHARED_JS_HOST_CONTEXT,
  SHARED_JS_ASSET_ACTIONS,
  SHARED_JS_TELEMETRY,
  SHARED_JS_DETAILS_VIEW,
} from "./app-shared.js";
import { UploadRequest$zodSchema } from "../../models/uploadrequest.js";
import { UploadResourceType$zodSchema } from "../../models/uploadresourcetype.js";
import { injectToolName } from "./uri.js";

export function getAssetUploadHtml(toolName?: string): string {
  return injectToolName(ASSET_UPLOAD_HTML, toolName);
}

// ── Build-time schema generation ────────────────────────────────────
const uploadJsonSchema = toJSONSchema(UploadRequest$zodSchema) as {
  properties: Record<string, unknown>;
};
const rtJsonSchema = toJSONSchema(UploadResourceType$zodSchema) as Record<
  string,
  unknown
>;

const allSchemaProperties: Record<string, unknown> = {
  ...(uploadJsonSchema.properties || {}),
};
const rtCopy = { ...rtJsonSchema };
delete rtCopy["$schema"];
allSchemaProperties["resource_type"] = rtCopy;

// "<" is escaped so a description can never close the script element.
const SCHEMA_JSON = JSON.stringify(allSchemaProperties).replace(/</g, "\\u003c");

// ── CSS ─────────────────────────────────────────────────────────────
// Buttons, rows, tags and the details view come from SHARED_CSS_DETAILS.
const UPLOAD_CSS = /* css */ `
body { padding: var(--cld-sp-lg); }
/* Success text: the light token is too pale for small text on white. */
:root { --app-ok: #1d7a0a; }
[data-theme="dark"] { --app-ok: var(--cld-success); }
input, select, textarea { font: inherit; }
input:focus-visible, select:focus-visible, textarea:focus-visible,
.drop:focus-visible, [tabindex="-1"]:focus-visible {
  outline: 2px solid var(--cld-accent); outline-offset: 2px;
}
.sr-only {
  position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip: rect(0 0 0 0); white-space: nowrap;
}

.upload {
  max-width: 860px; margin: 0 auto;
  display: flex; flex-direction: column; gap: var(--cld-sp-lg);
}
.upload.pick { gap: var(--cld-sp-md); }
.title { font-size: 20px; line-height: 28px; font-weight: 600; color: var(--app-text); }
.btn-secondary {
  padding: 0 var(--cld-sp-md); border: 1px solid var(--app-border);
  background: transparent; color: var(--app-text);
}
.btn-secondary:hover { background: var(--app-sunken); }
.btn-plain {
  width: 40px; height: 40px; border: 0; border-radius: var(--cld-radius); flex: none;
  background: transparent; color: var(--app-text2);
  display: inline-flex; align-items: center; justify-content: center;
}
.btn-plain:hover { background: var(--app-bg); color: var(--app-text); }

/* ── Drop zone ── */
.drop {
  border: 1.5px dashed color-mix(in srgb, var(--app-text2) 60%, transparent);
  border-radius: var(--cld-radius); padding: 32px var(--cld-sp-md);
  display: flex; flex-direction: column; align-items: center; gap: var(--cld-sp-xs);
  text-align: center; cursor: pointer;
}
.drop:hover, .drop.dragover {
  border-color: var(--cld-accent);
  background: color-mix(in srgb, var(--cld-accent) 8%, transparent);
}
.drop svg.ic { width: 28px; height: 28px; stroke-width: 1.6; color: var(--app-text2); }
.drop-title { font-weight: 600; color: var(--app-text); overflow-wrap: anywhere; }
.drop-hint { font-size: 13px; color: var(--app-text2); }
.drop .btn { margin-top: var(--cld-sp-xs); pointer-events: none; }

/* ── Fields ── */
.label { display: block; font-size: 12px; color: var(--app-text2); padding-bottom: 4px; }
.input {
  width: 100%; height: 40px; padding: 0 12px; border-radius: var(--cld-radius);
  border: 1px solid var(--app-border); background: transparent; color: var(--app-text);
}
.input::placeholder, .tag-input::placeholder { color: var(--app-text2); }
.url-row { display: flex; gap: var(--cld-sp-xs); }
.url-row .input { flex: 1 1 auto; min-width: 0; }
.fields { display: flex; flex-direction: column; gap: var(--cld-sp-md); }
.pair { display: flex; flex-wrap: wrap; gap: var(--cld-sp-md); }
.pair > .field { flex: 1 1 240px; min-width: 0; }

/* Folder: a text field with a list of existing folders over the form. The
   list floats, so closing it never moves the button under the pointer; the
   form below it is taller than the list, so the frame never cuts it. */
.combo { position: relative; }
.combo .input { padding-right: 36px; }
.combo-chevron { position: absolute; right: 12px; top: 12px; color: var(--app-text2); pointer-events: none; }
.combo-chevron svg.ic { width: 16px; height: 16px; }
.combo-list {
  position: absolute; z-index: 100; left: 0; right: 0; top: calc(100% + 4px);
  list-style: none; max-height: 196px; overflow-y: auto;
  border: 1px solid var(--app-border); border-radius: var(--cld-radius);
  background: var(--app-bg); padding: 4px; box-shadow: 0 8px 28px rgba(0,0,0,0.25);
}
.combo-item {
  padding: 8px 12px; border-radius: var(--cld-radius-sm); cursor: pointer;
  color: var(--app-text); overflow-wrap: anywhere;
}
.combo-item:hover, .combo-item.active { background: var(--app-sunken); }

/* Tags: chips with a remove button, then the field that adds one. */
.tag-box {
  min-height: 40px; padding: 4px 8px; border-radius: var(--cld-radius);
  border: 1px solid var(--app-border); cursor: text;
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--cld-sp-xs);
}
.tag-box:focus-within { outline: 2px solid var(--cld-accent); outline-offset: 2px; }
.tag-box .tags { display: flex; flex-wrap: wrap; gap: var(--cld-sp-xs); }
.tag-box .tag { display: inline-flex; align-items: center; gap: 2px; padding-right: 4px; }
.tag-x {
  width: 20px; height: 20px; padding: 0; border: 0; border-radius: 50%;
  background: transparent; color: inherit;
  display: inline-flex; align-items: center; justify-content: center;
}
.tag-x:hover { background: color-mix(in srgb, currentColor 18%, transparent); }
.tag-x svg.ic { width: 12px; height: 12px; }
.tag-input {
  flex: 1 1 120px; min-width: 80px; height: 30px; padding: 0 4px;
  border: 0; background: transparent; color: var(--app-text);
}
.tag-input:focus-visible { outline: none; }

/* ── The file ── */
.file-row {
  display: flex; align-items: center; gap: var(--cld-sp-sm); padding: var(--cld-sp-sm);
  border-radius: var(--cld-radius); background: var(--app-sunken);
}
.file-thumb {
  width: 64px; height: 48px; border-radius: var(--cld-radius-sm); flex: none; overflow: hidden;
  display: flex; align-items: center; justify-content: center;
  background: var(--app-bg); color: var(--app-text2);
}
.file-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.file-thumb svg.ic { width: 24px; height: 24px; stroke-width: 1.6; }
.file-text { min-width: 0; flex: 1 1 auto; }
.file-name { font-weight: 600; overflow-wrap: anywhere; }
.file-meta { font-size: 13px; color: var(--app-text2); }

/* ── More options ── */
.opt {
  display: flex; justify-content: space-between; align-items: center;
  gap: var(--cld-sp-md); padding: 6px 0;
}
.opt > label { color: var(--app-text2); min-width: 0; overflow-wrap: anywhere; }
.ctl {
  width: 220px; flex: none; height: 32px; padding: 0 10px; border-radius: var(--cld-radius);
  border: 1px solid var(--app-border); background: var(--app-bg); color: var(--app-text);
}
.opt.wide { flex-direction: column; align-items: stretch; gap: 4px; }
.opt.wide .ctl {
  width: 100%; height: auto; min-height: 56px; padding: 6px 10px; resize: vertical;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px;
}
@media (max-width: 520px) {
  .opt { flex-direction: column; align-items: stretch; gap: 4px; }
  .ctl { width: 100%; }
}

.actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: var(--cld-sp-xs); }

/* ── Uploading ── The app gets no progress events, so the bar moves without
   claiming a percentage. */
.progress { position: relative; height: 6px; border-radius: 3px; background: var(--app-border); overflow: hidden; }
.progress-fill {
  position: absolute; top: 0; bottom: 0; left: -35%; width: 35%;
  border-radius: 3px; background: var(--cld-accent);
  animation: upload-slide 1.4s ease-in-out infinite;
}
@keyframes upload-slide { from { left: -35%; } to { left: 100%; } }
@media (prefers-reduced-motion: reduce) {
  .progress-fill { animation: none; left: 0; width: 100%; opacity: 0.6; }
}
.progress-wrap { display: flex; flex-direction: column; gap: var(--cld-sp-xs); }
.progress-text { font-size: 13px; color: var(--app-text2); }

/* ── Alerts ── */
.alert {
  display: flex; gap: var(--cld-sp-sm); padding: var(--cld-sp-sm); border-radius: var(--cld-radius);
  border: 1px solid color-mix(in srgb, var(--cld-error) 45%, transparent);
  background: color-mix(in srgb, var(--cld-error) 9%, transparent);
}
.alert > svg.ic { width: 20px; height: 20px; color: var(--cld-error); }
.alert-quiet { border-color: var(--app-border); background: var(--app-sunken); }
.alert-quiet > svg.ic { color: var(--app-text2); }
.alert-body { min-width: 0; }
.alert-title { font-weight: 600; color: var(--app-text); }
.alert-text { font-size: 13px; color: var(--app-text2); overflow-wrap: anywhere; }
.alert-path {
  margin-top: 4px; font-size: 12px; color: var(--app-text2); overflow-wrap: anywhere;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

/* ── Done ── */
.done-status { display: flex; align-items: center; gap: var(--cld-sp-xs); font-size: 13px; color: var(--app-ok); }
.done-status svg.ic { width: 18px; height: 18px; }
.quiet { color: var(--app-text2); }
.quiet-small { font-size: 13px; color: var(--app-text2); overflow-wrap: anywhere; }
`;

// ── JS ──────────────────────────────────────────────────────────────
const UPLOAD_JS = /* js */ `
var LOG_PREFIX = "[upload]";
var MIN_HEIGHT = 120;
var BODY_PADDING = 20;          // px around the screen; matches the CSS
var UPLOAD_TOOL = "upload-asset";
var UPLOAD_TOOL_TIMEOUT_MS = 120000;
var TRACK_APP = "asset-upload";
var TRACK_TOOLS = [UPLOAD_TOOL];
var displayMode = "inline";
var pendingCall = { name: UPLOAD_TOOL, args: null };

/* ── Schema & form layout (the schema is generated at build time) ── */
var UPLOAD_SCHEMA = ${SCHEMA_JSON};

// Never shown. The file is chosen above the form; the rest is for code.
// A value the assistant sent for one of them is still passed on.
var EXCLUDED = ["file", "api_key", "signature", "timestamp", "callback", "eval", "on_success"];
// The three fields on show. Every other field goes in More options.
var MAIN_FIELDS = ["display_name", "asset_folder", "tags"];
// More options, grouped. A schema field not listed lands in "Other", so no
// field the tool takes is ever left out.
var OPTION_GROUPS = [
  { title: "Name and ID", fields: ["public_id", "public_id_prefix", "use_asset_folder_as_public_id_prefix",
    "use_filename", "unique_filename", "use_filename_as_display_name", "unique_display_name",
    "filename_override", "discard_original_filename", "overwrite", "folder"] },
  { title: "Type and access", fields: ["resource_type", "type", "format", "allowed_formats", "access_mode",
    "access_control", "backup", "invalidate", "upload_preset", "headers", "return_delete_token"] },
  { title: "Metadata", fields: ["context", "metadata", "clear_invalid", "ai_generated",
    "custom_coordinates", "face_coordinates", "regions"] },
  { title: "Transformations", fields: ["transformation", "eager", "eager_async", "eager_notification_url",
    "responsive_breakpoints"] },
  { title: "Analysis and add-ons", fields: ["moderation", "detection", "ocr", "auto_tagging", "categorization",
    "background_removal", "raw_convert", "auto_transcription", "auto_chaptering", "media_metadata",
    "quality_analysis", "accessibility_analysis", "cinemagraph_analysis", "colors", "faces", "phash",
    "visual_search"] },
];
var LABELS = {
  display_name: "Name", asset_folder: "Folder", tags: "Tags", type: "Delivery type",
  folder: "Folder (fixed folder mode)", filename_override: "File name for downloads",
  ocr: "OCR", phash: "Perceptual hash", headers: "Response headers",
};

var OPTIONS = (function() {
  var used = {};
  MAIN_FIELDS.concat(EXCLUDED).forEach(function(k) { used[k] = true; });
  var groups = [];
  OPTION_GROUPS.forEach(function(g) {
    var keys = g.fields.filter(function(k) { return UPLOAD_SCHEMA[k] && !used[k]; });
    keys.forEach(function(k) { used[k] = true; });
    if (keys.length) groups.push({ title: g.title, keys: keys });
  });
  var rest = Object.keys(UPLOAD_SCHEMA).filter(function(k) { return !used[k]; });
  if (rest.length) groups.push({ title: "Other", keys: rest });
  return groups;
})();
var OPTION_KEYS = OPTIONS.reduce(function(all, g) { return all.concat(g.keys); }, []);

/* ── State ── */
var screen = "loading";         // loading, pick, ready, uploading, error, local, cancelled, done
var capturedArgs = {};          // the form's values: upload_request fields plus resource_type
var staged = null;              // the file on the Ready screen
var lastUpload = null;          // what Try again sends again
var uploadOrigin = "app";       // "assistant" when the assistant asked for this upload
var pendingLocalFile = null;    // the file name of a file:// path the assistant sent
var auto = { name: "", format: "", type: "" };  // what the last file filled in
var optsOpen = false;
var _renderTracked = false;
var _uploadSeq = 0;
var folderCache = [], folderTimer = null, folderActive = -1, _folderSeq = 0, _folderErrorTracked = false;

var app = new MCPApp({ name: "Cloudinary Upload", version: "1.0.0" });
// No theme switch: the screen follows the host's theme, like the other apps.
setupHostContext(app);
followHost(app, BODY_PADDING);
attachDetailsEvents();

/* ── Small helpers ── */
function labelFor(key) {
  if (LABELS[key]) return LABELS[key];
  var s = key.replace(/_/g, " ").replace(/\\bid\\b/g, "ID").replace(/\\burl\\b/g, "URL").replace(/\\bcdn\\b/g, "CDN").replace(/\\bai\\b/g, "AI");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function shortDesc(desc) {
  if (!desc) return "";
  var first = String(desc).split("\\n")[0];
  return first.length > 160 ? first.substring(0, 157) + "\\u2026" : first;
}

function extOf(name) {
  var base = String(name || "").split("?")[0].split("#")[0];
  var dot = base.lastIndexOf(".");
  return dot > 0 && dot < base.length - 1 ? base.substring(dot + 1).toLowerCase() : "";
}

function nameFromUrl(url) {
  var path = String(url).split("?")[0].split("#")[0].split("/").pop() || "";
  try { return decodeURIComponent(path); } catch (e) { return path; }
}

var EXT_KINDS = {
  image: ["jpg", "jpeg", "png", "gif", "webp", "avif", "svg", "bmp", "tif", "tiff", "heic", "heif", "ico"],
  video: ["mp4", "mov", "webm", "mkv", "avi", "m4v", "ogv"],
  audio: ["mp3", "wav", "aac", "m4a", "ogg", "flac", "opus"],
  document: ["pdf"],
};
// One closed list, also used in analytics: image, video, audio, document, file.
function kindOf(mime, ext) {
  var m = String(mime || "").toLowerCase();
  if (m.indexOf("image/") === 0) return "image";
  if (m.indexOf("video/") === 0) return "video";
  if (m.indexOf("audio/") === 0) return "audio";
  if (m === "application/pdf") return "document";
  for (var k in EXT_KINDS) if (EXT_KINDS[k].indexOf(ext) !== -1) return k;
  return "file";
}

function sizeBucket(bytes) {
  if (!bytes) return "unknown";
  if (bytes < 1048576) return "under_1mb";
  if (bytes < 10485760) return "1_10mb";
  if (bytes < 62914560) return "10_60mb";
  return "over_60mb";
}

// Moves the focus only while the user is working in the app, so a result
// that arrives later never pulls the focus out of the chat.
function focusIfActive(el) {
  if (el && document.hasFocus()) el.focus();
}

function show(html) {
  closeMenu();
  document.getElementById("app").innerHTML = html;
  trackRendered();
}

function trackRendered() {
  if (_renderTracked) return;
  _renderTracked = true;
  track("rendered", { screen: screen });
}

/* ── The form's values ── */
function enumValues(prop) {
  if (!prop) return null;
  if (prop.enum) return prop.enum;
  var subs = prop.anyOf || prop.oneOf;
  if (!subs) return null;
  var all = [];
  for (var i = 0; i < subs.length; i++) {
    if (!subs[i].enum) return null;
    all = all.concat(subs[i].enum);
  }
  return all;
}

function fieldType(prop) {
  if (!prop) return "text";
  if (enumValues(prop)) return "select";
  if (prop.type === "boolean") return "bool";
  if (prop.type === "number" || prop.type === "integer") return "number";
  if (prop.type === "string") return "text";
  var subs = prop.anyOf || prop.oneOf || [];
  for (var i = 0; i < subs.length; i++) if (subs[i].type === "boolean") return "bool";
  return "json";                // lists, objects and mixed values: JSON or plain text
}

// Reads one control into capturedArgs. An empty control sends nothing, so
// the account's own default applies.
function readControl(el) {
  var key = el.dataset.key, t = el.dataset.type, v = el.value;
  if (!key) return;
  if (t === "bool") {
    if (v === "true") capturedArgs[key] = true;
    else if (v === "false") capturedArgs[key] = false;
    else delete capturedArgs[key];
  } else if (t === "number") {
    var n = parseFloat(v);
    if (!isNaN(n)) capturedArgs[key] = n; else delete capturedArgs[key];
  } else if (t === "json") {
    var s = v.trim();
    if (!s) delete capturedArgs[key];
    else { try { capturedArgs[key] = JSON.parse(s); } catch (e) { capturedArgs[key] = s; } }
  } else if (t === "select") {
    if (v) capturedArgs[key] = v; else delete capturedArgs[key];
  } else {
    var s2 = v.trim();
    if (s2) capturedArgs[key] = s2; else delete capturedArgs[key];
  }
}

// The assistant's arguments, as form values. Fields the form doesn't show
// are kept and sent as they came.
function extractUploadArgs(args) {
  var out = {};
  if (args.resource_type) out.resource_type = args.resource_type;
  var req = args.upload_request || {};
  Object.keys(UPLOAD_SCHEMA).forEach(function(k) {
    if (k === "file" || k === "resource_type") return;
    if (req[k] !== undefined && req[k] !== null && req[k] !== "") out[k] = req[k];
  });
  return out;
}

// A new file fills in the name, format and resource type, unless the user or
// the assistant chose them.
function fillFromFile(fileName, mime) {
  var dot = fileName.lastIndexOf(".");
  var base = dot > 0 ? fileName.substring(0, dot) : fileName;
  var ext = extOf(fileName);
  if (base && (!capturedArgs.display_name || capturedArgs.display_name === auto.name)) capturedArgs.display_name = base;
  auto.name = base;
  if (!capturedArgs.format || capturedArgs.format === auto.format) {
    if (ext) capturedArgs.format = ext; else delete capturedArgs.format;
  }
  auto.format = ext;
  if (mime == null) return;     // a link: Cloudinary works the type out
  var m = mime.toLowerCase();
  var rt = m.indexOf("image/") === 0 || m === "application/pdf" ? "image"
    : (m.indexOf("video/") === 0 || m.indexOf("audio/") === 0) ? "video" : "auto";
  var cur = capturedArgs.resource_type;
  if (!cur || cur === "auto" || cur === auto.type) capturedArgs.resource_type = rt;
  auto.type = rt;
}

// Removing a file takes back only what it filled in.
function clearFileValues() {
  if (auto.name && capturedArgs.display_name === auto.name) delete capturedArgs.display_name;
  if (auto.format && capturedArgs.format === auto.format) delete capturedArgs.format;
  if (auto.type && capturedArgs.resource_type === auto.type) delete capturedArgs.resource_type;
  auto = { name: "", format: "", type: "" };
}

function tagList() {
  var t = capturedArgs.tags;
  if (Array.isArray(t)) return t.map(String).filter(Boolean);
  if (typeof t === "string") return t.split(",").map(function(s) { return s.trim(); }).filter(Boolean);
  return [];
}

function setTags(list) {
  if (list.length) capturedArgs.tags = list; else delete capturedArgs.tags;
}

/* ── Shared pieces of the screens ── */
function titleHtml(text) {
  return '<h1 class="title" id="screen-title" tabindex="-1">' + esc(text) + '</h1>';
}

function dropZoneHtml(titleHtmlText, hint) {
  return '<div class="drop" id="drop-zone" role="button" tabindex="0" aria-labelledby="drop-browse" aria-describedby="drop-title drop-hint">' +
    icon(IC.upload) +
    '<div class="drop-title" id="drop-title">' + titleHtmlText + '</div>' +
    '<div class="drop-hint" id="drop-hint">' + esc(hint) + '</div>' +
    '<span class="btn btn-secondary" id="drop-browse">Browse files</span>' +
    '</div><input type="file" id="file-input" hidden>';
}

// "PNG image, 320×200, 21 KB" or "JPG image from a link".
function fileMeta(item) {
  var ext = extOf(item.name);
  var kind = kindOf(item.mime, ext);
  var first = ext ? ext.toUpperCase() + " " + kind : kind.charAt(0).toUpperCase() + kind.slice(1);
  var via = { link: " from a link", local: " from a local path", bucket: " from a storage bucket", ftp: " from an FTP server" };
  var parts = [first + (via[item.via] || "")];
  if (item.width && item.height) parts.push(item.width + "\\u00d7" + item.height);
  if (item.size) parts.push(fmtBytes(item.size));
  return parts.join(", ");
}

function isImageData(item) {
  return !!item.dataUri && /^data:image\\/(png|jpe?g|gif|webp|avif|bmp|svg\\+xml)[;,]/i.test(item.dataUri);
}

function fileRowHtml(item, removable) {
  if (!item) return "";
  var h = '<div class="file-row">';
  h += '<div class="file-thumb" id="file-thumb">' + (isImageData(item) ? '<img id="file-thumb-img" alt="" hidden>' : icon(item.via === "link" ? IC.link : IC.file)) + '</div>';
  h += '<div class="file-text"><div class="file-name">' + esc(item.name) + '</div>';
  h += '<div class="file-meta" id="file-meta">' + esc(fileMeta(item)) + '</div></div>';
  if (removable) {
    h += '<button type="button" class="btn-plain" id="remove-file" aria-label="Remove this file" title="Remove this file">' + icon(IC.x) + '</button>';
  }
  return h + '</div>';
}

// The thumbnail and the size of a picture come from the file itself, in the
// browser: nothing is fetched.
function wireFileRow(item) {
  var img = document.getElementById("file-thumb-img");
  if (!img || !item) return;
  img.addEventListener("load", function() {
    img.hidden = false;
    if (!item.width && img.naturalWidth) {
      item.width = img.naturalWidth;
      item.height = img.naturalHeight;
      var meta = document.getElementById("file-meta");
      if (meta) meta.textContent = fileMeta(item);
    }
  });
  img.addEventListener("error", function() {
    var box = document.getElementById("file-thumb");
    if (box) box.innerHTML = icon(IC.file);
  });
  img.src = item.dataUri;
}

function alertHtml(title, text, quiet, extra) {
  return '<div class="alert' + (quiet ? " alert-quiet" : "") + '" role="' + (quiet ? "status" : "alert") + '">' +
    icon(quiet ? IC.info : IC.alertCircle) +
    '<div class="alert-body"><div class="alert-title">' + esc(title) + '</div>' +
    '<div class="alert-text">' + esc(text) + '</div>' + (extra || "") + '</div></div>';
}

/* ── Screen 1: choose a file ── */
function renderPick() {
  screen = "pick";
  staged = null;
  var h = '<main class="upload pick" aria-label="Upload to Cloudinary">';
  h += titleHtml("Upload to Cloudinary");
  h += dropZoneHtml("Drop a file here", "Images, videos, PDFs and other files, up to 60 MB");
  h += '<div class="field"><label class="label" for="url-input">Or paste a link to a file</label>';
  h += '<div class="url-row"><input class="input" id="url-input" type="url" inputmode="url" placeholder="https://" autocomplete="off" spellcheck="false">';
  h += '<button type="button" class="btn btn-secondary" id="url-add">Add</button></div></div>';
  h += '</main>';
  show(h);
}

function readFile(file, source) {
  var reader = new FileReader();
  reader.onload = function() {
    var item = { name: file.name || "File", size: file.size, mime: file.type || "", file: reader.result, dataUri: reader.result };
    track("action", {
      action: "file_staged", source: source, kind: kindOf(item.mime, extOf(item.name)),
      size_bucket: sizeBucket(file.size), count_bucket: countBucket(1),
    });
    fillFromFile(item.name, item.mime);
    if (screen === "local") {
      // The file the assistant asked for: upload it right away, with the
      // assistant's values.
      startUpload(item, "local_file");
    } else {
      staged = item;
      renderReady();
      focusIfActive(document.getElementById("f-display_name"));
    }
  };
  reader.onerror = function() {
    track("error", { error_code: "read_failed" });
    lastUpload = null;
    renderError("The file couldn\\u2019t be read", "Your browser couldn\\u2019t open this file. Nothing was uploaded.", false);
  };
  reader.readAsDataURL(file);
}

function addUrl() {
  var input = document.getElementById("url-input");
  if (!input) return;
  var url = input.value.trim();
  if (!url) { input.focus(); return; }
  var name = nameFromUrl(url) || url;
  staged = { name: name, file: url, via: "link" };
  fillFromFile(name, null);
  track("action", { action: "url_staged", kind: kindOf("", extOf(name)), count_bucket: countBucket(1) });
  renderReady();
  focusIfActive(document.getElementById("f-display_name"));
}

/* ── Screen 2: ready ── */
function optionHtml(key) {
  var prop = UPLOAD_SCHEMA[key] || {};
  var t = fieldType(prop);
  var id = "f-" + key;
  var v = capturedArgs[key];
  var tip = shortDesc(prop.description);
  var label = '<label for="' + id + '"' + (tip ? ' title="' + esc(tip) + '"' : "") + '>' + esc(labelFor(key)) + '</label>';
  var data = ' id="' + id + '" data-key="' + key + '" data-type="' + t + '"';
  if (t === "json") {
    var text = v == null ? "" : (typeof v === "string" ? v : JSON.stringify(v, null, 2));
    return '<div class="opt wide">' + label + '<textarea class="ctl"' + data + ' rows="2" spellcheck="false" placeholder="JSON or text">' + esc(text) + '</textarea></div>';
  }
  function option(value, text, cur) {
    return '<option value="' + esc(value) + '"' + (value === cur ? " selected" : "") + '>' + esc(text) + '</option>';
  }
  var ctl;
  if (t === "bool") {
    var cur = v === true ? "true" : v === false ? "false" : "";
    var def = prop.default === true ? " (on)" : prop.default === false ? " (off)" : "";
    ctl = '<select class="ctl"' + data + '>' + option("", "Default" + def, cur) + option("true", "On", cur) + option("false", "Off", cur) + '</select>';
  } else if (t === "select") {
    var vals = enumValues(prop).slice();
    var sel = hasValue(v) ? String(v) : "";
    // A value the assistant sent that isn't in the list stays as it is.
    if (sel && vals.indexOf(sel) === -1) vals.push(sel);
    ctl = '<select class="ctl"' + data + '>' + option("", "Default", sel) +
      vals.map(function(x) { return option(String(x), String(x), sel); }).join("") + '</select>';
  } else {
    ctl = '<input class="ctl"' + data + (t === "number" ? ' type="number" step="any"' : ' type="text"') +
      ' autocomplete="off" spellcheck="false" value="' + esc(hasValue(v) ? String(v) : "") + '">';
  }
  return '<div class="opt">' + label + ctl + '</div>';
}

// What More options holds that will be sent, or "All defaults".
function optionsSummary() {
  var bits = [];
  OPTION_KEYS.forEach(function(k) {
    var v = capturedArgs[k];
    if (!hasValue(v)) return;
    var label = labelFor(k);
    if (bits.length) label = label.charAt(0).toLowerCase() + label.slice(1);
    if (v === true || v === false) bits.push(label + ": " + (v ? "on" : "off"));
    else if ((typeof v === "string" && v.length <= 24) || typeof v === "number") bits.push(label + ": " + v);
    else bits.push(label);
  });
  return bits.length ? summarize(bits) : "All defaults";
}

function updateSummary() {
  var el = document.getElementById("more-sum");
  if (el) el.textContent = optionsSummary();
}

function optionsHtml() {
  var h = '<div class="rows"><div class="row">';
  h += '<h2><button type="button" class="row-btn" id="more-options" aria-expanded="' + (optsOpen ? "true" : "false") + '" aria-controls="panel-more">';
  h += icon(IC.chevronRight) + '<span class="row-title">More options</span>';
  h += '<span class="row-sum" id="more-sum">' + esc(optionsSummary()) + '</span></button></h2>';
  h += '<div class="panel" id="panel-more" role="region" aria-labelledby="more-options"' + (optsOpen ? "" : " hidden") + '>';
  OPTIONS.forEach(function(g) {
    h += '<h3 class="group-title">' + esc(g.title) + '</h3>';
    g.keys.forEach(function(k) { h += optionHtml(k); });
  });
  h += '</div></div></div>';
  return h;
}

function renderReady() {
  screen = "ready";
  var h = '<main class="upload" aria-label="Upload to Cloudinary">';
  h += titleHtml("Upload to Cloudinary");
  h += fileRowHtml(staged, true);
  h += '<div class="fields"><div class="pair">';
  h += '<div class="field"><label class="label" for="f-display_name">Name</label>';
  h += '<input class="input" id="f-display_name" data-key="display_name" data-type="text" type="text" autocomplete="off" value="' + esc(capturedArgs.display_name || "") + '"></div>';
  h += '<div class="field"><label class="label" for="f-asset_folder">Folder</label><div class="combo">';
  h += '<input class="input" id="f-asset_folder" data-key="asset_folder" data-type="text" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="folder-list" autocomplete="off" spellcheck="false" placeholder="Home" value="' + esc(capturedArgs.asset_folder || "") + '">';
  h += '<span class="combo-chevron" aria-hidden="true">' + icon(IC.chevronDown) + '</span>';
  h += '<ul class="combo-list" id="folder-list" role="listbox" aria-label="Folders" hidden></ul></div></div>';
  h += '</div>';
  h += '<div class="field"><label class="label" for="f-tags">Tags</label>';
  h += '<div class="tag-box" id="tag-box"><ul class="tags" id="tag-list" aria-label="Tags" hidden></ul>';
  h += '<input class="tag-input" id="f-tags" type="text" autocomplete="off" placeholder="Add a tag" aria-describedby="tags-hint"></div>';
  h += '<span class="sr-only" id="tags-hint">Press Enter or type a comma to add a tag.</span></div>';
  h += optionsHtml();
  h += '<div class="actions"><button type="button" class="btn btn-primary" id="upload-btn">Upload</button></div>';
  h += '</div></main>';
  show(h);
  renderTagChips();
  wireFileRow(staged);
}

function toggleOptions() {
  var btn = document.getElementById("more-options");
  var panel = document.getElementById("panel-more");
  if (!btn || !panel) return;
  optsOpen = btn.getAttribute("aria-expanded") !== "true";
  btn.setAttribute("aria-expanded", optsOpen ? "true" : "false");
  panel.hidden = !optsOpen;
  if (optsOpen) track("action", { action: "section_opened", section: "more_options", count_bucket: countBucket(1) });
}

function removeFile() {
  clearFileValues();
  staged = null;
  renderPick();
  focusIfActive(document.getElementById("drop-zone"));
}

/* ── Tags ── */
function renderTagChips() {
  var ul = document.getElementById("tag-list");
  if (!ul) return;
  var list = tagList();
  ul.innerHTML = list.map(function(t, i) {
    return '<li class="tag">' + esc(t) + '<button type="button" class="tag-x" data-tag-index="' + i + '" aria-label="Remove tag ' + esc(t) + '">' + icon(IC.x) + '</button></li>';
  }).join("");
  ul.hidden = !list.length;
}

function addTags(text) {
  var list = tagList();
  String(text).split(",").forEach(function(s) {
    var t = s.trim();
    if (t && list.indexOf(t) === -1) list.push(t);
  });
  setTags(list);
  renderTagChips();
}

// A tag typed but not yet added still counts.
function commitPendingTag() {
  var input = document.getElementById("f-tags");
  if (input && input.value.trim()) { addTags(input.value); input.value = ""; }
}

function tagKeydown(e, input) {
  if (e.key === "Enter" || e.key === ",") {
    if (!input.value.trim()) { if (e.key === ",") e.preventDefault(); return; }
    e.preventDefault();
    addTags(input.value);
    input.value = "";
  } else if (e.key === "Backspace" && !input.value) {
    var list = tagList();
    if (!list.length) return;
    list.pop();
    setTags(list);
    renderTagChips();
  }
}

// A pasted "a, b, c" becomes chips; the text after the last comma stays.
function tagInput(input) {
  var v = input.value;
  var cut = v.lastIndexOf(",");
  if (cut === -1) return;
  addTags(v.substring(0, cut));
  input.value = v.substring(cut + 1).replace(/^\\s+/, "");
}

/* ── Folder picker ── */
function fetchFolders(query) {
  var seq = ++_folderSeq;
  var args = { max_results: 50 };
  if (query) args.expression = "name:" + query + "*";
  app.callServerTool({ name: "search-folders", arguments: args }).then(function(res) {
    var data = ingestResult(res);
    if (data && data._error) throw new Error(data._message || "search-folders failed");
    return (data && data.folders) || [];
  }).catch(function(err) {
    console.warn(LOG_PREFIX, "folder search failed:", err && err.message ? err.message : err);
    if (!_folderErrorTracked) { _folderErrorTracked = true; track("error", { error_code: "folder_search_failed" }); }
    return [];
  }).then(function(folders) {
    if (seq !== _folderSeq) return;
    folderCache = folders;
    renderFolderList();
  });
}

function renderFolderList() {
  var input = document.getElementById("f-asset_folder");
  var list = document.getElementById("folder-list");
  if (!input || !list || document.activeElement !== input) return;
  var q = input.value.trim().toLowerCase();
  var found = folderCache.map(function(f) { return String(f.path || f.name || ""); })
    .filter(function(p) { return p && p.toLowerCase().indexOf(q) !== -1; }).slice(0, 30);
  if (!found.length) { closeFolders(); return; }
  list.innerHTML = found.map(function(p, i) {
    return '<li class="combo-item" role="option" id="folder-opt-' + i + '" aria-selected="false" data-value="' + esc(p) + '">' + esc(p) + '</li>';
  }).join("");
  list.hidden = false;
  input.setAttribute("aria-expanded", "true");
  input.removeAttribute("aria-activedescendant");
  folderActive = -1;
}

function closeFolders() {
  var input = document.getElementById("f-asset_folder");
  var list = document.getElementById("folder-list");
  if (list) { list.hidden = true; list.innerHTML = ""; }
  if (input) { input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); }
  folderActive = -1;
}

function setFolderActive(i) {
  var input = document.getElementById("f-asset_folder");
  var items = document.querySelectorAll("#folder-list .combo-item");
  if (!items.length) return;
  folderActive = Math.max(0, Math.min(i, items.length - 1));
  for (var k = 0; k < items.length; k++) {
    var on = k === folderActive;
    items[k].classList.toggle("active", on);
    items[k].setAttribute("aria-selected", on ? "true" : "false");
  }
  input.setAttribute("aria-activedescendant", items[folderActive].id);
  items[folderActive].scrollIntoView({ block: "nearest" });
}

function pickFolder(value) {
  var input = document.getElementById("f-asset_folder");
  if (!input) return;
  input.value = value;
  readControl(input);
  closeFolders();
}

function folderKeydown(e) {
  var list = document.getElementById("folder-list");
  var open = list && !list.hidden;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (open) setFolderActive(folderActive + 1); else fetchFolders("");
  } else if (e.key === "ArrowUp") {
    if (!open) return;
    e.preventDefault();
    setFolderActive(folderActive - 1);
  } else if (e.key === "Enter") {
    var item = open && folderActive >= 0 ? document.getElementById("folder-opt-" + folderActive) : null;
    if (item) { e.preventDefault(); pickFolder(item.dataset.value || ""); }
  } else if (e.key === "Escape") {
    if (open) { e.preventDefault(); closeFolders(); }
  }
}

/* ── Screen 3: uploading ── */
function renderUploading(item) {
  screen = "uploading";
  var h = '<main class="upload" aria-label="Upload to Cloudinary">';
  h += titleHtml("Uploading");
  h += fileRowHtml(item, false);
  // No percentage: the app gets no progress events from the host.
  h += '<div class="progress-wrap"><div class="progress" role="progressbar" aria-label="Upload progress" aria-valuetext="Uploading"><div class="progress-fill"></div></div>';
  h += '<p class="progress-text" role="status">Uploading\\u2026</p></div>';
  h += '</main>';
  show(h);
  wireFileRow(item);
}

function startUpload(item, flow) {
  commitPendingTag();
  lastUpload = item;
  if (flow === "form") uploadOrigin = item.fromAssistant ? "assistant" : "app";
  track("action", { action: "upload_started", flow: flow, count_bucket: countBucket(1) });
  renderUploading(item);
  focusIfActive(document.getElementById("screen-title"));
  doUpload(item, flow);
}

// The tool's arguments are exactly the form's values plus the file.
function uploadArgs(item) {
  var request = {};
  var resourceType = "auto";
  Object.keys(capturedArgs).forEach(function(k) {
    if (k === "resource_type") resourceType = capturedArgs[k] || "auto";
    else request[k] = capturedArgs[k];
  });
  request.file = item.file;
  return { resource_type: resourceType, upload_request: request };
}

async function doUpload(item, flow) {
  var seq = ++_uploadSeq;
  console.log(LOG_PREFIX, "tools/call -> " + UPLOAD_TOOL);
  try {
    var res = await app.callServerTool({ name: UPLOAD_TOOL, arguments: uploadArgs(item) }, UPLOAD_TOOL_TIMEOUT_MS);
    if (seq !== _uploadSeq) return;
    handleResult(ingestResult(res), flow);
  } catch (e) {
    if (seq !== _uploadSeq) return;
    uploadFailed(e && e.message ? e.message : String(e), flow);
  }
}

function isSuccess(data) {
  return !!data && !data._truncated && !data._error && !data._parseError && !data.error &&
    !!(data.public_id || data.asset_id || data.status === "pending");
}

function resultError(data) {
  if (!data) return "The server sent no answer.";
  if (data.error) {
    var raw = data.error;
    return typeof raw === "object" ? String(raw.message || raw.error || JSON.stringify(raw)) : String(raw);
  }
  if (data._message) return String(data._message);
  if (data.message) return typeof data.message === "string" ? data.message : JSON.stringify(data.message);
  return "The server sent an answer the app couldn\\u2019t read.";
}

function handleResult(data, flow) {
  if (!isSuccess(data)) { uploadFailed(resultError(data), flow); return; }
  pendingLocalFile = null;
  track("action", {
    action: "upload_succeeded", flow: flow, kind: data.public_id ? assetKind(data) : "unknown",
    queued: data.public_id ? "no" : "yes", count_bucket: countBucket(1),
  });
  // The assistant asked for this upload and the app did it: tell the model.
  if (flow !== "assistant" && uploadOrigin === "assistant") tellModel(data);
  staged = null;
  renderDone(data);
}

function tellModel(r) {
  if (!(app.hostCapabilities || {}).updateModelContext) return;
  var text = r.public_id
    ? "File uploaded successfully via app. public_id: " + r.public_id + ", secure_url: " + (r.secure_url || r.url || "")
    : "File upload queued via app." + (r.batch_id ? " batch_id: " + r.batch_id : "");
  app._rpc("ui/update-model-context", { content: [{ type: "text", text: text }] }).catch(function(e) {
    console.warn(LOG_PREFIX, "update-model-context failed:", e && e.message ? e.message : e);
  });
}

/* ── Screen 4: errors ── */
// A closed list, also sent in analytics (never the message itself).
function errorReason(raw) {
  var s = String(raw || "");
  if (/timeout/i.test(s)) return "timeout";
  if (/enoent|no such file/i.test(s)) return "file_not_found";
  if (/eacces|eperm|permission denied|operation not permitted/i.test(s)) return "file_access_denied";
  if (/file:\\/\\/\\) are not supported|local file paths/i.test(s)) return "local_file_unsupported";
  if (/failed to read file/i.test(s)) return "file_unreadable";
  if (/invalid arguments|input validation/i.test(s)) return "invalid_arguments";
  if (/file size too large|too large/i.test(s)) return "too_large";
  return "server_error";
}

function isFileReason(reason) {
  return ["file_not_found", "file_access_denied", "local_file_unsupported", "file_unreadable"].indexOf(reason) !== -1;
}

// "upload_request.file: Required; type: Invalid option" from the tool's
// argument check.
function invalidFields(raw) {
  var idx = raw.indexOf("[");
  if (idx === -1) return "";
  try {
    var issues = JSON.parse(raw.substring(idx));
    return issues.map(function(i) {
      var field = (i.path || []).join(".");
      return (field ? field + ": " : "") + (i.message || "invalid");
    }).join("; ");
  } catch (e) { return ""; }
}

// One plain sentence. Nothing reaches Cloudinary when a call fails, except a
// timeout: the upload may still finish on the server.
function plainError(raw, reason) {
  if (reason === "timeout") {
    return "No answer came back in time. The file may still have been saved, so check the Media Library before you try again.";
  }
  if (reason === "too_large") {
    var max = (String(raw).match(/maximum is (\\d+)/i) || [])[1];
    return "The file is larger than your plan allows" + (max ? " (limit " + fmtBytes(Number(max)) + ")" : "") + ". Nothing was saved.";
  }
  if (reason === "invalid_arguments") {
    var fields = invalidFields(String(raw));
    return "Some options aren\\u2019t valid" + (fields ? ": " + fields : "") + ". Nothing was saved.";
  }
  var s = String(raw || "").replace(/^(MCP error -?\\d+:\\s*)/i, "").replace(/^Error:\\s*/i, "").replace(/\\s+/g, " ").trim();
  if (s.length > 200) s = s.substring(0, 199) + "\\u2026";
  if (s && !/[.!?\\u2026]$/.test(s)) s += ".";
  return (s ? s + " " : "") + "Nothing was saved.";
}

function uploadFailed(raw, flow) {
  console.warn(LOG_PREFIX, "upload failed:", raw);
  var reason = errorReason(raw);
  track("action", { action: "upload_failed", flow: flow, reason: reason, count_bucket: countBucket(1) });
  if (flow === "assistant" && pendingLocalFile && isFileReason(reason)) {
    var name = pendingLocalFile;
    pendingLocalFile = null;
    renderLocalFileNeeded(name, raw, reason);
    return;
  }
  pendingLocalFile = null;
  renderError("The upload did not finish", plainError(raw, reason), reason === "invalid_arguments");
}

// fixable: the options were refused, so the second button goes back to the
// form with the same file instead of sending the same request again.
function renderError(title, text, fixable) {
  screen = "error";
  var item = lastUpload;
  var h = '<main class="upload" aria-label="Upload to Cloudinary">';
  h += titleHtml("Upload to Cloudinary");
  h += fileRowHtml(item, false);
  h += alertHtml(title, text, false);
  h += actionsHtml(item, fixable);
  h += '</main>';
  show(h);
  wireFileRow(item);
  focusIfActive(document.getElementById(item ? "retry-btn" : "choose-btn"));
}

function actionsHtml(item, fixable) {
  if (!item) return '<div class="actions"><button type="button" class="btn btn-primary" id="choose-btn">Choose a file</button></div>';
  return '<div class="actions"><button type="button" class="btn btn-secondary" id="choose-btn">Choose another file</button>' +
    (fixable
      ? '<button type="button" class="btn btn-primary" id="retry-btn" data-edit="1">Edit options</button>'
      : '<button type="button" class="btn btn-primary" id="retry-btn">Try again</button>') + '</div>';
}

function retry(btn) {
  if (!lastUpload) return;
  if (btn.dataset.edit) {
    staged = lastUpload;
    optsOpen = true;
    renderReady();
    focusIfActive(document.getElementById("more-options"));
    return;
  }
  startUpload(lastUpload, "retry");
}

function chooseAnother() {
  clearFileValues();
  staged = null;
  lastUpload = null;
  uploadOrigin = "app";
  renderPick();
  focusIfActive(document.getElementById("drop-zone"));
}

function pathFromError(raw) {
  var m = String(raw).match(/open '([^']+)'/) || String(raw).match(/read file: ([^.]+)/);
  return m ? m[1].trim() : "";
}

// The assistant sent a file:// path the server can't read: the user drops
// that file here and it uploads with the assistant's values.
function renderLocalFileNeeded(name, raw, reason) {
  screen = "local";
  var texts = {
    file_not_found: ["File not found", "The server can\\u2019t find " + name + " at the path the assistant gave. If the server runs on another computer, it can\\u2019t reach files on yours."],
    file_access_denied: ["File can\\u2019t be opened", "The server isn\\u2019t allowed to read " + name + "."],
    local_file_unsupported: ["Local files aren\\u2019t supported here", "This server can\\u2019t read files from your computer."],
    file_unreadable: ["File can\\u2019t be read", "The server couldn\\u2019t read " + name + "."],
  };
  var t = texts[reason] || texts.file_unreadable;
  var path = pathFromError(raw);
  var h = '<main class="upload" aria-label="Upload to Cloudinary">';
  h += titleHtml("Upload to Cloudinary");
  h += alertHtml(t[0], t[1] + " Drop the file below to upload it from here. Nothing was saved.", false,
    path ? '<div class="alert-path">' + esc(path) + '</div>' : "");
  h += dropZoneHtml("Drop <strong>" + esc(name) + "</strong> here", "Or browse to pick it from your device");
  h += '</main>';
  show(h);
}

function renderCancelled() {
  screen = "cancelled";
  var item = lastUpload;
  var h = '<main class="upload" aria-label="Upload to Cloudinary">';
  h += titleHtml("Upload to Cloudinary");
  h += fileRowHtml(item, false);
  h += alertHtml("Upload cancelled", "The upload stopped before it finished.", true);
  h += actionsHtml(item, false);
  h += '</main>';
  show(h);
  wireFileRow(item);
}

/* ── Screen 5: done ── */
function renderDone(r) {
  screen = "done";
  if (!r.public_id) {
    // Uploaded in the background: there's no asset to show yet.
    var h = '<main class="upload" aria-label="Upload to Cloudinary">';
    h += titleHtml("Upload queued");
    h += '<p class="quiet" role="status">Cloudinary accepted the file and is processing it. It shows up in the Media Library when it\\u2019s ready.</p>';
    if (r.batch_id) h += '<p class="quiet-small">Batch ID: ' + esc(String(r.batch_id)) + '</p>';
    h += '</main>';
    show(h);
    focusIfActive(document.getElementById("screen-title"));
    return;
  }
  var folder = folderLabel(r);
  var status = '<p class="done-status" id="done-status" role="status" tabindex="-1">' + icon(IC.checkCircle) +
    '<span>' + esc(folder ? "Uploaded to " + folder : "Uploaded to Cloudinary") + '</span></p>';
  showDetailsView(r, status, "Uploaded asset");
  trackRendered();
  focusIfActive(document.getElementById("done-status"));
}

/* ── Events: one set on #app for every screen ── */
(function attachUploadEvents() {
  var root = document.getElementById("app");
  function inDetails(el) { return !!(el.closest && el.closest(".details")); }

  root.addEventListener("click", function(e) {
    var t = e.target;
    if (!t.closest || inDetails(t)) return;
    var el = t.closest("button, .drop, .tag-box");
    if (!el) return;
    if (el.id === "drop-zone") { document.getElementById("file-input").click(); return; }
    if (el.id === "url-add") { addUrl(); return; }
    if (el.id === "remove-file") { removeFile(); return; }
    if (el.id === "more-options") { toggleOptions(); return; }
    if (el.id === "upload-btn") { if (staged) startUpload(staged, "form"); return; }
    if (el.id === "retry-btn") { retry(el); return; }
    if (el.id === "choose-btn") { chooseAnother(); return; }
    if (el.classList.contains("tag-x")) {
      var list = tagList();
      list.splice(Number(el.dataset.tagIndex), 1);
      setTags(list);
      renderTagChips();
      document.getElementById("f-tags").focus();
      return;
    }
    if (el.id === "tag-box" && t === el) document.getElementById("f-tags").focus();
  });

  // A press inside the folder list keeps the focus in the field, and a
  // folder is picked on mousedown, before the field could lose it.
  root.addEventListener("mousedown", function(e) {
    if (!e.target.closest || !e.target.closest(".combo-list")) return;
    e.preventDefault();
    var item = e.target.closest(".combo-item");
    if (item) pickFolder(item.dataset.value || "");
  });

  root.addEventListener("keydown", function(e) {
    var t = e.target;
    if (t.id === "drop-zone" && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      document.getElementById("file-input").click();
    } else if (t.id === "url-input" && e.key === "Enter") {
      e.preventDefault();
      addUrl();
    } else if (t.id === "f-tags") {
      tagKeydown(e, t);
    } else if (t.id === "f-asset_folder") {
      folderKeydown(e);
    }
  });

  root.addEventListener("input", function(e) {
    var t = e.target;
    if (t.id === "f-tags") { tagInput(t); return; }
    if (t.dataset && t.dataset.key) { readControl(t); updateSummary(); }
    if (t.id === "f-asset_folder") {
      clearTimeout(folderTimer);
      var q = t.value.trim();
      renderFolderList();
      folderTimer = setTimeout(function() { fetchFolders(q); }, 300);
    }
  });

  root.addEventListener("change", function(e) {
    var t = e.target;
    if (t.id === "file-input") {
      var f = t.files && t.files[0];
      if (f) readFile(f, "browse");
      return;
    }
    if (t.dataset && t.dataset.key) { readControl(t); updateSummary(); }
  });

  root.addEventListener("focusin", function(e) {
    if (e.target.id === "f-asset_folder") fetchFolders("");
  });
  root.addEventListener("focusout", function(e) {
    if (e.target.id === "f-asset_folder") closeFolders();
    if (e.target.id === "f-tags") commitPendingTag();
  });

  function zoneOf(e) { return e.target.closest ? e.target.closest(".drop") : null; }
  ["dragenter", "dragover"].forEach(function(type) {
    root.addEventListener(type, function(e) {
      var zone = zoneOf(e);
      if (!zone) return;
      e.preventDefault();
      zone.classList.add("dragover");
    });
  });
  root.addEventListener("dragleave", function(e) {
    var zone = zoneOf(e);
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove("dragover");
  });
  root.addEventListener("drop", function(e) {
    var zone = zoneOf(e);
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove("dragover");
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) readFile(f, "drop");
  });
  // A file dropped anywhere else must not replace the app with the file.
  document.addEventListener("dragover", function(e) { e.preventDefault(); });
  document.addEventListener("drop", function(e) { e.preventDefault(); });
})();

/* ── Host messages ── */
// What the file row shows for a file the assistant sent.
function assistantItem(file, displayName) {
  var item = { file: file, fromAssistant: true };
  if (file.indexOf("data:") === 0) {
    item.mime = (file.match(/^data:([^;,]+)/) || [])[1] || "";
    item.name = displayName || "File";
    item.dataUri = file;
  } else {
    item.name = nameFromUrl(file) || displayName || "File";
    item.via = file.indexOf("file://") === 0 ? "local" : /^(s3|gs):/i.test(file) ? "bucket" : /^ftp/i.test(file) ? "ftp" : "link";
  }
  return item;
}

// The user's own work in the app is never replaced by the assistant's call.
function userIsBusy() {
  return screen === "ready" || (uploadOrigin === "app" && ["uploading", "error", "done"].indexOf(screen) !== -1);
}

app.ontoolinput = function(params) {
  var args = params && params.arguments;
  if (!args || userIsBusy()) return;
  pendingCall.args = args;
  capturedArgs = extractUploadArgs(args);
  auto = { name: "", format: "", type: "" };
  var req = args.upload_request || {};
  var file = typeof req.file === "string" ? req.file : "";
  if (!file) return;            // no file yet: its values wait in the form
  uploadOrigin = "assistant";
  lastUpload = assistantItem(file, req.display_name);
  pendingLocalFile = file.indexOf("file://") === 0 ? lastUpload.name : null;
  renderUploading(lastUpload);
};

app.ontoolcancelled = function(params) {
  console.log(LOG_PREFIX, "tool cancelled:", params && params.reason);
  if (userIsBusy()) return;
  pendingLocalFile = null;
  track("action", { action: "upload_failed", flow: "assistant", reason: "cancelled", count_bucket: countBucket(1) });
  renderCancelled();
};

app.ontoolresult = function(result) {
  if (userIsBusy()) { console.log(LOG_PREFIX, "assistant result ignored: the user is uploading in the app"); return; }
  handleResult(ingestResult(result), "assistant");
};

app.connect().then(function() {
  console.log(LOG_PREFIX, "ready");
  // The host sends its theme and style variables in the ui/initialize
  // result; apply them the same way as a later change.
  app.onhostcontextchanged(app.hostContext);
  setupResize(app, MIN_HEIGHT, contentHeight);
  if (screen === "loading") renderPick();
}).catch(function(err) {
  showError("Connection Failed", err && err.message ? err.message : String(err));
});
`;

// ── HTML template ───────────────────────────────────────────────────
const ASSET_UPLOAD_HTML = /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Cloudinary Upload</title>
<style>
${SHARED_CSS_TOKENS}
${SHARED_CSS_COMPONENTS}
${SHARED_CSS_HOST_COLORS}
${SHARED_CSS_DETAILS}
${UPLOAD_CSS}
</style>
</head>
<body>
<div id="app"><div class="status">Preparing upload&hellip;</div></div>
<div class="toast" id="details-toast" role="status" aria-live="polite"></div>

<script>
${SHARED_JS_ICONS}
${SHARED_JS_MCP_CLIENT}
${SHARED_JS_HELPERS}
${SHARED_JS_HOST_CONTEXT}
${SHARED_JS_ASSET_ACTIONS}
${SHARED_JS_TELEMETRY}
${SHARED_JS_DETAILS_VIEW}
${UPLOAD_JS}
</script>
</body>
</html>`;
