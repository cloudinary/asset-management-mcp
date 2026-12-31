import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CloudinaryAssetMgmtCore } from "../../src/core.ts";
import { HTTPClient } from "../../src/lib/http.ts";
import {
  apiSignature,
  ARCHIVE_ID_META_KEY,
  ARCHIVE_URL_META_KEY,
  archiveDownloadTool,
  DELETE_RETRY_MS,
  MAX_DOWNLOAD_URL_LENGTH,
  signedArchiveDownloadUrl,
  signedStoredDownloadUrl,
  STORED_TTL_MS,
} from "../../src/mcp-server/apps/archive-download.ts";

const creds = { cloudName: "example-shop", apiKey: "test-key", apiSecret: "test-secret" };
const API = "https://api.cloudinary.com";
const NOW = 1767225600;
const FEW = [
  { public_id: "spring-catalog/blue ceramic,mug", resource_type: "image" as const, type: "upload" },
  { public_id: "spring-catalog/walnut-chair-spin", resource_type: "video" as const, type: "authenticated" },
];
// Too many for one link.
const MANY = Array.from({ length: 400 }, (_, i) => ({
  public_id: `spring-catalog/a-long-folder-name/product-photo-${i}`,
  resource_type: "image" as const,
  type: i === 0 ? "authenticated" : "upload",
}));
const STORED_ID = /^mcp-gallery-archive-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/;

// ── The server's clock ──
// Only the waits for a delete are held back; every other timer runs as usual.
const HELD = new Set([STORED_TTL_MS, DELETE_RETRY_MS]);
type Held = { ms: number; run: () => void; cleared: boolean; unref: () => void };
let held: Held[] = [];
const realSetTimeout = globalThis.setTimeout, realClearTimeout = globalThis.clearTimeout;

beforeEach(() => {
  held = [];
  globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => {
    if (!HELD.has(ms ?? 0)) return realSetTimeout(run, ms, ...rest);
    const timer: Held = { ms: ms!, run, cleared: false, unref: () => {} };
    held.push(timer);
    return timer;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((timer: unknown) => {
    const found = held.find((h) => h === timer);
    if (found) found.cleared = true;
    else realClearTimeout(timer as ReturnType<typeof setTimeout>);
  }) as typeof clearTimeout;
});
afterEach(() => {
  globalThis.setTimeout = realSetTimeout;
  globalThis.clearTimeout = realClearTimeout;
});

const waiting = () => held.filter((h) => !h.cleared).map((h) => h.ms);

// Lets the one wait that is running end, and its delete finish.
async function passTime(): Promise<void> {
  const running = held.filter((h) => !h.cleared);
  expect(running).toHaveLength(1);
  running[0]!.cleared = true;
  running[0]!.run();
  await new Promise((resolve) => realSetTimeout(resolve, 20));
}

// ── The API ──
type ApiOptions = {
  signIn?: "key" | "oauth";
  // What the API does with the request for a ZIP, and with each delete.
  create?: (id: string, store: (type?: string) => void) => Response | Promise<Response>;
  destroy?: (string | number)[];
};
const json = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// The SDK's client with an API that holds what it stored and knows no other name.
function account({ signIn = "key", create, destroy = [] }: ApiOptions = {}) {
  const requests: { path: string; body: Record<string, unknown> }[] = [];
  const files = new Map<string, string>();
  const errors: string[] = [];
  const answers = [...destroy];
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input, init);
    const { pathname } = new URL(request.url);
    const body = JSON.parse(await request.clone().text()) as Record<string, string>;
    requests.push({ path: pathname, body });
    if (pathname.endsWith("/all/generate_archive")) {
      const id = `${body["target_public_id"]}.zip`;
      const store = (type = body["type"]!) => void files.set(id, type);
      if (create) return create(id, store);
      store();
      return json({ public_id: id, type: body["type"] });
    }
    const next = answers.shift();
    if (typeof next === "number") return json({ error: { message: "no" } }, next);
    if (next) return json({ result: next });
    const known = files.get(body["public_id"]!) === body["type"];
    if (known) files.delete(body["public_id"]!);
    return json({ result: known ? "ok" : "not found" });
  };
  const client = new CloudinaryAssetMgmtCore({
    cloud_name: "example-shop",
    security: signIn === "key"
      ? { cloudinaryAuth: { api_key: "test-key", api_secret: "test-secret" } }
      : { oauth2: "test-token" },
    httpClient: new HTTPClient({ fetcher }),
  });
  const tool = archiveDownloadTool({ error: (message) => void errors.push(message) });
  const call = async (args: object, signal?: AbortSignal, as = client) =>
    await tool.tool(as, args as never, { signal } as never) as {
      content: { text: string }[]; isError?: boolean; _meta?: Record<string, unknown>;
    };
  return { client, requests, files, errors, call, deletes: () => requests.filter((r) => r.path.endsWith("/raw/destroy")) };
}

