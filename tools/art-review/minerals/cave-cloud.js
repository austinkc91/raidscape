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
  window.__realFrame=raf;
  window.resumeActualFrameLoop=()=>{window.requestAnimationFrame=raf;window.cancelAnimationFrame=cancel;const f=[...queue.values()];queue.clear();f.forEach(cb=>raf(cb));};
 })
 const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:250,timeout:300000})
 await page.goto('http://127.0.0.1:'+srv.address().port,{waitUntil:'domcontentloaded',timeout:200000});
 await wait(()=>window.__game?.deploy&&window.__game?.titleWorld);
 const k='dungeons/crystal_cluster',uri='assets/models/'+k+'.glb'
 const expected=process.env.NEW==='1'?require('./30g.json').files[uri].sha256:'ea2610efd5257b30305ccbbb511141fbe99bd025fef31ad10dfbb91546d6c6d0'
 const sha=await page.evaluate(async u=>{
   const r=await fetch(u);if(!r.ok)throw Error(u)
   return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')
 },uri)
 assert.equal(sha,expected)
 await page.evaluate(seed=>{RS.Save.completeOnboarding();__game.goHome();__game.deploy({region:'isle',seed})},seed)
 await wait(()=>__game.screen==='raid'&&RS.Scene3D.ready)
 assert(await page.evaluate(()=>__game.debugEnterDungeon('gloomfang_cave')))
 await wait(()=>__game.insideDungeon&&RS.ModelLibrary.isReady('dungeons/crystal_cluster'))
 await page.evaluate(async()=>{
   const l=RS.ModelLibrary
   await Promise.all(Object.keys(l.assets).filter(k=>l.get(k)?.status==='loading').map(id=>new Promise(resolve=>l.load(id,resolve))))
 })
 await page.evaluate(()=>{RS.Scene3D.syncCamera(__game.camera)})
 console.log("world and camera initialized")
 await page.mouse.move(422,300);await page.mouse.wheel(0,-500)
 await page.waitForFunction(()=>Math.abs(__game.camera.userZoom-1.85)<1e-6,null,{polling:200,timeout:10000})
 const {image,...data}=await page.evaluate(k=>{
  const g=__game,s=RS.Scene3D,w=g.world,cam=g.camera,model=RS.ModelLibrary.get(k)
  if(!g.debugTeleport(735,538,Math.atan2(-68,-95)))throw Error('teleport')
  const frame=()=>s.render({mode:'raid',cam,world:w,player:g.player,combat:g.combat,lootSys:g.lootSys,raid:g.raid,zones:g.raid.zones,activeZone:g.raid.activeZone,time:2.2})
  frame()
  const draws=[],restore=[]
  s.scene.traverseVisible(o=>{if(o.geometry!==model.geometry)return
   const old=o.onAfterRender; o.onAfterRender=function(...args){if(args[2]===s.camera)draws.push(o.count);return old.apply(this,args)}
   restore.push(()=>o.onAfterRender=old)
  })
  frame();restore.forEach(fn=>fn())
  const origin=s.camera.position.clone(),aim=new THREE.Vector3(640,34,470),ray=new THREE.Raycaster(origin,aim.clone().sub(origin).normalize(),1,origin.distanceTo(aim)+80)
  const all=[]
  s.scene.traverseVisible(o=>{if(o.isMesh)all.push(o)})
  const hits=ray.intersectObjects(all,false).slice(0,12).map(h=>({target:h.object.geometry===model.geometry,face:h.faceIndex,instance:h.instanceId,distance:h.distance,point:h.point.toArray(),name:h.object.name,mat:[].concat(h.object.material).map(m=>[m.name,m.opacity])}))
  return {image:s.renderer.domElement.toDataURL().split(',')[1],w:w.id,seed:w.seed,draws,hits,weather:RS.WorldLife.getWeather(),sun:s.dirLight.position.toArray(),hero:{...s.playerScreen(g.player)},target:s.screenAt(640,470,34,{}),blocked:w.isBlocked(735,538,g.player.r),occupied:w.isBlocked(640,470,4),enemies:g.combat.enemies.length,nearestEnemy:Math.min(...g.combat.enemies.map(e=>Math.hypot(e.x-735,e.y-538))),zoom:cam.userZoom,camera:s.camera.matrixWorld.toArray(),projection:s.camera.projectionMatrix.toArray(),tris:model.geometry.attributes.position.count/3}
 },k)
 fs.writeFileSync(out+'/cave.png',Buffer.from(image,'base64'));fs.writeFileSync(out+'/cave.json',JSON.stringify({sha,errors,bad,...data},null,2))
 console.log(data.draws,data.hits[0],data.hero,data.target,data.nearestEnemy,data.seed)
 assert.equal(data.seed,3775752668);assert(!data.blocked&&data.occupied&&data.hero.ok&&data.target.ok);assert(data.draws.length&&data.hits[0]?.target);assert.deepEqual(errors,[]);assert.deepEqual(bad,[])
 }finally{await browser.close();srv.close()}
}
run({root:path.resolve(process.argv[2]),out:path.resolve(process.argv[3]),seed:424}).catch(e=>{console.error(e);process.exitCode=1})
