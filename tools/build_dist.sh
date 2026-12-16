#!/usr/bin/env bash
# Rebuild dist/: ONLY the files the page needs at runtime (served by relative paths, no CDN), plus MANIFEST.txt.
# Usage: bash tools/build_dist.sh        (from anywhere; writes <repo>/dist/)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST="$ROOT/dist"
rm -rf "$DIST"
mkdir -p "$DIST"
cd "$ROOT"
# page + styles + all ES modules (js/astro/data holds the generated ELP/MPP02 and VSOP87 series)
cp index.html "$DIST/"
mkdir -p "$DIST/css" && cp css/ui.css "$DIST/css/"
find js -type f -name '*.js' | while read -r f; do mkdir -p "$DIST/$(dirname "$f")"; cp "$f" "$DIST/$f"; done
# three.js (three.module.js imports ./three.core.js) + the fat-line addons used by eclipse-layer.js + licence
mkdir -p "$DIST/vendor/addons/lines"
cp vendor/three.module.js vendor/three.core.js vendor/three-LICENSE "$DIST/vendor/"
cp vendor/addons/lines/{Line2,LineGeometry,LineMaterial,LineSegments2,LineSegmentsGeometry}.js "$DIST/vendor/addons/lines/"
# textures, Moon image, city list
mkdir -p "$DIST/assets"
cp assets/earth-day.jpg assets/earth-night.jpg assets/earth-day-8k.jpg assets/earth-night-8k.jpg assets/earth-specular.jpg assets/moon.jpg assets/cities.json "$DIST/assets/"
# manifest: path, bytes; totals
(
  cd "$DIST"
  echo "Eclipse Globe — runtime files (built $(date -u +%Y-%m-%dT%H:%MZ) by tools/build_dist.sh)"
  echo "Entry point: index.html (ES modules + import map; serve the folder over HTTP, relative paths only)"
  echo
  find . -type f ! -name 'MANIFEST.txt*' | sed 's|^\./||' | LC_ALL=C sort | while read -r f; do
    printf '%10d  %s\n' "$(stat -c %s "$f")" "$f"
  done
  n=$(find . -type f ! -name 'MANIFEST.txt*' | wc -l)
  total=$(find . -type f ! -name 'MANIFEST.txt*' -printf '%s\n' | awk '{s+=$1} END {print s}')
  echo
  printf 'Files: %d (+ MANIFEST.txt)   Total: %d bytes (%.2f MB)\n' "$n" "$total" "$(echo "$total / 1048576" | bc -l)"
) > "$DIST/MANIFEST.txt.tmp"
mv "$DIST/MANIFEST.txt.tmp" "$DIST/MANIFEST.txt"
tail -1 "$DIST/MANIFEST.txt"
