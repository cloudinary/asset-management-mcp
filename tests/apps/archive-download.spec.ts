/*
 * The server side of the gallery's ZIP download (archive-download.ts), run
 * from the build without a browser or a Cloudinary account.
 */
import { createHash } from "node:crypto";
import { test, expect } from "@playwright/test";
import {
  apiSignature,
  ARCHIVE_ID_META_KEY,
  ARCHIVE_URL_META_KEY,
  MAX_DOWNLOAD_URL_LENGTH,
  signedArchiveDownloadUrl,
  signedStoredDownloadUrl,
  deleteStoredArchive,
  restartStoredArchiveTimer,
  STORED_TTL_MS,
  tool$getArchiveDownload,
} from "../../esm/mcp-server/apps/archive-download.js";

const creds = { cloudName: "example-shop", apiKey: "test-key", apiSecret: "test-secret" };
const API = "https://api.cloudinary.com/";
const NOW = 1767225600;
const assets = [
  { public_id: "spring-catalog/blue ceramic,mug", resource_type: "image" as const, type: "upload" },
  { public_id: "spring-catalog/walnut-chair-spin", resource_type: "video" as const, type: "authenticated" },
];

const publicAssets = assets.filter((a) => a.type === "upload");
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

const storedId = (result: { _meta?: Record<string, unknown> }) => String(result._meta?.[ARCHIVE_ID_META_KEY]);
const STORED_ID = new RegExp("^mcp-gallery-archive-" + UUID.source + "\\.zip$");

test("signs API parameters the documented way", () => {
  // The example of https://cloudinary.com/documentation/authentication_signatures
  expect(apiSignature(
    { public_id: "sample_image", timestamp: 1315060510, eager: "w_400,h_300,c_pad|w_260,h_200,c_crop" },
    "abcd",
  )).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  // A list is signed joined with commas.
  expect(apiSignature({ ids: ["a", "b"], mode: "download" }, "s"))
    .toBe(createHash("sha1").update("ids=a,b&mode=downloads").digest("hex"));
  // An & inside a value is signed as %26, so it can't pass as another parameter.
  expect(apiSignature({ ids: ["a&type=private", "b"], mode: "download" }, "s"))
    .toBe(createHash("sha1").update("ids=a%26type=private,b&mode=downloads").digest("hex"));
});

test("the download link builds the ZIP on request, stores nothing and expires", () => {
  const url = new URL(signedArchiveDownloadUrl(assets, creds, API, NOW));
  expect(url.origin + url.pathname).toBe("https://api.cloudinary.com/v1_1/example-shop/all/generate_archive");
  const q = url.searchParams;
  expect(q.get("mode")).toBe("download");
  expect(q.get("target_format")).toBe("zip");
  expect(q.getAll("fully_qualified_public_ids[]")).toEqual([
    "image/upload/spring-catalog/blue ceramic,mug",
    "video/authenticated/spring-catalog/walnut-chair-spin",
  ]);
  expect(Number(q.get("expires_at")) - Number(q.get("timestamp"))).toBe(600);
  expect(q.get("api_key")).toBe("test-key");
  expect(q.get("signature")).toMatch(/^[0-9a-f]{40}$/);
  expect(url.href).not.toContain("test-secret");
});

test("the link of a stored ZIP goes through the API, not the delivery URL", () => {
  const url = new URL(signedStoredDownloadUrl("mcp-gallery-archive-1.zip", creds, "https://api-eu.cloudinary.com", NOW));
  expect(url.origin + url.pathname).toBe("https://api-eu.cloudinary.com/v1_1/example-shop/raw/download");
  expect(url.searchParams.get("public_id")).toBe("mcp-gallery-archive-1.zip");
  expect(url.searchParams.get("attachment")).toBe("true");
  expect(Number(url.searchParams.get("expires_at"))).toBe(NOW + 600);
});

