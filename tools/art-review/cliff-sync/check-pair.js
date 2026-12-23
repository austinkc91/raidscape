'use strict'
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),plan=require('./plan.json')
const {slots,validateExposure}=require('./shutter.js')
const receipts=[]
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
 const walk=get(r,'walk')
 assert(walk.walked>90&&walk.after.screen==='raid'&&walk.after.alive&&walk.after.x>walk.before.x)
 assert(!walk.before.keyD&&!walk.after.keyD&&walk.heldMs>=1595)
 assert(walk.samples.length>=2&&walk.samples.every(p=>p.keyD&&p.alive&&p.screen==='raid'))
 assert(walk.samples.some(p=>p.x>walk.before.x))
 assert(Math.abs(walk.walked-Math.hypot(walk.after.x-walk.before.x,walk.after.y-walk.before.y))<.00001)
 assert.deepEqual(get(r,'clockPlan'),slots)
 for(const name of ['pinecrest-southwall','pinecrest-arch-joins','pinecrest-eastwall','pinecrest-wall-backside','frostpeak-westwall','frostpeak-joins','frostpeak-backside','pinecrest-walked']){
   const q=get(r,'quiet:'+name)
   assert(q.clear>=4&&!q.floats&&!q.active.length)
   q.keys.forEach((key,i)=>assert.deepEqual(key,get(r,'tutorialKeyU:'+name+':'+(i+1))))
 }
 for(const p of plan.poses){
   const name=p.view,edge=get(r,'clockEdge:'+name),v=get(r,'visual-proof:'+name+'-vis')
   const timing=validateExposure(p,edge,v)
   const brief=get(r,'coherent:'+name)
   assert(brief.slot===timing.slot&&brief.file===v.file)
   const file=path.join(process.argv[2],mode,v.file)
   const png=fs.readFileSync(file)
   assert(png.readUInt32BE(0)===0x89504e47&&png.readUInt32BE(16)===844&&png.readUInt32BE(20)===390)
   for(const shot of [v.before,v.after]){
    assert(shot.target.world.every((x,i)=>Math.abs(x-p.target.centers[index][i])<.002))
   }
   receipts.push({mode,name,face:p.target.face,...timing,shutterWallMs:get(r,'shutterWallMs:'+name),file:v.file})
 }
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
fs.writeFileSync(path.join(process.argv[2],'coherence.json'),JSON.stringify(receipts,null,2))
console.log('Both native cliff bindings, traversal and complete repeated warm samples verified.')
