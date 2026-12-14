#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
node ../scripts/embed-public-html.mjs
rm -rf dist
mkdir -p dist
cp ../index.html ../donnerfaust-logo.webp dist/
npx --yes esbuild@0.25.5 ../worker.js --bundle --format=esm --platform=browser --target=es2022 --outfile=dist/_worker.js
printf '%s\n' '{"version":1,"include":["/*"],"exclude":[]}' > dist/_routes.json
