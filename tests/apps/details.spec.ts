/*
 * The asset details app, driven in a browser inside the local test host.
 * Mock data only (host/fixtures.mjs): no account, no request leaves the machine.
 */
import { test, expect, type FrameLocator, type Page } from "@playwright/test";
import { CLOUD, DETAILS, GATEWAY_THUMBS_PATH, THUMBNAIL_ACCESS_TOOL, THUMB_TOKEN } from "./host/fixtures.mjs";
import { eventFields } from "./analytics-fields";

type HostMessage = { method: string; params: any };
type Asset = (typeof DETAILS)[keyof typeof DETAILS];

declare global {
  interface Window {
    hostLog: HostMessage[];
    analyticsEvents: string[];
    __MCP_TELEMETRY__?: unknown;
  }
}

// The event name is the path: mcp_app_<app>_<what happened>.
const ANALYTICS_ENDPOINT = "https://analytics-api.cloudinary.com/mcp_app_details_";
const SIGN_TOOL = "get-signed-thumbnails";
const ROWS = ["links", "analysis", "versions"];

// Nothing may leave the machine. A test that serves a signed preview routes
// that one host itself; page routes run before this one.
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

async function openDetails(page: Page, asset: Asset = DETAILS.rich, params: Record<string, string> = {}) {
  const query = new URLSearchParams({
    tool: "get-asset-details",
    args: JSON.stringify({ asset_id: asset.asset_id }),
    ...params,
  });
  await page.goto("/?" + query.toString());
  const app = page.locator("#app").contentFrame();
  await expect(app.getByRole("heading", { level: 1 })).toHaveText(asset.display_name);
  return app;
}

function hostMessages(page: Page, method: string): Promise<HostMessage[]> {
  return page.evaluate((m) => window.hostLog.filter((e) => e.method === m), method);
}

async function analyticsEvents(page: Page) {
  const urls = await page.evaluate(() => window.analyticsEvents);
  return urls.map((u) => {
    expect(u.startsWith(ANALYTICS_ENDPOINT), u).toBe(true);
    return eventFields(u);
  });
}

const row = (app: FrameLocator, id: string) => app.locator("#row-" + id);
const panel = (app: FrameLocator, id: string) => app.locator("#panel-" + id);

async function openMenuItem(app: FrameLocator, name: string) {
  await app.getByRole("button", { name: "More actions" }).click();
  await app.getByRole("menu", { name: "More actions" }).getByRole("menuitem", { name, exact: true }).click();
}

