const LIST_TOOLS = new Set(["list-images", "list-videos", "list-files"]);

// Rewrites arguments into the form the current schema and the API accept.
export function normalizeArgs(toolName: string, args: unknown): unknown {
  if (!LIST_TOOLS.has(toolName) || typeof args !== "object" || args === null) {
    return args;
  }
  const out: Record<string, unknown> = { ...args };
  if (Array.isArray(out["fields"])) {
    out["fields"] = out["fields"].join(",");
  }
  if (out["prefix"] != null && out["type"] == null) {
    out["type"] = "upload";
  }
  return out;
}

type Validating = { "~standard": { validate: (value: unknown) => unknown } };

// Runs normalizeArgs before validation and leaves the advertised JSON schema as is.
export function withInputCompat<S extends Validating>(
  toolName: string,
  schema: S,
): S {
  const standard = schema["~standard"];
  return {
    ...schema,
    "~standard": {
      ...standard,
      validate: (value: unknown) =>
        standard.validate(normalizeArgs(toolName, value)),
    },
  };
}
