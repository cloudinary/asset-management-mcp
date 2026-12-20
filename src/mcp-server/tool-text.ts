/*
 * Tool text as every client sees it. Microsoft 365 Copilot reads tool and
 * argument descriptions at runtime and shows them as confirmation text, so its
 * store rules apply to all of it: no emojis, no URLs, no shouted instructions.
 * The generated text comes from the OpenAPI overlays; this cleans it at the
 * point it is served, so a later overlay change cannot bring an offender back.
 */

type Annotations = {
  title: string;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
  readOnlyHint: boolean;
};

// Per-tool corrections the generic cleaning cannot make.
const OVERRIDES: Record<
  string,
  { description?: string; annotations?: Partial<Annotations> }
> = {
  // The Admin API refuses to delete a folder that still holds assets.
  "delete-folder": {
    description: "Deletes an empty folder from your media library\n\n"
      + "Deletes an empty folder. A folder that still contains assets is not deleted.",
  },
  // It only reads the job status; Copilot asks for confirmation on every call to a tool that is not read-only.
  "get-video-generation-job": { annotations: { readOnlyHint: true } },
};

// Exact phrases rewritten wherever they appear.
const PHRASES: Array<[string, string]> = [
  [
    "The format should be http://hostname:port.",
    "Give it as an HTTP proxy address with a host name and port.",
  ],
];

const SHOUTED = /\b(MUST|MANDATORY|REQUIRED|DO NOT|NEVER|ALWAYS|VALIDATED|CRITICAL|STRICT|IMPORTANT)\b/g;

export function cleanText(text: string): string {
  let out = text;
  for (const [from, to] of PHRASES) out = out.split(from).join(to);
  return out
    .replace(/^[ \t]*\[[^\]\n]*\]\([^)\n]*\)[ \t]*$/gm, "") // a line that is only a link
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1") // [text](link) -> text
    .replace(/https?:\/\/[^\s)]+/g, "") // any bare URL left
    .replace(/\p{Extended_Pictographic}\uFE0F?[ \t]?/gu, "")
    .replace(SHOUTED, (word) => word.toLowerCase())
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n{2,}$/, "\n");
}

// Cleans every description and title in a JSON schema, in place.
export function cleanSchemaText<T>(schema: T): T {
  if (Array.isArray(schema)) {
    schema.forEach(cleanSchemaText);
  } else if (schema && typeof schema === "object") {
    const node = schema as Record<string, unknown>;
    for (const [key, value] of Object.entries(node)) {
      if ((key === "description" || key === "title") && typeof value === "string") {
        node[key] = cleanText(value);
      } else {
        cleanSchemaText(value);
      }
    }
  }
  return schema;
}

export function withToolText<
  T extends { name: string; description: string; annotations: Annotations },
>(tool: T): T {
  const override = OVERRIDES[tool.name];
  return {
    ...tool,
    description: cleanText(override?.description ?? tool.description),
    annotations: {
      ...tool.annotations,
      ...override?.annotations,
      title: cleanText(tool.annotations.title),
    },
  };
}
