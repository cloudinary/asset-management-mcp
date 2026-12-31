/*
 * upload-asset and files on the user's device.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type TestInfo } from "@playwright/test";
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
const PICKER_TOOL = "upload-from-device";

// What the model is told when the server can't read the user's files.
// This package alone signs nothing on a hosted server; tests/unit/upload-routes.test.ts adds the signer of a deployment.
const HOSTED_TEXT = "This server can't read files on the user's device, and this replaces any other advice about them: ask the user for a public link and pass it to upload-asset.";
const OAUTH_TEXT = "With this sign-in the server can't read files on the user's device: ask the user for a public link and pass it to upload-asset.";
const PATH_TEXT = "pass its path to upload-asset: file:// and then the path exactly as it is, not URL-encoded";

// The generated text the server replaces.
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
    const { file = "" } = body as { file?: string };
    // The API refuses a path.
    const refused = /^(?:\/|[a-z]:\\)/i.test(file);
    res.writeHead(refused ? 400 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(refused
      ? { error: { message: `Unsupported source URL: ${file}` } }
      : { asset_id: "a1", public_id: "spring-catalog/red-sneaker", format: "jpg" }));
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

// Each server gets its own cloud name, so a test reads only the requests its own server sent.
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

// Uploads a photo by its path and expects the API to get its content.
async function expectPathUpload(testInfo: TestInfo, options: Options) {
  const photo = testInfo.outputPath("red sneaker 100%25.png");
  const bytes = Buffer.from("not really a png");
  await writeFile(photo, bytes);
  const { client, sent } = await connect(options);
  const { isError, text } = await upload(client, `file://${photo}`);
  expect(isError, text).toBe(false);
  expect(sent().map((r) => r.body.file)).toEqual([`data:application/octet-stream;base64,${bytes.toString("base64")}`]);
}

// Expects every local reference to be refused with a text, and nothing sent.
async function expectRefused(options: Options, refusal: string) {
  const { client, sent } = await connect(options);
  for (const file of LOCAL_REFERENCES) {
    const { isError, text } = await upload(client, file);
    expect(isError, file).toBe(true);
    expect(text, file).toBe(refusal);
  }
  expect(sent()).toEqual([]);
}

// ── A local server with an API key reads the path it is given ──

const APPS_OFF = ["--mcp-apps", "asset-gallery,asset-details"];
for (const [label, options] of [
  ["a chat with views", {}],
  ["a chat without views", { apps: false }],
  ["the upload app off", { args: APPS_OFF }],
  ["--tool upload-asset alone", { args: ["--tool", UPLOAD_TOOL] }],
] as [string, Options][]) {
  test(`local mode, API key, ${label}: a file:// path is read and uploaded`, async ({}, testInfo) => {
    await expectPathUpload(testInfo, options);
  });
}

test("local mode, API key: a path without file:// goes to the API, and its refusal comes back with the right form", async () => {
  const { client, sent } = await connect();
  for (const file of ["/Users/maya/Pictures/red sneaker.png", "C:\\Users\\maya\\Pictures\\red-sneaker.png"]) {
    const { isError, text } = await upload(client, file);
    expect(isError, file).toBe(true);
    expect(text, file).toContain("Unsupported source URL");
    expect(text, file).toContain(`Pass it as file://${file}`);
  }
  expect(sent()).toHaveLength(2);
});

test("dynamic mode: upload-asset through execute_tool reads a file:// path", async ({}, testInfo) => {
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

// ── Where the server can't read the file, it says so and sends nothing ──

for (const [label, options, refusal] of [
  ["local mode, OAuth", { oauth: true }, OAUTH_TEXT],
  ["hosted mode, API key", { hosted: true }, HOSTED_TEXT],
  ["hosted mode, API key, a chat without views", { hosted: true, apps: false }, HOSTED_TEXT],
  ["hosted mode, API key, the upload app off", { hosted: true, args: APPS_OFF }, HOSTED_TEXT],
] as [string, Options, string][]) {
  test(`${label}: a local file reference is refused and nothing is sent`, async () => {
    await expectRefused(options, refusal);
  });
}

test("dynamic mode, OAuth: a local file reference is refused behind execute_tool too", async () => {
  const { client, sent } = await connect({ oauth: true, args: ["--mode", "dynamic"] });
  const result = await client.callTool({
    name: "execute_tool",
    arguments: { name: UPLOAD_TOOL, arguments: { resource_type: "image", upload_request: { file: LOCAL_REFERENCES[0] } } },
  });
  expect(result.isError).toBe(true);
  expect((result.content as TextItem[]).map((c) => c.text)).toEqual([OAUTH_TEXT]);
  expect(sent()).toEqual([]);
});

// ── Every server ──

for (const hosted of [false, true]) {
  const mode = hosted ? "hosted" : "local";

  for (const oauth of [false, true]) {
    const auth = oauth ? "OAuth" : "API key";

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

  for (const [label, args] of [["", []], [", the upload app off", APPS_OFF]] as const) {
    test(`${mode} mode${label}: the instructions, the description and the file field say the same about a local file`, async () => {
      const { client } = await connect({ hosted, args: [...args] });
      const { names, description, fileField } = await listedUploadTool(client);
      const picker = args.length === 0 && !hosted;
      expect(names.includes(PICKER_TOOL)).toBe(picker);

      const instructions = client.getInstructions() ?? "";
      for (const text of [instructions, description]) {
        expect(text).toContain(hosted ? HOSTED_TEXT : PATH_TEXT);
        expect(text.includes(PICKER_TOOL)).toBe(picker);
        expect(text.includes("file://")).toBe(!hosted);
      }
      expect(fileField.includes("file://")).toBe(!hosted);
      expect(fileField).toContain("- The FTP address of an existing file.");

      // The generated lines are gone, and the rest of the text is there.
      expect(description).not.toContain(GENERATED_LOCAL_PATH_LINE);
      expect(fileField).not.toContain(GENERATED_FILE_FIELD_LOCAL_ITEM);
      expect(description).toContain("- FTP addresses\n");

      // A second listing is the same, not rewritten twice.
      expect((await listedUploadTool(client)).description).toBe(description);
    });
  }
}
