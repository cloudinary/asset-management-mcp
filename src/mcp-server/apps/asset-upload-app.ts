/*
 * MCP App for the upload-asset tool. It shows the result of the upload the
 * assistant ran: the uploaded asset in the same details view as the details
 * app (SHARED_JS_DETAILS_VIEW), under a short success line. Colors, font and
 * theme follow the host.
 *
 * That is all it does. A host shows the app only for a call that succeeded
 * (seen in Claude Desktop), so a file picker, a form, a progress bar and an
 * error view could not be reached, and were removed. A failed or cancelled
 * call shows one quiet line, for a host that does show the app then.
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
`;

// ── JS ──────────────────────────────────────────────────────────────
const UPLOAD_JS = /* js */ `
var LOG_PREFIX = "[upload]";
var MIN_HEIGHT = 120;
var BODY_PADDING = 20;          // px around the screen; matches the CSS
var UPLOAD_TOOL = "upload-asset";
var TRACK_APP = "asset-upload";
var TRACK_TOOLS = [UPLOAD_TOOL];
var displayMode = "inline";
var pendingCall = { name: UPLOAD_TOOL, args: null };

var screen = "loading";         // loading, stopped, done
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
  if (/file size too large|too large/i.test(s)) return "too_large";
  return "server_error";
}

// A host that shows the app for a failed or cancelled call gets one quiet
// line instead of the waiting line. The assistant explains what happened.
function uploadFailed(raw) {
  console.warn(LOG_PREFIX, "upload failed:", raw);
  track("action", { action: "upload_failed", reason: errorReason(raw), count_bucket: countBucket(1) });
  screen = "stopped";
  show('<main class="upload" aria-label="Upload to Cloudinary"><p class="quiet" role="status">The upload did not finish.</p></main>');
}

function resultUnreadable() {
  console.warn(LOG_PREFIX, "upload result could not be read");
  track("error", { error_code: "result_unreadable" });
  screen = "stopped";
  show('<main class="upload" aria-label="Upload to Cloudinary"><p class="quiet" role="status">The result can\\u2019t be shown here. The assistant has the details.</p></main>');
}

/* ── Done ── */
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

/* ── Host messages ── */
// The screen stays on its short waiting line until the result arrives: a
// host shows the app only once the call has succeeded (seen in Claude
// Desktop), so there is no progress view.
app.ontoolinput = function(params) {
  if (params && params.arguments) pendingCall.args = params.arguments;
};

app.ontoolcancelled = function() {
  uploadFailed("cancelled");
};

app.ontoolresult = function(result) {
  handleResult(ingestResult(result));
};

app.connect(undefined, { timeout: INIT_TIMEOUT_MS }).then(function() {
  console.log(LOG_PREFIX, "ready");
  // The host sends its theme and style variables in the ui/initialize
  // result; apply them the same way as a later change.
  onHostContext(app.getHostContext() || {});
  setupResize(app, MIN_HEIGHT, contentHeight);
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
