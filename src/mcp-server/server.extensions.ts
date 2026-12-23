/*
 * Custom MCP server extensions
 */

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { Register } from "./extensions.js";
import { formatResult } from "./tools.js";
import { assetsExplicitAsset } from "../funcs/assetsExplicitAsset.js";
import { ResourceType$zodSchema } from "../models/resourcetype.js";
import type { McpApp } from "./apps/config.js";
import { attachAppOnlyGuard } from "./apps/app-only-guard.js";
import {
  ARCHIVE_DOWNLOAD_TOOL,
  tool$getArchiveDownload,
} from "./apps/archive-download.js";
import { appToolNames, registerAppResources } from "./apps/extensions.js";
import { attachAppShownHint } from "./apps/ui-hint.js";
import { attachReplyGuidance } from "./apps/next-steps.js";
import {
  SIGNED_THUMBNAILS_TOOL,
  tool$getSignedThumbnails,
} from "./apps/signed-thumbnails.js";
import { SIGN_UPLOAD_TOOL, tool$signUpload } from "./apps/sign-upload.js";
import { attachLocalFileGuard } from "./apps/local-file-guard.js";
import {
  tool$uploadFromComputer,
  UPLOAD_FROM_COMPUTER_TOOL,
} from "./apps/upload-from-computer.js";
import { attachInstructions, buildInstructions } from "./server-info.js";
import { isRemoteMCP } from "../hooks/runtimeMode.js";
import { attachSkills, loadBundledSkills } from "./skills.js";

const TX_RULES_URL = "https://cloudinary.com/documentation/cloudinary_transformation_rules.md";

