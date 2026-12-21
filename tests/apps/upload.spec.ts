/*
 * The asset upload app, driven in a browser inside the local test host. The
 * app only shows the assistant's upload: it has no file picker and no form.
 * Mock data only (host/fixtures.mjs): the upload tool is answered by a mock
 * that stores nothing, and no request leaves the machine.
 */
import { test, expect, type FrameLocator, type Page } from "@playwright/test";
import { CLOUD, GATEWAY_THUMBS_PATH, THUMBNAIL_ACCESS_TOOL, THUMB_TOKEN, UPLOADED_ASSET_ID, UPLOAD_VERSION } from "./host/fixtures.mjs";

type HostMessage = { method: string; params: any };

declare global {
  interface Window {
    hostLog: HostMessage[];
    analyticsEvents: string[];
    __MCP_TELEMETRY__?: unknown;
  }
}

// The event name is the path: mcp_app_<app>_<what happened>.
const ANALYTICS_ENDPOINT = "https://analytics-api.cloudinary.com/mcp_app_upload_";
const UPLOAD_TOOL = "upload-asset";
const SIGN_TOOL = "get-signed-thumbnails";

const LINK = "https://media.example.com/catalog/walnut-chair.jpg";
const linkArgs = (extra: Record<string, unknown> = {}) => ({
  resource_type: "image",
  upload_request: { file: LINK, asset_folder: "spring-catalog", tags: ["chairs"], ...extra },
});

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

// The host calls upload-asset with these arguments and sends the app the
// result, as a chat does. Pass result: "none" or "cancel" for the other ends.
async function openUpload(page: Page, args: unknown = linkArgs(), params: Record<string, string> = {}) {
  const query = new URLSearchParams({ tool: UPLOAD_TOOL, result: "send", args: JSON.stringify(args), ...params });
  await page.goto("/?" + query.toString());
  const app = page.locator("#app").contentFrame();
  await expect(app.locator("main")).toBeVisible();
  return app;
}

function hostMessages(page: Page, method: string): Promise<HostMessage[]> {
  return page.evaluate((m) => window.hostLog.filter((e) => e.method === m), method);
}

async function toolCalls(page: Page, name: string) {
  return (await hostMessages(page, "tools/call")).filter((c) => c.params.name === name).map((c) => c.params.arguments);
}

async function analyticsEvents(page: Page) {
  const urls = await page.evaluate(() => window.analyticsEvents);
  return urls.map((u) => {
    expect(u.startsWith(ANALYTICS_ENDPOINT), u).toBe(true);
    const url = new URL(u);
    return { ...Object.fromEntries(url.searchParams), _name: url.pathname.slice(1) };
  });
}

const heading = (app: FrameLocator) => app.getByRole("heading", { level: 1 });

// Answers the upload-asset call with this error.
async function failUpload(page: Page, text: string) {
  await page.route("**/call", (route) => {
    if (route.request().postDataJSON().name !== UPLOAD_TOOL) return route.fallback();
    return route.fulfill({ json: { isError: true, content: [{ type: "text", text }] } });
  });
}

// The app never uploads by itself: nothing to pick a file with, no form.
async function expectNoUploadControls(app: FrameLocator) {
  await expect(app.locator("input, select, textarea, .drop")).toHaveCount(0);
  await expect(app.getByRole("button", { name: /upload|browse|try again|choose/i })).toHaveCount(0);
}

test("the result: the details view under a success line, and nothing to upload with", async ({ page }) => {
  const app = await openUpload(page);
  await expect(app.locator(".done-status")).toHaveText("Uploaded to spring-catalog");
  await expect(heading(app)).toHaveText("walnut-chair");
  await expect(app.getByRole("button", { name: "Open in Console" })).toBeVisible();
  await expect(app.locator(".details")).toBeVisible();
  await expect(app.getByRole("progressbar")).toHaveCount(0);
  await expectNoUploadControls(app);
  // The host made the call; the app made none.
  expect(await toolCalls(page, UPLOAD_TOOL)).toEqual([]);
});

test("while the call runs there is only a short waiting line", async ({ page }) => {
  await page.goto("/?" + new URLSearchParams({ tool: UPLOAD_TOOL, result: "none", args: JSON.stringify(linkArgs()) }));
  const app = page.locator("#app").contentFrame();
  await expect(app.locator(".status")).toHaveText("Preparing upload…");
  await expect(app.getByRole("progressbar")).toHaveCount(0);
  await expect(app.locator("button, input")).toHaveCount(0);
});

