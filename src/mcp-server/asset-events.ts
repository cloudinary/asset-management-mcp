/*
 * MCP Events: tells a client that an asset was uploaded, so the assistant can
 * react without waiting for the user's next message, for example offer a next
 * step when an upload from the user's computer ends.
 *
 * Extension io.modelcontextprotocol/events, beta
 * (https://modelcontextprotocol.io/extensions/events/overview). A client that
 * does not support it never calls these methods.
 *
 * Poll delivery only: the client asks "anything new?" and hands back the
 * cursor from the last answer. The answer comes from the Search API, so this
 * server keeps no state, which the hosted server needs. Push needs a
 * connection per user, and webhook needs stored subscriptions.
 *
 * It uses the credentials of the request, like any tool, and is offered only
 * when search-assets is: a client sees nothing here it could not search for.
 */

import { createHash } from "node:crypto";
import { type McpServer, ProtocolError } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { CloudinaryAssetMgmtCore } from "../core.js";
import { searchSearchAssets } from "../funcs/searchSearchAssets.js";

export const EVENTS_EXTENSION_ID = "io.modelcontextprotocol/events";
export const ASSET_UPLOADED_EVENT = "asset.uploaded";

const POLL_MS = 20_000;
const DEFAULT_EVENTS = 25;
const MAX_EVENTS = 100;
const SEARCH_LIMIT = 500;
// Search can list an asset a little after its upload. Each poll looks this
// far back again, and the cursor remembers what was already delivered.
const INDEX_DELAY_MS = 60_000;
// An older cursor starts here, and the answer says that events were skipped.
const MAX_REPLAY_MS = 24 * 60 * 60 * 1000;

const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const NOT_FOUND = -32023;
const FORBIDDEN = -32024;

// ── The account client ─────────────────────────────────────────────
// The generated server.ts gives the client only to tools. createRegisterTool
// (tools.ts) hands it over here.
type GetClient = () => CloudinaryAssetMgmtCore;
const clientOf = new WeakMap<McpServer, GetClient>();

export function rememberClient(server: McpServer, getClient: GetClient): void {
  clientOf.set(server, getClient);
}

// ── The event type ─────────────────────────────────────────────────
const Arguments = z.strictObject({
  asset_folder: z.string().min(1).max(1024).optional().describe(
    "Only assets uploaded to exactly this folder.",
  ),
  tag: z.string().min(1).max(255).optional().describe(
    "Only assets with this tag.",
  ),
});

const Payload = z.object({
  asset_id: z.string(),
  public_id: z.string().optional(),
  resource_type: z.string().optional(),
  format: z.string().optional(),
});

const descriptor = {
  name: ASSET_UPLOADED_EVENT,
  title: "Asset uploaded",
  description:
    "Fires when an image, video or file is uploaded to the user's Cloudinary account, from this chat or from anywhere else. "
    + "Useful right after upload-from-computer: the files go up in its view, and this event tells when they arrived. "
    + "Get more about an asset with get-asset-details.",
  delivery: ["poll"],
  inputSchema: z.toJSONSchema(Arguments),
  payloadSchema: z.toJSONSchema(Payload),
};

// ── Cursor ─────────────────────────────────────────────────────────
// Opaque to the client. `p` is the position: everything up to it was looked
// at. `t` is where to search from, a little earlier (INDEX_DELAY_MS), and
// `seen` the events from there on that were already delivered.
const Cursor = z.strictObject({
  p: z.number().int().nonnegative().max(8.64e15),
  t: z.number().int().nonnegative().max(8.64e15),
  seen: z.array(z.string().max(16)).max(SEARCH_LIMIT),
});
type Cursor = z.infer<typeof Cursor>;

const encodeCursor = (cursor: Cursor): string =>
  Buffer.from(JSON.stringify(cursor)).toString("base64url");

function decodeCursor(text: string): Cursor {
  try {
    return Cursor.parse(JSON.parse(Buffer.from(text, "base64url").toString()));
  } catch {
    throw new ProtocolError(INVALID_PARAMS, "Invalid cursor");
  }
}

// ── Poll ───────────────────────────────────────────────────────────
// A value goes into the search expression in quotes, so it cannot add terms.
const quoted = (value: string): string =>
  `"${value.replace(/[\\"]/g, "\\$&")}"`;

const PollParams = z.looseObject({
  name: z.string(),
  arguments: z.unknown().optional(),
  cursor: z.string().max(20_000).nullish(),
  maxAgeMs: z.number().int().nonnegative().optional(),
  maxEvents: z.number().int().positive().optional(),
});

