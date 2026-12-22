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
import { registerAppResources } from "./apps/extensions.js";
import { attachSkills, loadBundledSkills } from "./skills.js";

const TX_RULES_URL = "https://cloudinary.com/documentation/cloudinary_transformation_rules.md";

export function registerMCPExtensions(
  register: Register,
  mcpApps: McpApp[] = [],
  server?: McpServer,
): void {
  registerAppResources(register, new Set(mcpApps));

  // Serve the Cloudinary skills
  if (server) {
    attachSkills(server, loadBundledSkills);
  }

  // Get transformation reference tool
  register.tool({
    name: "get-tx-reference",
    description: "Get the Cloudinary transformation syntax reference. Call it once per conversation before the first transform-asset call. It is not needed for uploading, listing or organizing assets.",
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
    description: "Create a transformed version of an existing asset (resize, crop, convert format or apply effects) and return its delivery URL. Call get-tx-reference first for the valid transformation syntax, use only the parameters it documents, and include a crop mode when setting width or height.",
    scopes: ["librarian", "builder"],
    args: {
      publicId: z.string().describe("The public ID of the existing asset to transform"),
      transformations: z.string().describe("Transformation string in the syntax from get-tx-reference: commas between parameters within a component, slashes between components. Examples: 'c_fill,w_300,h_200', 'e_sepia/a_90' or 'f_auto/q_auto'."),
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

