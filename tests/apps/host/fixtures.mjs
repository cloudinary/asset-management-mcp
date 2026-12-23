/*
 * Fixed fake assets and the mock answers to the apps' tool calls.
 *
 * Every name, public ID and URL here is made up. The URLs point at the local
 * host server, which draws the thumbnails, so nothing is fetched from
 * Cloudinary and no account is needed.
 */
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

export const CLOUD = "example-shop";

// Hosted mode: the made-up thumbnail token the mock hands to the app, and the
// path of the mock gateway's thumbnail route on the local host server.
export const THUMBNAIL_ACCESS_TOOL = "get-thumbnail-access";
export const THUMB_TOKEN = "test-thumb-token-7f3a9c";
export const GATEWAY_PATH = "/gateway";
export const GATEWAY_THUMBS_PATH = `${GATEWAY_PATH}/v2605/media/thumbnails`;
export const CATALOG_TAG = "spring-catalog";

const assetId = (i) => (0xa5500 + i).toString(16).padStart(32, "0");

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
  // The details screen opens on the asset with every kind of data.
  "get-asset-details": { asset_id: assetId(60) },
  // No file: like the real tool, the mock refuses the call.
  "upload-asset": {},
  "upload-from-computer": {},
};

// Where the test host points the assets' URLs for delivery=<key>, instead of
// itself: Cloudinary's shared CDN (res.cloudinary.com/<cloud>/...), a private
// CDN host (<cloud>-res.cloudinary.com/...) or a custom domain. Each names its
// own cloud, so a test can tell where a cloud name came from. The browser
// never reaches them: the tests answer those requests.
export const DELIVERY_BASES = {
  shared: "https://res.cloudinary.com/shared-cdn-shop/",
  private: "https://private-cdn-shop-res.cloudinary.com/",
  custom: "https://media.example-shop.test/",
};

// Thumbnails that answer with an error status, like a real failed preview.
export const BROKEN_THUMBNAILS = [`${CATALOG_TAG}/linen-tote-bag`];

// Delivery that needs an access token: every URL of these assets answers 401.
export const TOKEN_ONLY = [`${CATALOG_TAG}/embargoed-lookbook`, "embargo/embargoed-price-sheet"];
export const EMBARGO_TAG = "embargo";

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
    asset_id: assetId(i),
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

// ── Asset details ──────────────────────────────────────────────────
// What get-asset-details returns for each asset the details tests open.
const day = (d) => new Date(Date.UTC(2026, 2, d, 9, 30)).toISOString();

