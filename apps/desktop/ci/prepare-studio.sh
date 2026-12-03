#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
runtime=.local/studio-runtime
version=0.0.0-beta.5.12
digest='rIOYygJzRidd9cpPitRQlb/E/O7XBiRA+B+ok+1Qw4fTUnAddAHq04fa35U2/T8retjpEYGfS+MLLs8IoK77Zw=='
mkdir -p "$runtime"
stage=$(mktemp -d "$runtime/stage.XXXXXX")
trap 'rm -rf "$stage"' EXIT
archive="$runtime/upstream.zip"
verified() {
  [[ -f "$1" ]] && [[ "$(openssl dgst -sha512 -binary "$1" | openssl base64 -A)" == "$digest" ]]
}
if ! verified "$archive"; then
  curl --fail --location --retry 3 --output "$stage/download.zip" "https://updates.ohmygame.ai/desktop/OhMyGame-$version-arm64-mac.zip"
  verified "$stage/download.zip" || { echo 'OhMyGame release checksum mismatch' >&2; exit 1; }
  mv "$stage/download.zip" "$archive"
fi
destination=${1:-"$runtime/$version"}
mkdir -p "$destination"
if [[ ! -d "$destination/OhMyGame.app" ]]; then
  ditto -x -k "$archive" "$stage"
  codesign --verify --deep --strict "$stage/OhMyGame.app"
  mv "$stage/OhMyGame.app" "$destination/"
fi
node ci/embed-studio.cjs "$destination"
