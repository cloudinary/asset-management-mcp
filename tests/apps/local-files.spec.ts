/*
 * upload-asset and files on the user's computer.
 *
 * When the server lists upload-from-computer, a file on the user's computer
 * goes through it: upload-asset's description and its `file` field stop
 * offering local paths, and a client that shows MCP Apps gets a refusal for
 * a local file reference, before any request is sent, in local and hosted
 * mode, with an API key or OAuth. Without upload-from-computer nothing
 * changes (src/mcp-server/apps/local-file-guard.ts).
 *
 * No browser here: each test starts the built server over stdio. A local
 * HTTP server plays the Cloudinary API and records what reaches it, so no
 * account is used and no request leaves the machine.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const serverBin = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../bin/mcp-server.js",
);

const UI_CAPABILITY = {
  extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
};
const UPLOAD_TOOL = "upload-asset";
const PICKER_TOOL = "upload-from-computer";

const REFUSAL = "This is a file on the user's computer. "
  + "Call upload-from-computer: it opens a view where the user picks the files, and the view uploads them. "
  + "Do not retry upload-asset with this path.";
const HOSTED_HOOK_ERROR = "this hosted server can't read files on the user's computer";

// The generated text the server rewrites. If a regenerated tool stops
// containing these, the rewrite no longer matches and these tests fail.
const GENERATED_LOCAL_PATH_LINE =
  "- Local file paths (SDKs/MCP server only). For MCP server path MUST start with file://";
const GENERATED_FILE_FIELD_LOCAL_ITEM = "- Local file path starting with file://.";

const LOCAL_REFERENCES = [
  "file:///Users/maya/Desktop/mcp-upload-test/red-sneaker.png",
  "FILE:///tmp/red-sneaker.png",
  "/Users/maya/Desktop/mcp-upload-test/red-sneaker.png",
  "~/Desktop/red-sneaker.png",
  "red-sneaker.png",
  "./photos/red-sneaker.png",
  "C:\\Users\\maya\\Pictures\\red-sneaker.png",
];

const REMOTE_SOURCES = [
  "https://example.com/catalog/red-sneaker.jpg",
  "http://example.com/catalog/red-sneaker.jpg",
  "s3://spring-catalog/red-sneaker.jpg",
  "gs://spring-catalog/red-sneaker.jpg",
  "ftp://ftp.example.com/catalog/red-sneaker.jpg",
  "data:image/png;base64,iVBORw0KGgo=",
];

type Recorded = { url: string; authorization: string; body: { file?: string } };
type TextItem = { type: string; text: string };

let api: http.Server;
let apiUrl = "";
const received: Recorded[] = [];
const clients: Client[] = [];
let cloudCount = 0;

test.beforeAll(async () => {
  api = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { /* not JSON */ }
    received.push({ url: req.url ?? "", authorization: String(req.headers.authorization ?? ""), body });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ asset_id: "a1", public_id: "spring-catalog/red-sneaker", format: "jpg" }));
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});

test.afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

test.afterAll(async () => {
  await new Promise((resolve) => api.close(resolve));
});

type Options = {
  hosted?: boolean;
  oauth?: boolean;
  apps?: boolean;
  args?: string[];
};

// Each server gets its own cloud name, so a test reads only the requests its
// own server sent.
async function connect(opts: Options = {}) {
  const cloud = `demo-${process.pid}-${++cloudCount}`;
  // Drop the caller's Cloudinary settings so a real account is never used.
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !k.startsWith("CLOUDINARY_") && k !== "OAUTH_WRAPPER_ORIGIN") env[k] = v;
  }
  // The variable a hosted deployment sets. Its value is not used here.
  if (opts.hosted) env["OAUTH_WRAPPER_ORIGIN"] = "http://127.0.0.1:9";
  const capabilities = opts.apps === false ? {} : UI_CAPABILITY;
  const client = new Client({ name: "local-files-test", version: "0.0.1" }, { capabilities });
  clients.push(client);
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [
      serverBin, "start",
      "--server-url", apiUrl,
      "--cloud-name", cloud,
      ...(opts.oauth ? ["--oauth2", "test-token"] : ["--api-key", "test-key", "--api-secret", "test-secret"]),
      ...(opts.args ?? []),
    ],
    env,
    stderr: "inherit",
  }));
  return {
    client,
    sent: () => received.filter((r) => r.url.startsWith(`/v1_1/${cloud}/`)),
  };
}

