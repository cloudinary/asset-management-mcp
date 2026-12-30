/*
 * Browser entry for the apps' host bridge: the official MCP Apps SDK.
 */
import { App } from "@modelcontextprotocol/ext-apps";

declare global {
  interface Window {
    McpApp: typeof App;
  }
}

window.McpApp = App;
