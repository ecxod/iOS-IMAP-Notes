#!/bin/sh
set -eu

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
version=$(node -p "require('$project_dir/manifest.json').version")
output_dir="$project_dir/dist"
output_file="$output_dir/thunderbird-ios-imap-notes-$version.xpi"

mkdir -p "$output_dir"
rm -f "$output_file"
stage_dir=$(mktemp -d "$output_dir/.xpi-build.XXXXXX")
trap 'rm -rf -- "$stage_dir"' EXIT HUP INT TERM

cd "$project_dir"
cp \
  manifest.json \
  background.html \
  background.js \
  LICENSE \
  "$stage_dir/"
cp -R \
  _locales \
  experiments \
  images \
  message-display \
  options \
  "$stage_dir/"

# Keep the package limited to files that are actually referenced.
rm -f \
  "$stage_dir/images/check.png" \
  "$stage_dir/images/spinner.gif"

mkdir -p "$stage_dir/scripts"
cp \
  scripts/apple-note.mjs \
  scripts/folder-refresh.mjs \
  scripts/note-image-edits.mjs \
  scripts/i18n.js \
  scripts/rfc822.mjs \
  "$stage_dir/scripts/"

cd "$stage_dir"
# Keep release bytes reproducible across local builds and GitHub runners. This
# lets the migration update manifest pin the exact XPI with SHA-256.
find . -exec touch -t 200001010000 {} +
find . -type f -print | LC_ALL=C sort | zip -X -q "$output_file" -@

printf '%s\n' "$output_file"
