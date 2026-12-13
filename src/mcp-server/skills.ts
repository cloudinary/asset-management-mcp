import type { McpServer, Resource } from "@modelcontextprotocol/server";
import {
  DIRECTORY_MIME_TYPE,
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

type Loaded = {
  entries: Skill[];
  files: Map<string, string>;
  dirs: Map<string, Resource[]>;
};

// Maps every directory URI to its direct children.
function buildDirs(entries: Skill[]): Map<string, Resource[]> {
  const dirs = new Map<string, Resource[]>();
  const add = (dir: string, child: Resource) => {
    const children = dirs.get(dir) ?? [];
    if (!children.some((c) => c.uri === child.uri)) {
      children.push(child);
    }
    dirs.set(dir, children);
  };
  for (const entry of entries) {
    for (const file of entry.resources ?? []) {
      if (typeof file === "string") {
        continue;
      }
      const parts = file.uri.slice(BASE_URI.length).split("/");
      for (let i = 1; i < parts.length; i++) {
        const dir = BASE_URI + parts.slice(0, i).join("/");
        const name = parts[i]!;
        add(
          dir,
          i === parts.length - 1
            ? { uri: file.uri, name, size: file.size }
            : { uri: `${dir}/${name}`, name, mimeType: DIRECTORY_MIME_TYPE },
        );
      }
    }
  }
  return dirs;
}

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
  return { entries, files, dirs: buildDirs(entries) };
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
    readDirectory: async (uri) => {
      const resources = (await load()).dirs.get(uri.replace(/\/+$/, ""));
      return resources && { resources };
    },
  };

  new SkillsExtension({ source, baseUri: BASE_URI }).attach(server);
}
