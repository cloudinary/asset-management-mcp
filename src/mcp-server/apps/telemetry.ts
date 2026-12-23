/*
 * Usage analytics settings for the MCP Apps.
 *
 * The apps send anonymous usage events (which app, which action, on which
 * host) to Cloudinary. This module decides whether they may, and bakes the
 * few values the app needs into the served HTML, the same way the tool name
 * is baked in.
 *
 * Turn it off with CLOUDINARY_MCP_TELEMETRY=off or DO_NOT_TRACK=1.
 */

import { isRemoteMCP } from "../../hooks/runtimeMode.js";
import { SDK_METADATA } from "../../lib/config.js";

export const ANALYTICS_ORIGIN = "https://analytics-api.cloudinary.com";

export type AppTelemetry =
  | { enabled: false }
  | {
    enabled: true;
    cloudName: string;
    serverMode: "local" | "hosted";
    appVersion: string;
  };

const OFF_VALUES = new Set(["off", "false", "0", "no"]);

export function telemetryEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const setting = (env["CLOUDINARY_MCP_TELEMETRY"] ?? "").trim().toLowerCase();
  if (OFF_VALUES.has(setting)) return false;
  const dnt = (env["DO_NOT_TRACK"] ?? "").trim().toLowerCase();
  if (dnt === "1" || dnt === "true") return false;
  return true;
}

/** The cloud name only. The API key and secret never leave this function. */
function cloudNameFromEnv(env: Record<string, string | undefined>): string {
  const direct = (env["CLOUDINARY_CLOUD_NAME"] ?? "").trim();
  if (direct) return direct;
  const url = env["CLOUDINARY_URL"];
  if (!url) return "";
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/**
 * The cloud name this server works with, or "" when it has none of its own
 * (a hosted server, which serves many accounts).
 */
export function configuredCloudName(
  serverCloudName?: string,
  env: Record<string, string | undefined> = process.env,
): string {
  return (serverCloudName ?? "").trim() || cloudNameFromEnv(env);
}

/**
 * serverCloudName is the cloud name the server was started with (for example
 * the --cloud-name flag). It wins over the environment, as it does for API
 * calls.
 */
export function resolveAppTelemetry(
  serverCloudName?: string,
  env: Record<string, string | undefined> = process.env,
): AppTelemetry {
  if (!telemetryEnabled(env)) return { enabled: false };
  return {
    enabled: true,
    cloudName: configuredCloudName(serverCloudName, env),
    serverMode: isRemoteMCP() ? "hosted" : "local",
    appVersion: SDK_METADATA.sdkVersion,
  };
}

/** Bake the settings into the served HTML as `window.__MCP_TELEMETRY__`. */
export function injectTelemetry(html: string, telemetry: AppTelemetry): string {
  // "<" is escaped so a value can never close the script element.
  const json = JSON.stringify(telemetry).replace(/</g, "\\u003c");
  const inject = `<script>window.__MCP_TELEMETRY__=${json};</script>`;
  return html.replace("</head>", `${inject}</head>`);
}

/**
 * Bake the server's cloud name into the served HTML as
 * `window.__MCP_CLOUD_NAME__`. The gallery builds an asset's delivery URL
 * with it when a result leaves the URL out (a search with `fields`). It is
 * written whether usage analytics is on or off, and it is sent nowhere.
 */
export function injectCloudName(html: string, cloudName: string): string {
  if (!/^[a-z0-9_-]{1,64}$/.test(cloudName)) return html;
  const inject = `<script>window.__MCP_CLOUD_NAME__=${JSON.stringify(cloudName)};</script>`;
  return html.replace("</head>", `${inject}</head>`);
}
