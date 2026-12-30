import { describe, expect, test } from "bun:test";
import { deliverySignature, SIGNED_URLS_META_KEY, signedThumbnailUrl } from "../../src/mcp-server/apps/signed-thumbnails.ts";
import { buildInstructions } from "../../src/mcp-server/server-info.ts";
import { connect, inEnvironment } from "./connect.ts";

const mug = { public_id: "catalog/blue mug", resource_type: "image", type: "authenticated", version: 1767225600, format: "png" };
const sign = (asset: object) => signedThumbnailUrl({ ...mug, ...asset }, "demo", "test-secret");

describe("a signed preview", () => {
  test("has the signature of the example in the documentation", () => {
    // https://cloudinary.com/documentation/delivery_url_signatures
    expect(deliverySignature("c_fill,w_300,h_250/e_grayscale/sample-authenticated.png", "abcd")).toBe("iDy_JeBq");
  });

  test("covers all that follows the signature, with the version", () => {
    const [, signature, path] = /\/s--(.{8})--\/(.+)$/.exec(sign({})!)!;
    expect(path).toEndWith("/v1767225600/catalog/blue%20mug.png");
    expect(signature).toBe(deliverySignature(path!, "test-secret"));
  });

  test("is made only for a restricted asset, and never opens the original file", () => {
    expect(sign({ type: "upload" })).toBeNull();
    expect(sign({ type: "private" })).toBeNull();
    expect(sign({ version: undefined })).toBeNull();
    expect(sign({ resource_type: "raw" })).toBeNull();
    // The same signature would open the path as a video.
    expect(sign({ format: "mp4" })).toBeNull();
    for (const format of ["png", "jpg", "pdf"]) expect(sign({ format })).toMatch(/,f_(jpg|png),q_auto\/v/);
    expect(sign({ resource_type: "video", format: "mp4" })).toContain("so_auto,f_jpg");
  });

  test("reaches the app in _meta, and its text tells only how many", () => inEnvironment({}, async () => {
    const { call } = await connect();
    const result = await call("get-signed-thumbnails", { assets: [mug, { ...mug, type: "upload" }] });
    expect(result._meta![SIGNED_URLS_META_KEY]).toEqual([sign({}), null]);
    expect(result.content).toEqual([{ type: "text", text: '{"signed":1}' }]);
  }));

  test("needs an API key and secret", () => inEnvironment({}, async () => {
    const { call } = await connect({ signIn: "oauth" });
    const result = await call("get-signed-thumbnails", { assets: [mug] });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("s--");
  }));
});

describe("the server instructions", () => {
  const VIEWS = "- Interactive views:";

  test("name the tools with a view, without the picker, which shows no result", () => {
    const text = buildInstructions(new Set(["search-assets", "upload-from-device", "get-asset-details"]));
    expect(text).toContain("search-assets and get-asset-details can show their result");
    expect(text.slice(text.indexOf(VIEWS))).not.toContain("upload-from-device");
  });

  test("say nothing about views without one, and speak of clicking only with a gallery", () => {
    expect(buildInstructions()).not.toContain(VIEWS);
    expect(buildInstructions()).not.toContain("Click one");
    expect(buildInstructions(new Set(["get-asset-details"]))).not.toContain("Click one");
    expect(buildInstructions(new Set(["list-images"]))).toContain("Click one");
  });

  test("say nothing about views to a client that shows none", () => inEnvironment({}, async () => {
    expect((await connect({ views: "no" })).instructions).not.toContain(VIEWS);
    expect((await connect({ views: "yes" })).instructions).toContain(VIEWS);
  }));
});
