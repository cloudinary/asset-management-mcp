/**
 * The server hands an app a thumbnail token only when it lasts an hour at
 * most. The gateway is a stub: no request leaves the machine.
 */
import { expect, test } from "@playwright/test";
import {
  MAX_LIFETIME_S,
  THUMBNAILS_GATEWAY_URL_ENV,
  requestThumbnailAccess,
} from "../../esm/mcp-server/apps/thumbnail-access.js";

const GATEWAY = "https://gateway.example.test";
const ENV = { [THUMBNAILS_GATEWAY_URL_ENV]: GATEWAY };
const CLIENT = { _options: { cloud_name: "example-shop", security: { oauth2: "aaa.bbb.ccc" } } } as never;

async function accessFor(validFor: unknown) {
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    asked.push(String(url));
    return new Response(JSON.stringify({ token: "thumb-token", valid_for: validFor }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  try {
    return { access: await requestThumbnailAccess(CLIENT, undefined, ENV), asked };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("asks the gateway for one hour", async () => {
  const { asked } = await accessFor(3600);
  expect(MAX_LIFETIME_S).toBe(3600);
  expect(asked).toEqual([`${GATEWAY}/v2605/media/thumbnails/token?valid_for=3600`]);
});

test("a token of an hour or less reaches the app", async () => {
  for (const validFor of [3600, 600]) {
    const { access } = await accessFor(validFor);
    expect(access?.token).toBe("thumb-token");
    expect(access?.valid_for).toBe(validFor);
  }
});

test("a token that lasts longer than an hour is dropped", async () => {
  // 172800 is the 48 hours the Console gives when it ignores valid_for.
  for (const validFor of [3601, 172800]) {
    const { access } = await accessFor(validFor);
    expect(access, String(validFor)).toBeNull();
  }
});

test("an answer with no usable lifetime is dropped", async () => {
  for (const validFor of [0, -5, "soon", null]) {
    const { access } = await accessFor(validFor);
    expect(access, String(validFor)).toBeNull();
  }
});
