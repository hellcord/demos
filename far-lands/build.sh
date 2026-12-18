#!/bin/sh
# Build the portable single-page edition. Run from any directory.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
build(){
  if command -v esbuild >/dev/null 2>&1; then esbuild "$@"
  elif [ -x ../../shorts/render/node_modules/.bin/esbuild ]; then ../../shorts/render/node_modules/.bin/esbuild "$@"
  else npx --yes esbuild@0.28.1 "$@"
  fi
}
build worker.ts --bundle --target=es2020 --outfile="$tmp/worker.js"
build app.ts --bundle --target=es2020 --outfile="$tmp/app.js"
node --input-type=module - "$tmp" <<'JS'
import fs from 'node:fs'
const load = name => fs.readFileSync(process.argv[2]+'/'+name+'.js','utf8')
const script = 'const workerSource='+JSON.stringify(load('worker'))+';\n'+load('app')
fs.writeFileSync('index.html',fs.readFileSync('template.html','utf8').replace('<!-- DEMO -->',()=>'<script>\n'+script.replaceAll('</script','<\\/script')+'\n</script>'))
JS
