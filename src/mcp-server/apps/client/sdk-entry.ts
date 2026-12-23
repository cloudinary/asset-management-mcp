/*
 * Browser entry for the apps' host bridge: the official MCP Apps SDK.
 *
 * scripts/build-app-sdk.mjs bundles this file with esbuild into one script
 * (app-sdk-bundle.ts), which every app embeds in its single HTML document.
 * The apps' own JavaScript is plain script text, so it reaches the SDK
 * through this one global.
 */
import { App } from "@modelcontextprotocol/ext-apps";

declare global {
  interface Window {
    McpApp: typeof App;
  }
}

window.McpApp = App;