async function upload(client: Client, file: string) {
  const result = await client.callTool({
    name: UPLOAD_TOOL,
    arguments: { resource_type: "image", upload_request: { file, tags: "spring-catalog" } },
  });
  const content = result.content as TextItem[];
  return { isError: result.isError === true, text: content.map((c) => c.text).join("\n") };
}

async function listedUploadTool(client: Client) {
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === UPLOAD_TOOL);
  expect(tool, "upload-asset is listed").toBeTruthy();
  const properties = tool!.inputSchema.properties as Record<string, { properties: Record<string, { description: string }> }>;
  return {
    names: tools.map((t) => t.name),
    description: tool!.description ?? "",
    fileField: properties["upload_request"]!.properties["file"]!.description,
  };
}

test("the generated upload-asset texts still hold the lines the server rewrites", async () => {
  // Upload app off: the tool is listed exactly as generated.
  const { client } = await connect({ args: ["--mcp-apps", "none"] });
  const { names, description, fileField } = await listedUploadTool(client);
  expect(names).not.toContain(PICKER_TOOL);
  expect(description).toContain(GENERATED_LOCAL_PATH_LINE + "\n");
  expect(description).toContain("- FTP addresses\n");
  expect(fileField).toContain(GENERATED_FILE_FIELD_LOCAL_ITEM + "\n");
});

for (const hosted of [false, true]) {
  const mode = hosted ? "hosted" : "local";

  test(`${mode} mode: upload-asset's description and file field send a local file to upload-from-computer`, async () => {
    const { client: plain } = await connect({ hosted, args: ["--mcp-apps", "none"] });
    const generated = await listedUploadTool(plain);
    const { client } = await connect({ hosted });
    const { names, description, fileField } = await listedUploadTool(client);
    expect(names).toContain(PICKER_TOOL);

    for (const [label, text] of [["description", description], ["file field", fileField]] as const) {
      expect(text, label).not.toContain("file://");
      expect(text, label).not.toMatch(/local file path/i);
      expect(text, label).toContain(`For a file on the user's computer, call ${PICKER_TOOL}`);
    }

    // Every other line is still there, in the same order. The reply guidance
    // is left out: it is worded for a server with the view or without it.
    const keep = (text: string, drop: string) => text.split("\n")
      .filter((l) => l !== drop && l !== "" && !l.startsWith("Replying to the user:"));
    const rest = (text: string, lines: string[]) => {
      let at = 0;
      for (const line of lines) {
        at = text.indexOf(line, at);
        if (at < 0) return line;
        at += line.length;
      }
      return null;
    };
    expect(rest(description, keep(generated.description, GENERATED_LOCAL_PATH_LINE)), "missing line").toBeNull();
    expect(rest(fileField, keep(generated.fileField, GENERATED_FILE_FIELD_LOCAL_ITEM)), "missing line").toBeNull();

    // A second listing is the same, not rewritten twice.
    expect((await listedUploadTool(client)).description).toBe(description);
  });

  for (const oauth of [false, true]) {
    const auth = oauth ? "OAuth" : "API key";

    test(`${mode} mode, ${auth}: a local file reference is refused and nothing is sent`, async () => {
      const { client, sent } = await connect({ hosted, oauth });
      for (const file of LOCAL_REFERENCES) {
        const { isError, text } = await upload(client, file);
        expect(isError, file).toBe(true);
        expect(text, file).toBe(REFUSAL);
      }
      expect(sent()).toEqual([]);
    });

    test(`${mode} mode, ${auth}: remote sources and data URIs go through unchanged`, async () => {
      const { client, sent } = await connect({ hosted, oauth });
      for (const file of REMOTE_SOURCES) {
        const { isError, text } = await upload(client, file);
        expect(isError, `${file}: ${text}`).toBe(false);
      }
      const files = sent().map((r) => r.body.file);
      expect(files).toEqual(REMOTE_SOURCES);
      for (const r of sent()) expect(r.authorization).toMatch(oauth ? /^Bearer / : /^Basic /);
    });
  }

  test(`${mode} mode: the instructions send a local file to upload-from-computer`, async () => {
    const { client } = await connect({ hosted });
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toContain(`For a file on the user's computer, always call ${PICKER_TOOL}`);
    expect(instructions).not.toContain("file://");
  });
}

// ── Where the picker cannot open, nothing changes ──