test("a failed or cancelled upload: one quiet line, nothing to press", async ({ page }) => {
  await failUpload(page, "File size too large. Got 12582912. Maximum is 10485760.");
  const failed = await openUpload(page);
  await expect(failed.locator("main")).toHaveText("The upload did not finish.");
  await expect(failed.locator("button")).toHaveCount(0);

  const cancelled = await openUpload(page, linkArgs(), { result: "cancel" });
  await expect(cancelled.locator("main")).toHaveText("The upload did not finish.");
  await expect(cancelled.locator("button")).toHaveCount(0);
  expect(await toolCalls(page, UPLOAD_TOOL)).toEqual([]);
});

test("a result the app can't read is not called a failure", async ({ page }) => {
  await page.route("**/call", (route) => {
    if (route.request().postDataJSON().name !== UPLOAD_TOOL) return route.fallback();
    return route.fulfill({ json: { content: [{ type: "text", text: "Uploaded walnut-chair (output shortened)" }] } });
  });
  const app = await openUpload(page);
  await expect(app.locator("main")).toHaveText("The result can’t be shown here. The assistant has the details.");
  await expect(app.locator("main")).not.toContainText("did not finish");
  await expect.poll(async () => (await analyticsEvents(page)).map((e) => e["action"] || e["error_code"]).filter(Boolean))
    .toEqual(["result_unreadable"]);
});

test("an async upload ends on a short queued message", async ({ page }) => {
  const app = await openUpload(page, linkArgs({ async: true }));
  await expect(heading(app)).toHaveText("Upload queued");
  await expect(app.locator("main")).toContainText("Cloudinary accepted the file and is processing it.");
  await expect(app.locator("main")).toContainText("Batch ID: batch-0412");
  await expect(app.locator(".details")).toHaveCount(0);
});

test.describe("Restricted uploads", () => {
  const publicId = "oak-board-hero";
  const args = {
    resource_type: "image",
    upload_request: { file: "https://media.example.com/catalog/oak-board-hero.png", type: "authenticated" },
  };
  const signArgs = {
    variant: "preview",
    assets: [{ public_id: publicId, resource_type: "image", type: "authenticated", version: UPLOAD_VERSION, format: "png", is_audio: false }],
  };

  test("an authenticated asset asks the server to sign its preview, and shows it", async ({ page }) => {
    const signed = `https://res.cloudinary.com/example-shop/image/authenticated/s--TESTSIG1--/c_limit,w_1000,h_1000,f_auto,q_auto/v${UPLOAD_VERSION}/${publicId}.png`;
    await page.route("**/call", async (route) => {
      if (route.request().postDataJSON().name !== SIGN_TOOL) return route.fallback();
      return route.fulfill({ json: { content: [{ type: "text", text: JSON.stringify({ urls: [signed] }) }] } });
    });
    await page.route("https://res.cloudinary.com/**", (route) => route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#8aa"/></svg>',
    }));
    const app = await openUpload(page, args);
    await expect(app.locator(".done-status")).toBeVisible();
    await expect(app.locator("#preview-still")).toHaveAttribute("src", signed);
    await expect(app.locator("#preview-still")).toBeVisible();
    expect(await toolCalls(page, SIGN_TOOL)).toEqual([signArgs]);
  });

  test("a preview that can't be signed shows the lock", async ({ page }) => {
    // The test host has no signing tool, like a hosted server.
    const app = await openUpload(page, args);
    await expect(app.locator(".done-status")).toBeVisible();
    await expect(app.locator(".lock")).toContainText("Restricted");
    await expect(app.locator(".fact-list dd").last()).toHaveText("Restricted (authenticated)");
    expect(await toolCalls(page, SIGN_TOOL)).toEqual([signArgs]);
  });
});

// Hosted mode with CLOUDINARY_MCP_HOSTED_THUMBNAILS=on (see gallery.spec.ts).
test.describe("Hosted preview from the gateway", () => {
  const args = {
    resource_type: "image",
    upload_request: { file: "https://media.example.com/catalog/oak-board-hero.png", type: "authenticated" },
  };

  test("an authenticated upload shows its preview from the gateway, with no signing call", async ({ page }) => {
    const app = await openUpload(page, args, { mode: "hosted" });
    await expect(app.locator(".done-status")).toBeVisible();
    const still = app.locator("#preview-still");
    await expect(still).toBeVisible();
    const src = new URL((await still.getAttribute("src"))!);
    expect(src.pathname).toBe(`${GATEWAY_THUMBS_PATH}/image/authenticated/v${UPLOAD_VERSION}/preview`);
    expect(Object.fromEntries(src.searchParams)).toEqual({ public_id: "oak-board-hero", token: THUMB_TOKEN, cloud_name: CLOUD });
    await expect(app.locator(".lock")).toHaveCount(0);
    expect(await toolCalls(page, SIGN_TOOL)).toEqual([]);
    expect(await toolCalls(page, THUMBNAIL_ACCESS_TOOL)).toEqual([{}]);
    expect(await page.evaluate(() => JSON.stringify(window.hostLog))).not.toContain(THUMB_TOKEN);
  });

  test("when the access tool fails, it shows the lock as before", async ({ page }) => {
    await page.route("**/call?*", (route) => {
      if (route.request().postDataJSON().name !== THUMBNAIL_ACCESS_TOOL) return route.fallback();
      return route.fulfill({ json: { isError: true, content: [{ type: "text", text: "Thumbnail access is not available." }] } });
    });
    const app = await openUpload(page, args, { mode: "hosted" });
    await expect(app.locator(".done-status")).toBeVisible();
    await expect(app.locator(".lock")).toContainText("Restricted");
  });
});

