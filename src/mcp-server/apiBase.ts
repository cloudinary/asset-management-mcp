/*
 * The address of the Cloudinary API that a connection uses.
 */

import type { CloudinaryAssetMgmtCore } from "../core.js";

/** The origins of the production API: the default region, Europe and Asia Pacific. */
export const PRODUCTION_API_ORIGINS: readonly string[] = [
  "https://api.cloudinary.com",
  "https://api-eu.cloudinary.com",
  "https://api-ap.cloudinary.com",
];

/** The configured API address with its scheme, port and path, and no slash at the end. */
export function apiBaseOf(client: CloudinaryAssetMgmtCore | null | undefined): string {
  const url = client?._baseURL;
  return url ? url.origin + url.pathname.replace(/\/+$/, "") : PRODUCTION_API_ORIGINS[0]!;
}

/** The origin of the configured API when it is not a production one, else undefined. */
export function ownApiOrigin(client: CloudinaryAssetMgmtCore | null | undefined): string | undefined {
  const { origin } = new URL(apiBaseOf(client));
  return PRODUCTION_API_ORIGINS.includes(origin) ? undefined : origin;
}