test("local mode, a client without MCP Apps: a file:// path is read and uploaded, as upload-from-computer tells it", async ({}, testInfo) => {
  const photo = testInfo.outputPath("red-sneaker.png");
  const bytes = Buffer.from("not really a png");
  await writeFile(photo, bytes);
  const { client, sent } = await connect({ apps: false });
  const { isError, text } = await upload(client, `file://${photo}`);
  expect(isError, text).toBe(false);
  expect(sent().map((r) => r.body.file)).toEqual([`data:application/octet-stream;base64,${bytes.toString("base64")}`]);
});

test("hosted mode, a client without MCP Apps: a file:// path gets the hosted server's error, naming no tool", async () => {
  const { client, sent } = await connect({ hosted: true, apps: false });
  const { isError, text } = await upload(client, "file:///Users/maya/Desktop/red-sneaker.png");
  expect(isError).toBe(true);
  expect(text).toContain(HOSTED_HOOK_ERROR);
  expect(text).not.toContain(PICKER_TOOL);
  expect(sent()).toEqual([]);
});

test.describe("Upload app off", () => {
  const appsOff = ["--mcp-apps", "asset-gallery,asset-details"];

  test("local mode: upload-asset reads a file:// path as before, and a bare path goes to the API as before", async ({}, testInfo) => {
    const photo = testInfo.outputPath("red-sneaker.png");
    const bytes = Buffer.from("still not a png");
    await writeFile(photo, bytes);
    const { client, sent } = await connect({ args: appsOff });
    expect((await upload(client, `file://${photo}`)).isError).toBe(false);
    expect((await upload(client, "red-sneaker.png")).isError).toBe(false);
    expect(sent().map((r) => r.body.file)).toEqual([
      `data:application/octet-stream;base64,${bytes.toString("base64")}`,
      "red-sneaker.png",
    ]);
  });

  test("hosted mode: a file:// path gets the hosted server's error", async () => {
    const { client, sent } = await connect({ hosted: true, args: appsOff });
    const { isError, text } = await upload(client, "file:///Users/maya/Desktop/red-sneaker.png");
    expect(isError).toBe(true);
    expect(text).toContain(HOSTED_HOOK_ERROR);
    expect(sent()).toEqual([]);
  });

  for (const hosted of [false, true]) {
    const mode = hosted ? "hosted" : "local";
    test(`${mode} mode: the instructions don't name upload-from-computer`, async () => {
      const { client } = await connect({ hosted, args: appsOff });
      const instructions = client.getInstructions() ?? "";
      expect(instructions).not.toContain(PICKER_TOOL);
      if (hosted) {
        expect(instructions).toContain("This server cannot read files on the user's computer");
        expect(instructions).not.toContain("file://");
      } else {
        expect(instructions).toContain("For a local file, pass its path as file:///absolute/path.");
      }
    });
  }
});

test("--tool without upload-from-computer: upload-asset keeps its generated texts and reads a file:// path", async ({}, testInfo) => {
  const photo = testInfo.outputPath("red-sneaker.png");
  const bytes = Buffer.from("a png in name only");
  await writeFile(photo, bytes);
  const { client, sent } = await connect({ args: ["--tool", UPLOAD_TOOL] });
  const { names, description } = await listedUploadTool(client);
  expect(names).toEqual([UPLOAD_TOOL]);
  expect(description).toContain(GENERATED_LOCAL_PATH_LINE);
  expect(client.getInstructions() ?? "").not.toContain(PICKER_TOOL);
  expect((await upload(client, `file://${photo}`)).isError).toBe(false);
  expect(sent().map((r) => r.body.file)).toEqual([`data:application/octet-stream;base64,${bytes.toString("base64")}`]);
});

test("dynamic mode: execute_tool opens no view, so upload-asset reads a file:// path", async ({}, testInfo) => {
  const photo = testInfo.outputPath("red-sneaker.png");
  const bytes = Buffer.from("png-ish");
  await writeFile(photo, bytes);
  const { client, sent } = await connect({ args: ["--mode", "dynamic"] });
  const result = await client.callTool({
    name: "execute_tool",
    arguments: { name: UPLOAD_TOOL, arguments: { resource_type: "image", upload_request: { file: `file://${photo}` } } },
  });
  expect(result.isError === true, JSON.stringify(result.content)).toBe(false);
  expect(sent().map((r) => r.body.file)).toEqual([`data:application/octet-stream;base64,${bytes.toString("base64")}`]);
});
