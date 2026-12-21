---
name: organize-and-tag
description: Organizes recent or untagged Cloudinary uploads. Finds the assets, suggests tags and a folder for each, shows the plan, and after one confirmation adds the tags and moves the assets. Use when the user asks to organize, tag, sort or file new uploads, untagged images or videos, or the assets in a Cloudinary folder.
metadata:
  author: Cloudinary
  version: "1.0"
---

# Organize and tag

This skill adds tags and moves assets into folders. It does not remove assets, tags or folders, and it makes no change before the user confirms the plan.

## Workflow

1. Scope. If the user did not say what to tidy, ask: uploads from a recent period (default the last 7 days) or one folder. Keep a batch to 100 assets or fewer.
2. Find. Call search-assets with request.expression such as `uploaded_at>7d` or `asset_folder="campaigns/spring"` (the full folder path, in quotes), request.with_field ["tags"], request.sort_by [{"uploaded_at":"desc"}] and request.max_results 100. For untagged assets, keep results whose tags list is empty or missing, since the expression cannot test for missing tags. If total_count is above 100, say so and work on the first 100; offer the rest as a later batch. If nothing is found, say so, offer a wider date range or another folder, and stop.
3. Check the folder mode. If the results carry a folder field but no asset_folder field, the account uses fixed folders, where moving an asset means changing its public_id. In that case offer tags only, and leave folders as they are.
4. Learn the account's terms. Call list-tags with resource_type for each type found (the first page is enough), and search-folders (no arguments, or an expression such as `name:spring`), so suggestions reuse existing tags and folders.
5. Suggest. For each asset, propose 1 to 5 short lowercase tags (no commas) from its filename, display_name, current folder and existing tags, and one target folder, preferring an existing one. For up to 10 images with few clues, call visual-search-assets with request.image_asset_id, leave the asset itself out of the results, then read the tags of up to 3 similar assets with get-asset-details. If visual search returns nothing (the account may not index images for it), rely on the other clues. Mark each suggestion that is a guess.
6. Show the plan as a table: filename or display_name, current folder, tags to add, target folder. Add totals: assets, tags added, moves, and new folders. Ask for one confirmation for the whole plan. If the user edits it, show the revised plan and ask again.
7. Apply, only after confirmation:
   - Create each new folder with create-folder (folder is the full path, no leading or trailing slash).
   - Add tags with manage-asset-tags: one call per resource_type, delivery type and tag set, with tags_update_request.command "add", tags_update_request.public_ids, tags_update_request.tags, and tags_update_request.type when the asset's type is not "upload". Use only "add"; "replace" and "remove_all" overwrite existing tags.
   - Move each asset with asset-update, passing asset_id and a ResourceUpdateRequest that contains only asset_folder. Tags, context and metadata sent to asset-update replace the existing values, so leave them out.
   - The connector may ask the user to approve each change; that is expected.
8. Handle errors. If a call returns an error, stop further changes, report what was done and what remains, and ask how to continue. manage-asset-tags skips missing IDs silently, so compare the returned public_ids with those sent and list any that were skipped.
9. Summarize: per asset, the tags added, the new folder and its secure_url; folders created; any assets skipped or failed, with the reason.
