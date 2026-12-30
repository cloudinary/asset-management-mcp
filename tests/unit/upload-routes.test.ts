import { describe, expect, test } from "bun:test";
import { connect, type Connection, connectModern, inEnvironment, type Options, type Result, type SignIn, type Tool, type Views } from "./connect.ts";

// Every kind of server, sign-in, client and tool list: each text about a local file names only what works there.

const UPLOAD = "upload-asset", PICKER = "upload-from-device", SIGN = "sign-upload";
const PHOTO = "/Users/maya/walnut chair.png";

type Route = "path" | "picker" | "sign" | "link";

// The tools a layout serves, and how.
type Layout = { name: string; upload: boolean; sign: boolean; picker: boolean } & Pick<Options, "tools" | "dynamic" | "filter">;
const LAYOUTS: Layout[] = [
  { name: "listed", upload: true, sign: true, picker: true },
  { name: "through execute_tool", dynamic: true, upload: true, sign: true, picker: false },
  { name: "without sign-upload", tools: [UPLOAD, PICKER], upload: true, sign: false, picker: true },
  { name: "without upload-asset", tools: [PICKER, SIGN], upload: false, sign: true, picker: true },
  { name: "the picker alone", tools: [PICKER], upload: false, sign: false, picker: true },
  { name: "read only", filter: { readOnlyHint: true }, upload: false, sign: false, picker: false },
];

const SERVERS: { hosted: boolean; signIn: SignIn }[] = [
  { hosted: false, signIn: "key" },
  { hosted: false, signIn: "oauth" },
  { hosted: false, signIn: "none" },
  { hosted: true, signIn: "key" },
  { hosted: true, signIn: "oauth" },
];

// What works in a case, from what the user would see.
function working(layout: Layout, { hosted, signIn }: typeof SERVERS[number], views: Views): Set<Route> {
  const found = new Set<Route>();
  if (!hosted && signIn === "none") return found;
  const signs = layout.sign && (hosted || signIn === "key");
  if (layout.upload) found.add("link");
  if (layout.upload && !hosted && signIn === "key") found.add("path");
  // On a local server sign-upload is the picker's own helper.
  if (signs && hosted) found.add("sign");
  if (signs && layout.picker && views !== "no") found.add("picker");
  return found;
}

