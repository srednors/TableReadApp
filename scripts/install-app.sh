#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  '') npm run build ;;
  --skip-build) ;;
  *) echo "Usage: scripts/install-app.sh [--skip-build]" >&2; exit 2 ;;
esac

name='TableRead Tauri.app'
source_app="${CARGO_TARGET_DIR:-$PWD/src-tauri/target}/universal-apple-darwin/release/bundle/macos/$name"
destination="/Applications/$name"
if [[ -d "$HOME/Applications/$name" ]]; then destination="$HOME/Applications/$name"; fi
test -d "$source_app"
stage="$(mktemp -d "$(dirname "$destination")/.tableread-install.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
ditto "$source_app" "$stage/$name"
diff -qr "$source_app" "$stage/$name"

pid="$(pgrep -f 'TableRead Tauri.app/Contents/MacOS/tableread$' || true)"
if [[ -n "$pid" ]]; then
  kill -TERM $pid
  for _ in $(seq 1 40); do
    pgrep -f 'TableRead Tauri.app/Contents/MacOS/tableread$' >/dev/null || break
    sleep 0.5
  done
  if pgrep -f 'TableRead Tauri.app/Contents/MacOS/tableread$' >/dev/null; then
    echo 'Quit TableRead Tauri and rerun the installer with --skip-build.' >&2
    exit 1
  fi
fi
if [[ -e "$destination" ]]; then mv "$destination" "$stage/previous.app"; fi
if ! mv "$stage/$name" "$destination"; then
  if [[ -e "$stage/previous.app" ]]; then mv "$stage/previous.app" "$destination"; fi
  exit 1
fi
diff -qr "$source_app" "$destination"
printf 'Installed and verified %s\n' "$destination"
if [[ -n "$pid" ]]; then open "$destination"; fi
