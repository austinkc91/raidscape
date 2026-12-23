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
 const pins=require('./pins.json')
 const save=(n,obj)=>fs.writeFileSync(path.join(out,n+'.json'),JSON.stringify(obj,null,2))
 const hashes=await page.evaluate(async paths=>{
  let hashes={}
  for(let p of paths){
   const r=await fetch(p,{cache:'no-store'})
   if(!r.ok)throw Error(p)
   hashes[p]=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('')
  }
  return hashes
 },Object.keys(pins).filter(p=>!process.env.BEFORE||p.endsWith('.glb')))
 save('served',hashes)
 if(!process.env.BEFORE)assert.deepEqual(hashes,pins)
 await page.evaluate(seed=>{RS.Save.completeOnboarding();__game.goHome();__game.deploy({region:'isle',seed})},seed)
 await wait(()=>__game.screen==='raid'&&RS.Scene3D.ready)
 const renderer=await page.evaluate(()=>{const gl=RS.Scene3D.renderer.getContext();return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)})
 save('renderer',{renderer})
 if(nativeGPU)assert.match(renderer,/Metal/i)
 console.log(renderer)
 for(let [kind,id] of [['cave','sunken_hollow'],['crypt','haven_crypts'],['mine','stone_mine']]){
  const setup=await page.evaluate(async([kind,id])=>{
   const g=__game,s=RS.Scene3D
   if(g.insideDungeon)g.debugExitDungeon()
   if(!g.enterDungeon({dungeonId:id}))throw Error('dungeon entry '+id)
   const w=g.world,cam=g.camera
   const removed=g.combat.enemies.length
   g.combat.enemies.length=0
   const ids=['wall','pillar','arch_doorway','arch_exit','wall_low','corner'].map(key=>'dungeons/'+key+'_'+kind)
   const loaded=await Promise.all(ids.map(key=>new Promise(resolve=>RS.ModelLibrary.load(key,rec=>resolve({key,status:rec.status,file:rec.file})))))
   const collide=(x,y)=>w.isBlocked(x,y,g.player.r||15)
   const clearance=[820,1160,1640].map(c=>({y:c,blocked: Array.from({length:81},(_,i)=>c-40+i).filter(y=>collide(1200,y))}))
   const posts=[[1080,820],[1320,820],[1080,1160],[1320,1160],[1040,1680],[1360,1680],[235,650],[2165,650]].map(([x,y])=>({x,y,blocked:collide(x,y)}))
   window.frameKit=(time=2.2)=>s.render({mode:'raid',cam,world:w,player:g.player,combat:g.combat,lootSys:g.lootSys,raid:g.raid,zones:g.raid.zones,activeZone:g.raid.activeZone,time})
   window.poseKit=([x,y,zoom,angle])=>{
    cam.zoomBy(zoom/cam.userZoom)
    g.debugTeleport(x,y,angle)
    frameKit()
    g.debugTeleport(x,y,angle)
    frameKit()
    const pr=s.playerScreen(g.player)
    const faded=(s._occlFaded||[]).map(o=>({count:o.count,saved:!!o.userData._occlOrigMat,orig:o.userData._occlOrigMat?.name,ghosts:o.userData._occlGhostMats.map(m=>[m.opacity,m.transparent,m.depthWrite])}))
    const origin=s.camera.position,root=s.playerRig.root.position
    const v=root.clone();v.y+=34;v.sub(origin)
    const ray=new THREE.Raycaster(origin,v.clone().normalize(),1,v.length()-55)
    let hits=[],mats={},legacy=0,rows={}
    s.scene.traverse(o=>{
     if(!o.isMesh)return
     const mat=[].concat(o.material)[0]
     if(mat?.map?.image?.src?.includes('dungeon_atlas.png'))legacy++
     if(!o.isInstancedMesh)return
     const typ=ids.find(key=>RS.ModelLibrary.get(key).geometry===o.geometry)
     if(!typ&&mat?.name!=='RS_Dungeon_Kit')return
     const k=typ||'unmatched'
     mats[k]={name:mat.name,opacity:mat.opacity,transparent:mat.transparent,albedo:mat.map?.image?.width,normal:mat.normalMap?.image?.width}
     if(!o.geometry.boundingBox)o.geometry.computeBoundingBox()
     const list=rows[k]??=[]
     for(let i=0;i<o.count;i++){
      const matrix=new THREE.Matrix4()
      o.getMatrixAt(i,matrix)
      const box=o.geometry.boundingBox.clone().applyMatrix4(matrix.premultiply(o.matrixWorld))
      list.push({min:box.min.toArray(),max:box.max.toArray(),visible:o.visible})
     }
    })
    for(const o of [...s._propMeshes,...s._structMeshes])if(o.visible&&ray.intersectObject(o,false).length)hits.push({name:o.material.name,count:o.count,faded:s._occlFaded?.includes(o)})
    return {image:s.renderer.domElement.toDataURL().split(',')[1],camera:s.camera.matrixWorld.toArray(),projection:s.camera.projectionMatrix.toArray(),weather:RS.WorldLife.getWeather(),sun:s.dirLight.position.toArray(),time:s._time,pr,position:[x,y],zoom:cam.userZoom,blocked:collide(x,y),hits,faded,mats,legacy,rows,info:s.renderer.info.render}
   }
   return {id,removed,loaded,clearance,posts,playerRadius:g.player.r}
  },[kind,id])
  save(kind+'-setup',setup)
  console.log(kind,setup)
  await page.waitForTimeout(800)
  const poses={north:[1200,640,1,-Math.PI/2],door:[1200,990,1.12,-Math.PI/2],ghost:[1040,1540,1.5,-Math.PI/2],restore:[1200,1330,1,-Math.PI/2]}
  for(const [name,pose] of Object.entries(poses)){
   const {image,...m}=await page.evaluate(q=>poseKit(q),pose)
   fs.writeFileSync(path.join(out,kind+'-'+name+'.png'),Buffer.from(image,'base64'))
   save(kind+'-'+name,m)
   console.log(kind,name,m.pr,m.blocked,m.hits,m.faded,Object.entries(m.rows).map(([k,v])=>[k,v.length]))
  }
  if(nativeGPU){
   const perf=await page.evaluate(async()=>{
    let times=[]
    await new Promise(r=>{function loop(now){times.push(now);frameKit(2.2+times.length/60);if(times.length<141)window.__realFrame(loop);else r()} window.__realFrame(loop)})
    const deltas=times.slice(21).map((v,i)=>v-times[i+20]).sort((a,b)=>a-b)
    return {warmup:20,samples:deltas.length,p50:deltas[59],p95:deltas[113],deltas}
   })
   save(kind+'-perf',perf)
   assert(perf.samples===120&&perf.p95>0&&perf.p95<260)
  }
 }
 save('resources',{bad,errors})
 assert(!errors.length&&!bad.length)
 }finally{await browser.close();srv.close()}
}
fs.mkdirSync(process.argv[3],{recursive:true})
run({root:path.resolve(process.argv[2]),out:path.resolve(process.argv[3]),seed:424,nativeGPU:process.env.METAL==='1'}).catch(e=>{console.error(e);process.exitCode=1})
