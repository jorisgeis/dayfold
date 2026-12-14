#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
scripts/build-app.sh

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
