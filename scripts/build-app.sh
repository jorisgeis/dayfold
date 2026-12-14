#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app=build/Dayfold.app
flags=(-target arm64-apple-macos14.0 -O)
sources=(App/{Core,Channel,Tracker,Setup,Updates,main}.swift)
if [[ "${1:-}" == --test ]]; then
  app=build/qa/DayfoldQA.app
  flags=(-target arm64-apple-macos14.0 -DTESTING)
  sources+=(tests/NativeHarness.swift)
fi
scripts/sparkle.sh
out="$app/Contents"
rm -rf "$app"
mkdir -p "$out"/{MacOS,Helpers,Resources,Frameworks}
cp App/Info.plist "$out/"
if [[ "${1:-}" == --test ]]; then
  plutil -replace CFBundleIdentifier -string local.dayfold.integration "$out/Info.plist"
  plutil -replace CFBundleName -string DayfoldQA "$out/Info.plist"
  plutil -replace SUEnableAutomaticChecks -bool false "$out/Info.plist"
elif [[ -n "${DAYFOLD_BUILD:-}" ]]; then
  [[ "$DAYFOLD_BUILD" =~ ^[1-9][0-9]*$ ]]
  plutil -replace CFBundleVersion -string "$DAYFOLD_BUILD" "$out/Info.plist"
fi
cp LICENSE "$out/Resources/"
cp -R site/dashboard extension "$out/Resources/"
cp build/deps/sparkle/LICENSE "$out/Resources/Sparkle-LICENSE.txt"
ditto build/deps/sparkle/Sparkle.framework "$out/Frameworks/Sparkle.framework"
swift scripts/icon.swift
iconutil -c icns build/Dayfold.iconset -o "$out/Resources/Dayfold.icns"
swiftc "${flags[@]}" App/{Core,Channel,Host}.swift -o "$out/Helpers/DayfoldHost"
swiftc "${flags[@]}" "${sources[@]}" -F "$out/Frameworks" -framework Sparkle \
  -Xlinker -rpath -Xlinker @executable_path/../Frameworks -o "$out/MacOS/Dayfold"
codesign -s - -f "$out/Helpers/DayfoldHost"
codesign -s - -f "$app"
codesign --verify --deep --strict "$app"
