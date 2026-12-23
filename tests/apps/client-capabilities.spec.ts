/*
 * What the server does when it knows, or does not know, whether the client
 * can show MCP Apps.
 *
 * A client on protocol 2026-07-28 sends its capabilities with every request,
 * so the hosted server always knows. A 2025-era client declares them once, in
 * initialize, but the hosted server answers each request with a new server,
 * so a tools/call arrives with no capabilities at all: the server cannot tell
 * (clientAppSupport in src/mcp-server/apps/ui-hint.ts). Then upload-asset
 * still refuses a file on the user's computer, which a hosted server can
 * never read, upload-from-computer answers with a text that is true whether
 * or not its view opens, and the note on a list or an asset says what to do in
 * each case.
 *
 * Each test starts the built server: `serve` over HTTP with the variable a
 * hosted deployment sets, or `start` over stdio for local mode. The 2025-era
 * client is the SDK's own (@modelcontextprotocol/sdk 1.x). No client for
 * 2026-07-28 is a dependency of this repo, so those requests are raw JSON-RPC
 * over HTTP, with the headers and the `_meta` envelope that revision
 * requires. A local HTTP server plays the Cloudinary API and records what
 * reaches it, so no account is used and no request leaves the machine.
 */
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const serverBin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../bin/mcp-server.js");

const UI_CAPABILITY = {
  extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
};
const MODERN = "2026-07-28";

// ── The texts the model gets ───────────────────────────────────────
const REFUSAL_KNOWN = "This is a file on the user's computer. "
  + "Call upload-from-computer: it opens a view where the user picks the files, and the view uploads them. "
  + "Do not retry upload-asset with this path.";
const REFUSAL_UNKNOWN = "This is a file on the user's computer, which this server cannot read. "
  + "Call upload-from-computer, and if no file picker view appears, ask the user for a public HTTPS URL of the file. "
  + "Do not retry upload-asset with this path.";
const AFTER_UPLOAD_OFFER = "In the same sentence, name one or two things you can do with the files once they are uploaded, chosen from what this user did or asked for in this conversation, or else transform, tag or share them. ";
const PICKER_IF_SHOWN = "Note for the assistant: nothing has been uploaded yet. "
  + "If a file picker view is shown in the chat, tell the user in one short sentence to choose their files there. "
  + AFTER_UPLOAD_OFFER
  + "The view uploads them itself: do not call upload-asset for them, and do not say that anything was uploaded. ";
const PICKER_UNKNOWN_HOSTED = PICKER_IF_SHOWN
  + "If no view is shown, this client cannot show it, and this server cannot read files on the user's computer: "
  + "ask the user for a public HTTPS URL of the file and pass it to upload-asset.";
const PICKER_UNKNOWN_LOCAL = PICKER_IF_SHOWN
  + "If no view is shown, this client cannot show it: upload the file with upload-asset and pass its path as file:///absolute/path. "
  + "Ask the user for the path if you do not have it.";
const PICKER_OPEN = "Note for the assistant: a file picker is now open in an interactive Cloudinary view in the chat. Nothing has been uploaded yet. "
  + "Tell the user, in one short sentence, to choose or drop their files in that view. "
  + AFTER_UPLOAD_OFFER
  + "The view uploads the files itself: do not call upload-asset for them, and do not say that anything was uploaded.";
const NO_PICKER_HOSTED = "This client cannot show the file picker, and this server cannot read files on the user's computer, so nothing was uploaded. "
  + "Ask the user for a public HTTPS URL of the file and pass it to upload-asset.";
const HINT = /^Note for the assistant \(not part of the data\): the user already sees this result/;
const MAYBE_HINT = /^Note for the assistant \(not part of the data\): if an interactive Cloudinary view in the chat shows this result, .*If no view is shown, present the result as usual\. Then ask one short question/;
const HOSTED_HOOK_ERROR = "this hosted server can't read files on the user's computer";

