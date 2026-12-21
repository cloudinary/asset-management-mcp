---
name: campaign-asset-kit
description: Builds a campaign asset kit in Cloudinary. Finds the images for a campaign or launch by tag, folder or description, creates standard social and web sizes (square 1080x1080, story 1080x1920, landscape 1200x628, web hero 1920x1080), gathers the originals into a collection, can publish a review page, and returns a table of links. Use when the user asks to prepare, resize or package campaign or launch images, make social media sizes, build an asset kit, or share campaign images for review.
metadata:
  author: Cloudinary
  version: "1.0"
---

# Campaign asset kit

Create ready-to-use sizes of campaign images and gather them in one place. Each step that changes the account waits for the user's approval. This skill only adds to the account; it does not remove or overwrite assets.

## Workflow

1. If the request does not say how to find the images, ask for a tag, a folder, or a short description.
2. Find the images.
   - Tag: call search-assets with request.expression such as `tags="spring-launch" AND resource_type:image AND type:upload` and request.max_results 50. The `=` gives an exact tag match.
   - Folder: use `asset_folder:"campaigns/spring" AND resource_type:image AND type:upload`. This matches that exact folder only, not its subfolders.
   - Description: call visual-search-assets with request.text. It finds only images indexed for visual search, so results can be empty.
   - If nothing is found, say what was searched and offer a broader search: a tag prefix with a trailing * (for example `tags:spring*`), or the exact folder path found with search-folders. list-tags helps find the right tag name.
3. Confirm the selection. List each image (display_name or public_id, width x height, format) and the total. Point out any image smaller than a target size, since a fill crop enlarges it. Ask the user to drop any that do not belong and to approve the plan: four new derived sizes stored on each image (this uses transformation quota and storage) and a new collection name (suggest the campaign name). With more than 20 images, suggest narrowing first.
4. Create the sizes.
   - Before the first transform-asset call, call get-tx-reference once and check that every parameter below is documented there.
   - For each approved image, call transform-asset with publicId (the public_id, not the asset_id), resourceType "image", and transformations set to:
     `c_fill,g_auto,w_1080,h_1080/q_auto|c_fill,g_auto,w_1080,h_1920/q_auto|c_fill,g_auto,w_1200,h_628/q_auto|c_fill,g_auto,w_1920,h_1080/q_auto`
   - The links are in eager[].secure_url. Match each one to its size by eager[].width and eager[].height.
   - For other sizes, use only parameters documented by get-tx-reference, with a crop mode whenever width or height is set.
   - If a call fails, note the message and continue with the next image.
5. Gather the originals. Call create-collection with request.name, request.description and request.type "manual". Then call add-collection-assets with collection_id set to data.id and RequestBody set to the list of asset_id values.
6. Review page, optional. Ask whether the user wants a review link, and explain that anyone with the link can view the images. Only after a clear yes, call publish-collection with collection_id and contractCreatePublicPageRequestPayload, for example {"name": "Spring launch review"} or {}. The link is data.url.
7. Summarize. Return a table with one row per image: Asset, Square, Story, Landscape, Web hero. Each cell is a secure_url link or "failed" with the reason. Below it, give the collection name and id, the review link if created, and anything skipped with a next step.
