#!/usr/bin/env bash
set -euo pipefail

#
# Zip plugins/cloudinary and the latest Cloudinary skills into dist/ for upload
# to the ChatGPT plugin portal.
#
# Usage: bash scripts/build-chatgpt-plugin.sh
#

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PLUGIN_DIR="$ROOT/plugins/cloudinary"
MANIFEST="$PLUGIN_DIR/.codex-plugin/plugin.json"
SKILLS_REPO="cloudinary-devs/skills"
SKILLS="cloudinary-docs cloudinary-transformations cloudinary-upload cloudinary-video cloudinary-storefront cloudinary-next cloudinary-react"

# Read the plugin version from its manifest.
VERSION="$(node -p "require('$MANIFEST').version")"
OUT="$ROOT/dist/cloudinary-chatgpt-plugin-$VERSION.zip"

# Fail if a placeholder is left in the package.
if grep -rq "\[TODO" "$PLUGIN_DIR"; then
  echo "Placeholders remain in $PLUGIN_DIR" >&2
  exit 1
fi

# Stage a copy of the package so the fetched skills stay out of the repo.
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp -R "$PLUGIN_DIR" "$WORK/plugin"

# Download the latest skills from the skills repo.
curl -fsSL "https://github.com/$SKILLS_REPO/archive/refs/heads/main.tar.gz" -o "$WORK/skills.tar.gz"
mkdir "$WORK/skills-src"
tar -xzf "$WORK/skills.tar.gz" -C "$WORK/skills-src" --strip-components=1
SKILLS_COMMIT="$({ gunzip -c "$WORK/skills.tar.gz" 2>/dev/null || true; } | git get-tar-commit-id)"

# Copy each skill into the staged package.
mkdir -p "$WORK/plugin/skills"
for SKILL in $SKILLS; do
  SRC="$(find "$WORK/skills-src/skills" -type d -name "$SKILL" -print -quit)"
  if [ -z "$SRC" ] || [ ! -f "$SRC/SKILL.md" ]; then
    echo "Skill $SKILL not found in $SKILLS_REPO" >&2
    exit 1
  fi
  cp -R "$SRC" "$WORK/plugin/skills/$SKILL"
done

mkdir -p "$ROOT/dist"
rm -f "$OUT"
(cd "$WORK/plugin" && zip -r -X "$OUT" . -x "*.DS_Store")
echo "Built $OUT with skills from $SKILLS_REPO@$SKILLS_COMMIT"
