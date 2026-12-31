/*
 * App-only tools stay with the apps.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import { clientAppSupport } from "./ui-hint.js";

export const APP_ONLY_REFUSAL =
  "This tool is used by the Cloudinary views only, and this client shows no such view.";

/** True for a tool that only an app may call. */
export function isAppOnlyTool(meta: Record<string, unknown> | undefined): boolean {
  const ui = meta?.["ui"] as { visibility?: unknown } | undefined;
  const visibility = ui?.visibility;
  return Array.isArray(visibility) && visibility.length > 0
    && visibility.every((v) => v === "app");
}

export function attachAppOnlyGuard(
  server: McpServer,
  appOnlyTools: ReadonlySet<string>,
): void {
  if (appOnlyTools.size === 0) return;

  server.server.use("tools/list", async (request, ctx, next) => {
    const result = await next(request, ctx);
    const tools = (result as { tools?: unknown }).tools;
    if (!Array.isArray(tools) || clientAppSupport(server, ctx) !== "no") {
      return result;
    }
    return {
      ...result,
      tools: tools.filter((tool) =>
        !appOnlyTools.has(String((tool as { name?: unknown } | null)?.name))
      ),
    };
  });

  server.server.use("tools/call", async (request, ctx, next) => {
    const name = (request.params as { name?: unknown } | undefined)?.name;
    if (
      typeof name === "string" && appOnlyTools.has(name)
      && clientAppSupport(server, ctx) === "no"
    ) {
      return { content: [{ type: "text", text: APP_ONLY_REFUSAL }], isError: true };
    }
    return next(request, ctx);
  });
}
