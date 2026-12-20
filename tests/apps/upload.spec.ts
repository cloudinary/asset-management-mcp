/*
 * The asset upload app, driven in a browser inside the local test host.
 * Mock data only (host/fixtures.mjs): the upload tool is answered by a mock
 * that stores nothing, and no request leaves the machine.
 */
import { test, expect, type FrameLocator, type Page } from "@playwright/test";
import { Buffer } from "node:buffer";
import { UPLOADED_ASSET_ID, UPLOAD_VERSION } from "./host/fixtures.mjs";

type HostMessage = { method: string; params: any };

declare global {
  interface Window {
    hostLog: HostMessage[];
    analyticsEvents: string[];
    __MCP_TELEMETRY__?: unknown;
  }
}

const ANALYTICS_ENDPOINT = "https://analytics-api.cloudinary.com/mcp_app_event?";
const UPLOAD_TOOL = "upload-asset";
const SIGN_TOOL = "get-signed-thumbnails";

// A real 2×2 PNG, small enough to read in the logs.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP4z8DwnwEIGBgY/jMwMAAAIP8E/AK4sR0AAAAASUVORK5CYII=",
  "base64",
);
const PNG_FILE = { name: "oak-board-hero.png", mimeType: "image/png", buffer: PNG };
const PNG_DATA = "data:image/png;base64," + PNG.toString("base64");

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

// result=none: the host sends the tool input but no result, so the app stays
// on its own screens. Pass result: "send" for the assistant's own call.
async function openUpload(page: Page, params: Record<string, string> = {}) {
  const query = new URLSearchParams({ tool: UPLOAD_TOOL, result: "none", ...params });
  await page.goto("/?" + query.toString());
  const app = page.locator("#app").contentFrame();
  await expect(app.locator("main")).toBeVisible();
  return app;
}

async function stageFile(app: FrameLocator, file = PNG_FILE) {
  await app.locator("#file-input").setInputFiles(file);
  await expect(app.getByRole("button", { name: "Remove this file" })).toBeVisible();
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
    return Object.fromEntries(new URL(u).searchParams);
  });
}

const heading = (app: FrameLocator) => app.getByRole("heading", { level: 1 });
const nameField = (app: FrameLocator) => app.getByLabel("Name", { exact: true });
const folderField = (app: FrameLocator) => app.getByRole("combobox", { name: "Folder" });
const tagField = (app: FrameLocator) => app.getByRole("textbox", { name: "Tags" });
const moreOptions = (app: FrameLocator) => app.locator("#more-options");
const uploadButton = (app: FrameLocator) => app.getByRole("button", { name: "Upload", exact: true });

// Answers the first upload-asset call with this error, then lets calls through.
async function failFirstUpload(page: Page, text: string) {
  let calls = 0;
  await page.route("**/call", (route) => {
    if (route.request().postDataJSON().name !== UPLOAD_TOOL || calls++ > 0) return route.fallback();
    return route.fulfill({ json: { isError: true, content: [{ type: "text", text }] } });
  });
}