const LOCAL_REFERENCES = [
  "file:///Users/maya/Desktop/spring-catalog/red-sneaker.png",
  "/Users/maya/Desktop/spring-catalog/red-sneaker.png",
  "red-sneaker.png",
];
const REMOTE_SOURCES = [
  "https://example.com/catalog/red-sneaker.jpg",
  "data:image/png;base64,iVBORw0KGgo=",
];

type ToolResult = { isError?: boolean; content: { type: string; text: string }[]; _meta?: Record<string, unknown> };
type Recorded = { url: string; file?: unknown };

// ── The Cloudinary API stand-in ────────────────────────────────────
const API_REPLY = JSON.stringify({ asset_id: "a1", public_id: "spring-catalog/red-sneaker", format: "jpg", resources: [] });
let api: http.Server;
let apiUrl = "";
const received: Recorded[] = [];
let cloudCount = 0;

// Each test sends its own cloud name, so it reads only its own requests.
function newCloud() {
  const cloud = `demo-${process.pid}-${++cloudCount}`;
  return { cloud, sent: () => received.filter((r) => r.url.startsWith(`/v1_1/${cloud}/`)) };
}

// The environment without the caller's Cloudinary settings, so a real
// account is never used.
function cleanEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !k.startsWith("CLOUDINARY_") && k !== "OAUTH_WRAPPER_ORIGIN") env[k] = v;
  }
  return env;
}

test.beforeAll(async () => {
  api = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body: { file?: unknown } = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { /* not JSON */ }
    received.push({ url: req.url ?? "", file: body.file });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(API_REPLY);
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise((resolve) => api.close(resolve));
});

const uploadArgs = (file: string) => ({ resource_type: "image", upload_request: { file, tags: "spring-catalog" } });
const texts = (result: ToolResult) => result.content.map((c) => c.text);