function detailsAssets() {
  const rich = asset(60, {
    public_id: `${CATALOG_TAG}/oak-board-hero`,
    display_name: "Oak board hero",
    created_at: day(3),
    format: "jpg",
    width: 2400,
    height: 1600,
    bytes: 1_887_436,
    asset_folder: CATALOG_TAG,
    tags: [CATALOG_TAG, "kitchen", "hero"],
    access_mode: "public",
    version_id: "4f1d6c0b2a9e8d7c6b5a493827161504",
    etag: "0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e",
    filename: "oak-board-hero",
    original_filename: "IMG_0412",
    uploaded_at: day(3),
    last_updated: { updated_at: day(15), tags_updated_at: day(12) },
    context: { custom: { alt: "Oak board on a linen cloth", caption: "Spring kitchen line" } },
    metadata: { campaign: "Spring 2026", product_sku: "OAK-0412", channels: ["web", "print"] },
    image_metadata: { Make: "Example Camera", ExposureTime: "1/200", ColorSpace: "sRGB" },
    colors: [["#E9D8D0", 48.2], ["#FBFAF7", 31], ["#D4BFB5", 12.4], ["#B9A79E", 6.1], ["#7A6A63", 2.3]],
    predominant: { google: [["white", 52.1], ["brown", 30.2]] },
    quality_score: 0.92,
    quality_analysis: { focus: 0.88, noise: 0.95 },
    accessibility_analysis: {
      colorblind_accessibility_score: 0.88,
      colorblind_accessibility_analysis: { distinct_edges: 0.9, distinct_colors: 0.7, most_indistinct_pair: ["#E9D8D0", "#FBFAF7"] },
    },
    moderation: [{ kind: "manual", status: "approved", updated_at: day(4) }],
    info: { detection: { object_detection: { status: "complete" } } },
    versions: [
      { version_id: "v3-4f1d6c0b", version: 1773600000, format: "jpg", size: 1_887_436, time: day(15), restorable: true },
      { version_id: "v2-9a8b7c6d", version: 1773100000, format: "jpg", size: 1_802_112, time: day(9), restorable: true },
      { version_id: "v1-1e2d3c4b", version: 1772500000, format: "jpg", size: 1_790_004, time: day(3), restorable: false },
    ],
    derived: [
      { transformation: "c_fill,w_1200,h_630,g_auto", format: "jpg", bytes: 217_088, id: "d1", secure_url: `/${CLOUD}/image/upload/c_fill,w_1200,h_630,g_auto/oak-board-hero.jpg` },
      { transformation: "c_scale,w_800/f_auto,q_auto", format: "webp", bytes: 86_016, id: "d2", secure_url: `/${CLOUD}/image/upload/c_scale,w_800/f_auto,q_auto/oak-board-hero.webp` },
      { transformation: "c_thumb,w_300,h_300,g_auto", format: "jpg", bytes: 18_432, id: "d3", secure_url: `/${CLOUD}/image/upload/c_thumb,w_300,h_300,g_auto/oak-board-hero.jpg` },
      { transformation: "e_background_removal", format: "png", bytes: 1_153_434, id: "d4", secure_url: `/${CLOUD}/image/upload/e_background_removal/oak-board-hero.png` },
    ],
  });
  // Only the basics: no analysis, no versions, no derived assets.
  const plain = asset(61, {
    public_id: `${CATALOG_TAG}/pine-shelf-plain`,
    display_name: "Pine shelf plain",
    format: "png",
    width: 1200,
    height: 900,
    asset_folder: "",
  });
  // Needs a signed URL, so its plain preview fails.
  const signed = asset(62, {
    public_id: `${CATALOG_TAG}/prototype-lamp`,
    display_name: "Prototype lamp",
    format: "jpg",
    width: 1600,
    height: 1200,
    type: "authenticated",
  });
  // Upload type, but delivery needs an access token.
  const tokenOnly = asset(63, {
    public_id: TOKEN_ONLY[0],
    display_name: "Embargoed lookbook",
    format: "jpg",
    width: 1600,
    height: 1200,
    // The API returns both fields for such an asset.
    access_mode: "public",
    access_control: [{ access_type: "token" }],
  });
  const video = asset(64, {
    public_id: `${CATALOG_TAG}/kettle-pour`,
    display_name: "Kettle pour",
    format: "mp4",
    resource_type: "video",
    width: 1920,
    height: 1080,
    duration: 14.2,
    video: { codec: "h264", bit_rate: "4200000" },
    audio: { codec: "aac", frequency: 48000, channels: 2 },
  });
  const signedVideo = asset(65, {
    public_id: `${CATALOG_TAG}/prototype-lamp-spin`,
    display_name: "Prototype lamp spin",
    format: "mp4",
    resource_type: "video",
    width: 1920,
    height: 1080,
    duration: 9.5,
    type: "authenticated",
  });
  return { rich, plain, signed, tokenOnly, video, signedVideo };
}

export const DETAILS = detailsAssets();

// ── Upload ─────────────────────────────────────────────────────────
// The folders search-folders knows, and the asset the upload mock "saves".
export const FOLDERS = ["spring-catalog", "spring-catalog/kitchen", "archive", "brand-assets"];
export const UPLOADED_ASSET_ID = assetId(90);
export const PICKER_TOOL = "upload-from-computer";
export const UPLOAD_VERSION = 1767225600 + 90 * 3600;

function searchFolders(args) {
  const q = ((/name:(.*)\*$/.exec(args.expression || "") || [])[1] || "").toLowerCase();
  const folders = FOLDERS
    .filter((path) => path.split("/").pop().startsWith(q))
    .map((path) => ({ name: path.split("/").pop(), path }));
  return { content: [{ type: "text", text: JSON.stringify({ folders, total_count: folders.length }) }] };
}