test("choose a file: a drop zone that works from the keyboard, and a link field", async ({ page }) => {
  const app = await openUpload(page);
  await expect(heading(app)).toHaveText("Upload to Cloudinary");
  const zone = app.getByRole("button", { name: "Browse files" });
  await expect(zone).toHaveAccessibleDescription("Drop a file here Images, videos, PDFs and other files, up to 60 MB");
  await expect(app.getByLabel("Or paste a link to a file")).toHaveAttribute("placeholder", "https://");
  await expect(app.getByRole("button", { name: "Add", exact: true })).toBeVisible();
  await expect(app.locator("#theme-btn")).toHaveCount(0);

  // Tab reaches the zone, its focus ring shows, and Enter opens the chooser.
  await heading(app).focus();
  await page.keyboard.press("Tab");
  await expect(zone).toBeFocused();
  expect(await zone.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(PNG_FILE);
  await expect(nameField(app)).toHaveValue("oak-board-hero");
  await expect(nameField(app)).toBeFocused();

  // Removing the file goes back here, with the focus on the zone; Space opens it too.
  await app.getByRole("button", { name: "Remove this file" }).click();
  await expect(zone).toBeFocused();
  const again = page.waitForEvent("filechooser");
  await page.keyboard.press(" ");
  await again;

  // A link: the row names the file and the form fills in from it. Nothing is fetched.
  await app.getByLabel("Or paste a link to a file").fill("https://media.example.com/catalog/walnut-chair.jpg?v=2");
  await app.getByLabel("Or paste a link to a file").press("Enter");
  await expect(app.locator(".file-name")).toHaveText("walnut-chair.jpg");
  await expect(app.locator(".file-meta")).toHaveText("JPG image from a link");
  await expect(nameField(app)).toHaveValue("walnut-chair");
});

test("ready: only Name, Folder and Tags show; every other option is inside the closed More options row", async ({ page }) => {
  const app = await openUpload(page);
  await stageFile(app);
  await expect(app.locator(".file-name")).toHaveText("oak-board-hero.png");
  await expect(app.locator(".file-meta")).toHaveText(`PNG image, 2×2, ${PNG.length} B`);

  const visibleControls = app.locator("main").locator("input:visible, select:visible, textarea:visible");
  await expect(visibleControls).toHaveCount(3);
  await expect(nameField(app)).toBeVisible();
  await expect(folderField(app)).toBeVisible();
  await expect(tagField(app)).toBeVisible();
  await expect(moreOptions(app)).toHaveAttribute("aria-expanded", "false");
  await expect(app.locator("#panel-more")).toBeHidden();
  // A real summary: what the file filled in.
  await expect(app.locator("#more-sum")).toHaveText("Resource type: image, format: png");
  await expect(app.locator(".actions button")).toHaveText(["Upload"]);

  // Every field the tool takes is offered: the three above, the rest in the row.
  const schemaKeys: string[] = await app.locator("body").evaluate(() => Object.keys((window as any).UPLOAD_SCHEMA));
  const notShown = ["display_name", "asset_folder", "tags", "file", "eval", "on_success"];
  const inRow = await app.locator("#panel-more [data-key]").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset["key"]));
  expect([...inRow].sort()).toEqual(schemaKeys.filter((k) => !notShown.includes(k)).sort());
  expect(inRow.length).toBeGreaterThan(40);

  await moreOptions(app).click();
  await expect(moreOptions(app)).toHaveAttribute("aria-expanded", "true");
  await expect(app.locator("#panel-more .group-title")).toHaveText([
    "Name and ID", "Type and access", "Metadata", "Transformations", "Analysis and add-ons", "Other",
  ]);
  await expect(visibleControls).toHaveCount(3 + inRow.length);
  await expect(app.getByLabel("Overwrite")).toHaveValue("");
  await expect(app.getByLabel("Resource type", { exact: true })).toHaveValue("image");
});

