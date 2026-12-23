/*
 * MCP App for the upload tools. Colors, font and theme follow the host.
 *
 * It has two modes, chosen by the tool that opened it (the tool name is baked
 * into the served HTML, see uri.ts):
 *
 * - upload-asset: it shows the result of the upload the assistant ran: the
 *   uploaded asset in the same details view as the details app
 *   (SHARED_JS_DETAILS_VIEW), under a short success line. A host shows the app
 *   only for a call that succeeded (seen in Claude Desktop), so this mode has
 *   no picker, no form and no error view. A failed or cancelled call shows
 *   one quiet line, for a host that does show the app then.
 *
 * - upload-from-computer: a file picker. The user drops or browses for one or
 *   several files. For each file, one at a time, the app asks the server's
 *   sign-upload tool for a signature and posts the file itself straight to
 *   the Cloudinary Upload API: the file never passes through the MCP server.
 *   One uploaded file ends on the details view, several on a short list. The
 *   file, the API key and the signature go only into that upload: never to
 *   the console, analytics or the model.
 */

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
import { SIGN_UPLOAD_TOOL, UPLOAD_API_ORIGINS } from "./sign-upload.js";
import {
  PICKER_MAX_FILE_MB,
  UPLOAD_FROM_COMPUTER_TOOL,
} from "./upload-from-computer.js";
import { injectToolName } from "./uri.js";

export function getAssetUploadHtml(toolName?: string): string {
  return injectToolName(ASSET_UPLOAD_HTML, toolName);
}

// ── CSS ─────────────────────────────────────────────────────────────
const UPLOAD_CSS = /* css */ `
body { padding: var(--cld-sp-lg); }
/* Success text: the light token is too pale for small text on white. */
:root { --app-ok: #1d7a0a; }
[data-theme="dark"] { --app-ok: var(--cld-success); }
[tabindex="-1"]:focus-visible {
  outline: 2px solid var(--cld-accent); outline-offset: 2px;
}

.upload {
  max-width: 860px; margin: 0 auto;
  display: flex; flex-direction: column; gap: var(--cld-sp-lg);
}
.title { font-size: 20px; line-height: 28px; font-weight: 600; color: var(--app-text); }

/* ── Done ── */
.done-status { display: flex; align-items: center; gap: var(--cld-sp-xs); font-size: 13px; color: var(--app-ok); }
.done-status svg.ic { width: 18px; height: 18px; }
.quiet { color: var(--app-text2); }
.quiet-small { font-size: 13px; color: var(--app-text2); overflow-wrap: anywhere; }

/* ── File picker (opened by upload-from-computer) ── */
:root { --app-bad: var(--cld-error); }
.upload.pick { gap: var(--cld-sp-md); }
.btn-secondary {
  padding: 0 var(--cld-sp-md); border: 1px solid var(--app-border);
  background: transparent; color: var(--app-text);
}
.btn-secondary:hover { background: var(--app-sunken); }
.drop {
  border: 1.5px dashed color-mix(in srgb, var(--app-text2) 60%, transparent);
  border-radius: var(--cld-radius); padding: 28px var(--cld-sp-md);
  display: flex; flex-direction: column; align-items: center; gap: var(--cld-sp-xs);
  text-align: center; cursor: pointer;
}
.drop:hover, .drop.dragover {
  border-color: var(--cld-accent);
  background: color-mix(in srgb, var(--cld-accent) 8%, transparent);
}
.drop > svg.ic { width: 28px; height: 28px; stroke-width: 1.6; color: var(--app-text2); }
.drop-title { font-weight: 600; color: var(--app-text); }
.drop-hint { font-size: 13px; color: var(--app-text2); overflow-wrap: anywhere; }
.drop .btn { margin-top: var(--cld-sp-xs); }
.pick-status { font-size: 13px; color: var(--app-text2); min-height: 20px; }
.file-list { list-style: none; display: flex; flex-direction: column; gap: var(--cld-sp-xs); }
.file-row {
  display: flex; align-items: center; gap: var(--cld-sp-sm);
  padding: var(--cld-sp-xs) var(--cld-sp-sm);
  border: 1px solid var(--app-border); border-radius: var(--cld-radius);
}
.file-state { display: flex; flex: none; color: var(--app-text2); }
.file-row[data-state="done"] .file-state { color: var(--app-ok); }
.file-row[data-state="failed"] .file-state { color: var(--app-bad); }
.file-text { flex: 1 1 auto; min-width: 0; }
.file-name { font-weight: 600; color: var(--app-text); overflow-wrap: anywhere; }
.file-meta { font-size: 13px; color: var(--app-text2); }
.file-error { font-size: 13px; color: var(--app-text); overflow-wrap: anywhere; }
.file-actions { display: flex; flex: none; gap: var(--cld-sp-xs); }
.spinner {
  width: 18px; height: 18px; border-radius: 50%;
  border: 2px solid var(--app-border); border-top-color: var(--cld-accent);
  animation: spin 0.7s linear infinite;
}
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
.back-row, .help-row { display: flex; }
`;

