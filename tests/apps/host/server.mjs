/*
 * Local MCP Apps host for the apps' browser tests (gallery, details and upload).
 *
 * It starts the built server (bin/mcp-server.js) over stdio, reads the
 * app HTML from it with resources/read, and serves host.html: a fake chat
 * page that plays the host side of the MCP Apps protocol. Tool calls from the
 * app are answered from fixed mock data (fixtures.mjs). No Cloudinary account
 * is used and no request leaves this machine.
 *
 * Run from anywhere after `npm run build`:
 *   node tests/apps/host/server.mjs        then open http://127.0.0.1:4518
 */
import http from "node:http";
import process from "node:process";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  BROKEN_THUMBNAILS, CLOUD, DEFAULT_ARGS, GATEWAY_PATH, GATEWAY_THUMBS_PATH, PREVIEW_CLIP_BASE64,
  THUMB_TOKEN, TOKEN_ONLY, VIDEO_VARIANT, mockToolCall,
} from "./fixtures.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const serverBin = path.join(repo, "bin/mcp-server.js");
const PORT = Number(process.env.PORT || 4518);

await checkBuild();

// One server per setting: analytics and the server mode are read from the
// environment when the HTML is served, so each combination needs its own
// process. Modes:
//   local             API key mode, as a user runs it (the default)
//   hosted            a hosted server with hosted thumbnails turned on
//   hosted-flag-off   a hosted server as it ships: hosted thumbnails off
// The two local servers start now; a hosted one starts when first asked for.
const MODES = ["local", "hosted", "hosted-flag-off"];
const servers = new Map();
function server(mode, telemetry) {
  const key = `${mode}:${telemetry}`;
  if (!servers.has(key)) servers.set(key, startServer(mode, telemetry === "on"));
  return servers.get(key);
}
await Promise.all([server("local", "on"), server("local", "off")]);

async function checkBuild() {
  const built = await stat(serverBin).catch(() => null);
  if (!built) {
    console.error(`test host: ${serverBin} is missing. Run \`npm run build\` first.`);
    process.exit(1);
  }
  // A stale build tests old code: say so loudly.
  const appsDir = path.join(repo, "src/mcp-server/apps");
  for (const f of await readdir(appsDir)) {
    const s = await stat(path.join(appsDir, f));
    if (s.mtimeMs > built.mtimeMs) {
      console.error(`test host: WARNING src/mcp-server/apps/${f} is newer than the build. Run \`npm run build\`.`);
      break;
    }
  }
}

async function startServer(mode, telemetry) {
  // Drop the caller's Cloudinary settings so a real account is never used
  // and its cloud name never reaches an analytics event.
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || k.startsWith("CLOUDINARY_") || k === "DO_NOT_TRACK" || k === "OAUTH_WRAPPER_ORIGIN") continue;
    env[k] = v;
  }
  env.CLOUDINARY_CLOUD_NAME = CLOUD;
  env.CLOUDINARY_MCP_TELEMETRY = telemetry ? "on" : "off";
  if (mode !== "local") {
    // What makes a server "hosted" (src/hooks/runtimeMode.ts). No sign-in
    // happens here: the app's tool calls are answered by the mock.
    env.OAUTH_WRAPPER_ORIGIN = "https://mcp.example.com";
  }
  if (mode === "hosted") {
    env.CLOUDINARY_MCP_HOSTED_THUMBNAILS = "on";
    // The mock gateway below, so no thumbnail request leaves this machine.
    env.CLOUDINARY_MCP_THUMBNAILS_GATEWAY_URL = `http://127.0.0.1:${PORT}${GATEWAY_PATH}`;
  }

  const client = new Client({ name: "gallery-test-host", version: "0.0.1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [serverBin, "start"],
    env,
    stderr: "inherit",
  }));
  return client;
}

// The app each tool opens, as the server registers it.
const APP_OF_TOOL = { "get-asset-details": "asset-details", "upload-asset": "asset-upload" };

async function readApp(tool, telemetry, mode) {
  const client = await server(mode, telemetry);
  const app = APP_OF_TOOL[tool] || "asset-gallery";
  const out = await client.readResource({ uri: `ui://cloudinary/${app}/${tool}.html` });
  return out.contents[0];
}

// Runs before the gallery's own scripts. Analytics requests never reach the
// network: they are handed to the host page, where a test can read them.
const ANALYTICS_STUB = `<script>(function(){
var f = window.fetch;
window.fetch = function(u) {
  if (/^https:\\/\\/analytics-api\\.cloudinary\\.com\\//.test(String(u))) {
    try { window.parent.postMessage({ testHostAnalytics: String(u) }, "*"); } catch (e) {}
    return Promise.resolve(new Response(""));
  }
  return f.apply(this, arguments);
};
})();</script>`;

