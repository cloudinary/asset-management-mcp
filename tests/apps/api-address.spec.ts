/*
 * The apps on another API address than https://api.cloudinary.com: the pages, their policy and the signatures come from a real server.
 */
import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type FrameLocator, type Page } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const serverBin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../bin/mcp-server.js");
const UI_CAPABILITY = {
  extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
};
const SECRET = "test-secret";
const DELIVERY = "https://res.cloudinary.com/demo/image/upload/v1767225600/spring-catalog";
const PHOTO = { name: "walnut-chair.png", mimeType: "image/png", buffer: Buffer.from("not really a png") };

const asset = (name: string) => ({
  asset_id: createHash("md5").update(name).digest("hex"),
  public_id: `spring-catalog/${name}`,
  display_name: name,
  resource_type: "image",
  type: "upload",
  format: "png",
  version: 1767225600,
  secure_url: `${DELIVERY}/${name}.png`,
});

// The addresses the browser uploads to; the test answers for both.
const OWN = "http://cloudinary-api.test:8080/cloudinary";
const EUROPE = "https://api-eu.cloudinary.com";

// ── The API ──
type Received = { method: string; path: string; fields: Record<string, string> };
const received: Received[] = [];
let api: http.Server;
let apiUrl = "";

// Answers one request as Cloudinary does. An upload needs a signature over every field but the file, the key and the signature.
async function answer(method: string, pathname: string, headers: Record<string, string>, body: Buffer) {
  const fields: Record<string, string> = {};
  if ((headers["content-type"] ?? "").startsWith("multipart/form-data")) {
    const form = await new Response(new Uint8Array(body), { headers: { "content-type": headers["content-type"]! } }).formData();
    for (const [name, value] of form.entries()) fields[name] = typeof value === "string" ? value : value.name;
  }
  received.push({ method, path: pathname, fields });
  if (pathname.endsWith("/auto/upload")) {
    const { file: _file, api_key: key, signature, ...signed } = fields;
    const text = Object.keys(signed).sort().map((name) => `${name}=${signed[name]}`).join("&");
    const right = createHash("sha1").update(text + SECRET).digest("hex");
    if (key !== "test-key" || signature !== right) return { status: 401, body: { error: { message: "Invalid Signature" } } };
    return { status: 200, body: asset("walnut-chair") };
  }
  return { status: 200, body: { resources: [asset("blue-mug"), asset("linen-bag")] } };
}

// The server itself lists the assets from here.
test.beforeAll(async () => {
  api = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const { status, body } = await answer(req.method!, new URL(req.url!, "http://api").pathname, req.headers as Record<string, string>, Buffer.concat(chunks));
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
  await new Promise((resolve) => api.close(resolve));
});

const clients: Client[] = [];
let leaks: string[] = [];
test.beforeEach(async ({ context }) => {
  leaks = [];
  received.length = 0;
  await context.route((url) => url.hostname !== "127.0.0.1", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "res.cloudinary.com") return route.fulfill({ status: 404, body: "" });
    if ([OWN, EUROPE].some((base) => url.href.startsWith(`${base}/`))) {
      const { status, body } = await answer(route.request().method(), url.pathname, route.request().headers(), route.request().postDataBuffer() ?? Buffer.alloc(0));
      return route.fulfill({ status, json: body, headers: { "access-control-allow-origin": "*" } });
    }
    leaks.push(url.href);
    return route.abort();
  });
});
test.afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

// The policy a host puts on a page, from what the server allows (the MCP Apps specification).
function policyOf(csp: { resourceDomains?: string[]; connectDomains?: string[] }): string {
  const resources = (csp.resourceDomains ?? []).join(" ");
  return [
    "default-src 'none'",
    `script-src 'self' 'unsafe-inline' ${resources}`,
    `style-src 'self' 'unsafe-inline' ${resources}`,
    `img-src 'self' data: blob: ${resources}`,
    `media-src 'self' data: blob: ${resources}`,
    `connect-src ${(csp.connectDomains ?? []).join(" ") || "'none'"}`,
  ].join("; ");
}

