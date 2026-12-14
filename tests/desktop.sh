#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app="$PWD/build/qa/DayfoldQA.app"
out="$app/Contents"
rm -rf "$app"
mkdir -p "$out"/{MacOS,Helpers,Resources}
cp App/Info.plist "$out/"
cp LICENSE "$out/Resources/"
plutil -replace CFBundleIdentifier -string local.dayfold.integration "$out/Info.plist"
plutil -replace CFBundleName -string DayfoldQA "$out/Info.plist"
cp -R site/dashboard extension "$out/Resources/"
swiftc -DTESTING App/{Core,Channel,Host}.swift -o "$out/Helpers/DayfoldHost"
swiftc -DTESTING App/{Core,Channel,Tracker,Setup,main}.swift tests/NativeHarness.swift -o "$out/MacOS/Dayfold"
codesign -s - -f "$out/Helpers/DayfoldHost"
codesign -s - -f "$app"
node tests/desktop.cjs "$@"
