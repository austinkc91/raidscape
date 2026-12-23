#!/usr/bin/env bash
set -euo pipefail
# Independent broker rerun. No source edits, network publication or branch writes.
: "${BROKER:?Provide the existing browser-harness.js path}"
: "${WARM:?Provide the existing warm-frame-proof.js path}"
: "${1:?Baseline checkout}" "${2:?Candidate checkout}" "${3:?Fresh output directory}"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir "$3"
export HARNESS_NATIVE_GPU=1
node "$BROKER" "$1" "$3/baseline" "$here/broker-baseline.js" 424
node "$BROKER" "$2" "$3/candidate" "$here/broker-candidate.js" 424
node - "$3" <<'JS'
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const load=(dir)=>JSON.parse(fs.readFileSync(path.join(process.argv[2],dir,'browser-harness-result.json'),'utf8'));
for(const dir of ['baseline','candidate']){
 const r=load(dir);
 assert(r.ok===true && (!r.errors || r.errors.length===0),dir+' run failed')
 assert(/Metal/i.test(JSON.stringify(r.renderer))&&!/SwiftShader|Software/i.test(JSON.stringify(r.renderer)),dir+' hardware evidence missing')
 for(const kind of ['cave','crypt','mine']){
  const rec=r.records.find(e=>e.name==='warm-frames:'+kind+'-idle')?.value
  assert(rec?.contract==='native-raf-v1'&&rec.warmup===20&&rec.raw?.length===120&&rec.summary?.count===120,kind+' frame sample')
  assert(rec.summary.frame_ms.p95>0&&rec.summary.frame_ms.p95<260,kind+' p95')
  const gh=r.records.find(e=>e.name===kind+'.ghost')?.value
  assert(gh?.ghost?.faded.length>0&&gh?.vis?.hits?.length>0&&gh.vis.hits.every(h=>h.faded)&&gh.vis.heroOk,kind+' actual blocker')
 }
}
JS
node "$WARM" "$3/baseline" "$3/candidate" cave-idle crypt-idle mine-idle
