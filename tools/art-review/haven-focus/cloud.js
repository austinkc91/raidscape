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
 const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:250,timeout:300000})
 await page.goto('http://127.0.0.1:'+srv.address().port,{waitUntil:'domcontentloaded',timeout:240000});
 await wait(()=>window.__game?.deploy&&window.__game?.titleWorld);
 await page.evaluate(seed=>{RS.Save.completeOnboarding();__game.goHome();__game.deploy({region:'isle',seed})},seed);
 await wait(()=>__game.screen==='raid'&&RS.Scene3D.ready);
 const renderer=await page.evaluate(()=>{let g=RS.Scene3D.renderer.getContext();return {renderer:g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}})
 console.log('deployed',renderer);if(native)assert(/Metal/i.test(renderer.renderer)&&!/swiftshader|llvmpipe/i.test(renderer.renderer),'Metal required')
 const record=(name,value)=>{records.push({name,value});console.log(name,JSON.stringify(value).slice(0,150));fs.writeFileSync(out+'/records.json',JSON.stringify({renderer,errors,records},null,2))}
 const modelMap={services:['props/haven_bank_booth','props/haven_market_stall','props/haven_smithy_forge'],trees:['nature/tree_oak','nature/tree_pine'],cliff:['mountains/cliff_wall']}
 const mode=process.argv[4]
 const groups=mode==='all'?Object.keys(modelMap):[mode]
 const models=groups.flatMap(group=>modelMap[group])
 const prep=await page.evaluate(async ids=>{
  const g=__game,s=RS.Scene3D,lib=RS.ModelLibrary,w=g.world
  await Promise.all(['hero/adventurer',...ids].map(id=>new Promise((res,rej)=>lib.load(id,r=>r.status==='ready'?res():rej(Error(id))))))
  window.frame3=(t=1.45)=>s.render({mode:'raid',cam:g.camera,world:w,player:g.player,combat:g.combat,lootSys:g.lootSys,raid:g.raid,zones:g.raid.zones,activeZone:g.raid.activeZone,time:t})
  s._ensurePlayerRig(g.player)
  window.identity=id=>{
   const r=lib.get(id),geom=r.geometry
   const matches=[]
   s.scene.traverse(o=>{
    if(o.geometry!==geom)return
    o.updateWorldMatrix(true,false)
    for(let i=0;i<(o.isInstancedMesh?o.count:1);i++){
     const m=new THREE.Matrix4()
     if(o.isInstancedMesh)o.getMatrixAt(i,m)
     m.premultiply(o.matrixWorld)
     const pos=new THREE.Vector3().setFromMatrixPosition(m)
     matches.push([pos.x,pos.y,pos.z])
    }
   })
   return {triangles:(geom.index||geom.attributes.position).count/3,instances:matches.length,positions:matches,textures:r.materials.map(m=>[m.map?.image?.width,m.normalMap?.image?.width])}
  }
  window.put=(x,y,a,z)=>{
    if(w.isBlocked(x,y,g.player.r))throw Error('blocked '+x+' '+y)
    g.debugTeleport(x,y,a);g.camera.zoomBy(z/g.camera.userZoom)
    g.camera.snap(x,y);g.camera.clampTo(w,844,390);s.syncCamera(g.camera)
  }
  window.locate=(tx,ty,offsets)=>{
    for(let [ox,oy] of offsets){
     const x=tx+ox,y=ty+oy
     if(w.isBlocked(x,y,g.player.r))continue
     let free=true
     for(let t=.08;t<.54;t+=.07)if(w.isBlocked(x-ox*t,y-oy*t,0))free=false
     if(free)return [x,y,Math.atan2(-oy,-ox)]
    }
    return null
  }
  return {env:RS.WorldLife.getEnvironment(),hub:w.colliders.filter(c=>c.havenHub).map(c=>[c.x,c.y,c.r])}
 },models)
 record('setup',prep)
 const settled=await page.evaluate(async()=>{
   const lib=RS.ModelLibrary
   const pending=Object.keys(lib.assets).filter(k=>lib.get(k)?.status==='loading')
   const recs=await Promise.all(pending.map(k=>new Promise(resolve=>lib.load(k,resolve))))
   return {waited:pending.length, errors:recs.filter(r=>r.status!=='ready').map(r=>r.id)}
 })
 record('settled',settled);assert.deepEqual(settled.errors,[])
 await page.evaluate(()=>frame3())
 await require('./diagnose')({page,record,root,out,assert})
 assert(!errors.length)
 }finally{await browser.close();srv.close()}
}
const out=path.resolve(process.argv[3]);fs.mkdirSync(out,{recursive:true})
run({root:path.resolve(process.argv[2]),out,seed:424}).catch(e=>{console.error(e);process.exitCode=1})
