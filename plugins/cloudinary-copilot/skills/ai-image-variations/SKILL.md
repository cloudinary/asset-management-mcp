---
name: ai-image-variations
description: Creates AI-generated marketing images in Cloudinary from a text prompt or from reference images in the library, saves them to a chosen folder, tags and labels them as AI-generated, and can animate one into a short video. Use when the user asks to generate or design images, banners, ad or social visuals, product shots, image variations or background swaps, or to turn an image into a video.
metadata:
  author: Cloudinary
  version: "1.0"
---

# AI image variations

1. Clarify. Ask only for what is missing: subject, style, aspect ratio (1:1, 16:9, 9:16, 4:3 or 3:4), number of variations (suggest 2 to 4), format (png, jpeg or webp), folder and tags. Suggest the tag ai-generated. With no folder given, images stay where the account saves them by default.
2. Screen. Decline sexual, hateful, violent or deceptive images, realistic images of real people, and copies of other brands' logos or characters. Say briefly why and offer a safe alternative.
3. References (optional, images only, up to 4). Find them with search-assets, for example request.expression `resource_type:image AND tags:summer` or `resource_type:image AND asset_folder:"brand/products"`, or with visual-search-assets using request.text. Take each asset_id. If nothing matches, say so and ask for another description or a public HTTPS link to an image.
4. Confirm the plan: prompts, count, size, format, folder and tags. Each image uses Image Generation credits. Wait for a yes.
5. Generate one image per call. Leave request.target unset so the image is saved to the library under a new public_id.
   - Text only: generate-image with request.prompt, request.image_size {aspect_ratio, resolution} (resolution 0.5K, 1K, 2K or 4K; default 1K) and request.format. For each variation, change the prompt wording; a new request.seed helps only on models that support it.
   - With references: generate-image-from-images with request.prompt (refer to the images as [1], [2] in order) and request.reference_images, each {source_type: managed_asset, asset_id} or {source_type: url, url}.
6. If a response has data.task_id instead of images, call get-generation-task with task_id until status is completed or failed. After about 10 checks, stop, give the user the task_id and offer to check again later.
7. Check each result before organizing it. If data.assets[].storage has no public_id, or notices say the image was returned as temporary (for example, no upload permission), nothing was saved: share secure_url, say it expires, and skip this step for that image. Otherwise, using storage.public_id, storage.asset_id and storage.type:
   - If asset_id is missing, find it with search-assets, request.expression `public_id="<public_id>"`.
   - Folder: look for it with search-folders, expression `name:<last part of the path>`, and match the full path in the results. If it is missing, create it with create-folder. Then move the image with asset-update, passing only ResourceUpdateRequest.asset_folder. If the account does not support asset_folder, leave the image in place and tell the user.
   - Tags: manage-asset-tags with resource_type image and tags_update_request {command: add, public_ids, tags, type: storage.type}. Existing tags are kept.
   - Label: manage-asset-context with resource_type image and context_update_request {command: add, public_ids, type: storage.type, context: "caption=AI-generated image|alt=short description"}. Put a backslash before any = or | inside a value.
8. Video (optional). Confirm first: it uses more credits, twice as many with audio. Call generate-video-from-image with request.image_asset_id and request.prompt, and optionally request.duration (4, 6 or 8), request.resolution (1080p needs duration 8), request.aspect_ratio and request.folder (default image-to-video). Call get-video-generation-job with jobId set to data.job_id until status is completed or failed, with the same limit as step 6.
9. Summarize each result: secure_url, public_id, folder, tags, whether it was saved or is a temporary link, a note that it is AI-generated, and anything that failed or was skipped.

## Problems

- On a tool error, explain the message plainly and suggest one fix, such as a simpler prompt or another size. Retry once at most, with the user's agreement.
- If a task or job fails, report it and offer to retry with an adjusted prompt.
- If a reference image is rejected, the chosen model may accept fewer references; offer to use fewer.
- This skill cannot read chat attachments or local files. Ask for an image already in the library or a public HTTPS link, or suggest uploading it in the Cloudinary Console first.
