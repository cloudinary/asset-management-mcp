/*
 * The cloud name in the apps' usage analytics events.
 *
 * A local server writes the cloud name from its settings into the app's HTML.
 * A hosted server serves many accounts and has none to write, so it puts the
 * cloud name from the user's OAuth token next to the result of every tool
 * that opens an app (_meta["cloudinary/cloudName"]). Without one, the app
 * reads it from the result's delivery URLs, then falls back on the last one
 * it saw on this device.
 *
 * The first group starts the built server in hosted mode over HTTP, as a
 * hosted deployment runs it, with made-up tokens; a local HTTP server plays
 * the Cloudinary API. The others drive the apps in the test host. No account
 * is used and no request leaves the machine.
 */
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type Page } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CLOUD, DELIVERY_BASES, mockToolCall } from "./host/fixtures.mjs";
import { eventFields } from "./analytics-fields";

type HostMessage = { method: string; params: any };
type ToolResult = { isError?: boolean; content: { type: string; text: string }[]; _meta?: Record<string, unknown> };

declare global {
  interface Window {
    hostLog: HostMessage[];
    analyticsEvents: string[];
    testHostResult?: unknown;
  }
}

const serverBin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../bin/mcp-server.js");

const META_KEY = "cloudinary/cloudName";
const STORE_KEY = "cld-mcp-cloud-name";
const CLAIM = "spring-shop";
const UI_CAPABILITY = {
  extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
};

// ── Made-up tokens ─────────────────────────────────────────────────
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (payload: unknown) => `${b64({ alg: "RS256", typ: "JWT" })}.${b64(payload)}.c2lnbmF0dXJlLW5vdC1jaGVja2Vk`;

// The token's other claims: none of them may reach the app, the model or a log.
const OTHER_CLAIMS = ["cust-7f3a9c41", "user-51d2e8b0", "maya.levi@example-shop.test"];
const TOKEN = jwt({
  sub: OTHER_CLAIMS[1],
  email: OTHER_CLAIMS[2],
  ext: { cloud_name: CLAIM, customer_external_id: OTHER_CLAIMS[0] },
});
const SECRETS = [TOKEN, TOKEN.split(".")[1]!, ...OTHER_CLAIMS];

function expectNoSecrets(text: string, where: string) {
  for (const s of SECRETS) expect(text.includes(s), `${where} holds "${s.slice(0, 24)}"`).toBe(false);
}

// ── The hosted server and the API it calls ─────────────────────────
// The calls that open an app, and one asset ID that stands for a failed call.
const APP_CALLS: [string, Record<string, unknown>][] = [
  ["list-images", {}],
  ["list-videos", {}],
  ["list-files", {}],
  ["search-assets", { request: {} }],
  ["get-asset-details", { asset_id: "a1" }],
  ["upload-asset", { resource_type: "image", upload_request: { file: "https://example.com/red-sneaker.jpg" } }],
  ["upload-from-computer", {}],
];
const MISSING_ASSET = "missing-asset";
// A hosted server needs a cloud name for the API's paths. It comes in its own
// header here, a different one from the token's, so a test can tell which of
// the two reached the app.
const PATH_CLOUD = "api-path-cloud";

let api: http.Server;
let apiUrl = "";
// Where the list-images answer points its assets: the test host, so the
// gallery's thumbnails load from it.
let deliveryOrigin = "";
let hosted: ChildProcess | null = null;
let hostedUrl = "";
let hostedOutput = "";
const clients: Client[] = [];

async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((resolve) => s.listen(0, "127.0.0.1", resolve));
  const { port } = s.address() as AddressInfo;
  await new Promise((resolve) => s.close(resolve));
  return port;
}

// The environment without the caller's Cloudinary settings, so a real
// account is never used.
function cleanEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !k.startsWith("CLOUDINARY_") && k !== "OAUTH_WRAPPER_ORIGIN" && k !== "DO_NOT_TRACK") env[k] = v;
  }
  return env;
}

