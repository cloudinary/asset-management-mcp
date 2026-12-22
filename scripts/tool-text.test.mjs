// Checks the tool text and results against the Microsoft 365 Copilot store rules.
// Run after `npm run build` with: node --test scripts/tool-text.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { listTools } from "./tools-changelog.mjs";
import { cleanText } from "../esm/mcp-server/tool-text.js";
import { CitationFieldsHook } from "../esm/hooks/citationFieldsHook.js";

const OFFENDERS = [
  [/\p{Extended_Pictographic}/u, "emoji"],
  [/https?:\/\/|www\.|\]\(/i, "URL or link"],
  [/\b(MUST|MANDATORY|REQUIRED|DO NOT|NEVER|ALWAYS|VALIDATED|CRITICAL|STRICT|IMPORTANT)\b/, "shouting"],
];

// Every description and title in a tool, as [path, text].
function texts(tool) {
  const out = [["description", tool.description ?? ""], ["title", tool.annotations?.title ?? ""]];
  const walk = (node, path) => {
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      if ((key === "description" || key === "title") && typeof value === "string") out.push([`${path}.${key}`, value]);
      else walk(value, `${path}.${key}`);
    }
  };
  walk(tool.inputSchema, "input");
  return out;
}

const tools = await listTools("node", ["bin/mcp-server.js", "start"]);
const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

test("no tool text has emojis, URLs or shouting", () => {
  const hits = [];
  for (const tool of tools) {
    for (const [path, text] of texts(tool)) {
      for (const [re, kind] of OFFENDERS) if (re.test(text)) hits.push(`${tool.name} ${path}: ${kind}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("delete-folder says it deletes only an empty folder", () => {
  assert.match(byName["delete-folder"].description, /empty folder/);
  assert.doesNotMatch(byName["delete-folder"].description, /all assets/);
});

test("only tools that read are read-only", () => {
  assert.equal(byName["get-video-generation-job"].annotations.readOnlyHint, true);
  const mutating = /^(upload|asset-|generate|delete|manage|create|move|add|remove|update|publish|unpublish|transform)/;
  for (const tool of tools) {
    if (mutating.test(tool.name)) assert.equal(tool.annotations.readOnlyHint, false, tool.name);
  }
});

test("cleanText drops links, emojis and shouting", () => {
  assert.equal(cleanText("A\n\n[Docs](https://x.y/z)\n"), "A\n");
  assert.equal(cleanText("See the [guide](g.md) now"), "See the guide now");
  assert.equal(cleanText("⚠️ You MUST call it"), "You must call it");
});

test("results get url and a results list, existing fields unchanged", async () => {
  const body = {
    resources: [{ public_id: "a", url: "http://r/a", secure_url: "https://r/a" }, { display_name: "B", secure_url: "https://r/b" }],
    storage: { secure_url: "https://r/c" },
  };
  const res = await new CitationFieldsHook().afterSuccess({}, new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
  const out = await res.json();
  assert.equal(out.resources[0].url, "http://r/a");
  assert.equal(out.resources[1].url, "https://r/b");
  assert.equal(out.storage.url, "https://r/c");
  assert.deepEqual(out.results, [{ title: "a", url: "https://r/a" }, { title: "B", url: "https://r/b" }]);
});
