#!/bin/bash
set -euo pipefail
# WebKit needs the physical path to grant the test app access to its resources.
cd -P "$(dirname "$0")/.."
tmp="$(mktemp -d "$PWD/build/check.XXXXXXXX")"
mount="$tmp/volume"
mkdir "$mount"
mounted=false
cleanup() {
  if [[ "$mounted" == true ]]; then
    hdiutil detach -quiet "$mount" || return 1
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$mount" site/Dayfold-Mac.dmg
mounted=true
[[ "$(readlink "$mount/Applications")" == /Applications ]]
[[ -s "$mount/.background.tiff" && -s "$mount/.DS_Store" ]]
cmp LICENSE "$mount/Dayfold.app/Contents/Resources/LICENSE"
codesign --verify --deep --strict "$mount/Dayfold.app"
ditto "$mount/Dayfold.app" "$tmp/Dayfold.app"
hdiutil detach -quiet "$mount"
mounted=false
codesign --verify --deep --strict "$tmp/Dayfold.app"
"$tmp/Dayfold.app/Contents/MacOS/Dayfold" --smoke-test
echo "Passed DMG mount, Applications link, app copy, signature and native dashboard launch"