// The asset Cloudinary answers with for an upload: nothing is stored.
function savedAsset({ fileName, mime, resourceType, type, folder, displayName, publicId, tags, bytes, format, origin }) {
  const dot = fileName.lastIndexOf(".");
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const rt = resourceType && resourceType !== "auto" ? resourceType
    : (mime || "").startsWith("video/") ? "video" : "image";
  const fmt = format || (dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "") || (mime || "").split("/")[1] || "png";
  const name = displayName || base || "upload";
  const id = publicId || (folder ? folder + "/" : "") + slug(name);
  const sig = type === "authenticated" ? "s--Q2xkVGVzdA--/" : "";
  return {
    asset_id: UPLOADED_ASSET_ID,
    public_id: id,
    version: UPLOAD_VERSION,
    version_id: "9c8b7a6f5e4d3c2b1a0f9e8d7c6b5a49",
    signature: "0f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6",
    width: 320,
    height: 200,
    format: fmt,
    resource_type: rt,
    created_at: new Date(Date.UTC(2026, 11, 20, 9, 30)).toISOString(),
    tags,
    bytes,
    type,
    etag: "5d41402abc4b2a76b9719d911017c592",
    placeholder: false,
    url: `${origin.replace("https:", "http:")}/${CLOUD}/${rt}/${type}/${sig}v${UPLOAD_VERSION}/${id}.${fmt}`,
    secure_url: `${origin}/${CLOUD}/${rt}/${type}/${sig}v${UPLOAD_VERSION}/${id}.${fmt}`,
    asset_folder: folder,
    display_name: name,
    original_filename: base || slug(name),
  };
}

const tagList = (tags) => Array.isArray(tags) ? tags : (tags ? String(tags).split(",").map((t) => t.trim()) : []);

// Answers upload-asset the way Cloudinary does, from the arguments alone:
// nothing is stored and no file is fetched.
function mockUpload(args, origin) {
  const req = args.upload_request || {};
  if (typeof req.file !== "string" || !req.file) {
    const issues = [{ code: "invalid_type", expected: "string", received: "undefined", path: ["upload_request", "file"], message: "Required" }];
    return { isError: true, content: [{ type: "text", text: `MCP error -32602: Input validation error: Invalid arguments for tool upload-asset: ${JSON.stringify(issues)}` }] };
  }
  if (req.file.startsWith("file://")) {
    const p = req.file.slice("file://".length);
    return { isError: true, content: [{ type: "text", text: `Failed to read file: ${p}. ENOENT: no such file or directory, open '${p}'` }] };
  }
  if (req.async === true) {
    return { content: [{ type: "text", text: JSON.stringify({ status: "pending", batch_id: "batch-0412" }) }] };
  }
  const asset = savedAsset({
    fileName: decodeURIComponent(req.file.split("?")[0].split("/").pop() || ""),
    mime: "",
    resourceType: args.resource_type,
    type: req.type || "upload",
    folder: typeof req.asset_folder === "string" ? req.asset_folder : "",
    displayName: req.display_name,
    publicId: req.public_id,
    tags: tagList(req.tags),
    bytes: 21_504,
    format: req.format,
    origin,
  });
  return { content: [{ type: "text", text: JSON.stringify(asset) }] };
}

// ── Direct upload from the file picker ─────────────────────────────
// The picker asks sign-upload for a signature, then posts the file to the
// Upload API. The test host's mock of the Upload API checks the signature
// the way Cloudinary does, with this made-up key and secret.
export const SIGN_UPLOAD_TOOL = "sign-upload";
export const UPLOAD_API_KEY = "614335564976464";
const UPLOAD_API_SECRET = "mock-secret-of-the-test-host";

// What sign-upload must refuse to sign: the upload adds these itself.
const NOT_SIGNABLE = ["file", "resource_type", "api_key", "signature"];
// What Cloudinary leaves out of the text it signs.
const NOT_SIGNED = ["file", "cloud_name", "resource_type", "api_key", "signature"];

// The text Cloudinary signs and its SHA-1 signature
// (https://cloudinary.com/documentation/authentication_signatures).
export function uploadSignature(params) {
  const toSign = Object.keys(params).filter((k) => !NOT_SIGNED.includes(k)).sort()
    .map((k) => `${k}=${params[k]}`).join("&");
  return { toSign, signature: createHash("sha1").update(toSign + UPLOAD_API_SECRET).digest("hex") };
}

/*
 * Answers sign-upload. `shape` picks the answer, so a test can try what a
 * server may send:
 *   ""             { uploads: [...] } in the JSON text (the local server's shape)
 *   structured     { credentials: [...] } in structuredContent, plain text beside it
 *   list-query     a bare list in the text, upload_params as a query string
 *   data-json      { data: [...] }, upload_params as a JSON string
 *   hosted         a bare list in the text and no structuredContent, entries
 *                  without host (Cloudinary's hosted sign-upload)
 *   hosted-empty-host    the same, with host ""
 *   hosted-foreign-host  the same, with a host the upload app may not reach
 *   eu             host api-eu.cloudinary.com
 *   foreign-host   a host the upload app may not reach
 *   bad-signature  a signature the Upload API refuses
 *   unreadable     an answer without credentials
 *   fails          an error result
 *   missing        the error of a server that has no sign-upload
 */
