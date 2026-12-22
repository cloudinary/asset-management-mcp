#!/usr/bin/env bash
set -euo pipefail

#
# Zip plugins/cloudinary-copilot into dist/ for upload to Microsoft 365
# Copilot (Teams Developer Portal, the Microsoft 365 admin center or Partner
# Center).
#
# The OAuth configuration ID comes from the Microsoft 365 tenant that
# registered Cloudinary's OAuth client, so it is not stored in the repo.
#
# Usage: CLOUDINARY_OAUTH_CONFIGURATION_ID=<id> bash scripts/build-copilot-plugin.sh
#

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PLUGIN_DIR="$ROOT/plugins/cloudinary-copilot"

: "${CLOUDINARY_OAUTH_CONFIGURATION_ID:?Set CLOUDINARY_OAUTH_CONFIGURATION_ID to the OAuth client registration ID}"

# Read the app version from its manifest.
VERSION="$(node -p "require('$PLUGIN_DIR/manifest.json').version")"
OUT="$ROOT/dist/cloudinary-copilot-plugin-$VERSION.zip"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
cp "$PLUGIN_DIR"/*.json "$PLUGIN_DIR"/*.png "$STAGE/"
# Agent skill folders (skills/<name>/SKILL.md), referenced from both manifests.
if [ -d "$PLUGIN_DIR/skills" ]; then cp -R "$PLUGIN_DIR/skills" "$STAGE/"; fi

# Fill in ${{CLOUDINARY_OAUTH_CONFIGURATION_ID}}, the Agents Toolkit placeholder syntax.
node -e '
  const fs = require("fs");
  for (const f of process.argv.slice(1))
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replaceAll("${{CLOUDINARY_OAUTH_CONFIGURATION_ID}}", process.env.CLOUDINARY_OAUTH_CONFIGURATION_ID));
' "$STAGE"/*.json

# Fail if a placeholder is left in the package.
if grep -q '\${{' "$STAGE"/*.json; then
  echo "Unfilled placeholders remain in $PLUGIN_DIR" >&2
  exit 1
fi

mkdir -p "$ROOT/dist"
rm -f "$OUT"
# -D leaves out folder entries, which the Developer Portal skill check rejects.
(cd "$STAGE" && zip -X -r -D "$OUT" . -x ".*" "*/.*")
echo "Built $OUT"