// The routes a text sends the model to.
function named(text: string): Set<Route> {
  const advice = text
    // A warning against the picker is no route, and neither is the name of the described tool.
    .replace(/[^.]*don't call upload-from-device[^.]*\./g, "")
    .replace(/"name":"[^"]*"/g, "");
  const found = new Set<Route>();
  if (/file:\/\/|local file path/i.test(advice)) found.add("path");
  if (advice.includes(PICKER)) found.add("picker");
  if (advice.includes(SIGN)) found.add("sign");
  if (/\bfor (its|a) public link|public link/.test(advice)) found.add("link");
  return found;
}

const textOf = (result: Result) => result.content.map((c) => c.text).join("\n");
const fileField = (tool: Tool | undefined) => tool?.inputSchema.properties?.["upload_request"]?.properties?.["file"]?.description ?? "";
const run = (connection: Pick<Connection, "call">, layout: Layout, name: string, args: object) =>
  layout.dynamic ? connection.call("execute_tool", { name, arguments: args }) : connection.call(name, args);

// Every text of a connection that tells the model how to upload a local file, by where it is.
async function uploadTexts(connection: Connection, layout: Layout): Promise<Record<string, string>> {
  const texts: Record<string, string> = {};
  const uploading = connection.instructions.split("\n").find((line) => line.startsWith("- Uploading"));
  if (connection.instructions) texts["instructions"] = uploading ?? "";
  const tools = await connection.tools();
  for (const name of [UPLOAD, PICKER, SIGN]) {
    const tool = tools.find((t) => t.name === name);
    // The model does not see the local sign-upload.
    if (tool && String(tool._meta?.ui?.visibility) !== "app") texts[`${name} description`] = tool.description;
  }
  if (tools.some((t) => t.name === UPLOAD)) texts["file field"] = fileField(tools.find((t) => t.name === UPLOAD));
  if (layout.dynamic) {
    texts["list_tools"] = textOf(await connection.call("list_tools", { search_terms: ["upload"] }));
    texts["describe_tool_input"] = textOf(await connection.call("describe_tool_input", { tool_names: [UPLOAD] }));
  }
  return texts;
}

for (const server of SERVERS) {
  const { hosted, signIn } = server;
  describe(`${hosted ? "hosted" : "local"} server, ${signIn}`, () => {
    for (const layout of LAYOUTS) {
      for (const views of ["yes", "no", "unknown"] as Views[]) {
        const options: Options = { tools: layout.tools, dynamic: layout.dynamic, filter: layout.filter, hosted, signIn, views };
        const works = working(layout, server, views);
        const label = `${layout.name}, views: ${views}`;

        test(`${label}: every text names only what works`, () => inEnvironment(options, async () => {
          for (const [where, text] of Object.entries(await uploadTexts(await connect(options), layout))) {
            for (const route of named(text)) expect({ where, route, works: works.has(route), text }).toMatchObject({ works: true });
          }
        }));

        test(`${label}: the instructions name a way, or say there is none`, () => inEnvironment(options, async () => {
          const { instructions } = await connect(options);
          if (!instructions) return;
          const uploading = instructions.split("\n").find((line) => line.startsWith("- Uploading"))!;
          if (works.size > 0) expect(named(uploading).size, uploading).toBeGreaterThan(0);
          else expect(uploading).toMatch(/can't upload|no way to upload/);
        }));

        test(`${label}: the picker is listed only where it works`, () => inEnvironment(options, async () => {
          const names = (await (await connect(options)).tools()).map((t) => t.name);
          expect(names.includes(PICKER)).toBe(works.has("picker"));
        }));

        if (!layout.picker) continue;
        test(`${label}: the picker's answer names only what works`, () => inEnvironment(options, async () => {
          const result = await run(await connect(options), layout, PICKER, {});
          const text = textOf(result);
          if (works.has("picker")) expect(result.isError ?? false).toBe(false);
          else expect(result.isError ?? false).toBe(views !== "no");
          for (const route of named(text)) expect({ route, works: works.has(route), text }).toMatchObject({ works: true });
        }));

        if (!layout.upload || works.has("path")) continue;
        test(`${label}: a local path is refused before anything is sent, with what works instead`, () => inEnvironment(options, async () => {
          let sent = 0;
          const connection = await connect({ ...options, api: () => { sent++; return new Response("{}"); } });
          const result = await run(connection, layout, UPLOAD, { resource_type: "image", upload_request: { file: `file://${PHOTO}` } });
          expect(result.isError).toBe(true);
          expect(sent).toBe(0);
          const text = textOf(result);
          for (const route of named(text)) expect({ route, works: works.has(route), text }).toMatchObject({ works: true });
          if (works.size > 0) expect(named(text).size, text).toBeGreaterThan(0);
        }));
      }
    }
  });
}

describe("a client that says what it shows on every request", () => {
  for (const views of ["yes", "no"] as Views[]) {
    test(`views: ${views}`, () => {
      const options: Options = { views, hosted: true, signIn: "oauth" };
      return inEnvironment(options, async () => {
        const client = connectModern(options);
        const { instructions } = await client.request("server/discover");
        const uploading = (instructions as string).split("\n").find((line) => line.startsWith("- Uploading"))!;
        expect(named(uploading).has("picker")).toBe(views === "yes");
        expect(named(uploading).has("sign")).toBe(true);
        const names = (await client.tools()).map((t) => t.name);
        expect(names.includes(PICKER)).toBe(views === "yes");
      });
    });
  }
});

describe("the instructions", () => {
  const WARNING = "don't call upload-from-device";
  const instructionsOf = (options: Options) => inEnvironment(options, async () => (await connect(options)).instructions);

  test("warn a client without views only where the picker may still be listed", async () => {
    expect(await instructionsOf({ views: "no" })).toContain(WARNING);
    expect(await instructionsOf({ views: "no", hosted: true, signIn: "oauth" })).toContain(WARNING);
    for (const options of [{ signIn: "oauth" }, { signIn: "none" }, { tools: [UPLOAD, PICKER] }, { dynamic: true }, { apps: [] }] as Options[]) {
      expect(await instructionsOf({ ...options, views: "no" })).not.toContain(WARNING);
    }
    expect(await instructionsOf({ views: "yes" })).not.toContain(WARNING);
  });

  test("say that an OAuth sign-in without a cloud name can't upload yet", async () => {
    const text = await instructionsOf({ signIn: "none", env: { CLOUDINARY_OAUTH2: "test-token" } });
    expect(text).toContain("This server can't upload yet: it has no cloud name. Tell the user to add it to its settings.");
  });
});
