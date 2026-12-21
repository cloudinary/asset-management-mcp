// Tests for the hosted thumbnails tool (src/mcp-server/apps/thumbnail-access.ts).
// They start the built server over stdio and a fake gateway on this machine:
// no Cloudinary account, and no request leaves the machine.
// Run after `npm run build` with: node --test scripts/thumbnail-access.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverBin = path.join(repo, "bin/mcp-server.js");

const TOOL = "get-thumbnail-access";
const SIGN_TOOL = "get-signed-thumbnails";
const THUMB_TOKEN = "thumb-token-5b1d77";
const CLOUD = "example-shop";

// An OAuth access token as the hosted server holds it: a JWT. Made up, signed
// with nothing.
function oauthToken(claims = {}) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "none" })}.${part({ sub: "user-1", ...claims })}.c2lnbmF0dXJl`;
}

// A fake gateway. `answer` decides what the token route returns.
async function startGateway(answer) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, headers: req.headers });
    const { status, body } = answer(req);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    requests,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const granted = () => ({ status: 200, body: { token: THUMB_TOKEN, valid_for: 3600, host: "thumbnails.example.com" } });

// The built server, with only the settings a test names.
async function startServer({ hosted = true, flag, gatewayUrl, oauth2, cloudName = CLOUD } = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined || k.startsWith("CLOUDINARY_") || k === "OAUTH_WRAPPER_ORIGIN") continue;
    env[k] = v;
  }
  env.CLOUDINARY_MCP_TELEMETRY = "off";
  if (cloudName) env.CLOUDINARY_CLOUD_NAME = cloudName;
  if (hosted) env.OAUTH_WRAPPER_ORIGIN = "https://mcp.example.com";
  if (flag !== undefined) env.CLOUDINARY_MCP_HOSTED_THUMBNAILS = flag;
  if (gatewayUrl) env.CLOUDINARY_MCP_THUMBNAILS_GATEWAY_URL = gatewayUrl;

  const args = [serverBin, "start"];
  if (oauth2) args.push("--oauth2", oauth2);
  const transport = new StdioClientTransport({ command: process.execPath, args, env, stderr: "pipe" });
  let stderr = "";
  transport.stderr?.on("data", (chunk) => { stderr += chunk; });
  const client = new Client({ name: "thumbnail-access-test", version: "0.0.1" });
  await client.connect(transport);
  return { client, stderr: () => stderr };
}

const toolNames = async (client) => (await client.listTools()).tools.map((t) => t.name);
const resourceMeta = async (client) =>
  (await client.readResource({ uri: "ui://cloudinary/asset-gallery/search-assets.html" })).contents[0];

test("the token is in _meta only: not in content, structuredContent or the server's log", async () => {
  const gateway = await startGateway(granted);
  const bearer = oauthToken();
  const { client, stderr } = await startServer({ flag: "on", gatewayUrl: gateway.url, oauth2: bearer });
  try {
    const listed = (await client.listTools()).tools.find((t) => t.name === TOOL);
    assert.ok(listed, "the tool is registered");
    // App-only: a host keeps it out of the model's tool list.
    assert.deepEqual(listed._meta?.ui?.visibility, ["app"]);
    assert.deepEqual(Object.keys(listed.inputSchema.properties ?? {}), []);

    const result = await client.callTool({ name: TOOL, arguments: {} });
    assert.notEqual(result.isError, true);
    const access = result._meta?.thumbnailAccess;
    assert.equal(access.token, THUMB_TOKEN);
    assert.equal(access.base_url, `${gateway.url}/v2605/media/thumbnails`);
    assert.equal(access.cloud_name, CLOUD);
    assert.equal(access.valid_for, 3600);
    assert.ok(Date.parse(access.expires_at) > Date.now());

    // What the model may be shown.
    assert.deepEqual(result.content, [{ type: "text", text: "Thumbnail access granted." }]);
    const { _meta, ...visible } = result;
    assert.ok(!JSON.stringify(visible).includes(THUMB_TOKEN));
    assert.equal(result.structuredContent, undefined);
    // Neither token is in the result outside _meta, or in anything logged.
    assert.ok(!JSON.stringify(result).includes(bearer));
    assert.ok(!stderr().includes(THUMB_TOKEN));
    assert.ok(!stderr().includes(bearer));

    // One request to the gateway, with the user's own OAuth token.
    assert.equal(gateway.requests.length, 1);
    const [request] = gateway.requests;
    assert.equal(request.method, "POST");
    assert.equal(request.url, "/v2605/media/thumbnails/token?valid_for=3600");
    assert.equal(request.headers.authorization, `Bearer ${bearer}`);

    // The app page: the flag and the gateway host, and no token.
    const page = await resourceMeta(client);
    assert.ok(page.text.includes('window.__MCP_THUMBNAILS__={"gateway":true}'));
    assert.ok(!page.text.includes(THUMB_TOKEN));
    assert.ok(page._meta.ui.csp.resourceDomains.includes(gateway.url));
  } finally {
    await client.close();
    await gateway.close();
  }
});

test("the cloud name comes from the OAuth token when the server was given none", async () => {
  const gateway = await startGateway(granted);
  const { client } = await startServer({
    flag: "on",
    gatewayUrl: gateway.url,
    oauth2: oauthToken({ ext: { cloud_name: "token-cloud" } }),
    cloudName: "",
  });
  try {
    const result = await client.callTool({ name: TOOL, arguments: {} });
    assert.equal(result._meta?.thumbnailAccess?.base_url, `${gateway.url}/v2605/media/thumbnails`);
    assert.equal(result._meta?.thumbnailAccess?.cloud_name, "token-cloud");
  } finally {
    await client.close();
    await gateway.close();
  }
});

test("a refusal, a bad answer or a missing sign-in is an error with no _meta and no detail", async () => {
  const cases = [
    { name: "gateway refuses", answer: () => ({ status: 401, body: { error: "Unauthorized", message: "secret-detail" } }), oauth2: oauthToken() },
    { name: "answer without a token", answer: () => ({ status: 200, body: { valid_for: 3600 } }), oauth2: oauthToken() },
    { name: "answer without a lifetime", answer: () => ({ status: 200, body: { token: THUMB_TOKEN } }), oauth2: oauthToken() },
    { name: "no OAuth token", answer: granted, oauth2: undefined, calls: 0 },
  ];
  for (const c of cases) {
    const gateway = await startGateway(c.answer);
    const { client } = await startServer({ flag: "on", gatewayUrl: gateway.url, oauth2: c.oauth2 });
    try {
      const result = await client.callTool({ name: TOOL, arguments: {} });
      assert.equal(result.isError, true, c.name);
      assert.deepEqual(result.content, [{ type: "text", text: "Thumbnail access is not available." }], c.name);
      assert.equal(result._meta?.thumbnailAccess, undefined, c.name);
      assert.ok(!JSON.stringify(result).includes(THUMB_TOKEN), c.name);
      assert.equal(gateway.requests.length, c.calls ?? 1, c.name);
    } finally {
      await client.close();
      await gateway.close();
    }
  }
});

test("off by default: without the flag a hosted server has no tool, no flag in the page and no gateway host", async () => {
  for (const flag of [undefined, "off", "", "maybe"]) {
    const { client } = await startServer({ flag, oauth2: oauthToken() });
    try {
      const names = await toolNames(client);
      assert.ok(!names.includes(TOOL), `flag=${flag}`);
      // As before the feature: a hosted server has no signing tool either.
      assert.ok(!names.includes(SIGN_TOOL), `flag=${flag}`);
      const page = await resourceMeta(client);
      assert.ok(!page.text.includes("window.__MCP_THUMBNAILS__="), `flag=${flag}`);
      assert.deepEqual(page._meta.ui.csp.resourceDomains, ["https://res.cloudinary.com", `https://${CLOUD}-res.cloudinary.com`]);
    } finally {
      await client.close();
    }
  }
});

