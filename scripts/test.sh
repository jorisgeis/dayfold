#!/bin/bash
set -euo pipefail
# WebKit needs the physical path to grant the test app access to its resources.
cd -P "$(dirname "$0")/.."
mkdir -p build
swiftc App/Core.swift tests/CoreTests.swift -o build/core-tests
build/core-tests
swiftc App/Channel.swift tests/ChannelTests.swift -o build/channel-tests
build/channel-tests
node tests/data.cjs
node tests/selection.cjs
swiftc -DTESTING -parse-as-library App/{Core,Channel,Host}.swift -o build/test-host
node tests/extension.cjs
scripts/build.sh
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
node tests/site.cjs
