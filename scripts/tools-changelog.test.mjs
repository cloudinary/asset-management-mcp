// Unit tests for tools-changelog.mjs. Run with: node --test scripts/tools-changelog.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diffTools, diffDeps, render, mergeBody, extractNotes, stripNotes, renderLinks, cleanSubject, commitSubjects, START, END } from "./tools-changelog.mjs";

const tool = (name, properties, required = [], description = `${name} tool\n\nMore detail.`) => ({
  name,
  description,
  inputSchema: {
    type: "object",
    properties: { request: { type: "object", properties, required } },
    required: ["request"],
  },
});

const oldTools = [
  tool("create-trigger", {
    uri: { type: "string", description: "Destination URL." },
    uri_type: { type: "string", enum: ["webhook", "flow"] },
    event_type: { type: "string" },
  }, ["uri"]),
  tool("list-things", { cursor: { type: "string" } }),
  tool("old-tool", {}),
];

const newTools = [
  tool("create-trigger", {
    uri: { type: "string", description: "Destination URL or poll address." },
    uri_type: { type: "string", enum: ["webhook", "poll"] },
    event_type: { type: "string" },
    options: { type: "object", properties: { retries: { type: "integer" } } },
  }, ["uri", "event_type"]),
  tool("list-things", { cursor: { type: "string" } }),
  tool("new-tool", {}),
];

test("tools added, removed and unchanged", () => {
  const diff = diffTools(oldTools, newTools);
  assert.deepEqual(diff.added.map((t) => t.name), ["new-tool"]);
  assert.deepEqual(diff.removed.map((t) => t.name), ["old-tool"]);
  assert.deepEqual(diff.changed.map((t) => t.name), ["create-trigger"]);
});

test("parameter changes", () => {
  const [{ changes }] = diffTools(oldTools, newTools).changed;
  assert.deepEqual(changes.sort(), [
    "`event_type` is now **required**",
    "`options` **Added**",
    "`uri_type`: value `flow` **Removed**",
    "`uri_type`: value `poll` **Added**",
    "`uri`: description updated",
  ]);
});

test("parameter removed and tool description changed", () => {
  const before = [tool("t", { a: { type: "string" }, b: { type: "string" } })];
  const after = [tool("t", { a: { type: "string" } }, [], "t tool\n\nNew detail.")];
  const [{ changes }] = diffTools(before, after).changed;
  assert.deepEqual(changes, ["Description updated", "`b` **Removed**"]);
});

test("dependency changes", () => {
  const changes = diffDeps(
    { dependencies: { zod: "^4.0.0", express: "^5.0.0" }, overrides: { hono: ">=4.13.11" } },
    { dependencies: { zod: "^4.6.6", ws: "^8.0.0" }, overrides: { hono: ">=4.13.11" } },
  );
  assert.deepEqual(changes, [
    "`express` **Removed**",
    "`ws` `^8.0.0` **Added**",
    "`zod` `^4.0.0` → `^4.6.6`",
  ]);
});