async function startHosted() {
  api = http.createServer((req, res) => {
    const url = req.url ?? "";
    const failed = url.includes(MISSING_ASSET);
    const body = failed
      ? JSON.stringify({ error: { message: "Resource not found" } })
      : url.includes("/resources/image")
      ? mockToolCall("list-images", { max_results: 10 }, deliveryOrigin).content[0].text
      : JSON.stringify({ asset_id: "a1", public_id: "shoes/red-sneaker", format: "jpg", resources: [] });
    res.writeHead(failed ? 404 : 200, { "content-type": "application/json" });
    res.end(body);
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;

  const port = await freePort();
  const env = cleanEnv();
  // The variable a hosted deployment sets. Its value is not used here.
  env["OAUTH_WRAPPER_ORIGIN"] = "http://127.0.0.1:9";
  hostedOutput = "";
  hosted = spawn(process.execPath, [
    serverBin, "serve", "--port", String(port), "--server-url", apiUrl, "--disable-static-auth",
  ], { env, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("the hosted server did not start")), 20_000);
    const read = (chunk: Buffer) => {
      hostedOutput += chunk.toString();
      if (hostedOutput.includes("server started")) { clearTimeout(timer); resolve(); }
    };
    hosted!.stdout!.on("data", read);
    hosted!.stderr!.on("data", read);
  });
  hostedUrl = `http://127.0.0.1:${port}/mcp`;
}

// A client of the hosted server whose every request carries this token.
async function hostedClient(token: string) {
  const client = new Client({ name: "cloud-name-test", version: "0.0.1" }, { capabilities: UI_CAPABILITY });
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(new URL(hostedUrl), {
    requestInit: { headers: { oauth2: token, "cloud-name": PATH_CLOUD } },
  }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  return await client.callTool({ name, arguments: args }) as ToolResult;
}

// ── The apps in the test host ──────────────────────────────────────
// Nothing may leave the machine. Delivery URLs that point at a CDN or a
// custom domain are answered here; anything else is a leak.
const DELIVERY_HOSTS = Object.values(DELIVERY_BASES).map((u) => new URL(u).hostname);
const PIXEL = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3" fill="#bbb"/></svg>';
let leaks: string[] = [];
let pageErrors: string[] = [];

test.beforeEach(async ({ context, page }) => {
  leaks = [];
  pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => {
    if (DELIVERY_HOSTS.includes(new URL(route.request().url()).hostname)) {
      return route.fulfill({ status: 200, contentType: "image/svg+xml", body: PIXEL });
    }
    leaks.push(route.request().url());
    return route.abort();
  });
});

