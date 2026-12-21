// Auto-generated at build time
export const toolNames: Array<{ name: string; description: string }>= [
  {
    "name": "upload-asset",
    "description": "Uploads media assets (images, videos, raw files) to your Cloudinary product environment\n\nUploads media assets (images, videos, raw files) to your Cloudinary product environment. The file is securely stored\nin the cloud with backup and revision history. Cloudinary automatically analyzes and saves important data about each\nasset, such as format, size, resolution, and prominent colors, which is indexed to enable searching on those attributes.\n\nSupports uploading from:\n- Local file paths (SDKs/MCP server only). For MCP server path MUST start with file://\n- Remote HTTP/HTTPS URLs\n- Base64 Data URIs (max ~60 MB)\n- Private storage buckets (S3 or Google Storage)\n- FTP addresses\n\nThe uploaded asset is immediately available for transformation and delivery upon successful upload.\n\nTransform media files using transformation syntax in delivery URLs, which creates derived files accessible immediately without re-uploading the original.\n"
  },
  {
    "name": "asset-rename",
    "description": "Updates an existing asset's identifier (public ID) and optionally other metadata in your Cloudinary account"
  },
  {
    "name": "generate-archive",
    "description": "Creates an archive (ZIP or TGZ file) that contains a set of assets from your product environment.\n\nCreates a downloadable ZIP or other archive format containing the specified resources."
  },
  {
    "name": "download-asset-backup",
    "description": "Download a backup copy of an asset"
  },
  {
    "name": "delete-asset",
    "description": "Delete asset by asset ID\n\nDeletes an asset using its immutable asset ID.\n"
  },
  {
    "name": "list-images",
    "description": "Get image assets\n\nRetrieves a list of image assets. Results can be filtered by various criteria like tags, prefix, or specific public IDs.\n"
  },
  {
    "name": "list-videos",
    "description": "Get video assets\n\nRetrieves a list of video assets. Results can be filtered by various criteria like tags, prefix, or specific public IDs.\n"
  },
  {
    "name": "list-files",
    "description": "Get raw assets\n\nRetrieves a list of raw assets. Results can be filtered by various criteria like tags, prefix, or specific public IDs.\n"
  },
  {
    "name": "get-asset-details",
    "description": "Get resource by asset ID\n\nReturns the details of a single resource specified by its asset ID."
  },
  {
    "name": "asset-update",
    "description": "Updates an existing asset's metadata, tags, and other attributes using its asset ID\n\nUpdates one or more attributes of a specified resource (asset) by its asset ID. This enables you to update details of an asset by its unique and immutable identifier, regardless of public ID, display name, asset folder, resource type or delivery type. Note that you can also update attributes of an existing asset using the explicit API endpoint.\n"
  },
  {
    "name": "list-tags",
    "description": "Retrieves a list of tags currently applied to assets in your Cloudinary account\n\nRetrieves a comprehensive list of all tags that exist in your product environment for assets of the specified type.\n\n[Cloudinary Admin API documentation](https://cloudinary.com/documentation/admin_api)\n"
  },
  {
    "name": "delete-derived-assets",
    "description": "Delete derived resources\n\nDeletes derived resources by derived resource ID"
  },
  {
    "name": "manage-asset-tags",
    "description": "Adds, removes, or replaces tags on multiple assets\n\nApplies a tag command to the given assets, addressing them by public ID.\n\nThe number of tags multiplied by the number of public IDs must not exceed 10,000.\n"
  },
  {
    "name": "manage-asset-context",
    "description": "Adds or clears contextual metadata on multiple assets\n\nApplies a contextual-metadata command to the given assets, addressing them by public ID.\n"
  },
  {
    "name": "manage-asset-metadata",
    "description": "Sets structured metadata values on multiple assets\n\nAssigns structured metadata field values to the given assets, addressing them by public ID.\n\nValues are merged into each asset's existing structured metadata: fields not mentioned\nkeep their current values, and an empty value clears the field. Every referenced field\nmust already exist in the product environment. Conditional metadata rules are evaluated\nas part of the update.\n"
  },
  {
    "name": "get-usage-details",
    "description": "Retrieves comprehensive usage metrics and account statistics\n\nA report on the status of product environment usage, including storage, credits, bandwidth, requests, number of resources, and add-on usage. No date parameter needed to get current usage statistics."
  },
  {
    "name": "create-asset-relations",
    "description": "Add related assets by asset ID\n\nRelates an asset to other assets by their asset IDs, an immutable identifier, regardless of public ID, display name, asset folder, resource type or delivery type. This is a bidirectional process, meaning that the asset will also be added as a related_asset to all the other assets specified. The relation is also a one to many relationship, where the asset is related to all the assets specified, but those assets aren't also related to each other."
  },
  {
    "name": "delete-asset-relations",
    "description": "Delete asset relations by asset ID\n\nUnrelates the asset from other assets, specified by their asset IDs, an immutable identifier, regardless of public ID, display name, asset folder, resource type or delivery type. This is a bidirectional process, meaning that the asset will also be removed as a related_asset from all the other assets specified."
  },
  {
    "name": "move-folder",
    "description": "Renames or moves an entire folder (along with all assets it contains) to a new location\n\nRenames or moves an entire folder (along with all assets it contains) to a new location within your Cloudinary media library."
  },
  {
    "name": "create-folder",
    "description": "Creates a new empty folder in your Cloudinary media library\n\nCreates a new folder at the specified path"
  },
  {
    "name": "delete-folder",
    "description": "Deletes an existing folder from your media library\n\nDeletes a folder and all assets within it."
  },
  {
    "name": "search-folders",
    "description": "Searches for folders whose attributes match a given expression\n\nLists the folders that match the specified search expression. Limited to 2000 results. If no parameters are passed, returns the 50 most recently created folders in descending order of creation time.\n"
  },
  {
    "name": "search-assets",
    "description": "Provides a powerful query interface to filter and retrieve assets and their details\n\nReturns a list of resources matching the specified search criteria.\n\nUses a Lucene-like query language to filter assets by descriptive attributes (`public_id`, `asset_id`, `filename`, `display_name`, `folder` / `asset_folder`, `tags`, `context.<key>`), file details (`resource_type`, `type`, `format`, `bytes`, `width`, `height`, `duration`, `pages`, `aspect_ratio`, `transparent`, `grayscale`), lifecycle dates (`uploaded_at`, `created_at`, `taken_at`, `updated_at`, `last_updated.<kind>`), moderation and lifecycle state (`status`, `moderation_status`, `moderation_kind`), embedded data (`image_metadata.*`), structured metadata (`metadata.<external_id>`), and analysis fields (`face_count`, `colors`, `quality_score`, `illustration_score`, `accessibility_analysis.*`). Supports sorting, aggregate counts, and complex boolean expressions. See the `expression` parameter for the full field reference.\n\n## Expression syntax\n\n- **Match**: `field:value` (token match) or `field=value` (exact match). Examples: `tags:shirt`, `tags=cotton`.\n- **Comparisons**: `>`, `<`, `>=`, `<=` for numbers and dates. Example: `bytes>10000000`.\n- **Ranges**: `field:[from TO to]` inclusive, `field:{from TO to}` exclusive. Example: `width:{200 TO 1028}`.\n- **Booleans**: `AND`, `OR`, `NOT` (uppercase), or `+` (must), `-` (must not). A bare leading `NOT` is a parse error; use `-field:value` to negate the first clause. Wrap every negation in its own parentheses — `a AND (-b) AND (-c) AND d`, or for a group `a AND (NOT (b OR c)) AND d` — because `AND` directly after an unwrapped negation (a bare `-b` / `NOT b` clause or a `NOT (...)` group) is a parse error. Always write `AND` / `OR` explicitly — clauses separated only by a space are OR'ed. Group with parentheses: `(shirt OR pants) AND clothes`.\n- **Wildcards**: trailing `*` only, for prefix match (`filename:logo*`, `public_id:shoes_*`, `format:jp*`, `tags:shirt*`). There is no \"contains\" search: `*logo*` and `*logo` are parse errors on every field. On tokenized fields a trailing `*` matches any token that starts with the term, so `filename:logo*` finds `brand-logo-v2` and `logos_2024`. Not supported on `resource_type` or `type`; on `folder` / `asset_folder` only as `parent/*` (the folder and all its subfolders). Leading `*`, middle `*`, `?`, and bare `*` (`folder:*`, `context.alt:*`) are all parse errors — wildcards cannot be used as a \"field is present\" probe.\n- **Tokenized vs exact fields**: `tags`, `filename`, `display_name`, `context.<key>`, and `metadata.<id>` match on tokens split by whitespace and punctuation — `tags:analysis` matches the tag `full-analysis`. `public_id`, `folder`, `asset_folder`, and `format` match the whole value — `public_id:dog` will not match `dog_pldcwy`; use `public_id=\"dog_pldcwy\"` (exact) or `public_id:dog*` (prefix). These exact-match fields still accept a trailing `*` for prefix match (on `folder` / `asset_folder` only as `parent/*`; a partial folder name such as `asset_folder:prod*` matches nothing).\n- **Dates**: ISO-8601 in quotes (`uploaded_at>\"2024-01-15\"`, `created_at>\"2026-01-01T00:00:00Z\"`) or relative shorthand `Nh`, `Nd`, `Nw` (`uploaded_at>1d`, `created_at:[4w TO 1w]`). Send raw `<`/`>`, never HTML-escaped.\n- **Quoting**: wrap any value containing a space, colon, or other reserved character (`! ( ) { } [ ] ^ ~ ?  \\ = & < > |`) in double quotes, or escape each character with `\\`. Examples: `tags:\"service:mantels\"`, `tags:\"brand:openhaul\"`, `aspect_ratio:\"16:9\"`, `folder:\"My Folder\"`.\n\n## Common mistakes\n\n- No leading wildcard and no \"contains\" search. `public_id:*logo*`, `filename:*logo*`, `display_name:*logo`, and a bare `*logo*` are all parse errors. To find assets by a word in their name use `filename:logo* OR display_name:logo*`, or a bare `logo` to search all text fields.\n- No months or years shorthand. `1m` and `1y` are not supported; use ISO dates: `created_at>\"2024-01-01\"` or `created_at:[\"2024-01-01\" TO \"2024-04-01\"]`.\n- Use `folder:` or `asset_folder:` (singular); `folders:`, `asset_folder_id:`, and other invented variants are not valid fields. Pass the exact folder path, or `parent/*` to include subfolders.\n- There is no \"has any value\" / presence probe. `folder:*`, `metadata.alt:*`, `context.key:*`, `tags:*`, and `-tags:*` are all parse errors. See *\"Which assets have any value for `metadata.<id>`?\"* under **Common tasks** for workarounds.\n- `AND` directly after a negated clause is a parse error: `a AND NOT b AND NOT c`, `a AND -b AND -c`, `-foo AND bar`, and `NOT foo AND bar` all fail. Wrap every negation in its own parentheses instead — `a AND (-b) AND (-c)`, `(-foo) AND bar` — or negate a group: `a AND (NOT (b OR c))`. The same applies to groups: `a AND NOT (b OR c) AND d` fails, `a AND (NOT (b OR c)) AND d` works. Only the last clause of an expression may be an unwrapped negation (`a AND -b`, `a AND NOT (b OR c)`).\n- Do not separate clauses with a space only. `a -b -c` and `a NOT b NOT c` parse, but a space means OR, so they return far more than intended. `-(b OR c)` also parses but does not exclude `b` and `c`; use `(NOT (b OR c))`.\n- A negated value group (`-tags:(b OR c)`, `-tags=(b OR c)`) is a parse error; negate whole clauses instead: `NOT (tags:b OR tags:c)`.\n- `public_id:dog` will not match `dog_pldcwy`. Use `public_id=\"dog_pldcwy\"` (exact) or `public_id:dog*` (prefix).\n- `tags=service:mantels` fails because the unquoted colon is parsed as a field separator. Use `tags=\"service:mantels\"` or `tags=service\\:mantels`.\n- Do not HTML-escape operators. Send `uploaded_at<1h`, not `uploaded_at&lt;1h`.\n- Do not leave an operand empty (e.g. `tags: AND -tags:foo`). Omit the empty clause entirely.\n\n## Tips\n\n- Set `max_results: 0` to return only `total_count` and `aggregations` without any resource payload — useful for counts and aggregation-only queries.\n- `total_count` is always present in the response; prefer it over running an aggregation just to get a count.\n- `aggregate` (both simple and range variants) and the `metadata`, `image_metadata`, `image_analysis` values of `with_field` require a Tier 2 search plan.\n- Range aggregations require each range to include a `key` label (1–20 chars, `[a-zA-Z0-9_-]+`) and at least one of `from` / `to`.\n\n## Common tasks\n\n- **Find assets by name or keyword** — `filename:logo* OR display_name:logo*` matches any asset whose name has a word starting with `logo` (case-insensitive; words are split on spaces, hyphens, and underscores). A bare `logo` searches all text fields, including tags and public ID. Do not wrap the term in `*`. `public_id` matches only the full path (`public_id=\"folder/logo_x1\"`) or a full-path prefix (`public_id:folder/logo*`, case-sensitive), so prefer `filename` for name searches.\n- **Count matching assets** — put the filter in `expression` with `max_results: 0` and read `total_count` from the response. Works on every tier; no `aggregate` needed.\n- **Preview one matching asset** — set `max_results: 1`; add `with_field: [\"tags\", \"context\"]` (or `metadata`, Tier 2) to inspect values. Prefer this over fetching and scanning a full page.\n- **Distribution of values for a field** — Tier 2: `aggregate: [format|resource_type|type]` for enum counts, or range aggregations on `bytes`, `image_pixels`, `video_pixels`, or `duration`. Tier 1 fallback: run N small queries with `max_results: 0`, one per candidate value, and read `total_count` from each.\n- **\"Which assets have any value for `metadata.<id>`?\"** — not expressible directly (`metadata.X:*` is a parse error; there is no presence probe). Workarounds: (a) if the field has a known value set, enumerate — `metadata.region:(apac OR emea OR amer)`; (b) query broadly with `with_field: [\"metadata\"]` (Tier 2) and filter client-side for entries where the field is set; (c) at ingest time, attach a sentinel tag whenever the field is set, then search by that tag.\n- **Newest / largest N** — keep the filter in `expression` and sort explicitly: `sort_by: [{uploaded_at: \"desc\"}]` with `max_results: 10`.\n- **Filter by folder** — both `asset_folder:\"parent/child\"` and `folder:\"parent/child\"` match an exact folder path, and `asset_folder:parent/*` matches the folder and all its subfolders; there is no \"contains\" and no partial folder name. To query across multiple folders, enumerate: `asset_folder:(\"campaigns/2024\" OR \"campaigns/2025\")`.\n- **Filter by metadata when you only know the label** — first call `list-metadata-fields` to resolve the label to an `external_id`, then query `metadata.<external_id>:value`.\n- **Multiple independent filters in one turn** — prefer one `expression` with `OR` / parentheses over firing many parallel calls: `metadata.region:apac OR metadata.region:emea` in a single request is faster and more reliable than two parallel requests.\n\n## Examples\n\n- `resource_type:image AND (filename:logo* OR display_name:logo*)`\n- `tags:shirt AND uploaded_at>1d`\n- `resource_type:image AND bytes>1000000 AND (format:png OR format:jpg)`\n- `folder:products AND context.category:electronics`\n- `tags:\"service:mantels\" AND (-tags:discontinued) AND uploaded_at>\"2026-01-01T00:00:00Z\"`\n"
  },
  {
    "name": "visual-search-assets",
    "description": "Finds images in your asset library based on visual similarity or content\n\nReturns a list of resources that are visually similar to a specified image. You can provide the source image for comparison in one of three ways:\n- Provide a URL of an image\n- Specify the asset ID of an existing image\n- Provide a textual description\n"
  },
  {
    "name": "generate-image",
    "description": "Generate an image from a text prompt\n\nCreate any image from a text description with AI: photos, illustrations,\nlogos, icons, product shots, banners, ads, social posts, concept art,\nmockups, and images with readable text. Several image models are\navailable. Leave out `model` and a default is used.\n\n**Storage is optional.** Get the image at a temporary link without\nsaving anything to your account, or keep it in your Media Library, ready\nto deliver, transform and optimize.\n\n**What you get back.** Each image comes with its URL, size, format and\nthe model that made it, either in the response or, for longer jobs, from\na background task you can check or be notified about. Each generation\nuses Image Generation credits.\n\nTo edit, restyle or combine existing images, use image-to-image\n(`generate-image-from-images`) instead.\n"
  },
  {
    "name": "generate-image-from-images",
    "description": "Edit or combine images with a text prompt\n\nEdit, restyle or combine existing images with AI, guided by a text\nprompt: replace a background, add or remove objects, apply a style, make\non-brand variants, keep a character or product consistent across scenes,\nvirtual try-on, or extend an image. Pass up to 4 reference images, each\na public HTTPS `url` or an `asset_id` from the user's Cloudinary\naccount, and refer to them in the prompt as `[1]`, `[2]`, …. For a local\nfile, upload it first and reference it by its `asset_id`. Leave out\n`model` and a strong default edit model is used; only edit-capable\nmodels are accepted.\n\n**Storage is optional.** Get the image at a temporary link without\nsaving anything to your account, or keep it in your Media Library.\n\n**What you get back.** Each image comes with its URL, size, format and\nthe model that made it, either in the response or, for longer jobs, from\na background task you can check or be notified about. Each generation\nuses Image Generation credits.\n"
  },
  {
    "name": "get-generation-task",
    "description": "Check the status and result of a generation task\n\nCheck on an image generation running in the background: whether it is\npending, processing, completed or failed, and, once it has completed,\nthe generated images with their URLs, size and format.\n"
  },
  {
    "name": "generate-video-from-image",
    "description": "Create a video generation job\n\nSubmits an image and prompt for video generation and returns a job you can poll for the result."
  },
  {
    "name": "get-video-generation-job",
    "description": "Poll a video generation job\n\nReturns the current status of a generation job. When the status is `completed`, the response includes the generated video's asset details and delivery URL."
  },
  {
    "name": "list-collections",
    "description": "List collections\n\nReturns the collections the caller may read, most-recently-updated first by default (`updated_at desc`). Results are paginated: pass the returned `next_cursor` back to fetch the next page.\n"
  },
  {
    "name": "create-collection",
    "description": "Create a collection\n\nCreates a collection under the given product environment and makes the caller the owner."
  },
  {
    "name": "get-collection",
    "description": "Get a collection\n\nReturns a single collection by its external ID."
  },
  {
    "name": "update-collection",
    "description": "Update a collection\n\nUpdates a collection's name, description, and (for dynamic collections) configuration. Only the fields you include in the request are changed. The caller must be allowed to update the collection. A collection's type (manual/dynamic) is fixed at creation and can't be changed.\n"
  },
  {
    "name": "delete-collection",
    "description": "Delete a collection\n\nDeletes a collection. The caller must be allowed to update the collection; the underlying assets are not modified or deleted.\n"
  },
  {
    "name": "list-collection-assets",
    "description": "List a collection's assets\n\nReturns the assets in a collection, newest first by default. For a `manual` collection, these are the assets that have been added to it; for a `dynamic` collection, they're the assets currently matching its filter expression. Only assets the caller has permission to view are included. Results are paginated: pass the returned `next_cursor` back to fetch the next page.\n"
  },
  {
    "name": "add-collection-assets",
    "description": "Add assets to a collection\n\nAdds assets to an existing collection. The caller must be allowed to update the collection and view the assets.\n"
  },
  {
    "name": "remove-collection-assets",
    "description": "Remove assets from a collection\n\nRemoves the specified assets from an existing collection. The caller must be allowed to update the collection. Assets that are not in the collection are ignored, and the underlying assets are not modified or deleted.\n"
  },
  {
    "name": "publish-collection",
    "description": "Publish a collection\n\nCreates a shareable public page for the collection and returns its URL."
  },
  {
    "name": "list-collection-public-pages",
    "description": "List a collection's public pages\n\nReturns the public pages (shareable links) that have been created for the collection."
  },
  {
    "name": "get-collection-public-page",
    "description": "Get a public page\n\nReturns a single public page of a collection by its external ID."
  },
  {
    "name": "update-collection-public-page",
    "description": "Update a public page\n\nUpdates the settings of a collection's public page and returns the updated page. Protecting a page (`protection_mode: email_otp`) requires the secured-sharing feature on your plan; otherwise the request fails with 403. Invalid protection settings fail with 400 and error code `invalid_protection_settings`, listing every problem found.\n"
  },
  {
    "name": "unpublish-collection-public-page",
    "description": "Unpublish a collection's public page\n\nDeletes a collection's public page so it's no longer shareable. The collection and its assets aren't changed or deleted.\n"
  },
  {
    "name": "get-tx-reference",
    "description": "Get Cloudinary transformation rules documentation from official docs\n\n🚨 WHEN TO USE:\n- MANDATORY before creating, modifying, or discussing Cloudinary transformations\n- REQUIRED when user asks for image/video effects, resizing, cropping, filters, etc.\n- NOT needed for simple asset management (upload, list, delete, etc.)\n- ⚠️ CALL ONLY ONCE per session - documentation doesn't change, reuse the knowledge\n\n🚨 STRICT REQUIREMENTS (when transformations are involved):\n- MUST call this tool BEFORE any transformation-related task (but only once)\n- MUST read and understand the returned documentation\n- DO NOT attempt transformations without consulting this reference\n- DO NOT make up transformation parameters\n- DO NOT guess syntax - only use documented parameters\n- DO NOT call this tool multiple times - the docs are static, remember them\n\nThis tool returns the complete, authoritative Cloudinary transformation reference that contains all valid parameters, syntax rules, and best practices."
  },
  {
    "name": "transform-asset",
    "description": "Generate derived transformations for existing assets using Cloudinary's explicit API with eager transformations\n\n⚠️ CRITICAL PREREQUISITES:\n1. MUST call get-tx-reference tool first\n2. MUST validate transformation syntax against official docs\n3. MUST use only documented parameters from the reference\n4. MUST follow proper URL component structure (slashes between components, commas within)\n\n📋 VALIDATION CHECKLIST:\n- ✅ Called get-tx-reference tool\n- ✅ Verified all parameters exist in official docs\n- ✅ Used correct syntax (e.g., f_auto/q_auto not f_auto,q_auto)\n- ✅ Applied proper component chaining rules\n- ✅ Included crop mode when using width/height\n\nThis tool creates actual derived assets on Cloudinary using the explicit API."
  }
];
