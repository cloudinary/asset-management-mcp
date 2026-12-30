# Cloudinary Asset Management MCP Server

<!-- mcp-name: com.cloudinary/asset-management-mcp -->

<!-- Start Summary [summary] -->
## Summary


<!-- End Summary [summary] -->

<!-- Start Table of Contents [toc] -->
## Table of Contents
<!-- $toc-max-depth=2 -->
* [Cloudinary Asset Management MCP Server](#cloudinary-asset-management-mcp-server)
  * [Installation](#installation)
  * [Configuration](#configuration)
  * [Authentication](#authentication)
  * [Available Tools](#available-tools)
  * [Custom Tools](#custom-tools)
  * [Progressive Discovery](#progressive-discovery)
* [Development](#development)
  * [Building from Source](#building-from-source)
  * [ChatGPT Plugin](#chatgpt-plugin)
  * [Contributions](#contributions)

<!-- End Table of Contents [toc] -->

<!-- Start Installation [installation] -->
## Installation

The MCP server requires Node.js 20.19.0 or later.
<details>
<summary>Claude Desktop</summary>

Install the MCP server as a Desktop Extension using the pre-built [`mcp-server.mcpb`](https://github.com/cloudinary/asset-management-mcp/releases/download/v0.11.13/mcp-server.mcpb) file:

Simply drag and drop the [`mcp-server.mcpb`](https://github.com/cloudinary/asset-management-mcp/releases/download/v0.11.13/mcp-server.mcpb) file onto Claude Desktop to install the extension.

The MCP bundle package includes the MCP server and all necessary configuration. Once installed, the server will be available without additional setup.

> [!NOTE]
> MCP bundles provide a streamlined way to package and distribute MCP servers. Learn more about [Desktop Extensions](https://www.anthropic.com/engineering/desktop-extensions).

</details>

<details>
<summary>Cursor</summary>

[![Install MCP Server](https://cursor.com/deeplink/mcp-install-dark.svg)](cursor://anysphere.cursor-deeplink/mcp/install?name=CloudinaryAssetMgmt&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyJAY2xvdWRpbmFyeS9hc3NldC1tYW5hZ2VtZW50LW1jcCIsInN0YXJ0IiwiLS1hcGkta2V5IiwiIiwiLS1hcGktc2VjcmV0IiwiIiwiLS1jbG91ZC1uYW1lIiwiIl19)

Or manually:

1. Open Cursor Settings
2. Select Tools and Integrations
3. Select New MCP Server
4. If the configuration file is empty paste the following JSON into the MCP Server Configuration:

```json
{
  "command": "npx",
  "args": [
    "@cloudinary/asset-management-mcp",
    "start",
    "--api-key",
    "",
    "--api-secret",
    "",
    "--cloud-name",
    ""
  ]
}
```

</details>

<details>
<summary>Claude Code CLI</summary>

```bash
claude mcp add CloudinaryAssetMgmt -- npx -y @cloudinary/asset-management-mcp start --api-key  --api-secret  --cloud-name 
```

</details>
<details>
<summary>Gemini</summary>

```bash
gemini mcp add CloudinaryAssetMgmt -- npx -y @cloudinary/asset-management-mcp start --api-key  --api-secret  --cloud-name 
```

</details>
<details>
<summary>Windsurf</summary>

Refer to [Official Windsurf documentation](https://docs.windsurf.com/windsurf/cascade/mcp#adding-a-new-mcp-plugin) for latest information

1. Open Windsurf Settings
2. Select Cascade on left side menu
3. Click on `Manage MCPs`. (To Manage MCPs you should be signed in with a Windsurf Account)
4. Click on `View raw config` to open up the mcp configuration file.
5. If the configuration file is empty paste the full json

```bash
{
  "command": "npx",
  "args": [
    "@cloudinary/asset-management-mcp",
    "start",
    "--api-key",
    "",
    "--api-secret",
    "",
    "--cloud-name",
    ""
  ]
}
```
</details>
<details>
<summary>VS Code</summary>

[![Install in VS Code](https://img.shields.io/badge/VS_Code-VS_Code?style=flat-square&label=Install%20CloudinaryAssetMgmt%20MCP&color=0098FF)](vscode://ms-vscode.vscode-mcp/install?name=CloudinaryAssetMgmt&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyJAY2xvdWRpbmFyeS9hc3NldC1tYW5hZ2VtZW50LW1jcCIsInN0YXJ0IiwiLS1hcGkta2V5IiwiIiwiLS1hcGktc2VjcmV0IiwiIiwiLS1jbG91ZC1uYW1lIiwiIl19)

Or manually:

Refer to [Official VS Code documentation](https://code.visualstudio.com/api/extension-guides/ai/mcp) for latest information

1. Open [Command Palette](https://code.visualstudio.com/docs/getstarted/userinterface#_command-palette)
1. Search and open `MCP: Open User Configuration`. This should open mcp.json file
2. If the configuration file is empty paste the full json

```bash
{
  "command": "npx",
  "args": [
    "@cloudinary/asset-management-mcp",
    "start",
    "--api-key",
    "",
    "--api-secret",
    "",
    "--cloud-name",
    ""
  ]
}
```

</details>
<details>
<summary> Stdio installation via npm </summary>
To start the MCP server, run:

```bash
npx @cloudinary/asset-management-mcp start --api-key  --api-secret  --cloud-name 
```

For a full list of server arguments, run:

```
npx @cloudinary/asset-management-mcp --help
```

</details>
<!-- End Installation [installation] -->

## Configuration

### Environment Variables

The MCP server supports the following environment variables:

| Variable | Description | Required |
|----------|-------------|----------|
| `CLOUDINARY_CLOUD_NAME` | Your Cloudinary cloud name | Yes |
| `CLOUDINARY_API_KEY` | Your Cloudinary API key | Yes |
| `CLOUDINARY_API_SECRET` | Your Cloudinary API secret | Yes |
| `CLOUDINARY_URL` | Complete Cloudinary URL (alternative to individual vars) | No |
| `CLOUDINARY_COLLECT_HEADERS` | Collect API response headers (see below) | No |
| `CLOUDINARY_MCP_APPS` | Override MCP Apps default (see [MCP Apps](#mcp-apps)) | No |
| `CLOUDINARY_MCP_TELEMETRY` | Set to `off` to stop the MCP Apps from sending usage analytics (see [Usage analytics](#usage-analytics)) | No |

### CLOUDINARY_URL Format

You can use a single `CLOUDINARY_URL` instead of individual variables:

```bash
CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME
```

### Response Header Collection

You can configure the server to include Cloudinary API response headers (such as `x-request-id` and rate limit info) in tool output. This is useful for debugging and monitoring.

Set `CLOUDINARY_COLLECT_HEADERS` to control which headers are collected:

```bash
# Collect all response headers
CLOUDINARY_COLLECT_HEADERS=true

# Collect specific headers by exact name (comma-separated)
CLOUDINARY_COLLECT_HEADERS=x-request-id,x-featureratelimit-limit,x-featureratelimit-remaining

# Mix exact names, prefix matching, and regex matching
CLOUDINARY_COLLECT_HEADERS=x-request-id,prefix:x-featureratelimit-
```

#### Header matching specs

Each entry in the comma-separated list is matched against response header names:

| Format | Example | Behaviour |
|--------|---------|-----------|
| exact name | `x-request-id` | matches only `x-request-id` |
| `prefix:<value>` | `prefix:x-featureratelimit-` | matches any header starting with `x-featureratelimit-` |
| `regex:<pattern>` | `regex:ratelimit` | matches any header whose name contains `ratelimit` |

You can also set this via the `CLOUDINARY_URL` query parameter:

```bash
CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME?collect_headers=true
```

When enabled, collected headers appear in an `_headers` field in the tool response. When not set, no headers are collected and responses are unchanged.

### MCP Apps

The server can expose interactive MCP UI **Apps** (spec-aligned with `io.modelcontextprotocol/ui`) that hosts can render alongside tool results — for example, an asset gallery for list results, a single-asset detail view, and an upload UI.

Apps are **enabled by default**. Use the `--mcp-apps` flag (available on both `start` and `serve`) or the `CLOUDINARY_MCP_APPS` environment variable to override this behaviour:

| Value | Effect |
|-------|--------|
| unset | Default — **all apps enabled** |
| bare `--mcp-apps` (no value), `all`, or `true` | Enable every app (same as default) |
| `none` or `false` | Disable every app (kill-switch) |
| comma-separated subset, e.g. `asset-gallery,asset-details` | Enable only the listed apps |

Available app names: `asset-gallery`, `asset-details`, `asset-upload`.

```bash
# Disable all apps
npx @cloudinary/asset-management-mcp serve --mcp-apps none

# Enable only the gallery
npx @cloudinary/asset-management-mcp start --mcp-apps asset-gallery

# Disable via env var
CLOUDINARY_MCP_APPS=none npx @cloudinary/asset-management-mcp start
```

Precedence: CLI flag > environment variable > built-in default.

In local mode (API key and secret), the gallery shows a thumbnail, and the asset details screen a larger preview, for an asset of the `authenticated` delivery type through a signed URL. The server builds and signs that URL on your machine, the API secret never reaches the app, and each thumbnail or preview counts as a transformation in your account.

The `upload-from-device` tool opens the upload app as a file picker, for files on your own device (up to 100 MB each). For each file, the app asks the server's `sign-upload` tool to sign the upload, then sends the file straight from the chat to the Cloudinary Upload API. The file never passes through the MCP server. The app lists the Upload API addresses in its CSP (`connectDomains`), so the host lets it reach them: the three production ones (`https://api.cloudinary.com`, `api-eu` and `api-ap`) and the one set with `--server-url`.

How a file on your device is uploaded depends on the server:

| Server | You give a path | You give no path |
|--------|-----------------|------------------|
| Local, with an API key and secret | `upload-asset` reads the file and uploads it | The file picker opens, or the assistant asks for the path |
| Local, with OAuth | The assistant asks for a public link | The same |
| Hosted | The file picker opens, or the assistant asks for a public link | The same |

The server lists the picker only where it can open and upload: with the `asset-upload` app on, not in dynamic mode, on a hosted server that has a `sign-upload` tool or a local one with an API key and secret, and not to a client that says it doesn't show MCP Apps. Where `upload-asset` can't read a path, it refuses it before sending anything and names the ways that work.

Several selected assets download from the gallery as one ZIP. This needs an API key and secret; with OAuth, download the files one at a time. A selection too large for a download link is stored in your account for a few minutes as an `authenticated` ZIP, which opens only through a signed link, and then deleted. If the server stops before that, the ZIP stays in your account.

#### Usage analytics

The asset gallery, asset details and asset upload apps send usage events to Cloudinary (`https://analytics-api.cloudinary.com`), so we can see which actions people use and where the apps fail. The events carry your cloud name, so they show which account they come from. This is on by default.

Each event holds:

- the event type (`rendered`, `action`, `page_loaded`, `pages_restored`, `error`) and, for an action, its name from a fixed list such as `load_more` or `copy_url`; when you open a section of the asset details screen, the section's name (`links`, `analysis` or `versions`)
- from the upload app: which screen opened (`screen`: the file picker or a result), whether the upload came from the picker (`flow`), the kind of file (`kind`: `image`, `video`, `audio` or `file`), a file size bucket (`size_bucket`: under 1 MB, 1 to 10 MB, above 10 MB, or over the 100 MB cap), how the files were added (`source`: browsed or dropped), whether Cloudinary queued the upload (`queued`), and for a failed upload a reason from a fixed list (`reason`). Never a file name
- the app name, the tool that opened it, and the server version
- the host (`claude`, `chatgpt`, `cursor`, `vscode`, `copilot`, `gemini`, `goose`, `mistral` or `other`), the theme and the display mode
- your cloud name. A local server takes it from its settings. On a hosted server the app gets it from your sign-in or from your assets' delivery URLs, and keeps the last one in its browser storage for a later view that has none
- a size bucket (`0`, `1-10`, `11-50`, `51+`) and, for an error, a code from a fixed list
- for a script error that no code of the app caught, the code `unexpected` with three more fields: the error type (`error_type`: `TypeError`, `ReferenceError`, `RangeError`, `SyntaxError` or `other`), the name of the function at the top of the stack when it's a plain function name from the app's code (`error_function`, else empty), and that frame's line and column in the app's page (`error_line`, `error_column`, whole numbers). Never the error's message. A view sends at most one such event per place and three in all

The event's name is the request's path (`mcp_app_gallery_load_more`). A value from the lists above travels in the name of its field: `host_claude=1`, or `count_bucket_11_50=1`.

The apps never put an asset name, public ID, URL, folder, tag, search text, error text, API key, user name or email in an event.

Like any web request, an event also carries the browser type, the country and the IP address, which is stored in an obfuscated form. It carries no cookies.

To turn it off, set either variable before you start the server:

```bash
CLOUDINARY_MCP_TELEMETRY=off npx @cloudinary/asset-management-mcp start
DO_NOT_TRACK=1 npx @cloudinary/asset-management-mcp start
```

`CLOUDINARY_MCP_TELEMETRY` also takes `false`, `0`, `no`, `none` and `disabled`; `DO_NOT_TRACK` also takes `true`, `yes` and `on`. On a hosted server only its operator can set them: the people who use it can't turn the events off.

A server that uses another API address than Cloudinary's production ones (`--server-url`) sends no events.

When it is off, the apps send no events and do not ask the host for access to the analytics server. The upload app still asks for access to the Upload API, which its file picker needs.

### Skills

The server serves the [Cloudinary skills](https://github.com/cloudinary-devs/skills) through the MCP skills extension (`io.modelcontextprotocol/skills`), so hosts that support it can discover and load them from the server.

The skills are named in `src/mcp-server/skills.json`. The build downloads their latest version and bundles it into the server, so a release carries the skills as they were when it was built.

<!-- Start Authentication [security] -->

## Authentication

The MCP server uses your Cloudinary API key and secret for authentication:

```json
{
  "env": {
    "CLOUDINARY_CLOUD_NAME": "demo",
    "CLOUDINARY_API_KEY": "123456789012345",
    "CLOUDINARY_API_SECRET": "abcdefghijklmnopqrstuvwxyz12"
  }
}
```

<!-- End Authentication [security] -->

## Available Tools

The MCP server exposes Cloudinary's Asset Management API as tools. Use your AI application to discover and invoke the available tools for uploading, managing, searching, transforming, and generating your media assets.

- **Assets**: upload, inspect, update, rename, and delete images, videos, and raw files
- **Tags and metadata**: tag assets, set contextual and structured metadata, and relate assets to each other
- **Search**: find assets by tags, folder, format, metadata, and dates, or by visual similarity
- **Folders**: create, move, and delete folders in the media library
- **Transformations**: create and remove derived versions: resize, crop, change format, apply effects
- **Image generation**: create an image from a text prompt, or edit and combine existing images with a prompt
- **Video generation (Beta)**: animate an image from your account into a short video with a prompt
- **Collections**: group assets into collections without moving them, and share a collection on a public page
- **Archives and usage**: package assets as ZIP or TGZ files, and check account usage

### Usage Examples

#### Example 1: Upload and Transform an Image

```yaml
1. Upload an image: "Upload https://example.com/photos/hero.jpg to Cloudinary as 'hero-image'"
2. Transform it: "Transform asset 'hero-image' with transformations 'c_fill,w_800,h_600/e_sharpen'"
3. Get details: "Show me details for asset with ID [asset-id]"
```

#### Example 2: Generate and Edit Images

```yaml
1. Generate an image: "Generate a product shot of a white sneaker on a pastel background and save it to my 'campaigns' folder"
2. Edit it: "Using [asset-id] as the reference, replace the background with a city street at night"
3. Check a long-running job: "What's the status of generation task [task-id]?"
```

#### Example 3: Generate a Video from an Image

```yaml
1. Pick the source image: "Find the image with public ID 'sneaker-hero'"
2. Start the job: "Turn asset [asset-id] into an 8-second 16:9 video of the camera slowly orbiting the sneaker"
3. Get the result: "Check video generation job [job-id] and give me the video URL when it's done"
```

#### Example 4: Search and Organize Assets

```yaml
1. Search for images: "Find all images with tag 'product' uploaded in the last 7 days"
2. Create folder: "Create a new folder called 'summer-2024-products'"
3. List assets: "Show me all video assets in the 'marketing' folder"
```

#### Example 5: Build and Share a Collection

```yaml
1. Create it: "Create a collection called 'Spring launch'"
2. Add assets: "Add all images tagged 'spring-2026' to the 'Spring launch' collection"
3. Share it: "Publish the 'Spring launch' collection and give me the public page link"
```

#### Example 6: Asset Management Workflow

```yaml
1. Upload files from your device: "Upload the new product photos from my device" (a file picker opens in the chat, and you pick the files there)
2. Add tags: "Update asset [asset-id] and add tags 'featured,homepage'"
3. Get usage stats: "Show my Cloudinary account usage statistics"
```

#### Example 7: Generate Archive

```yaml
1. Get transformation docs: "Show me the Cloudinary transformation reference"
2. Apply transformations: "Transform 'banner' asset with 'c_scale,w_1200/f_auto,q_auto'"
3. Create archive: "Generate a ZIP archive of all images with tag 'export-ready'"
```

## Custom Tools

This MCP server includes two powerful custom tools:

### `get-tx-reference`

Retrieves the complete Cloudinary transformation reference documentation.

**When to use:**

- Before creating or modifying transformations
- When user asks about image/video effects, resizing, cropping, filters

**Example:**

```sh
Use get-tx-reference to learn about available transformations
```

### `transform-asset`

Applies transformations to existing assets using Cloudinary's explicit API.

**Parameters:**

- `publicId` - The asset's public ID
- `transformations` - Transformation string (e.g., `c_fill,w_300,h_200`)
- `resourceType` - Type: `image`, `video`, or `raw` (default: `image`)
- `invalidate` - Invalidate CDN cache (default: `false`)

**Example:**

```sh
Transform asset "sample" with transformations "c_fill,w_500,h_500/e_sepia"
```

<!-- Start Progressive Discovery [dynamic-mode] -->
## Progressive Discovery

MCP servers with many tools can bloat LLM context windows, leading to increased token usage and tool confusion. Dynamic mode solves this by exposing only a small set of meta-tools that let agents progressively discover and invoke tools on demand.

To enable dynamic mode, pass the `--mode dynamic` flag when starting your server:

```jsonc
{
  "mcpServers": {
    "CloudinaryAssetMgmt": {
      "command": "npx",
      "args": ["@cloudinary/asset-management-mcp", "start", "--mode", "dynamic"],
      // ... other server arguments
    }
  }
}
```

In dynamic mode, the server registers only the following meta-tools instead of every individual tool:

- **`list_tools`**: Lists all available tools with their names and descriptions.
- **`describe_tool_input`**: Returns the input schema for one or more tools by name.
- **`execute_tool`**: Executes a tool by name with its arguments.
- **`list_scopes`**: Lists the scopes available on the server.

This approach significantly reduces the number of tokens sent to the LLM on each request, which is especially useful for servers with a large number of tools.

You can combine dynamic mode with scope and tool filters:

```jsonc
{
  "mcpServers": {
    "CloudinaryAssetMgmt": {
      "command": "npx",
      "args": ["@cloudinary/asset-management-mcp", "start", "--mode", "dynamic", "--scope", "admin"],
      // ... other server arguments
    }
  }
}
```
<!-- End Progressive Discovery [dynamic-mode] -->

# Development

## Building from Source

### Prerequisites

- Node.js v20 or higher
- npm, pnpm, bun, or yarn

### Build Steps

```bash
# Clone the repository
git clone https://github.com/cloudinary/asset-management-mcp.git
cd asset-management-mcp

# Install dependencies
npm install

# Build the project
npm run build

# Run locally
npm start
```

### Tests for the MCP Apps

The tests in `tests/unit` open the server in memory and check what it tells each kind of client, how it signs, and how a stored ZIP is deleted. They run from source, need one build first, and send no request:

```bash
npm run test:unit
```


The tests in `tests/apps` open the built asset gallery and asset details apps in a local fake chat host and drive it with [Playwright](https://playwright.dev). They use fixed mock assets, so they need no Cloudinary account, and no request leaves your machine: analytics events are caught in the page and never sent, and a file the upload picker posts to the Upload API is answered by a mock in the test host.

```bash
# Once: download the browser (skip if Playwright's Chromium is already installed)
npx playwright install chromium

# Builds the server first, then runs the tests against bin/
npm run test:apps
```

To look at the apps yourself, run `node tests/apps/host/server.mjs` and open `http://127.0.0.1:4518`. The header switches the tool (`get-asset-details` opens the details screen), the host's support for model context, analytics and the theme.

The layout snapshot test runs on macOS only, where its stored image was made; other systems skip it. After an intended layout change, update the image with `npm run test:apps -- --update-snapshots` and check it before you commit it.

### Project Structure

```ini
asset-management-mcp/
├── src/
│   ├── hooks/              # SDK hooks (manual)
│   │   ├── cloudinaryAuthHook.ts   # Auth & file:// handling
│   │   ├── customHeadersHook.ts    # Inject custom request headers
│   │   ├── responseHeadersHook.ts  # Collect response headers
│   │   ├── userAgentHook.ts        # Build User-Agent string
│   │   └── registration.ts         # Hook registration
│   ├── mcp-server/         # MCP server implementation
│   │   ├── server.ts             # Main server (auto-generated)
│   │   ├── server.extensions.ts  # Custom tools & app wiring (manual)
│   │   ├── tools/                # Generated tool wrappers
│   │   └── apps/                 # MCP UI Apps (manual)
│   │       ├── config.ts             # App registry & --mcp-apps parsing
│   │       ├── cli-flag.ts           # stricli flag definition
│   │       ├── extensions.ts         # Resource-template registration
│   │       ├── uri.ts                # App URI helpers / tool-name injection
│   │       ├── tool-hooks.ts         # Per-tool app hooks
│   │       ├── app-shared.ts         # Shared app utilities
│   │       ├── asset-gallery-app.ts  # List results gallery UI
│   │       ├── asset-details-app.ts  # Single-asset detail UI
│   │       ├── asset-upload-app.ts   # Upload UI and file picker
│   │       ├── upload-from-device.ts # Tool that opens the file picker
│   │       ├── picker.ts             # Where the file picker is listed, and what it answers
│   │       ├── upload-routes.ts      # How a local file is uploaded on each connection, and the text that says it
│   │       ├── local-file-guard.ts   # Refuses a path that upload-asset can't read
│   │       └── sign-upload.ts        # Signs the picker's uploads (local mode)
│   ├── funcs/              # API function implementations
│   └── models/             # Type definitions
├── tests/apps/             # Browser tests for the MCP Apps (manual)
├── tests/unit/             # Tests of the server side of the apps (manual)
├── .github/
│   └── workflows/          # CI/CD workflows
└── .speakeasy/             # Speakeasy configuration
```

## ChatGPT Plugin

The ChatGPT plugin package lives in `plugins/cloudinary`:

- `.codex-plugin/plugin.json`: listing text, starter prompts, review test cases and release notes
- `.mcp.json`: the hosted MCP server and its OAuth settings
- `assets/`: the plugin icon

The build also adds the Cloudinary skills named in `src/mcp-server/skills.json`. They are not kept in this repo: the script downloads the latest version from [cloudinary-devs/skills](https://github.com/cloudinary-devs/skills) on every build and prints the commit it used.

Build the ZIP to upload to the [ChatGPT plugin portal](https://platform.openai.com/plugins):

```bash
bash scripts/build-chatgpt-plugin.sh
```

The ZIP is written to `dist/cloudinary-chatgpt-plugin-<version>.zip`, where the version comes from `plugin.json`. Bump that version and its release notes before building a new submission.

## Contributions

While we value contributions to this MCP Server, most of the code is generated programmatically from the Cloudinary API spec. Any manual changes to generated files will be overwritten on the next generation — please direct your changes to the manual extension points below.

**What you can contribute:**

- Custom tools and server wiring in `src/mcp-server/server.extensions.ts`
- MCP UI Apps in `src/mcp-server/apps/` (gallery, details, upload, and new apps)
- SDK hooks in `src/hooks/` (auth, custom headers, response headers, user agent)
- Documentation improvements (this README, JSDoc on manual files)
- Bug reports and feature requests

**Generated files (do not edit):**

- `src/mcp-server/server.ts`
- `src/mcp-server/tools/*.ts`
- `src/funcs/*.ts`
- `src/models/*.ts`

When touching generated files is unavoidable, prefer updating the upstream spec or Speakeasy configuration in `.speakeasy/` so the change survives regeneration.

We look forward to hearing your feedback. Feel free to open a PR or issue with a proof of concept and we'll do our best to include it in a future release.

---

### MCP Server Created by [Speakeasy](https://www.speakeasy.com/?utm_source=asset-management-mcp&utm_campaign=mcp-typescript)

<!-- Placeholder for Future Speakeasy SDK Sections -->
