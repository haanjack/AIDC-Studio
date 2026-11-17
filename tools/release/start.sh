#!/bin/sh
# AIDC Studio launcher (Linux/macOS) — requires Node.js 24 on PATH. Data lives in ./data/.
# Windows-built tarballs cannot carry the executable bit: run with `sh start.sh` or `chmod +x start.sh` once.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js 24 is required: https://nodejs.org"; exit 1; }
export AIDC_DATA_DIR="$PWD/data/projects"
export AIDC_PUBLIC_ASSETS="$PWD/apps/web/dist/assets"
export AIDC_OPEN=1
: "${PORT:=8787}"
export PORT
exec node apps/server/src/main.ts "$@"
