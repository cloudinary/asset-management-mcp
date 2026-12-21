/*
 * MCP App that shows one Cloudinary asset. Attached to the
 * get-asset-details tool.
 *
 * Layout: the name and the main actions, a large preview next to the four
 * facts people look for first, then three closed rows (Share, Analysis,
 * Versions and derived assets) that hold everything else.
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
  SHARED_CSS_DETAILS,
  SHARED_JS_DETAILS_VIEW,
} from "./app-shared.js";
import { injectToolName } from "./uri.js";

export function getAssetDetailsHtml(toolName?: string): string {
  return injectToolName(ASSET_DETAILS_HTML, toolName);
}

const ASSET_DETAILS_CSS = /* css */ `
body { padding: var(--cld-sp-lg); }
`;

const ASSET_DETAILS_JS = /* js */ `
var LOG_PREFIX = "[details]";
var MIN_HEIGHT = 120;
var BODY_PADDING = 20;          // px around the screen; matches the CSS
var TRACK_APP = "asset-details";
var TRACK_TOOLS = ["get-asset-details"];
var displayMode = "inline";
var pendingCall = { name: "get-asset-details", args: null };
var _renderTracked = false;

var app = createApp({ name: "Cloudinary Asset Details", version: "1.0.0" });
// No theme switch: the screen follows the host's theme, or the system's when
// the host sends none, like the gallery.
setupHostContext(app);
followHost(app, BODY_PADDING);

// The view itself (header, preview, facts, rows, menu) is
// SHARED_JS_DETAILS_VIEW, shared with the upload app's result.
function renderPage(r) {
  showDetailsView(r);
  if (!_renderTracked) { _renderTracked = true; track("rendered", { count_bucket: countBucket(1) }); }
  requestAnimationFrame(function() {
    app.sendSizeChanged({ height: Math.max(contentHeight(), MIN_HEIGHT) });
  });
}

attachDetailsEvents();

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
    var res = await app.callServerTool({ name: pendingCall.name, arguments: args }, { timeout: TOOL_CALL_TIMEOUT_MS });
    var data = ingestResult(res);
    resolveCloudName(res, data);
    showData(data);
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
  resolveCloudName(result, data);
  if (data && !data._error && !data._truncated && !data._parseError) { renderPage(data); return; }
  if (data && data._error) { showPersistentError("Error", data._message || JSON.stringify(data)); return; }
  console.warn(LOG_PREFIX, "host result unusable:", data && data._message ? data._message.substring(0, 200) : "null");
  showFetchPrompt();
};

app.connect(undefined, { timeout: INIT_TIMEOUT_MS }).then(function() {
  console.log(LOG_PREFIX, "ready");
  // The host sends its theme and style variables in the ui/initialize
  // result; apply them the same way as a later change.
  onHostContext(app.getHostContext() || {});
  setupResize(app, MIN_HEIGHT, contentHeight);
  // Hosted mode: ask for thumbnail access now, while the result is on its
  // way. Does nothing elsewhere.
  gwRequestAccess().then(function() { if (current) applyGwPreview(current); });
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
${SHARED_CSS_DETAILS}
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
${SHARED_JS_DETAILS_VIEW}
${ASSET_DETAILS_JS}
</script>
</body>
</html>`;
