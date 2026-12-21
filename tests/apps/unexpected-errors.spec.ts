/*
 * The report of unexpected script errors, shared by the three apps
 * (SHARED_JS_TELEMETRY in src/mcp-server/apps/app-shared.ts). A script error
 * that no code of the app caught is sent as one analytics event,
 * error_code "unexpected", with the error type and where it happened, never
 * the message: a message can hold a customer's file name.
 *
 * The tests throw in the app frame themselves, from functions with known
 * names, the way a bug in a timer or a handler would. Every message holds the
 * word "secret", which no event may hold. Mock data only (host/fixtures.mjs):
 * events are caught in the page and never sent.
 */
import { test, expect, type FrameLocator, type Page } from "@playwright/test";
import { DETAILS } from "./host/fixtures.mjs";

declare global {
  interface Window {
    analyticsEvents: string[];
  }
}

// Nothing may leave the machine.
let leaks: string[] = [];
test.beforeEach(async ({ context }) => {
  leaks = [];
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => {
    leaks.push(route.request().url());
    return route.abort();
  });
});
test.afterEach(() => {
  expect(leaks, "requests that tried to leave the machine").toEqual([]);
});

// The fields of an unexpected-error event, and nothing else.
const FIELDS = [
  "app", "app_version", "cloud_name", "display_mode", "error_code", "error_column", "error_function",
  "error_line", "error_type", "event", "host", "server_mode", "theme", "tool",
];

async function openGallery(page: Page, params: Record<string, string> = {}) {
  await page.goto("/?" + new URLSearchParams(params).toString());
  const app = page.locator("#app").contentFrame();
  await expect(app.locator("#gallery-grid .card").first()).toBeVisible();
  await expect.poll(async () => (await events(page)).map((e) => e["event"])).toContain("rendered");
  return app;
}

async function openDetails(page: Page, asset = DETAILS.rich) {
  const query = new URLSearchParams({ tool: "get-asset-details", args: JSON.stringify({ asset_id: asset.asset_id }) });
  await page.goto("/?" + query.toString());
  const app = page.locator("#app").contentFrame();
  await expect(app.getByRole("heading", { level: 1 })).toHaveText(asset.display_name);
  return app;
}

async function openPicker(page: Page) {
  await page.goto("/?" + new URLSearchParams({ tool: "upload-from-computer", args: "{}" }).toString());
  const app = page.locator("#app").contentFrame();
  await expect(app.locator("#drop-zone")).toBeVisible();
  return app;
}

// Every event so far. None may hold "secret", in its path or in any field.
async function events(page: Page) {
  const urls = await page.evaluate(() => window.analyticsEvents);
  return urls.map((u) => {
    expect(decodeURIComponent(u).toLowerCase(), u).not.toContain("secret");
    const url = new URL(u);
    return { ...Object.fromEntries(url.searchParams), _name: url.pathname.slice(1) } as Record<string, string>;
  });
}

const unexpected = async (page: Page) => (await events(page)).filter((e) => e["error_code"] === "unexpected");
const typeAndPlace = (e: Record<string, string>) => [e["error_type"], e["error_function"]];

// Waits until count events have come, then a little longer for one too many.
async function expectUnexpected(page: Page, count: number) {
  await expect.poll(async () => (await unexpected(page)).length).toBe(count);
  await page.waitForTimeout(300);
  expect(await unexpected(page)).toHaveLength(count);
  return unexpected(page);
}

const inApp = (app: FrameLocator, fn: () => void) => app.locator("body").evaluate(fn);

test("a thrown error sends one event with its type and place, never its message", async ({ page }) => {
  const app = await openGallery(page);
  await inApp(app, () => {
    setTimeout(function failsInTimer() { throw new TypeError("secret file name.png"); });
  });
  const [event] = await expectUnexpected(page, 1);
  expect(event).toMatchObject({
    _name: "mcp_app_gallery_error_unexpected",
    event: "error",
    app: "asset-gallery",
    tool: "search-assets",
    host: "other",
    error_type: "TypeError",
    error_function: "failsInTimer",
  });
  expect(event!["error_line"]).toMatch(/^[1-9][0-9]*$/);
  expect(event!["error_column"]).toMatch(/^[1-9][0-9]*$/);
  const { _name, ...fields } = event!;
  expect(Object.keys(fields).sort()).toEqual(FIELDS);
  // The page is as it was.
  await expect(app.locator("#gallery-grid .card").first()).toBeVisible();
  await expect(app.locator("#error-toast")).toHaveCount(0);
});

test("the place is the app's own function and its line in the page", async ({ page, request }) => {
  const app = await openDetails(page);
  // assetName reads a field of the asset it gets: null throws there.
  await inApp(app, () => { setTimeout(() => (window as any).assetName(null)); });
  const [event] = await expectUnexpected(page, 1);
  expect(typeAndPlace(event!)).toEqual(["TypeError", "assetName"]);
  const lines = (await (await request.get("/app?tool=get-asset-details")).text()).split("\n");
  // Lines count from 1, and the throw is on the line after the declaration.
  expect(Number(event!["error_line"])).toBe(lines.findIndex((l) => l.startsWith("function assetName(")) + 2);
});

