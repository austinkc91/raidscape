#!/usr/bin/env node
// Run with a real broker. Native renderer, canonical poses and full HUD are mandatory.
// RAIDSCAPE_BROWSER_HARNESS=/abs/browser-harness.js node paired.js BASE CANDIDATE FRESH_OUT
'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const [base,candidate,out]=process.argv.slice(2).map(v=>path.resolve(v))
if(!base||!candidate||!out||base===candidate||fs.existsSync(out))throw Error('Need unique BASE, CANDIDATE and fresh OUT')
const broker=require(process.env.RAIDSCAPE_BROWSER_HARNESS||path.join(require('node:os').homedir(),'raidscape-swarm/bin/browser-harness.js'))
const poses=require('./positions.json'),manifest=require('./verified.json'),seed=29003
const ids=['cottage_thatch','cottage_slate','cottage_red','cottage_ruined','guardhouse','library_hall','chapel','wizard_tower'].map(k=>'buildings/'+k)
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const check=()=>{
 for(const [file,row] of Object.entries(manifest)){
  if(row.old)assert.equal(hash(path.join(base,file)),row.old.sha256,file)
  assert.equal(hash(path.join(candidate,file)),(row.new||row).sha256,file)
 }
 for(const file of ['js/scene3d.js','js/input.js','js/camera.js','js/combat.js','js/main.js','index.html'])assert.equal(hash(path.join(base,file)),hash(path.join(candidate,file)),file)
}
const scenario=side=>async({page,waitFor,teleport,delay,visualShot,warmFrames,record})=>{
 await waitFor(()=>window.__game?.screen==='raid'&&RS.Scene3D?.ready&&__game.player?.alive)
 // Browser-side predicate only, actual ModelLibrary API and geometry identity.
 await page.waitForFunction(ids=>ids.every(k=>['ready','error'].includes(RS.ModelLibrary.get(k)?.status)),{timeout:120000},ids)
 const models=await page.evaluate(ids=>Object.fromEntries(ids.map(id=>{
  const rec=RS.ModelLibrary.get(id)
  if(rec.status!=='ready')throw Error(id+' model '+rec.status)
  const a=rec.materials[0]
  return [id,{tris:rec.geometry.attributes.position.count/3,maps:Object.fromEntries(['map','normalMap','emissiveMap'].filter(k=>a[k]).map(k=>[k,[a[k].image.width,a[k].image.height]]))}]
 })),ids)
 record('loaded',models)
 for(const id of ids){
  assert.equal(models[id].tris,manifest['assets/models/'+id+'.glb'][side].tris)
  if(side==='new')assert.deepEqual(models[id].maps,{map:[1536,1536],normalMap:[1024,1024],emissiveMap:[1536,1536]})
 }
 await page.mouse.move(422,195)
 await page.mouse.wheel({deltaY:240})
 await waitFor(()=>__game.camera.userZoom===.7)
 const env=await page.evaluate(seed=>{
  const g=__game,w=RS.WorldLife
  w.startRaid({world:g.world,player:g.player,combat:g.combat,raid:g.raid,lootSys:g.lootSys,seed})
  const orig=w.update
  w.update=function(dt,ctx){return orig.call(this,0,ctx)}
  return w.getEnvironment()
 },seed)
 record('environment',env)
 for(const id of ids){
  const p=poses[id],key=id.split('/')[1]
  assert(p&&Number.isFinite(p.px))
  await teleport(p.px,p.pz,p.a)
  // Leave camera follow, HUD and actors live. Record a failure if they never settle.
  let calm=0
  for(let j=0;j<50&&calm<3;j++){
   await delay(500)
   const ok=await page.evaluate(p=>{
    const g=__game,s=RS.Scene3D,h=s.playerScreen(g.player)
    const active=[...document.querySelectorAll('#hint,#world-event-banner,#rare-whisper,#levelup-banner,.modal-backdrop,.rs-ca-modal,#rotate-overlay')].some(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden'&&+getComputedStyle(el).opacity>.02)
    return g.screen==='raid'&&g.player.alive&&g.camera.userZoom===.7&&Math.hypot(g.player.x-p.px,g.player.y-p.pz)<2&&!active&&!RS.Render.getFloatRects().length&&h.ok&&h.x>60&&h.x<784&&h.headY>40&&h.feetY<350
   },p)
   calm=ok?calm+1:0
  }
  assert(calm===3,key+' player/camera/HUD failed to settle')
  const state=await page.evaluate(({id,p})=>{
   const r=RS.ModelLibrary.get(id),s=RS.Scene3D,g=__game,w=g.world,T=THREE
   if(w.isBlocked(g.player.x,g.player.y,g.player.r||16))throw Error('blocked approach')
   const mat=new T.Matrix4(),points=[],v=new T.Vector3()
   for(const mesh of s.propGroup.children)if(mesh.geometry===r.geometry&&mesh.isInstancedMesh&&mesh.visible){
    for(let i=0;i<mesh.count;i++){
     mesh.getMatrixAt(i,mat)
     if(Math.hypot(mat.elements[12]-p.x,mat.elements[14]-p.z)>.05)continue
     const pos=r.geometry.attributes.position
     let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
     for(let i=0;i<pos.count;i++){
      v.fromBufferAttribute(pos,i).applyMatrix4(mat).project(s.camera)
      const x=(1+v.x)*422,y=(1-v.y)*195
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
     }
     const grid=[]
     for(let i=-240;i<=240;i+=12)for(let j=-240;j<=240;j+=12)grid.push(+w.isBlocked(p.x+i,p.z+j,g.player.r||16))
     const focus=[p.x,p.y+Math.min(85,(r.bounds.max.y-r.bounds.min.y)*p.scale*.3),p.z]
     v.fromArray(focus).project(s.camera)
     return {matrix:mat.toArray(),camera:s.camera.matrixWorld.toArray(),hero:{...s.playerScreen(g.player)},sun:s.dirLight.position.toArray(),env:RS.WorldLife.getEnvironment(),grid,focus,focusPixel:[(1+v.x)*422,(1-v.y)*195],bounds:[left,right,top,bottom],whole:left>=0&&top>=0&&right<=844&&bottom<=390}
    }
   }
   throw Error('expected visible instance missing for '+id)
  },{id,p})
  record('frame-'+key,state)
  assert(state.focusPixel[0]>0&&state.focusPixel[0]<844&&state.focusPixel[1]>0&&state.focusPixel[1]<390,'building anchor outside viewport')
  const shot=await visualShot(key,{label:key+'-844x390',world:state.focus})
  assert.equal(shot.file,key+'-844x390.png')
  record('proof-'+key,{file:shot.file,hero:shot.after.heroScreen,target:shot.after.target.screen})
  const perf=await warmFrames(key,{count:120,warmup:20})
  assert(perf.samples>=100)
 }
}
async function test(root,side){
 check()
 const dir=path.join(out,side)
 fs.mkdirSync(dir)
 const result=await broker.run({root,out:dir,seed,raid:true,nativeGPU:true,scenario:scenario(side)})
 fs.writeFileSync(path.join(dir,'receipt.json'),JSON.stringify(result,null,2))
 assert.equal(result.ok,true);assert.equal(result.errors.length,0)
 assert.match(result.renderer.renderer,/Metal/);assert.deepEqual(result.viewport,[844,390])
 const fields=Object.fromEntries(result.records.map(r=>[r.name,r.value]))
 for(const id of ids){
  const key=id.split('/')[1],w=fields['warm-frames:'+key]
  assert.equal(w.raw.length,120);assert.equal(w.warmup,20)
  assert(w.raw.every(r=>r.ms>0&&r.triangles>0&&r.calls>0))
  assert(fs.statSync(path.join(dir,key+'-844x390.png')).size>1000)
 }
 check();return fields
}
;(async()=>{
 fs.mkdirSync(out)
 const a=await test(base,'old'),b=await test(candidate,'new')
 const clipped=[]
 for(const id of ids){
  const name=id.split('/')[1]
  const A=a['frame-'+name],B=b['frame-'+name]
  assert.deepEqual(A.matrix,B.matrix);assert.deepEqual(A.env,B.env);assert.deepEqual(A.grid,B.grid)
  assert(A.camera.every((x,i)=>Math.abs(x-B.camera[i])<1))
  assert(A.sun.every((x,i)=>Math.abs(x-B.sun[i])<2))
  assert.deepEqual(a['warm-frames:'+name].start.player,b['warm-frames:'+name].start.player)
  if(!A.whole||!B.whole)clipped.push(id)
 }
 fs.writeFileSync(path.join(out,'paired.json'),JSON.stringify({a,b,clipped},null,2))
 console.log('Review actual screenshots, clipping and warm frame medians before release. Full silhouettes clipped:',clipped)
})().catch(e=>{console.error(e);process.exitCode=1})
