#!/usr/bin/env node
// Re-run frozen fixture plus the clear side view with a native GPU broker.
// Usage: RAIDSCAPE_BROWSER_HARNESS=/abs/browser-harness.js node paired.js BASE CANDIDATE OUTPUT
'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const [base,candidate,out]=process.argv.slice(2).map(p=>path.resolve(p))
if(!base||!candidate||!out||base===candidate||fs.existsSync(out))throw Error('Expected distinct base, candidate, and fresh output directory')
const broker=require(process.env.RAIDSCAPE_BROWSER_HARNESS||path.join(require('node:os').homedir(),'raidscape-swarm/bin/browser-harness.js'))
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const manifest=require('./runtime-manifest.json').filter(o=>o.path.startsWith('assets/models/props/'))
assert.equal(manifest.length,4)
function check(){
 for(const row of manifest)assert.equal(hash(path.join(candidate,row.path)),row.sha256,row.path)
 assert.equal(hash(path.join(base,'assets/models/props/chest.glb')),'a4177cd5453d8dd3733f04b5299f3c8de147098d6aa6ff3f076ebc0e35c99789')
 assert.equal(hash(path.join(base,'assets/models/props/chest_lid.glb')),'c67d25112fbd0c50857bf140a774b1b801f6e94e61b483e2bb87c05047fbcc31')
 for(const file of ['js/scene3d.js','js/combat.js','js/loot.js','js/main.js','index.html','css/premium-journal.css'])assert.equal(hash(path.join(base,file)),hash(path.join(candidate,file)),file)
}
async function test(root,tag,fixture){
 check()
 const dir=path.join(out,tag)
 fs.mkdirSync(dir)
 const result=await broker.run({root,out:dir,seed:424,raid:true,nativeGPU:true,scenario:require('./'+fixture)})
 fs.writeFileSync(path.join(dir,'receipt.json'),JSON.stringify(result,null,2))
 assert.equal(result.ok,true)
 assert.equal(result.errors.length,0)
 assert.match(result.renderer.renderer,/Metal/)
 assert.deepEqual(result.viewport,[844,390])
 const fields=Object.fromEntries(result.records.map(r=>[r.name,r.value]))
 assert(fields.done&&fields.modalOpened&&fields.closeTapsUsed>=1)
 assert(fields.preShotGuard.modalHidden&&fields.preShotGuard.lidK>.985&&fields.preShotGuard.centerHit==='CANVAS')
 assert(fields.lootAfter.xp>fields.lootBefore.xp&&fields.lootAfter.xp===fields.lootAfterSettled.xp)
 for(const f of ['chest-closed-fixed-844x390.png','chest-open-fixed-844x390.png'])assert(fs.statSync(path.join(dir,f)).size>1000)
 if(root===candidate)for(const row of manifest)assert(fields.chestResourceFetches.some(e=>e.name===row.path.slice('assets/models/'.length)&&e.decoded===(row.runtime_bytes||row.bytes)))
 for(const k of ['closed','open']){
  const w=fields['warm-frames:'+k]
  assert.equal(w.raw.length,120);assert.equal(w.warmup,20)
  assert(w.raw.every(r=>r.ms>0&&r.triangles>0&&r.calls>0))
 }
 check()
 return fields
}
;(async()=>{
 fs.mkdirSync(out)
 for(const fixture of ['clear-29f.js','original-29f.js']){
  const b=await test(base,'base-'+fixture,fixture)
  const c=await test(candidate,'candidate-'+fixture,fixture)
  assert.equal(b.target.x,c.target.x);assert.equal(b.target.y,c.target.y)
  assert.deepEqual(b.lootAfter,c.lootAfter)
  for(const k of ['closed','open']){
   const bw=b['warm-frames:'+k],cw=c['warm-frames:'+k]
   assert.deepEqual(bw.start.player,cw.start.player)
   assert(bw.start.camera.every((v,i)=>Math.abs(v-cw.start.camera[i])<2))
   if(fixture.startsWith('clear'))assert.equal(b['weather-'+k],c['weather-'+k])
  }
  fs.writeFileSync(path.join(out,fixture+'-matched.json'),JSON.stringify({base:b,candidate:c},null,2))
 }
 console.log('Raw pairs recorded. Inspect both screenshots and warm frame deltas before release.')
})().catch(e=>{console.error(e);process.exitCode=1})