const ENV = ["CLOUDINARY_URL", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const;
const saved = ENV.map((name) => process.env[name]);
beforeEach(() => ENV.forEach((name) => delete process.env[name]));
afterEach(() => ENV.forEach((name, i) => { if (saved[i] !== undefined) process.env[name] = saved[i]; }));

describe("the signed links", () => {
  test("API parameters are signed the documented way", () => {
    // The example of https://cloudinary.com/documentation/authentication_signatures
    expect(apiSignature(
      { public_id: "sample_image", timestamp: 1315060510, eager: "w_400,h_300,c_pad|w_260,h_200,c_crop" },
      "abcd",
    )).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
    const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");
    // A list is signed joined with commas.
    expect(apiSignature({ ids: ["a", "b"], mode: "download" }, "s")).toBe(sha1("ids=a,b&mode=downloads"));
    // An & inside a value is signed as %26, so it can't pass as another parameter.
    expect(apiSignature({ ids: ["a&type=private", "b"], mode: "download" }, "s")).toBe(sha1("ids=a%26type=private,b&mode=downloads"));
  });

  test("the download link builds the ZIP on request, stores nothing and expires", () => {
    const url = new URL(signedArchiveDownloadUrl(FEW, creds, API, NOW));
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

  test("a stored ZIP is downloaded through the API, and only with a signature", () => {
    const url = new URL(signedStoredDownloadUrl("mcp-gallery-archive-1.zip", creds, "http://127.0.0.1:8080/cloudinary", NOW));
    expect(url.origin + url.pathname).toBe("http://127.0.0.1:8080/cloudinary/v1_1/example-shop/raw/download");
    expect(url.searchParams.get("public_id")).toBe("mcp-gallery-archive-1.zip");
    expect(url.searchParams.get("type")).toBe("authenticated");
    expect(url.searchParams.get("attachment")).toBe("true");
    expect(Number(url.searchParams.get("expires_at"))).toBe(NOW + 600);
  });
});

describe("a selection that fits in a link", () => {
  test("gets one in _meta, and nothing is stored", async () => {
    const { call, requests } = account();
    const result = await call({ assets: FEW });
    expect(JSON.parse(result.content[0]!.text)).toEqual({ status: "download" });
    expect(String(result._meta?.[ARCHIVE_URL_META_KEY])).toContain("/all/generate_archive?");
    expect(JSON.stringify(result.content)).not.toMatch(/https:|signature|api_key/);
    expect(requests).toEqual([]);
    expect(waiting()).toEqual([]);
  });
});

describe("without an API secret", () => {
  test("there is no ZIP, whatever is selected, and nothing is sent", async () => {
    const { call, requests } = account({ signIn: "oauth" });
    for (const assets of [FEW, FEW.slice(0, 1), MANY]) {
      const result = await call({ assets });
      expect(result).toEqual({ content: [{ type: "text", text: '{"status":"unavailable"}' }] } as never);
    }
    expect(requests).toEqual([]);
    expect(waiting()).toEqual([]);
  });
});

describe("a selection too long for a link", () => {
  test("is stored as an authenticated ZIP under a name that can't be guessed, behind a signed link", async () => {
    expect(signedArchiveDownloadUrl(MANY, creds, API, NOW).length).toBeGreaterThan(MAX_DOWNLOAD_URL_LENGTH);
    const { call, requests } = account();
    const result = await call({ assets: MANY });
    // The name is not where the model reads.
    expect(result.content).toEqual([{ type: "text", text: '{"status":"stored"}' }] as never);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.body).toMatchObject({ mode: "create", type: "authenticated" });
    const id = String(result._meta?.[ARCHIVE_ID_META_KEY]);
    expect(id).toMatch(STORED_ID);
    const link = new URL(String(result._meta?.[ARCHIVE_URL_META_KEY]));
    expect(link.pathname).toEndWith("/raw/download");
    expect(link.searchParams.get("type")).toBe("authenticated");
    expect(link.searchParams.get("public_id")).toBe(id);
    expect(link.searchParams.get("signature")).toMatch(/^[0-9a-f]{40}$/);
  });

  test("is deleted five minutes later", async () => {
    const { call, files, deletes, errors } = account();
    const result = await call({ assets: MANY });
    expect(waiting()).toEqual([5 * 60 * 1000]);
    expect(files.size).toBe(1);
    await passTime();
    expect(files.size).toBe(0);
    expect(deletes().map((d) => d.body)).toEqual([
      { public_id: result._meta![ARCHIVE_ID_META_KEY], type: "authenticated", invalidate: true },
    ]);
    expect(waiting()).toEqual([]);
    expect(errors).toEqual([]);
  });

  // Every way a call can end after the API was asked for the ZIP.
  const lost: [string, NonNullable<ApiOptions["create"]>][] = [
    ["the connection breaks", (_id, store) => { store(); throw new TypeError("fetch failed"); }],
    ["the API answers with an error", (_id, store) => { store(); return json({ error: { message: "General Error" } }, 500); }],
    ["the answer is not JSON", (_id, store) => { store(); return new Response("<html>", { status: 200 }); }],
    ["the answer names another file", (_id, store) => { store(); return json({ public_id: "spring-catalog/blue-ceramic-mug", type: "authenticated" }); }],
  ];
  test.each(lost)("is deleted when %s", async (_label, create) => {
    const { call, files, deletes } = account({ create });
    const result = await call({ assets: MANY });
    expect(result.isError).toBe(true);
    expect(result._meta).toBeUndefined();
    expect(files.size).toBe(1);
    await passTime();
    expect(files.size).toBe(0);
    // Only the file this call asked for.
    expect(deletes()).toHaveLength(1);
    expect(deletes()[0]!.body["public_id"]).toMatch(STORED_ID);
  });

  test("is deleted when the call is cancelled, also when the API stores it after the first delete", async () => {
    const abort = new AbortController();
    let storeLater = () => {};
    const { call, files, deletes, errors } = account({
      create: (_id, store) => {
        storeLater = () => store();
        abort.abort();
        throw new DOMException("The operation was aborted.", "AbortError");
      },
    });
    expect((await call({ assets: MANY }, abort.signal)).isError).toBe(true);
    await passTime();
    // The first delete found nothing, so there is a second one.
    expect(waiting()).toEqual([60 * 1000]);
    storeLater();
    expect(files.size).toBe(1);
    await passTime();
    expect(files.size).toBe(0);
    expect(deletes()).toHaveLength(2);
    expect(waiting()).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("a delete that is refused runs once more, and then the log says so without the name", async () => {
    for (const status of [401, 500]) {
      const once = account({ destroy: [status] });
      await once.call({ assets: MANY });
      await passTime();
      expect(waiting()).toEqual([60 * 1000]);
      await passTime();
      expect(once.files.size).toBe(0);
      expect(once.errors).toEqual([]);

      const twice = account({ destroy: [status, status] });
      await twice.call({ assets: MANY });
      await passTime();
      await passTime();
      expect(waiting()).toEqual([]);
      expect(twice.errors).toHaveLength(1);
      expect(twice.errors[0]).not.toContain("mcp-gallery-archive");
    }
  });

  test("stored under another delivery type than asked is deleted at once, with no link", async () => {
    for (const type of ["upload", "private"]) {
      const { call, files, deletes } = account({ create: (id, store) => { store(type); return json({ public_id: id, type }); } });
      const result = await call({ assets: MANY });
      expect(result.isError).toBe(true);
      expect(result._meta).toBeUndefined();
      expect(deletes().map((d) => d.body["type"])).toEqual([type]);
      expect(files.size).toBe(0);
      expect(waiting()).toEqual([]);
    }
  });
});

describe("a download that has started", () => {
  test("restarts the wait once, for the account that stored the ZIP, and sends nothing", async () => {
    const { call, requests, files } = account();
    const id = String((await call({ assets: MANY }))._meta![ARCHIVE_ID_META_KEY]);
    const first = held.find((h) => !h.cleared)!;
    const sent = requests.length;

    // Another account, a call without a key, and a name this server did not store change nothing.
    const other = new CloudinaryAssetMgmtCore({
      cloud_name: "example-shop", security: { cloudinaryAuth: { api_key: "another-key", api_secret: "another-secret" } },
    });
    const noKey = new CloudinaryAssetMgmtCore({ cloud_name: "example-shop", security: { oauth2: "test-token" } });
    for (const as of [other, noKey]) await call({ download_started: id }, undefined, as);
    await call({ download_started: "spring-catalog/blue-ceramic-mug" });
    expect(first.cleared).toBe(false);

    const answer = await call({ download_started: id });
    expect(answer.content).toEqual([{ type: "text", text: '{"status":"noted"}' }] as never);
    expect(first.cleared).toBe(true);
    const second = held.find((h) => !h.cleared)!;
    // Once only: a ZIP can't be kept alive by repeating the call.
    await call({ download_started: id });
    expect(held.find((h) => !h.cleared)).toBe(second);
    expect(requests).toHaveLength(sent);
    await passTime();
    expect(files.size).toBe(0);
  });
});