test("header: name, one quiet line, Open in Console, and the four facts with tags", async ({ page }) => {
  const app = await openDetails(page);
  await expect(app.locator(".sub")).toHaveText("JPG image, 2400×1600, 1.8 MB");
  await expect(app.getByRole("button", { name: "Open in Console" })).toBeVisible();
  await expect(app.getByRole("button", { name: "More actions" })).toHaveAttribute("aria-haspopup", "menu");
  // No refresh, theme or plain "Open" button any more.
  await expect(app.locator("#refresh-asset, #theme-btn, #open-asset")).toHaveCount(0);

  const facts = app.locator(".fact-list .fact");
  await expect(facts.locator("dt")).toHaveText(["Public ID", "Folder", "Created", "Access"]);
  await expect(facts.locator("dd")).toHaveText([DETAILS.rich.public_id, "spring-catalog", "Mar 3, 2026", "Public"]);
  await expect(app.getByRole("list", { name: "Tags" }).getByRole("listitem")).toHaveText(DETAILS.rich.tags);

  // The preview is the large fixed variant, never cropped.
  await expect(app.locator("#preview-still")).toHaveAttribute("src", /\/c_limit,w_1000,h_1000,f_auto,q_auto\/v\d+\//);
  await expect(app.locator("#preview-still")).toBeVisible();

  // An asset in the root folder; an asset without a folder field leaves the fact out.
  const plain = await openDetails(page, DETAILS.plain);
  await expect(plain.locator(".fact-list dd").nth(1)).toHaveText("Home");
  const video = await openDetails(page, DETAILS.video);
  await expect(video.locator(".sub")).toHaveText(/^MP4 video, 1920×1080, 0:14, /);
  await expect(video.locator(".fact-list dt")).toHaveText(["Public ID", "Created", "Access"]);
});

test.describe("Rows", () => {
  test("reports a larger height when a row opens and the smaller one again when it closes", async ({ page }) => {
    const app = await openDetails(page, DETAILS.rich, { tall: "1" });
    const reported = async () => {
      const sizes = await hostMessages(page, "ui/notifications/size-changed");
      return sizes.length ? (sizes[sizes.length - 1]!.params.height as number) : 0;
    };
    await expect.poll(reported).toBeGreaterThan(200);
    const closed = await reported();

    await row(app, "analysis").click();
    await expect.poll(reported).toBeGreaterThan(closed + 100);

    // The host has grown the frame by now; the app must still report the smaller height.
    await row(app, "analysis").click();
    await expect.poll(reported).toBe(closed);
  });

  test("closed by default, one open at a time, with real summaries", async ({ page }) => {
    const app = await openDetails(page);
    await expect(app.locator(".row-btn .row-title")).toHaveText([
      "Share", "Analysis", "Versions and derived assets",
    ]);
    for (const id of ROWS) {
      await expect(row(app, id)).toHaveAttribute("aria-expanded", "false");
      await expect(panel(app, id)).toBeHidden();
    }
    await expect(app.locator(".row-sum")).toHaveText([
      "Original and optimized",
      "Quality 0.92, 5 colors, +3 more",
      "3 versions, 4 derived",
    ]);
    // The rows that were removed stay removed.
    await expect(app.locator("#row-metadata")).toHaveCount(0);
    await expect(app.locator("#row-json")).toHaveCount(0);

    await row(app, "analysis").click();
    await expect(row(app, "analysis")).toHaveAttribute("aria-expanded", "true");
    await expect(panel(app, "analysis")).toBeVisible();

    await row(app, "versions").click();
    await expect(row(app, "versions")).toHaveAttribute("aria-expanded", "true");
    await expect(row(app, "analysis")).toHaveAttribute("aria-expanded", "false");
    await expect(panel(app, "analysis")).toBeHidden();
    await expect(panel(app, "versions").locator(".kv-row")).toHaveCount(3 + 4);

    // A second click closes it; then every row is closed.
    await row(app, "versions").click();
    await expect(app.locator('.row-btn[aria-expanded="true"]')).toHaveCount(0);
  });

  test("a group with no data has no row", async ({ page }) => {
    const app = await openDetails(page, DETAILS.plain);
    await expect(app.locator(".row-btn .row-title")).toHaveText(["Share"]);
    await expect(row(app, "analysis")).toHaveCount(0);
    await expect(row(app, "versions")).toHaveCount(0);
  });

  test("Share: each URL has its own Copy button, and an authenticated asset has no optimized URL", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const app = await openDetails(page);
    await row(app, "links").click();
    const links = panel(app, "links").getByRole("link");
    await expect(links).toHaveCount(2);
    await expect(links.nth(1)).toHaveText(/\/image\/upload\/f_auto,q_auto\/v\d+\//);

    await panel(app, "links").getByRole("button", { name: "Copy optimized URL" }).click();
    await expect(app.getByRole("status")).toHaveText("Optimized URL copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await links.nth(1).textContent());

    // A link opens through the host, not inside the app's frame.
    await links.first().click();
    await expect.poll(async () => (await hostMessages(page, "ui/open-link")).map((m) => m.params.url))
      .toEqual([await links.first().textContent()]);

    const signed = await openDetails(page, DETAILS.signed);
    await expect(signed.locator("#row-links .row-sum")).toHaveText("Original");
  });
});

test.describe("More actions menu", () => {
  test("each action does what it says and tells the host only what it must", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const app = await openDetails(page);
    const asset = DETAILS.rich;
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());

    await app.getByRole("button", { name: "More actions" }).click();
    await expect(app.getByRole("menu", { name: "More actions" }).getByRole("menuitem"))
      .toHaveText(["Copy URL", "Copy optimized URL", "Download", "Copy API response"]);
    await page.keyboard.press("Escape");

    await openMenuItem(app, "Copy URL");
    await expect(app.getByRole("status")).toHaveText("URL copied");
    expect(await clipboard()).toMatch(new RegExp(`/image/upload/v${asset.version}/${asset.public_id}\\.jpg$`));

    await openMenuItem(app, "Copy optimized URL");
    await expect(app.getByRole("status")).toHaveText("Optimized URL copied");
    expect(await clipboard()).toContain(`/image/upload/f_auto,q_auto/v${asset.version}/`);

    await openMenuItem(app, "Copy API response");
    await expect(app.getByRole("status")).toHaveText("API response copied");
    expect(JSON.parse(await clipboard()).asset_id).toBe(asset.asset_id);

    await openMenuItem(app, "Download");
    await app.getByRole("button", { name: "Open in Console" }).click();
    await expect.poll(async () => (await hostMessages(page, "ui/open-link")).map((m) => m.params.url)).toEqual([
      expect.stringContaining(`/image/upload/fl_attachment/v${asset.version}/`),
      `https://console.cloudinary.com/app/assets/media_library/search/asset/${asset.asset_id}/manage?view_mode=grid&context=manage`,
    ]);
    // Copying stays in the app: no message reached the chat.
    expect(await hostMessages(page, "ui/message")).toEqual([]);
  });

  test("an authenticated asset has no Copy optimized URL", async ({ page }) => {
    const app = await openDetails(page, DETAILS.signed);
    await app.getByRole("button", { name: "More actions" }).click();
    await expect(app.getByRole("menuitem")).toHaveText(["Copy URL", "Download", "Copy API response"]);
  });
});

