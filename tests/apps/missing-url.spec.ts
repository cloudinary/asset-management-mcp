/**
 * A search that names its own fields returns no secure_url, and a search
 * that finds nothing leaves an empty view in the chat. The gallery builds
 * the missing delivery URL itself, and shows the empty result as one line.
 */
import { expect, test, type Page } from "@playwright/test";
import { CLOUD } from "./host/fixtures.mjs";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

// Requests to the shared delivery host are answered here and listed.
// Anything else that tries to leave the machine fails the test.
let delivered: string[] = [];
let leaks: string[] = [];
test.beforeEach(async ({ context }) => {
  delivered = [];
  leaks = [];
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => {
    const url = route.request().url();
    if (new URL(url).hostname === "res.cloudinary.com") {
      delivered.push(url);
      return route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
    }
    leaks.push(url);
    return route.abort();
  });
});
test.afterEach(() => {
  expect(leaks, "requests that tried to leave the machine").toEqual([]);
});

const SOME_FIELDS = JSON.stringify({ request: { fields: "tags,filename,format" } });

async function open(page: Page, params: Record<string, string>) {
  await page.goto("/?" + new URLSearchParams(params).toString());
  return page.locator("#app").contentFrame();
}

test.describe("A result without delivery URLs", () => {
  test("local server: the thumbnails come from the cloud name the server wrote into the page", async ({ page }) => {
    const app = await open(page, { tool: "search-assets", args: SOME_FIELDS });
    const first = app.locator("#gallery-grid .card").first();
    await expect(first).toBeVisible();
    const src = await first.locator(".thumb img").getAttribute("src");
    expect(src).toMatch(new RegExp(`^https://res\\.cloudinary\\.com/${CLOUD}/(image|video)/upload/`));
    await expect(first.locator(".placeholder")).toHaveCount(0);
    await expect.poll(() => delivered.length).toBeGreaterThan(0);
  });

  test("analytics off: the thumbnails are still built", async ({ page }) => {
    const app = await open(page, { tool: "search-assets", args: SOME_FIELDS, telemetry: "off" });
    const first = app.locator("#gallery-grid .card").first();
    await expect(first).toBeVisible();
    expect(await first.locator(".thumb img").getAttribute("src"))
      .toContain(`https://res.cloudinary.com/${CLOUD}/`);
  });

  test("hosted server: the cloud name next to the result is used", async ({ page }) => {
    const app = await open(page, { tool: "search-assets", args: SOME_FIELDS, server: "hosted", cloudMeta: "signed-in-shop" });
    const first = app.locator("#gallery-grid .card").first();
    await expect(first).toBeVisible();
    expect(await first.locator(".thumb img").getAttribute("src"))
      .toContain("https://res.cloudinary.com/signed-in-shop/");
  });

  test("hosted server that names no cloud: the placeholder, as before", async ({ page }) => {
    const app = await open(page, { tool: "search-assets", args: SOME_FIELDS, server: "hosted", storage: "off" });
    const first = app.locator("#gallery-grid .card").first();
    await expect(first).toBeVisible();
    await expect(first.locator(".thumb img")).toHaveCount(0);
    expect(delivered).toEqual([]);
  });
});

test.describe("An empty result", () => {
  test("is one short line with Refresh", async ({ page }) => {
    const app = await open(page, { tool: "list-images", args: JSON.stringify({ prefix: "no-such-folder/" }) });
    await expect(app.getByText("No assets found.")).toBeVisible();
    await expect(app.locator("#refresh-btn")).toBeVisible();
    const box = await app.locator(".empty-line").boundingBox();
    expect(box!.height).toBeLessThan(60);
    // The height the app asks the host for is the line's, not the gallery's minimum.
    await expect.poll(async () => {
      const sizes = await page.evaluate(() =>
        window.hostLog.filter((e: { method: string }) => e.method === "ui/notifications/size-changed"));
      const last = sizes[sizes.length - 1] as { params?: { height?: number } } | undefined;
      return last?.params?.height ?? 999;
    }).toBeLessThan(70);
  });

  const EMPTY = { tool: "list-images", args: JSON.stringify({ prefix: "no-such-folder/" }) };
  const lastHeight = (page: Page) => page.evaluate(() => {
    const sizes = window.hostLog.filter((e: { method: string }) => e.method === "ui/notifications/size-changed");
    const last = sizes[sizes.length - 1] as { params?: { height?: number } } | undefined;
    return last?.params?.height ?? 999;
  });

  test("steps aside when a gallery with results opens right after it, and stays aside after a reload", async ({ page, context }) => {
    const empty = await open(page, EMPTY);
    await expect(empty.getByText("No assets found.")).toBeVisible();

    const second = await context.newPage();
    const results = await open(second, { tool: "search-assets" });
    await expect(results.locator("#gallery-grid .card").first()).toBeVisible();

    await expect(empty.getByText("No assets found.")).toBeHidden();
    await expect.poll(() => lastHeight(page)).toBe(1);
    // The results stay as they are.
    await expect(results.locator("#gallery-grid .card").first()).toBeVisible();

    await page.evaluate(() => window.reloadApp());
    await expect(page.locator("#app").contentFrame().getByText("No assets found.")).toBeHidden();
  });

  test("stays when the results were there first", async ({ page, context }) => {
    const first = await context.newPage();
    const results = await open(first, { tool: "search-assets" });
    await expect(results.locator("#gallery-grid .card").first()).toBeVisible();

    const empty = await open(page, EMPTY);
    await expect(empty.getByText("No assets found.")).toBeVisible();
    // A Refresh of the older gallery says nothing to the others.
    await results.locator("#refresh-btn").click();
    await expect(results.locator("#gallery-grid .card").first()).toBeVisible();
    await page.waitForTimeout(300);
    await expect(empty.getByText("No assets found.")).toBeVisible();
  });
});