test.afterEach(async () => {
  expect(leaks, "requests that tried to leave the machine").toEqual([]);
  expect(pageErrors, "errors thrown in the page").toEqual([]);
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

const LINK_ARGS = { resource_type: "image", upload_request: { file: "https://media.example.com/catalog/walnut-chair.jpg" } };
const ARGS: Record<string, unknown> = {
  "upload-asset": LINK_ARGS,
};

async function openApp(page: Page, params: Record<string, string>) {
  const query = new URLSearchParams(params);
  const args = ARGS[params["tool"] ?? ""];
  if (args && !query.has("args")) query.set("args", JSON.stringify(args));
  await page.goto("/?" + query.toString());
  return page.locator("#app").contentFrame();
}

async function analyticsEvents(page: Page) {
  const urls = await page.evaluate(() => window.analyticsEvents);
  return urls.map((u) => {
    return eventFields(u);
  });
}

// Waits for the view's "rendered" event and returns every event so far.
async function renderedEvents(page: Page) {
  await expect.poll(async () => (await analyticsEvents(page)).map((e) => e["event"])).toContain("rendered");
  return analyticsEvents(page);
}

// What the app frame keeps under the cloud name's key, or null.
function storedCloudName(page: Page) {
  return page.evaluate((key) => {
    try { return localStorage.getItem(key); } catch { return "no storage"; }
  }, STORE_KEY);
}

// ── Hosted server ──────────────────────────────────────────────────
test.describe("Hosted server", () => {
  test.beforeAll(async ({}, testInfo) => {
    deliveryOrigin = new URL(String(testInfo.project.use.baseURL)).origin;
    await startHosted();
  });

  test.afterAll(async () => {
    hosted?.kill();
    hosted = null;
    await new Promise((resolve) => api.close(resolve));
  });

  test("a token with ext.cloud_name puts it next to the result of every tool that opens an app, and the token goes nowhere", async () => {
    const client = await hostedClient(TOKEN);
    for (const [name, args] of APP_CALLS) {
      const result = await call(client, name, args);
      expect(result.isError === true, `${name}: ${result.content[0]?.text}`).toBe(false);
      // From the token, not from the cloud name the API paths use.
      expect(result._meta?.[META_KEY], name).toBe(CLAIM);
      expectNoSecrets(JSON.stringify(result), `${name} result`);
    }

    // A tool that opens no app, and a failed call, get nothing.
    const tags = await call(client, "list-tags", { resource_type: "image" });
    expect(tags.isError === true).toBe(false);
    expect(tags._meta?.[META_KEY]).toBeUndefined();
    const failed = await call(client, "get-asset-details", { asset_id: MISSING_ASSET });
    expect(failed.isError).toBe(true);
    expect(failed._meta?.[META_KEY]).toBeUndefined();
    expectNoSecrets(JSON.stringify([tags, failed]), "other results");

    // Nor does the server write the token or its claims to its log.
    expectNoSecrets(hostedOutput, "the server's output");
  });

  const UNUSABLE: [string, string][] = [
    ["a token without ext", jwt({ sub: OTHER_CLAIMS[1] })],
    ["a token without ext.cloud_name", jwt({ ext: { customer_external_id: OTHER_CLAIMS[0] } })],
    ["an empty cloud name", jwt({ ext: { cloud_name: "" } })],
    ["a cloud name that is not a string", jwt({ ext: { cloud_name: 42 } })],
    ["uppercase letters and a space", jwt({ ext: { cloud_name: "Spring Shop" } })],
    ["markup", jwt({ ext: { cloud_name: "<img src=x onerror=alert(1)>" } })],
    ["a path", jwt({ ext: { cloud_name: "../spring-shop" } })],
    ["65 characters", jwt({ ext: { cloud_name: "a".repeat(65) } })],
    ["a token that is not a JWT", "opaque-access-token-7f3a"],
    ["a payload that is not JSON", "aGVhZGVy.bm90IGpzb24.c2ln"],
    ["a payload that is JSON null", `${b64({ alg: "none" })}.${b64(null)}.c2ln`],
  ];

  test("a token without a usable cloud name adds nothing, and the calls still work", async () => {
    for (const [label, token] of UNUSABLE) {
      const client = await hostedClient(token);
      for (const name of ["list-images", "upload-from-computer"]) {
        const result = await call(client, name, {});
        expect(result.isError === true, `${label}, ${name}: ${result.content[0]?.text}`).toBe(false);
        expect(result._meta?.[META_KEY], `${label}, ${name}`).toBeUndefined();
      }
    }
  });

  test("end to end: the gallery's events carry the cloud name from the real result, and the token reaches nothing", async ({ page }) => {
    const client = await hostedClient(TOKEN);
    const result = await call(client, "list-images", { max_results: 10 });
    expect(result._meta?.[META_KEY]).toBe(CLAIM);

    const consoleLines: string[] = [];
    page.on("console", (m) => consoleLines.push(m.text()));
    // The host hands the app this result instead of a mock answer.
    await page.addInitScript((r) => { window.testHostResult = r; }, result);
    const app = await openApp(page, { tool: "list-images", server: "hosted", args: JSON.stringify({ max_results: 10 }) });
    await expect(app.locator("#gallery-grid .card").first()).toBeVisible();
    // The first page's URLs point at the test host: the cloud name can only
    // have come from _meta.
    expect(JSON.stringify(result.content)).not.toContain("cloudinary.com/");

    const events = await renderedEvents(page);
    expect(events[0]!["event"]).toBe("rendered");
    expect(events[0]!["server_mode"]).toBe("hosted");
    for (const e of events) expect(e["cloud_name"], e["_name"]).toBe(CLAIM);
    expect(await storedCloudName(page)).toBe(CLAIM);

    expectNoSecrets(JSON.stringify(result), "the tool result");
    expectNoSecrets((await page.evaluate(() => window.analyticsEvents)).map(decodeURIComponent).join("\n"), "the analytics events");
    expectNoSecrets(JSON.stringify(await page.evaluate(() => window.hostLog)), "the messages to the host");
    expectNoSecrets(consoleLines.join("\n"), "the console");
    expectNoSecrets(await app.locator("html").evaluate((el) => el.outerHTML), "the app's page");
  });
});

test("local mode with an API key: no cloud name next to the result, and the HTML holds the configured one", async () => {
  const client = new Client({ name: "cloud-name-test", version: "0.0.1" }, { capabilities: UI_CAPABILITY });
  clients.push(client);
  const reply = JSON.stringify({ resources: [{ asset_id: "a1", public_id: "shoes/red-sneaker", format: "jpg" }] });
  const localApi = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(reply);
  });
  await new Promise<void>((resolve) => localApi.listen(0, "127.0.0.1", resolve));
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [
        serverBin, "start",
        "--server-url", `http://127.0.0.1:${(localApi.address() as AddressInfo).port}`,
        "--cloud-name", "demo-local",
        "--api-key", "test-key",
        "--api-secret", "test-secret",
      ],
      env: cleanEnv(),
      stderr: "inherit",
    }));
    const result = await call(client, "list-images", {});
    expect(result.isError === true).toBe(false);
    expect(Object.keys(result._meta ?? {})).toEqual(["viewUUID"]);
    const html = (await client.readResource({ uri: "ui://cloudinary/asset-gallery/list-images.html" })).contents[0] as { text: string };
    expect(html.text).toContain('"cloudName":"demo-local"');
  } finally {
    await new Promise((resolve) => localApi.close(resolve));
  }
});