test.describe("Restricted assets", () => {
  test("a failed preview shows the lock, and a restricted video has no player", async ({ page }) => {
    // Upload type, but delivery needs a token: the preview fails.
    const token = await openDetails(page, DETAILS.tokenOnly);
    await expect(token.locator(".lock")).toContainText("Restricted");
    await expect(token.locator(".lock")).toContainText("No preview here. Open it in the Console to see it.");
    await expect(token.locator(".fact-list dd").last()).toHaveText("Restricted (token)");
    expect((await hostMessages(page, "tools/call")).filter((c) => c.params.name === SIGN_TOOL)).toEqual([]);

    // Authenticated video: the test host can't sign, and the video itself fails.
    const video = await openDetails(page, DETAILS.signedVideo);
    await expect(video.locator(".lock")).toBeVisible();
    await expect(video.locator("video, audio")).toHaveCount(0);

    // A public video keeps its player.
    const open = await openDetails(page, DETAILS.video);
    await expect(open.locator("video")).toHaveAttribute("controls", "");
    await expect(open.locator("video")).toHaveAttribute("poster", /\/c_limit,w_1000,h_1000,so_auto,f_jpg,q_auto\//);
    await expect(open.locator(".lock")).toHaveCount(0);
  });

  test("an asset that needs an access token: link actions are greyed with the reason", async ({ page }) => {
    const reason = "This asset has restricted access. Open it in the Console.";
    const app = await openDetails(page, DETAILS.tokenOnly);
    const more = app.getByRole("button", { name: "More actions" });
    await more.click();
    const menu = app.getByRole("menu", { name: "More actions" });
    await expect(menu.getByRole("menuitem")).toHaveText(["Copy URL", "Copy optimized URL", "Download", "Copy API response"]);
    for (const name of ["Copy URL", "Copy optimized URL", "Download"]) {
      const item = menu.getByRole("menuitem", { name, exact: true });
      await expect(item).toHaveAttribute("aria-disabled", "true");
      await expect(item).toHaveAttribute("title", reason);
      await expect(item).toHaveAccessibleDescription(reason);
      // Playwright refuses to click an aria-disabled element unless forced.
      await item.click({ force: true });
    }
    // The clicks did nothing: the menu is open, no link opened, no toast.
    await expect(menu).toBeVisible();
    expect(await hostMessages(page, "ui/open-link")).toEqual([]);
    await expect(app.locator("#details-toast")).toHaveText("");
    await expect(menu.getByRole("menuitem", { name: "Copy API response" })).not.toHaveAttribute("aria-disabled");
    await page.keyboard.press("Escape");

    // The Share row offers no URL that would fail.
    await app.locator("#row-links").click();
    await expect(app.locator("#panel-links")).toHaveText(reason);
    await expect(app.locator("#panel-links a, #panel-links button")).toHaveCount(0);

    // Open in Console still works.
    await app.getByRole("button", { name: "Open in Console" }).click();
    await expect.poll(async () => (await hostMessages(page, "ui/open-link")).length).toBe(1);
    expect((await hostMessages(page, "ui/open-link"))[0]!.params.url).toContain("console.cloudinary.com");

    // A public asset keeps every action and its links.
    const open = await openDetails(page, DETAILS.plain);
    await open.getByRole("button", { name: "More actions" }).click();
    await expect(open.getByRole("menuitem")).toHaveText(["Copy URL", "Copy optimized URL", "Download", "Copy API response"]);
    await expect(open.locator('.menu [aria-disabled="true"]')).toHaveCount(0);
    await expect(open.locator("#links-off-reason")).toHaveCount(0);
  });

  test("an authenticated image asks the server to sign the large preview, and shows it", async ({ page }) => {
    const asset = DETAILS.signed;
    const signed = `https://res.cloudinary.com/example-shop/image/authenticated/s--TESTSIG1--/c_limit,w_1000,h_1000,f_auto,q_auto/v${asset.version}/${asset.public_id}.jpg`;
    // The host's mock has no signing tool: answer it here, and serve the
    // signed URL locally so nothing leaves the machine.
    await page.route("**/call", async (route) => {
      const body = route.request().postDataJSON();
      if (body.name !== SIGN_TOOL) return route.fallback();
      return route.fulfill({ json: { content: [{ type: "text", text: JSON.stringify({ urls: [signed] }) }] } });
    });
    await page.route("https://res.cloudinary.com/**", (route) => route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#8aa"/></svg>',
    }));

    const app = await openDetails(page, asset);
    await expect(app.locator("#preview-still")).toHaveAttribute("src", signed);
    await expect(app.locator("#preview-still")).toBeVisible();
    await expect(app.locator(".lock")).toHaveCount(0);

    const calls = (await hostMessages(page, "tools/call")).filter((c) => c.params.name === SIGN_TOOL);
    expect(calls.map((c) => c.params.arguments)).toEqual([{
      variant: "preview",
      assets: [{
        public_id: asset.public_id, resource_type: "image", type: "authenticated",
        version: asset.version, format: "jpg", is_audio: false,
      }],
    }]);
  });
});

