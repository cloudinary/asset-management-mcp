import type { McpServer } from "@modelcontextprotocol/server";
import {
  type Skill,
  type SkillSource,
  SkillsExtension,
  skillEntry,
} from "@modelcontextprotocol/server/ext/skills";

// Skill name -> file path inside the skill folder -> file content.
export type SkillFiles = Record<string, Record<string, string>>;

const BASE_URI = "skill://";
const NON_STRING_SCALAR = /^(true|false|yes|no|on|off|null|~|[-+]?\d+(\.\d+)?)$/i;

// Quotes non-string values under `metadata` in a SKILL.md front matter.
export function normalizeFrontmatter(text: string): string {
  const lines = text.split("\n");
  if (lines[0]?.trim() !== "---") {
    return text;
  }
  let inMetadata = false;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === "---") {
      break;
    }
    if (/^metadata:\s*$/.test(line)) {
      inMetadata = true;
      continue;
    }
    if (!inMetadata) {
      continue;
    }
    const match = /^(\s+[\w.-]+:\s*)(\S.*?)\s*$/.exec(line);
    if (!match) {
      inMetadata = /^\s/.test(line) || line.trim() === "";
      continue;
    }
    if (NON_STRING_SCALAR.test(match[2]!)) {
      lines[i] = `${match[1]}'${match[2]}'`;
    }
  }
  return lines.join("\n");
}

// Loads the skills written by the build; none when the build has not run.
export async function loadBundledSkills(): Promise<SkillFiles> {
  try {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore -- generated at build time
    const data = await import("./skills-data.js");
    return data.skills as SkillFiles;
  } catch {
    return {};
  }
}

type Loaded = { entries: Skill[]; files: Map<string, string> };

// Builds the skill entries and a URI -> content map from the skill files.
async function loadSkills(all: SkillFiles): Promise<Loaded> {
  const entries: Skill[] = [];
  const files = new Map<string, string>();
  for (const [name, skillFiles] of Object.entries(all)) {
    const normalized: Record<string, string> = {};
    for (const [path, content] of Object.entries(skillFiles)) {
      normalized[path] = path === "SKILL.md"
        ? normalizeFrontmatter(content)
        : content;
      files.set(`${BASE_URI}${name}/${path}`, normalized[path]!);
    }
    entries.push(await skillEntry(name, normalized, { baseUri: BASE_URI }));
  }
  return { entries, files };
}

// Serves the skills from the MCP server through the skills extension.
export function attachSkills(
  server: McpServer,
  getFiles: () => SkillFiles | Promise<SkillFiles>,
): void {
  let loaded: Promise<Loaded> | undefined;
  const load = () => (loaded ??= Promise.resolve(getFiles()).then(loadSkills));

  const source: SkillSource = {
    list: async () => ({ skills: (await load()).entries }),
    get: async (uri) => (await load()).entries.find((s) => s.uri === uri),
    read: async (uri) => {
      const text = (await load()).files.get(uri);
      return text === undefined ? undefined : { text };
    },
  };

  new SkillsExtension({ source, baseUri: BASE_URI }).attach(server);
}
