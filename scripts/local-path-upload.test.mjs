// Unit tests for local-path handling in cloudinaryAuthHook.ts. Run with: bun test scripts/local-path-upload.test.mjs
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CloudinaryAssetMgmtCore } from "../src/core.ts";
import { foldersCreateFolder } from "../src/funcs/foldersCreateFolder.ts";
import { foldersDestroyFolder } from "../src/funcs/foldersDestroyFolder.ts";
import { CloudinaryAuthHook } from "../src/hooks/cloudinaryAuthHook.ts";
import { HTTPClient } from "../src/lib/http.ts";

const OAUTH = { oauth2: "token" };
const API_KEY = { apiKey: "key", apiSecret: "secret" };

const send = (file, security) =>
  new CloudinaryAuthHook({}).beforeRequest(
    { securitySource: security, operationID: "upload" },
    new Request("https://api.cloudinary.com/v1_1/demo/auto/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file }),
    }),
  );

const hosted = () => { process.env.OAUTH_WRAPPER_ORIGIN = "https://example.com"; };
afterEach(() => { delete process.env.OAUTH_WRAPPER_ORIGIN; });

const LOCAL = [
  "/mnt/data/a.png", "~/a.png", "./a.png", "../a.png", "C:\\a.png", "C:/a.png",
  "file:///Users/jo/a.png", "sandbox:/mnt/data/a.png",
];
const REMOTE = [
  "https://example.com/a.png", "http://example.com/a.png", "s3://bucket/a.png", "gs://bucket/a.png",
  "ftp://example.com/a.png", "data:image/png;base64,AAAA",
];

test("hosted server rejects local paths for OAuth and API key callers", async () => {
  hosted();
  for (const security of [OAUTH, API_KEY]) {
    for (const file of LOCAL) {
      await assert.rejects(send(file, security), /can't read local file paths[\s\S]*sign-upload/, file);
    }
  }
});

test("hosted server passes remote sources through unchanged", async () => {
  hosted();
  for (const security of [OAUTH, API_KEY]) {
    for (const file of REMOTE) {
      const request = await send(file, security);
      assert.equal((await request.json()).file, file);
      assert.ok(request.headers.get("Authorization"));
    }
  }
});

test("hosted server does not mistake base64 JPEG data for a path", async () => {
  hosted();
  const jpeg = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD";
  assert.equal((await (await send(jpeg, OAUTH)).json()).file, jpeg);
});

test("hosted server creates and deletes a folder named upload", async () => {
  hosted();
  const sent = [];
  const httpClient = new HTTPClient({
    fetcher: async (request) => {
      sent.push(`${request.method} ${new URL(request.url).pathname}`);
      return Response.json({ success: true, path: "upload", name: "upload" });
    },
  });
  const client = new CloudinaryAssetMgmtCore({ cloud_name: "demo", security: OAUTH, httpClient });
  assert.ok((await foldersCreateFolder(client, "upload")).ok);
  assert.ok((await foldersDestroyFolder(client, "upload")).ok);
  assert.deepEqual(sent, ["POST /v1_1/demo/folders/upload", "DELETE /v1_1/demo/folders/upload"]);
});

test("local server still reads file:// paths", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "upload-")), "a.txt");
  writeFileSync(path, "hi");
  const request = await send(`file://${path}`, API_KEY);
  assert.equal((await request.json()).file, "data:application/octet-stream;base64,aGk=");
});