// Hosted mode with CLOUDINARY_MCP_HOSTED_THUMBNAILS=on (see gallery.spec.ts).
test.describe("Hosted preview from the gateway", () => {
  const hosted = { mode: "hosted" };

  test("an authenticated image and a token-only image show a preview; a video gets its poster", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const signed = await openDetails(page, DETAILS.signed, hosted);
    const base = new URL(page.url()).origin + GATEWAY_THUMBS_PATH;
    const still = signed.locator("#preview-still");
    await expect(still).toBeVisible();
    const src = new URL((await still.getAttribute("src"))!);
    expect(src.origin + src.pathname).toBe(`${base}/image/authenticated/v${DETAILS.signed.version}/preview`);
    expect(Object.fromEntries(src.searchParams)).toEqual({ public_id: DETAILS.signed.public_id, token: THUMB_TOKEN, cloud_name: CLOUD });
    await expect.poll(() => still.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    await expect(signed.locator(".lock")).toHaveCount(0);
    const calls = await hostMessages(page, "tools/call");
    expect(calls.map((c) => c.params.name)).toEqual([THUMBNAIL_ACCESS_TOOL]);

    // What the app hands out holds no token.
    await openMenuItem(signed, "Copy URL");
    await openMenuItem(signed, "Copy API response");
    await signed.getByRole("button", { name: "Open in Console" }).click();
    await expect.poll(async () => (await hostMessages(page, "ui/open-link")).length).toBe(1);
    expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain(THUMB_TOKEN);
    expect(await page.evaluate(() => JSON.stringify(window.hostLog))).not.toContain(THUMB_TOKEN);
    expect(await page.evaluate(() => window.analyticsEvents.join("\n"))).not.toContain(THUMB_TOKEN);

    const token = await openDetails(page, DETAILS.tokenOnly, hosted);
    await expect(token.locator("#preview-still")).toHaveAttribute("src", new RegExp("/image/upload/v\\d+/preview\\?"));
    await expect(token.locator(".lock")).toHaveCount(0);

    const video = await openDetails(page, DETAILS.video, hosted);
    await expect(video.locator("video")).toHaveAttribute("poster", new RegExp("/video/upload/v\\d+/preview\\?"));
  });

  test("when the access tool fails: the delivery preview for a public asset, the lock for a restricted one", async ({ page }) => {
    await page.route("**/call?*", (route) => {
      if (route.request().postDataJSON().name !== THUMBNAIL_ACCESS_TOOL) return route.fallback();
      return route.fulfill({ json: { isError: true, content: [{ type: "text", text: "Thumbnail access is not available." }] } });
    });
    const open = await openDetails(page, DETAILS.rich, hosted);
    await expect(open.locator("#preview-still")).toHaveAttribute("src", /\/c_limit,w_1000,h_1000,f_auto,q_auto\//);
    await expect(open.locator("#preview-still")).toBeVisible();

    const signed = await openDetails(page, DETAILS.signed, hosted);
    await expect(signed.locator(".lock")).toContainText("Restricted");
  });

  test("with the flag off, a hosted server shows what it showed before", async ({ page }) => {
    const off = { mode: "hosted-flag-off" };
    const open = await openDetails(page, DETAILS.rich, off);
    await expect(open.locator("#preview-still")).toHaveAttribute("src", /\/c_limit,w_1000,h_1000,f_auto,q_auto\//);
    expect(await hostMessages(page, "tools/call")).toEqual([]);
    const signed = await openDetails(page, DETAILS.signed, off);
    await expect(signed.locator(".lock")).toContainText("Restricted");
    expect((await hostMessages(page, "tools/call")).map((c) => c.params.name)).toEqual([SIGN_TOOL]);
  });
});

test("keyboard: Tab to the rows, arrows between them, Enter and Space toggle; the menu works like the gallery's", async ({ page }) => {
  const app = await openDetails(page);
  const more = app.getByRole("button", { name: "More actions" });
  const menu = app.getByRole("menu", { name: "More actions" });

  await app.getByRole("button", { name: "Open in Console" }).focus();
  await page.keyboard.press("Tab");
  await expect(more).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row(app, "links")).toBeFocused();
  // The focus ring is visible.
  expect(await row(app, "links").evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");

  await page.keyboard.press("Enter");
  await expect(row(app, "links")).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await expect(row(app, "analysis")).toBeFocused();
  await page.keyboard.press(" ");
  await expect(row(app, "analysis")).toHaveAttribute("aria-expanded", "true");
  await expect(row(app, "links")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("End");
  await expect(row(app, "versions")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(row(app, "links")).toBeFocused();

  // The menu: opens on the first item, arrows wrap, Escape gives the focus back.
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const items = menu.getByRole("menuitem");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute("aria-expanded", "false");

  // Arrow Up on the button opens it on the last item; Tab closes it.
  await page.keyboard.press("ArrowUp");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
});

test.describe("Usage analytics", () => {
  // Values from the fixtures that must never appear in an event.
  const forbidden = [
    ...new Set(Object.values(DETAILS).flatMap((a: any) => [
      a.display_name, a.public_id, a.asset_id, a.secure_url, a.filename, a.etag, ...a.tags,
      ...Object.values(a.context?.custom ?? {}), ...Object.values(a.metadata ?? {}).flat(),
      ...(a.derived ?? []).map((d: { transformation: string }) => d.transformation),
    ].filter(Boolean))),
  ].map((s) => String(s).toLowerCase());

  function expectNoAssetDetails(events: Record<string, string>[]) {
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(event["app"]).toBe("asset-details");
      for (const [key, value] of Object.entries(event)) {
        const v = String(value).toLowerCase();
        for (const f of forbidden) expect(v.includes(f), `${key}=${value} holds "${f}"`).toBe(false);
      }
    }
  }
  const actionsAndErrors = async (page: Page) =>
    (await analyticsEvents(page)).map((e) => e["action"] || e["error_code"]).filter(Boolean);

  test("events fire for render, actions and errors, and carry no asset details", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const app = await openDetails(page);
    await expect.poll(async () => (await analyticsEvents(page)).map((e) => e["event"])).toContain("rendered");
    const [rendered] = (await analyticsEvents(page)).filter((e) => e["event"] === "rendered");
    expect(rendered).toMatchObject({ app: "asset-details", tool: "get_asset_details" });

    await row(app, "analysis").click();
    await openMenuItem(app, "Copy URL");
    await openMenuItem(app, "Copy optimized URL");
    await openMenuItem(app, "Download");
    await openMenuItem(app, "Copy API response");
    await app.getByRole("button", { name: "Open in Console" }).click();
    await expect.poll(() => actionsAndErrors(page)).toEqual([
      "section_opened", "copy_url", "copy_optimized_url", "download", "copy_json", "open_in_console",
    ]);
    const opened = (await analyticsEvents(page)).find((e) => e["action"] === "section_opened");
    expect(opened!["section"]).toBe("analysis");
    expectNoAssetDetails(await analyticsEvents(page));

    // Starting the player counts once. (Each page load starts a new log.)
    const video = await openDetails(page, DETAILS.video);
    await video.locator("video").evaluate((v) => { v.dispatchEvent(new Event("play")); v.dispatchEvent(new Event("play")); });
    await expect.poll(() => actionsAndErrors(page)).toEqual(["play"]);
    expectNoAssetDetails(await analyticsEvents(page));

    // A restricted preview reports an error code, nothing more.
    await openDetails(page, DETAILS.tokenOnly);
    await expect.poll(() => actionsAndErrors(page)).toEqual(["preview_restricted"]);
    expectNoAssetDetails(await analyticsEvents(page));
  });

  test("a value travels in the name of its field, because the warehouse drops the values", async ({ page }) => {
    await openDetails(page);
    await expect.poll(async () => (await analyticsEvents(page)).map((e) => e["event"])).toContain("rendered");
    const urls = await page.evaluate(() => window.analyticsEvents);
    const sent = new URL(urls.find((u) => new URL(u).pathname === "/mcp_app_details_rendered")!).searchParams;
    const names = [...sent.keys()];

    // host=other is sent as host_other=1, and so on for every value a report tells apart.
    for (const name of ["host_other", "server_mode_local", "tool_get_asset_details", "display_mode_inline", "count_bucket_1_10"]) {
      expect(sent.get(name), name).toBe("1");
    }
    expect(names.some((n) => /^theme_(light|dark)$/.test(n))).toBe(true);
    expect(names.some((n) => /^app_version_[A-Za-z0-9_]+$/.test(n))).toBe(true);
    for (const bare of ["host", "server_mode", "tool", "display_mode", "count_bucket", "theme", "app_version"]) {
      expect(sent.has(bare), bare).toBe(false);
    }
    // The path already says these, and the warehouse stores the cloud name by itself.
    expect(sent.get("event")).toBe("rendered");
    expect(sent.get("app")).toBe("asset-details");
    expect(sent.has("cloud_name")).toBe(true);
    // A field name holds letters, digits and underscores only.
    for (const name of names) expect(name).toMatch(/^[A-Za-z0-9_]+$/);
  });

  test("the host field maps the name the host reports to a closed list", async ({ page }) => {
    // Names real hosts send in ui/initialize. Claude Code's desktop tab sends
    // "Claude" too, so it counts as claude.
    const names: [string, string][] = [
      ["Claude", "claude"],
      ["claude-ios", "claude"],
      ["ClaudeAndroid", "claude"],
      ["chatgpt", "chatgpt"],
      ["Cursor", "cursor"],
      ["Visual Studio Code", "vscode"],
      ["github-app", "copilot"],
      ["M365Copilot", "copilot"],
      ["UCS Widget", "gemini"],
      ["MCP-UI Host", "goose"],
      ["Le Chat", "mistral"],
      ["Slackbot", "other"],
      ["local-test-host", "other"],
    ];
    for (const [hostName, bucket] of names) {
      await openDetails(page, DETAILS.rich, { hostName });
      await expect.poll(async () => (await analyticsEvents(page)).map((e) => e["event"])).toContain("rendered");
      const [rendered] = (await analyticsEvents(page)).filter((e) => e["event"] === "rendered");
      expect(rendered!["host"], hostName).toBe(bucket);
    }
  });

  test("with CLOUDINARY_MCP_TELEMETRY=off no event fires, and the CSP has no analytics origin", async ({ page, request }) => {
    const app = await openDetails(page, DETAILS.rich, { telemetry: "off" });
    expect(await app.locator("body").evaluate(() => window.__MCP_TELEMETRY__)).toEqual({ enabled: false });
    await row(app, "links").click();
    await app.getByRole("button", { name: "Open in Console" }).click();
    await expect.poll(() => hostMessages(page, "ui/open-link")).toHaveLength(1);
    // Events are sent at once; a short wait covers any late one.
    await page.waitForTimeout(500);
    expect(await analyticsEvents(page)).toEqual([]);

    const on = await (await request.get("/resource?tool=get-asset-details")).json();
    const off = await (await request.get("/resource?tool=get-asset-details&telemetry=off")).json();
    expect(on.uri).toBe("ui://cloudinary/asset-details/get-asset-details.html");
    expect(on._meta.ui.csp.connectDomains).toEqual(["https://analytics-api.cloudinary.com"]);
    expect(off._meta.ui.csp).not.toHaveProperty("connectDomains");
  });
});
