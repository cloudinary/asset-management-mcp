/*
 * Usage analytics settings for the MCP Apps.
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

/** The cloud name this server is set up with, or "". */
export function configuredCloudName(
  serverCloudName?: string,
  env: Record<string, string | undefined> = process.env,
): string {
  return (serverCloudName ?? "").trim() || cloudNameFromEnv(env);
}

/** serverCloudName is the cloud name the server was started with (for example the --cloud-name flag). */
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

/** Bake the server's cloud name into the served HTML as `window.__MCP_CLOUD_NAME__`. */
export function injectCloudName(html: string, cloudName: string): string {
  if (!/^[a-z0-9_-]{1,64}$/.test(cloudName)) return html;
  const inject = `<script>window.__MCP_CLOUD_NAME__=${JSON.stringify(cloudName)};</script>`;
  return html.replace("</head>", `${inject}</head>`);
}
