/*
 * The asset gallery app, driven in a browser inside the local test host.
 * Each test guards something that broke once or is costly to get wrong.
 */
import { test, expect, type FrameLocator, type Page } from "@playwright/test";
import { ALL_ASSETS, CLOUD, DEFAULT_ARGS, GATEWAY_THUMBS_PATH, THUMBNAIL_ACCESS_TOOL, THUMB_TOKEN, VIDEO_VARIANT } from "./host/fixtures.mjs";

type HostMessage = { method: string; params: any };

declare global {
  interface Window {
    hostLog: HostMessage[];
    analyticsEvents: string[];
    __MCP_TELEMETRY__?: unknown;
  }
}

// The event name is the path: mcp_app_<app>_<what happened>.
const ANALYTICS_ENDPOINT = "https://analytics-api.cloudinary.com/mcp_app_gallery_";

// Nothing may leave the machine: not an analytics event, not a request to
// Cloudinary. The host page stubs analytics; this catches anything it misses.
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

async function openGallery(page: Page, params: Record<string, string> = {}) {
  await page.goto("/?" + new URLSearchParams(params).toString());
  const app = page.locator("#app").contentFrame();
  await expect(app.locator("#gallery-grid .card").first()).toBeVisible();
  return app;
}

function hostMessages(page: Page, method: string): Promise<HostMessage[]> {
  return page.evaluate((m) => window.hostLog.filter((e) => e.method === m), method);
}

async function analyticsEvents(page: Page) {
  const urls = await page.evaluate(() => window.analyticsEvents);
  return urls.map((u) => {
    expect(u.startsWith(ANALYTICS_ENDPOINT), u).toBe(true);
    const url = new URL(u);
    return { ...Object.fromEntries(url.searchParams), _name: url.pathname.slice(1) };
  });
}

// What the first page's answer said the next cursor is.
async function firstCursor(page: Page, name: string, args: unknown): Promise<string> {
  const res = await page.request.post("/call", { data: { name, arguments: args } });
  const body = JSON.parse((await res.json()).content[0].text);
  expect(body.next_cursor).toBeTruthy();
  return body.next_cursor;
}

// App-only tool the gallery calls to get signed thumbnails for authenticated assets.
const SIGN_TOOL = "get-signed-thumbnails";

const card = (app: FrameLocator, name: string) =>
  app.getByRole("option", { name: new RegExp("^" + name) });

test.describe("Load more", () => {
  test("resends the original search arguments with the cursor", async ({ page }) => {
    const original = DEFAULT_ARGS["search-assets"];
    const app = await openGallery(page);
    await expect(app.locator("#gallery-grid .card")).toHaveCount(24);
    const cursor = await firstCursor(page, "search-assets", original);

    await app.locator("#load-more-btn").click();
    await expect(app.locator("#gallery-grid .card")).toHaveCount(30);

    const all = await hostMessages(page, "tools/call");
    // The gallery also asks the server once to sign thumbnails for its
    // authenticated assets, and for nothing else.
    const signing = all.filter((c) => c.params.name === SIGN_TOOL);
    expect(signing).toHaveLength(1);
    expect(signing[0]!.params.arguments.assets.map((a: { type: string }) => a.type)).toEqual(["authenticated"]);
    const calls = all.filter((c) => c.params.name !== SIGN_TOOL);
    expect(calls).toHaveLength(1);
    // The SDK adds _meta.progressToken to a tool call; the test is about
    // the tool and its arguments.
    const { name, arguments: sent } = calls[0]!.params;
    expect({ name, arguments: sent }).toEqual({
      name: "search-assets",
      arguments: { request: { ...original.request, next_cursor: cursor, max_results: 30 } },
    });
    // A cursor sent alone would bring in assets outside the search.
    await expect(app.getByText("Archived banner")).toHaveCount(0);
    await expect(app.locator("#load-more-btn")).toHaveCount(0);
  });

  test("keeps a list tool's filters too", async ({ page }) => {
    const args = { max_results: 10, prefix: "spring-catalog/" };
    const app = await openGallery(page, { tool: "list-images", args: JSON.stringify(args) });
    await expect(app.locator("#gallery-grid .card")).toHaveCount(10);
    const cursor = await firstCursor(page, "list-images", args);

    await app.locator("#load-more-btn").click();
    await expect(app.locator("#gallery-grid .card")).toHaveCount(27);

    const calls = (await hostMessages(page, "tools/call")).filter((c) => c.params.name !== SIGN_TOOL);
    expect(calls.map((c) => ({ name: c.params.name, arguments: c.params.arguments }))).toEqual([
      { name: "list-images", arguments: { ...args, next_cursor: cursor, max_results: 30 } },
    ]);
  });
});

test.describe("Count badge and Select all", () => {
  test("search results: the total is known", async ({ page }) => {
    const app = await openGallery(page);
    const badge = app.locator("#count-badge");
    const selectAll = app.locator("#select-all-btn");
    const count = app.locator("#select-count");

    await expect(badge).toHaveText("30 assets");
    await expect(selectAll).toHaveText("Select 24 loaded");
    await selectAll.click();
    await expect(selectAll).toHaveText("Deselect all");
    await expect(count).toHaveText("24 of 30 assets selected");
    await selectAll.click();
    await expect(app.locator("#select-bar-wrap")).toBeHidden();
    await expect(selectAll).toHaveText("Select 24 loaded");

    await app.locator("#load-more-btn").click();
    await expect(app.locator("#gallery-grid .card")).toHaveCount(30);
    await expect(badge).toHaveText("30 assets");
    await expect(selectAll).toHaveText("Select all");
    await selectAll.click();
    await expect(count).toHaveText("30 assets selected");
  });

  test("list results: no total, so the badge shows a plus until the last page", async ({ page }) => {
    const app = await openGallery(page, { tool: "list-images" });
    const badge = app.locator("#count-badge");
    const selectAll = app.locator("#select-all-btn");

    await expect(badge).toHaveText("10+ assets");
    await expect(selectAll).toHaveText("Select 10 loaded");
    await selectAll.click();
    await expect(app.locator("#select-count")).toHaveText("10 images selected");

    await app.locator("#load-more-btn").click();
    await expect(app.locator("#gallery-grid .card")).toHaveCount(31);
    await expect(badge).toHaveText("31 assets");
    await expect(selectAll).toHaveText("Select all");
  });
});

