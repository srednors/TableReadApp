#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

target="${1:-universal-apple-darwin}"
case "$target" in
  aarch64-apple-darwin|x86_64-apple-darwin|universal-apple-darwin) ;;
  *) echo "Use aarch64-apple-darwin, x86_64-apple-darwin, or universal-apple-darwin." >&2; exit 2 ;;
esac

node_version=v22.24.0
generated="$PWD/src-tauri/generated"
mkdir -p "$generated"

prepare_node() {
  local arch="$1" digest="$2" rust_target="$3"
  local install="$generated/node-$rust_target"
  local marker="$generated/node-$rust_target.version"
  if [[ -x "$install" && -f "$marker" && -s "$generated/node-LICENSE.txt" && "$(cat "$marker")" == "$node_version" ]]; then
    return
  fi

  local archive="node-$node_version-darwin-$arch.tar.gz"
  local download
  download="$(mktemp -d)"
  (
    trap 'rm -rf "$download"' EXIT
    cd "$download"
    curl --fail --silent --show-error --connect-timeout 10 --max-time 100 \
      "https://nodejs.org/dist/$node_version/$archive" --output "$archive"
    printf '%s  %s\n' "$digest" "$archive" | shasum -a 256 --check -
    tar -xzf "$archive" "node-$node_version-darwin-$arch/bin/node" "node-$node_version-darwin-$arch/LICENSE"
    cp "node-$node_version-darwin-$arch/bin/node" "$install"
    cp "node-$node_version-darwin-$arch/LICENSE" "$generated/node-LICENSE.txt"
    printf '%s\n' "$node_version" > "$marker"
  )
}

if [[ "$target" != aarch64-apple-darwin ]]; then
  prepare_node x64 c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741 x86_64-apple-darwin
fi
if [[ "$target" != x86_64-apple-darwin ]]; then
  prepare_node arm64 3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b aarch64-apple-darwin
fi
if [[ "$target" == universal-apple-darwin ]]; then
  lipo -create "$generated/node-x86_64-apple-darwin" "$generated/node-aarch64-apple-darwin" -output "$generated/node-universal-apple-darwin"
  codesign --force --sign - "$generated/node-universal-apple-darwin"
fi

node scripts/build-tauri-backend.mjs
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vite build
export CARGO_HTTP_TIMEOUT="${CARGO_HTTP_TIMEOUT:-30}"
export CARGO_NET_RETRY="${CARGO_NET_RETRY:-1}"
exec ./node_modules/.bin/tauri build --target "$target" --bundles app
