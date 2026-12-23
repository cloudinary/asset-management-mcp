/*
 * The note that tells the model an app already shows a tool result, and asks
 * it to offer a next step.
 *
 * No browser here: each test starts the built server over stdio, as a client
 * that either declares MCP Apps support or does not, and calls a tool. A local
 * HTTP server plays the Cloudinary API, so no account is used and no request
 * leaves the machine.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const serverBin = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../bin/mcp-server.js",
);

const API_REPLY = JSON.stringify({
  resources: [{ asset_id: "a1", public_id: "shoes/red-sneaker", format: "jpg" }],
});
const MISSING_ASSET = "missing-asset";
const API_ERROR = JSON.stringify({ error: { message: "Resource not found" } });
const UI_CAPABILITY = {
  extensions: {
    "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] },
  },
};
const HINT = /^Note for the assistant .*already sees this result in an interactive Cloudinary view/;

const FOLLOW_THE_USER = "Choose them from what this user did or asked for earlier in this conversation";
const PICK_MEDIA = "offer to pick one or more of these to transform, tag or share.";
const ONE_ASSET = "offer to transform this asset (images and videos only), tag it or share its link.";

type TextItem = { type: string; text: string };

let api: http.Server;
let apiUrl = "";
const clients: Client[] = [];

test.beforeAll(async () => {
  api = http.createServer((req, res) => {
    // One asset ID stands for a failed call.
    const failed = (req.url ?? "").includes(MISSING_ASSET);
    res.writeHead(failed ? 404 : 200, { "content-type": "application/json" });
    res.end(failed ? API_ERROR : API_REPLY);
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

async function connect(capabilities: object, extraArgs: string[] = []) {
  // Drop the caller's Cloudinary settings so a real account is never used.
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !k.startsWith("CLOUDINARY_")) env[k] = v;
  }
  const client = new Client({ name: "hint-test", version: "0.0.1" }, { capabilities });
  clients.push(client);
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [
      serverBin, "start",
      "--server-url", apiUrl,
      "--cloud-name", "demo",
      "--api-key", "test-key",
      "--api-secret", "test-secret",
      ...extraArgs,
    ],
    env,
    stderr: "inherit",
  }));
  return client;
}

async function callTool(client: Client, name: string, args: object = {}) {
  const result = await client.callTool({ name, arguments: args });
  return { isError: result.isError === true, content: result.content as TextItem[] };
}

test("a client with MCP Apps gets the note after the data", async () => {
  const client = await connect(UI_CAPABILITY);
  for (const [name, args, offer] of [
    ["list-images", {}, PICK_MEDIA],
    ["list-videos", {}, PICK_MEDIA],
    ["list-files", {}, "offer to pick one or more of these to tag or share."],
    ["search-assets", { request: {} }, PICK_MEDIA],
    ["get-asset-details", { asset_id: "a1" }, ONE_ASSET],
    ["upload-asset", { resource_type: "image", upload_request: { file: "https://example.com/red-sneaker.jpg" } }, ONE_ASSET],
  ] as const) {
    const { isError, content } = await callTool(client, name, args);
    expect(isError, name).toBe(false);
    expect(content, name).toHaveLength(2);
    // The apps read the first text item: it stays the API's JSON.
    expect(content[0]!.text, name).toBe(API_REPLY);
    expect(content[1]!.text, name).toMatch(HINT);
    expect(content[1]!.text, name).toContain(FOLLOW_THE_USER);
    expect(content[1]!.text, name).toContain(offer);
    // Fixed text: nothing from the account gets into it.
    expect(content[1]!.text, name).not.toContain("red-sneaker");
  }
});

test("transform-asset opens no view: its note is the offer alone", async () => {
  const args = { publicId: "shoes/red-sneaker", transformations: "c_fill,w_300,h_200" };
  const { isError, content } = await callTool(await connect(UI_CAPABILITY), "transform-asset", args);
  expect(isError).toBe(false);
  expect(content).toHaveLength(2);
  expect(content[1]!.text).toContain(FOLLOW_THE_USER);
  expect(content[1]!.text).toContain("offer to adjust the result, try another size or format, or share its link.");
  expect(content[1]!.text).not.toMatch(HINT);
  expect((await callTool(await connect({}), "transform-asset", args)).content).toHaveLength(1);
});

test("a client without MCP Apps gets the data alone", async () => {
  const client = await connect({});
  const { isError, content } = await callTool(client, "list-images");
  expect(isError).toBe(false);
  expect(content).toHaveLength(1);
  expect(content[0]!.text).toBe(API_REPLY);
});

test("a tool that opens no app gets no note", async () => {
  const client = await connect(UI_CAPABILITY);
  const { isError, content } = await callTool(client, "list-tags", { resource_type: "image" });
  expect(isError).toBe(false);
  expect(content.map((c) => c.text).join("\n")).not.toMatch(/Note for the assistant/);
});

test("a failed call gets no note", async () => {
  const client = await connect(UI_CAPABILITY);
  const { isError, content } = await callTool(client, "get-asset-details", { asset_id: MISSING_ASSET });
  expect(isError).toBe(true);
  expect(content.map((c) => c.text).join("\n")).not.toMatch(/Note for the assistant/);
});

test("a tool whose app is turned off gets no note", async () => {
  const client = await connect(UI_CAPABILITY, ["--mcp-apps", "asset-details"]);
  expect((await callTool(client, "list-images")).content).toHaveLength(1);
  expect((await callTool(client, "get-asset-details", { asset_id: "a1" })).content).toHaveLength(2);
});

test("the server instructions word the rule as a condition", async () => {
  const client = await connect({});
  const instructions = client.getInstructions() ?? "";
  expect(instructions).toContain("on a host that supports MCP Apps");
  expect(instructions).toContain("When the view is shown, do not repeat the result");
  expect(instructions).toContain("On a host without that view, present the result as usual.");
});

test("the server instructions ask for a next step that follows the user, within Claude Code's 4,096 characters", async () => {
  const instructions = (await connect({})).getInstructions() ?? "";
  expect(instructions).toContain("- Next steps: ");
  expect(instructions).toContain("Choose them from what this user did or asked for earlier in the conversation");
  expect(instructions.length).toBeLessThan(4096);
});