test("local mode ignores the flag: the signing tool, no access tool, no gateway host", async () => {
  const { client } = await startServer({ hosted: false, flag: "on" });
  try {
    const names = await toolNames(client);
    assert.ok(!names.includes(TOOL));
    assert.ok(names.includes(SIGN_TOOL));
    const page = await resourceMeta(client);
    assert.ok(!page.text.includes("window.__MCP_THUMBNAILS__="));
    assert.deepEqual(page._meta.ui.csp.resourceDomains, ["https://res.cloudinary.com", `https://${CLOUD}-res.cloudinary.com`]);
  } finally {
    await client.close();
  }
});

test("a gateway URL that is not HTTPS turns the feature off", async () => {
  for (const gatewayUrl of ["http://gateway.example.com", "not a url", "https://user:pw@gateway.example.com"]) {
    const { client } = await startServer({ flag: "on", gatewayUrl, oauth2: oauthToken() });
    try {
      assert.ok(!(await toolNames(client)).includes(TOOL), gatewayUrl);
      const page = await resourceMeta(client);
      assert.ok(!page.text.includes("window.__MCP_THUMBNAILS__="), gatewayUrl);
      assert.equal(page._meta.ui.csp.resourceDomains.length, 2, gatewayUrl);
    } finally {
      await client.close();
    }
  }
});

test("the default gateway is one exact HTTPS host in the CSP, never a wildcard", async () => {
  const { client } = await startServer({ flag: "on", oauth2: oauthToken() });
  try {
    const { resourceDomains } = (await resourceMeta(client))._meta.ui.csp;
    assert.equal(resourceDomains.length, 3);
    for (const d of resourceDomains) {
      assert.match(d, /^https:\/\/[a-z0-9.-]+$/);
      assert.ok(!d.includes("*"));
    }
  } finally {
    await client.close();
  }
});