// Opens a tool's page in the test host, which passes every call to the server.
async function open(page: Page, serverArgs: string[], tool: string): Promise<{ app: FrameLocator; policy: string }> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !k.startsWith("CLOUDINARY_") && k !== "OAUTH_WRAPPER_ORIGIN" && k !== "DO_NOT_TRACK") env[k] = v;
  }
  const client = new Client({ name: "api-address-test", version: "0.0.1" }, { capabilities: UI_CAPABILITY });
  clients.push(client);
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [serverBin, "start", ...serverArgs, "--cloud-name", "demo", "--api-key", "test-key", "--api-secret", SECRET],
    env,
    stderr: "inherit",
  }));
  const { tools } = await client.listTools();
  const { resourceUri } = (tools.find((t) => t.name === tool)!._meta as { ui: { resourceUri: string } }).ui;
  const content = (await client.readResource({ uri: resourceUri })).contents[0] as unknown as
    { text: string; _meta: { ui: { csp: { resourceDomains?: string[]; connectDomains?: string[] } } } };
  const policy = policyOf(content._meta.ui.csp);
  // The host page has a policy of its own, which its frame would inherit: here only the server's counts.
  await page.route((url) => url.pathname === "/", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const without = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "");
    expect(without).not.toBe(html);
    await route.fulfill({ response, body: without });
  });
  await page.route("**/app?**", (route) => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: content.text.replace("<head>", () => `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`),
  }));
  await page.route("**/call", async (route) => {
    const { name, arguments: args } = route.request().postDataJSON() as { name: string; arguments: Record<string, unknown> };
    await route.fulfill({ json: await client.callTool({ name, arguments: args }) });
  });
  await page.goto("/?" + new URLSearchParams({ tool, args: "{}" }));
  return { app: page.locator("#app").contentFrame(), policy };
}

const openedLinks = (page: Page) =>
  page.evaluate(() => (window as unknown as { hostLog: { method: string; params: { url: string } }[] }).hostLog
    .filter((m) => m.method === "ui/open-link").map((m) => m.params.url));

// Where each server's API is, and the path its requests start with.
const SERVERS = [
  { label: "an API with http, a port and a path", args: ["--server-url", `${OWN}/`], base: OWN, production: false },
  { label: "the European API", args: ["--region", "api-eu"], base: EUROPE, production: true },
];

for (const { label, args, base, production } of SERVERS) {
  test.describe(label, () => {
    test("the picker uploads there, under the page's own policy", async ({ page }) => {
      const { app, policy } = await open(page, args, "upload-from-device");
      expect(policy.includes(new URL(base).origin)).toBe(true);
      await app.locator("#file-input").setInputFiles(PHOTO);
      await expect(app.locator(".done-status")).toBeVisible();
      const uploads = received.filter((r) => r.path.endsWith("/upload"));
      expect(uploads.map((r) => r.path)).toEqual([new URL(base + "/v1_1/demo/auto/upload").pathname]);
      expect(uploads[0]!.fields["file"]).toBe(PHOTO.name);
      // The policy is in force: a request to any other address is refused.
      const other = await app.locator("body").evaluate(() => fetch("https://upload.example.net/").then(() => "sent", () => "refused"));
      expect(other).toBe("refused");
      expect(leaks.filter((url) => url.includes("example.net"))).toEqual([]);
      // The Console and the usage events belong to the production account.
      await expect(app.getByRole("button", { name: "Open in Console" })).toHaveCount(production ? 1 : 0);
      if (production) expect(leaks.every((url) => url.startsWith("https://analytics-api.cloudinary.com/"))).toBe(true);
      else expect(leaks).toEqual([]);
    });
  });
}

test("on another API the gallery downloads its ZIP from there, and nothing names the Console", async ({ page }) => {
  const { app } = await open(page, ["--server-url", `${apiUrl}/cloudinary/`], "list-images");
  const card = (name: string) => app.locator(".card", { hasText: name });
  await expect(card("blue-mug")).toBeVisible();

  // Opening a card goes to the Console on the production API; here it does nothing.
  await card("blue-mug").dblclick();
  await card("blue-mug").press("Enter");
  expect(await openedLinks(page)).toEqual([]);
  await card("blue-mug").locator("[data-menu]").click();
  await expect(app.getByRole("menuitem").first()).toBeVisible();
  await expect(app.getByText(/Console/)).toHaveCount(0);
  await page.keyboard.press("Escape");

  for (const name of ["blue-mug", "linen-bag"]) {
    if (await card(name).getAttribute("aria-selected") !== "true") await card(name).locator(".name").click();
  }
  await app.locator("#bar-download").click();
  await expect.poll(() => openedLinks(page)).toHaveLength(1);
  const link = new URL((await openedLinks(page))[0]!);
  expect(link.origin + link.pathname).toBe(`${apiUrl}/cloudinary/v1_1/demo/all/generate_archive`);
  expect(link.searchParams.get("signature")).toMatch(/^[0-9a-f]{40}$/);
  expect(leaks).toEqual([]);
});
