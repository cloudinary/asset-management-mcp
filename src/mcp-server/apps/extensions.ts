/*
 * Registers MCP App UI resource templates (gallery, details, upload) on the
 * server. Each template handles all per-tool variants and bakes the tool name
 * into the served HTML so the app knows which tool it represents — without
 * relying on _meta surviving the host's tool-result pipeline.
 *
 * Each registration is gated on the set of enabled apps so users can opt in
 * per app via --mcp-apps or CLOUDINARY_MCP_APPS.
 */

import { ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Register } from "../extensions.js";
import { getAssetGalleryHtml } from "./asset-gallery-app.js";
import { getAssetDetailsHtml } from "./asset-details-app.js";
import { getAssetUploadHtml } from "./asset-upload-app.js";
import type { McpApp } from "./config.js";
import {
  ANALYTICS_ORIGIN,
  AppTelemetry,
  configuredCloudName,
  injectCloudName,
  injectTelemetry,
  resolveAppTelemetry,
} from "./telemetry.js";
import {
  injectThumbnailsFlag,
  thumbnailsGatewayOrigin,
} from "./thumbnail-access.js";
import { UPLOAD_API_ORIGINS } from "./sign-upload.js";
import { UPLOAD_FROM_COMPUTER_TOOL } from "./upload-from-computer.js";
import { appUri, appUriTemplate, MCP_APP_MIME_TYPE } from "./uri.js";

// Exact hosts, not *.cloudinary.com. resourceDomains also covers scripts and
// styles, and res.cloudinary.com serves customer uploads, so a wildcard
// would let a script load from any cloud.
// - res.cloudinary.com: the shared CDN that delivers most assets.
// - <cloud_name>-res.cloudinary.com: the delivery host of an account with a
//   private CDN distribution. The apps load secure_url as the API returns it,
//   so this host has to be listed for those accounts.
// - the Cloudinary API gateway: only on a hosted server with hosted
//   thumbnails turned on (see thumbnail-access.ts). The apps load thumbnails
//   from it.
// A custom delivery hostname (CNAME) is not covered, as before.
const SHARED_DELIVERY_ORIGIN = "https://res.cloudinary.com";

export function cspResourceDomains(
  cloudName: string | undefined,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const name = (cloudName ?? "").trim().toLowerCase();
  const domains = [SHARED_DELIVERY_ORIGIN];
  // A cloud name that is not a valid hostname label adds no host.
  if (/^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(name)) {
    domains.push(`https://${name}-res.cloudinary.com`);
  }
  const gateway = thumbnailsGatewayOrigin(env);
  if (gateway) domains.push(gateway);
  return domains;
}

type AppSpec = {
  app: McpApp;
  name: string;
  description: string;
  tools: readonly { tool: string; title: string }[];
  render: (toolName?: string) => string;
  // Origins the app itself sends requests to, listed whatever the analytics
  // setting.
  connectDomains?: readonly string[];
};

const APP_SPECS: readonly AppSpec[] = [
  {
    app: "asset-gallery",
    name: "Asset Gallery",
    description:
      "Interactive asset gallery for browsing Cloudinary images, videos, files, and search results",
    tools: [
      { tool: "list-images", title: "Browse Images" },
      { tool: "list-videos", title: "Browse Videos" },
      { tool: "list-files", title: "Browse Files" },
      { tool: "search-assets", title: "Search Assets" },
    ],
    render: getAssetGalleryHtml,
  },
  {
    app: "asset-details",
    name: "Asset Details",
    description: "Interactive single-asset detail view for Cloudinary assets",
    tools: [{ tool: "get-asset-details", title: "Asset Details" }],
    render: getAssetDetailsHtml,
  },
  {
    app: "asset-upload",
    name: "Asset Upload",
    description:
      "Interactive upload interface for uploading assets to Cloudinary",
    tools: [
      { tool: "upload-asset", title: "Upload Asset" },
      // The same app, opened as a file picker.
      { tool: UPLOAD_FROM_COMPUTER_TOOL, title: "Upload From Computer" },
    ],
    render: getAssetUploadHtml,
    // The file picker posts each file straight to the Upload API.
    connectDomains: UPLOAD_API_ORIGINS,
  },
];

/**
 * The origins a host lets the app send requests to: the analytics origin
 * when usage analytics is on, and the app's own origins (the Upload API for
 * the upload app) always.
 */
export function cspConnectDomains(
  app: McpApp,
  telemetryEnabled: boolean,
): string[] {
  const own = APP_SPECS.find((spec) => spec.app === app)?.connectDomains ?? [];
  return [...(telemetryEnabled ? [ANALYTICS_ORIGIN] : []), ...own];
}

// The tools whose result an enabled app shows to the user.
export function appToolNames(enabledApps: ReadonlySet<McpApp>): Set<string> {
  return new Set(
    APP_SPECS.filter((spec) => enabledApps.has(spec.app))
      .flatMap((spec) => spec.tools.map(({ tool }) => tool)),
  );
}

function appResourceContent(
  app: McpApp,
  uri: URL,
  html: string,
  telemetry: AppTelemetry,
  cloudName: string | undefined,
) {
  // A host blocks every request from the app to an origin that is not
  // listed here. The analytics origin is listed only when usage analytics
  // is on; an app with none is given no connectDomains at all.
  const connectDomains = cspConnectDomains(app, telemetry.enabled);
  return {
    contents: [{
      uri: uri.toString(),
      mimeType: MCP_APP_MIME_TYPE,
      text: injectCloudName(
        injectThumbnailsFlag(injectTelemetry(html, telemetry)),
        configuredCloudName(cloudName),
      ),
      _meta: {
        ui: {
          csp: {
            resourceDomains: cspResourceDomains(cloudName),
            ...(connectDomains.length ? { connectDomains } : {}),
          },
          permissions: { clipboardWrite: {} },
        },
      },
      // deno-lint-ignore no-explicit-any
    } as any],
  };
}

export function registerAppResources(
  register: Register,
  enabledApps: Set<McpApp>,
): void {
  for (const spec of APP_SPECS) {
    if (!enabledApps.has(spec.app)) continue;

    register.resourceTemplate({
      name: spec.name,
      description: spec.description,
      metadata: { mimeType: MCP_APP_MIME_TYPE },
      resource: new ResourceTemplate(appUriTemplate(spec.app), {
        list: async () => ({
          resources: spec.tools.map(({ tool, title }) => ({
            uri: appUri(spec.app, tool),
            name: title,
            mimeType: MCP_APP_MIME_TYPE,
          })),
        }),
      }),
      scopes: [],
      read: async (client, uri, vars, _extra) => {
        const tool = String(vars["tool"] ?? "");
        return appResourceContent(
          spec.app,
          uri,
          spec.render(tool || undefined),
          resolveAppTelemetry(client._options.cloud_name),
          client._options.cloud_name,
        );
      },
    });
  }
}