test("reports a larger height when a row opens and the smaller one again when it closes", async ({ page }) => {
  const app = await openUpload(page, linkArgs(), { tall: "1" });
  await expect(app.locator(".done-status")).toBeVisible();
  const reported = async () => {
    const sizes = await hostMessages(page, "ui/notifications/size-changed");
    return sizes.length ? (sizes[sizes.length - 1]!.params.height as number) : 0;
  };
  await expect.poll(reported).toBeGreaterThan(200);
  const closed = await reported();
  await app.locator("#row-links").click();
  await expect.poll(reported).toBeGreaterThan(closed + 50);
  await app.locator("#row-links").click();
  await expect.poll(reported).toBe(closed);
});

test("colors follow the host's theme, light and dark", async ({ page }) => {
  const light = await openUpload(page);
  await expect(light.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await light.locator("body").evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(255, 255, 255)");
  const dark = await openUpload(page, linkArgs(), { theme: "dark" });
  await expect(dark.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await dark.locator("body").evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(31, 30, 29)");
});

test.describe("Usage analytics", () => {
  // Values from this flow that must never appear in an event.
  const forbidden = ["walnut-chair", "spring-catalog", "chairs", "media.example.com", UPLOADED_ASSET_ID]
    .map((s) => s.toLowerCase());

  function expectNoNames(events: Record<string, string>[]) {
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(event["app"]).toBe("asset-upload");
      expect(event["tool"]).toBe(UPLOAD_TOOL);
      for (const [key, value] of Object.entries(event)) {
        const v = String(value).toLowerCase();
        for (const f of forbidden) expect(v.includes(f), `${key}=${value} holds "${f}"`).toBe(false);
      }
    }
  }
  const actions = async (page: Page) => (await analyticsEvents(page)).map((e) => e["action"]).filter(Boolean);

  test("events fire for render, the result and the details actions, and carry no names", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const app = await openUpload(page);
    await expect(app.locator(".done-status")).toBeVisible();
    await app.locator("#row-links").click();
    await app.getByRole("button", { name: "More actions" }).click();
    await app.getByRole("menuitem", { name: "Copy URL", exact: true }).click();
    await app.getByRole("button", { name: "Open in Console" }).click();

    await expect.poll(() => actions(page)).toEqual(["upload_succeeded", "section_opened", "copy_url", "open_in_console"]);
    const events = await analyticsEvents(page);
    expect(events.filter((e) => e["event"] === "rendered")).toHaveLength(1);
    expect(events.find((e) => e["action"] === "upload_succeeded")).toMatchObject({ kind: "image", queued: "no" });
    expectNoNames(events);
  });

  test("a failed upload sends its reason from a closed list, never the message", async ({ page }) => {
    await failUpload(page, "File size too large. Got 12582912. Maximum is 10485760.");
    const app = await openUpload(page);
    await expect(app.locator("main")).toHaveText("The upload did not finish.");
    await expect.poll(() => actions(page)).toEqual(["upload_failed"]);
    const events = await analyticsEvents(page);
    expect(events.find((e) => e["action"] === "upload_failed")).toMatchObject({ reason: "too_large" });
    expectNoNames(events);
  });

  test("with CLOUDINARY_MCP_TELEMETRY=off no event fires, and the CSP has no analytics origin", async ({ page, request }) => {
    const app = await openUpload(page, linkArgs(), { telemetry: "off" });
    expect(await app.locator("body").evaluate(() => window.__MCP_TELEMETRY__)).toEqual({ enabled: false });
    await expect(app.locator(".done-status")).toBeVisible();
    // Events are sent at once; a short wait covers any late one.
    await page.waitForTimeout(500);
    expect(await analyticsEvents(page)).toEqual([]);

    const on = await (await request.get("/resource?tool=upload-asset")).json();
    const off = await (await request.get("/resource?tool=upload-asset&telemetry=off")).json();
    expect(on.uri).toBe("ui://cloudinary/asset-upload/upload-asset.html");
    expect(on._meta.ui.csp.connectDomains).toEqual(["https://analytics-api.cloudinary.com"]);
    expect(off._meta.ui.csp).not.toHaveProperty("connectDomains");
  });
});
