/*
 * How the assistant answers after a tool result: one inviting sentence that offers a next step, not a report of what was found.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import { clientAppSupport } from "./ui-hint.js";
import { afterFirstParagraph } from "./upload-routes.js";

const FOLLOW_THE_USER = "Fit the offer to what this user has been doing and how they work";

// An offer is a question: nothing changes in the account until the user says so.
const WAIT = "Wait for the user's answer before you act on it.";

const offer = (example: string, fallback: string) =>
  `inviting question that offers a next step, such as "${example}" `
  + `${FOLLOW_THE_USER}, or else offer ${fallback}. `
  + `Make no offer in the middle of a larger task, after an empty result, or when the user already said what comes next. ${WAIT}`;

const reply = (example: string, fallback: string) =>
  `Replying to the user: end with one short, ${offer(example, fallback)}`;

// For a tool whose result an app shows.
const viewReply = (example: string, fallback: string) =>
  "Replying to the user: in a chat with interactive views (MCP Apps) the user already sees this result, so one sentence is the whole reply: "
  + `no table, list, links, images or details, unless asked. Make it an ${offer(example, fallback)} `
  + "In a chat without the view, present the result as usual and end with the offer.";

// The gallery hands the assistant what the user selects in it, which a new user does not know.
const galleryReply = (example: string, fallback: string) =>
  viewReply(example, fallback)
  + " The user selects assets by clicking them in the view: say so lightly in your first such sentence, as the example does, and not again.";

// The wording for a tool whose app is on, and for one whose app is off.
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
  ["upload-from-device",
    "When you tell the user to choose the files, add in that sentence one thing you can do with the files once they are uploaded, such as \"Choose your photos in the view, and I can resize them for your site once they're up.\" "
    + `${FOLLOW_THE_USER}. `
    + "When the upload ends, the view writes a short message for the user to send. Answer it with the same offer in one sentence. "
    + WAIT],
  ["generate-image", GENERATED],
  ["generate-image-from-images", GENERATED],
  ["transform-asset", reply(
    "Want the same crop on your other images?",
    "to adjust the result, try another size or format, or share its link",
  )],
]);

/** Adds the guidance to the descriptions that tools/list returns. */
export function attachReplyGuidance(
  server: McpServer,
  viewTools: ReadonlySet<string>,
): void {
  server.server.use("tools/list", async (request, ctx, next) => {
    const result = await next(request, ctx);
    const tools = (result as { tools?: unknown }).tools;
    if (!Array.isArray(tools)) return result;
    const noViews = clientAppSupport(server, ctx) === "no";
    return {
      ...result,
      tools: tools.map((tool: { name: string; description?: string }) => {
        const found = REPLY_GUIDANCE.get(tool.name);
        if (!found) return tool;
        const guidance = typeof found === "string"
          ? found
          : viewTools.has(tool.name) && !noViews ? found.view : found.plain;
        return { ...tool, description: afterFirstParagraph(tool.description ?? "", guidance) };
      }),
    };
  });
}
