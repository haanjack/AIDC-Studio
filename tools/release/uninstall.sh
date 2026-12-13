#!/bin/sh
# AIDC Studio uninstaller (Linux) — removes /opt/aidc-studio, the launcher and the menu entry.
# Live data of the invoking user (${XDG_DATA_HOME:-~/.local/share}/aidc-studio) is preserved
# unless --purge is passed.
set -eu

APP=aidc-studio
PURGE="${1:-}"

if [ -n "${AIDC_DATA_BASE:-}" ]; then
  DATA_BASE="$AIDC_DATA_BASE"
elif [ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
  USER_HOME="$(getent passwd "$SUDO_USER" 2>/dev/null | cut -d: -f6 || true)"
  DATA_BASE="${USER_HOME:-$HOME}/.local/share/$APP"
else
  DATA_BASE="${XDG_DATA_HOME:-$HOME/.local/share}/$APP"
fi

if [ "$(id -u)" -ne 0 ]; then
  exec sudo AIDC_DATA_BASE="$DATA_BASE" sh "$0" "$@"
fi

echo "Stopping a running server (if any)…"
pkill -f "/opt/$APP/apps/server/src/main.ts" 2>/dev/null || true

rm -rf "/opt/$APP"
rm -f "/usr/local/bin/$APP" "/usr/local/share/applications/$APP.desktop"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database /usr/local/share/applications || true

CLEAN_DATA_BASE="$DATA_BASE"
while [ "$CLEAN_DATA_BASE" != "/" ] && [ "${CLEAN_DATA_BASE%/}" != "$CLEAN_DATA_BASE" ]; do
  CLEAN_DATA_BASE="${CLEAN_DATA_BASE%/}"
done
if [ "$PURGE" = "--purge" ]; then
  case "$CLEAN_DATA_BASE" in
    /*) ;;
    *) echo "Refusing to purge non-absolute path: $DATA_BASE" >&2; exit 1 ;;
  esac
  case "$CLEAN_DATA_BASE" in
    */../*|*/..|../*|..) echo "Refusing to purge path with parent traversal: $DATA_BASE" >&2; exit 1 ;;
  esac
  if [ -L "$CLEAN_DATA_BASE" ] || [ "$(basename -- "$CLEAN_DATA_BASE")" != "$APP" ] || [ "$CLEAN_DATA_BASE" = "/$APP" ]; then
    echo "Refusing to purge unsafe path: $DATA_BASE" >&2
    exit 1
  fi
  if [ -d "$CLEAN_DATA_BASE" ]; then
    # the parent check guards the deletion; with no data directory there is nothing it could guard
    PARENT_DIR="$(dirname -- "$CLEAN_DATA_BASE")"
    CANON_PARENT="$(cd "$PARENT_DIR" 2>/dev/null && pwd -P || true)"
    if [ -z "$CANON_PARENT" ] || [ "$CANON_PARENT" = "/" ]; then
      echo "Refusing to purge unsafe parent path: $DATA_BASE" >&2
      exit 1
    fi
    rm -rf -- "$CLEAN_DATA_BASE"
    echo "Removed app and data ($CLEAN_DATA_BASE)."
  else
    echo "Removed app. No data directory found at $CLEAN_DATA_BASE."
  fi
else
  echo "Removed app. Your data is kept in $CLEAN_DATA_BASE (remove everything with: sh uninstall.sh --purge)."
fi