async function poll(
  getClient: GetClient,
  params: z.infer<typeof PollParams>,
  signal: AbortSignal,
) {
  if (params.name !== ASSET_UPLOADED_EVENT) {
    throw new ProtocolError(NOT_FOUND, "Unknown event", { kind: "event" });
  }
  const args = Arguments.safeParse(params.arguments ?? {});
  if (!args.success) {
    throw new ProtocolError(
      INVALID_PARAMS,
      `Invalid arguments for ${ASSET_UPLOADED_EVENT}: ${z.prettifyError(args.error)}`,
    );
  }

  const now = Date.now();
  // No cursor means "from now": nothing is replayed.
  const start = params.cursor
    ? decodeCursor(params.cursor)
    // Upload times are whole seconds, so start at the beginning of this one.
    : { p: now, t: Math.floor(now / 1000) * 1000, seen: [] };
  const oldest = now - Math.min(params.maxAgeMs ?? MAX_REPLAY_MS, MAX_REPLAY_MS);
  const truncated = start.p < oldest;
  const from = truncated ? oldest : start.t;
  const limit = Math.min(params.maxEvents ?? DEFAULT_EVENTS, MAX_EVENTS);
  const pageSize = Math.min(limit + start.seen.length + 1, SEARCH_LIMIT);

  const terms = [`uploaded_at>="${new Date(from).toISOString()}"`];
  if (args.data.asset_folder !== undefined) {
    terms.push(`asset_folder=${quoted(args.data.asset_folder)}`);
  }
  if (args.data.tag !== undefined) terms.push(`tags=${quoted(args.data.tag)}`);

  // The first poll searches too, so a subscription without access fails at
  // once and not later.
  const [result] = await searchSearchAssets(getClient(), {
    expression: terms.join(" AND "),
    sort_by: [{ uploaded_at: "asc" }],
    max_results: pageSize,
  }, { fetchOptions: { signal } }).$inspect();
  if (!result.ok) {
    throw new ProtocolError(INTERNAL_ERROR, "Could not check for uploads");
  }

  const body = await result.value.json().catch(() => null) as
    | { resources?: unknown }
    | null;
  // funcs hand back the raw response, whatever its status.
  if (result.value.status === 401 || result.value.status === 403) {
    throw new ProtocolError(FORBIDDEN, "Forbidden");
  }
  if (!result.value.ok || !Array.isArray(body?.resources)) {
    throw new ProtocolError(INTERNAL_ERROR, "Could not check for uploads");
  }
  const found = body.resources.flatMap((r) => {
    const at = Date.parse(r?.uploaded_at ?? "");
    if (typeof r?.asset_id !== "string" || Number.isNaN(at)) return [];
    // An overwrite keeps the asset ID, and is a new upload.
    const id = createHash("sha256").update(`${r.asset_id}:${at}`)
      .digest("base64url").slice(0, 16);
    return [{ id, at, asset: r }];
  });
  const seen = new Set(start.seen);
  const fresh = found.filter((f) => !seen.has(f.id));
  // The first answer has no events, only the cursor to go on from.
  const batch = params.cursor ? fresh.slice(0, limit) : [];
  const hasMore = batch.length > 0 && fresh.length > limit;

  // Move on, but never past what search may still be about to list.
  const p = hasMore ? batch.at(-1)!.at : now;
  const t = Math.max(from, Math.min(p, now - INDEX_DELAY_MS));
  const delivered = new Set([...seen, ...batch.map((f) => f.id)]);
  const cursor = encodeCursor({
    p,
    t,
    seen: found.filter((f) => f.at >= t && delivered.has(f.id)).map((f) => f.id),
  });

  return {
    events: batch.map(({ id, at, asset }) => ({
      eventId: id,
      name: ASSET_UPLOADED_EVENT,
      timestamp: new Date(at).toISOString(),
      data: Payload.parse(asset),
    })),
    cursor,
    truncated,
    hasMore,
    nextPollMs: POLL_MS,
  };
}

export function attachAssetEvents(server: McpServer): void {
  const getClient = clientOf.get(server);
  if (!getClient) return;

  server.server.registerCapabilities({
    extensions: { [EVENTS_EXTENSION_ID]: {} },
  });
  server.server.setRequestHandler(
    "events/list",
    { params: z.looseObject({}).optional() },
    () => ({ events: [descriptor] }),
  );
  server.server.setRequestHandler(
    "events/poll",
    { params: PollParams },
    (params, ctx) => poll(getClient, params, ctx.mcpReq.signal),
  );
}
