#!/bin/bash
# Called only by the main-branch release job, after the build and smoke tests.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DAYFOLD_ED_KEY:?Missing Dayfold signing key}"
: "${DAYFOLD_BUILD:?Missing build number}"
key="$DAYFOLD_ED_KEY"
unset DAYFOLD_ED_KEY
[[ "$DAYFOLD_BUILD" =~ ^[1-9][0-9]*$ ]]
[[ "$(plutil -extract CFBundleVersion raw build/Dayfold.app/Contents/Info.plist)" == "$DAYFOLD_BUILD" ]]
out=build/release
rm -rf "$out"
mkdir -p "$out"
cp site/Dayfold-Mac.dmg "$out/"
prefix="https://github.com/jorisgeis/dayfold/releases/download/build-$DAYFOLD_BUILD/"
git log -1 --format=%s | python3 -c '
import html, sys
print("<p>" + html.escape(sys.stdin.read().strip()) + "</p>")
print("<p>Your history stays on this Mac. Tracking starts paused after relaunch.</p>")
' > "$out/Dayfold-Mac.html"
tool=build/deps/sparkle/bin
printf '%s\n' "$key" | "$tool/generate_appcast" --ed-key-file - --maximum-deltas 0 \
  --embed-release-notes --download-url-prefix "$prefix" "$out"
printf '%s\n' "$key" | "$tool/sign_update" --ed-key-file - --verify "$out/appcast.xml"
unset key
python3 - "$DAYFOLD_BUILD" "$prefix" <<'PY'
import os, sys, xml.etree.ElementTree as ET
ns = "{http://www.andymatuschak.org/xml-namespaces/sparkle}"
channel = ET.parse("build/release/appcast.xml").find("channel")
assert channel.findtext(ns + "bundleIdentifier") == "local.dayfold.mac"
item, = channel.findall("item")
assert item.findtext(ns + "version") == sys.argv[1]
file = item.find("enclosure")
assert file.get("url") == sys.argv[2] + "Dayfold-Mac.dmg"
assert int(file.get("length")) == os.path.getsize("build/release/Dayfold-Mac.dmg")
assert file.get(ns + "edSignature")
PY
# Verify with the public key in the application, independently of the CI secret.
node - <<'NODE'
const fs = require('node:fs')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const publicKey = execFileSync('plutil', [
  '-extract', 'SUPublicEDKey', 'raw', 'build/Dayfold.app/Contents/Info.plist',
]).toString().trim()
const key = crypto.createPublicKey({
  key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(publicKey, 'base64')]),
  format: 'der', type: 'spki',
})
const xml = fs.readFileSync('build/release/appcast.xml', 'utf8')
const signature = Buffer.from(xml.match(/sparkle:edSignature="([^"]+)"/)[1], 'base64')
const dmg = fs.readFileSync('build/release/Dayfold-Mac.dmg')
if (!crypto.verify(null, dmg, key, signature)) throw Error('This release does not match the app’s update key')
NODE
