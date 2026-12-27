/**
 * Media on an account's own delivery domain loads from the shared host.
 * The links a user takes away keep the account's domain.
 */
import { expect, test, type Page } from "@playwright/test";
import { CLOUD, DELIVERY_BASES, DETAILS } from "./host/fixtures.mjs";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const CUSTOM_HOST = new URL(DELIVERY_BASES.custom).hostname;
const SHARED = "https://res.cloudinary.com/";
const SHARED_RE = "https://res\\.cloudinary\\.com/";

// Requests that leave the machine are answered here and listed.
let requested: string[] = [];
test.beforeEach(async ({ context }) => {
  requested = [];
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => {
    requested.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
  });
});
const toHost = (host: string) => requested.filter((u) => new URL(u).hostname === host);

async function open(page: Page, params: Record<string, string>) {
  await page.goto("/?" + new URLSearchParams(params).toString());
  return page.locator("#app").contentFrame();
}

async function firstThumb(page: Page, params: Record<string, string>) {
  const app = await open(page, { tool: "search-assets", ...params });
  const first = app.locator("#gallery-grid .card").first();
  await expect(first).toBeVisible();
  return first.locator(".thumb img").getAttribute("src");
}

test.describe("Assets on a custom delivery domain", () => {
  test("local server: thumbnails load from the shared host, under the server's cloud name", async ({ page }) => {
    const src = await firstThumb(page, { delivery: "custom" });
    expect(src).toMatch(new RegExp(`^${SHARED_RE}${CLOUD}/(image|video)/upload/`));
    await expect.poll(() => toHost("res.cloudinary.com").length).toBeGreaterThan(0);
    expect(toHost(CUSTOM_HOST)).toEqual([]);
  });

  test("analytics off: the thumbnails still load from the shared host", async ({ page }) => {
    const src = await firstThumb(page, { delivery: "custom", telemetry: "off" });
    expect(src).toContain(`${SHARED}${CLOUD}/`);
  });

  test("hosted server: the cloud name next to the result is used", async ({ page }) => {
    const src = await firstThumb(page, { delivery: "custom", server: "hosted", cloudMeta: "signed-in-shop" });
    expect(src).toContain(`${SHARED}signed-in-shop/`);
    expect(toHost(CUSTOM_HOST)).toEqual([]);
  });

  test("the cloud name next to the result wins over the one in the page", async ({ page }) => {
    const src = await firstThumb(page, { delivery: "custom", cloudMeta: "signed-in-shop" });
    expect(src).toContain(`${SHARED}signed-in-shop/`);
  });

  test("media the shared host does not serve is tried once at its own URL", async ({ page, context }) => {
    await context.route((url) => url.hostname === "res.cloudinary.com", (route) => {
      requested.push(route.request().url());
      return route.fulfill({ status: 404, contentType: "text/plain", body: "not found" });
    });
    const app = await open(page, { tool: "search-assets", delivery: "custom" });
    const first = app.locator("#gallery-grid .card").first();
    await expect(first.locator(".thumb img")).toHaveAttribute("src", new RegExp("^" + DELIVERY_BASES.custom.replace(/\./g, "\\.")));
    await expect(first.locator(".placeholder")).toHaveCount(0);
    expect(toHost("res.cloudinary.com").length).toBeGreaterThan(0);
  });

  test("media that fails at both URLs gets the placeholder", async ({ page, context }) => {
    await context.route((url) => url.hostname !== "127.0.0.1", (route) =>
      route.fulfill({ status: 404, contentType: "text/plain", body: "not found" }));
    const app = await open(page, { tool: "search-assets", delivery: "custom" });
    const first = app.locator("#gallery-grid .card").first();
    await expect(first.locator(".placeholder")).toHaveCount(1);
  });

  test("hosted server that names no cloud: the URL stays as it is", async ({ page }) => {
    const src = await firstThumb(page, { delivery: "custom", server: "hosted", storage: "off" });
    expect(src).toContain(DELIVERY_BASES.custom);
  });

  test("a cloud name kept in storage is not used to load media", async ({ page }) => {
    await page.addInitScript(() => {
      try { localStorage.setItem("cld-mcp-cloud-name", "someone-elses-shop"); } catch { /* no storage */ }
    });
    const src = await firstThumb(page, { delivery: "custom", server: "hosted" });
    expect(src).toContain(DELIVERY_BASES.custom);
    expect(requested.filter((u) => u.includes("someone-elses-shop"))).toEqual([]);
  });

  test("the details view: the preview moves, the links keep the account's domain", async ({ page }) => {
    const app = await open(page, {
      tool: "get-asset-details",
      args: JSON.stringify({ asset_id: DETAILS.rich.asset_id }),
      delivery: "custom",
    });
    await expect(app.getByRole("heading", { level: 1 })).toHaveText(DETAILS.rich.display_name);
    await expect(app.locator("#preview-still")).toHaveAttribute("src", new RegExp(`^${SHARED_RE}${CLOUD}/`));
    await app.locator("#row-links").click();
    const links = app.locator("#panel-links .link-row a");
    await expect(links.first()).toBeVisible();
    for (const href of await links.evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""))) {
      expect(href).toContain(DELIVERY_BASES.custom);
    }
  });
});

test.describe("Assets on Cloudinary's own hosts", () => {
  for (const delivery of ["shared", "private"] as const) {
    test(`${delivery} delivery: the URL is not touched`, async ({ page }) => {
      const src = await firstThumb(page, { delivery });
      expect(src).toContain(DELIVERY_BASES[delivery]);
    });
  }
});