test("the upload tool gets exactly what the form holds, and Done shows the details view", async ({ page }) => {
  const app = await openUpload(page);
  await stageFile(app);
  await nameField(app).fill("Oak board hero");

  // The folder list comes from search-folders; arrows and Enter pick one.
  await folderField(app).click();
  await expect(app.getByRole("option")).toHaveCount(4);
  await folderField(app).fill("kit");
  await expect(app.getByRole("option")).toHaveText(["spring-catalog/kitchen"]);
  await folderField(app).press("ArrowDown");
  await expect(app.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await folderField(app).press("Enter");
  await expect(folderField(app)).toHaveValue("spring-catalog/kitchen");
  await expect(app.getByRole("listbox", { name: "Folders" })).toBeHidden();

  // Tags: Enter or a comma adds one; text left in the field is added too.
  await tagField(app).fill("kitchen");
  await tagField(app).press("Enter");
  await tagField(app).pressSequentially("hero,");
  await expect(app.getByRole("list", { name: "Tags" }).getByRole("listitem")).toHaveText(["kitchen", "hero"]);
  await tagField(app).fill("spring");

  await moreOptions(app).click();
  const publicId = "spring-catalog/kitchen/oak-board-hero";
  await app.getByLabel("Public ID", { exact: true }).fill(publicId);
  await app.getByLabel("Overwrite").selectOption("true");
  // Off is sent as false, not left out.
  await app.getByLabel("Unique filename").selectOption("false");
  await app.getByLabel("Auto tagging").fill("0.6");
  await app.getByLabel("Context", { exact: true }).fill("alt=Oak board");
  await app.getByLabel("Metadata", { exact: true }).fill('{"campaign":"Spring 2026"}');
  await expect(app.locator("#more-sum")).toHaveText("Public ID, unique filename: off, +6 more");

  await uploadButton(app).click();
  await expect(heading(app)).toHaveText("Oak board hero");
  expect(await toolCalls(page, UPLOAD_TOOL)).toEqual([{
    resource_type: "image",
    upload_request: {
      display_name: "Oak board hero",
      asset_folder: "spring-catalog/kitchen",
      tags: ["kitchen", "hero", "spring"],
      public_id: publicId,
      overwrite: true,
      unique_filename: false,
      auto_tagging: 0.6,
      context: "alt=Oak board",
      metadata: { campaign: "Spring 2026" },
      format: "png",
      file: PNG_DATA,
    },
  }]);

  // Done: a status line, then the details view for the new asset.
  await expect(app.locator(".done-status")).toHaveText("Uploaded to spring-catalog/kitchen");
  await expect(app.locator(".done-status")).toHaveAttribute("role", "status");
  await expect(app.locator(".sub")).toHaveText(/^PNG image, 320×200, \d+ B$/);
  await expect(app.getByRole("button", { name: "Open in Console" })).toBeVisible();
  await expect(app.getByRole("button", { name: "More actions" })).toHaveAttribute("aria-haspopup", "menu");
  await expect(app.locator(".fact-list dt")).toHaveText(["Public ID", "Folder", "Created", "Access"]);
  await expect(app.locator(".fact-list dd")).toHaveText([publicId, "spring-catalog/kitchen", "Dec 20, 2026", "Public"]);
  await expect(app.getByRole("list", { name: "Tags" }).getByRole("listitem")).toHaveText(["kitchen", "hero", "spring"]);
  await expect(app.locator(".row-btn .row-title")).toHaveText(["Links", "Metadata", "JSON"]);
  await expect(app.locator("#preview-still")).toHaveAttribute("src", /\/c_limit,w_1000,h_1000,f_auto,q_auto\/v\d+\//);
  await expect(app.locator("#preview-still")).toBeVisible();
  // No Upload another, no Open in Browser.
  await expect(app.getByRole("button", { name: /upload another|open in browser/i })).toHaveCount(0);

  // The rows work as in the details app.
  await app.locator("#row-metadata").click();
  await expect(app.locator("#panel-metadata")).toBeVisible();
  // The user's own upload: the model isn't told.
  expect(await hostMessages(page, "ui/update-model-context")).toEqual([]);
});

test("uploading: a progress bar and a status line, and no Cancel button", async ({ page }) => {
  let release: (() => void) | undefined;
  await page.route("**/call", async (route) => {
    if (route.request().postDataJSON().name !== UPLOAD_TOOL) return route.fallback();
    await new Promise<void>((resolve) => { release = resolve; });
    return route.fallback();
  });
  const app = await openUpload(page);
  await stageFile(app);
  await uploadButton(app).click();

  await expect(heading(app)).toHaveText("Uploading");
  await expect(app.locator(".file-name")).toHaveText("oak-board-hero.png");
  await expect(app.getByRole("progressbar", { name: "Upload progress" })).toBeVisible();
  await expect(app.locator(".progress-text")).toHaveText("Uploading…");
  // Cancelling isn't possible: the host gives the app no way to stop a call.
  await expect(app.getByRole("button")).toHaveCount(0);

  await expect.poll(() => !!release).toBe(true);
  release!();
  await expect(app.locator(".done-status")).toBeVisible();
});

test("error: a quiet alert, then Try again sends the same request; Choose another file keeps the form", async ({ page }) => {
  await failFirstUpload(page, "File size too large. Got 12582912. Maximum is 10485760.");
  const app = await openUpload(page);
  await stageFile(app);
  await folderField(app).fill("brand-assets");
  await uploadButton(app).click();

  const alert = app.getByRole("alert");
  await expect(alert.locator(".alert-title")).toHaveText("The upload did not finish");
  await expect(alert.locator(".alert-text")).toHaveText("The file is larger than your plan allows (limit 10 MB). Nothing was saved.");
  await expect(app.locator(".file-name")).toHaveText("oak-board-hero.png");
  await expect(app.locator(".actions button")).toHaveText(["Choose another file", "Try again"]);
  await expect(app.getByRole("button", { name: "Try again" })).toBeFocused();

  await app.getByRole("button", { name: "Try again" }).click();
  await expect(app.locator(".done-status")).toHaveText("Uploaded to brand-assets");
  const sent = await toolCalls(page, UPLOAD_TOOL);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);

  // Choose another file: back to the drop zone; the folder stays, the name
  // follows the new file.
  await failFirstUpload(page, "File size too large. Got 12582912. Maximum is 10485760.");
  const again = await openUpload(page);
  await stageFile(again);
  await folderField(again).fill("brand-assets");
  await uploadButton(again).click();
  await again.getByRole("button", { name: "Choose another file" }).click();
  await expect(again.getByRole("button", { name: "Browse files" })).toBeFocused();
  await stageFile(again, { ...PNG_FILE, name: "linen-napkins.png" });
  await expect(nameField(again)).toHaveValue("linen-napkins");
  await expect(folderField(again)).toHaveValue("brand-assets");
});

test("options the server refuses: Edit options goes back to the form with the same file", async ({ page }) => {
  const issues = [{ code: "invalid_type", path: ["upload_request", "access_control"], message: "Expected array, received string" }];
  await failFirstUpload(page, `MCP error -32602: Input validation error: Invalid arguments for tool upload-asset: ${JSON.stringify(issues)}`);
  const app = await openUpload(page);
  await stageFile(app);
  await uploadButton(app).click();

  await expect(app.getByRole("alert").locator(".alert-text")).toHaveText(
    "Some options aren’t valid: upload_request.access_control: Expected array, received string. Nothing was saved.");
  await expect(app.locator(".actions button")).toHaveText(["Choose another file", "Edit options"]);
  await app.getByRole("button", { name: "Edit options" }).click();
  await expect(app.locator(".file-name")).toHaveText("oak-board-hero.png");
  await expect(moreOptions(app)).toHaveAttribute("aria-expanded", "true");
  await uploadButton(app).click();
  await expect(app.locator(".done-status")).toBeVisible();
});

test.describe("The assistant's call", () => {
  test("a link: uploading, then the details view", async ({ page }) => {
    let release: (() => void) | undefined;
    await page.route("**/call", async (route) => {
      if (route.request().postDataJSON().name !== UPLOAD_TOOL) return route.fallback();
      await new Promise<void>((resolve) => { release = resolve; });
      return route.fallback();
    });
    const args = {
      resource_type: "image",
      upload_request: { file: "https://media.example.com/catalog/walnut-chair.jpg", asset_folder: "spring-catalog", tags: ["chairs"] },
    };
    const app = await openUpload(page, { result: "send", args: JSON.stringify(args) });
    await expect(heading(app)).toHaveText("Uploading");
    await expect(app.locator(".file-name")).toHaveText("walnut-chair.jpg");
    await expect(app.locator(".file-meta")).toHaveText("JPG image from a link");

    await expect.poll(() => !!release).toBe(true);
    release!();
    await expect(app.locator(".done-status")).toHaveText("Uploaded to spring-catalog");
    await expect(heading(app)).toHaveText("walnut-chair");
    // The host made the call; the app made none.
    expect(await toolCalls(page, UPLOAD_TOOL)).toEqual([]);
  });

  test("a file:// path the server can't read: the user drops that file, and it uploads with the assistant's values", async ({ page }) => {
    const path = "/Users/someone/Pictures/oak-board-hero.png";
    const args = {
      resource_type: "image",
      upload_request: { file: "file://" + path, asset_folder: "spring-catalog", tags: ["kitchen"], display_name: "Oak board hero" },
    };
    const app = await openUpload(page, { result: "send", args: JSON.stringify(args) });
    const alert = app.getByRole("alert");
    await expect(alert.locator(".alert-title")).toHaveText("File not found");
    await expect(alert.locator(".alert-text")).toContainText("oak-board-hero.png");
    await expect(alert.locator(".alert-path")).toHaveText(path);
    const zone = app.getByRole("button", { name: "Browse files" });
    await expect(zone).toHaveAccessibleDescription(/^Drop oak-board-hero\.png here/);

    // A real drop on the zone.
    const dt = await app.locator("body").evaluateHandle((_, b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], "oak-board-hero.png", { type: "image/png" }));
      return transfer;
    }, PNG.toString("base64"));
    await zone.dispatchEvent("drop", { dataTransfer: dt });

    await expect(app.locator(".done-status")).toHaveText("Uploaded to spring-catalog");
    expect(await toolCalls(page, UPLOAD_TOOL)).toEqual([{
      resource_type: "image",
      upload_request: { asset_folder: "spring-catalog", tags: ["kitchen"], display_name: "Oak board hero", format: "png", file: PNG_DATA },
    }]);
    // The assistant asked for this upload, so the model is told how it ended.
    await expect.poll(async () => (await hostMessages(page, "ui/update-model-context")).map((m) => m.params.content[0].text))
      .toEqual([expect.stringContaining("public_id: spring-catalog/oak-board-hero")]);
  });

  test("no file at all: the refusal leads to Choose a file", async ({ page }) => {
    const app = await openUpload(page, { result: "send" });
    await expect(app.getByRole("alert").locator(".alert-text")).toHaveText(
      "Some options aren’t valid: upload_request.file: Required. Nothing was saved.");
    await expect(app.locator(".actions button")).toHaveText(["Choose a file"]);
    await app.getByRole("button", { name: "Choose a file" }).click();
    await expect(app.getByRole("button", { name: "Browse files" })).toBeVisible();
  });

  test("cancelled: a quiet notice, and Try again uploads the assistant's file from the app", async ({ page }) => {
    const args = { resource_type: "auto", upload_request: { file: "https://media.example.com/catalog/walnut-chair.jpg", tags: ["chairs"] } };
    const app = await openUpload(page, { result: "cancel", args: JSON.stringify(args) });
    await expect(app.locator(".alert .alert-title")).toHaveText("Upload cancelled");
    await expect(app.locator(".alert .alert-text")).toHaveText("The upload stopped before it finished.");
    await expect(app.locator(".actions button")).toHaveText(["Choose another file", "Try again"]);

    await app.getByRole("button", { name: "Try again" }).click();
    await expect(app.locator(".done-status")).toBeVisible();
    expect(await toolCalls(page, UPLOAD_TOOL)).toEqual([args]);
    await expect.poll(async () => (await hostMessages(page, "ui/update-model-context")).length).toBe(1);
  });
});

