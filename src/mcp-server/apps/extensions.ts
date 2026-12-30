/*
 * Registers MCP App UI resource templates (gallery, details, upload) on the server.
 */

import { ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Register } from "../extensions.js";
import { getAssetGalleryHtml } from "./asset-gallery-app.js";
import { getAssetDetailsHtml } from "./asset-details-app.js";
import { getAssetUploadHtml } from "./asset-upload-app.js";
import type { CloudinaryAssetMgmtCore } from "../../core.js";
import { ownApiOrigin, PRODUCTION_API_ORIGINS } from "../apiBase.js";
import type { McpApp } from "./config.js";
import {
  ANALYTICS_ORIGIN,
  type AppTelemetry,
  configuredCloudName,
  injectCloudName,
  injectTelemetry,
  resolveAppTelemetry,
} from "./telemetry.js";
import { UPLOAD_FROM_DEVICE_TOOL } from "./upload-from-device.js";
import { appUri, appUriTemplate, MCP_APP_MIME_TYPE } from "./uri.js";

// Exact hosts, not *.cloudinary.com.
const SHARED_DELIVERY_ORIGIN = "https://res.cloudinary.com";

export function cspResourceDomains(cloudName: string | undefined): string[] {
  const name = (cloudName ?? "").trim().toLowerCase();
  // A cloud name that is not a valid hostname label adds no host.
  if (!/^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(name)) {
    return [SHARED_DELIVERY_ORIGIN];
  }
  return [SHARED_DELIVERY_ORIGIN, `https://${name}-res.cloudinary.com`];
}

type AppSpec = {
  app: McpApp;
  name: string;
  description: string;
  tools: readonly { tool: string; title: string }[];
  render: (toolName?: string) => string;
  // True for an app that sends files to the API by itself.
  uploads?: boolean;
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
      { tool: UPLOAD_FROM_DEVICE_TOOL, title: "Upload From Device" },
    ],
    render: getAssetUploadHtml,
    // The file picker posts each file straight to the Upload API.
    uploads: true,
  },
];

/** The origins a host lets the app send requests to: the analytics origin when usage analytics is on, and the API for the upload app. */
export function cspConnectDomains(
  app: McpApp,
  telemetryEnabled: boolean,
  ownApi?: string,
): string[] {
  const uploads = APP_SPECS.find((spec) => spec.app === app)?.uploads;
  return [
    ...(telemetryEnabled ? [ANALYTICS_ORIGIN] : []),
    ...(uploads ? [...PRODUCTION_API_ORIGINS, ...(ownApi ? [ownApi] : [])] : []),
  ];
}

// The tools whose result an enabled app shows to the user.
export function appToolNames(enabledApps: ReadonlySet<McpApp>): Set<string> {
  return new Set(
    APP_SPECS.filter((spec) => enabledApps.has(spec.app))
      .flatMap((spec) => spec.tools.map(({ tool }) => tool)),
  );
}

// The analytics settings of a connection: only an account of the production API is counted.
function telemetryOf(client: CloudinaryAssetMgmtCore): AppTelemetry {
  if (ownApiOrigin(client)) return { enabled: false };
  return resolveAppTelemetry(client._options.cloud_name);
}

// Writes the API's origin into a page as `window.__MCP_API_ORIGIN__`, when it is not a production one.
function injectApiOrigin(html: string, origin: string | undefined): string {
  if (!origin) return html;
  const inject = `<script>window.__MCP_API_ORIGIN__=${JSON.stringify(origin).replace(/</g, "\\u003c")};</script>`;
  return html.replace("</head>", () => `${inject}</head>`);
}

function appResourceContent(
  app: McpApp,
  uri: URL,
  page: string,
  client: CloudinaryAssetMgmtCore,
) {
  const telemetry = telemetryOf(client);
  const ownApi = ownApiOrigin(client);
  const cloudName = configuredCloudName(client._options.cloud_name);
  const html = injectTelemetry(injectApiOrigin(page, ownApi), telemetry);
  // A host blocks every request from the app to an origin that is not listed here.
  const connectDomains = cspConnectDomains(app, telemetry.enabled, ownApi);
  return {
    contents: [{
      uri: uri.toString(),
      mimeType: MCP_APP_MIME_TYPE,
      text: injectCloudName(html, cloudName),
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
          client,
        );
      },
    });
  }
}
