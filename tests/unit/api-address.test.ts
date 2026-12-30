import { describe, expect, test } from "bun:test";
import { connect, inEnvironment, type Options } from "./connect.ts";

const OWN = { serverURL: "http://127.0.0.1:8080/cloudinary/" };
const EUROPE = { region: "api-eu" } as const;
const ANALYTICS = "https://analytics-api.cloudinary.com";
const PRODUCTION = ["https://api.cloudinary.com", "https://api-eu.cloudinary.com", "https://api-ap.cloudinary.com"];
const UPLOAD_PAGE = "ui://cloudinary/asset-upload/upload-from-device.html";
const GALLERY_PAGE = "ui://cloudinary/asset-gallery/list-images.html";

async function signed(options: Options) {
  return inEnvironment(options, async () => {
    const result = await (await connect(options)).call("sign-upload", { uploads: [{ filename_override: "red-sneaker.png" }] });
    return JSON.parse(result.content[0]!.text).uploads[0];
  });
}

async function page(uri: string, options: Options) {
  return inEnvironment(options, async () => {
    const { contents: [content] } = await (await connect(options)).request("resources/read", { uri });
    return { html: content.text as string, csp: content._meta.ui.csp as { connectDomains?: string[]; resourceDomains: string[] } };
  });
}

describe("sign-upload names the address to upload to", () => {
  test("the production API", async () => {
    expect(await signed({})).toMatchObject({ base_url: "https://api.cloudinary.com", host: "api.cloudinary.com" });
  });

  test("the European API", async () => {
    expect(await signed(EUROPE)).toMatchObject({ base_url: "https://api-eu.cloudinary.com", host: "api-eu.cloudinary.com" });
  });

  test("another address, with its scheme, port and path", async () => {
    expect(await signed(OWN)).toMatchObject({ base_url: "http://127.0.0.1:8080/cloudinary", host: "127.0.0.1:8080" });
  });
});

describe("the pages", () => {
  test("may upload to the production API and to the configured one, nowhere else", async () => {
    expect((await page(UPLOAD_PAGE, {})).csp.connectDomains).toEqual([ANALYTICS, ...PRODUCTION]);
    expect((await page(UPLOAD_PAGE, EUROPE)).csp.connectDomains).toEqual([ANALYTICS, ...PRODUCTION]);
    expect((await page(UPLOAD_PAGE, OWN)).csp.connectDomains).toEqual([...PRODUCTION, "http://127.0.0.1:8080"]);
  });

  test("send no analytics and know no Console on another API", async () => {
    for (const uri of [UPLOAD_PAGE, GALLERY_PAGE]) {
      const own = await page(uri, OWN), production = await page(uri, {});
      expect(own.html).toContain('window.__MCP_TELEMETRY__={"enabled":false}');
      expect(own.html).toContain('window.__MCP_API_ORIGIN__="http://127.0.0.1:8080"');
      expect(production.html).toContain('window.__MCP_TELEMETRY__={"enabled":true');
      expect(production.html).not.toContain("window.__MCP_API_ORIGIN__=");
    }
    expect((await page(GALLERY_PAGE, OWN)).csp.connectDomains).toBeUndefined();
  });
});
