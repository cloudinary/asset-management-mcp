/*
 * What the server does when it knows, or does not know, whether the client can show MCP Apps.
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
const ONLY_THESE = "Upload only a file the user named or one you made.";
// This package alone signs nothing on a hosted server, so the picker can't upload there; tests/unit/upload-routes.test.ts adds the signer of a deployment.
const REFUSAL = "This server can't read files on the user's device, and this replaces any other advice about them: ask the user for a public link and pass it to upload-asset.";
const NO_SIGNING = "The file picker can't upload on this connection, so nothing was uploaded. " + REFUSAL;
const PICKER_IF_SHOWN = "Nothing has been uploaded yet. "
  + "If a file picker is shown in the chat, it uploads the files the user chooses there by itself. If none is shown, upload the file another way. ";
const PICKER_UNKNOWN_LOCAL = PICKER_IF_SHOWN
  + "For a file on the user's device, pass its path to upload-asset: file:// and then the path exactly as it is, not URL-encoded, "
  + "such as file:///Users/maya/my photo.png or file://C:\\Users\\maya\\photo.png. "
  + `If you don't have the path, ask the user for it. ${ONLY_THESE}`;
const NO_PICKER_HOSTED = "This client can't show the file picker, so nothing was uploaded. " + REFUSAL;
const HINT = "The user sees this result in an interactive Cloudinary view in the chat.";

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

// The environment without the caller's Cloudinary settings, so a real account is never used.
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

  // How a hosted deployment signs in: an OAuth token in a header.
  const oauth = (cloud: string) => ({ oauth2: "test-oauth-token", "cloud-name": cloud });
  const apiKey = (cloud: string) => ({ "api-key": "test-key", "api-secret": "test-secret", "cloud-name": cloud });

  // An older client: initialize, then each request on its own.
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

  // A 2026-07-28 request, by hand: the standard headers and the `_meta` envelope with the client's capabilities.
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

  test.describe("an older client: its capabilities are unknown", () => {
    for (const [label, capabilities] of [["MCP Apps", UI_CAPABILITY], ["no MCP Apps", {}]] as const) {
      test(`declared ${label} in initialize: a local file reference is refused with every way that is left, and nothing reaches the API`, async () => {
        const { cloud, sent } = newCloud();
        const { call } = await legacyClient(cloud, capabilities);
        for (const file of LOCAL_REFERENCES) {
          const result = await call("upload-asset", uploadArgs(file));
          expect(result.isError, file).toBe(true);
          expect(texts(result), file).toEqual([REFUSAL]);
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

    test("upload-from-device, which nothing signs for here, says that it can't upload and names what works", async () => {
      const { cloud } = newCloud();
      const { call } = await legacyClient(cloud, UI_CAPABILITY);
      const result = await call("upload-from-device", { asset_folder: "spring-catalog" });
      expect(result.isError).toBe(true);
      expect(texts(result)).toEqual([NO_SIGNING]);
    });

    test("list-images gets the data alone, without the note", async () => {
      const { cloud } = newCloud();
      const { call } = await legacyClient(cloud, UI_CAPABILITY);
      const result = await call("list-images", {});
      expect(result.isError === true).toBe(false);
      expect(texts(result)).toEqual([API_REPLY]);
    });
  });

  test("a 2026-07-28 client that declares MCP Apps: a local path refused, and the note", async () => {
    const { cloud, sent } = newCloud();
    const call = (name: string, args: object) => modernCall(oauth(cloud), UI_CAPABILITY, name, args);

    expect(texts(await call("upload-from-device", {}))).toEqual([NO_SIGNING]);

    for (const file of LOCAL_REFERENCES) {
      const result = await call("upload-asset", uploadArgs(file));
      expect(result.isError, file).toBe(true);
      expect(texts(result), file).toEqual([REFUSAL]);
    }
    expect(sent()).toEqual([]);

    const upload = await call("upload-asset", uploadArgs(REMOTE_SOURCES[0]!));
    expect(upload.isError === true).toBe(false);
    expect(sent().map((r) => r.file)).toEqual([REMOTE_SOURCES[0]]);

    const list = await call("list-images", {});
    expect(list.content).toHaveLength(2);
    expect(list.content[0]!.text).toBe(API_REPLY);
    expect(list.content[1]!.text).toBe(HINT);
  });

  test("a 2026-07-28 client without MCP Apps: no picker, no note, and a local path refused without naming the picker", async () => {
    const { cloud, sent } = newCloud();
    const call = (name: string, args: object, headers = oauth(cloud)) => modernCall(headers, {}, name, args);

    expect(texts(await call("upload-from-device", {}))).toEqual([NO_PICKER_HOSTED]);
    expect(texts(await call("list-images", {}))).toEqual([API_REPLY]);

    for (const headers of [oauth(cloud), apiKey(cloud)]) {
      const result = await call("upload-asset", uploadArgs(LOCAL_REFERENCES[0]!), headers);
      expect(result.isError).toBe(true);
      expect(texts(result)).toEqual([REFUSAL]);
    }
    expect(sent().filter((r) => r.url.includes("/upload"))).toEqual([]);
  });
});

// ── Local mode, before initialize ──────────────────────────────────
// Over stdio a request sent before initialize has no capabilities either.
test("local mode, a request before initialize: upload-from-device gives the local text for both kinds of client, and upload-asset reads a file:// path", async ({}, testInfo) => {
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

    expect(texts(await call("upload-from-device", {}))).toEqual([PICKER_UNKNOWN_LOCAL]);
    const upload = await call("upload-asset", uploadArgs(`file://${photo}`));
    expect(upload.isError === true, texts(upload).join("\n")).toBe(false);
    expect(sent().map((r) => r.file)).toEqual([`data:application/octet-stream;base64,${bytes.toString("base64")}`]);
    expect(texts(await call("list-images", {}))).toEqual([API_REPLY]);
  } finally {
    server.kill();
  }
});
