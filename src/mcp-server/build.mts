/// <reference types="bun-types" />

import { build } from "bun";
import { execFileSync } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { packExtension } from "@anthropic-ai/mcpb";
import { join, relative, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import { createMCPServer } from "./server.ts";
import { createConsoleLogger } from "./console-logger.ts";

const shouldPack = process.argv.includes("--pack");

const SKILLS_REPO = "cloudinary-devs/skills";
const SKILLS_LIST = "./src/mcp-server/skills.json";

// Reads every file under dir into a path -> content map.
async function readTree(dir: string, base = dir): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(out, await readTree(path, base));
    } else if (entry.isFile()) {
      out[relative(base, path).split(sep).join("/")] = await readFile(path, "utf8");
    }
  }
  return out;
}

// Finds the folder of a skill by name.
async function findSkill(dir: string, name: string): Promise<string | undefined> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(dir, entry.name);
    if (entry.name === name) return path;
    const nested = await findSkill(path, name);
    if (nested) return nested;
  }
  return undefined;
}

// Downloads the latest skills and writes them to src/mcp-server/skills-data.ts.
async function generateSkillsData() {
  const response = await fetch(
    `https://github.com/${SKILLS_REPO}/archive/refs/heads/main.tar.gz`,
  );
  if (!response.ok) {
    throw new Error(`Skills download failed: HTTP ${response.status}`);
  }
  const archive = Buffer.from(await response.arrayBuffer());
  const commit = /comment=([0-9a-f]{40})/.exec(
    gunzipSync(archive).subarray(0, 1024).toString("latin1"),
  )?.[1] ?? "unknown";

  const work = await mkdtemp(join(tmpdir(), "skills-"));
  try {
    await writeFile(join(work, "skills.tar.gz"), archive);
    await mkdir(join(work, "src"));
    execFileSync("tar", ["-xzf", join(work, "skills.tar.gz"), "-C", join(work, "src"), "--strip-components=1"]);

    const names: string[] = JSON.parse(await readFile(SKILLS_LIST, "utf8"));
    const skills: Record<string, Record<string, string>> = {};
    for (const name of names) {
      const dir = await findSkill(join(work, "src", "skills"), name);
      if (!dir) {
        throw new Error(`Skill ${name} not found in ${SKILLS_REPO}`);
      }
      skills[name] = await readTree(dir);
    }

    await writeFile(
      "./src/mcp-server/skills-data.ts",
      `// Auto-generated at build time from ${SKILLS_REPO}@${commit}
export const skills: Record<string, Record<string, string>> = ${JSON.stringify(skills, null, 2)};
`,
    );
    console.log(`Bundled ${names.length} skills from ${SKILLS_REPO}@${commit}`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function buildMcpServer() {
  // Explicitly create server to register tools
  const logger = createConsoleLogger("info");
  const { tools } = createMCPServer({ logger });

  // Iterate through all registered tools and add them to the manifest
  const manifest = await readFile("manifest.json", "utf8");
  const manifestJson = JSON.parse(manifest);

  // remove previous 
  manifestJson.tools = [];
  manifestJson.tools.push(...tools.map((tool: any) => ({
    name: tool.name,
    description: tool.description,
  })));

  await writeFile("manifest.json", JSON.stringify(manifestJson, null, 2));
  const entrypoint = "./src/mcp-server/mcp-server.ts";
  const destinationDir = "./bin";

  // Generate tool-names.ts for the landing page
  const toolNamesContent = `// Auto-generated at build time
export const toolNames: Array<{ name: string; description: string }>= ${JSON.stringify(
    tools.map((tool: any) => ({
      name: tool.name,
      description: tool.description,
    })),
    null,
    2
  )};
`;
  await writeFile("./src/tool-names.ts", toolNamesContent);

  await generateSkillsData();

  await build({
    entrypoints: [entrypoint],
    outdir: destinationDir,
    sourcemap: shouldPack ? "none" : "linked",
    target: "node",
    format: "esm",
    minify: shouldPack,
    throw: true,
    banner: "#!/usr/bin/env node",
  });

  // Set executable permissions on the output file
  const outputFile = join(destinationDir, "mcp-server.js");
  await chmod(outputFile, 0o755);

  // Build the MCP bundle file
  if (shouldPack) {
    // Stage only the files needed for distribution to avoid bloated bundles.
    // Without this, packExtension would include node_modules and source files.
    const stageDir = ".mcpb-stage";
    await mkdir(join(stageDir, "bin"), { recursive: true });
    await cp(
      join(destinationDir, "mcp-server.js"),
      join(stageDir, "bin", "mcp-server.js"),
    );
    await cp("manifest.json", join(stageDir, "manifest.json"));

    // Copy icon and screenshot assets if they exist
    const assetExts = [".png", ".jpg", ".jpeg", ".gif", ".webp"];
    for (const file of await readdir(".")) {
      if (assetExts.some((ext) => file.toLowerCase().endsWith(ext))) {
        await cp(file, join(stageDir, file));
      }
    }

    await packExtension({
      extensionPath: stageDir,
      outputPath: "./mcp-server.mcpb",
      silent: false,
    });

    // Clean up staging directory
    await rm(stageDir, { recursive: true, force: true });
  }
}

await buildMcpServer().catch((error) => {
  console.error("Build failed:", error);
  process.exit(1);
});
