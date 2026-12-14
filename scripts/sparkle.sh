#!/bin/bash
# Keep the framework and its release tools on the same verified version.
set -euo pipefail
cd "$(dirname "$0")/.."
version=2.11.0
sha=34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e
mkdir -p build/deps
archive="build/deps/Sparkle-$version.tar.xz"
if [[ ! -f "$archive" ]]; then
  temp="$(mktemp "$archive.XXXXXXXX")"
  trap 'rm -f "$temp"' EXIT
  curl -fsSL --retry 3 "https://github.com/sparkle-project/Sparkle/releases/download/$version/Sparkle-$version.tar.xz" -o "$temp"
  echo "$sha  $temp" | shasum -a 256 -c - >/dev/null
  mv "$temp" "$archive"
fi
echo "$sha  $archive" | shasum -a 256 -c - >/dev/null
dest=build/deps/sparkle
rm -rf "$dest"
mkdir -p "$dest"
tar -xJf "$archive" -C "$dest" ./Sparkle.framework ./bin ./LICENSE
codesign --verify --deep --strict "$dest/Sparkle.framework"
