/*
 * MCP App for displaying Cloudinary assets in an interactive
 * gallery. Attached to list-images, list-videos, list-files, and
 * search-assets tools.
 *
 * Shares CLDS tokens, the host bridge (MCP Apps SDK) and helpers with the other apps
 * via app-shared.ts.
 */

import {
  SHARED_CSS_TOKENS,
  SHARED_CSS_COMPONENTS,
  SHARED_CSS_HOST_COLORS,
  SHARED_JS_ICONS,
  SHARED_JS_MCP_CLIENT,
  SHARED_JS_HELPERS,
  SHARED_JS_MODAL,
  SHARED_JS_HOST_CONTEXT,
  SHARED_JS_ASSET_ACTIONS,
  SHARED_JS_TELEMETRY,
  SHARED_CSS_DETAILS,
  SHARED_JS_DETAILS_VIEW,
} from "./app-shared.js";
import { injectToolName } from "./uri.js";

export function getAssetGalleryHtml(toolName?: string): string {
  return injectToolName(ASSET_GALLERY_HTML, toolName);
}

const GALLERY_CSS = /* css */ `
/* Host colors come from SHARED_CSS_HOST_COLORS. */
body { padding: 12px; }
.icon-btn { border-color: var(--app-border); color: var(--app-text2); }
.icon-btn:hover { background: var(--app-sunken); color: var(--app-text); }
.icon-btn:disabled { opacity: 0.5; cursor: default; }
.icon-btn:disabled:hover { background: none; color: var(--app-text2); }
/* Refresh in the header: as tall as "Select all" next to it, so the header
 * keeps its height. */
#header-actions #refresh-btn, #header-actions #view-toggle-btn { padding-top: 0; padding-bottom: 0; align-self: stretch; }
/* Refresh while it runs: disabled, with the icon turning. */
.icon-btn.busy, .icon-btn.busy:disabled { opacity: 1; cursor: progress; }
.icon-btn.busy svg { transform-origin: 50% 50%; animation: spin 0.8s linear infinite; }
@media (prefers-reduced-motion: reduce) {
  .icon-btn.busy svg { animation: none; }
  .icon-btn.busy, .icon-btn.busy:disabled { opacity: 0.5; }
}
/* An empty result is one line: the chat keeps it, and a second search often
   follows it, so it takes as little room as it can. */
html.superseded body { display: none; }
.empty-line { display: flex; align-items: center; gap: 12px; padding: 10px 12px; color: var(--cld-text2); font-size: 14px; }

/* ── Header ── */
.header {
  display: flex; align-items: center; justify-content: space-between;
  margin-bottom: 16px;
}
.header-left { display: flex; align-items: center; gap: 10px; }
.header h1 {
  font-size: 13px; font-weight: 600; color: var(--app-text);
}
.count-badge {
  font-size: var(--cld-font-xxs); color: var(--cld-text3); background: var(--app-sunken);
  padding: 2px 8px; border-radius: 20px; font-weight: 500;
}
/* A narrow frame: the header's buttons move closer, so the count stays on
 * one line beside "Select 24 loaded". */
.count-badge { white-space: nowrap; }
@media (max-width: 400px) {
  .header-left { gap: 6px; }
  #header-actions { gap: 4px !important; }
}
/* ── Grid ── */
.grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 16px;
}
/* In the chat the grid is one row that scrolls sideways, so the frame stays
 * as tall as one card however many assets there are (see rowMode). The
 * padding leaves room for the hover lift and the focus ring. */
.grid.row {
  display: flex; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden;
  padding: 4px 4px 12px; margin: -4px -4px 0;
  overscroll-behavior-x: contain;
}
.grid.row .card { flex: 0 0 220px; }
.grid.row .row-more { flex: 0 0 auto; display: flex; align-items: center; padding: 0 24px; }

/* ── Card ── */
.card {
  position: relative; background: var(--app-surface); border: 2px solid transparent;
  border-radius: var(--cld-radius); overflow: hidden;
  transition: box-shadow 0.18s ease, transform 0.18s ease, border-color 0.18s ease;
  cursor: default; outline: none;
}
.card:hover { box-shadow: 0 8px 24px rgba(0,0,0,0.18); transform: translateY(-2px); }
.card.selected {
  border-color: var(--cld-accent);
  box-shadow: 0 0 0 1px var(--cld-accent), 0 6px 20px rgba(52,72,197,0.2);
}

/* Thumbnail */
.thumb {
  position: relative; width: 100%; aspect-ratio: 4/3; background: var(--app-sunken);
  overflow: hidden; display: flex; align-items: center; justify-content: center;
}
.thumb img { width: 100%; height: 100%; object-fit: cover; transition: transform 0.3s ease; }
.card:hover .thumb img { transform: scale(1.04); }
.thumb .badge {
  position: absolute; bottom: 6px; left: 6px; background: rgba(0,0,0,0.65);
  color: #fff; font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px;
  text-transform: uppercase; letter-spacing: 0.5px; z-index: 2;
}
.thumb .placeholder { color: var(--cld-text3); font-size: 28px; }
.thumb .audio-placeholder { color: var(--cld-text3); font-size: 32px; font-weight: 700; }
.thumb .lock-placeholder {
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  color: var(--app-text2); font-size: 11px; font-weight: 600;
}
.thumb .lock-placeholder svg {
  width: 26px; height: 26px; fill: none; stroke: currentColor;
  stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
}

/* Selection checkbox */
.card-check {
  position: absolute; top: 8px; left: 8px; width: 20px; height: 20px;
  border-radius: 50%; background: rgba(255,255,255,0.9);
  border: 2px solid rgba(255,255,255,0.9);
  display: flex; align-items: center; justify-content: center;
  opacity: 0; transition: opacity 0.18s, background 0.18s;
  z-index: 5; box-shadow: 0 1px 4px rgba(0,0,0,0.25); pointer-events: none;
}
.card:hover .card-check, .card.selected .card-check { opacity: 1; pointer-events: auto; cursor: pointer; }
.card.selected .card-check { background: var(--cld-accent); border-color: var(--cld-accent); }
.card-check svg { width: 11px; height: 11px; opacity: 0; transition: opacity 0.18s; }
.card.selected .card-check svg { opacity: 1; }

/* Hover tools: "Send to chat" and the ⋮ menu */
.card-tools {
  position: absolute; top: 8px; right: 8px; display: flex; gap: 4px;
  opacity: 0; transition: opacity 0.18s; z-index: 5;
}
.card:hover .card-tools, .card:focus-within .card-tools, .card.menu-open .card-tools { opacity: 1; }
.card:focus-within .card-check { opacity: 1; pointer-events: auto; cursor: pointer; }
.card:focus-visible { border-color: var(--cld-accent); outline: 2px solid var(--cld-accent); outline-offset: 2px; }
.tool-btn:focus-visible, .playable:focus-visible, .bar-btn:focus-visible, .icon-btn:focus-visible {
  outline: 2px solid var(--cld-accent); outline-offset: 2px;
}
.playable:focus-visible { outline-offset: -4px; }
.tool-btn {
  width: 26px; height: 26px; border-radius: 50%; border: none; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  background: rgba(255,255,255,0.92); color: #111318;
  box-shadow: 0 1px 4px rgba(0,0,0,0.25); font-family: inherit;
}
.tool-btn:hover { background: #fff; transform: scale(1.06); }
[data-theme="dark"] .tool-btn { background: rgba(40,44,56,0.92); color: #e0e4ec; }
.tool-btn svg, .bar-btn svg, .menu-item svg {
  width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2;
  stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0;
}

/* ── Info section: the name only ── */
.info { padding: 10px 12px 12px; }
.pills { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
.pill {
  font-size: 10px; color: var(--app-text2); background: var(--app-bg);
  padding: 2px 7px; border-radius: 4px; border: 1px solid var(--app-border); white-space: nowrap;
}
.tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.tag {
  font-size: var(--cld-font-xxs); background: var(--cld-chip-tag-bg);
  color: var(--cld-chip-tag-fg); padding: 2px 7px; border-radius: var(--cld-radius-lg); font-weight: 500;
}
.tag-more { background: var(--app-sunken); color: var(--app-text2); }
.date { font-size: 10px; color: var(--app-text2); margin-top: 8px; }
.info .name {
  font-size: 12px; font-weight: 500; color: var(--app-text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

/* ── List view ── */
/* The same cards, one per row: checkbox, small thumbnail, name over the
 * details, tags, date, tools. The tags leave first as the frame narrows, then
 * the date moves under the details. */
.grid.list { display: flex; flex-direction: column; gap: 4px; }
.grid.list .card {
  display: grid; align-items: center; column-gap: 12px; padding: 6px 8px;
  grid-template-columns: 20px 56px minmax(0, 1fr) 180px 84px auto;
  grid-template-areas: "check thumb main tags date tools";
}
.grid.list .card:hover { transform: none; box-shadow: none; background: var(--app-sunken); }
.grid.list .card:hover .thumb img { transform: none; }
.grid.list .card-check {
  grid-area: check; position: static; opacity: 1; pointer-events: auto; cursor: pointer;
  background: transparent; border-color: var(--cld-text3); box-shadow: none;
}
.grid.list .card.selected .card-check { background: var(--cld-accent); border-color: var(--cld-accent); }
.grid.list .thumb { grid-area: thumb; border-radius: 6px; }
.grid.list .thumb .placeholder, .grid.list .thumb .audio-placeholder { font-size: 18px; }
.grid.list .thumb .lock-placeholder svg { width: 18px; height: 18px; }
/* No room for the word: it stays for a screen reader and in the title. */
.grid.list .thumb .lock-placeholder span {
  position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip: rect(0 0 0 0); white-space: nowrap;
}
.grid.list .play-icon, .grid.list .audio-icon { width: 22px; height: 22px; }
.grid.list .audio-icon { font-size: 11px; }
.grid.list .play-icon::after { border-width: 4px 0 4px 7px; margin-left: 2px; }
.grid.list .file-icon svg { width: 24px; height: 24px; }
.row-main { grid-area: main; min-width: 0; }
.row-main .name {
  font-size: 12px; font-weight: 500; color: var(--app-text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.row-meta {
  font-size: 11px; color: var(--app-text2); margin-top: 2px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.row-meta span + span::before { content: "\\00b7"; margin: 0 6px; }
.grid.list .tags {
  grid-area: tags; margin-top: 0; flex-wrap: nowrap; overflow: hidden; white-space: nowrap;
}
.grid.list .tag { flex: none; }
.grid.list .date { grid-area: date; margin-top: 0; text-align: right; white-space: nowrap; }
.grid.list .card-tools { grid-area: tools; position: static; opacity: 1; }
.grid.list .tool-btn { background: none; box-shadow: none; color: var(--app-text2); }
.grid.list .tool-btn:hover { background: var(--app-bg); color: var(--app-text); transform: none; }
@media (max-width: 720px) {
  .grid.list .card {
    grid-template-columns: 20px 56px minmax(0, 1fr) 84px auto;
    grid-template-areas: "check thumb main date tools";
  }
  .grid.list .tags { display: none; }
}
@media (max-width: 520px) {
  .grid.list .card {
    column-gap: 8px;
    grid-template-columns: 20px 56px minmax(0, 1fr) auto;
    grid-template-areas: "check thumb main tools" "check thumb date tools";
  }
  .grid.list .date { text-align: left; margin-top: 2px; }
}
/* The list in the chat: columns of four rows that scroll sideways, each row
 * in its narrow form (the date under the details, no tags). */
.grid.list.row {
  display: grid; grid-auto-flow: column; grid-template-rows: repeat(4, auto);
  /* The grid view's own columns do not apply: every column is 380px. */
  grid-template-columns: none; grid-auto-columns: 380px; gap: 4px 16px;
}
.grid.list.row .card {
  column-gap: 8px;
  grid-template-columns: 20px 56px minmax(0, 1fr) auto;
  grid-template-areas: "check thumb main tools" "check thumb date tools";
}
.grid.list.row .tags { display: none; }
.grid.list.row .date { text-align: left; margin-top: 2px; }
/* "Load more" takes the next place in the list, like one more row. */
.grid.list.row .row-more { padding: 0 8px; justify-content: center; }

/* ── Action menu ── */
.menu {
  position: absolute; z-index: 1000; min-width: 190px; max-width: 240px;
  max-height: 320px; overflow-y: auto;
  background: var(--app-bg); border: 1px solid var(--app-border);
  border-radius: var(--cld-radius); padding: 4px;
  box-shadow: 0 8px 28px rgba(0,0,0,0.25);
}
.menu-item {
  display: flex; align-items: center; gap: 8px; width: 100%;
  padding: 6px 10px; border: none; background: none; border-radius: var(--cld-radius-sm);
  font-size: 12px; color: var(--app-text); text-align: left; cursor: pointer;
  font-family: inherit; white-space: nowrap;
}
.menu-item:hover, .menu-item:focus-visible { background: var(--app-sunken); outline: none; }
/* A link action on an asset that needs an access token. aria-disabled, not
 * disabled, so the keyboard and a screen reader still reach the reason. */
.menu-item[aria-disabled="true"] { opacity: 0.45; cursor: not-allowed; }
.menu-sep { height: 1px; background: var(--app-border); margin: 4px 0; }
/* Share opens in place: the asset's URLs, each on a short row with its own
 * copy button, as on the Share row of the details screen. The menu widens
 * for them, within the frame. */
.menu.share-open { width: min(300px, calc(100vw - 8px)); max-width: none; }
.menu-item .chev { margin-left: auto; transition: transform 0.15s; }
.menu-item[aria-expanded="true"] .chev { transform: rotate(90deg); }
.menu-share {
  margin: 2px 0 4px; padding: 2px 4px 2px 10px;
  border-radius: var(--cld-radius-sm); background: var(--app-sunken);
}
.share-row {
  display: grid; grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas: "label copy" "url copy";
  column-gap: 8px; align-items: center; padding: 4px 0;
}
.share-label {
  grid-area: label; display: flex; align-items: center; gap: 6px;
  font-size: 11px; color: var(--app-text2);
}
.share-label svg.ic { width: 12px; height: 12px; }
/* The URL stays on one line. The middle gives way first, so the file name at
 * the end stays in view; the whole URL is in the title. */
.share-url {
  grid-area: url; display: flex; min-width: 0;
  font-size: 12px; color: var(--app-text); white-space: nowrap;
}
.share-url .url-head { min-width: 2em; overflow: hidden; text-overflow: ellipsis; }
.share-url .url-tail { flex: none; max-width: 70%; overflow: hidden; text-overflow: ellipsis; }
.share-copy.btn-icon { grid-area: copy; width: 28px; height: 28px; color: var(--app-text2); }
.share-copy.btn-icon:hover, .share-copy.btn-icon:focus-visible { background: var(--app-bg); color: var(--app-text); }
.share-copy.btn-icon svg.ic { width: 14px; height: 14px; }

/* ── Multi-select bar ── */
/* Wrapper takes layout space ONLY when a selection is active. When idle
 * it's display:none so it contributes 0 to scrollHeight (no phantom
 * scrollbar gutter / no extra iframe height). */
.select-bar-wrap {
  display: none;
  position: sticky; bottom: 0; left: 0; right: 0;
  justify-content: center; pointer-events: none;
  z-index: 100; height: 64px;
}
.select-bar-wrap.visible { display: flex; }
/* In the chat the bar takes the header's place while assets are selected, so
 * the frame has one height with or without a selection. "Select all" stays;
 * the title, Refresh and the view button come back when the selection is
 * cleared. Full screen keeps the floating bar. */
#app.row-mode { position: relative; }
#app.row-mode .header { min-height: 36px; }
#app.row-mode.selecting .header-left,
#app.row-mode.selecting #refresh-btn,
#app.row-mode.selecting #view-toggle-btn { visibility: hidden; }
#app.row-mode .select-bar-wrap {
  position: absolute; top: 0; left: 0; right: 0; bottom: auto;
  height: 36px; justify-content: flex-start;
}
#app.row-mode .select-bar {
  position: static; height: 36px; padding: 0 2px 0 14px; box-shadow: none;
  transform: none; transition: opacity 0.15s;
  max-width: calc(100% - 190px);
}
#app.row-mode .bar-btn { height: 28px; padding: 0 12px; }
#app.row-mode .bar-btn.bar-ghost { padding: 0 8px; }
/* A narrower frame: the bar takes the whole header, then its buttons keep
 * their icons only and the note leaves. */
@media (max-width: 760px) {
  #app.row-mode.selecting #select-all-btn { visibility: hidden; }
  #app.row-mode .select-bar { max-width: 100%; }
}
@media (max-width: 600px) {
  #app.row-mode .select-note, #app.row-mode .bar-divider { display: none; }
  #app.row-mode .bar-btn { font-size: 0; gap: 0; padding: 0 9px; }
  #app.row-mode .select-count { font-size: 12px; margin-right: 6px; }
}
.select-bar {
  position: absolute; bottom: 8px;
  transform: translateY(80px);
  background: #1a1d24; color: white; border-radius: 40px;
  padding: 0 6px 0 16px; height: 48px;
  display: flex; align-items: center; gap: 4px;
  box-shadow: 0 8px 32px rgba(0,0,0,0.4);
  transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.2s;
  opacity: 0; pointer-events: none; white-space: nowrap;
}
.select-bar-wrap.visible .select-bar { transform: translateY(0); opacity: 1; pointer-events: all; }
.select-note {
  font-size: 12px; color: rgba(255,255,255,0.7); margin-right: 8px;
  flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;
}
.select-bar { max-width: calc(100% - 16px); }
.select-bar > :not(.select-note) { flex-shrink: 0; }
.select-count { font-size: 13px; font-weight: 600; margin-right: 8px; }
.bar-btn {
  height: 36px; padding: 0 14px; border: none; border-radius: 30px;
  font-size: 12px; font-weight: 600; cursor: pointer;
  transition: background 0.18s; display: flex; align-items: center; gap: 6px;
  font-family: inherit;
}
.bar-btn.bar-primary { background: var(--cld-accent); color: white; }
.bar-btn.bar-primary:hover { opacity: 0.85; }
.bar-btn.bar-secondary { background: rgba(255,255,255,0.12); color: white; }
.bar-btn.bar-secondary:hover { background: rgba(255,255,255,0.2); }
.bar-btn.bar-ghost { background: none; color: rgba(255,255,255,0.6); padding: 0 10px; }
.bar-btn.bar-ghost:hover { color: white; }
.bar-divider { width: 1px; height: 20px; background: rgba(255,255,255,0.15); margin: 0 4px; }
/* "Send to chat" on a host that refuses app messages. aria-disabled, not
 * disabled, so the button stays in the Tab order and a screen reader reaches
 * the reason. */
.tool-btn[aria-disabled="true"], .bar-btn[aria-disabled="true"] { opacity: 0.45; cursor: not-allowed; }
.tool-btn[aria-disabled="true"]:hover { transform: none; }
.bar-btn.bar-primary[aria-disabled="true"]:hover { opacity: 0.45; }
.bar-btn.bar-secondary[aria-disabled="true"]:hover { background: rgba(255,255,255,0.12); }

/* ── Toast ── */
.gallery-toast {
  position: fixed; bottom: 86px; right: 20px;
  transform: translateY(20px);
  opacity: 0;
  background: #1a1d24; color: white;
  padding: 9px 18px; border-radius: 24px;
  font-size: 12px; font-weight: 600;
  box-shadow: 0 4px 16px rgba(0,0,0,0.25);
  transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.2s;
  z-index: 999; pointer-events: none; max-width: calc(100% - 40px);
}
.gallery-toast.show { transform: translateY(0); opacity: 1; }
`;

