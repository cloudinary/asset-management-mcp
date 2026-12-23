/*
 * Bundles the MCP Apps SDK (@modelcontextprotocol/ext-apps) for the browser
 * and writes it as a string to src/mcp-server/apps/app-sdk-bundle.ts.
 *
 * The apps are single HTML documents with no external scripts, so the SDK is
 * embedded in each one. Runs before the server build (see "build" in
 * package.json).
 */
import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const ENTRY = "src/mcp-server/apps/client/sdk-entry.ts";
const OUT = "src/mcp-server/apps/app-sdk-bundle.ts";

const result = await build({
  entryPoints: [ENTRY],
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  legalComments: "none",
  write: false,
});

// The script sits inside a <script> element: no text in it may end the
// element or open an HTML comment. Both can only occur inside a string, a
// regular expression or a template, where the added backslash changes nothing.
const js = result.outputFiles[0].text
  .replace(/<\/(script)/gi, "<\\/$1")
  .replace(/<!--/g, "<\\!--");

await writeFile(
  OUT,
  `// Auto-generated at build time by scripts/build-app-sdk.mjs. Do not edit.
export const APP_SDK_JS: string = ${JSON.stringify(js)};
`,
);

const kb = (n) => (n / 1024).toFixed(1) + " KB";
console.log(`Bundled the MCP Apps SDK: ${kb(Buffer.byteLength(js))}, ${kb(gzipSync(js).length)} gzipped`);
