// Reads one analytics request the way a report would.
//
// The warehouse keeps the names of the query fields and drops their values, so
// the apps send a value inside its field's name: host=claude travels as
// host_claude=1. This turns such a field back into { host: "claude" }. The
// value is the one in the name, so "search-assets" reads "search_assets",
// "11-50" reads "11_50" and "51+" reads "51_plus".

// The fields whose value travels in the name, longest first so that a field
// never matches as the start of another.
const VALUE_FIELDS = [
  "error_function", "error_column", "count_bucket", "display_mode", "app_version", "server_mode",
  "size_bucket", "error_line", "error_type", "section", "queued", "reason", "screen", "source", "theme", "flow", "host", "kind", "tool",
];

export function eventFields(u: string): Record<string, string> {
  const url = new URL(u);
  const fields: Record<string, string> = { _name: url.pathname.slice(1) };
  for (const [key, value] of url.searchParams) {
    const field = value === "1" ? VALUE_FIELDS.find((f) => key.startsWith(f + "_")) : undefined;
    if (field) fields[field] = key.slice(field.length + 1);
    else fields[key] = value;
  }
  return fields;
}