test("local mode with CLOUDINARY_URL: the page may load media from the account's private host", async () => {
  const client = new Client({ name: "cloud-name-test", version: "0.0.1" }, { capabilities: UI_CAPABILITY });
  clients.push(client);
  const env = cleanEnv();
  env["CLOUDINARY_URL"] = "cloudinary://test-key:test-secret@demo-env";
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [serverBin, "start"],
    env,
    stderr: "inherit",
  }));
  const page = (await client.readResource({ uri: "ui://cloudinary/asset-gallery/list-images.html" })).contents[0] as {
    text: string;
    _meta: { ui: { csp: { resourceDomains: string[] } } };
  };
  expect(page.text).toContain('"cloudName":"demo-env"');
  expect(page._meta.ui.csp.resourceDomains).toEqual([
    "https://res.cloudinary.com",
    "https://demo-env-res.cloudinary.com",
  ]);
});

// ── The apps ───────────────────────────────────────────────────────
test.describe("The apps on a hosted server", () => {
  for (const tool of ["search-assets", "get-asset-details", "upload-asset", "upload-from-computer"]) {
    test(`${tool}: every event carries the cloud name from the result, the first one included`, async ({ page }) => {
      await openApp(page, { tool, server: "hosted", cloudMeta: CLAIM });
      const events = await renderedEvents(page);
      // upload-asset says how the upload went before the view is drawn.
      expect(events[0]!["event"]).toBe(tool === "upload-asset" ? "action" : "rendered");
      for (const e of events) {
        expect(e["cloud_name"], e["_name"]).toBe(CLAIM);
        expect(e["server_mode"], e["_name"]).toBe("hosted");
      }
      expect(await storedCloudName(page)).toBe(CLAIM);
    });
  }

  test("a cloud name next to the result that is not valid is dropped: not sent, not kept", async ({ page }) => {
    for (const bad of ["Spring Shop", "<b>spring</b>", "spring.shop", "a".repeat(65)]) {
      await openApp(page, { tool: "search-assets", server: "hosted", cloudMeta: bad });
      const events = await renderedEvents(page);
      for (const e of events) expect(e["cloud_name"], `${bad}: ${e["_name"]}`).toBe("");
      expect(await storedCloudName(page), bad).toBeNull();
    }
  });

  test("without one next to the result, the shared CDN URL names the cloud", async ({ page }) => {
    await openApp(page, { tool: "search-assets", server: "hosted", delivery: "shared" });
    for (const e of await renderedEvents(page)) expect(e["cloud_name"]).toBe("shared-cdn-shop");
    expect(await storedCloudName(page)).toBe("shared-cdn-shop");
  });

  test("without one next to the result, a private CDN host names the cloud", async ({ page }) => {
    for (const tool of ["search-assets", "get-asset-details", "upload-asset"]) {
      await page.evaluate((key) => localStorage.removeItem(key), STORE_KEY).catch(() => {});
      await openApp(page, { tool, server: "hosted", delivery: "private" });
      for (const e of await renderedEvents(page)) expect(e["cloud_name"], `${tool}: ${e["_name"]}`).toBe("private-cdn-shop");
    }
  });

  test("a custom delivery domain names no cloud", async ({ page }) => {
    const app = await openApp(page, { tool: "search-assets", server: "hosted", delivery: "custom" });
    await expect(app.locator("#gallery-grid .card").first()).toBeVisible();
    for (const e of await renderedEvents(page)) expect(e["cloud_name"]).toBe("");
    expect(await storedCloudName(page)).toBeNull();
  });

  test("the one next to the result wins over the one in the URLs", async ({ page }) => {
    await openApp(page, { tool: "search-assets", server: "hosted", cloudMeta: CLAIM, delivery: "shared" });
    for (const e of await renderedEvents(page)) expect(e["cloud_name"]).toBe(CLAIM);
  });

  test("after a reload with a result that names no cloud, the one kept on this device is used", async ({ page }) => {
    await openApp(page, { tool: "search-assets", server: "hosted", cloudMeta: CLAIM });
    await renderedEvents(page);

    // An empty list: no _meta, no URL.
    const app = await openApp(page, { tool: "list-images", server: "hosted", args: JSON.stringify({ prefix: "no-such-folder/" }) });
    await expect(app.getByText("No assets found.")).toBeVisible();
    const events = await renderedEvents(page);
    expect(events[0]!["event"]).toBe("rendered");
    expect(events[0]!["count_bucket"]).toBe("0");
    for (const e of events) expect(e["cloud_name"]).toBe(CLAIM);

    // The picker with no result at all: its first event waits a moment, then
    // goes with the kept one.
    await openApp(page, { tool: "upload-from-computer", server: "hosted", result: "none" });
    for (const e of await renderedEvents(page)) expect(e["cloud_name"]).toBe(CLAIM);
  });

  test("the picker's first event still goes when no result comes, without a cloud name", async ({ page }) => {
    const app = await openApp(page, { tool: "upload-from-computer", server: "hosted", result: "none" });
    await expect(app.locator("#drop-zone")).toBeVisible();
    // Held while the picker waits for its result, then sent.
    await page.waitForTimeout(300);
    expect(await analyticsEvents(page)).toEqual([]);
    const events = await renderedEvents(page);
    expect(events.map((e) => e["event"])).toEqual(["rendered"]);
    expect(events[0]!["cloud_name"]).toBe("");
  });

  test("with no localStorage in the frame the views work, and the result still names the cloud", async ({ page }) => {
    const gallery = await openApp(page, { tool: "search-assets", server: "hosted", cloudMeta: CLAIM, storage: "off" });
    await expect(gallery.locator("#gallery-grid .card").first()).toBeVisible();
    for (const e of await renderedEvents(page)) expect(e["cloud_name"]).toBe(CLAIM);

    const details = await openApp(page, { tool: "get-asset-details", server: "hosted", storage: "off" });
    await expect(details.locator(".details .name")).toBeVisible();
    for (const e of await renderedEvents(page)) expect(e["cloud_name"]).toBe("");

    const picker = await openApp(page, { tool: "upload-from-computer", server: "hosted", cloudMeta: CLAIM, storage: "off" });
    await expect(picker.locator("#drop-zone")).toBeVisible();
    for (const e of await renderedEvents(page)) expect(e["cloud_name"]).toBe(CLAIM);
  });
});

test.describe("The apps on a local server", () => {
  test("the cloud name written into the HTML wins, and nothing is kept", async ({ page }) => {
    for (const tool of ["search-assets", "get-asset-details", "upload-asset", "upload-from-computer"]) {
      await openApp(page, { tool, cloudMeta: "other-shop", delivery: "shared" });
      for (const e of await renderedEvents(page)) {
        expect(e["cloud_name"], `${tool}: ${e["_name"]}`).toBe(CLOUD);
        expect(e["server_mode"]).toBe("local");
      }
      expect(await storedCloudName(page), tool).toBeNull();
    }
  });

  test("with analytics off nothing is sent or kept", async ({ page }) => {
    const app = await openApp(page, { tool: "search-assets", telemetry: "off", cloudMeta: CLAIM, delivery: "shared" });
    await expect(app.locator("#gallery-grid .card").first()).toBeVisible();
    await page.waitForTimeout(300);
    expect(await analyticsEvents(page)).toEqual([]);
    expect(await storedCloudName(page)).toBeNull();
  });
});