const GALLERY_JS = /* js */ `
var LOG_PREFIX = "[gallery]";
var MIN_HEIGHT = 120;
var _emptyView = false;   // the "No assets found." line is on screen
var BODY_PADDING = 12;         // px around the gallery; matches the CSS
var PAGE_SIZE = 30;            // assets per "Load more"
var MAX_MESSAGE_ASSETS = 50;   // assets listed in one chat message
var MAX_MESSAGE_CHARS = 7800;  // hosts cap the length of an app message
var allResources = [];

// ── The delivery URL of an asset ──
// A search that names its own fields returns no secure_url. The gallery then
// builds the URL from the cloud name and the asset's public ID, so the
// thumbnail, the player, Download and Share work as for any other result.
// The cloud name is the one the server wrote into this page (a local
// server), the one next to the tool result (a hosted server), or the one in
// another result's URL. Without one the asset has no URL, as before.
var _deliveryCloud = validCloudName(window.__MCP_CLOUD_NAME__);

function noteDeliveryCloud(result, data) {
  try {
    var meta = ((result && (result.result || result)) || {})._meta || {};
    var found = validCloudName(meta[CLOUD_NAME_META_KEY]) || cloudNameFromUrl(firstDeliveryUrl(data));
    if (found) _deliveryCloud = found;
  } catch (e) { /* the cloud name stays as it was */ }
}

function builtUrl(r) {
  if (!_deliveryCloud || !r || typeof r.public_id !== "string" || !r.public_id) return "";
  var rt = r.resource_type || "image";
  var parts = r.public_id.split("/");
  for (var i = 0; i < parts.length; i++) parts[i] = encodeURIComponent(parts[i]);
  // A raw asset's public ID already ends with its extension.
  var ext = rt !== "raw" && r.format ? "." + encodeURIComponent(r.format) : "";
  return "https://res.cloudinary.com/" + _deliveryCloud + "/" + encodeURIComponent(rt) + "/"
    + encodeURIComponent(r.type || "upload") + "/" + parts.join("/") + ext;
}

function assetUrl(r) {
  return (r && (r.secure_url || r.url)) || builtUrl(r);
}
var lastCursor = null;
var _single = false;          // one result: the details view, not a grid
var _singleAttached = false;
var totalCount = null;         // search results only; list tools return no total
var displayMode = "inline";
var pendingCall = {
  name: (typeof window.__MCP_TOOL_NAME__ === "string" && window.__MCP_TOOL_NAME__) || null,
  args: null,
};
var selected = new Set();
// Grid of cards or list of rows. Kept in memory only: it lasts through a
// Refresh and "Load more", and a reloaded frame starts as a grid again.
var _listView = false;
var app = createApp(
  { name: "Cloudinary Asset Gallery", version: "1.0.0" },
  { availableDisplayModes: ["inline", "fullscreen"] }
);
// The gallery has no theme switch: it follows the host's theme, or the
// system's when the host sends none.
setupHostContext(app);

var _sharedHostContextChanged = onHostContext;
onHostContext = function(ctx) {
  _sharedHostContextChanged(ctx);
  // The shared handler sets the body padding to the safe-area insets alone,
  // which is 0 on a desktop host. Keep the gallery's own padding on top.
  if (ctx.safeAreaInsets) {
    var s = ctx.safeAreaInsets;
    document.body.style.padding = [s.top, s.right, s.bottom, s.left].map(function(v) {
      return (BODY_PADDING + (v || 0)) + "px";
    }).join(" ");
  }
  if (ctx.displayMode) applyDisplayMode(ctx.displayMode);
};

IC.list = '<svg viewBox="0 0 24 24"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3.5" y1="6" x2="3.51" y2="6"/><line x1="3.5" y1="12" x2="3.51" y2="12"/><line x1="3.5" y1="18" x2="3.51" y2="18"/></svg>';
IC.grid = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
IC.chat = '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

// assetName, optimizedUrl, downloadUrl, consoleUrl, isRestricted,
// linksRestricted and needsSignedThumb come from SHARED_JS_ASSET_ACTIONS.

var _toastTimer;
function showToast(msg, ms) {
  var t = document.getElementById("gallery-toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(function() { t.classList.remove("show"); }, ms || 2000);
}

// ── Selection ──
function selectedIndices() {
  return Array.from(selected).sort(function(a, b) { return a - b; });
}

function assetNoun(indices) {
  var rt = null, mixed = false;
  indices.forEach(function(i) {
    var r = allResources[i];
    if (!r) return;
    if (rt === null) rt = r.resource_type || "";
    else if (rt !== (r.resource_type || "")) mixed = true;
  });
  var one = indices.length === 1;
  if (mixed || !rt) return one ? "asset" : "assets";
  if (rt === "image") return one ? "image" : "images";
  if (rt === "video") return one ? "video" : "videos";
  return one ? "file" : "files";
}

function allLoadedSelected() {
  return allResources.length > 0 && selected.size === allResources.length;
}

function updateSelectBar() {
  syncSelectionContext();
  var wrap = document.getElementById("select-bar-wrap");
  var countEl = document.getElementById("select-count");
  var appRoot = document.getElementById("app");
  if (!wrap || !countEl) {
    // No bar on this screen (one asset, the empty line): nothing is hidden for it.
    appRoot.classList.remove("row-mode", "selecting");
    return;
  }
  var indices = selectedIndices();
  var n = indices.length;
  var label = n + " " + assetNoun(indices) + " selected";
  if (allLoadedSelected() && totalCount != null && totalCount > n) {
    label = n + " of " + totalCount + " " + assetNoun(indices) + " selected";
  }
  countEl.textContent = label;
  wrap.classList.toggle("visible", n > 0);
  appRoot.classList.toggle("row-mode", rowMode());
  appRoot.classList.toggle("selecting", n > 0);
  // Nothing to download when every selected asset needs an access token.
  var dl = document.getElementById("bar-download");
  if (dl) {
    if (n > 0 && !linkable(indices).length) {
      dl.setAttribute("aria-disabled", "true");
      dl.setAttribute("aria-describedby", "links-off-reason");
      dl.title = LINKS_OFF_REASON;
    } else {
      dl.removeAttribute("aria-disabled");
      dl.removeAttribute("aria-describedby");
      dl.removeAttribute("title");
    }
  }
  var btn = document.getElementById("select-all-btn");
  if (btn) {
    btn.textContent = allLoadedSelected()
      ? "Deselect all"
      : (lastCursor ? "Select " + allResources.length + " loaded" : "Select all");
  }
}

function toggleSelectAll() {
  if (allLoadedSelected()) { clearSelection(); return; }
  trackAction("select_all", allResources.length);
  for (var i = 0; i < allResources.length; i++) {
    selected.add(i);
    var card = document.getElementById("card-" + i);
    if (card) { card.classList.add("selected"); card.setAttribute("aria-selected", "true"); }
  }
  updateSelectBar();
}

function clearSelection() {
  selected.forEach(function(i) {
    var card = document.getElementById("card-" + i);
    if (card) { card.classList.remove("selected"); card.setAttribute("aria-selected", "false"); }
  });
  selected.clear();
  updateSelectBar();
}

function toggleCard(idx) {
  var card = document.getElementById("card-" + idx);
  if (!card) return;
  var on = !selected.has(idx);
  if (on) selected.add(idx); else selected.delete(idx);
  card.classList.toggle("selected", on);
  card.setAttribute("aria-selected", on ? "true" : "false");
  updateSelectBar();
}

// ── Actions that run at once ──
// The assets whose links work: one that needs an access token is left out of
// Download and of the URL copies.
function linkable(indices) {
  return indices.filter(function(i) { return !linksRestricted(allResources[i]); });
}
function skippedNote(n) {
  return n ? " (" + n + " restricted " + (n === 1 ? "asset" : "assets") + " skipped)" : "";
}
// A toast that reports skipped assets stays longer: it has more to read.
function toastTime(skipped) { return skipped ? 5000 : 0; }

// Returns the copy's promise, or null when there was nothing to copy.
function copyUrls(picked, type) {
  var indices = linkable(picked);
  var skipped = picked.length - indices.length;
  var urls = [];
  indices.forEach(function(i) {
    var r = allResources[i];
    if (!r) return;
    var url = assetUrl(r);
    if (!url || (type === "optimized" && !canOptimize(r))) return;
    urls.push(type === "optimized" ? optimizedUrl(url, r) : url);
  });
  if (!urls.length) return null;
  trackAction(type === "optimized" ? "copy_optimized_url" : "copy_url", urls.length);
  return copyText(urls.join("\\n")).then(function() {
    var what = type === "optimized" ? "Optimized URL" : "URL";
    showToast((urls.length === 1 ? what + " copied" : urls.length + " " + what + "s copied") + skippedNote(skipped), toastTime(skipped));
  }).catch(function(e) { showError("Copy Failed", e && e.message ? e.message : String(e)); });
}

function openInConsole(idx) {
  var r = allResources[idx];
  if (!r || !r.public_id) return;
  trackAction("open_in_console", 1);
  app.openLink({ url: consoleUrl(r) }, { timeout: RPC_TIMEOUT_MS }).catch(function(e) {
    track("error", { error_code: "open_link_failed" });
    showError("Open in Console Failed", e && e.message ? e.message : String(e));
  });
}

function downloadOne(idx, skipped) {
  var r = allResources[idx];
  if (!r || linksRestricted(r)) return;
  var url = assetUrl(r);
  // An authenticated URL breaks with an added flag: it opens as it is.
  var dl = r.type === "authenticated" ? url : downloadUrl(url, r);
  if (!dl) return;
  trackAction("download", 1);
  // A host that refuses the link, or no answer in time, is said, as in the
  // details view's Download.
  app.openLink({ url: dl }, { timeout: RPC_TIMEOUT_MS }).catch(function(e) {
    track("error", { error_code: "open_link_failed" });
    showError("Download Failed", e && e.message ? e.message : String(e));
  });
  showToast("Downloading " + assetName(r) + skippedNote(skipped), toastTime(skipped));
}

// Several assets download as one ZIP. The server prepares the link
// (archive-download.ts): a signed link is a short-lived key, so it comes in
// the result's _meta, is opened right away, and is never copied to the
// clipboard or sent to the chat.
var ARCHIVE_TOOL = "get-archive-download";
var ARCHIVE_URL_KEY = "cloudinary/archiveUrl";
var ARCHIVE_ID_KEY = "cloudinary/archiveId";
var ZIP_BLOCKED_HELP = "This account does not deliver ZIP files. To allow it, turn on \\"Allow delivery of PDF and ZIP files\\" in the Cloudinary Console under Settings > Security. Then download again.";

async function downloadAssets(indices, skipped) {
  var picks = [];
  indices.forEach(function(i) {
    var r = allResources[i];
    if (r && r.public_id) picks.push(r);
  });
  if (!picks.length) return;

  var btn = document.getElementById("bar-download");
  var origLabel = btn ? btn.innerHTML : "";
  if (btn) { btn.innerHTML = "Preparing ZIP\\u2026"; btn.disabled = true; }

  try {
    var res = await app.callServerTool({
      name: ARCHIVE_TOOL,
      arguments: { assets: picks.map(function(r) {
        return { public_id: r.public_id, resource_type: r.resource_type || "image", type: r.type || "upload" };
      }) },
    }, { timeout: TOOL_CALL_TIMEOUT_MS });

    var data = ingestResult(res);
    if (!data || data._error || data._parseError || data._truncated) {
      showError("Download Failed", unwrapApiError(data && data._message));
      return;
    }
    if (data.status === "restricted") {
      track("error", { error_code: "archive_restricted" });
      showError("These can't be downloaded as one ZIP", "The selection has restricted assets, and a ZIP of them would not be restricted. Download them one at a time, or select only public assets.");
      return;
    }
    if (data.status === "blocked") {
      track("error", { error_code: "archive_blocked" });
      showError("The ZIP can't be downloaded", ZIP_BLOCKED_HELP);
      return;
    }
    var link = res && res._meta && res._meta[ARCHIVE_URL_KEY];
    if (typeof link !== "string" || link.indexOf("https://") !== 0) {
      showError("Download Failed", "The server returned no download link.");
      return;
    }
    var opened = await app.openLink({ url: link }, { timeout: RPC_TIMEOUT_MS });
    if (opened && opened.isError) {
      track("error", { error_code: "open_link_failed" });
      showError("Download Failed", "The download link was not opened.");
      return;
    }
    // A stored ZIP is deleted a few minutes after its download starts: say it has.
    var storedId = res && res._meta && res._meta[ARCHIVE_ID_KEY];
    if (typeof storedId === "string" && storedId) {
      app.callServerTool({ name: ARCHIVE_TOOL, arguments: { download_started: storedId } }, { timeout: RPC_TIMEOUT_MS })
        .catch(function() {});
    }
    var msg = "Downloading " + picks.length + " assets as a ZIP";
    showToast(msg + skippedNote(skipped), toastTime(skipped));
  } catch (e) {
    showError("Download Failed", unwrapApiError(e && e.message ? e.message : String(e)));
  } finally {
    if (btn) { btn.innerHTML = origLabel; btn.disabled = false; }
  }
}

function unwrapApiError(raw) {
  if (!raw) return "Unknown error.";
  var msg = String(raw);
  try {
    if (msg.charAt(0) === "{") {
      var parsed = JSON.parse(msg);
      msg = (parsed && parsed.error && parsed.error.message) || msg;
    }
  } catch (e) { /* keep raw */ }
  return msg;
}

// ── What the assistant reads about a selected asset ──
// A name, a public ID and a URL are written by whoever uploaded the asset,
// and the assistant reads them. So every value is cleaned first: control
// characters and line breaks become one space (a value can't start a new
// line or a new list entry), and a long value is cut.
var MAX_NAME_CHARS = 200;
var MAX_ID_CHARS = 255;
var MAX_URL_CHARS = 1000;

// cleanValue and the data notes come from SHARED_JS_HELPERS.

// One selected asset as data, for the model context.
function assetData(r) {
  var d = { name: cleanValue(assetName(r), MAX_NAME_CHARS) };
  if (r.resource_type) d.resource_type = cleanValue(r.resource_type, 20);
  if (r.format) d.format = cleanValue(r.format, 20);
  if (r.width && r.height) d.dimensions = Number(r.width) + "x" + Number(r.height);
  var dur = fmtDuration(r.duration);
  if (dur) d.duration = dur;
  if (r.bytes) d.size = fmtBytes(r.bytes);
  var url = assetUrl(r);
  if (url) d.url = cleanValue(url, MAX_URL_CHARS);
  if (r.asset_id) d.asset_id = cleanValue(r.asset_id, 64);
  if (r.public_id) d.public_id = cleanValue(r.public_id, MAX_ID_CHARS);
  return d;
}

// The selection for the model context: a sentence, the data note, and the
// assets as one JSON array.
function buildSelectionContext(indices) {
  var n = indices.length;
  var head = "The user selected " + (n === 1 ? "this asset" : "these " + n + " assets") + " in the Cloudinary gallery. " + MODEL_DATA_NOTE;
  var list = [], size = head.length + 4;
  for (var k = 0; k < n && list.length < MAX_MESSAGE_ASSETS; k++) {
    var r = allResources[indices[k]];
    if (!r) continue;
    var d = assetData(r);
    var len = JSON.stringify(d).length + 1;
    if (size + len > MAX_MESSAGE_CHARS) break;
    list.push(d);
    size += len;
  }
  var text = head + "\\n" + JSON.stringify(list);
  if (list.length < n) text += "\\n" + (n - list.length) + " more selected assets are not listed.";
  return text;
}

// ── Send to chat ──
// The message is text only and visible to the user. It carries each asset's
// own delivery URL and details, never a thumbnail URL.
// One asset in the visible "Send to chat" message: a list the user can read.
function assetEntry(r, n) {
  var bits = [];
  if (r.resource_type) bits.push(cleanValue(r.resource_type, 20));
  if (r.format) bits.push(cleanValue(r.format, 20));
  if (r.width && r.height) bits.push(r.width + "x" + r.height);
  // A video or audio asset: the same length the card shows, e.g. 0:14.
  var dur = fmtDuration(r.duration);
  if (dur) bits.push(dur);
  if (r.bytes) bits.push(fmtBytes(r.bytes));
  var s = n + ". " + cleanValue(assetName(r), MAX_NAME_CHARS) + (bits.length ? " (" + bits.join(", ") + ")" : "");
  var url = assetUrl(r);
  if (url) s += "\\n   URL: " + cleanValue(url, MAX_URL_CHARS);
  if (r.asset_id) s += "\\n   asset_id: " + cleanValue(r.asset_id, 64);
  if (r.public_id) s += "\\n   public_id: " + cleanValue(r.public_id, MAX_ID_CHARS);
  return s;
}

function buildAssetMessage(indices, request) {
  var n = indices.length;
  // The message is sent as the user's own words, so it says which part is
  // account data.
  var text = (request || (n === 1 ? "Selected Cloudinary asset:" : "Selected Cloudinary assets (" + n + "):")) + "\\n" + MESSAGE_DATA_NOTE;
  var listed = 0;
  for (var k = 0; k < n && listed < MAX_MESSAGE_ASSETS; k++) {
    var r = allResources[indices[k]];
    if (!r) continue;
    var entry = "\\n\\n" + assetEntry(r, listed + 1);
    if (text.length + entry.length > MAX_MESSAGE_CHARS) break;
    text += entry;
    listed++;
  }
  if (listed < n) text += "\\n\\n" + (n - listed) + " more selected assets are not listed.";
  return text;
}

// Rules from Claude's docs for app messages
// (https://claude.com/docs/connectors/building/mcp-apps/send-messages):
// - Text blocks only. A picture can get the whole message refused.
// - The host may answer only after the user allows or sends the message, so
//   the wait is 60 seconds, and a timeout does not mean it was not sent.
// - No retry in code: the host can refuse messages sent one after another.
var MESSAGE_TIMEOUT_MS = 60000;
var _sending = false;

// A host can take ui/message without declaring hostCapabilities.message: the
// MCP Apps spec (2026-01-26) does not list that capability, and the SDK sends
// messages without checking it. So a missing capability proves nothing and
// the button stays on. It turns grey only after the host answers that it has
// no ui/message method at all.
var SEND_OFF_REASON = "This chat does not accept messages from the app. Copy the URL and paste it into the chat.";
var JSONRPC_METHOD_NOT_FOUND = -32601;
var _messagesRefused = false;

// Greys out every "Send to chat" control and points it at the reason, for the
// mouse (title) and for a screen reader (aria-describedby).
function applySendState() {
  if (!_messagesRefused) return;
  var els = document.querySelectorAll("#bar-send, [data-send]");
  for (var i = 0; i < els.length; i++) {
    els[i].setAttribute("aria-disabled", "true");
    els[i].setAttribute("aria-describedby", "send-off-reason");
    els[i].title = SEND_OFF_REASON;
  }
}

function sendToChat(indices, request) {
  // A greyed control does nothing, for a click and for Enter or Space alike.
  if (_messagesRefused) return;
  if (!indices.length || _sending) return;
  // A short pause between sends; the button stays usable after it.
  _sending = true;
  setTimeout(function() { _sending = false; }, 3000);
  var text = buildAssetMessage(indices, request);
  trackAction("send_to_chat", indices.length);
  showToast("Check the message box to send it");
  app.sendMessage({ role: "user", content: [{ type: "text", text: text }] }, { timeout: MESSAGE_TIMEOUT_MS }).then(function(res) {
    if (res && res.isError) {
      track("error", { error_code: "message_rejected" });
      showError("Send to Chat Failed", "The assistant did not take the message. If another message is waiting in the message box, send or clear it, wait a moment and try again.");
    }
  }).catch(function(e) {
    var msg = e && e.message ? e.message : "";
    // No answer in time: the host can still have the message.
    if (isTimeout(e)) return;
    // The host has no ui/message: grey the button out and say why, with no
    // red error. A denial (-32000) can be one-off, so it keeps the error.
    if (e && e.code === JSONRPC_METHOD_NOT_FOUND) {
      _messagesRefused = true;
      applySendState();
      track("error", { error_code: "message_unsupported" });
      showToast(SEND_OFF_REASON, 6000);
      return;
    }
    track("error", { error_code: "message_failed" });
    // Always say what the user can do instead.
    showError("Send to Chat Failed", (msg ? msg.replace(/[.!?]?$/, ".") : "This chat did not accept the message.") + " You can copy the URL and paste it into the chat.");
  });
}

// ── Selection as model context ──
// A host that supports ui/update-model-context keeps what the app sends and
// adds it to the user's next message. The app sends the selected assets, with
// a picture of the first few, each time the selection changes. The host keeps
// only the latest update, so an empty selection is sent too.
var MAX_CONTEXT_IMAGES = 4;
var _contextTimer = null;
var _contextSeq = 0;
var _contextKey = "";

function contextImage(r) {
  return new Promise(function(resolve) {
    var url = assetUrl(r);
    var src = "";
    if (url && !isAudioResource(r)) {
      if (r.resource_type === "image") src = insertTransformation(loadableUrl(url), "c_limit,w_1024,h_1024,f_jpg,q_auto", r);
      else if (r.resource_type === "video") src = thumbUrl(url, 800, 600, r);
    }
    if (!src) { resolve(null); return; }
    // Drawn through a canvas: the app may load images from the delivery
    // domain but not fetch them.
    var img = new Image();
    var timer = setTimeout(function() { resolve(null); }, 8000);
    img.crossOrigin = "anonymous";
    img.onload = function() {
      clearTimeout(timer);
      try {
        var c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext("2d").drawImage(img, 0, 0);
        var data = c.toDataURL("image/jpeg", 0.85).split(",")[1];
        resolve(data ? { type: "image", data: data, mimeType: "image/jpeg" } : null);
      } catch (e) { resolve(null); }
    };
    img.onerror = function() { clearTimeout(timer); resolve(null); };
    img.src = src;
  });
}

function syncSelectionContext() {
  var caps = (app.getHostCapabilities() || {}).updateModelContext;
  if (!caps) return;
  // Only a real change is sent; a fresh gallery with nothing selected is not.
  var key = selectedIndices().map(function(i) { return assetKey(allResources[i]) || i; }).join(",");
  if (key === _contextKey) return;
  _contextKey = key;
  clearTimeout(_contextTimer);
  _contextTimer = setTimeout(function() {
    var seq = ++_contextSeq;
    var indices = selectedIndices();
    var text = indices.length
      ? buildSelectionContext(indices)
      : "No asset is selected in the Cloudinary gallery.";
    var failed = function(e) {
      // The selection still works without it; "Send to chat" is the fallback.
      console.warn("[gallery] model context update failed:", e && e.message ? e.message : e);
    };
    // The text goes at once, so a request the user types right away meets
    // the new selection. The pictures take a download each: they follow in
    // a second update, unless the selection changed meanwhile.
    var sentText = app.updateModelContext({ content: [{ type: "text", text: text }] }, { timeout: RPC_TIMEOUT_MS });
    sentText.catch(failed);
    var picks = caps.image ? indices.slice(0, MAX_CONTEXT_IMAGES).map(function(i) { return allResources[i]; }).filter(Boolean) : [];
    if (!picks.length) return;
    Promise.all(picks.map(contextImage)).then(function(blocks) {
      var images = blocks.filter(Boolean);
      if (seq !== _contextSeq || !images.length) return;
      return sentText.then(function() {
        if (seq !== _contextSeq) return;
        return app.updateModelContext({ content: [{ type: "text", text: text }].concat(images) }, { timeout: RPC_TIMEOUT_MS });
      });
    }).catch(failed);
  }, 400);
}

// ── Player ──
// A video or audio asset plays in a dialog over the gallery.
function playMedia(idx) {
  var r = allResources[idx];
  if (r) trackAction("play", 1);
  if (!r) return;
  var url = assetUrl(r);
  var sub = (r.format || "").toUpperCase();
  if (r.duration) sub += " \\u00b7 " + fmtDuration(r.duration);
  if (r.bytes) sub += " \\u00b7 " + fmtBytes(r.bytes);

  // An authenticated asset's own URL carries its signature, and an added
  // transformation would break it: play it as is, with the signed thumbnail.
  var auth = needsSignedThumb(r);
  var src = auth ? loadableUrl(url) : mediaUrl(url, r);
  var body = "";
  if (isAudioResource(r)) {
    var waveform = auth ? "" : thumbUrl(url, 560, 100, r);
    body += '<div class="media-modal-audio-wrap">';
    if (waveform) body += '<img src="' + esc(waveform) + '" alt="">';
    body += '<audio controls autoplay preload="metadata" src="' + esc(src) + '"></audio>';
    body += "</div>";
  } else {
    var poster = auth ? signedThumb(r) : thumbUrl(url, 600, 340, r);
    body += '<video class="media-modal-video" controls autoplay preload="metadata"';
    if (poster) body += ' poster="' + esc(poster) + '"';
    body += '><source src="' + esc(src) + '"></video>';
  }
  openModal(modalHeader(assetName(r), url, sub, r), body);

  // The player is a dialog: name it, move the focus into it, and give the
  // focus back to the card when it closes.
  var overlay = document.querySelector(".modal-overlay");
  if (!overlay) return;
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Player: " + assetName(r));
  var closeBtn = overlay.querySelector(".modal-close");
  if (closeBtn) {
    if (!closeBtn.getAttribute("aria-label")) closeBtn.setAttribute("aria-label", "Close");
    closeBtn.focus();
  }
  var gen = _listGen;
  var watcher = new MutationObserver(function() {
    if (document.body.contains(overlay)) return;
    watcher.disconnect();
    // After a Refresh the card at idx may be another asset: leave the focus.
    if (gen === _listGen) setActiveCard(idx, true);
  });
  watcher.observe(document.body, { childList: true });
}

// ── Keyboard and screen reader support ──
// What a screen reader says for a card: the name, then the same details the
// card shows.
function cardLabel(r) {
  var parts = [assetName(r)];
  var kind = isAudioResource(r) ? "audio" : (r.resource_type || "");
  if (r.format) parts.push(String(r.format).toUpperCase() + (kind ? " " + kind : ""));
  else if (kind) parts.push(kind);
  if (r.width && r.height) parts.push(r.width + " by " + r.height);
  if (r.duration) parts.push(fmtDuration(r.duration));
  if (r.bytes) parts.push(fmtBytes(r.bytes));
  return parts.join(", ");
}

// One card at a time is in the Tab order, with its own buttons. Arrow keys
// move between cards, so Tab leaves the grid in a few presses, not hundreds.
var _activeCard = 0;
function setActiveCard(idx, focus) {
  var cards = document.querySelectorAll("#gallery-grid .card");
  if (!cards.length) return;
  if (idx < 0) idx = 0;
  if (idx > cards.length - 1) idx = cards.length - 1;
  _activeCard = idx;
  for (var i = 0; i < cards.length; i++) {
    var on = i === idx;
    cards[i].setAttribute("tabindex", on ? "0" : "-1");
    var inner = cards[i].querySelectorAll("[data-play], [data-send], [data-menu]");
    for (var k = 0; k < inner.length; k++) inner[k].setAttribute("tabindex", on ? "0" : "-1");
  }
  if (focus) cards[idx].focus();
}

// Cards per row, read from the layout: the grid wraps by available width.
function gridColumns() {
  var cards = document.querySelectorAll("#gallery-grid .card");
  if (cards.length < 2) return 1;
  var top = cards[0].offsetTop, n = 1;
  while (n < cards.length && cards[n].offsetTop === top) n++;
  return n;
}

// Rows per column in the chat's list, where the rows fill a column from the
// top and the next column starts beside it.
function listColumnRows() {
  var cards = document.querySelectorAll("#gallery-grid .card");
  if (cards.length < 2) return 1;
  var left = cards[0].offsetLeft, n = 1;
  while (n < cards.length && cards[n].offsetLeft === left) n++;
  return n;
}

function moveCardFocus(idx, key) {
  var last = allResources.length - 1, cols = gridColumns(), next = idx;
  if (rowMode() && _listView) {
    // Up and Down walk the rows; Left and Right step a whole column.
    var rows = listColumnRows();
    if (key === "ArrowDown") next = idx + 1;
    else if (key === "ArrowUp") next = idx - 1;
    else if (key === "ArrowRight") next = idx + rows;
    else if (key === "ArrowLeft") next = idx - rows;
    else if (key === "Home") next = 0;
    else if (key === "End") next = last;
    else return false;
    // Right from the column before the last, shorter one lands on the last row.
    if (key === "ArrowRight" && next > last && Math.floor(idx / rows) < Math.floor(last / rows)) next = last;
    if (next < 0 || next > last) return true;
    setActiveCard(next, true);
    return true;
  }
  if (key === "ArrowRight") next = idx + 1;
  else if (key === "ArrowLeft") next = idx - 1;
  else if (key === "ArrowDown") next = idx + cols;
  else if (key === "ArrowUp") next = idx - cols;
  else if (key === "Home") next = 0;
  else if (key === "End") next = last;
  else return false;
  if (next < 0 || next > last) {
    // Down from the last full row lands on the last card.
    if (key === "ArrowDown" && idx + cols > last && Math.floor(idx / cols) < Math.floor(last / cols)) next = last;
    else return true;
  }
  setActiveCard(next, true);
  return true;
}

// The menu's items in order, with the copy buttons of an open Share panel.
function menuItemsInView() {
  return Array.prototype.slice.call(_menu.el.querySelectorAll('[role="menuitem"]'))
    .filter(function(it) { return !it.closest("[hidden]"); });
}

function menuKeydown(e) {
  if (!_menu) return;
  var items = menuItemsInView();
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
}

// True when the host takes the selection as model context. The assistant then
// knows what is selected, so "Send to chat" has nothing to add.
function hostSeesSelection() {
  return !!(app.getHostCapabilities() || {}).updateModelContext;
}

// Tells the user that a plain request in the conversation works. The host is
// named only when it says who it is.
function selectionHint() {
  var hostName = String((app.getHostVersion() || {}).name || "");
  var who = /claude/i.test(hostName) ? "Claude" : "The assistant";
  return who + " can see your selection, just ask";
}

// The thumbnail failed: a placeholder takes its place.
function thumbFailed(img) {
  img.style.display = "none";
  var thumbEl = img.parentElement;
  var isAudio = img.getAttribute("data-audio") === "1";
  var ph;
  if (isRestricted(allResources[Number(img.getAttribute("data-idx"))])) {
    // A restricted asset has no public preview. Say so, and drop the
    // Play button: the player would fail the same way.
    ph = '<div class="lock-placeholder" title="This asset is restricted, so it has no preview here.">' + IC.lock + '<span>Restricted</span></div>';
    var lockedCard = thumbEl.closest(".card");
    if (lockedCard) lockedCard.setAttribute("aria-label", lockedCard.getAttribute("aria-label") + ", restricted, no preview");
    var play = thumbEl.querySelector(".playable");
    if (play) play.remove();
  } else {
    ph = isAudio
      ? '<div class="audio-placeholder">\\u266B</div>'
      : '<span class="placeholder">\\u{1F5BC}</span>';
  }
  thumbEl.insertAdjacentHTML("afterbegin", ph);
}

// ── Signed thumbnails ──
// A thumbnail URL for an authenticated asset needs a signature, and only the
// server holds the API secret. After each render the app asks the server once
// for the cards still waiting. If the call or the image fails, the card shows
// the lock.
var SIGN_TOOL = "get-signed-thumbnails";
var signedThumbs = {};   // thumbKey -> signed URL, or false when it can't be signed
var _signInFlight = {};

function thumbKey(r) {
  return (r.asset_id || (r.resource_type + "/" + r.public_id)) + "@" + (r.version || "");
}

// The signed URL, "" while it's on its way, or false when it can't be had.
function signedThumb(r) {
  var s = signedThumbs[thumbKey(r)];
  return s === undefined ? "" : s;
}

function applySignedThumbs() {
  var imgs = document.querySelectorAll('.thumb img[data-sign="pending"]');
  for (var i = 0; i < imgs.length; i++) {
    var r = allResources[Number(imgs[i].getAttribute("data-idx"))];
    var s = r ? signedThumbs[thumbKey(r)] : false;
    if (s === undefined) continue;
    imgs[i].removeAttribute("data-sign");
    if (s) { imgs[i].hidden = false; imgs[i].src = s; }
    else thumbFailed(imgs[i]);
  }
}

function signPendingThumbs() {
  applySignedThumbs();
  var picks = [], seen = {};
  for (var i = 0; i < allResources.length; i++) {
    var r = allResources[i];
    if (!needsSignedThumb(r)) continue;
    var key = thumbKey(r);
    if (key in signedThumbs || _signInFlight[key] || seen[key]) continue;
    seen[key] = true;
    picks.push(r);
  }
  if (!picks.length) return;
  picks.forEach(function(p) { _signInFlight[thumbKey(p)] = true; });
  app.callServerTool({
    name: SIGN_TOOL,
    arguments: { assets: picks.map(function(p) {
      return {
        public_id: p.public_id, resource_type: p.resource_type || "image", type: p.type,
        version: p.version, format: p.format, is_audio: isAudioResource(p)
      };
    }) },
  }, { timeout: TOOL_CALL_TIMEOUT_MS }).then(function(res) {
    var data = ingestResult(res);
    return data && Array.isArray(data.urls) ? data.urls : [];
  }, function(e) {
    console.warn(LOG_PREFIX, "signed thumbnails failed:", e && e.message ? e.message : e);
    return [];
  }).then(function(urls) {
    picks.forEach(function(p, k) {
      var key = thumbKey(p);
      delete _signInFlight[key];
      var u = urls[k];
      signedThumbs[key] = typeof u === "string" && u.indexOf("https://") === 0 ? u : false;
    });
    applySignedThumbs();
  });
}

// The asset as the tool returned it: one object for one asset, a list for
// several. It holds the fields of the list or search result, not the full
// details.
function copyJson(indices) {
  var rows = indices.map(function(i) { return allResources[i]; }).filter(Boolean);
  if (!rows.length) return;
  trackAction("copy_json", rows.length);
  copyText(JSON.stringify(rows.length === 1 ? rows[0] : rows, null, 2)).then(function() {
    showToast(rows.length === 1 ? "API response copied" : "API response of " + rows.length + " assets copied");
  }).catch(function(e) { showError("Copy Failed", e && e.message ? e.message : String(e)); });
}

var GALLERY_MENU_ICONS = {
  open: "external", download: "download", share: "share", "copy-original": "link",
  "copy-optimized": "zap", "copy-json": "braces"
};

function iconHtml(svg) { return svg.replace("<svg ", '<svg class="ic" aria-hidden="true" '); }

// The Share panel of a card's menu: the asset's URL and, when it has one, the
// optimized URL, each with a copy button. The labels, icons and button names
// are those of the details screen's Share row (linksSection).
function sharePanelHtml(r) {
  var url = assetUrl(r);
  var links = [["original", "Original", url, "link"]];
  if (canOptimize(r)) links.push(["optimized", "Optimized", optimizedUrl(url, r), "zap"]);
  var h = '<div class="menu-share" id="menu-share" role="group" aria-label="Share" hidden>';
  links.forEach(function(l) {
    var name = "Copy " + l[1].toLowerCase() + " URL";
    // Split before the last "/": the head gives way, the file name stays.
    var cut = l[2].lastIndexOf("/");
    if (cut < 0) cut = l[2].length;
    // The copy button's description is the URL in one piece: read from the
    // two halves, a screen reader would put a space between them.
    h += '<div class="share-row"><span class="share-label">' + iconHtml(IC[l[3]]) + l[1] + '</span>' +
      '<span class="share-url" title="' + esc(l[2]) + '">' +
      '<span class="url-head">' + esc(l[2].slice(0, cut)) + '</span><span class="url-tail">' + esc(l[2].slice(cut)) + '</span></span>' +
      '<span id="share-url-' + l[0] + '" hidden>' + esc(l[2]) + '</span>' +
      '<button class="btn-small btn-icon share-copy" role="menuitem" data-copy="' + l[0] + '" aria-label="' + name +
      '" title="' + name + '" aria-describedby="share-url-' + l[0] + '">' + iconHtml(IC.copy) + '</button></div>';
  });
  return h + '</div>';
}

// Opens or closes the Share panel in place. The menu stays open.
function setShareOpen(item, open) {
  var panel = document.getElementById("menu-share");
  if (!_menu || !panel) return;
  item.setAttribute("aria-expanded", open ? "true" : "false");
  panel.hidden = !open;
  _menu.el.classList.toggle("share-open", open);
  placeMenu(_menu);
  reportHeight();
}

// A copy button of the Share panel: the same copy, toast and event as the
// "Copy URL" item it replaced. The menu stays open for the other URL. The
// clipboard fallback takes the focus away for a moment: give it back.
function copyFromShare(btn) {
  var copied = copyUrls(_menu.indices, btn.dataset.copy);
  if (!copied) return;
  copied.then(function() {
    if (_menu && _menu.el.contains(btn) && document.activeElement !== btn) btn.focus();
  });
}

// ── Action menu ──
// Only actions that run right away and change nothing: open, download, copy.
// Edits, organizing and delete are not here: the user asks for them in the
// conversation, with "Send to chat" to hand over the asset.
// copyOnly is the selection bar's "Copy" button: the two URL choices, for
// one asset or many. The bar has its own Download, and Open in Console is on
// the card.
function menuGroups(indices, copyOnly) {
  // off greys the item: no asset it would act on has a link that works.
  function item(id, label, off) { return { id: id, label: label, off: !!off }; }
  var usable = linkable(indices);
  var off = !usable.length;
  // An authenticated URL with an added transformation needs a new signature,
  // which only the server can make: no optimized URL for it here.
  var optimizable = (off ? indices : usable).some(function(i) {
    return allResources[i] && canOptimize(allResources[i]);
  });

  if (copyOnly) {
    var plural = indices.length > 1 ? "s" : "";
    var copy = [item("copy-original", "Original URL" + plural, off)];
    if (optimizable) copy.push(item("copy-optimized", "Optimized URL" + plural, off));
    copy.push(item("copy-json", "API response"));
    return [copy];
  }

  var r = allResources[indices[0]] || {};
  var groups = [];
  if (r.asset_id || r.public_id) groups.push([item("open", "Open in Console")]);
  var one = [];
  // Share shows the URLs in place, with a copy button each (sharePanelHtml).
  if (assetUrl(r)) one.push(item("download", "Download", off), item("share", "Share", off));
  one.push(item("copy-json", "Copy API response"));
  groups.push(one);
  return groups;
}

function runAction(act, indices) {
  if (act === "open") { openInConsole(indices[0]); return; }
  if (act === "download") { downloadOne(indices[0]); return; }
  if (act === "copy-original") { copyUrls(indices, "original"); return; }
  if (act === "copy-optimized") { copyUrls(indices, "optimized"); return; }
  if (act === "copy-json") { copyJson(indices); return; }
}

var _menu = null;

// Opens below the button when it fits in the visible area, above otherwise.
// A menu that grows (Share) keeps the side it opened on, and stays in the
// frame's width.
function placeMenu(m) {
  var el = m.el, rect = m.anchor.getBoundingClientRect();
  var mh = el.offsetHeight, mw = el.offsetWidth;
  var below = rect.bottom + 4, above = rect.top - mh - 4;
  if (!m.side) m.side = (below + mh <= window.innerHeight || above < 0) ? "below" : "above";
  var y = m.side === "above" && above >= 0 ? above : below;
  var x = Math.max(4, Math.min(rect.right - mw, document.documentElement.clientWidth - mw - 4));
  el.style.top = (y + window.scrollY) + "px";
  el.style.left = (x + window.scrollX) + "px";
}

// Escape steps back: from an open Share panel to its item, then out of the
// menu to the button that opened it.
function menuEscape() {
  var share = _menu.el.querySelector('[data-act="share"][aria-expanded="true"]');
  if (share) { setShareOpen(share, false); share.focus(); return; }
  closeMenu(true);
}

function closeMenu(refocus) {
  if (!_menu) return;
  var m = _menu;
  _menu = null;
  m.el.remove();
  if (m.card) m.card.classList.remove("menu-open");
  m.anchor.setAttribute("aria-expanded", "false");
  if (refocus && document.body.contains(m.anchor)) m.anchor.focus({ preventScroll: true });
}

function openMenu(anchor, indices, copyOnly) {
  var same = _menu && _menu.anchor === anchor;
  closeMenu();
  if (same || !indices.length) return;

  var groups = menuGroups(indices, copyOnly);
  var h = "";
  for (var g = 0; g < groups.length; g++) {
    if (g > 0) h += '<div class="menu-sep" role="separator"></div>';
    for (var k = 0; k < groups[g].length; k++) {
      var it = groups[g][k];
      // Share opens its panel in place; a greyed Share has none.
      var share = it.id === "share" && !it.off;
      h += '<button class="menu-item" role="menuitem" data-act="' + it.id + '"' + (it.off ? LINKS_OFF_ATTRS : "") +
        (share ? ' aria-expanded="false" aria-controls="menu-share"' : "") + '>';
      h += (GALLERY_MENU_ICONS[it.id] ? IC[GALLERY_MENU_ICONS[it.id]] : "") + '<span>' + esc(it.label) + '</span>';
      if (share) h += IC.chevronRight.replace("<svg ", '<svg class="chev" aria-hidden="true" ');
      h += '</button>';
      if (share) h += sharePanelHtml(allResources[indices[0]]);
    }
  }
  var el = document.createElement("div");
  el.className = "menu";
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", copyOnly ? "Copy" : "Actions");
  el.innerHTML = h;
  document.body.appendChild(el);

  var card = anchor.closest(".card");
  if (card) card.classList.add("menu-open");
  anchor.setAttribute("aria-expanded", "true");
  _menu = { el: el, anchor: anchor, card: card, indices: indices, side: "", at: Date.now() };
  placeMenu(_menu);

  el.addEventListener("click", function(e) {
    if (!_menu) return;
    var copy = e.target.closest("[data-copy]");
    if (copy) { copyFromShare(copy); return; }
    var item = e.target.closest("[data-act]");
    if (!item) return;
    // A greyed item does nothing, for a click and for Enter or Space alike.
    if (item.getAttribute("aria-disabled") === "true") return;
    if (item.dataset.act === "share") {
      var open = item.getAttribute("aria-expanded") !== "true";
      setShareOpen(item, open);
      var firstCopy = open && el.querySelector("[data-copy]");
      if (firstCopy) firstCopy.focus();
      return;
    }
    var picked = _menu.indices;
    closeMenu(true);
    runAction(item.dataset.act, picked);
  });
  el.addEventListener("keydown", menuKeydown);
  var first = el.querySelector(".menu-item");
  if (first) first.focus();
}

document.addEventListener("click", function(e) {
  if (!_menu) return;
  if (_menu.el.contains(e.target) || _menu.anchor.contains(e.target)) return;
  closeMenu();
});

// ── Display mode ──
// The host owns the full-screen control. The app only records the mode.
function applyDisplayMode(mode) {
  if (mode === displayMode) return;
  displayMode = mode;
  // The grid is one row in the chat and a full grid in full screen.
  // Only a gallery that is on screen is drawn again, not one behind an error.
  if (document.getElementById("gallery-grid")) {
    var focused = cardIndex(document.activeElement);
    render(); attachEvents();
    if (focused >= 0) setActiveCard(focused, true);
  }
}

// In the chat the cards scroll sideways: one row of cards, or columns of
// list rows. Full screen keeps the full grid and the full list.
function rowMode() {
  return displayMode !== "fullscreen";
}

// ── Grid or list ──
// One button; its label and icon say the view it switches to.
function viewToggleHtml() {
  var to = _listView ? "Grid view" : "List view";
  return '<button class="icon-btn" id="view-toggle-btn" title="' + to + '" aria-label="' + to + '">' +
    (_listView ? IC.grid : IC.list) + '</button>';
}

function toggleView() {
  _listView = !_listView;
  trackAction(_listView ? "view_list" : "view_grid", allResources.length);
  render();
  // The button was redrawn: the focus goes back to it.
  var btn = document.getElementById("view-toggle-btn");
  if (btn) btn.focus();
}

// ── Render ──
function countLabel() {
  var n = totalCount != null ? totalCount : allResources.length;
  var plus = totalCount == null && lastCursor ? "+" : "";
  return n + plus + (n === 1 && !plus ? " asset" : " assets");
}

function render() {
  var root = document.getElementById("app");
  closeMenu();
  // updateSelectBar sets these again when the gallery itself is drawn.
  root.classList.remove("row-mode", "selecting");
  _emptyView = false;
  if (!_renderTracked) {
    _renderTracked = true;
    track("rendered", { count_bucket: countBucket(allResources.length) });
  }

  if (allResources.length === 0) {
    selected.clear();
    // Refresh stays reachable: a Refresh can empty the list, and a later one
    // can fill it again.
    var empty = '<div class="empty-line"><span>No assets found.</span>';
    if (pendingCall.name) empty += refreshButtonHtml(true);
    _emptyView = true;
    root.innerHTML = empty + '</div><div class="gallery-toast" id="gallery-toast" role="status" aria-live="polite"></div>';
    reportHeight();
    return;
  }

  // One result and nothing more to load: the asset itself, large, with its
  // details, instead of a grid with one card.
  if (_single) {
    selected.clear();
    singleView.show(allResources[0], "", "Asset");
    return;
  }

  var h = "";
  var sees = hostSeesSelection();

  // Header
  h += '<div class="header">';
  h += '<div class="header-left">';
  h += '<h1>Results</h1>';
  h += '<span class="count-badge" id="count-badge">' + countLabel() + '</span>';
  h += '</div>';
  h += '<div id="header-actions" style="display:flex;align-items:center;gap:8px">';
  if (pendingCall.name) h += refreshButtonHtml(false);
  h += viewToggleHtml();
  h += '<button class="icon-btn" id="select-all-btn">Select all</button>';
  h += '</div>';
  h += '</div>';

  // Grid: thumbnail, name, format, dimensions, size, tags and date. The list
  // shows the same on one row per asset.
  var list = _listView;
  var row = rowMode();
  // The row keeps its place when it is drawn again (Load more, a selection).
  var oldGrid = document.getElementById("gallery-grid");
  // Grid and list have different widths, so a switch starts from the active card.
  var sameView = oldGrid && oldGrid.classList.contains("list") === list;
  var rowLeft = row && sameView ? oldGrid.scrollLeft : 0;
  var switched = row && oldGrid && !sameView;
  h += '<div class="grid' + (list ? " list" : "") + (row ? " row" : "") + '" id="gallery-grid" role="listbox" aria-multiselectable="true" aria-label="Assets">';
  for (var i = 0; i < allResources.length; i++) {
    var r = allResources[i];
    var url = assetUrl(r);
    var thumb = thumbUrl(url, 300, 225, r);
    // An authenticated asset waits for its signed thumbnail, see signPendingThumbs.
    var signedSrc = thumb && needsSignedThumb(r) ? signedThumb(r) : null;
    var name = assetName(r);
    var rt = r.resource_type || "";
    var audio = isAudioResource(r);
    var dur = r.duration ? fmtDuration(r.duration) : "";
    var fmt = (r.format || "").toUpperCase();
    var dims = (r.width && r.height) ? Number(r.width) + "\\u00d7" + Number(r.height) : "";
    var size = r.bytes ? fmtBytes(r.bytes) : "";
    var date = fmtDate(r.created_at);
    var tags = r.tags || [];

    h += '<div class="card" id="card-' + i + '" tabindex="-1" role="option" aria-selected="false" aria-label="' + esc(cardLabel(r)) + '">';
    var checkHtml = '<div class="card-check"><svg viewBox="0 0 12 12" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="2,6 5,9 10,3"/></svg></div>';
    var toolsHtml = '<div class="card-tools">';
    if (!sees) toolsHtml += '<button class="tool-btn" tabindex="-1" data-send="' + i + '" title="Send to chat" aria-label="Send to chat">' + IC.chat + '</button>';
    toolsHtml += '<button class="tool-btn" tabindex="-1" data-menu="' + i + '" title="More actions" aria-label="More actions" aria-haspopup="menu" aria-expanded="false">' + IC.more + '</button>';
    toolsHtml += '</div>';
    // A row keeps the checkbox and the tools beside the thumbnail, not on it.
    if (list) h += checkHtml;
    h += '<div class="thumb">';
    if (thumb) {
      var imgAttrs = 'alt="" loading="lazy" data-idx="' + i + '" data-audio="' + (audio ? "1" : "") + '"';
      if (signedSrc === null) h += '<img src="' + esc(thumb) + '" ' + imgAttrs + '>';
      else if (signedSrc) h += '<img src="' + esc(signedSrc) + '" ' + imgAttrs + '>';
      else h += '<img hidden data-sign="pending" ' + imgAttrs + '>';
      if (audio) {
        h += '<div class="thumb-overlay playable" data-play="' + i + '" title="Play" role="button" tabindex="-1" aria-label="Play ' + esc(name) + '"><div class="audio-icon">\\u266B</div></div>';
      } else if (rt === "video") {
        h += '<div class="thumb-overlay playable" data-play="' + i + '" title="Play" role="button" tabindex="-1" aria-label="Play ' + esc(name) + '"><div class="play-icon"></div></div>';
      }
      if (dur && !list) h += '<div class="duration-badge">' + dur + "</div>";
    } else if (rt === "raw") {
      h += '<div class="file-icon">' + fileTypeIcon(r.format) + "</div>";
    } else {
      h += '<span class="placeholder">\\u{1F5BC}</span>';
    }

    if (!list) {
      h += checkHtml + toolsHtml;
      if (fmt) h += '<span class="badge">' + esc(fmt) + "</span>";
    }
    h += "</div>";

    h += '<div class="' + (list ? "row-main" : "info") + '">';
    h += '<div class="name" title="' + esc(name) + '">' + esc(name) + "</div>";
    var pills = [];
    if (dims) pills.push(dims);
    if (size) pills.push(size);
    if (list) {
      // One line under the name: format, dimensions, size, duration.
      var meta = (fmt ? [esc(fmt)] : []).concat(pills);
      if (dur) meta.push(dur);
      if (meta.length) h += '<div class="row-meta"><span>' + meta.join("</span><span>") + "</span></div>";
      h += "</div>";
    } else if (pills.length) {
      h += '<div class="pills">';
      for (var p = 0; p < pills.length; p++) h += '<span class="pill">' + pills[p] + "</span>";
      h += "</div>";
    }
    if (tags.length) {
      var maxTags = 3;
      h += '<div class="tags">';
      for (var t = 0; t < Math.min(tags.length, maxTags); t++) h += '<span class="tag">' + esc(tags[t]) + "</span>";
      if (tags.length > maxTags) h += '<span class="tag tag-more" title="' + esc(tags.slice(maxTags).join(", ")) + '">+' + (tags.length - maxTags) + "</span>";
      h += "</div>";
    }
    if (date) h += '<div class="date">' + date + "</div>";
    h += list ? toolsHtml : "</div>";
    h += "</div>";
  }
  var moreBtn = _restoring
    ? '<button class="prompt-btn prompt-btn-primary" id="load-more-btn" disabled>Loading\\u2026</button>'
    : '<button class="prompt-btn prompt-btn-primary" id="load-more-btn">Load more</button>';
  // In the row, "Load more" is the last thing in it.
  if (lastCursor && row) h += '<div class="row-more" role="presentation">' + moreBtn + "</div>";
  h += "</div>";

  if (lastCursor && !row) {
    // Space below the button: a host that cuts a tall app draws its own
    // "show more" control over the bottom edge.
    h += '<div style="text-align:center;padding:28px 0 28px;">' + moreBtn + "</div>";
  }

  // Selection bar (sticky, in-flow wrapper so iframe sizing stays truthful)
  h += '<div class="select-bar-wrap" id="select-bar-wrap">';
  h += '<div class="select-bar" id="select-bar" role="toolbar" aria-label="Selected assets">';
  h += '<span class="select-count" id="select-count" role="status" aria-live="polite">0 selected</span>';
  if (!sees) h += '<div class="bar-divider"></div>';
  // Where the assistant already knows the selection, a short note takes the
  // place of "Send to chat".
  if (sees) h += '<span class="select-note" id="select-note" title="' + esc(selectionHint()) + '">' + esc(selectionHint()) + '</span>';
  else h += '<button class="bar-btn bar-primary" id="bar-send">' + IC.chat + ' Send to chat</button>';
  h += '<button class="bar-btn bar-secondary" id="bar-download">' + IC.arrowDown + ' Download</button>';
  h += '<button class="bar-btn bar-secondary" data-menu="selection" aria-haspopup="menu" aria-expanded="false">' + IC.copy + ' Copy</button>';
  h += '<div class="bar-divider"></div>';
  h += '<button class="bar-btn bar-ghost" id="bar-clear" title="Clear" aria-label="Clear selection">' + IC.x + '</button>';
  h += '</div>';
  h += '</div>';

  // Toast
  h += '<div class="gallery-toast" id="gallery-toast" role="status" aria-live="polite"></div>';
  // Read as the description of a greyed "Send to chat"; hidden from view.
  if (!sees) h += '<span id="send-off-reason" hidden>' + esc(SEND_OFF_REASON) + '</span>';
  // The same for a greyed Download or URL copy.
  h += '<span id="links-off-reason" hidden>' + esc(LINKS_OFF_REASON) + '</span>';

  root.innerHTML = h;
  if (row) {
    var newGrid = document.getElementById("gallery-grid");
    if (rowLeft) newGrid.scrollLeft = rowLeft;
    var activeEl = switched ? document.getElementById("card-" + _activeCard) : null;
    if (activeEl) newGrid.scrollLeft = Math.max(0, activeEl.offsetLeft - newGrid.offsetLeft - 4);
    // A menu hangs from its card: it closes when the row moves under it, and
    // the focus goes back to its button. The scroll that brought the card
    // into view can arrive just after the menu opened; that one is ignored.
    newGrid.addEventListener("scroll", function() {
      if (_menu && Date.now() - _menu.at > 400) closeMenu(true);
    }, { passive: true });
  }
  applySendState();

  // Re-apply selection state
  selected.forEach(function(i) {
    var card = document.getElementById("card-" + i);
    if (card) { card.classList.add("selected"); card.setAttribute("aria-selected", "true"); }
  });
  updateSelectBar();
  setActiveCard(Math.min(_activeCard, allResources.length - 1), false);

  // Image error fallback
  var imgs = root.querySelectorAll(".thumb img");
  for (var ii = 0; ii < imgs.length; ii++) {
    imgs[ii].addEventListener("error", function() { thumbFailed(this); });
  }
  signPendingThumbs();

  reportHeight();
}

// The height of the gallery itself. contentHeight (shared) measures the
// content, not the frame: after a reload the frame is still as tall as it
// was with every page loaded, and the document's scrollHeight would repeat
// that height back to the host. An open menu may reach below the content.
function galleryHeight() {
  var h = contentHeight();
  if (_menu) h = Math.max(h, Math.ceil(_menu.el.getBoundingClientRect().bottom + window.scrollY));
  return h;
}

// The empty line is as tall as its text; every other state keeps MIN_HEIGHT.
// A view that stepped aside asks for the least a host gives.
function reportedHeight() {
  if (_superseded) return 1;
  var h = galleryHeight();
  return _emptyView ? h : Math.max(h, MIN_HEIGHT);
}

function reportHeight() {
  requestAnimationFrame(function() {
    app.sendSizeChanged({ height: reportedHeight() });
  });
}

function cardIndex(el) {
  var card = el && el.closest ? el.closest(".card") : null;
  if (!card) return -1;
  var idx = parseInt(card.id.replace("card-", ""), 10);
  return isNaN(idx) ? -1 : idx;
}

// One-time event delegation (survives re-renders)
var _eventsAttached = false;
function attachEvents() {
  if (_eventsAttached) return;
  _eventsAttached = true;
  var root = document.getElementById("app");

  root.addEventListener("click", function(e) {
    var el = e.target;
    while (el && el !== root) {
      if (el.id === "load-more-btn") { loadMore(); return; }
      if (el.id === "refresh-btn") { refreshList(); return; }
      if (el.id === "view-toggle-btn") { toggleView(); return; }
      if (el.dataset && el.dataset.play != null) { playMedia(parseInt(el.dataset.play, 10)); return; }
      if (el.id === "select-all-btn") { toggleSelectAll(); return; }
      if (el.id === "bar-send") { sendToChat(selectedIndices()); return; }
      if (el.id === "bar-download") {
        var chosen = selectedIndices();
        var picks = linkable(chosen);
        var skipped = chosen.length - picks.length;
        // Greyed: every selected asset needs an access token.
        if (!picks.length) return;
        if (picks.length === 1) downloadOne(picks[0], skipped);
        else { trackAction("download", picks.length); downloadAssets(picks, skipped); }
        return;
      }
      if (el.id === "bar-clear") { clearSelection(); return; }
      if (el.dataset && el.dataset.send != null) {
        sendToChat([parseInt(el.dataset.send, 10)]); return;
      }
      if (el.dataset && el.dataset.menu != null) {
        var fromBar = el.dataset.menu === "selection";
        var target = fromBar ? selectedIndices() : [parseInt(el.dataset.menu, 10)];
        openMenu(el, target, fromBar); return;
      }
      if (el.classList && el.classList.contains("card")) {
        var idx = cardIndex(el);
        if (idx >= 0) toggleCard(idx);
        return;
      }
      el = el.parentElement;
    }
  });

  // A double click opens the asset in the Console. The two clicks before it
  // toggle the selection twice, so the selection ends as it started.
  root.addEventListener("dblclick", function(e) {
    if (e.target.closest && e.target.closest(".card-tools, .playable")) return;
    var idx = cardIndex(e.target);
    if (idx >= 0) openInConsole(idx);
  });

  root.addEventListener("keydown", function(e) {
    var t = e.target;
    if (!t.classList) return;
    // The Play overlay is not a real button, so it needs its own keys.
    if (t.classList.contains("playable") && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      playMedia(parseInt(t.dataset.play, 10));
      return;
    }
    if (!t.classList.contains("card")) return;
    var idx = cardIndex(t);
    if (idx < 0) return;
    if (e.key === "Enter") { e.preventDefault(); openInConsole(idx); }
    else if (e.key === " ") { e.preventDefault(); toggleCard(idx); }
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      var more = t.querySelector("[data-menu]");
      if (more) { e.preventDefault(); openMenu(more, [idx], false); }
    }
    else if (moveCardFocus(idx, e.key)) e.preventDefault();
  });

  // A click or a Tab into a card makes it the active one.
  root.addEventListener("focusin", function(e) {
    var idx = cardIndex(e.target);
    if (idx >= 0 && idx !== _activeCard) setActiveCard(idx, false);
  });
}

// ── Usage analytics ──
// track, trackAction and countBucket come from SHARED_JS_TELEMETRY.
var TRACK_APP = "asset-gallery";
var TRACK_TOOLS = ["list-images", "list-videos", "list-files", "search-assets"];
var _renderTracked = false;

// Bootstrap
app.ontoolinput = function(params) {
  if (params.arguments) pendingCall.args = params.arguments;
  showReadyPrompt(pendingCall, fetchDirect);
};

app.ontoolcancelled = function(params) {
  console.log(LOG_PREFIX, "tool cancelled:", params && params.reason);
  showCancelledPrompt(pendingCall, fetchDirect);
};

function resolveToolName(result) {
  if (typeof window.__MCP_TOOL_NAME__ === "string" && window.__MCP_TOOL_NAME__) {
    return window.__MCP_TOOL_NAME__;
  }
  var fromMeta = result && result._meta && result._meta["cloudinary/toolName"];
  if (fromMeta) return fromMeta;
  return pendingCall.name;
}

// ── Loaded pages survive a reload of the app frame ──
// A host may reload the frame (the user left the chat and came back) and
// hand it the first page again. The app remembers one number per view, how
// many more pages were loaded, and loads them again. Nothing about the
// assets or the search is stored.
// Where the number is kept, the first that works:
// 1. with the host (ui/set-view-state), when the host offers it;
// 2. in localStorage, under the view ID the server puts on the tool result
//    (_meta.viewUUID);
// 3. in localStorage, under a hash of the first page (tool, size, first and
//    last asset ID, next cursor), when no view ID reached the app. Two
//    views of the same query with the same first page share the number.
// A sandboxed frame may have no storage, or storage that throws: then
// nothing is remembered and the gallery works as it did before.
var VIEW_STORE = "cld-gallery-pages";
var VIEW_TTL_MS = 30 * 24 * 60 * 60 * 1000;  // an entry not touched for 30 days is dropped
var VIEW_MAX_ENTRIES = 50;                   // the newest 50 views are kept
var MAX_RESTORE_PAGES = 10;                  // pages loaded again without a click
var _viewId = null;      // _meta.viewUUID of the host's tool result
var _viewKey = null;     // this view's key in localStorage
var _extraPages = 0;     // pages loaded after the first one
var _restoring = false;
var _restoreRun = 0;

function hostViewState() {
  try { return (app.getHostCapabilities() || {}).viewState || null; } catch (e) { return null; }
}

function hashText(s) {
  var a = 2166136261, b = 5381;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b, 33) ^ c;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

function viewKeyOf(data) {
  if (_viewId) return "v:" + _viewId;
  var rows = data.resources;
  if (!data.next_cursor || !rows.length) return null;
  return "h:" + hashText([pendingCall.name, rows.length, rows[0].asset_id,
    rows[rows.length - 1].asset_id, data.next_cursor].join("|"));
}

// The stored views. Both throw when storage is not available.
function readViews() {
  var all = JSON.parse(localStorage.getItem(VIEW_STORE) || "{}");
  return all && typeof all === "object" ? all : {};
}

// Writes the views back without the expired ones, the newest
// VIEW_MAX_ENTRIES at most.
function writeViews(all) {
  var now = Date.now();
  var keys = Object.keys(all).filter(function(k) {
    var e = all[k];
    return e && typeof e.pages === "number" && typeof e.at === "number" && now - e.at < VIEW_TTL_MS;
  }).sort(function(x, y) { return all[y].at - all[x].at; }).slice(0, VIEW_MAX_ENTRIES);
  var kept = {};
  for (var i = 0; i < keys.length; i++) kept[keys[i]] = { pages: all[keys[i]].pages, at: all[keys[i]].at };
  localStorage.setItem(VIEW_STORE, JSON.stringify(kept));
}

function savedPages() {
  var n = 0;
  try {
    if (hostViewState()) {
      var state = (app.getHostContext() || {}).viewState;
      if (state && state.version === 1) n = state.pages;
    } else if (_viewKey) {
      var entry = readViews()[_viewKey];
      if (entry && Date.now() - entry.at < VIEW_TTL_MS) n = entry.pages;
    }
  } catch (e) { n = 0; }
  n = Math.floor(Number(n));
  return n > 0 ? Math.min(n, MAX_RESTORE_PAGES) : 0;
}

function savePages() {
  try {
    var host = hostViewState();
    if (host) {
      // readOnly: a shared conversation. The state is restored, not changed.
      if (!host.readOnly) app.setViewState({ version: 1, pages: _extraPages }).catch(function() {});
      return;
    }
    if (!_viewKey) return;
    var views = readViews();
    views[_viewKey] = { pages: _extraPages, at: Date.now() };
    writeViews(views);
  } catch (e) { /* no storage here: nothing is remembered */ }
}

// ── One asset, one card ──
// The order of results can change between two calls (an upload, a rename),
// so a later page can return an asset that is already shown. It is shown
// once. Two results are the same asset when their asset IDs match, or, with
// no asset ID, their resource type, delivery type and public ID.
function assetKey(r) {
  if (!r || typeof r !== "object") return "";
  if (r.asset_id) return "id:" + r.asset_id;
  if (!r.public_id) return "";
  return "p:" + (r.resource_type || "") + "/" + (r.type || "") + "/" + r.public_id;
}

// The keys of the assets in rows.
function keysOf(rows) {
  var seen = Object.create(null);
  for (var i = 0; i < rows.length; i++) {
    var k = assetKey(rows[i]);
    if (k) seen[k] = true;
  }
  return seen;
}

// The rows that seen does not hold yet; their keys are added to it. A row
// that is not an object is dropped, so a bad answer cannot break a render.
function newRows(rows, seen) {
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!r || typeof r !== "object") continue;
    var k = assetKey(r);
    if (k && seen[k]) continue;
    if (k) seen[k] = true;
    out.push(r);
  }
  return out;
}

function noAssetsMessage(data) {
  return (data && data._message) || "The server returned no assets.";
}

// Loads up to want pages after cursor with the original arguments and keeps
// the assets that seen does not hold. All or nothing: throws when a page
// fails. Resolves to null when a newer first page took over (run).
async function loadPages(name, cursor, want, seen, total, run) {
  var rows = [], done = 0;
  while (done < want && cursor) {
    var res = await app.callServerTool({ name: name, arguments: nextPageArgs(name, cursor) }, { timeout: TOOL_CALL_TIMEOUT_MS });
    if (run !== _restoreRun) return null;
    var data = ingestResult(res);
    if (!data || !Array.isArray(data.resources)) throw new Error(noAssetsMessage(data));
    rows = rows.concat(newRows(data.resources, seen));
    cursor = data.next_cursor || null;
    if (typeof data.total_count === "number") total = data.total_count;
    done++;
  }
  return { rows: rows, cursor: cursor, total: total, done: done };
}

// Loads again the pages this view had before the frame was reloaded. All or
// nothing: if a page fails, the first page stays with its Load more button.
// Not a user action, so no "load_more" event is sent.
async function restorePages() {
  var want = savedPages();
  var name = pendingCall.name;
  if (!want || !lastCursor || !name) return;
  var run = ++_restoreRun;
  var got = null;
  try {
    got = await loadPages(name, lastCursor, want, keysOf(allResources), totalCount, run);
  } catch (e) { got = null; }
  if (run !== _restoreRun) return;   // a newer first page took over
  _restoring = false;
  if (got) {
    allResources = allResources.concat(got.rows);
    lastCursor = got.cursor;
    totalCount = got.total;
    _extraPages = got.done;
    track("pages_restored", { count_bucket: countBucket(got.rows.length) });
  } else {
    track("error", { error_code: "restore_failed" });
  }
  // The redraw keeps the selection (the first page's cards keep their
  // places) and the card that has the keyboard focus.
  var focused = cardIndex(document.activeElement);
  render();
  if (focused >= 0) setActiveCard(focused, true);
}

// ── Refresh ──
// The gallery is a snapshot of the call that opened it. Refresh runs that
// call again with the same arguments, loads as many pages as are loaded now
// (the same page loop as above) and puts the answer in place of the list.
// The cards stay on screen until the answer is in. If any page fails, the
// list stays as it was. The assistant is not told about the new list: it
// sees only the selection, through syncSelectionContext.
var _refreshing = false;
var _loadingMore = false;
var _listGen = 0;   // goes up each time a Refresh replaces the list

function refreshButtonHtml(withText) {
  var busy = _refreshing;
  return '<button class="icon-btn' + (busy ? " busy" : "") + '" id="refresh-btn" title="Refresh" aria-label="Refresh"' +
    (busy || _restoring ? " disabled" : "") + (busy ? ' aria-busy="true"' : "") + '>' +
    IC.refresh + (withText ? "Refresh" : "") + '</button>';
}

// Load more waits too: its page would land in a list that is being replaced.
function setRefreshBusy(on) {
  var btn = document.getElementById("refresh-btn");
  if (btn) {
    btn.disabled = on;
    btn.classList.toggle("busy", on);
    if (on) btn.setAttribute("aria-busy", "true"); else btn.removeAttribute("aria-busy");
  }
  var more = document.getElementById("load-more-btn");
  if (more) more.disabled = on;
}

async function refreshList() {
  var name = pendingCall.name;
  if (_refreshing || _restoring || _loadingMore || !name) return;
  var run = ++_restoreRun;
  var pages = _extraPages;
  _refreshing = true;
  trackAction("refresh", allResources.length);
  setRefreshBusy(true);
  var got = null, why = "";
  try {
    var res = await app.callServerTool({ name: name, arguments: jsonArgs(pendingCall.args || {}) }, { timeout: TOOL_CALL_TIMEOUT_MS });
    if (run !== _restoreRun) return;   // a newer first page took over
    var data = ingestResult(res);
    if (!data || !Array.isArray(data.resources)) throw new Error(noAssetsMessage(data));
    resolveCloudName(res, data);
    noteDeliveryCloud(res, data);
    var seen = Object.create(null);
    var first = newRows(data.resources, seen);
    var total = typeof data.total_count === "number" ? data.total_count : null;
    got = await loadPages(name, data.next_cursor || null, pages, seen, total, run);
    if (got) got.rows = first.concat(got.rows);
  } catch (e) {
    got = null;
    why = e && e.message ? e.message : String(e);
  }
  if (run !== _restoreRun) return;
  _refreshing = false;
  if (!got) {
    track("error", { error_code: "refresh_failed" });
    setRefreshBusy(false);
    showError("Refresh Failed", unwrapApiError(why));
    return;
  }
  replaceList(got);
}

function replaceList(got) {
  // The selection keeps the assets that are still in the list, wherever they
  // are now, and drops the rest.
  var keep = Object.create(null);
  selected.forEach(function(i) {
    var k = assetKey(allResources[i]);
    if (k) keep[k] = true;
  });
  // An open menu or player belongs to a card that may be gone.
  closeMenu();
  closeModal();
  _listGen++;
  allResources = got.rows;
  lastCursor = got.cursor;
  totalCount = got.total;
  if (got.done !== _extraPages) { _extraPages = got.done; savePages(); }
  selected.clear();
  for (var i = 0; i < allResources.length; i++) {
    if (keep[assetKey(allResources[i])]) selected.add(i);
  }
  // render() sends the new selection (updateSelectBar, syncSelectionContext).
  render();
  // The button that had the focus was redrawn.
  var active = document.activeElement;
  if (!active || active === document.body) {
    var btn = document.getElementById("refresh-btn");
    if (btn) btn.focus();
  }
  showToast("Refreshed");
}

function showFirstPage(data) {
  allResources = data.resources;
  lastCursor = data.next_cursor || null;
  totalCount = typeof data.total_count === "number" ? data.total_count : null;
  _extraPages = 0;
  _restoreRun++;
  _refreshing = false;
  _viewKey = viewKeyOf(data);
  // Expired entries go when a gallery opens, even if nothing is saved again.
  try { if (!hostViewState() && localStorage.getItem(VIEW_STORE)) writeViews(readViews()); } catch (e) { /* no storage */ }
  // Drawn with the Load more button already showing "Loading" when there
  // are pages to load again.
  _restoring = savedPages() > 0 && !!lastCursor && !!pendingCall.name;
  _single = allResources.length === 1 && !lastCursor;
  if (!_singleAttached) { _singleAttached = true; singleView.attach(); }
  singleView.closeMenu();
  render(); attachEvents();
  if (_restoring) restorePages();
  // Every way a first page arrives (the host's result, Fetch Directly) takes
  // part in the step-aside of an empty view, below.
  noteFirstSeen(allResources.length === 0);
  if (allResources.length) announceResults();
  else if (_savedHidden) stepAside();
}

// ── An empty result that a later search replaced ──
// An assistant that finds nothing often searches again at once, and the chat
// then shows "No assets found." above the real results. A gallery that opens
// with results says so to the other galleries of this conversation; an empty
// one that opened shortly before it steps aside: it hides, asks for the
// smallest height, and asks the host to close it. Views reach each other
// only where the host gives them one origin, so where they can't, the empty
// line simply stays.
// When an empty view first opened is kept on this device under its view ID,
// so it stays aside, or stays put, after the frames are reloaded. A view
// with results keeps nothing.
var SEEN_STORE = "cld-mcp-gallery-seen";
var SEEN_TTL_MS = 24 * 60 * 60 * 1000;
var SUPERSEDE_WINDOW_MS = 2 * 60 * 1000;
var _firstSeen = 0;        // when this view first got its result
var _savedHidden = false;  // it stepped aside before a reload
var _superseded = false;
var _announced = false;
var _channel = null;
try { _channel = new BroadcastChannel("cld-mcp-gallery"); } catch (e) { _channel = null; }

function readSeen() {
  try {
    var all = JSON.parse(localStorage.getItem(SEEN_STORE) || "{}");
    return all && typeof all === "object" ? all : {};
  } catch (e) { return {}; }
}

function writeSeen(all) {
  try {
    var kept = {}, now = Date.now();
    for (var id in all) {
      if (all[id] && typeof all[id].t === "number" && now - all[id].t < SEEN_TTL_MS) kept[id] = all[id];
    }
    localStorage.setItem(SEEN_STORE, JSON.stringify(kept));
  } catch (e) { /* no storage here: the order lasts until a reload */ }
}

function noteFirstSeen(isEmpty) {
  if (_firstSeen) return;
  if (!isEmpty) { _firstSeen = Date.now(); return; }
  var all = readSeen();
  var mine = _viewId ? all[_viewId] : null;
  if (mine && typeof mine.t === "number") {
    _firstSeen = mine.t;
    _savedHidden = mine.hidden === true;
    return;
  }
  _firstSeen = Date.now();
  if (_viewId) { all[_viewId] = { t: _firstSeen }; writeSeen(all); }
}

function announceResults() {
  if (_announced || !_channel) return;
  _announced = true;
  try { _channel.postMessage({ type: "results", t: _firstSeen }); } catch (e) { /* nobody hears it */ }
}

function stepAside() {
  if (_superseded) return;
  _superseded = true;
  document.documentElement.classList.add("superseded");
  if (_viewId) {
    var all = readSeen();
    all[_viewId] = { t: _firstSeen, hidden: true };
    writeSeen(all);
  }
  reportHeight();
  try { if (typeof app.requestTeardown === "function") app.requestTeardown(); } catch (e) { /* the host keeps the view */ }
}

if (_channel) {
  _channel.onmessage = function(ev) {
    var m = ev && ev.data;
    if (!m || m.type !== "results" || typeof m.t !== "number") return;
    if (!_emptyView || _superseded || !_firstSeen) return;
    var gap = m.t - _firstSeen;
    if (gap > 0 && gap <= SUPERSEDE_WINDOW_MS) stepAside();
  };
}

app.ontoolresult = function(result) {
  var meta = (result && (result.result || result)._meta) || {};
  _viewId = typeof meta.viewUUID === "string" && /^[A-Za-z0-9-]{8,64}$/.test(meta.viewUUID) ? meta.viewUUID : null;
  var data = ingestResult(result);
  resolveCloudName(result, data);
  noteDeliveryCloud(result, data);
  var name = resolveToolName(result);
  if (name) pendingCall.name = name;
  if (data && data.resources) {
    console.log(LOG_PREFIX, "host result:", data.resources.length, "resources");
    showFirstPage(data);
    return;
  }

  if (data && data._error) {
    showPersistentError("Error", data._message || JSON.stringify(data));
    return;
  }

  if (data && (data._truncated || data._parseError)) {
    console.log(LOG_PREFIX, "host result not JSON, auto-refetching as JSON");
    fetchDirect();
    return;
  }

  console.warn(LOG_PREFIX, "host result unusable");
  showFetchPrompt();
};

function showFetchPrompt() {
  var name = pendingCall.name;
  if (!name) {
    showPersistentError("Unknown Tool", "Could not determine which tool produced this result. Please retry from the host.");
    return;
  }
  var root = document.getElementById("app");
  var h = '<div class="prompt">';
  h += '<div class="prompt-icon">\\u{1F4E6}</div>';
  h += '<div class="prompt-title">Could Not Display Results</div>';
  h += '<div class="prompt-desc">';
  h += "The response from <strong>" + esc(name) + "</strong> could not be rendered. ";
  h += "You can try fetching the data directly from the server.";
  h += "</div>";
  h += '<div class="prompt-actions">';
  h += '<button class="prompt-btn prompt-btn-primary" id="fetch-direct-btn">Fetch Directly</button>';
  h += "</div></div>";
  root.innerHTML = h;
  document.getElementById("fetch-direct-btn").addEventListener("click", function() { fetchDirect(); });
}

function jsonArgs(src) {
  var a = {};
  for (var k in src) a[k] = src[k];
  return a;
}

// The next page keeps every argument of the original call (filters, sort,
// fields) and changes only the cursor and the page size. A cursor sent alone
// drops the filters, and the server answers with unfiltered assets.
function nextPageArgs(name, cursor) {
  var args = jsonArgs(pendingCall.args || {});
  if (name === "search-assets") {
    var request = jsonArgs(args.request || {});
    request.next_cursor = cursor;
    request.max_results = PAGE_SIZE;
    args.request = request;
  } else {
    args.next_cursor = cursor;
    args.max_results = PAGE_SIZE;
  }
  return args;
}

async function fetchDirect() {
  var name = pendingCall.name;
  if (!name) {
    showPersistentError("Unknown Tool", "Could not determine which tool to call. Please retry from the host.");
    return;
  }
  var args = jsonArgs(pendingCall.args || {});
  console.log(LOG_PREFIX, "fetchDirect ->", name);

  closeMenu();
  document.getElementById("app").innerHTML = '<div class="status">Fetching assets\\u2026</div>';
  reportHeight();
  try {
    var res = await app.callServerTool({ name: name, arguments: args }, { timeout: TOOL_CALL_TIMEOUT_MS });
    var data = ingestResult(res);
    resolveCloudName(res, data);
    noteDeliveryCloud(res, data);
    if (data && data._error) {
      showPersistentError("Error", data._message || JSON.stringify(data));
    } else if (data && data.resources) {
      console.log(LOG_PREFIX, "direct fetch:", data.resources.length, "resources");
      showFirstPage(data);
    } else {
      showPersistentError("No Data", "Server returned no assets.");
    }
  } catch (e) {
    showPersistentError("Fetch Failed", e && e.message ? e.message : String(e));
  }
}

async function loadMore() {
  if (!lastCursor || _restoring || _refreshing || _loadingMore) return;
  var name = pendingCall.name;
  if (!name) {
    showError("Unknown Tool", "Could not determine which tool to call for pagination.");
    return;
  }
  var args = nextPageArgs(name, lastCursor);
  trackAction("load_more", allResources.length);

  var btn = document.getElementById("load-more-btn");
  if (btn) { btn.textContent = "Loading\\u2026"; btn.disabled = true; }

  _loadingMore = true;
  try {
    var res = await app.callServerTool({ name: name, arguments: args }, { timeout: TOOL_CALL_TIMEOUT_MS });
    var data = ingestResult(res);
    if (data && Array.isArray(data.resources)) {
      // An asset that is already shown is left out; the cursor still moves
      // on, so a page of repeats leaves Load more ready for the next one.
      var rows = newRows(data.resources, keysOf(allResources));
      var firstNew = allResources.length;
      allResources = allResources.concat(rows);
      lastCursor = data.next_cursor || null;
      if (typeof data.total_count === "number") totalCount = data.total_count;
      _extraPages++;
      savePages();
      render(); attachEvents();
      // The button that had the focus was redrawn. Put the focus on the
      // first new card and tell a screen reader what arrived.
      if (rows.length) {
        setActiveCard(firstNew, true);
        showToast(rows.length + " more loaded");
      } else if (data.resources.length) {
        var again = document.getElementById("load-more-btn");
        if (again) again.focus();
        showToast("No new assets on this page");
      }
      track("page_loaded", { count_bucket: countBucket(rows.length) });
    } else {
      track("error", { error_code: "load_more_empty" });
      showError("No Data", (data && data._message) || "Server returned no additional assets.");
      if (btn) { btn.textContent = "Load more"; btn.disabled = false; }
    }
  } catch (e) {
    track("error", { error_code: "load_more_failed" });
    showError("Load More Failed", e && e.message ? e.message : String(e));
    if (btn) { btn.textContent = "Load more"; btn.disabled = false; }
  } finally {
    _loadingMore = false;
  }
}

document.addEventListener("keydown", function(e) {
  if (e.key === "Escape") {
    if (_menu) { menuEscape(); return; }
    // The player closes itself on Escape; keep the selection.
    if (document.querySelector(".modal-overlay")) return;
    if (selected.size > 0) { clearSelection(); return; }
  }
});

app.connect(undefined, { timeout: INIT_TIMEOUT_MS }).then(function() {
  console.log(LOG_PREFIX, "ready");
  // The host sends its theme, style variables and display modes in the
  // ui/initialize result; apply them the same way as a later change.
  onHostContext(app.getHostContext() || {});
  setupResize(app, 0, reportedHeight);
}).catch(function(err) {
  console.warn(LOG_PREFIX, "connect failed:", err && err.message ? err.message : String(err));
});

`;

