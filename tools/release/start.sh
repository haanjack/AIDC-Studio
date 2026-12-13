#!/bin/sh
# AIDC Studio launcher (Linux/macOS) — requires Node.js 24 on PATH. Data lives in ./data/.
# Windows-built tarballs cannot carry the executable bit: run with `sh start.sh` or `chmod +x start.sh` once.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js 24 is required: https://nodejs.org"; exit 1; }
# the server is loaded from TypeScript sources, which Node reads by itself only from 24 on: an older Node.js dies on them with its own error
[ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 24 ] || { echo "Node.js 24 or later is required (found $(node -v 2>/dev/null)): https://nodejs.org"; exit 1; }
: "${AIDC_DEFAULT_DATA_DIR:=$PWD/data/projects}"
export AIDC_DEFAULT_DATA_DIR
export AIDC_PUBLIC_ASSETS="$PWD/apps/web/dist/assets"
: "${AIDC_OPEN:=1}"
export AIDC_OPEN
: "${PORT:=8787}"
export PORT
exec node apps/server/src/main.ts "$@"