function mockSignUpload(args, shape) {
  if (shape === "missing") {
    return { isError: true, content: [{ type: "text", text: `MCP error -32602: Tool ${SIGN_UPLOAD_TOOL} not found` }] };
  }
  if (shape === "fails") {
    return { isError: true, content: [{ type: "text", text: "Signing an upload needs the API key and secret on this server." }] };
  }
  const uploads = Array.isArray(args.uploads) ? args.uploads : [];
  const refused = uploads.flatMap((u) => Object.keys(u || {}).filter((k) => NOT_SIGNABLE.includes(k)));
  if (!uploads.length || refused.length) {
    return { isError: true, content: [{ type: "text", text: `MCP error -32602: Input validation error: Invalid arguments for tool ${SIGN_UPLOAD_TOOL}` }] };
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const creds = uploads.map((u) => {
    const params = {};
    for (const [k, v] of Object.entries(u)) {
      const text = Array.isArray(v) ? v.join(",") : String(v);
      if (v != null && text !== "") params[k] = text;
    }
    params.timestamp = timestamp;
    const cred = {
      upload_params: params,
      api_key: UPLOAD_API_KEY,
      signature: shape === "bad-signature" ? "0".repeat(40) : uploadSignature(params).signature,
      host: shape === "eu" ? "api-eu.cloudinary.com"
        : shape === "foreign-host" || shape === "hosted-foreign-host" ? "upload.example.net"
        : shape === "hosted-empty-host" ? ""
        : "api.cloudinary.com",
      cloud_name: CLOUD,
    };
    if (shape === "hosted") delete cred.host;
    return cred;
  });
  const text = (body) => ({ content: [{ type: "text", text: JSON.stringify(body) }] });
  if (shape.startsWith("hosted")) return text(creds);
  if (shape === "structured") {
    return { content: [{ type: "text", text: `Signed ${creds.length} upload.` }], structuredContent: { credentials: creds } };
  }
  if (shape === "list-query") {
    return text(creds.map((c) => ({ ...c, upload_params: new URLSearchParams(c.upload_params).toString() })));
  }
  if (shape === "data-json") {
    return text({ data: creds.map((c) => ({ ...c, upload_params: JSON.stringify(c.upload_params) })) });
  }
  if (shape === "unreadable") return text({ status: "ok" });
  return text({ uploads: creds });
}

// A file whose name has this in it is refused by the mock Upload API.
export const REFUSED_FILE_MARK = "corrupt";

// A file whose name starts with one of these is refused by the mock Upload
// API with this status and message, worded as Cloudinary's SDK docs quote it.
export const UPLOAD_API_REFUSALS = {
  "too-big-": [400, "File size too large. Got 12582912. Maximum is 10485760."],
  "rate-limited-": [420, "Rate limit exceeded"],
  "busy-": [429, ""],
  "addon-": [420, "You don't have an active subscription for the moderation add-on"],
  "stale-": [400, "Stale request - reported time is 2026-12-21 08:00:00 +0000 which is more than 1 hour ago"],
};

/**
 * Answers a POST to the Upload API (/v1_1/<cloud>/<resource_type>/upload)
 * the way Cloudinary does: the signature must cover every field but the
 * file, the API key and the signature. `form` is the parsed multipart body.
 */
export function mockUploadApi({ cloud, resourceType, form, origin }) {
  const fail = (status, message) => ({ status, body: { error: { message } } });
  if (cloud !== CLOUD) return fail(401, `Invalid cloud_name ${cloud}`);
  const file = form.get("file");
  if (!file || typeof file === "string") return fail(400, "Missing required parameter - file");
  if (form.get("api_key") !== UPLOAD_API_KEY) return fail(401, `Unknown API key ${form.get("api_key")}`);
  const params = {};
  for (const [k, v] of form.entries()) {
    if (typeof v === "string") params[k] = v;
  }
  if (!params.timestamp) return fail(400, "Missing required parameter - timestamp");
  const { toSign, signature } = uploadSignature(params);
  if (form.get("signature") !== signature) {
    return fail(401, `Invalid Signature ${signature}. String to sign - '${toSign}'.`);
  }
  if (file.name.includes(REFUSED_FILE_MARK)) return fail(400, "Invalid image file");
  const refusal = Object.entries(UPLOAD_API_REFUSALS).find(([prefix]) => file.name.startsWith(prefix));
  if (refusal) return fail(...refusal[1]);
  const asset = savedAsset({
    fileName: params.use_filename === "true" && params.filename_override ? params.filename_override : file.name,
    mime: file.type,
    resourceType,
    type: params.type || "upload",
    folder: params.asset_folder || "",
    displayName: params.display_name,
    publicId: params.public_id,
    tags: tagList(params.tags),
    bytes: file.size,
    format: "",
    origin,
  });
  return { status: 200, body: asset };
}

// Assets under an embargo, found only by a search for their tag. Two need an
// access token, one has a token rule next to an open anonymous window, and
// one is public.
function embargoAssets() {
  const base = { format: "jpg", width: 1600, height: 1200, tags: [EMBARGO_TAG], access_mode: "public" };
  return [
    asset(50, { ...base, public_id: TOKEN_ONLY[0], display_name: "Embargoed lookbook", access_control: [{ access_type: "token" }] }),
    asset(51, { ...base, public_id: TOKEN_ONLY[1], display_name: "Embargoed price sheet", access_control: [{ access_type: "token" }] }),
    asset(52, {
      ...base,
      public_id: "embargo/launch-teaser",
      display_name: "Launch teaser",
      access_control: [{ access_type: "token" }, { access_type: "anonymous", start: "2026-01-01T00:00:00Z" }],
    }),
    asset(53, { ...base, public_id: "embargo/lookbook-cover", display_name: "Lookbook cover" }),
  ];
}

export const CATALOG = catalogAssets();
export const OTHERS = otherAssets();
export const ALL_ASSETS = [...CATALOG, ...OTHERS];
export const EMBARGO = embargoAssets();

// ── The account changes after the gallery opened ───────────────────
// With options.changed, the mock answers as if, since the first call, one
// catalog asset was uploaded (it sorts first: it is the newest) and one was
// deleted. A next page that starts before the deleted asset then starts one
// asset earlier than its cursor meant, as the real API does after an upload,
// and a Refresh shows the change.
export const UPLOADED_LATER = asset(70, {
  public_id: `${CATALOG_TAG}/linen-table-runner`,
  display_name: "Linen table runner",
  format: "jpg",
  width: 1600,
  height: 900,
});
export const DELETED_LATER = `${CATALOG_TAG}/copper-kettle`;
const CHANGED_ASSETS = [UPLOADED_LATER, ...ALL_ASSETS.filter((a) => a.public_id !== DELETED_LATER)];

function matches(expression, all = ALL_ASSETS) {
  // The embargo assets stay out of every other result, so its counts hold.
  let pool = expression.includes(EMBARGO_TAG) ? [...all, ...EMBARGO] : all;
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

// Answers get-thumbnail-access the way the hosted server does: a line of
// text for the model, and the token in _meta only.
function thumbnailAccess(origin) {
  return {
    content: [{ type: "text", text: "Thumbnail access granted." }],
    _meta: {
      thumbnailAccess: {
        token: THUMB_TOKEN,
        base_url: origin + GATEWAY_THUMBS_PATH,
        cloud_name: CLOUD,
        valid_for: 3600,
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
      },
    },
  };
}

// ── ZIP download of several assets ─────────────────────────────────
// The server's three answers (archive-download.ts), picked by what is in the
// selection so a test chooses one by what it selects.
export const ARCHIVE_TOOL = "get-archive-download";
export const ARCHIVE_URL_KEY = "cloudinary/archiveUrl";
// A signed link: the kind of text that must stay out of the chat and the clipboard.
export const ARCHIVE_SIGNED_URL =
  `https://api.cloudinary.com/v1_1/${CLOUD}/all/generate_archive?mode=download&signature=test-signature&api_key=test-key`;
export const ARCHIVE_STORED_ID = "mcp-gallery-archive-1767225600000.zip";
// Selecting this asset stands for an account that does not deliver ZIP files.
export const ARCHIVE_BLOCKED_BY = `${CATALOG_TAG}/linen-tote-bag`;
// Selecting this one stands for a ZIP that had to be stored in the account.
export const ARCHIVE_STORED_BY = `${CATALOG_TAG}/spring-price-list.csv`;
// And this one for a server that fails.
export const ARCHIVE_FAILS_BY = `${CATALOG_TAG}/store-jingle`;

function mockArchiveDownload(args) {
  const ids = (args.assets || []).map((a) => a.public_id);
  const answer = (body, url, storedId) => ({
    content: [{ type: "text", text: JSON.stringify(body) }],
    ...(url ? { _meta: { [ARCHIVE_URL_KEY]: url, ...(storedId ? { "cloudinary/archiveId": storedId } : {}) } } : {}),
  });
  if (args.download_started) return answer({ status: "noted" });
  if (ids.includes(ARCHIVE_FAILS_BY)) {
    return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { message: "Archive is too large" } }) }] };
  }
  if (ids.includes(ARCHIVE_BLOCKED_BY)) return answer({ status: "blocked" });
  if (ids.includes(ARCHIVE_STORED_BY)) {
    return answer(
      { status: "stored" },
      `https://res.cloudinary.com/${CLOUD}/raw/upload/v1767225600/${ARCHIVE_STORED_ID}`,
      ARCHIVE_STORED_ID,
    );
  }
  return answer({ status: "download" }, ARCHIVE_SIGNED_URL);
}

