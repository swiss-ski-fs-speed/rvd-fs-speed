#!/usr/bin/env bash
# Builds the FS Speed page: Alpine page (pinned in upstream.json) + scripts/patch-page.mjs, own icons from SVG.
# Called by .github/workflows/build-page.yml. Kept as a script so changes need no workflow edit.
set -euo pipefail

SHA=$(node -p "require('./upstream.json').sha")
BASE="https://raw.githubusercontent.com/race-venue-dossier/rvd/$SHA"
mkdir -p upstream icons
curl -fsSL "$BASE/index.html" -o upstream/index.html
curl -fsSL "$BASE/sw.js" -o sw.js

# icons/ are FS Speed's own (dark, «FS» badge), rendered from icons/favicon.svg and icons/favicon-32.svg
if ! command -v rsvg-convert >/dev/null; then
  sudo apt-get update -qq >/dev/null && sudo apt-get install -y -qq librsvg2-bin fonts-dejavu-core >/dev/null
fi
rsvg-convert -w 512 -h 512 icons/favicon.svg -o icons/icon-512.png
rsvg-convert -w 192 -h 192 icons/favicon.svg -o icons/icon-192.png
rsvg-convert -w 180 -h 180 -b '#11151c' icons/favicon.svg -o icons/apple-touch-icon.png
rsvg-convert -w 32 -h 32 icons/favicon-32.svg -o icons/favicon-32.png

node scripts/patch-page.mjs upstream/index.html index.html
