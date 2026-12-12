#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

raw_target="${1:-universal}"
case "$raw_target" in
  universal|universal-apple-darwin) target="universal-apple-darwin" ;;
  silicon|arm64|aarch64-apple-darwin) target="aarch64-apple-darwin" ;;
  intel|x64|x86_64-apple-darwin) target="x86_64-apple-darwin" ;;
  *)
    echo "Usage: scripts/build-tauri.sh [silicon|intel|universal|aarch64-apple-darwin|x86_64-apple-darwin|universal-apple-darwin]" >&2
    exit 2
    ;;
esac

./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vite build
export CARGO_HTTP_TIMEOUT="${CARGO_HTTP_TIMEOUT:-30}"
export CARGO_NET_RETRY="${CARGO_NET_RETRY:-1}"
exec ./node_modules/.bin/tauri build --target "$target" --bundles app
