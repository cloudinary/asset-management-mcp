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
  injectTelemetry,
  resolveAppTelemetry,
} from "./telemetry.js";
import {
  injectThumbnailsFlag,
  thumbnailsGatewayOrigin,
} from "./thumbnail-access.js";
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
    tools: [{ tool: "upload-asset", title: "Upload Asset" }],
    render: getAssetUploadHtml,
  },
];

function appResourceContent(
  uri: URL,
  html: string,
  telemetry: AppTelemetry,
  cloudName: string | undefined,
) {
  return {
    contents: [{
      uri: uri.toString(),
      mimeType: MCP_APP_MIME_TYPE,
      text: injectThumbnailsFlag(injectTelemetry(html, telemetry)),
      _meta: {
        ui: {
          csp: {
            resourceDomains: cspResourceDomains(cloudName),
            // A host blocks every request from the app to an origin that is
            // not listed here. The analytics origin is listed only when usage
            // analytics is on.
            ...(telemetry.enabled
              ? { connectDomains: [ANALYTICS_ORIGIN] }
              : {}),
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
          uri,
          spec.render(tool || undefined),
          resolveAppTelemetry(client._options.cloud_name),
          client._options.cloud_name,
        );
      },
    });
  }
}