test("render lists sections and wraps them in markers", () => {
  const notes = render({ version: "1.2.0", tools: diffTools(oldTools, newTools), deps: [], schema: {} });
  assert.ok(notes.startsWith(`${START}\n## What's new in 1.2.0`));
  assert.ok(notes.endsWith(END));
  assert.match(notes, /### New tools\n\* `new-tool`: new-tool tool\n/);
  assert.match(notes, /### Removed tools\n\* `old-tool`\n/);
  assert.match(notes, /### Changed tools\n\* `create-trigger`\n {2}\* /);
  assert.doesNotMatch(notes, /API schema/);
});

test("schema bump only", () => {
  const notes = render({
    version: "0.7.1",
    tools: diffTools(oldTools, oldTools),
    deps: [],
    schema: { old: "0.7.4", new: "0.7.5" },
  });
  assert.equal(notes, `${START}\n## What's new in 0.7.1\n\n* Updated to API schema 0.7.4 → 0.7.5.\n\n${END}`);
});

test("merge replaces the notes block and keeps the rest", () => {
  const body = `Intro\n\n${START}\nold\n${END}\n\nTest plan`;
  assert.equal(mergeBody(body, `${START}\nnew\n${END}`), `Intro\n\n${START}\nnew\n${END}\n\nTest plan`);
});

test("merge appends the notes block when there is none", () => {
  assert.equal(mergeBody("Intro\n", `${START}\nnew\n${END}`), `Intro\n\n${START}\nnew\n${END}`);
  assert.equal(mergeBody("", "notes"), "notes");
});

test("extract returns the notes without markers", () => {
  assert.equal(extractNotes(`x\n${START}\n## What's new\n${END}\ny`), "## What's new");
  assert.equal(extractNotes("no markers"), "");
});

test("nothing changed", () => {
  const notes = render({ version: "0.6.4", tools: diffTools(oldTools, oldTools), deps: [], schema: { old: "0.5.5", new: "0.5.5" } });
  assert.equal(notes, `${START}\n## What's new in 0.6.4\n\n* No changes to tools or dependencies.\n\n${END}`);
});

test("links to packages and the registry", () => {
  const links = renderLinks(
    { name: "@cloudinary/example-mcp", version: "0.7.0" },
    {
      name: "com.cloudinary/example-mcp",
      version: "0.7.0",
      packages: [
        { registryType: "npm", identifier: "@cloudinary/example-mcp", version: "0.7.0" },
        { registryType: "oci", identifier: "docker.io/cloudinary/example-mcp:0.7.0" },
      ],
    },
  );
  assert.equal(links, [
    "### Packages",
    "* npm: [@cloudinary/example-mcp@0.7.0](https://www.npmjs.com/package/@cloudinary/example-mcp/v/0.7.0)",
    "* Docker Hub: [cloudinary/example-mcp:0.7.0](https://hub.docker.com/r/cloudinary/example-mcp/tags?name=0.7.0)",
    "",
    "### MCP Registry",
    "[com.cloudinary/example-mcp 0.7.0](https://registry.modelcontextprotocol.io/v0/servers/com.cloudinary%2Fexample-mcp/versions/0.7.0)",
  ].join("\n"));
});

test("strip removes the notes block", () => {
  assert.equal(stripNotes(`Intro\n\n${START}\nnotes\n${END}\n\nTest plan`), "Intro\n\nTest plan");
  assert.equal(stripNotes(`Intro\n\n${START}\nnotes\n${END}\n`), "Intro");
  assert.equal(stripNotes("Intro"), "Intro");
});

test("commit subjects lose type prefixes and PR numbers; skipped types are dropped", () => {
  assert.equal(cleanSubject("feat: add x"), "Add x");
  assert.equal(cleanSubject("fix(home): wrap url (#10)"), "Wrap url");
  assert.equal(cleanSubject("docs: explain y"), "Explain y");
  assert.equal(cleanSubject("Keep plain subject"), "Keep plain subject");
  assert.equal(cleanSubject("Ratio 2:1 fix"), "Ratio 2:1 fix");
  assert.equal(cleanSubject("chore: bump"), null);
  assert.equal(cleanSubject("ci!: y"), null);
  assert.equal(cleanSubject("refactor(x): z"), null);
  assert.equal(cleanSubject("feat: (#3)"), null);
});

test("changes come first and keep the no-changes line for tools", () => {
  const notes = render({ version: "0.6.5", tools: diffTools(oldTools, oldTools), deps: [], schema: {}, commits: ["Add x", "Wrap url"] });
  assert.equal(notes, `${START}\n## What's new in 0.6.5\n\n### Changes\n* Add x\n* Wrap url\n\n* No changes to tools or dependencies.\n\n${END}`);
});

test("commits since a tag, without merges, version bumps and skipped types", () => {
  const dir = mkdtempSync(join(tmpdir(), "tools-changelog-git-"));
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args) => execFileSync("git", args, { cwd: dir, env, stdio: "ignore" });
  const commit = (message, version) => {
    if (version) writeFileSync(join(dir, "package.json"), JSON.stringify({ version }));
    else writeFileSync(join(dir, "file.txt"), message);
    git("add", "-A");
    git("commit", "-q", "-m", message);
  };
  git("init", "-q", "-b", "main");
  commit("Initial", "1.0.0");
  git("tag", "v1.0.0");
  commit("Add widget");
  commit("chore: tidy");
  git("checkout", "-q", "-b", "side");
  commit("fix: side thing (#5)");
  git("checkout", "-q", "main");
  git("merge", "-q", "--no-ff", "-m", "Merge branch side", "side");
  commit("Regenerate and bump the version to 1.0.1", "1.0.1");
  assert.deepEqual(commitSubjects("v1.0.0..HEAD", dir).sort(), ["Add widget", "Side thing"]);
  assert.deepEqual(commitSubjects("v9.9.9..HEAD", dir), []);
});
