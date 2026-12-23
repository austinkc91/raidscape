#!/usr/bin/env bash
set -euo pipefail
: "${1:?35e708a baseline}" "${2:?8b4ac98 candidate}" "${3:?new output directory}"
here="$(cd "$(dirname "$0")" && pwd)"
test "$(git -C "$1" rev-parse HEAD)" = 35e708a0304e32d2d1a704f9010c11c49beb5240
test "$(git -C "$2" rev-parse HEAD)" = 8b4ac98bc51b10bdb4d80f2c1415698287bf18f0
for d in "$1" "$2"; do test -z "$(git -C "$d" status --porcelain)"; done
mkdir "$3"
NATIVE=1 node "$here/identity.js" "$2" "$3/identity.json"
RAIDSCAPE_BROWSER_HARNESS="$here/native.js" node "$1/tools/blender/rs_asset_performance_harness.js" --native-gpu --baseline "$1" --candidate "$2" --seed 424 --out "$3/perf" --strict