// ── Thumbnails ─────────────────────────────────────────────────────
// Any delivery URL under /<cloud>/ gets a plain drawing in a color picked from
// the public ID, so screenshots stay the same from run to run.
function mediaResponse(pathname) {
  const [, , rt, type, ...rest] = pathname.split("/");
  const tail = rest.join("/");
  const publicId = (tail.split(/\/v\d+\//)[1] || tail).replace(/\.[^/.]+$/, "");
  if (type === "authenticated" || type === "private") {
    return { code: 401, type: "text/plain", body: "signature required" };
  }
  if (TOKEN_ONLY.some((id) => publicId === id || publicId.startsWith(id + "."))) {
    return { code: 401, type: "text/plain", body: "access token required" };
  }
  if (BROKEN_THUMBNAILS.some((id) => publicId === id || publicId.startsWith(id + "."))) {
    return { code: 404, type: "text/plain", body: "not found" };
  }
  const w = Number((tail.match(/\bw_(\d+)/) || [])[1]) || 300;
  const h = Number((tail.match(/\bh_(\d+)/) || [])[1]) || 225;
  let hash = 0;
  for (const ch of publicId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<rect width="100%" height="100%" fill="hsl(${hue} 45% 72%)"/>`
    + `<circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 4}" fill="hsl(${hue} 50% 45%)"/>`
    + (rt === "video" ? `<rect x="0" y="${h - 8}" width="${w}" height="8" fill="hsl(${hue} 50% 30%)"/>` : "")
    + `</svg>`;
  return { code: 200, type: "image/svg+xml", body: svg };
}

// ── Mock gateway (hosted mode) ─────────────────────────────────────
// The thumbnail route of the Cloudinary API gateway:
//   GET <GATEWAY_THUMBS_PATH>/<resource_type>/<type>/v<version>/<variant>?public_id=...&token=...&cloud_name=...
// An image request has no Authorization header, so without cloud_name the
// gateway cannot tell the cloud and answers 400.
// It answers any asset, restricted or not, when the token is the mock's own,
// and 401 otherwise. A drawing with a square, so a test can tell it from a
// delivery thumbnail (a circle). The video variant answers a video with a
// short clip, and 400 for anything else, as the thumbnail service does for an
// account without video previews.
function gatewayResponse(url) {
  const parts = url.pathname.slice(GATEWAY_THUMBS_PATH.length + 1).split("/");
  const [rt, type, version, variant] = parts;
  const publicId = url.searchParams.get("public_id") || "";
  if (parts.length !== 4 || !/^v\d+$/.test(version) || !publicId) {
    return { code: 400, type: "application/json", body: '{"error":"Invalid path parameter"}' };
  }
  if (url.searchParams.get("cloud_name") !== CLOUD) {
    return { code: 400, type: "application/json", body: '{"error":"Cloud name required"}' };
  }
  if (url.searchParams.get("token") !== THUMB_TOKEN) {
    return { code: 401, type: "application/json", body: '{"error":"Thumbnail fetch failed"}' };
  }
  if (BROKEN_THUMBNAILS.includes(publicId)) {
    return { code: 404, type: "application/json", body: '{"error":"Thumbnail fetch failed"}' };
  }
  if (variant === VIDEO_VARIANT) {
    if (rt !== "video") {
      return { code: 400, type: "application/json", body: '{"error":"Thumbnail fetch failed"}' };
    }
    return { code: 200, type: "video/webm", body: Buffer.from(PREVIEW_CLIP_BASE64, "base64") };
  }
  const [w, h] = variant === "preview" ? [700, 525] : [640, 400];
  let hash = 0;
  for (const ch of publicId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  const side = Math.min(w, h) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<rect width="100%" height="100%" fill="hsl(${hue} 45% 72%)"/>`
    + `<rect x="${(w - side) / 2}" y="${(h - side) / 2}" width="${side}" height="${side}" fill="hsl(${hue} 50% 45%)"/>`
    + (rt === "video" ? `<rect x="0" y="${h - 8}" width="${w}" height="8" fill="hsl(${hue} 50% 30%)"/>` : "")
    + `<!-- ${type} -->`
    + `</svg>`;
  return { code: 200, type: "image/svg+xml", body: svg };
}

// ── HTTP ───────────────────────────────────────────────────────────
function send(res, code, type, body) {
  res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}

async function readJson(req) {
  let s = "";
  for await (const chunk of req) s += chunk;
  return s ? JSON.parse(s) : {};
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const tool = url.searchParams.get("tool") || "search-assets";
    const telemetry = url.searchParams.get("telemetry") === "off" ? "off" : "on";
    const mode = MODES.includes(url.searchParams.get("mode")) ? url.searchParams.get("mode") : "local";

    if (url.pathname === "/") {
      return send(res, 200, "text/html; charset=utf-8", await readFile(path.join(here, "host.html")));
    }
    if (url.pathname === "/health") return send(res, 200, "text/plain", "ok");
    if (url.pathname === "/defaults") return send(res, 200, "application/json", JSON.stringify(DEFAULT_ARGS));
    if (url.pathname === "/app") {
      const content = await readApp(tool, telemetry, mode);
      return send(res, 200, "text/html; charset=utf-8", content.text.replace("<head>", "<head>" + ANALYTICS_STUB));
    }
    // The resource without its HTML: tests read the CSP the host would get.
    if (url.pathname === "/resource") {
      const { uri, mimeType, _meta } = await readApp(tool, telemetry, mode);
      return send(res, 200, "application/json", JSON.stringify({ uri, mimeType, _meta }));
    }
    if (url.pathname === "/call" && req.method === "POST") {
      const { name, arguments: args } = await readJson(req);
      return send(res, 200, "application/json", JSON.stringify(mockToolCall(name, args || {}, url.origin, mode === "hosted")));
    }
    if (url.pathname.startsWith(GATEWAY_THUMBS_PATH + "/")) {
      const g = gatewayResponse(url);
      return send(res, g.code, g.type, g.body);
    }
    if (url.pathname.startsWith(`/${CLOUD}/`)) {
      const m = mediaResponse(url.pathname);
      return send(res, m.code, m.type, m.body);
    }
    send(res, 404, "text/plain", "not found");
  } catch (e) {
    send(res, 500, "application/json", JSON.stringify({
      isError: true,
      content: [{ type: "text", text: String(e && e.message ? e.message : e) }],
    }));
  }
}).listen(PORT, "127.0.0.1", () => {
  console.log(`test host: http://127.0.0.1:${PORT}  (mock data, no Cloudinary account)`);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    await Promise.allSettled([...servers.values()].map((c) => c.then((client) => client.close())));
    process.exit(0);
  });
}
