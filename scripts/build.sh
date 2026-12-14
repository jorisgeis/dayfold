#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app=build/Dayfold.app
out="$app/Contents"
rm -rf "$app"
mkdir -p "$out"/{MacOS,Helpers,Resources}
cp App/Info.plist "$out/"
cp LICENSE "$out/Resources/"
cp -R site/dashboard extension "$out/Resources/"
swift scripts/icon.swift
iconutil -c icns build/Dayfold.iconset -o "$out/Resources/Dayfold.icns"
swiftc -target arm64-apple-macos14.0 -O App/{Core,Channel,Host}.swift -o "$out/Helpers/DayfoldHost"
swiftc -target arm64-apple-macos14.0 -O App/{Core,Channel,Tracker,Setup,main}.swift -o "$out/MacOS/Dayfold"
codesign -s - -f "$out/Helpers/DayfoldHost"
codesign -s - -f "$app"
codesign --verify --deep --strict "$app"

# Keep packaging dependencies isolated from the system Python.
envdir=build/dmg-env
if ! cmp -s scripts/dmg-requirements.txt "$envdir/installed.txt" || [[ ! -x "$envdir/bin/dmgbuild" ]]; then
  python3 -m venv "$envdir"
  "$envdir/bin/python" -m pip install --disable-pip-version-check -r scripts/dmg-requirements.txt
  cp scripts/dmg-requirements.txt "$envdir/installed.txt"
fi
swift scripts/installer.swift
tmp="$(mktemp -d "$PWD/build/image.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
"$envdir/bin/dmgbuild" -s scripts/dmg.py Dayfold "$tmp/Dayfold-Mac.dmg"
hdiutil verify -quiet "$tmp/Dayfold-Mac.dmg"
mv "$tmp/Dayfold-Mac.dmg" site/Dayfold-Mac.dmg