test("an async upload ends on a short queued message", async ({ page }) => {
  const app = await openUpload(page);
  await stageFile(app);
  await moreOptions(app).click();
  await app.getByLabel("Async", { exact: true }).selectOption("true");
  await uploadButton(app).click();
  await expect(heading(app)).toHaveText("Upload queued");
  await expect(app.locator("main")).toContainText("Cloudinary accepted the file and is processing it.");
  await expect(app.locator("main")).toContainText("Batch ID: batch-0412");
  await expect(app.locator(".details")).toHaveCount(0);
});

test.describe("Restricted uploads", () => {
  const publicId = "oak-board-hero";
  const signArgs = {
    variant: "preview",
    assets: [{ public_id: publicId, resource_type: "image", type: "authenticated", version: UPLOAD_VERSION, format: "png", is_audio: false }],
  };

  async function uploadAuthenticated(app: FrameLocator) {
    await stageFile(app);
    await moreOptions(app).click();
    await app.getByLabel("Delivery type").selectOption("authenticated");
    await uploadButton(app).click();
    await expect(app.locator(".done-status")).toBeVisible();
  }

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
    const app = await openUpload(page);
    await uploadAuthenticated(app);
    await expect(app.locator("#preview-still")).toHaveAttribute("src", signed);
    await expect(app.locator("#preview-still")).toBeVisible();
    expect(await toolCalls(page, SIGN_TOOL)).toEqual([signArgs]);
  });

  test("a preview that can't be signed shows the lock", async ({ page }) => {
    // The test host has no signing tool, like a hosted server.
    const app = await openUpload(page);
    await uploadAuthenticated(app);
    await expect(app.locator(".lock")).toContainText("Restricted");
    await expect(app.locator(".fact-list dd").last()).toHaveText("Restricted (authenticated)");
    expect(await toolCalls(page, SIGN_TOOL)).toEqual([signArgs]);
  });
});