test("the same error twice sends one event", async ({ page }) => {
  const app = await openDetails(page);
  await inApp(app, () => {
    function failsTwice() { throw new RangeError("secret same file.png"); }
    setTimeout(failsTwice);
    setTimeout(failsTwice);
  });
  const got = await expectUnexpected(page, 1);
  expect(got.map(typeAndPlace)).toEqual([["RangeError", "failsTwice"]]);
  expect(got[0]!["_name"]).toBe("mcp_app_details_error_unexpected");
});

test("a view sends three at most; a type outside the list is other", async ({ page }) => {
  const app = await openDetails(page);
  await inApp(app, () => {
    [
      function bugOne() { throw new TypeError("secret 1.png"); },
      function bugTwo() { throw new Error("secret 2.png"); },
      function bugThree() { throw new ReferenceError("secret 3.png"); },
      function bugFour() { throw new SyntaxError("secret 4.png"); },
      function bugFive() { throw new TypeError("secret 5.png"); },
    ].forEach((f) => setTimeout(f));
  });
  const got = await expectUnexpected(page, 3);
  expect(got.map(typeAndPlace)).toEqual([["TypeError", "bugOne"], ["other", "bugTwo"], ["ReferenceError", "bugThree"]]);
});

test("a rejection that nothing handles is sent; one the app handles is not", async ({ page }) => {
  const app = await openPicker(page);
  await inApp(app, () => {
    function rejectsHandled() { Promise.reject(new TypeError("secret handled.png")).catch(() => {}); }
    function rejectsUnhandled() { Promise.reject(new SyntaxError("secret rejected.png")); }
    rejectsHandled();
    rejectsUnhandled();
    // Not an Error: no type and no place to send.
    Promise.reject("secret plain value");
  });
  const got = await expectUnexpected(page, 2);
  expect(got[0]).toMatchObject({ _name: "mcp_app_upload_error_unexpected", error_type: "SyntaxError", error_function: "rejectsUnhandled" });
  expect(got[1]).toMatchObject({ error_type: "other", error_function: "", error_line: "", error_column: "" });
});

test("an error in a handler for host messages, which the SDK catches, is sent too", async ({ page }) => {
  const app = await openGallery(page);
  await inApp(app, () => {
    (window as any).app.addEventListener("hostcontextchanged", function failsOnHostContext() {
      throw new TypeError("secret host context.png");
    });
  });
  await page.evaluate(() => (window as any).post({ method: "ui/notifications/host-context-changed", params: { theme: "light" } }));
  const got = await expectUnexpected(page, 1);
  expect(got.map(typeAndPlace)).toEqual([["TypeError", "failsOnHostContext"]]);
});

test("an image or preview that fails to load is not an unexpected error", async ({ page }) => {
  // The linen tote bag's thumbnail answers 404 (BROKEN_THUMBNAILS).
  const app = await openGallery(page);
  await expect(app.getByRole("option", { name: /^Linen tote bag/ }).locator(".placeholder")).toBeVisible();
  await page.waitForTimeout(300);
  expect(await unexpected(page)).toEqual([]);

  // A preview that needs an access token answers 401.
  await openDetails(page, DETAILS.tokenOnly);
  await expect.poll(async () => (await events(page)).map((e) => e["error_code"])).toContain("preview_restricted");
  await page.waitForTimeout(300);
  expect(await unexpected(page)).toEqual([]);
});

test("a Download the host refuses is said, and is not an unexpected error", async ({ page }) => {
  const app = await openGallery(page);
  await inApp(app, () => {
    (window as any).app.openLink = () => Promise.reject(new Error("The host did not open the secret link."));
  });
  const mug = app.getByRole("option", { name: /^Blue ceramic mug/ });
  await mug.hover();
  await mug.getByRole("button", { name: "More actions" }).click();
  await app.getByRole("menuitem", { name: "Download" }).click();
  await expect(app.locator("#error-toast .error-toast-title")).toHaveText("Download Failed");
  await expect.poll(async () => (await events(page)).map((e) => e["error_code"])).toContain("open_link_failed");
  await page.waitForTimeout(300);
  expect(await unexpected(page)).toEqual([]);
});

test("with analytics off nothing is sent", async ({ page }) => {
  await page.goto("/?" + new URLSearchParams({ telemetry: "off" }).toString());
  const app = page.locator("#app").contentFrame();
  await expect(app.locator("#gallery-grid .card").first()).toBeVisible();
  await inApp(app, () => {
    setTimeout(function failsWithAnalyticsOff() { throw new TypeError("secret off.png"); });
    Promise.reject(new RangeError("secret off.png"));
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.analyticsEvents)).toEqual([]);
});
