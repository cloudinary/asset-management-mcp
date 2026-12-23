/*
 * App-only tool that gives the apps access to thumbnails in hosted mode.
 *
 * A hosted server signs the user in with OAuth and holds no API secret, so it
 * cannot sign a delivery URL. Instead it asks the Cloudinary API gateway for a
 * short-lived thumbnail token, with the user's own OAuth token, and hands that
 * token to the app. The app then loads every thumbnail from the gateway, with
 * the token in the image URL.
 *
 * The thumbnail token is a credential. It travels only in the tool result's
 * `_meta`, which the host passes to the app and keeps out of the model's
 * context. It is never written to `content`, `structuredContent`, the app
 * HTML or a log.
 *
 * Off by default: set CLOUDINARY_MCP_HOSTED_THUMBNAILS=on on a hosted server
 * to turn it on.
 */

import type { CloudinaryAssetMgmtCore } from "../../core.js";
import { CloudConfig } from "../../hooks/cloudConfig.js";
import { isRemoteMCP } from "../../hooks/runtimeMode.js";
import { SDK_METADATA } from "../../lib/config.js";
import type { ToolDefinition } from "../tools.js";

export const THUMBNAIL_ACCESS_TOOL = "get-thumbnail-access";

/** Turns the feature on. Any other value, or none, leaves it off. */
export const HOSTED_THUMBNAILS_ENV = "CLOUDINARY_MCP_HOSTED_THUMBNAILS";
/** Replaces the gateway's base URL, for a staging gateway or a test. */
export const THUMBNAILS_GATEWAY_URL_ENV = "CLOUDINARY_MCP_THUMBNAILS_GATEWAY_URL";

const DEFAULT_GATEWAY_URL = "https://api-gateway-production.cloudinary.app";
const TOKEN_PATH = "/v2605/media/thumbnails/token";
// An <img> request carries no Authorization header, so the gateway cannot
// read the cloud from the caller's token. The app names it in the cloud_name
// query parameter of every image URL.
const THUMBNAILS_PATH = "/v2605/media/thumbnails";

// The lifetime asked for, in seconds, and the longest one this server hands
// to an app. The gateway's answer says what it gave: a token that lasts
// longer is dropped, so the app shows the lock instead of holding it. The
// token can't be revoked, so its lifetime is the only limit on a copy of it.
export const MAX_LIFETIME_S = 3600;
const REQUESTED_LIFETIME_S = MAX_LIFETIME_S;
const REQUEST_TIMEOUT_MS = 10_000;

const ON_VALUES = new Set(["on", "true", "1", "yes"]);

type Env = Record<string, string | undefined>;

/**
 * The gateway's base URL without a trailing slash, or null when the override
 * is not a usable URL. HTTPS only, except for a loopback address in tests.
 */
export function thumbnailsGatewayUrl(env: Env = process.env): string | null {
  const raw = (env[THUMBNAILS_GATEWAY_URL_ENV] ?? "").trim() ||
    DEFAULT_GATEWAY_URL;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  return url.origin + url.pathname.replace(/\/+$/, "");
}

/**
 * True on a hosted server with the feature turned on and a usable gateway
 * URL. Everything the feature adds (the tool, the CSP host, the flag in the
 * app HTML) depends on this one answer.
 */
export function hostedThumbnailsEnabled(env: Env = process.env): boolean {
  const setting = (env[HOSTED_THUMBNAILS_ENV] ?? "").trim().toLowerCase();
  return ON_VALUES.has(setting) && isRemoteMCP() &&
    thumbnailsGatewayUrl(env) !== null;
}

/** The origin the apps load thumbnails from, for the CSP. Null when off. */
export function thumbnailsGatewayOrigin(env: Env = process.env): string | null {
  if (!hostedThumbnailsEnabled(env)) return null;
  const base = thumbnailsGatewayUrl(env);
  return base ? new URL(base).origin : null;
}

/**
 * Bakes a flag into the served HTML that tells the app to ask for thumbnail
 * access. It holds no secret and is the same for every user of a server.
 */
export function injectThumbnailsFlag(html: string, env: Env = process.env): string {
  if (!hostedThumbnailsEnabled(env)) return html;
  const inject = `<script>window.__MCP_THUMBNAILS__={"gateway":true};</script>`;
  return html.replace("</head>", `${inject}</head>`);
}

