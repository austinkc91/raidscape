#!/usr/bin/env bash
set -euo pipefail
: "${BROKER:?Supply browser-harness.js}" "${VISUAL:?Supply visual-proof.js}"
: "${1:?Baseline checkout}" "${2:?Candidate checkout}" "${3:?New output path}"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir "$3"
export HARNESS_NATIVE_GPU=1
CRYSTAL_SHA=ea2610efd5257b30305ccbbb511141fbe99bd025fef31ad10dfbb91546d6c6d0 node "$BROKER" "$1" "$3/before" "$here/cave.js" 424
CRYSTAL_SHA=390c5f0082deab1e4a53448c5c94fe60494b4312f8ee2051f9a3e72a324cd50d node "$BROKER" "$2" "$3/after" "$here/cave.js" 424
node - "$3" <<'JS'
const fs=require('fs'),assert=require('node:assert/strict')
const [a,b]=['before','after'].map(name=>{
 const result=JSON.parse(fs.readFileSync(process.argv[2]+'/'+name+'/browser-harness-result.json'))
 assert(result.ok&&result.errors.length===0&&result.seed===424)
 assert.deepEqual(result.viewport,[844,390])
 return result.records.find(v=>v.name==='shutter').value
})
assert(a.ok&&b.ok&&a.zoom===b.zoom&&a.weather===b.weather)
assert(a.camera.every((v,i)=>Math.abs(v-b.camera[i])<1),'Unmatched camera')
JS
node "$VISUAL" "$3/before/browser-harness-result.json" "$3/after/browser-harness-result.json" cave-crystal
echo "Inspect the two raw PNGs independently for actual target visibility. Ore and tomb remain blocked."
