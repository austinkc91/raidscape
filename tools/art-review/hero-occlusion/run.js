const fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.webp':'image/webp','.svg':'image/svg+xml','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2'};
async function run({root,out,seed,scenario}){
 const errors=[],records=[];
 const srv=http.createServer((req,res)=>{try{let p=decodeURI(new URL(req.url,'http://localhost').pathname);if(p==='/')p='/index.html';if(p.includes('..'))throw Error('invalid');p=path.join(root,p);if(!p.startsWith(root+'/'))throw Error('invalid');let stat=fs.statSync(p);if(!stat.isFile())throw Error('not file');res.writeHead(200,{'Content-Type':mime[path.extname(p)]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-store'});fs.createReadStream(p).pipe(res)}catch{res.writeHead(404).end()}});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const native=process.env.NATIVE==='1'
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||(native?undefined:'/usr/bin/chromium'),args:native?['--enable-gpu','--use-angle=metal']:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 try{
 const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const page=await ctx.newPage()
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 page.on('console',e=>{if(e.type()==='error')console.error(e.text().slice(0,220))})
 await page.addInitScript(()=>{
  let n=475;
  Date.now=()=>1700000000424;
  Math.random=()=>((n=(1664525*n+1013904223)>>>0)/4294967296);
  performance.setResourceTimingBufferSize(8000)
  const raf=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);let seq=1000000000,queue=new Map();
  window.requestAnimationFrame=cb=>{const k=++seq;queue.set(k,cb);return k};window.cancelAnimationFrame=k=>queue.delete(k);
  window.realFrame=raf;window.resumeActualFrameLoop=()=>{window.requestAnimationFrame=raf;window.cancelAnimationFrame=cancel;const f=[...queue.values()];queue.clear();f.forEach(cb=>raf(cb));};
 })
 const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:250,timeout:120000})
 await page.goto('http://127.0.0.1:'+srv.address().port,{waitUntil:'domcontentloaded',timeout:90000});
 await wait(()=>window.__game?.deploy&&window.__game?.titleWorld);
 await page.evaluate(seed=>{RS.Save.completeOnboarding();__game.goHome();__game.deploy({region:'isle',seed})},seed);
 await wait(()=>__game.screen==='raid'&&RS.Scene3D.ready);
 const renderer=await page.evaluate(()=>{let g=RS.Scene3D.renderer.getContext();return {renderer:g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}})
 console.log('deployed',renderer);if(native)assert(/Metal/i.test(renderer.renderer)&&!/swiftshader|llvmpipe/i.test(renderer.renderer),'Metal required')
 const record=(name,value)=>{records.push({name,value});console.log(name,JSON.stringify(value).slice(0,150));fs.writeFileSync(out+'/records.json',JSON.stringify({renderer,errors,records},null,2))}
 const prep=await page.evaluate(async()=>{
  const g=__game,s=RS.Scene3D
  const rec=await new Promise(resolve=>RS.ModelLibrary.load("hero/adventurer",resolve))
  if(rec.status!=='ready')throw Error(rec.error)
  const rig=s._ensurePlayerRig(g.player)
  window.aimAt=(x,y,zoom)=>{
    if(g.world.isBlocked(x,y,g.player.r)) throw Error('teleport collision '+x+' '+y)
    g.debugTeleport(x,y,1.18)
    g.camera.snap(x,y)
    g.camera.zoomBy(zoom/g.camera.userZoom)
    s.syncCamera(g.camera)
  }
  aimAt(10924,8068,1)
  window.renderGame=(time=1.45)=>{
   s.render({mode:'raid',cam:g.camera,world:g.world,player:g.player,combat:g.combat,lootSys:g.lootSys,raid:g.raid,zones:g.raid.zones,activeZone:g.raid.activeZone,time})
  }
  window.syncRig=()=>s._updatePlayer(g.player,1.45)
  syncRig()
  return {root:rig.root.name,hero:rig.isHero,inventory:g.inventory.slots,weight:g.inventory.maxWeight,xyz:rig.root.position.toArray(),zoom:g.camera.userZoom,environment:RS.WorldLife.getEnvironment()}
 })
 record('prep',prep)
 const shot=async(label)=>{
  const {img,...meta}=await page.evaluate(()=>{
   const s=RS.Scene3D,g=__game,r=s.playerRig
   const info=s.renderer.info,auto=info.autoReset
   try{
    info.autoReset=false
    info.reset()
    renderGame()
   }finally{info.autoReset=auto}
   const palette=[]
   let skeleton
   r.root.traverseVisible(o=>{if(o.isSkinnedMesh)skeleton=o.skeleton})
   if(!skeleton)throw Error('No visible skinned hero')
   for(let i=0;i<skeleton.bones.length;i++){
    const bone=skeleton.bones[i]
    const expected=new THREE.Matrix4().multiplyMatrices(bone.matrixWorld,skeleton.boneInverses[i])
    const err=Math.max(...expected.elements.map((v,j)=>Math.abs(v-skeleton.boneMatrices[16*i+j])))
    const ndc=bone.getWorldPosition(new THREE.Vector3()).project(s.camera).toArray()
    palette.push({bone:bone.name,err,ndc})
   }
   const img=s.renderer.domElement.toDataURL().split(',')[1]
   const points=[0,35,70].map(y=>r.root.position.clone().add(new THREE.Vector3(0,y,0)).project(s.camera).toArray())
   return {img,points,palette,view:s.camera.matrixWorld.toArray(),projection:s.camera.projectionMatrix.toArray(),sun:s.dirLight.position.toArray(),weather:RS.WorldLife.getWeather(),zoom:g.camera.userZoom,world:r.root.position.toArray(),faded:s._occlFaded?.length||0,cue:s._occlActive,modelVisible:r.root.visible,drawCalls:s.renderer.info.render.calls,triangles:s.renderer.info.render.triangles,textures:s.renderer.info.memory.textures}
  })
  fs.writeFileSync(out+'/'+label+'.png',Buffer.from(img,'base64'));record('shot:'+label,meta)
  assert(meta.palette.length===18&&meta.palette.every(b=>b.err<.005&&b.ndc.every(x=>Math.abs(x)<1)),'Stale or offscreen skin palette')
  if(label==='N-occluded')assert(meta.faded||meta.cue,'no natural occlusion')
  assert(meta.modelVisible&&meta.points.every(p=>p.every(v=>Math.abs(v)<1)))
 }
 if(process.env.OCCLUSION_ONLY==='1'){
  await page.evaluate(async()=>{
   const lib=RS.ModelLibrary
   const pending=Object.keys(lib.assets).filter(k=>lib.get(k)?.status==='loading')
   await Promise.all(pending.map(k=>new Promise(resolve=>lib.load(k,resolve))))
  })
 }
 await shot('raid')
 await require('./scenario')({page,shot,record,assert,out})
 assert(!errors.length)
 record('complete',true)
 }finally{await browser.close();srv.close()}
}
const dir=process.argv[3]
fs.mkdirSync(dir,{recursive:true})
run({root:path.resolve(process.argv[2]),out:path.resolve(dir),seed:424}).catch(e=>{console.error(e);process.exitCode=1})