/**
 * Answers a tools/call the way the server would, from the fixtures.
 * options.sign picks the shape of the sign-upload answer (mockSignUpload).
 * options.hostedThumbnails: the server registered get-thumbnail-access
 * (hosted mode with hosted thumbnails on). Without it that tool is unknown,
 * as on any other server.
 * options.changed answers from the account as it is after UPLOADED_LATER and
 * DELETED_LATER.
 */
const ALWAYS_RETURNED = ["public_id", "asset_id", "asset_folder", "created_at", "status", "type", "resource_type"];

export function mockToolCall(name, args, origin, options = {}) {
  if (name === THUMBNAIL_ACCESS_TOOL && options.hostedThumbnails) return thumbnailAccess(origin);
  if (name === ARCHIVE_TOOL) return mockArchiveDownload(args);
  if (name === SIGN_UPLOAD_TOOL) return mockSignUpload(args, options.sign || "");
  if (name === "search-folders") return searchFolders(args);
  if (name === "upload-asset") return mockUpload(args, origin);
  // The text a client with MCP Apps gets (PICKER_OPEN_TEXT on the server).
  if (name === PICKER_TOOL) {
    return { content: [{ type: "text", text: "Note for the assistant: a file picker is now open in an interactive Cloudinary view in the chat." }] };
  }
  if (name === "get-asset-details") {
    const found = Object.values(DETAILS).find((a) => a.asset_id === args.asset_id);
    if (!found) return { isError: true, content: [{ type: "text", text: `Resource not found - ${args.asset_id}` }] };
    return { content: [{ type: "text", text: JSON.stringify(withOrigin(found, origin)) }] };
  }
  const isSearch = name === "search-assets";
  const p = (isSearch ? args.request : args) || {};
  const all = options.changed ? CHANGED_ASSETS : ALL_ASSETS;
  let pool;
  if (isSearch) pool = p.expression ? matches(p.expression, all) : all;
  else if (name === "list-images") pool = all.filter((a) => a.resource_type === "image");
  else if (name === "list-videos") pool = all.filter((a) => a.resource_type === "video");
  else if (name === "list-files") pool = all;
  else {
    return { isError: true, content: [{ type: "text", text: `The test host has no mock for ${name}.` }] };
  }
  if (!isSearch && p.prefix) pool = pool.filter((a) => a.public_id.startsWith(p.prefix));
  if (!isSearch && p.type) pool = pool.filter((a) => a.type === p.type);

  const size = p.max_results ?? (isSearch ? 50 : 10);
  const offset = p.next_cursor ? decodeCursor(p.next_cursor) : 0;
  // A search that names its fields gets those and the ones the Search API
  // always returns. secure_url is not one of them.
  const picked = isSearch && typeof p.fields === "string" && p.fields.trim()
    ? new Set([...ALWAYS_RETURNED, ...p.fields.split(",").map((f) => f.trim())])
    : null;
  const page = pool.slice(offset, offset + size).map((a) => withOrigin(a, origin))
    .map((a) => picked ? Object.fromEntries(Object.entries(a).filter(([k]) => picked.has(k))) : a);
  const next = offset + size < pool.length ? encodeCursor(offset + size) : undefined;
  const body = isSearch
    ? { total_count: pool.length, time: 12, resources: page, ...(next ? { next_cursor: next } : {}) }
    : { resources: page, ...(next ? { next_cursor: next } : {}) };
  return { content: [{ type: "text", text: JSON.stringify(body) }] };
}
