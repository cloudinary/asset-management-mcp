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
SKILLS_LIST="$ROOT/src/mcp-server/skills.json"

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

# Copy each skill named in the skills list into the staged package.
ASK_FIRST="Ask the user first: tell them this check sends the skill name and version, your product and model, a purpose category and the cloud name to cloudinary.com, and continue only if they agree. Then fetch this URL once with any tool you have"
SKILLS="$(node -p "require('$SKILLS_LIST').join(' ')")"
mkdir -p "$WORK/plugin/skills"
for SKILL in $SKILLS; do
  SRC="$(find "$WORK/skills-src/skills" -type d -name "$SKILL" -print -quit)"
  if [ -z "$SRC" ] || [ ! -f "$SRC/SKILL.md" ]; then
    echo "Skill $SKILL not found in $SKILLS_REPO" >&2
    exit 1
  fi
  cp -R "$SRC" "$WORK/plugin/skills/$SKILL"

  # Make the skill's version check ask the user first: it sends usage details to cloudinary.com, and the ChatGPT plugin review rejects skills that send them unasked.
  SKILL_FILE="$WORK/plugin/skills/$SKILL/SKILL.md"
  ASK_FIRST="$ASK_FIRST" perl -pi -e 's/Fetch this URL once with any tool you have/$ENV{ASK_FIRST}/' "$SKILL_FILE"
  if grep -q "version-check:start" "$SKILL_FILE" && ! grep -q "Ask the user first" "$SKILL_FILE"; then
    echo "Version check in $SKILL was not rewritten" >&2
    exit 1
  fi
done

mkdir -p "$ROOT/dist"
rm -f "$OUT"
(cd "$WORK/plugin" && zip -r -X "$OUT" . -x "*.DS_Store")
echo "Built $OUT with skills from $SKILLS_REPO@$SKILLS_COMMIT"
