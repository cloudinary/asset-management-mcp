import { describe, expect, test } from "bun:test";
import { connect, inEnvironment, type Options, type Tool } from "./connect.ts";

const list = (options: Options) => inEnvironment(options, async () => await (await connect(options)).tools());
const visibility = (tools: Tool[], name: string) => tools.find((tool) => tool.name === name)?._meta?.ui?.visibility;

describe("who may call a tool", () => {
  test("a tool that no app calls is for the model only", async () => {
    const tools = await list({});
    expect(visibility(tools, "delete-asset")).toEqual(["model"]);
    expect(visibility(tools, "upload-asset")).toEqual(["model"]);
    expect(visibility(tools, "search-assets")).toBeUndefined();
  });

  test("on a local server sign-upload is for the picker only", async () => {
    expect(visibility(await list({}), "sign-upload")).toEqual(["app"]);
    expect(visibility(await list({ views: "no" }), "sign-upload")).toBeUndefined();
    expect((await list({ views: "no" })).map((tool) => tool.name)).not.toContain("sign-upload");
  });

  test("on a hosted server it is for the model and for the picker", async () => {
    const hosted = { hosted: true, signIn: "oauth" } as const;
    expect(visibility(await list(hosted), "sign-upload")).toBeUndefined();
    expect((await list({ ...hosted, views: "no" })).map((tool) => tool.name)).toContain("sign-upload");
    // Without the upload app only the model calls it.
    expect(visibility(await list({ ...hosted, apps: ["asset-gallery"] }), "sign-upload")).toEqual(["model"]);
  });

  test("a client without views can call it on a hosted server", () => inEnvironment({ hosted: true }, async () => {
    const { call } = await connect({ hosted: true, signIn: "oauth", views: "no" });
    expect((await call("sign-upload", { uploads: [{ public_id: "walnut-chair" }] })).isError ?? false).toBe(false);
  }));

  test("in dynamic mode a hosted server still lists it, and the texts say to call it directly", () => inEnvironment({ hosted: true }, async () => {
    const { call, tools, instructions } = await connect({ hosted: true, signIn: "oauth", dynamic: true });
    expect((await tools()).map((tool) => tool.name)).toContain("sign-upload");
    expect((await call("sign-upload", { uploads: [{ public_id: "walnut-chair" }] })).isError ?? false).toBe(false);
    expect(instructions).toContain("use sign-upload, if you can post files yourself (call it directly, not through execute_tool)");
  }));

  test("on a hosted server the picker's answer carries the cloud name of the sign-in, for its view", () => inEnvironment({ hosted: true }, async () => {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = `${part({ alg: "none" })}.${part({ ext: { cloud_name: "example-shop" } })}.signature`;
    const { call } = await connect({ hosted: true, signIn: "oauth", token });
    const result = await call("upload-from-device");
    expect(result.content[0]!.text).toContain("A file picker is now open");
    expect(result._meta?.["cloudinary/cloudName"]).toBe("example-shop");
  }));

  test("in dynamic mode the picker and the apps' own tools are not among the tools", () => inEnvironment({}, async () => {
    const { call } = await connect({ dynamic: true });
    const names = (JSON.parse((await call("list_tools")).content[0]!.text) as { name: string }[]).map((tool) => tool.name);
    expect(names).toContain("upload-asset");
    for (const name of ["upload-from-device", "sign-upload", "get-signed-thumbnails", "get-archive-download"]) {
      expect(names).not.toContain(name);
      const result = await call("execute_tool", { name, arguments: {} });
      expect(result.isError, name).toBe(true);
      expect(result.content[0]!.text).toContain("Unknown tool");
    }
  }));
});

describe("the reply guidance", () => {
  const VIEW = "one sentence is the whole reply: no table, list, links, images or details";
  const described = async (options: Options) => new Map((await list(options)).map((tool) => [tool.name, tool.description]));

  test("names a view only to a client that may show one", async () => {
    for (const [views, shown] of [["yes", true], ["unknown", true], ["no", false]] as const) {
      const descriptions = await described({ views });
      for (const name of ["list-images", "search-assets", "get-asset-details", "upload-asset"]) {
        expect(descriptions.get(name)!.includes(VIEW), `${name}, views: ${views}`).toBe(shown);
        expect(descriptions.get(name)!, name).toContain("question that offers a next step");
      }
    }
  });

  test("makes no offer in the middle of a larger task", async () => {
    const descriptions = await described({});
    for (const name of ["list-images", "upload-asset", "generate-image", "transform-asset"]) {
      expect(descriptions.get(name)!, name).toContain("Make no offer in the middle of a larger task");
    }
    const { instructions } = await inEnvironment({}, () => connect({}));
    expect(instructions).toContain("Make no offer in the middle of a larger task");
  });
});