// The cloud name inside an OAuth access token (a JWT), read without checking
// the signature: it only picks the path of a URL, and the gateway checks the
// thumbnail token on every image request.
function cloudNameFromToken(token: string): string {
  try {
    const payload = token.split(".")[1];
    if (!payload) return "";
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const name = claims?.ext?.cloud_name ?? claims?.cloud_name;
    return typeof name === "string" ? name : "";
  } catch {
    return "";
  }
}

async function oauthToken(client: CloudinaryAssetMgmtCore): Promise<string> {
  const source = client._options.security;
  const security = typeof source === "function" ? await source() : source;
  const token = security?.oauth2;
  return typeof token === "string" ? token.replace(/^Bearer\s+/i, "") : "";
}

export type ThumbnailAccess = {
  /** The thumbnail token: a credential, for the app only. */
  token: string;
  /**
   * The app appends /<resource_type>/<type>/v<version>/<variant> and the
   * public_id, token and cloud_name query parameters.
   */
  base_url: string;
  /** The cloud the token belongs to. The gateway needs it on every image URL. */
  cloud_name: string;
  /** Seconds the token stays valid, counted from this answer. */
  valid_for: number;
  expires_at: string;
};

/**
 * Asks the gateway for a thumbnail token. Null on any failure, and when the
 * token would last longer than MAX_LIFETIME_S.
 */
export async function requestThumbnailAccess(
  client: CloudinaryAssetMgmtCore,
  signal?: AbortSignal,
  env: Env = process.env,
): Promise<ThumbnailAccess | null> {
  const gateway = thumbnailsGatewayUrl(env);
  if (!gateway) return null;
  const bearer = await oauthToken(client);
  if (!bearer) return null;
  const cloudName = (client._options.cloud_name ?? "").trim() ||
    new CloudConfig().cloudName || cloudNameFromToken(bearer);
  if (!cloudName) return null;

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const response = await fetch(
    `${gateway}${TOKEN_PATH}?valid_for=${REQUESTED_LIFETIME_S}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bearer}`,
        Accept: "application/json",
        "X-Client-Name": "cloudinary-asset-management-mcp",
        "X-Client-Version": SDK_METADATA.sdkVersion,
      },
      // The OAuth token must not follow a redirect to another host.
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    },
  );
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const data = await response.json() as { token?: unknown; valid_for?: unknown };
  const token = typeof data?.token === "string" ? data.token : "";
  const validFor = Number(data?.valid_for);
  if (!token || !Number.isFinite(validFor) || validFor <= 0) return null;
  if (validFor > MAX_LIFETIME_S) return null;

  return {
    token,
    base_url: `${gateway}${THUMBNAILS_PATH}`,
    cloud_name: cloudName,
    valid_for: validFor,
    expires_at: new Date(Date.now() + validFor * 1000).toISOString(),
  };
}

export const tool$getThumbnailAccess: ToolDefinition = {
  name: THUMBNAIL_ACCESS_TOOL,
  description:
    "Used by the asset gallery, asset details and asset upload apps only. Gives the app short-lived access to thumbnails of the signed-in user's assets. Takes no arguments and returns no asset data.",
  // Same scope as the tools that open the apps.
  scopes: ["librarian"],
  annotations: {
    title: "Get Thumbnail Access",
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: true,
  },
  // MCP Apps (2026-01-26): a host keeps an app-only tool out of the model's
  // tool list and lets only this server's app call it.
  _meta: { ui: { visibility: ["app"] } },
  tool: async (client, ctx) => {
    let access: ThumbnailAccess | null;
    try {
      access = await requestThumbnailAccess(client, ctx.signal);
    } catch {
      // The reason is not reported: an error text could carry request details.
      access = null;
    }
    if (!access) {
      return {
        content: [{ type: "text", text: "Thumbnail access is not available." }],
        isError: true,
      };
    }
    return {
      // The model may see this text. The token goes in _meta only.
      content: [{ type: "text", text: "Thumbnail access granted." }],
      _meta: { thumbnailAccess: access },
    };
  },
};
