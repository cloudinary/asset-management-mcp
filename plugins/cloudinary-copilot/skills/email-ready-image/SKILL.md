---
name: email-ready-image
description: "Finds an image in the user's Cloudinary account and makes a smaller copy sized for an email, a Teams message or a presentation slide, then returns its name, a thumbnail and a delivery link with steps to add it. Use when the user asks for a picture, photo, banner or header image for an email, newsletter, Teams chat or slide deck, or asks to make a Cloudinary image smaller, lighter or 16:9."
metadata:
  author: Cloudinary
  version: "1.0"
---

# Email-ready image

## Workflow

1. Find out where the image goes (email body, email header, Teams, slide) and what it shows or is called. Ask only if unclear.
2. Find candidates with search-assets. Set request.expression to something like `resource_type:image AND type:upload AND (tags:<word> OR display_name:<word> OR filename:<word>)` and request.max_results to 10. Put a value with spaces in double quotes. Add `AND asset_folder:"<path>"` when the user names a folder.
3. If nothing matches, or the user describes what the picture looks like, call visual-search-assets with request.text set to that description. It finds only images indexed for visual search. If both searches are empty, say so, suggest a tag, folder or file name to try, and stop.
4. List up to 5 matches with display_name (or filename), width x height and a preview from secure_url. Let the user pick one, and keep its public_id, width and height.
5. Choose the transformation string for the target:
   - Email body: `c_limit,w_600/f_jpg/q_auto`
   - Email header: `c_fill,g_auto,w_600,h_200/f_jpg/q_auto`
   - Teams message: `c_limit,w_800/f_jpg/q_auto`
   - Slide, 16:9: `c_fill,g_auto,w_1920,h_1080/f_jpg/q_auto`
   - Thumbnail: `c_fill,g_auto,w_200,h_200/f_jpg/q_auto`

   Use f_png in place of f_jpg when the original is a PNG with a transparent background, such as a logo. A fixed format keeps the file usable in Outlook, Teams and PowerPoint. Join the target string and the thumbnail string with a pipe (|) so one call returns both, target first. For any other size or effect, call get-tx-reference once in the conversation and use only parameters it documents. Keep a crop mode (c_) with any width or height.
6. Confirm first. transform-asset saves a derived version in the account, so tell the user the image name, the target and the size, and wait for a yes. If the original is smaller than a c_fill target, say the result will be enlarged and may look soft.
7. Call transform-asset with publicId (the public_id, not the asset_id), resourceType "image" and transformations from step 5.
8. If the call returns an error, explain it plainly. Check the string against get-tx-reference, tell the user the corrected string and retry once.
9. Reply with a short summary:
   - Name: display_name or filename
   - Thumbnail: the eager entry whose transformation matches the thumbnail string, shown as an image (or as a link if images do not display)
   - Link: secure_url of the target eager entry, with its width x height and size in KB (bytes / 1024)
   - The original image is unchanged.

## How to add it

- Outlook or another mail app: open the link in a browser, right-click the image and choose Save image as, then insert the saved file as a picture. Copy image and paste also works, but the mail app may store a larger copy.
- Teams: paste the link to share it, or paste the copied image into the chat.
- PowerPoint: insert the saved file as a picture. The 16:9 version fills a standard slide.
