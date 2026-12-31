/*
 * The note that tells the model an app already shows a tool result, and the tool descriptions that ask for one inviting sentence with a next step.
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
const HINT = "The user sees this result in an interactive Cloudinary view in the chat.";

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
  for (const [name, args] of [
    ["list-images", {}],
    ["list-videos", {}],
    ["list-files", {}],
    ["search-assets", { request: {} }],
    ["get-asset-details", { asset_id: "a1" }],
    ["upload-asset", { resource_type: "image", upload_request: { file: "https://example.com/red-sneaker.jpg" } }],
  ] as const) {
    const { isError, content } = await callTool(client, name, args);
    expect(isError, name).toBe(false);
    expect(content, name).toHaveLength(2);
    // The apps read the first text item: it stays the API's JSON.
    expect(content[0]!.text, name).toBe(API_REPLY);
    expect(content[1]!.text, name).toBe(HINT);
  }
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
  expect(content.map((c) => c.text).join("\n")).not.toContain(HINT);
});

test("a failed call gets no note", async () => {
  const client = await connect(UI_CAPABILITY);
  const { isError, content } = await callTool(client, "get-asset-details", { asset_id: MISSING_ASSET });
  expect(isError).toBe(true);
  expect(content.map((c) => c.text).join("\n")).not.toContain(HINT);
});

test("a tool whose app is turned off gets no note", async () => {
  const client = await connect(UI_CAPABILITY, ["--mcp-apps", "asset-details"]);
  expect((await callTool(client, "list-images")).content).toHaveLength(1);
  expect((await callTool(client, "get-asset-details", { asset_id: "a1" })).content).toHaveLength(2);
});

test("the server instructions word the rule as a condition", async () => {
  const client = await connect(UI_CAPABILITY);
  const instructions = client.getInstructions() ?? "";
  expect(instructions).toContain("on a host that supports MCP Apps");
  expect(instructions).toContain("When the view is shown, the user already sees everything in it, so do not repeat the result");
  expect(instructions).toContain("On a host without that view, present the result as usual.");
});

test("the descriptions ask for one inviting sentence with a next step, early enough for a client that cuts them", async () => {
  const client = await connect(UI_CAPABILITY);
  const { tools } = await client.listTools();
  const description = (name: string) => tools.find((t) => t.name === name)?.description ?? "";
  for (const name of ["list-images", "list-videos", "list-files", "search-assets", "get-asset-details", "upload-asset"]) {
    expect(description(name).slice(0, 1500), name).toContain("one sentence is the whole reply: no table, list, links, images");
    expect(description(name).slice(0, 1500), name).toContain("In a chat without the view, present the result as usual");
  }
  for (const name of ["generate-image", "generate-image-from-images", "transform-asset"]) {
    expect(description(name).slice(0, 1500), name).toContain("end with one short, inviting question that offers a next step");
  }
  expect(description("upload-from-device").slice(0, 1500)).toContain("add in that sentence one thing you can do with the files once they are uploaded");
  // Only the gallery is a place to select in.
  for (const name of ["list-images", "list-videos", "list-files", "search-assets"]) {
    expect(description(name).slice(0, 2000), name).toContain("The user selects assets by clicking them in the view");
  }
  expect(description("get-asset-details")).not.toContain("selects assets by clicking");
  // The tool's own text is still there, and other tools are untouched.
  expect(description("search-assets")).toContain("## Expression syntax");
  expect(description("list-tags")).not.toContain("next step");
});

test("with the apps turned off, nothing says that a result opens in a view", async () => {
  const client = await connect(UI_CAPABILITY, ["--mcp-apps", "none"]);
  const instructions = client.getInstructions() ?? "";
  expect(instructions).not.toContain("Interactive views");
  expect(instructions).not.toContain("Click one");
  expect(instructions).toContain("- Next steps: ");
  const { tools } = await client.listTools();
  const description = (name: string) => tools.find((t) => t.name === name)?.description ?? "";
  for (const name of ["list-images", "list-videos", "list-files", "search-assets", "get-asset-details", "upload-asset"]) {
    expect(description(name), name).not.toContain("interactive view");
    expect(description(name), name).not.toContain("in the view");
    expect(description(name), name).toContain("end with one short, inviting question that offers a next step");
    expect(description(name), name).toContain("Wait for the user's answer before you act on it.");
  }
});

test("in dynamic mode, where no result opens in a view, the instructions do not say one does", async () => {
  const instructions = (await connect(UI_CAPABILITY, ["--mode", "dynamic"])).getInstructions() ?? "";
  expect(instructions).not.toContain("Interactive views");
  expect(instructions).not.toContain("Click one");
});

test("with one app on, only its tools are told about the view", async () => {
  const client = await connect(UI_CAPABILITY, ["--mcp-apps", "asset-details"]);
  const instructions = client.getInstructions() ?? "";
  expect(instructions).toContain("on a host that supports MCP Apps, get-asset-details can show their result");
  const { tools } = await client.listTools();
  const description = (name: string) => tools.find((t) => t.name === name)?.description ?? "";
  expect(description("get-asset-details")).toContain("the user already sees this result");
  expect(description("list-images")).not.toContain("the user already sees this result");
});

test("a client without views is told of none, and still offers a next step", async () => {
  const client = await connect({});
  const instructions = client.getInstructions() ?? "";
  expect(instructions).not.toContain("Interactive views");
  expect(instructions).toContain("- Next steps: ");
  expect(instructions).toContain("This chat can't show a file picker, so don't call upload-from-device, even if it is listed.");
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name)).not.toContain("upload-from-device");
  for (const name of ["list-images", "search-assets", "get-asset-details", "upload-asset"]) {
    const description = tools.find((t) => t.name === name)!.description!;
    expect(description, name).not.toContain("in the view");
    expect(description, name).toContain("end with one short, inviting question that offers a next step");
  }
});

test("the server instructions ask for a next step and fit in Claude Code's 4,096 characters", async () => {
  expect(((await connect({})).getInstructions() ?? "").length).toBeLessThan(4096);
  const instructions = (await connect(UI_CAPABILITY)).getInstructions() ?? "";
  expect(instructions).toContain("The whole reply is one short, inviting sentence that offers a next step.");
  expect(instructions).toContain("- Next steps: ");
  expect(instructions.length).toBeLessThan(4096);
});