// ── Hosted server ──────────────────────────────────────────────────
test.describe("Hosted server", () => {
  let hosted: ChildProcess | null = null;
  let hostedUrl = "";
  const clients: Client[] = [];
  let rpcId = 0;

  test.beforeAll(async () => {
    const s = net.createServer();
    await new Promise<void>((resolve) => s.listen(0, "127.0.0.1", resolve));
    const { port } = s.address() as AddressInfo;
    await new Promise((resolve) => s.close(resolve));

    const env = cleanEnv();
    // The variable a hosted deployment sets. Its value is not used here.
    env["OAUTH_WRAPPER_ORIGIN"] = "http://127.0.0.1:9";
    hosted = spawn(process.execPath, [
      serverBin, "serve", "--port", String(port), "--server-url", apiUrl, "--disable-static-auth",
    ], { env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`the hosted server did not start: ${output}`)), 20_000);
      const read = (chunk: Buffer) => {
        output += chunk.toString();
        if (output.includes("server started")) { clearTimeout(timer); resolve(); }
      };
      hosted!.stdout!.on("data", read);
      hosted!.stderr!.on("data", read);
    });
    hostedUrl = `http://127.0.0.1:${port}/mcp`;
  });

  test.afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
  });

  test.afterAll(async () => {
    hosted?.kill();
    hosted = null;
  });

  // How a hosted deployment signs in: an OAuth token in a header. With one,
  // the server's own file:// check (src/hooks/cloudinaryAuthHook.ts) does
  // not run, so only the guard keeps a local path from reaching the API.
  const oauth = (cloud: string) => ({ oauth2: "test-oauth-token", "cloud-name": cloud });
  const apiKey = (cloud: string) => ({ "api-key": "test-key", "api-secret": "test-secret", "cloud-name": cloud });

  // A 2025-era client: initialize, then each request on its own. Whatever it
  // declared in initialize, its tools/call reaches a server that never saw it.
  async function legacyClient(cloud: string, capabilities: object) {
    const client = new Client({ name: "capabilities-test", version: "0.0.1" }, { capabilities });
    clients.push(client);
    const transport = new StreamableHTTPClientTransport(new URL(hostedUrl), {
      requestInit: { headers: oauth(cloud) },
    });
    await client.connect(transport);
    // Served on the 2025 era: no session, no 2026 envelope.
    expect(transport.protocolVersion).not.toBe(MODERN);
    return {
      call: async (name: string, args: object) => await client.callTool({ name, arguments: args as Record<string, unknown> }) as ToolResult,
    };
  }

  // A 2026-07-28 request, by hand: the standard headers and the `_meta`
  // envelope with the client's capabilities.
  async function modernCall(
    headers: Record<string, string>,
    capabilities: object,
    name: string,
    args: object,
  ): Promise<ToolResult> {
    const response = await fetch(hostedUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": MODERN,
        "mcp-method": "tools/call",
        "mcp-name": name,
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcId,
        method: "tools/call",
        params: {
          name,
          arguments: args,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": MODERN,
            "io.modelcontextprotocol/clientCapabilities": capabilities,
            "io.modelcontextprotocol/clientInfo": { name: "capabilities-test", version: "0.0.1" },
          },
        },
      }),
    });
    const raw = await response.text();
    expect(response.status, raw).toBe(200);
    // One JSON body, or an event stream whose last message is the answer.
    const json = (response.headers.get("content-type") ?? "").includes("text/event-stream")
      ? raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).pop() ?? ""
      : raw;
    const message = JSON.parse(json) as { result?: ToolResult; error?: unknown };
    expect(message.error, json).toBeUndefined();
    const result = message.result!;
    // Served on the 2026 era: its results name the server in _meta.
    expect(result._meta?.["io.modelcontextprotocol/serverInfo"], name).toBeTruthy();
    return result;
  }

  test.describe("a 2025-era client: its capabilities are unknown", () => {
    for (const [label, capabilities] of [["MCP Apps", UI_CAPABILITY], ["no MCP Apps", {}]] as const) {
      test(`declared ${label} in initialize: a local file reference is refused with the text for both kinds of client, and nothing reaches the API`, async () => {
        const { cloud, sent } = newCloud();
        const { call } = await legacyClient(cloud, capabilities);
        for (const file of LOCAL_REFERENCES) {
          const result = await call("upload-asset", uploadArgs(file));
          expect(result.isError, file).toBe(true);
          expect(texts(result), file).toEqual([REFUSAL_UNKNOWN]);
        }
        expect(sent()).toEqual([]);
      });
    }

    test("an HTTPS URL and a data URI still go through", async () => {
      const { cloud, sent } = newCloud();
      const { call } = await legacyClient(cloud, UI_CAPABILITY);
      for (const file of REMOTE_SOURCES) {
        const result = await call("upload-asset", uploadArgs(file));
        expect(result.isError === true, `${file}: ${texts(result)}`).toBe(false);
      }
      expect(sent().map((r) => r.file)).toEqual(REMOTE_SOURCES);
    });

    test("upload-from-computer says what to do with a view and without one, and claims no open picker", async () => {
      const { cloud } = newCloud();
      const { call } = await legacyClient(cloud, UI_CAPABILITY);
      const result = await call("upload-from-computer", { asset_folder: "spring-catalog" });
      expect(result.isError === true).toBe(false);
      expect(texts(result)).toEqual([PICKER_UNKNOWN_HOSTED]);
      expect(texts(result)[0]).not.toContain("is now open");
      expect(texts(result)[0]).not.toContain("file://");
    });

    test("list-images gets the note for both kinds of client, and it claims no open view", async () => {
      const { cloud } = newCloud();
      const { call } = await legacyClient(cloud, UI_CAPABILITY);
      const result = await call("list-images", {});
      expect(result.isError === true).toBe(false);
      expect(result.content).toHaveLength(2);
      expect(texts(result)[0]).toBe(API_REPLY);
      expect(texts(result)[1]).toMatch(MAYBE_HINT);
      expect(texts(result)[1]).not.toContain("already sees");
    });
  });

  test("a 2026-07-28 client that declares MCP Apps: picker open, today's refusal, and the note", async () => {
    const { cloud, sent } = newCloud();
    const call = (name: string, args: object) => modernCall(oauth(cloud), UI_CAPABILITY, name, args);

    expect(texts(await call("upload-from-computer", {}))).toEqual([PICKER_OPEN]);

    for (const file of LOCAL_REFERENCES) {
      const result = await call("upload-asset", uploadArgs(file));
      expect(result.isError, file).toBe(true);
      expect(texts(result), file).toEqual([REFUSAL_KNOWN]);
    }
    expect(sent()).toEqual([]);

    const upload = await call("upload-asset", uploadArgs(REMOTE_SOURCES[0]!));
    expect(upload.isError === true).toBe(false);
    expect(sent().map((r) => r.file)).toEqual([REMOTE_SOURCES[0]]);

    const list = await call("list-images", {});
    expect(list.content).toHaveLength(2);
    expect(list.content[0]!.text).toBe(API_REPLY);
    expect(list.content[1]!.text).toMatch(HINT);
  });

  test("a 2026-07-28 client without MCP Apps: no picker, no note, and the guard lets a local path through to today's handling", async () => {
    const { cloud, sent } = newCloud();
    const call = (name: string, args: object, headers = oauth(cloud)) => modernCall(headers, {}, name, args);

    expect(texts(await call("upload-from-computer", {}))).toEqual([NO_PICKER_HOSTED]);
    expect(texts(await call("list-images", {}))).toEqual([API_REPLY]);

    // As before this change: with an API key the server's own check answers
    // a file:// path, and nothing is sent.
    const result = await call("upload-asset", uploadArgs(LOCAL_REFERENCES[0]!), apiKey(cloud));
    expect(result.isError).toBe(true);
    expect(texts(result).join("\n")).toContain(HOSTED_HOOK_ERROR);
    expect(texts(result).join("\n")).not.toContain("This is a file on the user's computer");
    expect(sent().filter((r) => r.url.includes("/upload"))).toEqual([]);
  });
});