// ── JS ──────────────────────────────────────────────────────────────
const UPLOAD_JS = /* js */ `
var LOG_PREFIX = "[upload]";
var MIN_HEIGHT = 120;
var BODY_PADDING = 20;          // px around the screen; matches the CSS
var UPLOAD_TOOL = "upload-asset";
var PICKER_TOOL = "${UPLOAD_FROM_COMPUTER_TOOL}";
var TRACK_APP = "asset-upload";
var TRACK_TOOLS = [UPLOAD_TOOL, PICKER_TOOL];
var displayMode = "inline";
// The tool that opened the app decides the mode: a file picker for
// upload-from-computer, the result of the assistant's upload otherwise.
var pickerMode = window.__MCP_TOOL_NAME__ === PICKER_TOOL;
var pendingCall = { name: pickerMode ? PICKER_TOOL : UPLOAD_TOOL, args: null };
// The picker is on screen before its own tool result arrives, and on a hosted
// server that result brings the cloud name. Its first events wait for it,
// for this long at most.
var PICKER_RESULT_WAIT_MS = 1500;
if (pickerMode) holdEventsForCloudName(PICKER_RESULT_WAIT_MS);

var screen = "loading";         // loading, stopped, done, pick
var _renderTracked = false;

var app = createApp({ name: "Cloudinary Upload", version: "1.0.0" });
// No theme switch: the screen follows the host's theme, like the other apps.
setupHostContext(app);
followHost(app, BODY_PADDING);
attachDetailsEvents();

/* ── Small helpers ── */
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

function titleHtml(text) {
  return '<h1 class="title" id="screen-title" tabindex="-1">' + esc(text) + '</h1>';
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

function handleResult(data) {
  // A result the app can't read says nothing about the upload itself: it may
  // well have succeeded, so the screen must not call it a failure.
  if (!data || data._truncated || data._parseError) { resultUnreadable(); return; }
  if (!isSuccess(data)) { uploadFailed(resultError(data)); return; }
  track("action", {
    action: "upload_succeeded", kind: data.public_id ? assetKind(data) : "unknown",
    queued: data.public_id ? "no" : "yes", count_bucket: countBucket(1),
  });
  renderDone(data);
}

/* ── A call that did not finish ── */
// A closed list, also sent in analytics (never the message itself).
function errorReason(raw) {
  var s = String(raw || "");
  if (s === "cancelled") return "cancelled";
  if (/timeout/i.test(s)) return "timeout";
  if (/enoent|no such file/i.test(s)) return "file_not_found";
  if (/eacces|eperm|permission denied|operation not permitted/i.test(s)) return "file_access_denied";
  if (/file:\\/\\/\\) are not supported|local file paths/i.test(s)) return "local_file_unsupported";
  if (/failed to read file/i.test(s)) return "file_unreadable";
  if (/invalid arguments|input validation/i.test(s)) return "invalid_arguments";
  if (/\\b413\\b|payload too large|request entity too large/i.test(s)) return "request_too_large";
  if (/file size too large|too large/i.test(s)) return "too_large";
  if (isRateLimit(s, 0)) return "rate_limited";
  if (STALE_REQUEST.test(s)) return "stale_request";
  return "server_error";
}

/* ── What to do after a refusal Cloudinary documents ── */
// Only the cases in Cloudinary's docs get a hint; any other error keeps its
// words alone. "File size too large. Got <n>. Maximum is <n>." is the plan's
// limit for one file (or the 100 MB a single request may carry, which the
// picker's cap stays under). The Console's account page lists the plan's
// limits and has its Change plan button.
var PLAN_URL = "https://console.cloudinary.com/app/settings/account";
var FILE_SIZE_LIMIT = /file size too large/i;
// A signature older than one hour, or one made on a computer whose clock is
// off. The picker signs right before it sends, so its own retry would only
// fail again: the user tries again instead.
var STALE_REQUEST = /stale request/i;
var PLAN_HINT = "Make the file smaller, or see your plan\\u2019s limits in the Console.";
var WAIT_HINT = "Wait a minute and try again.";
var STALE_HINT = "Try again, and if it fails the same way, check the clock on the computer that runs the server.";

// The Upload API isn't rate limited, but Cloudinary's rate-limit answer
// (420 or 429, "Rate limit exceeded") may still come. A 420 that names an
// add-on subscription is a different problem: waiting won't fix it.
function isRateLimit(text, status) {
  var s = String(text || "");
  if (/subscription/i.test(s)) return false;
  return status === 420 || status === 429 || /rate limit|too many requests|\\bstatus 42[09]\\b/i.test(s);
}

function openPlan() {
  trackAction("plan_limits_opened", 1);
  openLink(PLAN_URL);
}

// The line after "The upload did not finish.", for the reasons above.
function failedHelp(raw, reason) {
  if (reason === "too_large" && FILE_SIZE_LIMIT.test(String(raw || ""))) {
    return { text: "The file is over Cloudinary\\u2019s size limit for one file. " + PLAN_HINT, plan: true };
  }
  if (reason === "rate_limited") return { text: "Cloudinary got too many requests. " + WAIT_HINT, plan: false };
  if (reason === "stale_request") return { text: "The upload\\u2019s signature had expired. " + STALE_HINT, plan: false };
  return null;
}

// A host that shows the app for a failed or cancelled call gets one quiet
// line instead of the waiting line. The assistant explains what happened;
// a documented refusal also says what to do.
function uploadFailed(raw) {
  console.warn(LOG_PREFIX, "upload failed:", raw);
  var reason = errorReason(raw);
  track("action", { action: "upload_failed", reason: reason, count_bucket: countBucket(1) });
  screen = "stopped";
  var help = failedHelp(raw, reason);
  var h = '<main class="upload" aria-label="Upload to Cloudinary"><p class="quiet" role="status">The upload did not finish.' +
    (help ? " " + esc(help.text) : "") + '</p>';
  if (help && help.plan) h += '<div class="help-row"><button type="button" class="btn-small" id="open-plan">See plan limits</button></div>';
  show(h + '</main>');
  var planBtn = document.getElementById("open-plan");
  if (planBtn) planBtn.addEventListener("click", openPlan);
}

function resultUnreadable() {
  console.warn(LOG_PREFIX, "upload result could not be read");
  track("error", { error_code: "result_unreadable" });
  screen = "stopped";
  show('<main class="upload" aria-label="Upload to Cloudinary"><p class="quiet" role="status">The result can\\u2019t be shown here. The assistant has the details.</p></main>');
}

/* ── Done ── */
// backLabel: the picker's way back to its list, as a button over the view.
function renderDone(r, backLabel) {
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
  if (backLabel) {
    status = '<div class="back-row"><button type="button" class="btn-small" id="back-to-list">' + esc(backLabel) + '</button></div>' + status;
  }
  showDetailsView(r, status, "Uploaded asset");
  trackRendered();
  focusIfActive(document.getElementById("done-status"));
}

/* ── File picker (opened by upload-from-computer) ── */
// Each file goes straight from this view to the Cloudinary Upload API, with
// a signature from the server's sign-upload tool (sign-upload.ts). The cap
// is checked before anything is sent; see PICKER_MAX_FILE_MB in
// upload-from-computer.ts.
var MAX_FILE_MB = ${PICKER_MAX_FILE_MB};
var MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
var MAX_FILES_PER_PICK = 20;
var SIGN_UPLOAD_TOOL = "${SIGN_UPLOAD_TOOL}";
// The origins the upload app's CSP lists (connectDomains in extensions.ts).
// The host blocks a request to any other origin.
var UPLOAD_ORIGINS = ${JSON.stringify(UPLOAD_API_ORIGINS)};
// The host to upload to when the signing answer names none: Cloudinary's
// hosted sign-upload may leave it out (seen with OAuth sign-in).
var DEFAULT_UPLOAD_HOST = "api.cloudinary.com";
// A large file on a slow line takes a while; past this it is given up on.
var UPLOAD_TIMEOUT_MS = 30 * 60 * 1000;

var items = [];                 // { id, name, size, mime, file, state, progress, message, result }
var _itemSeq = 0;
var uploading = false;
var pickNote = "";              // one line about files that were left out
var pickerOptions = {};         // asset_folder and tags from the assistant's call

function baseName(name) {
  var dot = name.lastIndexOf(".");
  return dot > 0 ? name.substring(0, dot) : name;
}

// A closed list, also sent in analytics.
function fileKind(mime) {
  var m = String(mime || "").toLowerCase();
  if (m.indexOf("image/") === 0) return "image";
  if (m.indexOf("video/") === 0) return "video";
  if (m.indexOf("audio/") === 0) return "audio";
  return "file";
}

// A closed list, also sent in analytics.
function sizeBucket(bytes) {
  if (bytes < 1048576) return "under_1mb";
  if (bytes < 10485760) return "1mb_to_10mb";
  if (bytes <= MAX_FILE_BYTES) return "10mb_to_cap";
  return "over_cap";
}

var STATE_TEXT = { waiting: "Waiting", uploading: "Uploading\\u2026", done: "Uploaded", failed: "Not uploaded", unclear: "Not confirmed" };

function metaText(item) {
  var state = STATE_TEXT[item.state];
  if (item.state === "uploading" && item.progress != null) state = "Uploading\\u2026 " + item.progress + "%";
  return fmtBytes(item.size) + " \\u00b7 " + state;
}

function stateIcon(state) {
  if (state === "uploading") return '<span class="spinner" aria-hidden="true"></span>';
  if (state === "done") return icon(IC.checkCircle);
  if (state === "failed") return icon(IC.alertCircle);
  if (state === "unclear") return icon(IC.info);
  return icon(IC.file);
}

function itemHtml(item) {
  var h = '<li class="file-row" data-state="' + item.state + '">';
  h += '<span class="file-state">' + stateIcon(item.state) + '</span>';
  h += '<div class="file-text"><div class="file-name">' + esc(item.name) + '</div>';
  h += '<div class="file-meta" id="file-meta-' + item.id + '">' + esc(metaText(item)) + '</div>';
  if (item.message) h += '<div class="file-error">' + esc(item.message) + '</div>';
  h += '</div>';
  if (item.state === "done" && item.result) {
    h += '<div class="file-actions">';
    if (assetUrl(item.result) && !linksRestricted(item.result)) {
      h += '<button type="button" class="btn-small" data-copy-url="' + item.id + '" aria-label="Copy URL of ' + esc(item.name) + '">Copy URL</button>';
    }
    h += '<button type="button" class="btn-small" data-open-item="' + item.id + '" aria-label="View details of ' + esc(item.name) + '">Details</button>';
    h += '</div>';
  } else if (item.state === "failed" && item.planLink) {
    h += '<div class="file-actions"><button type="button" class="btn-small" data-open-plan="' + item.id + '">See plan limits</button></div>';
  }
  return h + '</li>';
}

function countState(state) {
  return items.filter(function(i) { return i.state === state; }).length;
}

function statusLine() {
  if (!items.length) return pickNote;
  var left = countState("waiting") + countState("uploading");
  var done = countState("done");
  var failed = countState("failed");
  var unclear = countState("unclear");
  var text;
  if (left) {
    text = "Uploading " + (items.length - left + 1) + " of " + items.length + "\\u2026";
  } else {
    var bits = [];
    if (done) bits.push(plural(done, "file") + " uploaded");
    if (failed) bits.push(failed + " not uploaded");
    if (unclear) bits.push(unclear + " not confirmed");
    text = bits.join(", ") + ".";
  }
  return pickNote ? text + " " + pickNote : text;
}

// Only the list and the status line change, so the drop zone and the focus
// stay where they are.
function renderList() {
  if (screen !== "pick") return;
  var list = document.getElementById("file-list");
  var status = document.getElementById("pick-status");
  if (!list || !status) return;
  list.innerHTML = items.map(itemHtml).join("");
  list.hidden = !items.length;
  var text = statusLine();
  if (status.textContent !== text) status.textContent = text;
}

function renderPick() {
  screen = "pick";
  var hint = "Images, videos and other files, up to " + MAX_FILE_MB + " MB each";
  if (pickerOptions.asset_folder) hint += ". They go to the folder " + pickerOptions.asset_folder;
  var h = '<main class="upload pick" aria-label="Upload to Cloudinary">';
  h += titleHtml("Upload to Cloudinary");
  h += '<div class="drop" id="drop-zone">' + icon(IC.upload);
  h += '<div class="drop-title">Drop files here</div>';
  h += '<div class="drop-hint" id="drop-hint">' + esc(hint) + '</div>';
  h += '<button type="button" class="btn btn-secondary" id="browse-btn" aria-describedby="drop-hint">Browse files</button>';
  h += '</div>';
  h += '<input type="file" id="file-input" multiple hidden tabindex="-1" aria-hidden="true">';
  h += '<p class="pick-status" id="pick-status" role="status" aria-live="polite"></p>';
  h += '<ul class="file-list" id="file-list" aria-label="Files" hidden></ul>';
  h += '</main>';
  show(h);
  renderList();
}

function refuse(item, reason, message) {
  item.state = "failed";
  item.message = message;
  item.file = null;
  track("action", { action: "upload_failed", flow: "picker", reason: reason, count_bucket: countBucket(1) });
}

// Takes the files of one drop or one pick. A file over the cap, or an empty
// one, is refused here: nothing is signed or sent for it.
function addFiles(fileList, source) {
  var files = Array.prototype.slice.call(fileList || []);
  if (!files.length) return;
  pickNote = "";
  if (files.length > MAX_FILES_PER_PICK) {
    pickNote = "Only the first " + MAX_FILES_PER_PICK + " files were added.";
    files = files.slice(0, MAX_FILES_PER_PICK);
  }
  track("action", { action: "files_added", source: source, count_bucket: countBucket(files.length) });
  files.forEach(function(f) {
    var item = { id: ++_itemSeq, name: f.name || "File", size: f.size || 0, mime: f.type || "", file: f, state: "waiting", progress: null, message: "", result: null };
    items.push(item);
    if (f.size > MAX_FILE_BYTES) {
      refuse(item, "over_cap", "This file is over the " + MAX_FILE_MB + " MB limit here. To upload it, give the assistant a link to it.");
    } else if (!f.size) {
      refuse(item, "empty_file", "This file is empty.");
    }
  });
  renderList();
  uploadNext();
}

// The parameters the server signs for one file. The file's name names the
// asset (use_filename), and stays its original file name and its display
// name.
function signParams(item) {
  var p = { use_filename: true, filename_override: item.name, display_name: baseName(item.name) };
  if (pickerOptions.asset_folder) p.asset_folder = pickerOptions.asset_folder;
  if (pickerOptions.tags && pickerOptions.tags.length) p.tags = pickerOptions.tags;
  return p;
}

/* ── The sign-upload answer ── */
// Read tolerantly: the list of credentials may be the whole answer or sit
// under a key, in structuredContent or in the JSON text, and upload_params
// may be an object or a serialized string (JSON or a query string).
// Cloudinary's hosted sign-upload answers with a bare list in the JSON text,
// and its entries may have no host.
var CREDENTIAL_LIST_KEYS = ["uploads", "credentials", "results", "data", "signatures", "items"];

function credentialList(v, depth) {
  if (!v || typeof v !== "object" || depth > 3) return null;
  if (Array.isArray(v)) return v;
  if (v.upload_params || v.uploadParams || v.signature) return [v];
  for (var i = 0; i < CREDENTIAL_LIST_KEYS.length; i++) {
    var found = credentialList(v[CREDENTIAL_LIST_KEYS[i]], depth + 1);
    if (found) return found;
  }
  return null;
}

function paramsObject(raw) {
  if (raw && typeof raw === "object") return Array.isArray(raw) ? null : raw;
  if (typeof raw !== "string" || !raw.trim()) return null;
  var s = raw.trim();
  if (s.charAt(0) === "{") {
    try {
      var parsed = JSON.parse(s);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch (e) { return null; }
  }
  var out = {};
  new URLSearchParams(s.charAt(0) === "?" ? s.substring(1) : s).forEach(function(value, key) { out[key] = value; });
  return Object.keys(out).length ? out : null;
}

function credentialText(v) {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" && isFinite(v)) return String(v);
  return "";
}

// The host the answer names, or DEFAULT_UPLOAD_HOST when it names none (no
// host field, or an empty one). A host it does name is checked against
// UPLOAD_ORIGINS before anything is sent (see signed).
function credentialHost(c) {
  var given = [c.host, c.upload_host, c.api_host].filter(function(h) {
    return h != null && !(typeof h === "string" && !h.trim());
  })[0];
  return given == null ? DEFAULT_UPLOAD_HOST : credentialText(given);
}

// One credential: the parameters to send as they are, and the four other
// fields. null when any of them is missing (a missing host has a default).
function readCredential(c) {
  if (!c || typeof c !== "object") return null;
  var given = paramsObject(c.upload_params || c.uploadParams || c.params);
  if (!given) return null;
  var params = {};
  Object.keys(given).forEach(function(k) { params[k] = given[k]; });
  if (params.timestamp == null && c.timestamp != null) params.timestamp = c.timestamp;
  var cred = {
    params: params,
    apiKey: credentialText(c.api_key || c.apiKey || params.api_key),
    signature: credentialText(c.signature || params.signature),
    host: credentialHost(c),
    cloudName: credentialText(c.cloud_name || c.cloudName || params.cloud_name)
  };
  // The form carries these itself, once.
  delete params.api_key; delete params.signature; delete params.file;
  if (!cred.apiKey || !cred.signature || !cred.host || !cred.cloudName || params.timestamp == null) return null;
  return cred;
}

function firstText(res) {
  var content = res && Array.isArray(res.content) ? res.content : [];
  var text = content.filter(function(c) { return c && c.type === "text" && typeof c.text === "string"; })[0];
  return text ? text.text : "";
}

function signedCredential(res) {
  var candidates = [];
  if (res && res.structuredContent && typeof res.structuredContent === "object") candidates.push(res.structuredContent);
  var text = firstText(res);
  if (text) {
    try { candidates.push(JSON.parse(text)); } catch (e) { /* not JSON */ }
  }
  for (var i = 0; i < candidates.length; i++) {
    var list = credentialList(candidates[i], 0);
    var cred = list && list.length ? readCredential(list[0]) : null;
    if (cred) return cred;
  }
  return null;
}

// The origin the upload goes to. sign-upload gives a host name; a full
// origin is taken too.
function uploadOrigin(host) {
  var h = String(host || "").trim().replace(/\\/+$/, "");
  if (!/^[a-z][a-z0-9+.-]*:\\/\\//i.test(h)) h = "https://" + h;
  try {
    var u = new URL(h);
    return u.protocol + "//" + u.host;
  } catch (e) { return ""; }
}

/* ── What a row says when a file did not upload ── */
var TOOL_MISSING = /\\btool\\b.*\\bnot found\\b|unknown tool|no such tool|method not found/i;
var SIGN_MISSING_TEXT = "This server can\\u2019t sign uploads: it has no sign-upload tool. Give the assistant a link to the file instead.";
var SIGN_UNREADABLE_TEXT = "The server\\u2019s signing answer couldn\\u2019t be read, so nothing was sent.";
var SIGN_TIMEOUT_TEXT = "The server didn\\u2019t sign this upload in time, so nothing was sent.";
var NETWORK_TEXT = "The upload didn\\u2019t reach Cloudinary: the connection failed, or the chat blocked the request.";
var TIMEOUT_TEXT = "No answer came back in time. The file may still have been saved, so check the Media Library before you try again.";
var UNCLEAR_TEXT = "The file was sent, but the answer couldn\\u2019t be read. Check the Media Library.";

function blockedHostText(host) {
  var h = String(host).length > 80 ? String(host).substring(0, 79) + "\\u2026" : String(host);
  return "This account uploads through " + h + ", which this view isn\\u2019t allowed to reach, so the chat would block the upload. Nothing was sent.";
}

// Cloudinary's words, or the server's, made safe to show: never the API key
// or a signature (an "Invalid Signature" answer names the right one, and the
// text it signed), and cut short.
function safeMessage(raw, cred) {
  var s = String(raw || "");
  if (cred) {
    [cred.signature, cred.apiKey].forEach(function(secret) {
      if (secret) s = s.split(secret).join("[hidden]");
    });
  }
  s = s.replace(/string to sign[\\s\\S]*$/i, "")
    .replace(/\\b[0-9a-f]{32,}\\b/gi, "[hidden]")
    .replace(/^(MCP error -?\\d+:\\s*)/i, "").replace(/^Error:\\s*/i, "")
    .replace(/\\s+/g, " ").trim();
  if (s.length > 200) s = s.substring(0, 199) + "\\u2026";
  return s;
}

/* ── One file's upload ── */
// Ends the file's upload and starts the next.
function settle(item, state, message) {
  item.state = state;
  item.message = message || "";
  item.file = null;
  item.progress = null;
  uploading = false;
  renderList();
  uploadNext();
}

function uploadDone(item, data) {
  item.result = data;
  track("action", {
    action: "upload_succeeded", flow: "picker", kind: data.public_id ? assetKind(data) : "unknown",
    queued: data.public_id ? "no" : "yes", count_bucket: countBucket(1),
  });
  settle(item, "done", "");
}

// The file was sent, but the answer can't be read: it may well be saved.
function uploadUnclear(item) {
  track("error", { error_code: "result_unreadable" });
  settle(item, "unclear", UNCLEAR_TEXT);
}

// reason: a closed list, also sent in analytics (never the message).
// planLink: the row gets a button to the plan's limits in the Console.
function uploadNotDone(item, reason, message, planLink) {
  console.warn(LOG_PREFIX, "upload failed:", reason);
  track("action", { action: "upload_failed", flow: "picker", reason: reason, count_bucket: countBucket(1) });
  item.planLink = !!planLink;
  settle(item, "failed", message);
}

function showProgress(item, pct) {
  if (item.state !== "uploading" || pct === item.progress) return;
  item.progress = pct;
  var meta = document.getElementById("file-meta-" + item.id);
  if (meta) meta.textContent = metaText(item);
}

function signRefused(item, raw) {
  if (TOOL_MISSING.test(String(raw || ""))) { uploadNotDone(item, "sign_tool_missing", SIGN_MISSING_TEXT); return; }
  var words = safeMessage(raw, null);
  uploadNotDone(item, "sign_failed", "The server couldn\\u2019t sign this upload, so nothing was sent." + (words ? " " + words : ""));
}

// After sign-upload: post the file, or say why not.
function signed(item, res, thrown) {
  if (thrown) {
    if (isTimeout(thrown)) { uploadNotDone(item, "sign_timeout", SIGN_TIMEOUT_TEXT); return; }
    signRefused(item, thrown && thrown.message ? thrown.message : String(thrown));
    return;
  }
  if (res && res.isError) { signRefused(item, firstText(res)); return; }
  var cred = signedCredential(res);
  if (!cred) { uploadNotDone(item, "sign_unreadable", SIGN_UNREADABLE_TEXT); return; }
  var origin = uploadOrigin(cred.host);
  if (UPLOAD_ORIGINS.indexOf(origin) === -1) { uploadNotDone(item, "blocked_host", blockedHostText(cred.host)); return; }
  postFile(item, cred, origin);
}

// One form field per signed parameter, as the server gave it.
function formValue(v) {
  if (v == null) return "";
  if (Array.isArray(v)) return v.join(",");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

// Posts the file itself (no copy, no base64) with every signed parameter,
// the API key and the signature. resource_type "auto" is part of the URL.
function postFile(item, cred, origin) {
  var form = new FormData();
  Object.keys(cred.params).forEach(function(k) { form.append(k, formValue(cred.params[k])); });
  form.append("api_key", cred.apiKey);
  form.append("signature", cred.signature);
  form.append("file", item.file, item.name);
  var xhr = new XMLHttpRequest();
  var ended = false;
  function once(fn) {
    return function() { if (ended) return; ended = true; fn(); };
  }
  var failed = once(function() { uploadNotDone(item, "network_error", NETWORK_TEXT); });
  xhr.upload.onprogress = function(e) {
    if (e.lengthComputable && e.total) showProgress(item, Math.min(100, Math.floor(e.loaded * 100 / e.total)));
  };
  xhr.onload = once(function() { uploadAnswered(item, xhr.status, xhr.responseText, cred); });
  xhr.onerror = failed;
  xhr.onabort = failed;
  xhr.ontimeout = once(function() { uploadNotDone(item, "timeout", TIMEOUT_TEXT); });
  try {
    xhr.open("POST", origin + "/v1_1/" + encodeURIComponent(cred.cloudName) + "/auto/upload");
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.send(form);
  } catch (e) {
    failed();
  }
}

// The Upload API's answer: the uploaded asset, or Cloudinary's own error.
function uploadAnswered(item, status, text, cred) {
  var data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (status >= 200 && status < 300) {
    if (data && typeof data === "object" && !data.error && isSuccess(data)) uploadDone(item, data);
    else uploadUnclear(item);
    return;
  }
  var raw = data && data.error ? (typeof data.error === "object" ? data.error.message : data.error) : "";
  var shown = safeMessage(raw, cred);
  var words = shown || "Cloudinary refused the upload (HTTP " + status + ").";
  // Cloudinary's words first, as a sentence, then what to do, for the
  // documented cases.
  var lead = /[.!?\\u2026]$/.test(words) ? words + " " : words + ". ";
  if (FILE_SIZE_LIMIT.test(shown)) { uploadNotDone(item, "too_large", lead + PLAN_HINT, true); return; }
  if (isRateLimit(shown, status)) { uploadNotDone(item, "rate_limited", lead + WAIT_HINT); return; }
  if (STALE_REQUEST.test(shown)) { uploadNotDone(item, "stale_request", lead + STALE_HINT); return; }
  uploadNotDone(item, /too large/i.test(shown) ? "too_large" : "cloudinary_refused", words);
}

// One file at a time, in the order picked: sign it, then post it.
function uploadNext() {
  if (uploading) return;
  var item = items.filter(function(i) { return i.state === "waiting"; })[0];
  if (!item) { allSettled(); return; }
  uploading = true;
  item.state = "uploading";
  item.progress = null;
  renderList();
  track("action", {
    action: "upload_started", flow: "picker", kind: fileKind(item.mime),
    size_bucket: sizeBucket(item.size), count_bucket: countBucket(1),
  });
  app.callServerTool({ name: SIGN_UPLOAD_TOOL, arguments: { uploads: [signParams(item)] } }, { timeout: TOOL_CALL_TIMEOUT_MS })
    .then(function(res) { signed(item, res, null); }, function(e) { signed(item, null, e || new Error("sign-upload failed")); })
    .catch(function() {
      // A fault in this view: the queue must not stop on it.
      if (uploading && item.state === "uploading") uploadNotDone(item, "app_error", "The upload couldn\\u2019t start in this view.");
    });
}

// Tells the model what was uploaded: names and links only, as cleaned data
// (a file name is written by whoever made the file).
function tellModel() {
  if (!(app.getHostCapabilities() || {}).updateModelContext) return;
  var done = items.filter(function(i) { return i.state === "done" && i.result; });
  if (!done.length) return;
  var list = done.slice(-MAX_FILES_PER_PICK).map(function(i) {
    return { name: cleanValue(i.result.public_id || i.name, 255), url: cleanValue(assetUrl(i.result), 1000) };
  });
  var failed = countState("failed");
  var text = "The user uploaded " + plural(done.length, "file") + " to Cloudinary from the upload view" +
    (failed ? " (" + failed + " more did not upload)" : "") + ". " + MODEL_DATA_NOTE + "\\n" + JSON.stringify(list);
  app.updateModelContext({ content: [{ type: "text", text: text }] }, { timeout: RPC_TIMEOUT_MS }).catch(function(e) {
    console.warn(LOG_PREFIX, "update-model-context failed:", e && e.message ? e.message : e);
  });
}

// Says in the chat that the upload ended, so the assistant can offer what to
// do next without the user having to report it. It covers only the files
// this view uploaded, once per batch, and nothing keeps running after it.
// Rules as for the gallery's "Send to chat": text only, no retry, and the
// host may wait for the user to send the message, so no answer is expected.
var MESSAGE_TIMEOUT_MS = 60000;
var MAX_MESSAGE_NAMES = 5;
var _announced = 0;             // how many uploaded files the chat was told of
function announceUploads() {
  var done = items.filter(function(i) { return i.state === "done" && i.result; });
  var fresh = done.slice(_announced);
  if (!fresh.length) return;
  _announced = done.length;
  var names = fresh.slice(0, MAX_MESSAGE_NAMES).map(function(i) {
    return cleanValue(i.result.public_id || i.name, 120);
  });
  var more = fresh.length - names.length;
  // Sent as the user's own words, so it says which part is account data.
  var text = "I uploaded " + plural(fresh.length, "file") + " to Cloudinary from the upload view." +
    "\\n" + MESSAGE_DATA_NOTE + "\\n" + names.join("\\n") + (more > 0 ? "\\nand " + more + " more" : "");
  app.sendMessage({ role: "user", content: [{ type: "text", text: text }] }, { timeout: MESSAGE_TIMEOUT_MS }).then(function(res) {
    if (res && res.isError) track("error", { error_code: "message_rejected" });
  }).catch(function(e) {
    // The files are uploaded either way, and the model context has them: a
    // chat that takes no message from a view only misses the nudge.
    if (isTimeout(e)) return;
    console.warn(LOG_PREFIX, "ui/message failed:", e && e.message ? e.message : e);
  });
}

var _lastSettled = 0;           // the item count at the last settle
function allSettled() {
  if (!items.length || items.length === _lastSettled) return;
  _lastSettled = items.length;
  tellModel();
  announceUploads();
  // One file, uploaded: the details view, as for the assistant's own upload.
  if (screen === "pick" && items.length === 1 && items[0].state === "done") {
    renderDone(items[0].result, "Upload more files");
  }
}

function itemById(id) {
  return items.filter(function(i) { return String(i.id) === String(id); })[0] || null;
}

function attachPickerEvents() {
  var root = document.getElementById("app");
  function openFileDialog() {
    var input = document.getElementById("file-input");
    if (input) input.click();
  }

  root.addEventListener("click", function(e) {
    var el = e.target.closest ? e.target.closest("button, .drop") : null;
    if (!el || !root.contains(el)) return;
    if (el.id === "back-to-list") {
      renderPick();
      focusIfActive(document.getElementById("screen-title"));
      return;
    }
    if (el.closest(".details")) return;
    if (el.id === "browse-btn" || el.id === "drop-zone") { openFileDialog(); return; }
    if (el.dataset.openPlan) { openPlan(); return; }
    var item;
    if (el.dataset.copyUrl) {
      item = itemById(el.dataset.copyUrl);
      if (item && item.result) copyAndSay(assetUrl(item.result), "URL copied", "copy_url", el);
      return;
    }
    if (el.dataset.openItem) {
      item = itemById(el.dataset.openItem);
      if (!item || !item.result) return;
      trackAction("result_opened", 1);
      renderDone(item.result, "Back to uploads");
    }
  });

  root.addEventListener("change", function(e) {
    var t = e.target;
    if (t.id !== "file-input") return;
    addFiles(t.files, "browse");
    // Cleared so the same file can be picked again.
    t.value = "";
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
    addFiles(e.dataTransfer && e.dataTransfer.files, "drop");
  });
  // A file dropped anywhere else must not replace the app with the file.
  document.addEventListener("dragover", function(e) { e.preventDefault(); });
  document.addEventListener("drop", function(e) { e.preventDefault(); });
}
if (pickerMode) attachPickerEvents();

/* ── Host messages ── */
// The screen stays on its short waiting line until the result arrives: a
// host shows the app only once the call has succeeded (seen in Claude
// Desktop), so there is no progress view.
app.ontoolinput = function(params) {
  var args = params && params.arguments;
  if (!args) return;
  pendingCall.args = args;
  if (!pickerMode) return;
  pickerOptions = {
    asset_folder: typeof args.asset_folder === "string" ? args.asset_folder.trim() : "",
    tags: Array.isArray(args.tags) ? args.tags.filter(function(t) { return typeof t === "string" && t; }) : [],
  };
  // The hint names the folder; the list and the focus are left alone.
  var hint = document.getElementById("drop-hint");
  if (hint && pickerOptions.asset_folder && hint.textContent.indexOf("They go to") === -1) {
    hint.textContent += ". They go to the folder " + pickerOptions.asset_folder;
  }
};

// The picker's own call carries nothing to show: its result is a note for
// the assistant, and the picker is on screen whatever became of the call.
// Only the cloud name for the analytics events is taken from it.
app.ontoolcancelled = function() {
  if (pickerMode) { resolveCloudName(null, null); return; }
  uploadFailed("cancelled");
};

app.ontoolresult = function(result) {
  if (pickerMode) { resolveCloudName(result, null); return; }
  var data = ingestResult(result);
  resolveCloudName(result, data);
  handleResult(data);
};

app.connect(undefined, { timeout: INIT_TIMEOUT_MS }).then(function() {
  console.log(LOG_PREFIX, "ready");
  // The host sends its theme and style variables in the ui/initialize
  // result; apply them the same way as a later change.
  onHostContext(app.getHostContext() || {});
  setupResize(app, MIN_HEIGHT, contentHeight);
  if (pickerMode) renderPick();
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
