#!/bin/sh
# AIDC Studio uninstaller (Linux) — removes /opt/aidc-studio, the launcher and the menu entry.
# Live data of the invoking user (${XDG_DATA_HOME:-~/.local/share}/aidc-studio) is preserved
# unless --purge is passed.
set -eu

APP=aidc-studio
DATA_BASE="${AIDC_DATA_BASE:-${XDG_DATA_HOME:-$HOME/.local/share}/$APP}"
PURGE="${1:-}"

if [ "$(id -u)" -ne 0 ]; then
  exec sudo AIDC_DATA_BASE="$DATA_BASE" sh "$0" "$@"
fi

echo "Stopping a running server (if any)…"
pkill -f "$APP/apps/server/src/main.ts" 2>/dev/null || true

rm -rf "/opt/$APP"
rm -f "/usr/local/bin/$APP" "/usr/local/share/applications/$APP.desktop"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database /usr/local/share/applications || true

if [ "$PURGE" = "--purge" ] && [ -d "$DATA_BASE" ]; then
  rm -rf "$DATA_BASE"
  echo "Removed app and data ($DATA_BASE)."
else
  echo "Removed app. Your data is kept in $DATA_BASE (remove everything with: sh uninstall.sh --purge)."
fi
