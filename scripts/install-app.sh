#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

skip_build=false
raw_target="universal"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-build)
      skip_build=true
      shift
      ;;
    --target)
      if [[ $# -lt 2 ]]; then
        echo "Usage: scripts/install-app.sh [--skip-build] [--target silicon|intel|universal]" >&2
        exit 2
      fi
      raw_target="$2"
      shift 2
      ;;
    --target=*)
      raw_target="${1#*=}"
      shift
      ;;
    *)
      echo "Usage: scripts/install-app.sh [--skip-build] [--target silicon|intel|universal]" >&2
      exit 2
      ;;
  esac
done

case "$raw_target" in
  universal|universal-apple-darwin) target="universal-apple-darwin" ;;
  silicon|arm64|aarch64-apple-darwin) target="aarch64-apple-darwin" ;;
  intel|x64|x86_64-apple-darwin) target="x86_64-apple-darwin" ;;
  *)
    echo "Use silicon, intel, universal, aarch64-apple-darwin, x86_64-apple-darwin, or universal-apple-darwin." >&2
    exit 2
    ;;
esac

if [[ "$skip_build" == false ]]; then
  bash scripts/build-tauri.sh "$target"
fi

name='TableRead.app'
source_app="${CARGO_TARGET_DIR:-$PWD/src-tauri/target}/$target/release/bundle/macos/$name"
destination="/Applications/$name"
if [[ -d "$HOME/Applications/$name" ]]; then destination="$HOME/Applications/$name"; fi
test -d "$source_app"
stage="$(mktemp -d "$(dirname "$destination")/.tableread-install.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
ditto "$source_app" "$stage/$name"
diff -qr "$source_app" "$stage/$name"

pid="$(pgrep -f 'TableRead.app/Contents/MacOS/tableread$' || true)"
if [[ -n "$pid" ]]; then
  kill -TERM $pid
  for _ in $(seq 1 40); do
    pgrep -f 'TableRead.app/Contents/MacOS/tableread$' >/dev/null || break
    sleep 0.5
  done
  if pgrep -f 'TableRead.app/Contents/MacOS/tableread$' >/dev/null; then
    echo 'Quit TableRead and rerun the installer with --skip-build.' >&2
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
