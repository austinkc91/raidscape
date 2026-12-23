const fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.webp':'image/webp','.svg':'image/svg+xml','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2'};
async function run({root,out,seed,scenario,nativeGPU=false}){
 const errors=[],records=[];
 const srv=http.createServer((req,res)=>{try{let p=decodeURI(new URL(req.url,'http://localhost').pathname);if(p==='/')p='/index.html';if(p.includes('..'))throw Error('invalid');p=path.join(root,p);if(!p.startsWith(root+'/'))throw Error('invalid');let stat=fs.statSync(p);if(!stat.isFile())throw Error('not file');res.writeHead(200,{'Content-Type':mime[path.extname(p)]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-store'});fs.createReadStream(p).pipe(res)}catch{res.writeHead(404).end()}});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||(nativeGPU?undefined:'/usr/bin/chromium'),args:nativeGPU?['--enable-gpu','--use-angle=metal']:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 try{
 const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:process.env.OFFLINE?'allow':'block'});
 const page=await ctx.newPage()
 const bad=[]
 page.on('response',r=>{if(r.status()>=400)bad.push([r.status(),r.url()])})
 page.on('requestfailed',r=>bad.push([r.failure().errorText,r.url()]))
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 page.on('console',e=>{if(e.type()==='error')console.error(e.text().slice(0,220))})
 await page.addInitScript(()=>{
  let n=475;
  Date.now=()=>1700000000424;
  Math.random=()=>((n=(1664525*n+1013904223)>>>0)/4294967296);
  performance.setResourceTimingBufferSize(8000)
  const raf=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);let seq=1000000000,queue=new Map();
  window.requestAnimationFrame=cb=>{const k=++seq;queue.set(k,cb);return k};window.cancelAnimationFrame=k=>queue.delete(k);
  window.resumeActualFrameLoop=()=>{window.requestAnimationFrame=raf;window.cancelAnimationFrame=cancel;const f=[...queue.values()];queue.clear();f.forEach(cb=>raf(cb));};
 })
 const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:250,timeout:120000})
 await page.goto('http://127.0.0.1:'+srv.address().port,{waitUntil:'domcontentloaded',timeout:90000});
 await wait(()=>window.__game?.deploy&&window.__game?.titleWorld);
 if(process.env.OFFLINE){
   await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true))
   await ctx.setOffline(true)
   await page.reload({waitUntil:'domcontentloaded'})
   await wait(()=>window.__game?.deploy&&window.__game?.titleWorld);
   const offline=await page.evaluate(async()=>{
    let out={}
    for(const key of await caches.keys()){
      const cache=await caches.open(key)
      for(const req of await cache.keys()){
        if(/\/mob_.*\.glb$/.test(req.url)){
         const resp=await fetch(req.url);if(!resp.ok)throw Error(req.url)
         out[req.url.split('/').pop()]=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await resp.arrayBuffer()))).map(i=>i.toString(16).padStart(2,'0')).join('')
        }
      }
    }
    return {cache:await caches.keys(),hashes:out,offline:!navigator.onLine,controlled:!!navigator.serviceWorker.controller}
   })
   console.log(offline);assert.equal(Object.keys(offline.hashes).length,8);assert(offline.controlled&&offline.offline)
   for(const [k,v] of Object.entries(offline.hashes))assert.equal(v,require('crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'assets/models/enemies',k))).digest('hex'))
   fs.writeFileSync(out+'/offline.json',JSON.stringify(offline,null,2))
 }
 await page.evaluate(seed=>{RS.Save.completeOnboarding();__game.goHome();__game.deploy({region:'isle',seed})},seed);
 await wait(()=>__game.screen==='raid'&&RS.Scene3D.ready);
 const renderer=await page.evaluate(()=>{let g=RS.Scene3D.renderer.getContext();return {renderer:g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}})
 console.log('deployed',renderer)
 if(nativeGPU)assert(/Metal/i.test(renderer.renderer)&&!/SwiftShader|llvmpipe/i.test(renderer.renderer),'Real Metal renderer required')
 await page.evaluate(v=>{window.settleFirst=v},process.env.SETTLE==="1")
 const setup=await page.evaluate(async()=>{
   const g=__game,s=RS.Scene3D,w=g.world,cam=g.camera
   const ids=['mob_goblin','mob_skeleton','mob_bandit','mob_wolf','mob_troll','mob_frost_giant','mob_wraith','mob_dark_knight']
   const kinds=['goblin','skeleton','raider','wolf','golem','golem','wraith','cultist']
   const candidates=[]
   for(let y=7980;y<8750;y+=24)for(let x=10900;x<12700;x+=24){
    if(w.isBlocked(x,y,18))continue
    let bad=0,ys=[]
    for(let i=-4;i<=4;i++)for(let d=-180;d<=80;d+=32){
      if(w.isBlocked(x+72*i,y+d,25))bad++
      ys.push(s.meshHeightRaw(x+72*i,y+d))
    }
    candidates.push([bad*5+Math.max(...ys)-Math.min(...ys),x,y])
   }
   let [,px,py]=candidates.sort((a,b)=>a[0]-b[0])[0]; py+=40
   g.debugTeleport(px,py,-Math.PI/2);cam.snap(px,py)
   const actors=kinds.map((k,i)=>{
    const x=px+(i-3.5)*60,y=py-91
    const e=k==='wolf'?{kind:k,x,y,alive:true,scale:1,windup:-1}:new RS.Enemy(k,x,y,RS.U.mulberry32(42+i),w)
    if(i===4)e.zoneTier=RS.ZONE_TIERS.safe
    if(i===5)e.name='Frostbound Colossus'
    if(i===7)e.elite=true
    e.angle=1.12;e.phase=0
    return e
   })
   window.actors=actors;window.ids=ids
   await Promise.all(ids.map(id=>new Promise(resolve=>RS.ModelLibrary.load('enemies/'+id,rec=>resolve(rec.status)))))
   window.traceFrames=[]
   const seen=new Set()
   window.sceneFrame=(time=1.3)=>{
    const l=RS.ModelLibrary, entries=Object.keys(l.assets),loaded=entries.filter(id=>l.isReady(id))
    const geos=new Map(),first=[],orig=THREE.BufferGeometry.prototype.addEventListener,prev=s.renderer.info.memory.geometries
    for(const id of loaded){
     const rec=l.get(id)
     if(rec.geometry)geos.set(rec.geometry,id)
     rec.scene?.traverse(o=>{if(o.geometry)geos.set(o.geometry,id+' '+o.name)})
    }
    THREE.BufferGeometry.prototype.addEventListener=function(type,cb){
     if(type==='dispose'&&!seen.has(this)){seen.add(this);first.push(this)}
     return orig.call(this,type,cb)
    }
    s.render({mode:'raid',cam,world:w,player:g.player,combat:Object.assign(Object.create(g.combat),{enemies:actors}),lootSys:g.lootSys,raid:g.raid,zones:g.raid.zones,activeZone:g.raid.activeZone,time})
    THREE.BufferGeometry.prototype.addEventListener=orig
    const names=new Map()
    s.scene.traverse(o=>{if(o.geometry)names.set(o.geometry,[o.name,o.type,o.parent?.name,o.material?.name,o.isInstancedMesh?o.count:0])})
    traceFrames.push({prev,total:s.renderer.info.memory.geometries,ready:loaded.length,hero:l.isReady('hero/adventurer'),first:first.map(g=>({id:geos.get(g),object:names.get(g),type:g.type,vertices:g.attributes.position?.count,indices:g.index?.count}))})
   }
   window.capture=()=>{
    sceneFrame()
    const stats=actors.map((e,i)=>{
     const pool=s.enemyGlbs[ids[i]],rig=pool?.bound.get(e)
     if(!rig||!rig.root.visible)throw Error('No rig '+ids[i])
     const point=rig.root.position.clone().project(s.camera)
     let skin=0,images=0
     rig.root.traverse(o=>{if(o.isSkinnedMesh){skin++;if(o.material.map?.image?.width)images++}})
     return {id:ids[i],radius:e.r??null,blocked:e.r==null?null:w.isBlocked(e.x,e.y,e.r),pos:rig.root.position.toArray(),scale:rig.root.scale.x,ndc:point.toArray(),clips:Object.keys(rig.actions),skin,images}
    })
    return {image:s.renderer.domElement.toDataURL().split(',')[1],stats,view:s.camera.matrixWorld.toArray(),proj:s.camera.projectionMatrix.toArray(),environment:RS.WorldLife.getEnvironment(),weather:RS.WorldLife.getWeather(),sun:s.dirLight.position.toArray(),zoom:cam.userZoom}
   }
   if(window.settleFirst){
     const l=RS.ModelLibrary
     const pending=Object.keys(l.assets).filter(id=>l.get(id)?.status==='loading')
     await Promise.all(pending.map(id=>new Promise(resolve=>l.load(id,resolve))))
   }
   sceneFrame()
   return {px,py,weather:RS.WorldLife.getWeather(),roster:Object.keys(RS.ENEMY_TYPES)}
 })
 console.log(setup)
 await wait(()=>ids.every(id=>RS.Scene3D.enemyGlbs[id]?.ready))
 await page.evaluate(async()=>{
   const lib=RS.ModelLibrary
   for(let i=0;i<3;i++){
     const pending=Object.keys(lib.assets).filter(k=>lib.get(k)?.status==='loading')
     await Promise.all(pending.map(k=>new Promise(resolve=>lib.load(k,resolve))))
     sceneFrame()
   }
 })
 await page.evaluate(()=>sceneFrame())
 await page.waitForTimeout(550)
 const {image,...meta}=await page.evaluate(()=>{
    const lib=RS.ModelLibrary,s=RS.Scene3D, models={}, geo=new Map(),active=new Set(),maps=new Set(),mobGeo=new Set(), records=[]
    for(const id of Object.keys(lib.assets)){
     const rec=lib.get(id),status=rec?.status||'unrequested'
     ;(models[status]??=[]).push(id)
     if(rec?.geometry)geo.set(rec.geometry,id)
    }
    ids.forEach((id,i)=>s.enemyGlbs[id].bound.get(actors[i]).root.traverse(o=>{if(o.isSkinnedMesh){mobGeo.add(o.geometry);if(o.material.map)maps.add(o.material.map)}}))
    const restore=[]
    s.scene.traverse(o=>{
     if(!o.geometry)return
     const cb=o.onAfterRender
     o.onAfterRender=function(...params){
       if(params[2]===s.camera){
        active.add(o.geometry)
        records.push({name:geo.get(o.geometry)||o.name||o.parent?.name||'',kind:o.type,verts:o.geometry.attributes.position?.count,indices:o.geometry.index?.count,enemy:mobGeo.has(o.geometry),instances:o.isInstancedMesh?o.count:1})
       }
       return cb?.apply(this,params)
     }
     restore.push(()=>o.onAfterRender=cb)
    })
    const val=capture()
    restore.forEach(f=>f())
    return {...val,traceFrames,models,records,active:active.size,enemyGeometries:[...active].filter(g=>mobGeo.has(g)).length,enemyMaps:maps.size,memory:{...s.renderer.info.memory},render:{...s.renderer.info.render}}
 })
 console.log('measured',Object.fromEntries(Object.entries(meta.models).map(([k,v])=>[k,v.length])),meta.active,meta.enemyGeometries,meta.enemyMaps,meta.memory,meta.render)

 fs.writeFileSync(out+'/raid.png',Buffer.from(image,'base64'))
 fs.writeFileSync(out+'/raid.json',JSON.stringify({setup,...meta},null,2))
 for(let row of meta.stats){assert(!row.blocked,row.id+' collision');assert.equal(row.skin,2);assert.equal(row.clips.length,8);assert(row.ndc.every(v=>Math.abs(v)<1))}
 if(scenario){
   await page.evaluate(()=>{__game.combat.enemies=actors.filter(e=>e.kind!=='wolf');resumeActualFrameLoop()})
   await scenario({page,assert,record:(name,value)=>records.push({name,value})})
 }
 fs.writeFileSync(out+'/resources.json',JSON.stringify({errors,bad,renderer},null,2))
 assert(!errors.length);assert.equal(meta.models.ready.length,184);assert(!meta.models.error&&!meta.models.loading);assert.equal(meta.enemyGeometries,16)
 return {renderer,errors,records}
 }finally{await browser.close();srv.close()}
}
module.exports={run}
if(require.main===module)run({root:path.resolve(process.argv[2]),out:path.resolve(process.argv[3]),seed:424,nativeGPU:process.env.NATIVE==="1"}).catch(e=>{console.error(e);process.exitCode=1})
