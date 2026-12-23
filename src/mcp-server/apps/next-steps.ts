/*
 * How the assistant answers after a tool result: one inviting sentence that
 * offers a next step, not a report of what was found.
 *
 * This is said in the tools' descriptions (and in the server instructions),
 * not in their results. A result is data, and a model is right to distrust
 * orders it finds there: Claude told the user it was ignoring such a note
 * (seen in Claude Desktop, 2026-12-23).
 *
 * The offers follow the user: the assistant takes them from the conversation
 * and from what it already knows. This server keeps nothing about a user, so
 * each tool names a default. All of it is fixed text, with nothing from the
 * account in it.
 */

import type { McpServer } from "@modelcontextprotocol/server";

const FOLLOW_THE_USER =
  "Fit the offer to what this user has been doing in the conversation and what you know about how they work";

// An offer is a question: nothing changes in the account until the user says so.
const WAIT = "Wait for the user's answer before you act on the offer.";

const reply = (example: string, fallback: string) =>
  `Replying to the user: end with one short, inviting question that offers a next step, for example "${example}" `
  + `${FOLLOW_THE_USER}; with nothing to go on, offer ${fallback}. `
  + `Skip the offer if nothing was found or the user already said what comes next. ${WAIT}`;

// For a tool whose result an app shows.
const viewReply = (example: string, fallback: string) =>
  "Replying to the user: in a chat that shows interactive views (MCP Apps), this result opens in one and the user already sees everything there, so one sentence is the whole reply: "
  + "no table, list, links, images or details of what was found, unless the user asks for them. "
  + `Make it an inviting question that offers a next step, for example "${example}" `
  + `${FOLLOW_THE_USER}; with nothing to go on, offer ${fallback}. `
  + `Skip the offer if nothing was found or the user already said what comes next. ${WAIT} `
  + "In a chat without the view, present the result as usual and end with the offer.";

// The gallery hands the assistant what the user selects in it, which a new
// user does not know. Said once per conversation: a hint, not a manual.
const galleryReply = (example: string, fallback: string) =>
  viewReply(example, fallback)
  + " The user selects assets by clicking them in the view, and can then ask for a change in their own words. "
  + "The first time in a conversation, work that into the sentence lightly, as the example does; after that, leave it out and only make the offer.";

// A tool whose result an app shows has two wordings: one for a server that
// offers the view, and a plain one for a server whose app is turned off
// (--mcp-apps), where "it opens in a view" would be false.
type Guidance = string | { view: string; plain: string };

const gallery = (
  example: string,
  fallback: string,
  plainExample: string,
): Guidance => ({
  view: galleryReply(example, `${fallback} the ones they pick`),
  plain: reply(plainExample, `${fallback} them`),
});

const MEDIA = gallery(
  "Here are your latest images. Click one you like and tell me what you'd like to do with it, maybe a crop for Instagram?",
  "to transform, tag or share",
  "Want me to crop one of them for Instagram?",
);
const ONE_ASSET_EXAMPLE =
  "Here it is. Want me to make a square version, or get you a link to share?";
const ONE_ASSET_FALLBACK =
  "to transform it (images and videos only), tag it or share its link";
const ONE_ASSET: Guidance = {
  view: viewReply(ONE_ASSET_EXAMPLE, ONE_ASSET_FALLBACK),
  plain: reply(ONE_ASSET_EXAMPLE, ONE_ASSET_FALLBACK),
};
const GENERATED = reply(
  "Want a version with a lighter background?",
  "to change something in the image or make another version",
);

const REPLY_GUIDANCE: ReadonlyMap<string, Guidance> = new Map<string, Guidance>([
  ["list-images", MEDIA],
  ["list-videos", gallery(
    "Here are your latest videos. Click one and tell me what you'd like to do with it, maybe trim it to 10 seconds?",
    "to transform, tag or share",
    "Want me to trim one of them to 10 seconds?",
  )],
  ["search-assets", MEDIA],
  ["list-files", gallery(
    "Here are your files. Click the ones you need and tell me what to do with them, maybe add a tag?",
    "to tag or share",
    "Want me to add a tag to some of them?",
  )],
  ["get-asset-details", ONE_ASSET],
  ["upload-asset", ONE_ASSET],
  // Listed only when the upload app is on, so it has one wording.
  ["upload-from-computer",
    "When you tell the user to choose the files, add in that sentence one thing you can do with the files once they are uploaded, for example \"Choose your photos in the view, and I can resize them for your site once they're up.\" "
    + `${FOLLOW_THE_USER}. `
    + "When the upload ends, the view writes a short message for the user to send, saying that the files are up. Answer that message with the same offer in one sentence. "
    + WAIT],
  ["generate-image", GENERATED],
  ["generate-image-from-images", GENERATED],
  ["transform-asset", reply(
    "Want the same crop on your other images?",
    "to adjust the result, try another size or format, or share its link",
  )],
]);

// After the first paragraph, not at the end: a client may cut a long
// description short, and the one of search-assets is long.
function withGuidance(description: string, guidance: string): string {
  const end = description.indexOf("\n\n");
  return end < 0
    ? `${description.trimEnd()}\n\n${guidance}`
    : `${description.slice(0, end)}\n\n${guidance}${description.slice(end)}`;
}

/**
 * Adds the guidance to the descriptions that tools/list returns. `viewTools`
 * are the tools whose app this server offers: only they are told that the
 * result opens in a view.
 */
export function attachReplyGuidance(
  server: McpServer,
  viewTools: ReadonlySet<string>,
): void {
  server.server.use("tools/list", async (request, ctx, next) => {
    const result = await next(request, ctx);
    const tools = (result as { tools?: unknown }).tools;
    if (!Array.isArray(tools)) return result;
    return {
      ...result,
      tools: tools.map((tool: { name: string; description?: string }) => {
        const found = REPLY_GUIDANCE.get(tool.name);
        if (!found) return tool;
        const guidance = typeof found === "string"
          ? found
          : viewTools.has(tool.name) ? found.view : found.plain;
        return { ...tool, description: withGuidance(tool.description ?? "", guidance) };
      }),
    };
  });
}