export function registerMCPExtensions(
  register: Register,
  mcpApps: McpApp[] = [],
  server?: McpServer,
): void {
  const enabledApps = new Set(mcpApps);
  registerAppResources(register, enabledApps);

  // App-only tool for the gallery's thumbnails and the preview of the details
  // screen and of the upload screen's result. Local mode only: a hosted server
  // signs in with OAuth and has no API secret to sign with.
  const appsThatSign = enabledApps.has("asset-gallery") ||
    enabledApps.has("asset-details") || enabledApps.has("asset-upload");
  if (appsThatSign && !isRemoteMCP()) {
    register.tool(tool$getSignedThumbnails);
  }

  // App-only tool behind the gallery's Download button for several assets.
  // Registered in both modes: with an API secret it signs a download link
  // that stores nothing, without one it stores the ZIP and checks that the
  // account delivers it.
  if (enabledApps.has("asset-gallery")) {
    register.tool(tool$getArchiveDownload);
  }

  // Model-visible tool that opens the upload app as a file picker, for a file
  // on the user's computer. Registered in both modes, so the assistant has
  // one way to do it everywhere.
  if (enabledApps.has("asset-upload")) {
    register.tool(tool$uploadFromComputer);
  }

  // App-only tool that signs the picker's uploads, which go straight from
  // the app to the Upload API. Local mode only: it signs with the API secret
  // on this machine. A hosted deployment adds its own sign-upload with the
  // same input; its result differs a little (see sign-upload.ts).
  if (enabledApps.has("asset-upload") && !isRemoteMCP()) {
    register.tool(tool$signUpload);
  }

  if (server) {
    // A client that shows no app gets no app-only tool: there the model
    // would be the one to call it.
    attachAppOnlyGuard(
      server,
      new Set([SIGNED_THUMBNAILS_TOOL, ARCHIVE_DOWNLOAD_TOOL, SIGN_UPLOAD_TOOL]),
    );

    // Tell the model when an app already shows a tool result to the user.
    // The tools whose result really opens in a view: their app is on and the
    // server lists them. --tool or the scopes can leave one out, and dynamic
    // mode lists none (toolInputSchemaJson is undefined for those).
    const viewTools = new Set(
      [...appToolNames(enabledApps)].filter((name) =>
        server.toolInputSchemaJson(name) !== undefined
      ),
    );
    attachAppShownHint(server, viewTools);

    // Ask for one inviting sentence with a next step after a result.
    attachReplyGuidance(server, viewTools);

    // A file on the user's computer goes through upload-from-computer
    // whenever the server lists it. register.tool leaves it out when --tool,
    // the scopes or --tool-annotations exclude it, and in dynamic mode, so
    // ask the server: toolInputSchemaJson is undefined for a tool it does
    // not list (tests/apps/local-files.spec.ts covers --tool and dynamic).
    const pickerListed =
      server.toolInputSchemaJson(UPLOAD_FROM_COMPUTER_TOOL) !== undefined;
    attachInstructions(
      server,
      buildInstructions({ uploadFromComputer: pickerListed, viewTools }),
    );
    if (pickerListed) {
      attachLocalFileGuard(server);
    }

    // Serve the Cloudinary skills
    attachSkills(server, loadBundledSkills);
  }

  // Get transformation reference tool
  register.tool({
    name: "get-tx-reference",
    description: "Get Cloudinary transformation rules documentation from official docs\n\n🚨 WHEN TO USE:\n- MANDATORY before creating, modifying, or discussing Cloudinary transformations\n- REQUIRED when user asks for image/video effects, resizing, cropping, filters, etc.\n- NOT needed for simple asset management (upload, list, delete, etc.)\n- ⚠️ CALL ONLY ONCE per session - documentation doesn't change, reuse the knowledge\n\n🚨 STRICT REQUIREMENTS (when transformations are involved):\n- MUST call this tool BEFORE any transformation-related task (but only once)\n- MUST read and understand the returned documentation\n- DO NOT attempt transformations without consulting this reference\n- DO NOT make up transformation parameters\n- DO NOT guess syntax - only use documented parameters\n- DO NOT call this tool multiple times - the docs are static, remember them\n\nThis tool returns the complete, authoritative Cloudinary transformation reference that contains all valid parameters, syntax rules, and best practices.",
    scopes: ["librarian", "builder"],
    annotations: {
      title: "Get Cloudinary Transformation Reference",
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
      readOnlyHint: true,
    },
    tool: async (_client, ctx) => {
      try {
        const response = await fetch(TX_RULES_URL, { signal: ctx.signal });

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        const content = await response.text();

        return {
          content: [
            {
              type: "text",
              text: `# Cloudinary Transformation Rules Documentation\n\n${content}`
            }
          ]
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error fetching transformation rules documentation: ${error instanceof Error ? error.message : 'Unknown error'}\n\nYou can view the documentation directly at: ${TX_RULES_URL}`
            }
          ],
          isError: true
        };
      }
    }
  });

  // Transform asset tool using explicit API with eager transformations
  register.tool({
    name: "transform-asset",
    description: "Generate derived transformations for existing assets using Cloudinary's explicit API with eager transformations\n\n⚠️ CRITICAL PREREQUISITES:\n1. MUST call get-tx-reference tool first\n2. MUST validate transformation syntax against official docs\n3. MUST use only documented parameters from the reference\n4. MUST follow proper URL component structure (slashes between components, commas within)\n\n📋 VALIDATION CHECKLIST:\n- ✅ Called get-tx-reference tool\n- ✅ Verified all parameters exist in official docs\n- ✅ Used correct syntax (e.g., f_auto/q_auto not f_auto,q_auto)\n- ✅ Applied proper component chaining rules\n- ✅ Included crop mode when using width/height\n\nThis tool creates actual derived assets on Cloudinary using the explicit API.",
    scopes: ["librarian", "builder"],
    args: {
      publicId: z.string().describe("The public ID of the existing asset to transform"),
      transformations: z.string().describe("VALIDATED transformation string using ONLY parameters from get-tx-reference docs. Examples: 'c_fill,w_300,h_200' or 'e_sepia/a_90'. MUST follow component rules: commas within components, slashes between components."),
      resourceType: ResourceType$zodSchema.optional().default("image").describe("The resource type of the asset"),
      invalidate: z.boolean().optional().default(false).describe("Whether to invalidate cached versions"),
    },
    annotations: {
      title: "Transform Cloudinary Asset",
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
      readOnlyHint: false,
    },
    tool: async (client, args, ctx) => {
      try {
        const [result] = await assetsExplicitAsset(client, args.resourceType, {
          public_id: args.publicId,
          type: "upload",
          eager: args.transformations,
          invalidate: args.invalidate,
        }, { fetchOptions: { signal: ctx.signal } }).$inspect();

        if (!result.ok) {
          return {
            content: [{ type: "text", text: result.error.message }],
            isError: true,
          };
        }

        return formatResult(result.value);
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error transforming asset: ${error instanceof Error ? error.message : 'Unknown error'}`
            }
          ],
          isError: true
        };
      }
    }
  });
}

