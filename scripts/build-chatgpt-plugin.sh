#!/usr/bin/env bash
set -euo pipefail

#
# Zip plugins/cloudinary into dist/ for upload to the ChatGPT plugin portal.
#
# Usage: bash scripts/build-chatgpt-plugin.sh
#

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PLUGIN_DIR="$ROOT/plugins/cloudinary"
MANIFEST="$PLUGIN_DIR/.codex-plugin/plugin.json"

# Read the plugin version from its manifest.
VERSION="$(node -p "require('$MANIFEST').version")"
OUT="$ROOT/dist/cloudinary-chatgpt-plugin-$VERSION.zip"

# Fail if a placeholder is left in the package.
if grep -rq "\[TODO" "$PLUGIN_DIR"; then
  echo "Placeholders remain in $PLUGIN_DIR" >&2
  exit 1
fi

mkdir -p "$ROOT/dist"
rm -f "$OUT"
(cd "$PLUGIN_DIR" && zip -r -X "$OUT" . -x "*.DS_Store")
echo "Built $OUT"