// ── JS: One result ──────────────────────────────────────────────────
// A search or list that returns exactly one asset shows it in the details
// view of the details app, instead of a grid with one card. The view's code
// runs in its own scope: it has functions with the gallery's names (the
// menu, the toast), and only the two entry points are shared.
const SINGLE_VIEW_JS = "var singleView = (function() {\n" + SHARED_JS_DETAILS_VIEW +
  "\nreturn { show: showDetailsView, attach: attachDetailsEvents, closeMenu: closeMenu };\n})();";

const ASSET_GALLERY_HTML = /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Cloudinary Asset Gallery</title>
<style>
${SHARED_CSS_TOKENS}
${SHARED_CSS_COMPONENTS}
${SHARED_CSS_HOST_COLORS}
${SHARED_CSS_DETAILS}
${GALLERY_CSS}
</style>
</head>
<body>
<div id="app"><div class="status">Loading assets&hellip;</div></div>
<div class="gallery-toast" id="gallery-toast"></div>
<div class="toast" id="details-toast" role="status" aria-live="polite"></div>

<script>
${SHARED_JS_ICONS}
${SHARED_JS_MCP_CLIENT}
${SHARED_JS_HELPERS}
${SHARED_JS_MODAL}
${SHARED_JS_HOST_CONTEXT}
${SHARED_JS_ASSET_ACTIONS}
${SHARED_JS_TELEMETRY}
${SINGLE_VIEW_JS}
${GALLERY_JS}
</script>
</body>
</html>`;
