// Unit tests for the skill front matter rewrite. Run with: node --test scripts/skills.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeFrontmatter } from "../src/mcp-server/skills.ts";

const skill = (metadata) =>
  `---\nname: demo\ndescription: Demo skill with true and 42 in the text\nlicense: MIT\nmetadata:\n${metadata}---\n\n# Demo\n\nmetadata:\n  plugin: true\n`;

test("quotes boolean and number metadata values", () => {
  const out = normalizeFrontmatter(skill("  author: cloudinary\n  plugin: true\n  order: 3\n"));
  assert.match(out, /\n  plugin: 'true'\n/);
  assert.match(out, /\n  order: '3'\n/);
  assert.match(out, /\n  author: cloudinary\n/);
});

test("leaves string and quoted values unchanged", () => {
  const input = skill("  author: cloudinary\n  version: '1.2.2'\n  note: \"true\"\n");
  assert.equal(normalizeFrontmatter(input), input);
});

test("changes nothing outside the metadata block", () => {
  const out = normalizeFrontmatter(skill("  plugin: true\n"));
  assert.match(out, /description: Demo skill with true and 42 in the text\n/);
  assert.ok(out.endsWith("# Demo\n\nmetadata:\n  plugin: true\n"));
});

test("stops at the next top-level key", () => {
  const input = "---\nname: demo\nmetadata:\n  plugin: true\nflag: true\n---\nbody\n";
  assert.equal(
    normalizeFrontmatter(input),
    "---\nname: demo\nmetadata:\n  plugin: 'true'\nflag: true\n---\nbody\n",
  );
});

test("returns text without front matter as is", () => {
  assert.equal(normalizeFrontmatter("# No front matter\nplugin: true\n"), "# No front matter\nplugin: true\n");
});
