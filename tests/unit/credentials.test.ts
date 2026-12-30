import { describe, expect, test } from "bun:test";
import { CloudinaryAssetMgmtCore } from "../../src/core.ts";
import { signingCredentials, signInOf } from "../../src/mcp-server/apps/signed-thumbnails.ts";
import { inEnvironment } from "./connect.ts";

const client = (options: object) => new CloudinaryAssetMgmtCore(options as ConstructorParameters<typeof CloudinaryAssetMgmtCore>[0]);
const SIGNED = { cloudName: "demo", apiKey: "test-key", apiSecret: "test-secret" };

describe("the credentials that sign", () => {
  test("are read in both spellings, and from a function", () => inEnvironment({}, async () => {
    for (const cloudinaryAuth of [{ api_key: "test-key", api_secret: "test-secret" }, { apiKey: "test-key", apiSecret: "test-secret" }]) {
      expect(await signingCredentials(client({ cloud_name: "demo", security: { cloudinaryAuth } }))).toEqual(SIGNED);
      expect(await signingCredentials(client({ cloud_name: "demo", security: async () => ({ cloudinaryAuth }) }))).toEqual(SIGNED);
    }
  }));

  test("come from the environment when the client has none", () =>
    inEnvironment({ env: { CLOUDINARY_URL: "cloudinary://test-key:test-secret@demo" } }, async () => {
      expect(await signingCredentials(client({}))).toEqual(SIGNED);
      expect(await signInOf(client({}))).toEqual({ kind: "key", missing: [] });
    }));

  test("are none with an OAuth token, or when one is missing", () => inEnvironment({}, async () => {
    const auth = { cloudinaryAuth: { api_key: "test-key", api_secret: "test-secret" } };
    expect(await signingCredentials(client({ cloud_name: "demo", security: { ...auth, oauth2: "test-token" } }))).toBeNull();
    expect(await signingCredentials(client({ security: auth }))).toBeNull();
    expect(await signingCredentials(client({ cloud_name: "demo", security: { cloudinaryAuth: { api_key: "", api_secret: "test-secret" } } }))).toBeNull();
  }));
});

describe("how the client signs in", () => {
  test("says what is missing", () => inEnvironment({}, async () => {
    expect(await signInOf(client({}))).toEqual({ kind: "none", missing: ["cloud name", "API key", "API secret"] });
    expect(await signInOf(client({ cloud_name: "demo" }))).toEqual({ kind: "none", missing: ["API key", "API secret"] });
  }));

  test("knows an OAuth token of the client and of the environment, which needs a cloud name too", async () => {
    const oauth = { kind: "oauth", missing: [] }, unnamed = { kind: "none", missing: ["cloud name"] };
    await inEnvironment({}, async () => {
      const security = { oauth2: "test-token" };
      expect(await signInOf(client({ cloud_name: "demo", security }))).toEqual(oauth);
      expect(await signInOf(client({ security }))).toEqual(unnamed);
    });
    await inEnvironment({ env: { CLOUDINARY_OAUTH2: "test-token" } }, async () => {
      expect(await signInOf(client({ cloud_name: "demo" }))).toEqual(oauth);
      expect(await signInOf(client({}))).toEqual(unnamed);
    });
  });
});
