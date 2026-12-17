/*
 * Fixed fake assets and the mock answers to the gallery's tool calls.
 *
 * Every name, public ID and URL here is made up. The URLs point at the local
 * host server, which draws the thumbnails, so nothing is fetched from
 * Cloudinary and no account is needed.
 */
import { Buffer } from "node:buffer";

export const CLOUD = "example-shop";
export const CATALOG_TAG = "spring-catalog";

// The call the assistant "made" when the tests open the gallery.
export const DEFAULT_ARGS = {
  "search-assets": {
    request: {
      expression: `tags=${CATALOG_TAG}`,
      max_results: 24,
      sort_by: [{ created_at: "desc" }],
    },
  },
  "list-images": { max_results: 10 },
  "list-videos": { max_results: 10 },
  "list-files": { max_results: 10 },
};

// Thumbnails that answer with an error status, like a real failed preview.
export const BROKEN_THUMBNAILS = [`${CATALOG_TAG}/linen-tote-bag`];

const PRODUCTS = [
  "Oak cutting board", "Copper kettle", "Wool throw blanket", "Glass carafe",
  "Rattan basket", "Stoneware bowl", "Cotton apron", "Brass candle holder",
  "Marble coaster set", "Bamboo utensil set", "Ceramic vase", "Leather notebook",
  "Terracotta planter", "Enamel pitcher", "Woven placemat", "Cast iron skillet",
  "Linen napkins", "Walnut serving tray", "Porcelain teapot", "Jute rug",
  "Pine wall shelf", "Velvet cushion", "Steel water bottle", "Cork pin board",
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

function asset(i, fields) {
  const rt = fields.resource_type || "image";
  const type = fields.type || "upload";
  const version = 1767225600 + i * 3600;
  // A raw asset's public ID already ends with its extension.
  const file = rt === "raw" ? fields.public_id : `${fields.public_id}.${fields.format}`;
  const sig = type === "authenticated" ? "s--Q2xkVGVzdA--/" : "";
  return {
    asset_id: (0xa5500 + i).toString(16).padStart(32, "0"),
    resource_type: rt,
    type,
    version,
    created_at: new Date(Date.UTC(2026, 2, 1 + i, 9, 30)).toISOString(),
    bytes: 48_000 + i * 7_919,
    tags: [CATALOG_TAG],
    // Path only: the server adds its own origin when it answers.
    secure_url: `/${CLOUD}/${rt}/${type}/${sig}v${version}/${file}`,
    ...fields,
  };
}

function catalogAssets() {
  const out = [
    asset(0, { public_id: `${CATALOG_TAG}/blue-ceramic-mug`, display_name: "Blue ceramic mug", format: "jpg", width: 1600, height: 1200 }),
    // Needs a signed URL, so its plain thumbnail fails: the gallery shows a lock.
    asset(1, { public_id: `${CATALOG_TAG}/unreleased-desk-lamp`, display_name: "Unreleased desk lamp", format: "jpg", width: 1600, height: 1200, type: "authenticated" }),
    // A normal asset whose thumbnail fails: no lock.
    asset(2, { public_id: `${CATALOG_TAG}/linen-tote-bag`, display_name: "Linen tote bag", format: "png", width: 1200, height: 1200 }),
    asset(3, { public_id: `${CATALOG_TAG}/walnut-chair-spin`, display_name: "Walnut chair spin", format: "mp4", resource_type: "video", width: 1920, height: 1080, duration: 14.2 }),
    // A video asset with no dimensions is audio to the gallery.
    asset(4, { public_id: `${CATALOG_TAG}/store-jingle`, display_name: "Store jingle", format: "mp3", resource_type: "video", is_audio: true, duration: 32.5 }),
    asset(5, { public_id: `${CATALOG_TAG}/spring-price-list.csv`, display_name: "Spring price list", format: "csv", resource_type: "raw" }),
  ];
  PRODUCTS.forEach((name, k) => {
    out.push(asset(6 + k, {
      public_id: `${CATALOG_TAG}/${slug(name)}`,
      display_name: name,
      format: k % 3 === 0 ? "png" : "jpg",
      width: 1200 + (k % 4) * 200,
      height: 900 + (k % 3) * 150,
    }));
  });
  return out;
}

// Assets outside the catalog. They show up only when a next-page call drops
// the original filters, which is how the real API answers a lone cursor.
function otherAssets() {
  return ["Archived banner 2019", "Archived banner 2020", "Old logo draft", "Old logo final"].map((name, k) =>
    asset(40 + k, {
      public_id: `archive/${slug(name)}`,
      display_name: name,
      format: "jpg",
      width: 1000,
      height: 500,
      tags: ["archive"],
    }));
}

export const CATALOG = catalogAssets();
export const OTHERS = otherAssets();
export const ALL_ASSETS = [...CATALOG, ...OTHERS];

function matches(expression) {
  let pool = ALL_ASSETS;
  for (const m of expression.matchAll(/(tags|format|resource_type|type)\s*[:=]\s*([\w-]+)/g)) {
    const [, field, value] = m;
    pool = pool.filter((a) => (field === "tags" ? a.tags.includes(value) : a[field] === value));
  }
  return pool;
}

const encodeCursor = (offset) => Buffer.from(`offset:${offset}`).toString("base64");
const decodeCursor = (c) => Number(Buffer.from(String(c), "base64").toString().split(":")[1]) || 0;

function withOrigin(a, origin) {
  return { ...a, secure_url: origin + a.secure_url };
}

/** Answers a tools/call the way the server would, from the fixtures. */
export function mockToolCall(name, args, origin) {
  const isSearch = name === "search-assets";
  const p = (isSearch ? args.request : args) || {};
  let pool;
  if (isSearch) pool = p.expression ? matches(p.expression) : ALL_ASSETS;
  else if (name === "list-images") pool = ALL_ASSETS.filter((a) => a.resource_type === "image");
  else if (name === "list-videos") pool = ALL_ASSETS.filter((a) => a.resource_type === "video");
  else if (name === "list-files") pool = ALL_ASSETS;
  else {
    return { isError: true, content: [{ type: "text", text: `The test host has no mock for ${name}.` }] };
  }
  if (!isSearch && p.prefix) pool = pool.filter((a) => a.public_id.startsWith(p.prefix));
  if (!isSearch && p.type) pool = pool.filter((a) => a.type === p.type);

  const size = p.max_results ?? (isSearch ? 50 : 10);
  const offset = p.next_cursor ? decodeCursor(p.next_cursor) : 0;
  const page = pool.slice(offset, offset + size).map((a) => withOrigin(a, origin));
  const next = offset + size < pool.length ? encodeCursor(offset + size) : undefined;
  const body = isSearch
    ? { total_count: pool.length, time: 12, resources: page, ...(next ? { next_cursor: next } : {}) }
    : { resources: page, ...(next ? { next_cursor: next } : {}) };
  return { content: [{ type: "text", text: JSON.stringify(body) }] };
}
