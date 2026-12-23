const fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.webp':'image/webp','.svg':'image/svg+xml','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2'};
async function run({root,out,seed,nativeGPU=false}){
 const errors=[],records=[];
 const srv=http.createServer((req,res)=>{try{let p=decodeURI(new URL(req.url,'http://localhost').pathname);if(p==='/')p='/index.html';if(p.includes('..'))throw Error('invalid');p=path.join(root,p);if(!p.startsWith(root+'/'))throw Error('invalid');let stat=fs.statSync(p);if(!stat.isFile())throw Error('not file');res.writeHead(200,{'Content-Type':mime[path.extname(p)]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-store'});fs.createReadStream(p).pipe(res)}catch{res.writeHead(404).end()}});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));srv.unref();
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||(nativeGPU?undefined:'/usr/bin/chromium'),args:nativeGPU?['--enable-gpu','--use-angle=metal']:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 try{
 const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:'block'});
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
 const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:250,timeout:420000})
 await page.goto('http://127.0.0.1:'+srv.address().port,{waitUntil:'domcontentloaded',timeout:220000});
 await wait(()=>window.__game?.deploy&&window.__game?.titleWorld);
 await page.evaluate(seed=>{RS.Save.completeOnboarding();__game.goHome();__game.deploy({region:'isle',seed})},seed);
 await wait(()=>__game.screen==='raid'&&RS.Scene3D.ready);
 const renderer=await page.evaluate(()=>{let g=RS.Scene3D.renderer.getContext();return {renderer:g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}})
 console.log('deployed',renderer)
 if(nativeGPU)assert(/Metal/i.test(renderer.renderer)&&!/SwiftShader|llvmpipe/i.test(renderer.renderer),'Real Metal renderer required')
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
   window.sceneFrame=(time=1.3)=>{
    s.render({mode:'raid',cam,world:w,player:g.player,combat:Object.assign(Object.create(g.combat),{enemies:actors}),lootSys:g.lootSys,raid:g.raid,zones:g.raid.zones,activeZone:g.raid.activeZone,time})
   }
   sceneFrame()
   return {px,py,weather:RS.WorldLife.getWeather(),roster:Object.keys(RS.ENEMY_TYPES)}
 })
 console.log(setup)
 await wait(()=>ids.every(id=>RS.Scene3D.enemyGlbs[id]?.ready))
 await page.evaluate(async()=>{
  const lib=RS.ModelLibrary
  await Promise.all(Object.keys(lib.assets).filter(k=>lib.get(k)?.status==='loading').map(k=>new Promise(resolve=>lib.load(k,resolve))))
 })
 const record=(name,value)=>{records.push({name,value});console.log(name,JSON.stringify(value).slice(0,140));fs.writeFileSync(out+'/records.json',JSON.stringify({setup,errors,bad,renderer,records},null,2))}
 await require('./matrix')({page,assert,record,nativeGPU,out,setup})
 assert(!errors.length)
 record('complete',true)
 }finally{await browser.close();srv.close()}
}
const root=path.resolve(process.argv[2]),out=path.resolve(process.argv[3])
fs.mkdirSync(out,{recursive:true})
run({root,out,seed:424,nativeGPU:process.env.NATIVE==='1'}).catch(e=>{console.error(e);process.exitCode=1})