test("a restricted asset with a failed thumbnail shows a lock; a normal one does not", async ({ page }) => {
  const app = await openGallery(page);
  const lamp = card(app, "Unreleased desk lamp");
  const tote = card(app, "Linen tote bag");
  const mug = card(app, "Blue ceramic mug");

  await expect(lamp.locator(".lock-placeholder")).toBeVisible();
  await expect(lamp.locator(".lock-placeholder")).toHaveText("Restricted");
  await expect(lamp).toHaveAttribute("aria-label", /restricted, no preview$/);

  await expect(tote.locator(".placeholder")).toBeVisible();
  await expect(tote.locator(".lock-placeholder")).toHaveCount(0);
  await expect(tote).not.toHaveAttribute("aria-label", /restricted/);

  await expect(mug.locator("img")).toBeVisible();
  await expect(mug.locator(".lock-placeholder, .placeholder")).toHaveCount(0);
});

test("an authenticated asset: no optimized URL, and Download opens its signed URL as it is", async ({ page }) => {
  const app = await openGallery(page);
  const lamp = card(app, "Unreleased desk lamp");
  await lamp.hover();
  await lamp.getByRole("button", { name: "More actions" }).click();
  const menu = app.getByRole("menu", { name: "Actions" });
  await expect(menu.getByRole("menuitem", { name: "Copy URL", exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Copy optimized URL" })).toHaveCount(0);

  await menu.getByRole("menuitem", { name: "Download" }).click();
  await expect.poll(async () => (await hostMessages(page, "ui/open-link")).length).toBe(1);
  const [opened] = await hostMessages(page, "ui/open-link");
  // A flag added after the signature would break it.
  expect(opened!.params.url).toContain("/authenticated/s--");
  expect(opened!.params.url).not.toContain("fl_attachment");

  // A public asset still gets both.
  const mug = card(app, "Blue ceramic mug");
  await mug.hover();
  await mug.getByRole("button", { name: "More actions" }).click();
  await expect(app.getByRole("menuitem", { name: "Copy optimized URL" })).toBeVisible();
  await app.getByRole("menuitem", { name: "Download" }).click();
  await expect.poll(async () => (await hostMessages(page, "ui/open-link")).length).toBe(2);
  expect((await hostMessages(page, "ui/open-link"))[1]!.params.url).toContain("fl_attachment");
});

test.describe("An asset that needs an access token", () => {
  const REASON = "This asset has restricted access. Open it in the Console.";
  const embargo = { args: JSON.stringify({ request: { expression: "tags=embargo", max_results: 24 } }) };
  const openMenu = async (app: FrameLocator, name: string) => {
    await card(app, name).hover();
    await card(app, name).getByRole("button", { name: "More actions" }).click();
    return app.getByRole("menu", { name: "Actions" });
  };

  test("its Download and URL copies are greyed with the reason; a public asset keeps them", async ({ page }) => {
    const app = await openGallery(page, embargo);
    let menu = await openMenu(app, "Embargoed lookbook");
    await expect(menu.getByRole("menuitem")).toHaveText(
      ["Open in Console", "Download", "Copy URL", "Copy optimized URL", "Copy API response"]);
    for (const name of ["Download", "Copy URL", "Copy optimized URL"]) {
      const item = menu.getByRole("menuitem", { name, exact: true });
      await expect(item).toHaveAttribute("aria-disabled", "true");
      await expect(item).toHaveAttribute("title", REASON);
      await expect(item).toHaveAccessibleDescription(REASON);
      // Still a real button: the keyboard reaches it and its reason.
      await expect(item).not.toHaveAttribute("disabled");
      // Playwright refuses to click an aria-disabled element unless forced.
      await item.click({ force: true });
    }
    // The clicks did nothing: the menu is open, no link opened, no toast.
    await expect(menu).toBeVisible();
    expect(await hostMessages(page, "ui/open-link")).toEqual([]);
    await expect(app.locator('#gallery-toast[role="status"]')).toHaveText("");
    for (const name of ["Open in Console", "Copy API response"]) {
      await expect(menu.getByRole("menuitem", { name })).not.toHaveAttribute("aria-disabled");
    }
    // Arrow keys pass over a greyed item like any other.
    await menu.getByRole("menuitem", { name: "Open in Console" }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "Download" })).toBeFocused();
    await page.keyboard.press("Enter");
    expect(await hostMessages(page, "ui/open-link")).toEqual([]);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await hostMessages(page, "ui/open-link")).length).toBe(1);
    expect((await hostMessages(page, "ui/open-link"))[0]!.params.url).toContain("console.cloudinary.com");

    // A public asset, and one whose anonymous window is open, keep every action.
    for (const name of ["Lookbook cover", "Launch teaser"]) {
      menu = await openMenu(app, name);
      await expect(menu.getByRole("menuitem")).toHaveCount(5);
      await expect(menu.locator('[aria-disabled="true"]')).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
    await (await openMenu(app, "Lookbook cover")).getByRole("menuitem", { name: "Download" }).click();
    await expect.poll(async () => (await hostMessages(page, "ui/open-link")).length).toBe(2);
    expect((await hostMessages(page, "ui/open-link"))[1]!.params.url).toContain("fl_attachment");
  });

  test("the selection bar skips it and says how many were skipped", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const app = await openGallery(page, embargo);
    const download = app.locator("#bar-download");
    const toast = app.locator('#gallery-toast[role="status"]');
    const copyMenu = async () => {
      await app.locator('[data-menu="selection"]').click();
      return app.getByRole("menu", { name: "Copy" });
    };

    // Only restricted assets selected: nothing to download or to copy a URL of.
    await card(app, "Embargoed lookbook").locator(".name").click();
    await card(app, "Embargoed price sheet").locator(".name").click();
    await expect(download).toHaveAttribute("aria-disabled", "true");
    await expect(download).toHaveAttribute("title", REASON);
    await expect(download).toHaveAccessibleDescription(REASON);
    await download.click({ force: true });
    let menu = await copyMenu();
    await expect(menu.getByRole("menuitem", { name: "Original URLs" })).toHaveAttribute("aria-disabled", "true");
    await expect(menu.getByRole("menuitem", { name: "Optimized URLs" })).toHaveAccessibleDescription(REASON);
    await expect(menu.getByRole("menuitem", { name: "API response" })).not.toHaveAttribute("aria-disabled");
    await menu.getByRole("menuitem", { name: "Original URLs" }).click({ force: true });
    await expect(toast).toHaveText("");
    await page.keyboard.press("Escape");
    expect((await hostMessages(page, "tools/call")).filter((c) => c.params.name === "generate-archive")).toEqual([]);
    expect(await hostMessages(page, "ui/open-link")).toEqual([]);

    // One public asset joins: the actions run on it alone.
    await card(app, "Lookbook cover").locator(".name").click();
    await expect(download).not.toHaveAttribute("aria-disabled");
    await expect(download).not.toHaveAttribute("title");
    menu = await copyMenu();
    await expect(menu.locator('[aria-disabled="true"]')).toHaveCount(0);
    await menu.getByRole("menuitem", { name: "Original URLs" }).click();
    await expect(toast).toHaveText("URL copied (2 restricted assets skipped)");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/\/embargo\/lookbook-cover\.jpg$/);
    expect(copied).not.toContain("embargoed");

    await download.click();
    await expect(toast).toHaveText("Downloading Lookbook cover (2 restricted assets skipped)");
    await expect.poll(async () => (await hostMessages(page, "ui/open-link")).length).toBe(1);
    expect((await hostMessages(page, "ui/open-link"))[0]!.params.url).toContain("/embargo/lookbook-cover.jpg");
  });
});

