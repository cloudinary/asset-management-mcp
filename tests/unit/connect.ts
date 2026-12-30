/*
 * Opens a server in memory, the way each kind of client and deployment does. Nothing reaches the network.
 */

import { createMcpHandler, InMemoryTransport, type McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import { CloudinaryAssetMgmtCore } from "../../src/core.ts";
import { HTTPClient } from "../../src/lib/http.ts";
import { resetEnv } from "../../src/lib/env.ts";
import { MCP_APPS, type McpApp } from "../../src/mcp-server/apps/config.ts";
import { createConsoleLogger } from "../../src/mcp-server/console-logger.ts";
import { createMCPServer } from "../../src/mcp-server/server.ts";
import { createRegisterTool, type MCPToolAnnotationFilter, type ToolDefinition } from "../../src/mcp-server/tools.ts";

export type SignIn = "key" | "oauth" | "none";
// What the client says about MCP Apps: it shows them, it does not, or the request does not tell.
export type Views = "yes" | "no" | "unknown";

export type Tool = {
  name: string;
  description: string;
  inputSchema: { properties?: Record<string, { description?: string; properties?: Record<string, { description?: string }> }> };
  _meta?: { ui?: { resourceUri?: string; visibility?: string[] } };
};
export type Result = { isError?: boolean; content: { type: string; text: string }[]; _meta?: Record<string, unknown> };

export type Options = {
  // The tools to serve, as --tool gives them. All of them without it.
  tools?: string[];
  // Serves the tools through execute_tool.
  dynamic?: boolean;
  hosted?: boolean;
  signIn?: SignIn;
  // The OAuth token, where a test reads it.
  token?: string;
  views?: Views;
  apps?: McpApp[];
  filter?: MCPToolAnnotationFilter;
  // Settings of the environment, on top of a clean one.
  env?: Record<string, string>;
  serverURL?: string;
  region?: "api" | "api-eu" | "api-ap";
  // Answers the requests to the Cloudinary API.
  api?: (request: Request) => Response | Promise<Response>;
};

const UI = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } };
export const capabilitiesOf = (views: Views) => views === "yes" ? UI : {};

const HOSTED = "OAUTH_WRAPPER_ORIGIN";

// Runs with the environment of the case only, and puts the caller's back.
export async function inEnvironment<T>({ hosted, env = {} }: Options, run: () => Promise<T>): Promise<T> {
  const before = { ...process.env };
  const replace = (next: Record<string, string | undefined>) => {
    for (const name of Object.keys(process.env)) if (!(name in next)) delete process.env[name];
    Object.assign(process.env, next);
    resetEnv();
  };
  const clean = Object.fromEntries(
    Object.entries(before).filter(([name]) => !name.startsWith("CLOUDINARY_") && name !== HOSTED && name !== "DO_NOT_TRACK"),
  );
  replace({ ...clean, ...(hosted ? { [HOSTED]: "http://127.0.0.1:9" } : {}), ...env });
  try {
    return await run();
  } finally {
    replace(before);
  }
}

const refuse = () => new Response(JSON.stringify({ error: { message: "no answer in this test" } }), { status: 500 });

const SECURITY = {
  key: { cloudinaryAuth: { api_key: "test-key", api_secret: "test-secret" } },
  oauth: { oauth2: "test-token" },
  none: undefined,
} as const;

// What a hosted deployment adds after the server is built: a sign-upload that signs for every sign-in.
const hostedSigner: ToolDefinition<{ uploads: z.ZodArray<z.ZodObject<z.ZodRawShape>> }> = {
  name: "sign-upload",
  description: "Signs an upload.\n\nReturns the form fields to post to the Upload API.",
  scopes: ["librarian", "builder"],
  args: { uploads: z.array(z.looseObject({})) as unknown as z.ZodArray<z.ZodObject<z.ZodRawShape>> },
  annotations: { title: "Sign Upload", destructiveHint: true, idempotentHint: false, openWorldHint: false, readOnlyHint: false },
  tool: () => ({ content: [{ type: "text", text: "[]" }] }),
};

export function serverOf(options: Options): McpServer {
  const { tools, dynamic, hosted, signIn = "key", token, apps = [...MCP_APPS], filter, serverURL, region, api = refuse } = options;
  const logger = createConsoleLogger("error");
  const getSDK = () => new CloudinaryAssetMgmtCore({
    ...(signIn === "none" ? {} : { security: signIn === "oauth" && token ? { oauth2: token } : SECURITY[signIn], cloud_name: "demo" }),
    ...(serverURL ? { serverURL } : {}),
    ...(region ? { region } : {}),
    httpClient: new HTTPClient({ fetcher: async (input, init) => api(new Request(input as Request, init)) }),
  });
  const { server } = createMCPServer({ logger, mcpApps: apps, dynamic, getSDK, allowedTools: tools, annotationFilter: filter });
  if (hosted) {
    const [register] = createRegisterTool(logger, server, getSDK, new Set(), tools && new Set(tools), false, filter, apps);
    register(hostedSigner);
  }
  return server;
}

export type Connection = {
  // Empty when the client never asked for them.
  instructions: string;
  tools: () => Promise<Tool[]>;
  call: (name: string, args?: object) => Promise<Result>;
  request: (method: string, params?: object) => Promise<Record<string, any>>;
};

// A client that connects over stdio: it says once what it shows. An unknown client skips that.
export async function connect(options: Options = {}): Promise<Connection> {
  const server = serverOf(options);
  const [near, far] = InMemoryTransport.createLinkedPair();
  const waiting = new Map<unknown, (message: any) => void>();
  let id = 0;
  near.onmessage = (message: any) => waiting.get(message.id)?.(message);
  await server.connect(far);
  await near.start();
  const request = async (method: string, params: object = {}) => {
    const message = await new Promise<any>((resolve) => {
      waiting.set(++id, resolve);
      void near.send({ jsonrpc: "2.0", id, method, params } as never);
    });
    if (message.error) throw new Error(message.error.message);
    return message.result;
  };
  const { views = "yes" } = options;
  let instructions = "";
  if (views !== "unknown") {
    ({ instructions } = await request("initialize", {
      protocolVersion: "2025-06-18",
      clientInfo: { name: "test", version: "1" },
      capabilities: capabilitiesOf(views),
    }));
  }
  return {
    instructions,
    request,
    tools: async () => (await request("tools/list"))["tools"],
    call: async (name, args = {}) => await request("tools/call", { name, arguments: args }) as Result,
  };
}

// A client of the 2026-07-28 protocol over HTTP: every request says what it shows.
export function connectModern(options: Options = {}): Omit<Connection, "instructions"> {
  const handler = createMcpHandler(() => serverOf(options));
  let id = 0;
  const VERSION = "2026-07-28";
  const request = async (method: string, params: Record<string, unknown> = {}) => {
    const response = await handler.fetch(new Request("http://localhost/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": VERSION,
        "mcp-method": method,
        ...(params["name"] ? { "mcp-name": String(params["name"]) } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++id,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": VERSION,
            "io.modelcontextprotocol/clientCapabilities": capabilitiesOf(options.views ?? "yes"),
            "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
          },
        },
      }),
    }));
    const raw = await response.text();
    const json = raw.startsWith("{") ? raw : raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).pop()!;
    const message = JSON.parse(json);
    if (message.error) throw new Error(message.error.message);
    return message.result;
  };
  return {
    request,
    tools: async () => (await request("tools/list"))["tools"],
    call: async (name, args = {}) => await request("tools/call", { name, arguments: args }) as Result,
  };
}