test("reports a larger height when More options opens and the smaller one again when it closes", async ({ page }) => {
  const app = await openUpload(page, { tall: "1" });
  await stageFile(app);
  const reported = async () => {
    const sizes = await hostMessages(page, "ui/notifications/size-changed");
    return sizes.length ? (sizes[sizes.length - 1]!.params.height as number) : 0;
  };
  await expect.poll(reported).toBeGreaterThan(300);
  const closed = await reported();

  await moreOptions(app).click();
  await expect.poll(reported).toBeGreaterThan(closed + 500);

  // The host has grown the frame by now; the app must still report the smaller height.
  await moreOptions(app).click();
  await expect.poll(reported).toBe(closed);
});

test("keyboard: Tab through the form, the row toggles with Enter, tags come off with Backspace or their button", async ({ page }) => {
  const app = await openUpload(page);
  await stageFile(app);
  // The file was set without a click in the app, so the focus stayed put.
  await expect(nameField(app)).not.toBeFocused();
  await nameField(app).click();
  await page.keyboard.press("Tab");
  await expect(folderField(app)).toBeFocused();
  await expect(app.getByRole("listbox", { name: "Folders" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(app.getByRole("listbox", { name: "Folders" })).toBeHidden();
  await expect(folderField(app)).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  await expect(tagField(app)).toBeFocused();

  await page.keyboard.type("kitchen");
  await page.keyboard.press("Enter");
  await page.keyboard.type("hero");
  await page.keyboard.press("Enter");
  const chips = app.getByRole("list", { name: "Tags" }).getByRole("listitem");
  await expect(chips).toHaveText(["kitchen", "hero"]);
  await page.keyboard.press("Backspace");
  await expect(chips).toHaveText(["kitchen"]);
  await app.getByRole("button", { name: "Remove tag kitchen" }).click();
  await expect(chips).toHaveCount(0);
  await expect(tagField(app)).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(moreOptions(app)).toBeFocused();
  expect(await moreOptions(app).evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");
  await expect(moreOptions(app)).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(app.getByLabel("Public ID", { exact: true })).toBeFocused();
  await moreOptions(app).focus();
  await page.keyboard.press(" ");
  await expect(moreOptions(app)).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  await expect(uploadButton(app)).toBeFocused();
});

test("colors follow the host's theme, light and dark", async ({ page }) => {
  const light = await openUpload(page);
  await expect(light.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await light.locator("body").evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(255, 255, 255)");
  const dark = await openUpload(page, { theme: "dark" });
  await expect(dark.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await dark.locator("body").evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(31, 30, 29)");
});

test.describe("Usage analytics", () => {
  // Values from this flow that must never appear in an event.
  const forbidden = [
    "oak-board-hero", "Oak board hero", "brand-assets", "kitchen", "walnut-chair", "media.example.com",
    UPLOADED_ASSET_ID, PNG.toString("base64").slice(0, 24),
  ].map((s) => s.toLowerCase());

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
  const actionsAndErrors = async (page: Page) =>
    (await analyticsEvents(page)).map((e) => e["action"] || e["error_code"]).filter(Boolean);

  test("events fire for render, actions and errors, and carry no names", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await failFirstUpload(page, "File size too large. Got 12582912. Maximum is 10485760.");
    const app = await openUpload(page);
    await expect.poll(async () => (await analyticsEvents(page)).map((e) => e["event"])).toContain("rendered");
    const [rendered] = (await analyticsEvents(page)).filter((e) => e["event"] === "rendered");
    expect(rendered).toMatchObject({ app: "asset-upload", tool: UPLOAD_TOOL, screen: "pick" });

    await stageFile(app);
    await nameField(app).fill("Oak board hero");
    await folderField(app).fill("brand-assets");
    await tagField(app).fill("kitchen");
    await moreOptions(app).click();
    await uploadButton(app).click();
    await app.getByRole("button", { name: "Try again" }).click();
    await expect(app.locator(".done-status")).toBeVisible();
    await app.locator("#row-metadata").click();
    await app.getByRole("button", { name: "More actions" }).click();
    await app.getByRole("menuitem", { name: "Copy URL", exact: true }).click();
    await app.getByRole("button", { name: "Open in Console" }).click();

    await expect.poll(() => actionsAndErrors(page)).toEqual([
      "file_staged", "section_opened", "upload_started", "upload_failed", "upload_started", "upload_succeeded",
      "section_opened", "copy_url", "open_in_console",
    ]);
    const events = await analyticsEvents(page);
    const byAction = (a: string) => events.filter((e) => e["action"] === a);
    expect(byAction("file_staged")[0]).toMatchObject({ source: "browse", kind: "image", size_bucket: "under_1mb" });
    expect(byAction("upload_failed")[0]).toMatchObject({ flow: "form", reason: "too_large" });
    expect(byAction("upload_started").map((e) => e["flow"])).toEqual(["form", "retry"]);
    expect(byAction("upload_succeeded")[0]).toMatchObject({ flow: "retry", kind: "image", queued: "no" });
    expect(byAction("section_opened").map((e) => e["section"])).toEqual(["more_options", "metadata"]);
    expectNoNames(events);

    // A link counts as url_staged, without the link.
    const linked = await openUpload(page);
    await linked.getByLabel("Or paste a link to a file").fill("https://media.example.com/catalog/walnut-chair.jpg");
    await linked.getByRole("button", { name: "Add", exact: true }).click();
    await expect.poll(() => actionsAndErrors(page)).toEqual(["url_staged"]);
    expectNoNames(await analyticsEvents(page));
  });

  test("with CLOUDINARY_MCP_TELEMETRY=off no event fires, and the CSP has no analytics origin", async ({ page, request }) => {
    const app = await openUpload(page, { telemetry: "off" });
    expect(await app.locator("body").evaluate(() => window.__MCP_TELEMETRY__)).toEqual({ enabled: false });
    await stageFile(app);
    await moreOptions(app).click();
    await uploadButton(app).click();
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