// ── Local mode, before initialize ──────────────────────────────────
// Over stdio a request sent before initialize has no capabilities either.
// A local server can read the file, so upload-asset is left as it is.
test("local mode, a request before initialize: upload-from-computer gives the local text for both kinds of client, and upload-asset reads a file:// path", async ({}, testInfo) => {
  const photo = testInfo.outputPath("red-sneaker.png");
  const bytes = Buffer.from("not really a png");
  await writeFile(photo, bytes);
  const { cloud, sent } = newCloud();

  const server = spawn(process.execPath, [
    serverBin, "start", "--server-url", apiUrl, "--cloud-name", cloud, "--api-key", "test-key", "--api-secret", "test-secret",
  ], { env: cleanEnv(), stdio: ["pipe", "pipe", "inherit"] });
  try {
    const answers = new Map<number, (result: ToolResult) => void>();
    let buffer = "";
    server.stdout!.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        let message: { id?: number; result?: ToolResult; error?: unknown };
        try { message = JSON.parse(line); } catch { continue; }
        if (message.id === undefined) continue;
        expect(message.error, line).toBeUndefined();
        answers.get(message.id)?.(message.result!);
      }
    });
    let id = 0;
    const call = (name: string, args: object) => new Promise<ToolResult>((resolve) => {
      answers.set(++id, resolve);
      server.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }) + "\n");
    });

    expect(texts(await call("upload-from-computer", {}))).toEqual([PICKER_UNKNOWN_LOCAL]);
    const upload = await call("upload-asset", uploadArgs(`file://${photo}`));
    expect(upload.isError === true, texts(upload).join("\n")).toBe(false);
    expect(sent().map((r) => r.file)).toEqual([`data:application/octet-stream;base64,${bytes.toString("base64")}`]);
    const list = texts(await call("list-images", {}));
    expect(list).toHaveLength(2);
    expect(list[0]).toBe(API_REPLY);
    expect(list[1]).toMatch(MAYBE_HINT);
  } finally {
    server.kill();
  }
});
