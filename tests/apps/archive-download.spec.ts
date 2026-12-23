/*
 * The server side of the gallery's ZIP download (archive-download.ts), run
 * from the build without a browser or a Cloudinary account.
 */
import { createHash } from "node:crypto";
import { test, expect } from "@playwright/test";
import {
  apiSignature,
  ARCHIVE_URL_META_KEY,
  MAX_DOWNLOAD_URL_LENGTH,
  signedArchiveDownloadUrl,
  signedStoredDownloadUrl,
  tool$getArchiveDownload,
} from "../../esm/mcp-server/apps/archive-download.js";

const creds = { cloudName: "example-shop", apiKey: "test-key", apiSecret: "test-secret" };
const API = "https://api.cloudinary.com/";
const NOW = 1767225600;
const assets = [
  { public_id: "spring-catalog/blue ceramic,mug", resource_type: "image" as const, type: "upload" },
  { public_id: "spring-catalog/walnut-chair-spin", resource_type: "video" as const, type: "authenticated" },
];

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
function fakeClient(opts: { secret: boolean; zipStatus?: number | "unreachable" }) {
  const requests: { method: string; url: string }[] = [];
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    requests.push({ method: req.method, url: req.url });
    if (req.url.endsWith("/all/generate_archive")) {
      return new Response(JSON.stringify({
        public_id: "mcp-gallery-archive-1.zip",
        secure_url: "https://res.cloudinary.com/example-shop/raw/upload/v1/mcp-gallery-archive-1.zip",
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (opts.zipStatus === "unreachable") throw new TypeError("fetch failed");
    return new Response(null, { status: opts.zipStatus ?? 200 });
  };
  return { requests, fetcher };
}

async function callTool(
  opts: { secret: boolean; zipStatus?: number | "unreachable" },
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
    return { result, requests };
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
  expect(body(result)).toEqual({ status: "stored", stored_public_id: "mcp-gallery-archive-1.zip" });
  expect(requests.map((r) => r.method)).toEqual(["POST"]);
  expect(String(result._meta?.[ARCHIVE_URL_META_KEY])).toContain("/raw/download?");
});

test("hosted mode: stores the ZIP and hands over its URL when the account delivers it", async () => {
  const { result, requests } = await callTool({ secret: false, zipStatus: 200 });
  expect(body(result)).toEqual({ status: "stored", stored_public_id: "mcp-gallery-archive-1.zip" });
  expect(requests.map((r) => r.method)).toEqual(["POST", "HEAD"]);
  expect(result._meta?.[ARCHIVE_URL_META_KEY])
    .toBe("https://res.cloudinary.com/example-shop/raw/upload/v1/mcp-gallery-archive-1.zip");
});

test("hosted mode: an account that refuses the ZIP is reported as blocked, with no link", async () => {
  const { result } = await callTool({ secret: false, zipStatus: 401 });
  expect(body(result)).toEqual({ status: "blocked", stored_public_id: "mcp-gallery-archive-1.zip" });
  expect(result._meta).toBeUndefined();
  expect(result.isError).toBeUndefined();
});

test("hosted mode: when the check cannot run, the link is still handed over", async () => {
  const { result } = await callTool({ secret: false, zipStatus: "unreachable" });
  expect(body(result).status).toBe("stored");
  expect(result._meta?.[ARCHIVE_URL_META_KEY]).toContain("mcp-gallery-archive-1.zip");
});
