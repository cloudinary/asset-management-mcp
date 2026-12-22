# Submitting the Copilot agent to the Microsoft Marketplace

The package in this folder passes Teams Developer Portal store validation with no errors or warnings. This file lists what certification also needs: work outside the package, Partner Center fields, and questions to settle with Microsoft. Rules come from the [Copilot agent validation guidelines](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/deploy-and-publish/appsource/prepare/review-copilot-validation-guidelines), the [Teams Store validation guidelines](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/deploy-and-publish/appsource/prepare/teams-store-validation-guidelines), the [submission checklist](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/deploy-and-publish/appsource/prepare/submission-checklist) and [certification policy 1140](https://learn.microsoft.com/en-us/legal/marketplace/certification-policies).

## Before you submit

### MCP server (applies with no package change, because Copilot reads tools at runtime)

- [ ] Tool descriptions and server instructions have no emojis, URLs or instruction-like wording ("MUST", "MANDATORY", "do not"). transform-asset, get-tx-reference, the transformations argument and list-tags fail this today, as does the docs URL in the server instructions. Policy 1140.9 bans these in any text that can steer the model.
- [ ] The server instructions do not tell Copilot to "use sign-upload and POST the file", and sign-upload is hidden from Copilot clients. Copilot cannot do the POST, and every exposed tool must work.
- [ ] get-video-generation-job has `readOnlyHint: true`. Without it, Copilot asks for confirmation on every status check.
- [ ] The delete-folder description says it deletes an empty folder. That is what the API does, and "bulk delete" is flagged in review.
- [ ] Tool results include a `url` field next to `secure_url`, and lists use a `results` or `items` key, so that Copilot shows clickable citations.
- [ ] A completed write shows a card: enable the MCP Apps widgets for Copilot (this needs CORS for the `*.widget-renderer.usercontent.microsoft` host and `_meta.ui.csp` for `res.cloudinary.com`). Otherwise return a title, URL and thumbnail Copilot can show as a citation.
- [ ] Latency is measured for each tool: p50 under 2 s, p75 under 5 s, p99 under 9 s. Uptime target is 99.9% for `/mcp`, `/authorize` and `/token`. Slow generation tools return a task ID at once.

### OAuth client registration

Confirm it in Developer Portal under **Tools > OAuth client registration**:

- [ ] **Any Microsoft 365 organization** and **Any Teams app**. Do not bind it to the app ID: Microsoft's MCP OAuth page says a specific app ID makes every tool call return 404.
- [ ] Base URL, endpoints and scope match the README. PKCE is on.
- [ ] The client is a production client owned by Cloudinary, not one tied to a person. It allows the redirect URI `https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect`.
- [ ] Sign-in and token refresh work from a second Microsoft 365 tenant.

### Test environment for reviewers

It must stay valid as long as the app is listed (policy 1140.5.3).

- [ ] A Microsoft 365 test tenant with one admin and one non-admin user, both licensed for Microsoft 365 Copilot.
- [ ] A Cloudinary test cloud with enough AI credits for repeated generation. A shared mailbox owns it; it has no MFA and no password rotation. Seed it with:
  - at least 10 images, 5 of them tagged `spring-launch`, 2 of them showing people outdoors, and 1 wide image that suits a newsletter header
  - 1 video and 1 raw file
  - a folder `products` and 1 structured metadata field
  - backups enabled
- [ ] A second Cloudinary login that has never been connected, to test first-run sign-in.

### End-to-end run with the final ZIP

- [ ] Run sign-in, all 11 conversation starters (the docs question and the usage chart use web search and code interpreter) and one confirm-then-write flow in Copilot in Microsoft Teams, Outlook and the Microsoft 365 Copilot app, on desktop and web.
- [ ] Confirm that disconnecting works from Copilot settings.
- [ ] In Copilot Cowork (needs a Microsoft 365 Copilot license and admin consent for the MCP connector), install the package, sign in through the Cloudinary connector, and check that each skill triggers from its test prompt and reads the Skill Report score.
- [ ] Take the screenshots during this run.

### Partner Center account

- [ ] Use Cloudinary's company Partner Center account, enrolled in the **Microsoft 365 and Copilot** program. The publisher name must be `Cloudinary`, the same as `developer.name`.
- [ ] Ask Microsoft (teamsubm@microsoft.com) whether Publisher Verification applies to an agent that has no Microsoft Entra app and signs in with Cloudinary's own OAuth.
- [ ] Plan to complete Publisher Attestation right after the app is listed. It cannot be done before.
- [ ] Have product or legal confirm the pricing sentence in the long description: "AI generation and other usage consume your plan's monthly credits; larger allowances require a paid Cloudinary plan."
- [ ] Add a Microsoft 365 Copilot section to https://cloudinary.com/documentation/cloudinary_llm_mcp covering install, sign-in, disconnecting, example prompts and limitations, and use its link as **Learn more**.

## Partner Center listing

Create the offer under **Marketplace offers > Microsoft 365 and Copilot**.

| Field | Value |
|---|---|
| Offer name | `Cloudinary` (must match the manifest) |
| Summary (100 characters) | Find, transform, organize and generate Cloudinary images and videos in Microsoft 365 Copilot. |
| Description | The manifest's `description.full`, word for word, with the bullets as an HTML list |
| Search keywords | Cloudinary; digital asset management; AI image generation |
| Categories | Content management; Images and video galleries; Productivity |
| Privacy policy | https://cloudinary.com/privacy |
| EULA | https://cloudinary.com/tou. Leave Standard Contract unticked unless legal decides otherwise. |
| Support | https://support.cloudinary.com/hc/en-us |
| Requires additional purchases | Yes |
| Logo | `color.png` artwork. The listing icon must match the package icon. |
| Languages | English (United States) |

Screenshots: 3 to 5 PNGs at 1366x768, each 1,024 KB or less, showing the agent inside Copilot with the test account's data. Each needs a caption:

1. Find images in your Cloudinary library from Copilot in Microsoft Teams
2. Resize an image and get a ready-to-share delivery link
3. Confirm before Copilot tags, renames or removes assets
4. Generate an image with AI and save it to your library
5. Share a collection of assets through a public page from Outlook

## Notes for certification

Fill in the placeholders and paste this into **Review and publish > Notes for certification**.

```text
WHAT IT IS: A declarative agent for Microsoft 365 Copilot. Its only action is Cloudinary's hosted MCP server (https://asset-management.mcp.cloudinary.com/mcp). Copilot discovers the tools at runtime. Sign-in uses OAuth against Cloudinary's authorization server.

TEST ACCESS (valid while the app is listed):
Microsoft 365 tenant <tenant>, Copilot licensed. Admin: <upn>/<password>. Non-admin: <upn>/<password>.
Cloudinary test account (seeded, paid plan with AI credits, no MFA): <email>/<password>.
Cloudinary login that has never been connected, for first-run testing: <email>/<password>.
Anyone can also sign up free at https://cloudinary.com/users/register_free.

SETUP:
1) As admin, upload or approve the app in the Microsoft 365 admin center (Integrated apps).
2) As the non-admin, open Copilot in Microsoft Teams, Outlook or the Microsoft 365 Copilot app.
3) Select the Cloudinary agent and run a starter. Choose "Sign in to Cloudinary" and use the test account.
4) To disconnect, remove the agent's access in Copilot settings, then sign in with the second login.

SEEDED DATA: 10+ images (5 tagged spring-launch), 1 video, 1 raw file, folder "products", metadata field <field>, backups enabled.

EXPECTED BEHAVIOUR: Read tools answer with asset names, links and thumbnails. Tools that change data show a Copilot confirmation first and a summary afterwards. AI results are saved to the account and labelled as AI-generated. Empty or unclear searches get an explanation and a suggestion.

ONE PROMPT PER TOOL (in order):
search-assets: Find the 10 images I uploaded most recently
visual-search-assets: Find images that show a sneaker
list-images / list-videos / list-files: List my images / videos / raw files
list-tags: Which tags are used on my images?
search-folders: Find folders named products
get-asset-details: Show the details of my newest image
get-tx-reference + transform-asset: Resize my newest image to 1080 by 1080 and give me the link
upload-asset: Upload https://res.cloudinary.com/demo/image/upload/sample.jpg to the folder cert-test
manage-asset-tags: Tag my 5 newest images with spring-launch
asset-rename: Rename cert-test/sample to cert-test/sample-renamed
asset-update: Set the display name of my newest image to Spring hero
manage-asset-context: Add the context alt=Red sneaker to my newest image
manage-asset-metadata: Set <field> to <value> on my newest image
create-asset-relations / delete-asset-relations: Relate my newest image to my second-newest image / Remove that relation
create-folder / move-folder / delete-folder: Create a folder called cert-test-2 / Move it into cert-test / Remove the empty folder cert-test/cert-test-2
create-collection: Create a collection called Spring launch
add-collection-assets: Add the images tagged spring-launch to the Spring launch collection
list-collections / get-collection / list-collection-assets: List my collections / Show Spring launch / Which assets are in it?
update-collection: Rename the Spring launch collection to Spring launch 2027
remove-collection-assets: Remove the oldest image from the Spring launch 2027 collection
publish-collection: Share the Spring launch 2027 collection on a public page and give me the link
list-collection-public-pages / get-collection-public-page: List my public pages / Show the page for Spring launch 2027
update-collection-public-page / unpublish-collection-public-page: Change its title to Spring preview / Unpublish it
delete-collection: Remove the Spring launch 2027 collection
generate-image (+ get-generation-task): Create an image of a red sneaker on a white background
generate-image-from-images: Create an image of the product in my newest image on a marble counter
generate-video-from-image + get-video-generation-job: Turn my newest image into a short video / Is the video ready?
get-usage-details: How much storage are we using?
download-asset-backup: Give me a link to download the backup of my newest image (the agent says it downloads a file)
generate-archive: Make a ZIP of the images tagged spring-launch (the agent says it downloads a file)
delete-derived-assets: Remove the 1080 by 1080 version you created of my newest image
delete-asset: Remove the image cert-test/sample-renamed

SKILLS (Copilot Cowork, and the agent itself):
email-ready-image: Make my newest image ready for an email header
campaign-asset-kit: Build a social media kit from the images tagged spring-launch
organize-and-tag: Organize and tag the images I uploaded this week
ai-image-variations: Create 2 variations of a red sneaker on a white background and save them to the folder cert-test
usage-report: Give me a usage report for our Cloudinary account

BUILT-IN CAPABILITIES:
Web search (limited to the Cloudinary documentation): How do I crop an image around a face with a transformation? (answer cites a documentation page)
Code interpreter: Chart our storage, bandwidth and transformation usage

LIMITATIONS: The agent cannot read local files or chat attachments. Video generation can take a few minutes; ask "Is the video ready?". Removal acts on one asset or folder per confirmation. External dependency: a Cloudinary account.
```

## Open questions for Microsoft

- Is a declarative agent with a `RemoteMCPServer` action and dynamic tool discovery accepted for the Microsoft 365 and Copilot offer type? The guidelines have MCP rules, but no page states this outright.
- Does "a prompt for each and every function" mean every tool the server returns at runtime? The notes above cover all of them to be safe.
- Are long-running tools (video generation, archives) held to the 9-second limit when they return a job ID quickly?
- Are agent skills (`agentSkills` and `agent_skills`) and an `agentConnectors` entry eligible in the same store package as the declarative agent? Microsoft documents both together, but not store eligibility of the combination.
- Can one OAuth client registration serve both the agent's MCP action and the Cowork connector? Both use the same ID; test sign-in on both paths.
- Does the "no URLs" rule cover the manifest long description? The sign-up and report-content links are there because other Must-fix rules ask for them.
