#!/usr/bin/env bash
# Rebuild TableRead.app and replace the installed copy in ~/Applications or /Applications.
#
#   scripts/install-app.sh               build, quit the running app, install, reopen it if it was open
#   scripts/install-app.sh --skip-build  install the existing build in release/ without rebuilding
set -euo pipefail

cd "$(dirname "$0")/.."

SKIP_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [[ $SKIP_BUILD -eq 0 ]]; then
  npm run build:dir
fi

# build:dir writes release/mac-universal (Intel + Apple Silicon); older single-arch builds live in release/mac*. Take the newest.
APP_SRC=""
for candidate in $(ls -td release/mac*/TableRead.app 2>/dev/null); do
  APP_SRC="$candidate"
  break
done
if [[ -z "$APP_SRC" ]]; then
  echo "No built TableRead.app found under release/. Run without --skip-build." >&2
  exit 1
fi

if [[ -d "$HOME/Applications/TableRead.app" ]]; then
  DEST="$HOME/Applications/TableRead.app"
else
  DEST="/Applications/TableRead.app"
fi

# Quit the running copy with a normal quit signal (lets Electron save state). Never force-kill.
WAS_RUNNING=0
MAIN_PID="$(pgrep -f "TableRead.app/Contents/MacOS/TableRead$" || true)"
if [[ -n "$MAIN_PID" ]]; then
  WAS_RUNNING=1
  echo "Quitting running TableRead (pid $MAIN_PID)..."
  kill -TERM $MAIN_PID
  for _ in $(seq 1 40); do
    pgrep -f "TableRead.app/Contents/MacOS/TableRead" >/dev/null || break
    sleep 0.5
  done
  if pgrep -f "TableRead.app/Contents/MacOS/TableRead" >/dev/null; then
    echo "TableRead did not quit within 20 seconds. Quit it yourself, then rerun with --skip-build." >&2
    exit 1
  fi
fi

echo "Installing $APP_SRC -> $DEST"
rm -rf "$DEST"
ditto "$APP_SRC" "$DEST"

SRC_SUM="$(shasum -a 256 "$APP_SRC/Contents/Resources/app.asar" | cut -d' ' -f1)"
DEST_SUM="$(shasum -a 256 "$DEST/Contents/Resources/app.asar" | cut -d' ' -f1)"
if [[ "$SRC_SUM" != "$DEST_SUM" ]]; then
  echo "Installed app.asar does not match the build." >&2
  exit 1
fi
echo "Installed and verified (app.asar $SRC_SUM)."
echo "Architectures: $(lipo -archs "$DEST/Contents/MacOS/TableRead")"

if [[ $WAS_RUNNING -eq 1 ]]; then
  open "$DEST"
  echo "Reopened TableRead."
fi