test.describe("Selection and the host", () => {
  test("a host that takes model context gets the selection, and there is no Send to chat", async ({ page }) => {
    const app = await openGallery(page);
    const mug = card(app, "Blue ceramic mug");
    await mug.locator(".name").click();
    await expect(mug).toHaveAttribute("aria-selected", "true");

    await expect(app.locator("#select-note")).toHaveText("The assistant can see your selection, just ask");
    await expect(app.locator("#bar-send")).toHaveCount(0);
    await expect(app.locator("[data-send]")).toHaveCount(0);

    await expect.poll(() => hostMessages(page, "ui/update-model-context")).toHaveLength(1);
    const [update] = await hostMessages(page, "ui/update-model-context");
    expect(update!.params.content[0].type).toBe("text");
    expect(update!.params.content[0].text).toContain("The user selected this asset");
    expect(update!.params.content[0].text).toContain("Blue ceramic mug");
    expect(await hostMessages(page, "ui/message")).toEqual([]);
  });

  test("a host that answers ui/message with 'method not found' gets Send to chat greyed out, with the reason", async ({ page }) => {
    const app = await openGallery(page, { modelContext: "0", message: "0" });
    await card(app, "Blue ceramic mug").locator(".name").click();
    const send = app.locator("#bar-send");
    await expect(send).not.toHaveAttribute("aria-disabled", "true");

    await send.click();
    await expect(send).toHaveAttribute("aria-disabled", "true");
    await expect(send).toHaveAttribute("title", /does not accept messages from the app/);
    // No red error: the toast says what to do instead.
    await expect(app.locator("#error-toast")).toHaveCount(0);

    // A greyed control sends nothing more.
    await send.click({ force: true });
    expect(await hostMessages(page, "ui/message")).toHaveLength(1);
  });

  test("a host without it gets Send to chat, which sends a text-only ui/message", async ({ page }) => {
    const app = await openGallery(page, { modelContext: "0" });
    const mug = card(app, "Blue ceramic mug");
    await mug.locator(".name").click();

    await expect(app.locator("#bar-send")).toContainText("Send to chat");
    await expect(app.locator("#select-note")).toHaveCount(0);
    await expect(mug.locator("[data-send]")).toHaveCount(1);

    await app.locator("#bar-send").click();
    await expect.poll(() => hostMessages(page, "ui/message")).toHaveLength(1);
    const [message] = await hostMessages(page, "ui/message");
    const content: { type: string; text?: string }[] = message!.params.content;
    expect(message!.params.role).toBe("user");
    expect(content.length).toBeGreaterThan(0);
    expect(content.every((c) => c.type === "text")).toBe(true);
    const asset = ALL_ASSETS.find((a) => a.display_name === "Blue ceramic mug")!;
    expect(content[0]!.text).toContain("Blue ceramic mug");
    expect(content[0]!.text).toContain(asset.secure_url);

    // Give a debounced context update time to show up, if one were sent.
    await page.waitForTimeout(600);
    expect(await hostMessages(page, "ui/update-model-context")).toEqual([]);
  });
});

