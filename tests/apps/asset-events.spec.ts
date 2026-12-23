/*
 * MCP Events: the asset.uploaded event (src/mcp-server/asset-events.ts).
 *
 * Each test starts the built server, over stdio or as a hosted server over
 * HTTP, and sends the raw requests of protocol 2026-07-28. A local HTTP server
 * plays the Cloudinary Search API, so no account is used and no request leaves
 * the machine.
 */
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";

const serverBin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../bin/mcp-server.js");
const MODERN = "2026-07-28";
const EVENTS = "io.modelcontextprotocol/events";
const EVENT = "asset.uploaded";

type Asset = { asset_id: string; public_id: string; uploaded_at: string; resource_type?: string; format?: string };
type Search = { expression: string; max_results: number };
type Answer = { result?: Record<string, any>; error?: { code: number; message: string } };
type Send = (method: string, params?: object) => Promise<Answer>;

let api: http.Server;
let apiUrl = "";
let assets: Asset[] = [];
let searches: Search[] = [];
let apiStatus = 200;
let stop: (() => void)[] = [];

const at = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
const asset = (id: string, msAgo = 0): Asset => ({
  asset_id: id, public_id: `spring-catalog/${id}`, uploaded_at: at(msAgo), resource_type: "image", format: "jpg",
});

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  api = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const search = JSON.parse(raw || "{}") as Search;
    searches.push(search);
    const from = Date.parse(/uploaded_at>="([^"]+)"/.exec(search.expression ?? "")?.[1] ?? "");
    const resources = assets.filter((a) => Date.parse(a.uploaded_at) >= from)
      .sort((a, b) => Date.parse(a.uploaded_at) - Date.parse(b.uploaded_at)).slice(0, search.max_results);
    res.writeHead(apiStatus, { "content-type": "application/json" });
    res.end(JSON.stringify(apiStatus === 200 ? { total_count: resources.length, resources } : { error: { message: "secret detail" } }));
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});
test.beforeEach(() => { assets = []; searches = []; apiStatus = 200; });
test.afterEach(() => { stop.splice(0).forEach((f) => f()); });
test.afterAll(async () => { await new Promise((resolve) => api.close(resolve)); });

function cleanEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !k.startsWith("CLOUDINARY_") && k !== "OAUTH_WRAPPER_ORIGIN") env[k] = v;
  }
  return env;
}

const envelope = (params: object) => ({
  ...params,
  _meta: {
    "io.modelcontextprotocol/protocolVersion": MODERN,
    "io.modelcontextprotocol/clientCapabilities": { extensions: { [EVENTS]: {} } },
    "io.modelcontextprotocol/clientInfo": { name: "events-test", version: "0.0.1" },
  },
});

function local(extraArgs: string[] = []): Send {
  const server: ChildProcess = spawn(process.execPath, [
    serverBin, "start", "--server-url", apiUrl, "--cloud-name", "demo", "--api-key", "test-key", "--api-secret", "test-secret", ...extraArgs,
  ], { env: cleanEnv(), stdio: ["pipe", "pipe", "inherit"] });
  stop.push(() => server.kill());
  const waiting = new Map<number, (a: Answer) => void>();
  let buffer = "";
  server.stdout!.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const message = JSON.parse(buffer.slice(0, end)) as Answer & { id?: number };
      buffer = buffer.slice(end + 1);
      if (message.id !== undefined) waiting.get(message.id)?.(message);
    }
  });
  let id = 0;
  return (method, params = {}) => new Promise((resolve) => {
    waiting.set(++id, resolve);
    server.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, params: envelope(params) }) + "\n");
  });
}

async function hosted(): Promise<Send> {
  const s = net.createServer();
  await new Promise<void>((resolve) => s.listen(0, "127.0.0.1", resolve));
  const { port } = s.address() as AddressInfo;
  await new Promise((resolve) => s.close(resolve));
  const server = spawn(process.execPath, [
    serverBin, "serve", "--port", String(port), "--server-url", apiUrl, "--disable-static-auth",
  ], { env: { ...cleanEnv(), OAUTH_WRAPPER_ORIGIN: "http://127.0.0.1:9" }, stdio: ["ignore", "pipe", "pipe"] });
  stop.push(() => server.kill());
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("the hosted server did not start")), 20_000);
    const read = (chunk: Buffer) => { if (chunk.toString().includes("server started")) { clearTimeout(timer); resolve(); } };
    server.stdout!.on("data", read);
    server.stderr!.on("data", read);
  });
  let id = 0;
  return async (method, params = {}) => {
    const name = (params as { name?: string }).name;
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json", accept: "application/json, text/event-stream",
        "mcp-protocol-version": MODERN, "mcp-method": method, ...(name ? { "mcp-name": name } : {}),
        oauth2: "test-oauth-token", "cloud-name": "demo",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: envelope(params) }),
    });
    const raw = await response.text();
    return JSON.parse((response.headers.get("content-type") ?? "").includes("event-stream")
      ? raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).pop()! : raw) as Answer;
  };
}

