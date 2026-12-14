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
scripts/test-dmg.sh
node tests/upgrade.cjs
node tests/site.cjs