// A stand-in for the SDK client: its credentials, and a fetch that plays the API.
type FakeOpts = { secret: boolean; zipStatus?: number | "unreachable"; storedAs?: string; archiveAnswer?: object };
function fakeClient(opts: FakeOpts) {
  const requests: { method: string; url: string; body: string; redirect: string }[] = [];
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    requests.push({
      method: req.method,
      url: req.url,
      body: req.method === "POST" ? await req.clone().text() : "",
      redirect: req.redirect,
    });
    if (req.url.endsWith("/all/generate_archive")) {
      const asked = JSON.parse(await req.clone().text());
      const id = asked.target_public_id + ".zip";
      return new Response(JSON.stringify(opts.archiveAnswer ?? {
        public_id: id,
        type: opts.storedAs ?? asked.type,
        secure_url: `https://res.cloudinary.com/example-shop/raw/${asked.type}/v1/${id}`,
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (req.url.endsWith("/raw/destroy")) {
      return new Response(JSON.stringify({ result: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (opts.zipStatus === "unreachable") throw new TypeError("fetch failed");
    return new Response(null, { status: opts.zipStatus ?? 200 });
  };
  return { requests, fetcher };
}

async function callTool(
  opts: FakeOpts,
  list = assets,
) {
  const { CloudinaryAssetMgmtCore } = await import("../../esm/core.js");
  const { requests, fetcher } = fakeClient(opts);
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetcher as typeof fetch;
  try {
    const client = new CloudinaryAssetMgmtCore({
      cloud_name: "example-shop",
      security: opts.secret
        ? { cloudinaryAuth: { api_key: "test-key", api_secret: "test-secret" } }
        : { oauth2: "test-token" },
    });
    const result = await tool$getArchiveDownload.tool(client, { assets: list }, {} as never);
    return { result, requests, client };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const body = (result: { content: unknown[] }) => JSON.parse((result.content[0] as { text: string }).text);

test("local mode: a signed link in _meta, nothing stored, no link where the model reads", async () => {
  const { result, requests } = await callTool({ secret: true });
  expect(body(result)).toEqual({ status: "download" });
  expect(requests).toEqual([]);
  const link = String(result._meta?.[ARCHIVE_URL_META_KEY]);
  expect(link).toContain("/all/generate_archive?");
  expect(JSON.stringify(result.content)).not.toMatch(/https:|signature|api_key/);
});

test("local mode: a selection too long for a URL is stored and gets a signed API link", async () => {
  const many = Array.from({ length: 400 }, (_, i) => ({
    public_id: `spring-catalog/a-long-folder-name/product-photo-${i}`,
    resource_type: "image" as const,
    type: "upload",
  }));
  expect(signedArchiveDownloadUrl(many, creds, API, NOW).length).toBeGreaterThan(MAX_DOWNLOAD_URL_LENGTH);
  const { result, requests } = await callTool({ secret: true }, many);
  // The ZIP's public ID is not where the model reads: with the cloud name it is a URL.
  expect(body(result)).toEqual({ status: "stored" });
  expect(storedId(result)).toMatch(STORED_ID);
  expect(requests.map((r) => r.method)).toEqual(["POST"]);
  // With the secret, every stored ZIP is behind a signed link, whatever the selection.
  expect(JSON.parse(requests[0]!.body).type).toBe("authenticated");
  const link = new URL(String(result._meta?.[ARCHIVE_URL_META_KEY]));
  expect(link.pathname).toContain("/raw/download");
  expect(link.searchParams.get("type")).toBe("authenticated");
  expect(link.searchParams.get("public_id")).toBe(storedId(result));
});

test("hosted mode: stores the ZIP and hands over its URL when the account delivers it", async () => {
  const { result, requests } = await callTool({ secret: false, zipStatus: 200 }, publicAssets);
  expect(body(result)).toEqual({ status: "stored" });
  expect(storedId(result)).toMatch(STORED_ID);
  expect(requests.map((r) => r.method)).toEqual(["POST", "HEAD"]);
  expect(result._meta?.[ARCHIVE_URL_META_KEY])
    .toBe("https://res.cloudinary.com/example-shop/raw/upload/v1/" + storedId(result));
});

test("hosted mode: an account that refuses the ZIP is reported as blocked, with no link", async () => {
  const { result } = await callTool({ secret: false, zipStatus: 401 }, publicAssets);
  expect(body(result)).toEqual({ status: "blocked" });
  expect(result._meta).toBeUndefined();
  expect(result.isError).toBeUndefined();
});

test("hosted mode: when the check cannot run, the link is still handed over", async () => {
  const { result } = await callTool({ secret: false, zipStatus: "unreachable" }, publicAssets);
  expect(body(result).status).toBe("stored");
  expect(result._meta?.[ARCHIVE_URL_META_KEY]).toContain(storedId(result));
});

// A stored ZIP is a copy of its assets: it must not be easier to reach than they are.
test("a stored ZIP gets a name that can't be guessed", async () => {
  const { requests } = await callTool({ secret: false, zipStatus: 200 }, publicAssets);
  const sent = JSON.parse(requests[0]!.body);
  expect(sent.target_public_id).toMatch(new RegExp("^mcp-gallery-archive-" + UUID.source + "$"));
  expect(sent.type).toBe("upload");
});

test("hosted mode: a selection with a restricted asset is refused, and nothing is stored", async () => {
  for (const type of ["authenticated", "private"]) {
    const list = [...publicAssets, { public_id: "contracts/signed-lease", resource_type: "image" as const, type }];
    const { result, requests } = await callTool({ secret: false, zipStatus: 200 }, list);
    expect(body(result), type).toEqual({ status: "restricted" });
    expect(result._meta, type).toBeUndefined();
    expect(requests, type).toEqual([]);
  }
});

test("local mode: a long selection with a restricted asset is stored as an authenticated ZIP, behind a signed link", async () => {
  const many = Array.from({ length: 400 }, (_, i) => ({
    public_id: `spring-catalog/a-long-folder-name/product-photo-${i}`,
    resource_type: "image" as const,
    type: i === 0 ? "authenticated" : "upload",
  }));
  const { result, requests } = await callTool({ secret: true }, many);
  expect(JSON.parse(requests[0]!.body).type).toBe("authenticated");
  const link = new URL(String(result._meta?.[ARCHIVE_URL_META_KEY]));
  expect(link.pathname).toContain("/raw/download");
  expect(link.searchParams.get("type")).toBe("authenticated");
  expect(link.searchParams.get("signature")).toMatch(/^[0-9a-f]{40}$/);
});

test("hosted mode: the delivery check follows no redirect, and a redirect is not read as a refusal", async () => {
  const { result, requests } = await callTool({ secret: false, zipStatus: 302 }, publicAssets);
  expect(requests[1]).toMatchObject({ method: "HEAD", redirect: "manual" });
  expect(body(result).status).toBe("stored");
});

test("a ZIP the account refuses to deliver is deleted at once", async () => {
  const { result, requests } = await callTool({ secret: false, zipStatus: 401 }, publicAssets);
  expect(body(result)).toEqual({ status: "blocked" });
  const id = JSON.parse(requests[0]!.body).target_public_id + ".zip";
  expect(requests.map((r) => r.method + " " + new URL(r.url).pathname)).toEqual([
    "POST /v1_1/example-shop/all/generate_archive",
    "HEAD /example-shop/raw/upload/v1/" + id,
    "POST /v1_1/example-shop/raw/destroy",
  ]);
  expect(JSON.parse(requests[2]!.body)).toMatchObject({ public_id: id, type: "upload" });
  expect(result._meta).toBeUndefined();
});

test("a stored ZIP is deleted five minutes after it is made, with the delivery type it was stored under", async () => {
  expect(STORED_TTL_MS).toBe(5 * 60 * 1000);
  // The delete waits on a timer, so a download in the meantime finds the file.
  const { requests } = await callTool({ secret: false, zipStatus: 200 }, publicAssets);
  expect(requests.map((r) => r.method)).toEqual(["POST", "HEAD"]);

  // The delete itself, as the timer runs it.
  const { CloudinaryAssetMgmtCore } = await import("../../esm/core.js");
  const { requests: sent, fetcher } = fakeClient({ secret: true });
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetcher as typeof fetch;
  try {
    const client = new CloudinaryAssetMgmtCore({
      cloud_name: "example-shop",
      security: { cloudinaryAuth: { api_key: "test-key", api_secret: "test-secret" } },
    });
    expect(await deleteStoredArchive(client, "mcp-gallery-archive-1.zip", "authenticated")).toBe(true);
  } finally {
    globalThis.fetch = realFetch;
  }
  expect(sent).toHaveLength(1);
  expect(new URL(sent[0]!.url).pathname).toBe("/v1_1/example-shop/raw/destroy");
  expect(JSON.parse(sent[0]!.body)).toMatchObject({ public_id: "mcp-gallery-archive-1.zip", type: "authenticated", invalidate: true });
});

test("download_started restarts the wait of a ZIP once, for the account that stored it, and touches nothing else", async () => {
  const { result, client } = await callTool({ secret: false, zipStatus: 200 }, publicAssets);
  const id = storedId(result);
  const { CloudinaryAssetMgmtCore } = await import("../../esm/core.js");
  const other = new CloudinaryAssetMgmtCore({ cloud_name: "another-shop", security: { oauth2: "test-token" } });

  // Another account can't reach it, and an ID this server did not store has no timer.
  expect(restartStoredArchiveTimer(other, id)).toBe(false);
  expect(restartStoredArchiveTimer(client, "spring-catalog/blue-ceramic-mug")).toBe(false);
  // Once only: a ZIP can't be kept alive by repeating the call.
  expect(restartStoredArchiveTimer(client, id)).toBe(true);
  expect(restartStoredArchiveTimer(client, id)).toBe(false);

  const { requests, fetcher } = fakeClient({ secret: false });
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetcher as typeof fetch;
  try {
    for (const sent of [id, "spring-catalog/blue-ceramic-mug"]) {
      const answer = await tool$getArchiveDownload.tool(client, { download_started: sent }, {} as never);
      expect(body(answer)).toEqual({ status: "noted" });
    }
  } finally {
    globalThis.fetch = realFetch;
  }
  expect(requests).toEqual([]);
});

test("an answer that names another asset or another host gives no link, and nothing of it is deleted or requested", async () => {
  const answers = [
    { public_id: "spring-catalog/blue-ceramic-mug", secure_url: "https://res.cloudinary.com/example-shop/raw/upload/v1/x.zip" },
    { public_id: "mcp-gallery-archive-1.zip", secure_url: "https://res.cloudinary.com/example-shop/raw/upload/v1/x.zip" },
  ];
  for (const archiveAnswer of answers) {
    const { result, requests } = await callTool({ secret: false, zipStatus: 401, archiveAnswer }, publicAssets);
    expect(result.isError).toBe(true);
    expect(result._meta).toBeUndefined();
    expect(requests.map((r) => r.method)).toEqual(["POST"]);
  }
  // The right ID on a host that is not Cloudinary's: this server does not request it.
  const { CloudinaryAssetMgmtCore } = await import("../../esm/core.js");
  const requests: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    requests.push(new URL(req.url).hostname);
    const asked = JSON.parse(await req.clone().text());
    return new Response(JSON.stringify({
      public_id: asked.target_public_id + ".zip", type: "upload",
      secure_url: "https://files.example.test/" + asked.target_public_id + ".zip",
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const client = new CloudinaryAssetMgmtCore({ cloud_name: "example-shop", security: { oauth2: "test-token" } });
    const result = await tool$getArchiveDownload.tool(client, { assets: publicAssets }, {} as never);
    expect(result.isError).toBe(true);
  } finally {
    globalThis.fetch = realFetch;
  }
  expect(requests).toEqual(["api.cloudinary.com"]);
});

test("a ZIP stored under another delivery type than asked is deleted, and no link is handed over", async () => {
  const many = Array.from({ length: 400 }, (_, i) => ({
    public_id: `spring-catalog/a-long-folder-name/product-photo-${i}`, resource_type: "image" as const, type: "upload",
  }));
  const { result, requests } = await callTool({ secret: true, storedAs: "upload" }, many);
  expect(result.isError).toBe(true);
  expect(result._meta).toBeUndefined();
  expect(requests.map((r) => new URL(r.url).pathname)).toEqual([
    "/v1_1/example-shop/all/generate_archive", "/v1_1/example-shop/raw/destroy",
  ]);
  expect(JSON.parse(requests[1]!.body).type).toBe("upload");
});
