'use strict'
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),plan=require('./plan.json')
const load=n=>JSON.parse(fs.readFileSync(path.join(process.argv[2],n,'browser-harness-result.json')))
const get=(r,n)=>{
 const list=r.records.filter(o=>o.name===n)
 assert.equal(list.length,1,'missing or duplicate '+n)
 return list[0].value
}
const [a,b]=['baseline','corrected'].map((mode,index)=>{
 const r=load(mode)
 assert(r.ok&&r.errors.length===0&&r.seed===424)
 assert.equal(get(r,'label'),mode)
 assert.deepEqual(r.viewport,[844,390])
 assert(/Metal/i.test(r.renderer.renderer)&&!/SwiftShader|llvmpipe|Software/i.test(r.renderer.renderer))
 assert.equal(get(r,'cliffWall'),plan.files[index].file+':171128')
 assert(get(r,'walk').walked>90&&get(r,'walk').after.screen==='raid')
 for(const k of ['idle','idle2']){
  const v=get(r,'warm-frames:'+k)
  assert(v.contract==='native-raf-v1'&&v.warmup===20&&v.raw.length===120&&v.summary.count===120)
  assert(v.summary.frame_ms.p50>0&&v.summary.frame_ms.p50<400&&v.summary.frame_ms.p95>0)
  if(k==='idle2')assert(v.summary.calls.p50>100)
 }
 for(const p of plan.poses)for(const kind of ['Before','After']){
  const v=get(r,'cliff'+kind+':'+p.view)
  assert.equal(v.digest,plan.files[index].digest)
  assert(v.key==='mountains/cliff_wall'&&v.face===p.target.face&&v.piece===p.target.piece&&v.distance<600)
  assert(v.world.every((u,i)=>Math.abs(u-p.target.centers[index][i])<.002&&Math.abs(u-v.hit[i])<.002))
  assert(v.projection[0]>=16&&v.projection[0]<=828&&v.projection[1]>=16&&v.projection[1]<=374)
 }
 return r
})
for(const p of plan.poses)for(const kind of ['Before','After']){
 const [x,y]=[a,b].map(r=>get(r,'cliff'+kind+':'+p.view))
 assert(x.weather===y.weather&&x.zoom===y.zoom&&x.face===y.face&&x.piece===y.piece)
 assert(x.cam.every((v,i)=>Math.abs(v-y.cam[i])<1),'camera drift')
 assert(Math.hypot(...x.world.map((v,i)=>v-y.world[i]))<.01,'paired cliff target drift')
}
console.log('Both native cliff bindings, traversal and complete repeated warm samples verified.')
