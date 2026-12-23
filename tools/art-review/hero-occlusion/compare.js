'use strict';
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
function compare(output,native){
 const load=(dir)=>{
  const result=JSON.parse(fs.readFileSync(path.join(output,dir,'records.json')))
  const data=Object.fromEntries(result.records.map(o=>[o.name,o.value]))
  assert.equal(result.errors.length,0);assert.equal(data.complete,true)
  if(native)assert(/Metal/i.test(result.renderer.renderer)&&!/swiftshader|llvmpipe/i.test(result.renderer.renderer))
  return data
 }
 const a=load('before'),b=load('candidate')
 assert.deepEqual(a.prep.environment,b.prep.environment)
 assert.deepEqual(a.hero.mounts,b.hero.mounts);assert.deepEqual(a.hero.bones,b.hero.bones)
 assert.deepEqual(a['K-loadout'],b['K-loadout']);assert.deepEqual(a['M-clips'],b['M-clips'])
 const shots=[],timing={}
 for(let k of Object.keys(b).filter(k=>k.startsWith('shot:'))){
  for(let prop of ['world','view','projection','zoom','sun','weather','points'])assert.deepEqual(a[k][prop],b[k][prop],k+' '+prop)
  shots.push(k)
 }
 for(let k of process.env.OCCLUSION_ONLY==='1'?['occluded']:['bare','leather','metal','robe','mixed','occluded']){
  const f=a['warm:'+k],g=b['warm:'+k]
  assert.equal(f.count,g.count);assert.equal(f.warmup,g.warmup)
  assert.deepEqual(f.xyz,g.xyz);assert.deepEqual(f.gear,g.gear)
  if(native){assert.equal(f.count,120);assert.equal(f.warmup,20)}
  const stats=r=>({p50Ms:r.p50,p95Ms:r.p95,maxCalls:Math.max(...r.metrics.map(m=>m.calls)),maxTriangles:Math.max(...r.metrics.map(m=>m.triangles)),maxTextures:Math.max(...r.metrics.map(m=>m.textures)),rigBody:r.rigBody})
  timing[k]={before:stats(f),after:stats(g),p50ChangePct:100*(g.p50/f.p50-1),p95ChangePct:100*(g.p95/f.p95-1)}
 }
 const result={native,shots,timing}
 console.log(JSON.stringify(result,null,2))
 fs.writeFileSync(path.join(output,'comparison.json'),JSON.stringify(result,null,2))
}
module.exports=compare
if(require.main===module)compare(process.argv[2]||'.',false)