test("keyboard: arrows move between cards, one Tab stop, Shift+F10 opens the menu", async ({ page }) => {
  const app = await openGallery(page);
  const activeCards = app.locator('#gallery-grid .card[tabindex="0"]');
  await expect(activeCards).toHaveCount(1);

  // Tab enters the grid on one card, visits its own button, then leaves.
  await app.locator("#select-all-btn").focus();
  await page.keyboard.press("Tab");
  await expect(app.locator("#card-0")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(app.locator("#card-0 [data-menu]")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(app.locator("#load-more-btn")).toBeFocused();

  await app.locator("#card-0").focus();
  await page.keyboard.press("ArrowRight");
  await expect(app.locator("#card-1")).toBeFocused();
  await expect(app.locator("#card-1")).toHaveAttribute("tabindex", "0");
  await expect(app.locator("#card-0")).toHaveAttribute("tabindex", "-1");

  // Cards per row come from the layout, the same way a user sees them.
  const cols = await app.locator("#gallery-grid").evaluate((grid) => {
    const cards = Array.from(grid.querySelectorAll<HTMLElement>(".card"));
    return cards.filter((c) => c.offsetTop === cards[0]!.offsetTop).length;
  });
  expect(cols).toBeGreaterThan(1);
  await page.keyboard.press("ArrowDown");
  await expect(app.locator(`#card-${1 + cols}`)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(app.locator("#card-1")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(app.locator("#card-0")).toBeFocused();
  await page.keyboard.press("End");
  await expect(app.locator("#card-23")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(app.locator("#card-0")).toBeFocused();
  await expect(activeCards).toHaveCount(1);

  await page.keyboard.press("Shift+F10");
  const menu = app.getByRole("menu", { name: "Actions" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(app.locator("#card-0 [data-menu]")).toBeFocused();
  await expect(app.locator("#card-0 [data-menu]")).toHaveAttribute("aria-expanded", "false");
});

test.describe("Usage analytics", () => {
  // Values from the fixtures that must never appear in an event.
  const forbidden = [
    ...new Set(ALL_ASSETS.flatMap((a) => [
      a.display_name, a.public_id, a.asset_id, a.secure_url, ...a.tags,
    ])),
    DEFAULT_ARGS["search-assets"].request.expression,
  ].map((s) => s.toLowerCase());

  test("events fire for render and actions, and carry no asset details", async ({ page }) => {
    const app = await openGallery(page);
    await expect.poll(async () => (await analyticsEvents(page)).map((e) => e["event"])).toContain("rendered");

    await app.locator("#select-all-btn").click();
    await app.locator("#load-more-btn").click();
    await expect(app.locator("#gallery-grid .card")).toHaveCount(30);
    await expect.poll(async () => (await analyticsEvents(page)).map((e) => e["action"]))
      .toEqual(expect.arrayContaining(["select_all", "load_more"]));
    // The path names the event, as Cloudinary's other clients do.
    expect((await analyticsEvents(page)).map((e) => e["_name"])).toEqual(expect.arrayContaining([
      "mcp_app_gallery_rendered", "mcp_app_gallery_select_all", "mcp_app_gallery_load_more",
    ]));

    const events = await analyticsEvents(page);
    for (const event of events) {
      for (const [key, value] of Object.entries(event)) {
        const v = String(value).toLowerCase();
        for (const f of forbidden) expect(v.includes(f), `${key}=${value} holds "${f}"`).toBe(false);
      }
    }
  });

  test("with CLOUDINARY_MCP_TELEMETRY=off no event fires", async ({ page }) => {
    const app = await openGallery(page, { telemetry: "off" });
    expect(await app.locator("body").evaluate(() => window.__MCP_TELEMETRY__)).toEqual({ enabled: false });

    await app.locator("#select-all-btn").click();
    await app.locator("#load-more-btn").click();
    await expect(app.locator("#gallery-grid .card")).toHaveCount(30);
    // Events are sent at once; a short wait covers any late one.
    await page.waitForTimeout(500);
    expect(await analyticsEvents(page)).toEqual([]);
  });

  test("the CSP lists the analytics origin only while analytics is on", async ({ request }) => {
    const on = await (await request.get("/resource?tool=search-assets")).json();
    const off = await (await request.get("/resource?tool=search-assets&telemetry=off")).json();
    expect(on._meta.ui.csp.connectDomains).toEqual(["https://analytics-api.cloudinary.com"]);
    expect(off._meta.ui.csp).not.toHaveProperty("connectDomains");
    expect(off._meta.ui.csp.resourceDomains).toEqual(on._meta.ui.csp.resourceDomains);
  });
});

// A video card plays a short muted clip while the pointer rests on it or it
// holds the keyboard focus. The clip is a video variant of the thumbnail
// service on the gateway, so it exists only with hosted thumbnails on.
test.describe("Video hover preview", () => {
  const hosted = { mode: "hosted" };
  const VIDEO = "Walnut chair spin";
  const clip = (app: FrameLocator, name = VIDEO) => card(app, name).locator("video.thumb-preview");
  const playing = (app: FrameLocator) =>
    clip(app).evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0 && v.muted);
  // Every request the page made for a clip.
  const clipRequests = (page: Page) => {
    const seen: string[] = [];
    page.on("request", (r) => { if (new URL(r.url()).pathname.endsWith("/" + VIDEO_VARIANT)) seen.push(r.url()); });
    return seen;
  };
  // Long enough for the wait before a clip starts, and for its request.
  const settle = (page: Page) => page.waitForTimeout(900);

  test("the clip starts when the pointer rests on a video card and stops when it leaves", async ({ page }) => {
    const seen = clipRequests(page);
    const app = await openGallery(page, hosted);
    const base = new URL(page.url()).origin + GATEWAY_THUMBS_PATH;
    const asset = ALL_ASSETS.find((a) => a.display_name === VIDEO)!;
    const thumb = card(app, VIDEO).locator(".thumb");
    await expect(thumb.locator("img")).toHaveAttribute("src", /grid_landscape\?/);
    expect(seen).toEqual([]);

    await card(app, VIDEO).hover();
    await expect(clip(app)).toHaveCount(1);
    const src = new URL((await clip(app).getAttribute("src"))!);
    expect(src.origin + src.pathname).toBe(`${base}/video/upload/v${asset.version}/${VIDEO_VARIANT}`);
    expect(Object.fromEntries(src.searchParams)).toEqual({ public_id: asset.public_id, token: THUMB_TOKEN, cloud_name: CLOUD });
    await expect.poll(() => playing(app)).toBe(true);
    await expect(thumb).toHaveClass(/previewing/);
    // The Play button stays, for the full player.
    await expect(thumb.locator("[data-play]")).toHaveCount(1);

    // The pointer moves to another card: the still image is back.
    await card(app, "Blue ceramic mug").hover();
    await expect(clip(app)).toHaveCount(0);
    await expect(thumb).not.toHaveClass(/previewing/);
    await expect(thumb.locator("img")).toBeVisible();
    // An image card and an audio card play nothing.
    await settle(page);
    await card(app, "Store jingle").hover();
    await settle(page);
    await expect(app.locator("video.thumb-preview")).toHaveCount(0);

    // Back on the video, then off the gallery altogether.
    await card(app, VIDEO).hover();
    await expect.poll(() => playing(app)).toBe(true);
    await expect(app.locator("video.thumb-preview")).toHaveCount(1);
    await page.mouse.move(0, 0);
    await expect(clip(app)).toHaveCount(0);
    expect(seen.length).toBeGreaterThan(0);
    for (const u of seen) expect(u.startsWith(base + "/video/upload/"), u).toBe(true);
  });

  test("a pointer that only passes over the card starts nothing", async ({ page }) => {
    const seen = clipRequests(page);
    const app = await openGallery(page, hosted);
    await card(app, VIDEO).hover();
    await card(app, "Blue ceramic mug").hover();
    await settle(page);
    await expect(app.locator("video.thumb-preview")).toHaveCount(0);
    expect(seen).toEqual([]);
  });

  test("keyboard focus starts the clip and moving the focus away stops it", async ({ page }) => {
    const app = await openGallery(page, hosted);
    await page.mouse.move(0, 0);
    await card(app, VIDEO).focus();
    await expect.poll(() => playing(app)).toBe(true);
    await card(app, "Blue ceramic mug").focus();
    await expect(clip(app)).toHaveCount(0);
    await expect(card(app, VIDEO).locator(".thumb")).not.toHaveClass(/previewing/);
  });

  test("opening the player stops the clip", async ({ page }) => {
    const app = await openGallery(page, hosted);
    await card(app, VIDEO).hover();
    await expect.poll(() => playing(app)).toBe(true);
    await card(app, VIDEO).locator("[data-play]").click({ force: true });
    await expect(app.locator(".media-modal-video")).toBeVisible();
    await expect(app.locator("video.thumb-preview")).toHaveCount(0);
  });

  for (const mode of ["local", "hosted-flag-off"]) {
    test(`no clip in ${mode} mode: a video stays a still image`, async ({ page }) => {
      const seen = clipRequests(page);
      const app = await openGallery(page, { mode });
      await card(app, VIDEO).hover();
      await settle(page);
      await card(app, VIDEO).focus();
      await settle(page);
      await expect(app.locator("video.thumb-preview")).toHaveCount(0);
      await expect(card(app, VIDEO).locator(".thumb img")).toBeVisible();
      expect(seen).toEqual([]);
    });
  }

  test("no clip when the system asks for reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const seen = clipRequests(page);
    const app = await openGallery(page, hosted);
    await expect(card(app, VIDEO).locator(".thumb img")).toHaveAttribute("src", /grid_landscape\?/);
    await card(app, VIDEO).hover();
    await settle(page);
    await card(app, VIDEO).focus();
    await settle(page);
    await expect(app.locator("video.thumb-preview")).toHaveCount(0);
    expect(seen).toEqual([]);
  });

  test("a clip the gateway cannot serve leaves the still image, and is not asked for again at once", async ({ page }) => {
    const seen = clipRequests(page);
    const errors: string[] = [];
    page.on("console", (m) => { if (m.text().includes(THUMB_TOKEN)) errors.push(m.text()); });
    await page.route("**/" + VIDEO_VARIANT + "?*", (route) =>
      route.fulfill({ status: 400, json: { error: "Thumbnail fetch failed" } }));
    const app = await openGallery(page, hosted);
    const thumb = card(app, VIDEO).locator(".thumb");
    await card(app, VIDEO).hover();
    await expect.poll(() => seen.length).toBe(1);
    await expect(clip(app)).toHaveCount(0);
    await expect(thumb).not.toHaveClass(/previewing/);
    await expect(thumb.locator("img")).toBeVisible();
    await expect(thumb.locator(".placeholder, .lock-placeholder")).toHaveCount(0);

    await card(app, "Blue ceramic mug").hover();
    await card(app, VIDEO).hover();
    await settle(page);
    expect(seen).toHaveLength(1);
    // The app writes nothing about it: the clip's address holds the token.
    expect(errors.filter((t) => t.includes("[gallery]") || t.includes("preview"))).toEqual([]);
  });

  test("the token of a playing clip reaches no message, model context, analytics event or copied text", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const app = await openGallery(page, hosted);
    await card(app, VIDEO).hover();
    await expect.poll(() => playing(app)).toBe(true);
    await expect(clip(app)).toHaveAttribute("src", new RegExp("token=" + THUMB_TOKEN));

    // Selected while its clip plays: the selection goes to the model context.
    await card(app, VIDEO).locator(".name").click();
    await expect.poll(async () => (await hostMessages(page, "ui/update-model-context")).length).toBeGreaterThan(0);
    await expect.poll(() => playing(app)).toBe(true);
    await app.locator('[data-menu="selection"]').click();
    await app.getByRole("menu", { name: "Copy" }).getByRole("menuitem", { name: "API response" }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("walnut-chair-spin");
    await page.waitForTimeout(600);

    const sent = await page.evaluate(() => JSON.stringify(window.hostLog));
    expect(sent).toContain("ui/update-model-context");
    expect(sent).not.toContain(THUMB_TOKEN);
    expect(sent).not.toContain(GATEWAY_THUMBS_PATH);
    expect(sent).not.toContain(VIDEO_VARIANT);
    const events = await page.evaluate(() => window.analyticsEvents.join("\n"));
    expect(events).not.toContain(THUMB_TOKEN);
    expect(events).not.toContain(VIDEO_VARIANT);
    expect(copied).not.toContain(THUMB_TOKEN);
    expect(copied).not.toContain(GATEWAY_THUMBS_PATH);
  });

  test("Send to chat from a card whose clip plays carries no token", async ({ page }) => {
    const app = await openGallery(page, { ...hosted, modelContext: "0" });
    await card(app, VIDEO).hover();
    await expect.poll(() => playing(app)).toBe(true);
    await card(app, VIDEO).getByRole("button", { name: "Send to chat" }).click();
    await expect.poll(() => hostMessages(page, "ui/message")).toHaveLength(1);
    const sent = await page.evaluate(() => JSON.stringify(window.hostLog));
    expect(sent).not.toContain(THUMB_TOKEN);
    expect(sent).not.toContain(GATEWAY_THUMBS_PATH);
    expect(sent).not.toContain(VIDEO_VARIANT);
  });

  test.describe("on a touch-only device", () => {
    test.use({ hasTouch: true, isMobile: true });
    test("no clip", async ({ page }) => {
      const seen = clipRequests(page);
      const app = await openGallery(page, hosted);
      expect(await app.locator("body").evaluate(() => matchMedia("(any-hover: hover)").matches)).toBe(false);
      await card(app, VIDEO).hover();
      await settle(page);
      await card(app, VIDEO).focus();
      await settle(page);
      await expect(app.locator("video.thumb-preview")).toHaveCount(0);
      expect(seen).toEqual([]);
    });
  });
});

// Hosted mode with CLOUDINARY_MCP_HOSTED_THUMBNAILS=on: the app asks the
// server once for thumbnail access and loads every thumbnail from the gateway
// (a mock one on the test host), with the token in the image URL.
test.describe("Hosted thumbnails from the gateway", () => {
  const hosted = { mode: "hosted" };
  const accessCalls = async (page: Page) =>
    (await hostMessages(page, "tools/call")).filter((c) => c.params.name === THUMBNAIL_ACCESS_TOOL);
  // Every request the page made for a thumbnail on the mock gateway.
  const gatewayRequests = (page: Page) => {
    const seen: string[] = [];
    page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith(GATEWAY_THUMBS_PATH + "/")) seen.push(r.url()); });
    return seen;
  };
  const loaded = (img: ReturnType<FrameLocator["locator"]>) =>
    img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);

  test("with the flag on, every thumbnail loads from the gateway, restricted assets too", async ({ page }) => {
    const seen = gatewayRequests(page);
    const app = await openGallery(page, hosted);
    const base = new URL(page.url()).origin + GATEWAY_THUMBS_PATH;
    const lamp = ALL_ASSETS.find((a) => a.display_name === "Unreleased desk lamp")!;

    // An authenticated asset: a lock in local mode, a thumbnail here.
    const lampImg = card(app, "Unreleased desk lamp").locator(".thumb img");
    await expect(lampImg).toBeVisible();
    await expect.poll(() => loaded(lampImg)).toBe(true);
    const src = new URL((await lampImg.getAttribute("src"))!);
    expect(src.origin + src.pathname).toBe(`${base}/image/authenticated/v${lamp.version}/grid_landscape`);
    expect(Object.fromEntries(src.searchParams)).toEqual({ public_id: lamp.public_id, token: THUMB_TOKEN, cloud_name: CLOUD });
    await expect(card(app, "Unreleased desk lamp").locator(".lock-placeholder")).toHaveCount(0);

    // Every card that has a thumbnail took it from the gateway: no delivery
    // URL, so no transformation is counted.
    const srcs = await app.locator("#gallery-grid .thumb img").evaluateAll((imgs) =>
      imgs.filter((i) => (i as HTMLElement).style.display !== "none").map((i) => i.getAttribute("src") || ""));
    expect(srcs.length).toBeGreaterThan(20);
    for (const u of srcs) expect(u.startsWith(base + "/"), u).toBe(true);
    await expect(card(app, "Walnut chair spin").locator(".thumb img")).toHaveAttribute("src", /\/video\/upload\/v\d+\/grid_landscape\?/);
    // A file has no thumbnail, as before.
    await expect(card(app, "Spring price list").locator(".thumb img")).toHaveCount(0);

    // A thumbnail the gateway cannot serve falls back to the delivery URL,
    // and ends on the plain placeholder when that fails too.
    const tote = card(app, "Linen tote bag");
    await expect(tote.locator(".placeholder")).toBeVisible();
    await expect(tote.locator(".lock-placeholder")).toHaveCount(0);

    // One request for access covers the first page and the next one.
    await app.locator("#load-more-btn").click();
    await expect(app.locator("#gallery-grid .card")).toHaveCount(30);
    expect(await accessCalls(page)).toHaveLength(1);
    expect((await accessCalls(page))[0]!.params.arguments).toEqual({});
    // Nothing is signed: the hosted server has no signing tool.
    expect((await hostMessages(page, "tools/call")).filter((c) => c.params.name === SIGN_TOOL)).toEqual([]);
    expect(seen.length).toBeGreaterThan(20);
  });

  test("an asset that needs an access token gets its thumbnail too", async ({ page }) => {
    const app = await openGallery(page, { ...hosted, args: JSON.stringify({ request: { expression: "tags=embargo", max_results: 24 } }) });
    const img = card(app, "Embargoed lookbook").locator(".thumb img");
    await expect(img).toBeVisible();
    await expect.poll(() => loaded(img)).toBe(true);
    await expect(card(app, "Embargoed lookbook").locator(".lock-placeholder")).toHaveCount(0);
  });

  test("the token reaches no message, model context, link, analytics event or copied text", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const copied: string[] = [];
    const clip = async () => { copied.push(await page.evaluate(() => navigator.clipboard.readText())); };
    // The token did reach the app: it is in the thumbnail addresses.
    const app = await openGallery(page, hosted);
    await expect(card(app, "Blue ceramic mug").locator(".thumb img")).toHaveAttribute("src", new RegExp("token=" + THUMB_TOKEN));

    // Selection goes to the model context, with a picture of the asset.
    const mug = card(app, "Blue ceramic mug");
    await mug.locator(".name").click();
    await card(app, "Unreleased desk lamp").locator(".name").click();
    await expect.poll(async () => (await hostMessages(page, "ui/update-model-context")).length).toBeGreaterThan(0);

    // Every copy of the selection.
    for (const name of ["Original URLs", "Optimized URLs", "JSON"]) {
      await app.locator('[data-menu="selection"]').click();
      const item = app.getByRole("menu", { name: "Copy" }).getByRole("menuitem", { name });
      if (await item.count()) { await item.click(); await clip(); } else await page.keyboard.press("Escape");
    }
    await app.locator("#bar-download").click();

    // Every action of one card's menu.
    for (const name of ["Copy URL", "Copy optimized URL", "Download", "Open in Console"]) {
      await mug.hover();
      await mug.getByRole("button", { name: "More actions" }).click();
      await app.getByRole("menu", { name: "Actions" }).getByRole("menuitem", { name, exact: true }).click();
      if (name.startsWith("Copy")) await clip();
    }
    // The player, with its poster from the gateway.
    await card(app, "Walnut chair spin").locator("[data-play]").click({ force: true });
    await expect(app.locator(".media-modal-video")).toHaveAttribute("poster", new RegExp("/preview\\?.*token=" + THUMB_TOKEN));
    await page.keyboard.press("Escape");

    await expect.poll(async () => (await hostMessages(page, "ui/open-link")).length).toBeGreaterThanOrEqual(2);
    await page.waitForTimeout(600);

    // Everything the app sent to the host, whatever the method.
    const sent = await page.evaluate(() => JSON.stringify(window.hostLog));
    expect(sent).toContain("ui/update-model-context");
    expect(sent).toContain("ui/open-link");
    expect(sent).not.toContain(THUMB_TOKEN);
    expect(sent).not.toContain(GATEWAY_THUMBS_PATH);
    const events = await page.evaluate(() => window.analyticsEvents.join("\n"));
    expect(events).toContain("mcp_app_gallery_");
    expect(events).not.toContain(THUMB_TOKEN);
    expect(copied.length).toBeGreaterThanOrEqual(3);
    expect(copied.join("\n")).not.toContain(THUMB_TOKEN);
    expect(copied.join("\n")).not.toContain(GATEWAY_THUMBS_PATH);
  });

  test("Send to chat carries no token either", async ({ page }) => {
    const app = await openGallery(page, { ...hosted, modelContext: "0" });
    await expect(card(app, "Blue ceramic mug").locator(".thumb img")).toHaveAttribute("src", new RegExp("token=" + THUMB_TOKEN));
    await card(app, "Blue ceramic mug").locator(".name").click();
    await card(app, "Unreleased desk lamp").locator(".name").click();
    await app.locator("#bar-send").click();
    await expect.poll(() => hostMessages(page, "ui/message")).toHaveLength(1);
    const sent = await page.evaluate(() => JSON.stringify(window.hostLog));
    expect(sent).not.toContain(THUMB_TOKEN);
    expect(sent).not.toContain(GATEWAY_THUMBS_PATH);
  });

  test("when the access tool fails, public assets use the delivery URL and restricted ones show the lock", async ({ page }) => {
    const seen = gatewayRequests(page);
    await page.route("**/call?*", (route) => {
      if (route.request().postDataJSON().name !== THUMBNAIL_ACCESS_TOOL) return route.fallback();
      return route.fulfill({ json: { isError: true, content: [{ type: "text", text: "Thumbnail access is not available." }] } });
    });
    const app = await openGallery(page, hosted);
    const mugImg = card(app, "Blue ceramic mug").locator(".thumb img");
    await expect(mugImg).toHaveAttribute("src", /\/image\/upload\/c_fill,g_auto,w_300,h_225,f_auto,q_auto\//);
    await expect.poll(() => loaded(mugImg)).toBe(true);
    await expect(card(app, "Unreleased desk lamp").locator(".lock-placeholder")).toBeVisible();
    await expect(card(app, "Linen tote bag").locator(".placeholder")).toBeVisible();
    expect(seen).toEqual([]);
    // Asked once, not once per card or per render.
    await app.locator("#load-more-btn").click();
    await expect(app.locator("#gallery-grid .card")).toHaveCount(30);
    expect(await accessCalls(page)).toHaveLength(1);
  });

  test("an answer with the token outside _meta is not used", async ({ page }) => {
    const seen = gatewayRequests(page);
    await page.route("**/call?*", (route) => {
      if (route.request().postDataJSON().name !== THUMBNAIL_ACCESS_TOOL) return route.fallback();
      const access = { token: THUMB_TOKEN, base_url: new URL(page.url()).origin + GATEWAY_THUMBS_PATH, cloud_name: CLOUD, valid_for: 3600 };
      return route.fulfill({ json: { content: [{ type: "text", text: JSON.stringify({ thumbnailAccess: access }) }], structuredContent: { thumbnailAccess: access } } });
    });
    const app = await openGallery(page, hosted);
    await expect(card(app, "Blue ceramic mug").locator(".thumb img")).toHaveAttribute("src", /\/image\/upload\/c_fill/);
    expect(seen).toEqual([]);
  });

  test("a token the gateway rejects falls back the same way", async ({ page }) => {
    await page.route("**/call?*", (route) => {
      if (route.request().postDataJSON().name !== THUMBNAIL_ACCESS_TOOL) return route.fallback();
      return route.fulfill({ json: {
        content: [{ type: "text", text: "Thumbnail access granted." }],
        _meta: { thumbnailAccess: { token: "expired-token", base_url: new URL(page.url()).origin + GATEWAY_THUMBS_PATH, cloud_name: CLOUD, valid_for: 3600 } },
      } });
    });
    const app = await openGallery(page, hosted);
    const mugImg = card(app, "Blue ceramic mug").locator(".thumb img");
    await expect(mugImg).toHaveAttribute("src", /\/image\/upload\/c_fill/);
    await expect.poll(() => loaded(mugImg)).toBe(true);
    await expect(card(app, "Unreleased desk lamp").locator(".lock-placeholder")).toBeVisible();
  });

  test("the CSP lists the gateway host only on a hosted server with the flag on, and the page holds no token", async ({ request, baseURL }) => {
    const csp = async (query: string) => (await (await request.get("/resource?tool=search-assets" + query)).json())._meta.ui.csp;
    const local = await csp("");
    const on = await csp("&mode=hosted");
    const off = await csp("&mode=hosted-flag-off");
    expect(on.resourceDomains).toEqual([...local.resourceDomains, new URL(baseURL!).origin]);
    expect(off.resourceDomains).toEqual(local.resourceDomains);
    // The flag does not depend on analytics, and no connect domain is added.
    const quiet = await csp("&mode=hosted&telemetry=off");
    expect(quiet.resourceDomains).toEqual(on.resourceDomains);
    expect(quiet).not.toHaveProperty("connectDomains");

    const html = async (query: string) => (await request.get("/app?tool=search-assets" + query)).text();
    const flag = 'window.__MCP_THUMBNAILS__={"gateway":true}';
    expect(await html("&mode=hosted")).toContain(flag);
    expect(await html("&mode=hosted&telemetry=off")).toContain(flag);
    expect(await html("&mode=hosted-flag-off")).not.toContain("window.__MCP_THUMBNAILS__=");
    expect(await html("")).not.toContain("window.__MCP_THUMBNAILS__=");
    // Without the flag the two hosted pages differ from the local one only in
    // what analytics already put there (the server mode).
    expect((await html("&mode=hosted-flag-off&telemetry=off"))).toBe(await html("&telemetry=off"));
    expect(await html("&mode=hosted")).not.toContain(THUMB_TOKEN);
  });

  test("with the flag off, a hosted server behaves as before: no access call, delivery thumbnails, the lock", async ({ page }) => {
    const seen = gatewayRequests(page);
    const app = await openGallery(page, { mode: "hosted-flag-off" });
    await expect(card(app, "Blue ceramic mug").locator(".thumb img")).toHaveAttribute("src", /\/image\/upload\/c_fill,g_auto,w_300,h_225,f_auto,q_auto\//);
    await expect(card(app, "Unreleased desk lamp").locator(".lock-placeholder")).toBeVisible();
    await expect(card(app, "Linen tote bag").locator(".placeholder")).toBeVisible();
    await app.locator("#load-more-btn").click();
    await expect(app.locator("#gallery-grid .card")).toHaveCount(30);
    expect(await accessCalls(page)).toEqual([]);
    expect(seen).toEqual([]);
    // The calls are the ones local mode makes: one page, one signing request.
    const names = (await hostMessages(page, "tools/call")).map((c) => c.params.name).sort();
    expect(names).toEqual([SIGN_TOOL, "search-assets"]);
  });
});

test("gallery layout matches the light-theme snapshot", async ({ page }) => {
  // Fonts render differently on each system and only a macOS snapshot is
  // stored, so the comparison would fail elsewhere for no real reason.
  test.skip(process.platform !== "darwin", "layout snapshot exists for macOS only");
  const app = await openGallery(page, { theme: "light" });
  await expect(card(app, "Unreleased desk lamp").locator(".lock-placeholder")).toBeVisible();
  await expect(card(app, "Linen tote bag").locator(".placeholder")).toBeVisible();
  // Every thumbnail in view has finished loading or failing.
  await expect.poll(() => app.locator("#gallery-grid").evaluate((grid) =>
    Array.from(grid.querySelectorAll("img"))
      .filter((img) => img.getBoundingClientRect().top < window.innerHeight)
      .every((img) => img.complete))).toBe(true);

  await expect(page.locator("#app")).toHaveScreenshot("gallery-light.png");
});
