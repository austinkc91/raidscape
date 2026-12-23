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
 const views=await page.evaluate(groups=>{
  const w=__game.world,views=[]
  if(groups.includes('cliff')){
   for(let [x,y,a,k] of [[10560,2890,1.5708,'south'],[10240,2830,.4,'arch']]){
    const pos=w.isBlocked(x,y,__game.player.r)?null:[x,y,a]
    views.push({name:'cliff-'+k,id:'mountains/cliff_wall',pos,zoom:1})
   }
  }
  if(groups.includes('services')){
   for(const id of ['props/haven_bank_booth','props/haven_market_stall','props/haven_smithy_forge']){
    const dist=p=>Math.hypot(p[0]-RS.SPAWN.x,p[2]-RS.SPAWN.y)
    const target=identity(id).positions.sort((a,b)=>dist(a)-dist(b))[0]
    if(!target)throw Error('No real placed instance for '+id);const ofs=[150,185,220].flatMap(d=>[4,3,5,2,6].map(k=>[Math.cos(k*Math.PI/8)*d,Math.sin(k*Math.PI/8)*d]))
    views.push({name:id.split('/')[1],id,pos:target&&locate(target[0],target[2],ofs),target,zoom:1})
   }
  }
  if(groups.includes('trees')){
   for(const kind of ['oak','pine']){
    const near=p=>Math.hypot(p.x-2338,p.y-8565)
    const tree=w.props.filter(p=>p.key==='props/tree-'+kind).sort((a,b)=>near(a)-near(b))[0]
    const ofs={front:[[0,55],[0,80],[12,68],[-12,68],[0,105],[0,130]],side:[[85,30],[70,55],[95,60],[110,80],[60,45],[85,95]],exit:[[-45,95],[-60,75],[-30,115],[-70,100],[-45,135],[-25,90]]}
    for(const name of kind==='oak'?Object.keys(ofs):['front']){
     views.push({name:kind+'-'+name,id:'nature/tree_'+kind,pos:tree&&locate(tree.x,tree.y,ofs[name]),target:tree&&[tree.x,RS.Scene3D.terrainY(tree.x,tree.y)+7,tree.y],zoom:1})
    }
   }
  }
  return views
 },groups)
 record('views',views)
 for(const view of views){
  if(!view.pos){record(view.name,{unreachable:true});continue}
  const {img,...info}=await page.evaluate(v=>{
   const s=RS.Scene3D,g=__game,geom=RS.ModelLibrary.get(v.id).geometry
   put(...v.pos,v.zoom)
   let draws=0,instances=0
   const refs=[]
   s.scene.traverse(o=>{
    if(o.geometry!==geom)return
    const orig=o.onBeforeRender
    refs.push([o,orig]);o.onBeforeRender=function(...a){draws++;instances+=o.count||1;return orig.apply(this,a)}
   })
   try{frame3()}finally{for(let [o,f] of refs)o.onBeforeRender=f}
   const point=p=>{const v=new THREE.Vector3(...p).project(s.camera);return [(1+v.x)*422,(1-v.y)*195,v.z]}
   const {positions,...asset}=identity(v.id)
   const h=s.playerRig.root.position.toArray()
   const local=positions.filter(p=>Math.hypot(p[0]-h[0],p[2]-h[2])<750)
   const target=v.target||local.sort((a,b)=>Math.hypot(a[0]-h[0],a[2]-h[2])-Math.hypot(b[0]-h[0],b[2]-h[2]))[0]
   const col=[]
   for(let x=-150;x<=150;x+=15)for(let y=-150;y<=150;y+=15)col.push(g.world.isBlocked(g.player.x+x,g.player.y+y,g.player.r)?1:0)
   return {img:s.renderer.domElement.toDataURL().split(',')[1],asset,draws,instances,local,target,projection:target&&point(target),hero:point(h),camera:s.camera.matrixWorld.toArray(),proj:s.camera.projectionMatrix.toArray(),zoom:g.camera.userZoom,sun:s.dirLight.position.toArray(),weather:RS.WorldLife.getWeather(),col:col.join(''),ghost:s._occlActive}
  },view)
  assert(info.asset.instances>0&&info.draws>0,view.name+" requires actual geometry");record(view.name,info);fs.writeFileSync(path.join(out,view.name+'.png'),Buffer.from(img,'base64'))
 }
 if(mode==='trees')record('binding',await require('./tree-binding.js')(page,fs.existsSync(path.join(root,'assets/models/nature/oak_pine_atlas.png'))))
 assert(!errors.length)
 }finally{await browser.close();srv.close()}
}
const out=path.resolve(process.argv[3]);fs.mkdirSync(out,{recursive:true})
run({root:path.resolve(process.argv[2]),out,seed:424}).catch(e=>{console.error(e);process.exitCode=1})