const poll = async (send: Send, params: object = {}) => {
  const answer = await send("events/poll", { name: EVENT, ...params });
  expect(answer.error).toBeUndefined();
  return answer.result!;
};
const ids = (result: Record<string, any>) => result["events"].map((e: any) => e.data.asset_id);

for (const [mode, connect] of [["local", async () => local()], ["hosted", hosted]] as const) {
  test(`${mode} mode: an upload after the subscription arrives once, as an event`, async () => {
    const send = await connect();
    const discovered = await send("server/discover");
    expect(discovered.result!["capabilities"].extensions[EVENTS]).toEqual({});
    const listed = (await send("events/list")).result!["events"];
    expect(listed.map((e: any) => [e.name, e.delivery])).toEqual([[EVENT, ["poll"]]]);

    assets = [asset("before", 5000)];
    const first = await poll(send, { cursor: null });
    expect(first).toMatchObject({ events: [], truncated: false, hasMore: false, nextPollMs: 20000 });

    assets.push(asset("red-sneaker"));
    const second = await poll(send, { cursor: first["cursor"] });
    expect(second["events"]).toEqual([{
      eventId: expect.any(String), name: EVENT, timestamp: assets[1]!.uploaded_at,
      data: { asset_id: "red-sneaker", public_id: "spring-catalog/red-sneaker", resource_type: "image", format: "jpg" },
    }]);
    const third = await poll(send, { cursor: second["cursor"] });
    expect(third["events"]).toEqual([]);
  });
}

test("an asset that search lists late still arrives, and an overwrite is a new event", async () => {
  const send = local();
  const { cursor } = await poll(send);
  const early = asset("listed-late");
  assets = [asset("listed-first")];
  const second = await poll(send, { cursor });
  expect(ids(second)).toEqual(["listed-first"]);
  assets.push(early);
  const third = await poll(send, { cursor: second["cursor"] });
  expect(ids(third)).toEqual(["listed-late"]);
  assets.push(asset("listed-first"));
  assets[2]!.uploaded_at = new Date(Date.now() + 1).toISOString();
  expect(ids(await poll(send, { cursor: third["cursor"] }))).toEqual(["listed-first"]);
});

test("maxEvents pages through a batch, with nothing lost or repeated", async () => {
  const send = local();
  let { cursor } = await poll(send);
  const same = new Date().toISOString();
  assets = Array.from({ length: 7 }, (_, i) => ({ ...asset(`photo-${i}`), uploaded_at: same }));
  const got: string[] = [];
  const more: boolean[] = [];
  for (let i = 0; i < 3; i++) {
    const page = await poll(send, { cursor, maxEvents: 3 });
    got.push(...ids(page));
    more.push(page["hasMore"]);
    cursor = page["cursor"];
  }
  expect(got.sort()).toEqual(assets.map((a) => a.asset_id));
  expect(more).toEqual([true, true, false]);
});

test("a cursor older than maxAgeMs says events were skipped; an ordinary one does not", async () => {
  const send = local();
  const { cursor } = await poll(send);
  expect((await poll(send, { cursor, maxAgeMs: 30_000 }))["truncated"]).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect((await poll(send, { cursor, maxAgeMs: 1 }))["truncated"]).toBe(true);
});

test("the filters reach search in quotes and cannot add terms to it", async () => {
  const send = local();
  await poll(send, { arguments: { asset_folder: 'a" OR tags="x', tag: "summer" } });
  expect(searches[0]!.expression).toMatch(/^uploaded_at>="[^"]+" AND asset_folder="a\\" OR tags=\\"x" AND tags="summer"$/);
});

test("errors: unknown event, bad arguments, bad cursor, no access; the API's own message stays out", async () => {
  const send = local();
  const code = async (params: object) => (await send("events/poll", params)).error?.code;
  expect(await code({ name: "asset.deleted" })).toBe(-32023);
  expect(await code({ name: EVENT, arguments: { folder: "x" } })).toBe(-32602);
  expect(await code({ name: EVENT, cursor: "nonsense" })).toBe(-32602);
  expect(searches).toEqual([]);
  apiStatus = 401;
  const refused = await send("events/poll", { name: EVENT });
  expect(refused.error?.code).toBe(-32024);
  expect(JSON.stringify(refused)).not.toContain("secret detail");
});

test("without search-assets the server offers no events", async () => {
  const send = local(["--tool", "list-images"]);
  expect((await send("server/discover")).result!["capabilities"].extensions?.[EVENTS]).toBeUndefined();
  expect((await send("events/list")).error?.code).toBe(-32601);
});
