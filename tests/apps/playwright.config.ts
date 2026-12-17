/*
 * Browser tests for the MCP Apps. They drive the built gallery inside a local
 * fake host (host/), with mock data only. Run `npm run build`, then
 * `npm run test:apps`.
 */
import { defineConfig, devices } from "@playwright/test";

// Not the scratch harness's port, so a running copy of it is never reused.
const PORT = Number(process.env["APPS_TEST_PORT"] || 4518);

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  forbidOnly: !!process.env["CI"],
  reporter: "list",
  // Next to this file (the default is next to package.json); git ignores it.
  outputDir: "test-results",
  // Room for anti-aliasing noise; a moved or resized card changes far more.
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01 } },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Fixed size, language, clock zone and color scheme keep the
        // layout and the dates on the cards the same on every run.
        viewport: { width: 1280, height: 800 },
        locale: "en-US",
        timezoneId: "UTC",
        colorScheme: "light",
      },
    },
  ],
  webServer: {
    command: "node host/server.mjs",
    url: `http://127.0.0.1:${PORT}/health`,
    env: { PORT: String(PORT) },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
