const fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.webp':'image/webp','.svg':'image/svg+xml','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2'};
async function run({root,out,seed,scenario}){
 const errors=[],records=[];
 const srv=http.createServer((req,res)=>{try{let p=decodeURI(new URL(req.url,'http://localhost').pathname);if(p==='/')p='/index.html';if(p.includes('..'))throw Error('invalid');p=path.join(root,p);if(!p.startsWith(root+'/'))throw Error('invalid');let stat=fs.statSync(p);if(!stat.isFile())throw Error('not file');res.writeHead(200,{'Content-Type':mime[path.extname(p)]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-store'});fs.createReadStream(p).pipe(res)}catch{res.writeHead(404).end()}});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:'/usr/bin/chromium',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 try{
 const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:process.env.OFFLINE?'allow':'block'});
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
  window.resumeActualFrameLoop=()=>{window.requestAnimationFrame=raf;window.cancelAnimationFrame=cancel;const f=[...queue.values()];queue.clear();f.forEach(cb=>raf(cb));};
 })
 const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:250,timeout:300000})
 await page.goto('http://127.0.0.1:'+srv.address().port,{waitUntil:'domcontentloaded',timeout:300000});
 await wait(()=>window.__game?.deploy&&window.__game?.titleWorld);
 await page.evaluate(seed=>{RS.Save.completeOnboarding();__game.goHome();__game.deploy({region:'isle',seed})},seed);
 await wait(()=>__game.screen==='raid'&&RS.Scene3D.ready&&['chestBase','chestLid','chestChain','chestIron','chestLegendary'].every(k=>RS.Scene3D._containerGlbReady[k]));
 const ids=JSON.parse(fs.readFileSync(__dirname+'/incoming/runtime-manifest.json')).assets.map(m=>m.path.replace('.glb','')).sort((x,y)=>x.startsWith('buildings/cottage_')?-1:1)
 await wait(()=>Object.values(RS.ModelLibrary.assets).length>0&&Object.keys(RS.ModelLibrary.assets).every(k=>RS.ModelLibrary.get(k)?.status!=='loading'))
 await page.evaluate(()=>{
   const g=__game,s=RS.Scene3D
   s.syncCamera(g.camera)
   if(s._propModelDirty)s._rebuildPropChunks()
   RS.WorldLife.startRaid({world:g.world,player:g.player,combat:g.combat,lootSys:g.lootSys,raid:g.raid,seed:29003})
 })
 await page.mouse.move(422,195)
 await page.mouse.wheel(0,240)
 await page.waitForTimeout(600)
 const setup=await page.evaluate(ids=>{
  const s=RS.Scene3D,g=__game,w=g.world,lib=RS.ModelLibrary,T=THREE
  const r=s.renderer,gl=r.getContext()
  const renderer=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  const models={}
  window.instances={}
  for(const id of ids){
   const rec=lib.get(id)
   if(rec?.status!=='ready')throw Error(id+' '+rec?.status)
   const instances=window.instances[id]=[]
   for(const m of s.propGroup.children)if(m.geometry===rec.geometry&&m.isInstancedMesh){
    for(let i=0;i<m.count;i++){
     const mat=new T.Matrix4();m.getMatrixAt(i,mat)
     const [x,y,z]=mat.elements.slice(12,15)
     instances.push({m,i,mat,x,y,z,scale:new T.Vector3().setFromMatrixScale(mat).x,yaw:Math.atan2(mat.elements[8],mat.elements[10])})
    }
   }
   const a=rec.materials[0]
   models[id]={status:rec.status,tris:rec.geometry.attributes.position.count/3,bounds:[rec.bounds.min.toArray(),rec.bounds.max.toArray()],instances:instances.map(({m,i,mat,...fields})=>fields),maps:Object.fromEntries(['map','normalMap','emissiveMap'].filter(k=>a[k]).map(k=>[k,[a[k].image.width,a[k].image.height]]))}
  }
  return {renderer,zoom:g.camera.userZoom,models}
 },ids)
 console.log('SETUP',JSON.stringify(Object.entries(setup.models).map(([id,x])=>[id,x.instances.length,x.instances[0]])),setup.zoom)
 fs.writeFileSync(out+'/setup.json',JSON.stringify(setup,null,2))
 // Read-only sampling to bound all possible camera heights on the real terrain.
 const terrain=await page.evaluate(()=>{const s=RS.Scene3D;return {cols:s._gridCols,rows:s._gridRows,cell:120,grid:Array.from(s._hgrid)}})
 fs.writeFileSync(out+'/terrain.json',JSON.stringify(terrain))

 assert.equal(setup.zoom,.7)
 const fixed=fs.existsSync(__dirname+'/before/positions.json')?require('./before/positions.json'):null
 const positions=await page.evaluate(({ids,fixed})=>{
  if(fixed)return fixed
  const s=RS.Scene3D,g=__game,w=g.world,cam=g.camera,T=THREE
  const positions={}
  for(const id of ids){
   const rec=RS.ModelLibrary.get(id),box=rec.bounds
   const picks=[]
   for(let i=0;i<instances[id].length;i++){
    const {x,y,z,mat,yaw,scale}=instances[id][i]
    const corners=[]
    for(const u of [box.min.x,box.max.x])for(const v of [box.min.z,box.max.z])for(const h of [box.min.y,box.max.y])corners.push(new T.Vector3(u,h,v).applyMatrix4(mat))
    for(const dx of [-285,-244,-205,-175,-145,-116,116,145,175,205,244,285,0])for(const dz of [-115,-85,-55,-25,5,35,65,95,125,155,185,215]){
     const px=x+dx,pz=z+dz
     if(w.isBlocked(px,pz,g.player.r||16)||px<50||pz<50||px>w.w-50||pz>w.h-50)continue
     const a=Math.atan2(-dz,-dx)
     cam.snap(px+30*Math.cos(a),pz+30*Math.sin(a))
     s.syncCamera(cam)
     const ndc=corners.map(p=>p.clone().project(s.camera))
     const maxX=Math.max(...ndc.map(p=>Math.abs(p.x))),maxY=Math.max(...ndc.map(p=>Math.abs(p.y)))
     const center=new T.Vector3(x,y+(box.max.y-box.min.y)*scale*.33,z).project(s.camera)
     const front=Math.cos(yaw)*dz+Math.sin(yaw)*dx
     const cost=7*Math.max(maxY-.96,0)+6*Math.max(maxX-.96,0)+Math.abs(center.x)*.45+Math.abs(center.y)*.15+Math.abs(dz-120)*.001+Math.max(-front,0)*.002+Math.max(0,Math.abs(yaw)-.2)*.5+(Math.abs(center.x)<.18&&dz<40?1.1:0)
     picks.push({cost,index:i,x,y,z,yaw,scale,px,pz,a,maxX,maxY,front})
    }
   }
   const best=picks.sort((a,b)=>a.cost-b.cost)[0]
   positions[id]=best?{...best,searched:picks.length}:null
  }
  return positions
 },{ids,fixed})
 fs.writeFileSync(out+'/positions.json',JSON.stringify(positions,null,2))
 for(const id of ids){
  const p=positions[id]
  if(!p){console.log('NO INSTANCE',id);continue}
  const {image,...state}=await page.evaluate(({p,id})=>{
   const s=RS.Scene3D,g=__game,w=g.world,cam=g.camera,T=THREE,r=s.renderer
   const {m,mat}=instances[id][p.index]
   if(Math.hypot(mat.elements[12]-p.x,mat.elements[14]-p.z)>.02)throw Error('instance mismatch')
   const {px,pz,a,x,y,z}=p
   if(!g.debugTeleport(px,pz,a)||w.isBlocked(px,pz,g.player.r||16))throw Error('unreachable')
   cam.snap(px+30*Math.cos(a),pz+30*Math.sin(a))
   const frame=()=>s.render({mode:'raid',cam,world:w,player:g.player,combat:g.combat,lootSys:g.lootSys,raid:g.raid,zones:g.raid.zones,activeZone:g.raid.activeZone,time:1.3})
   let drawCount=0
   const orig=m.onBeforeRender
   m.onBeforeRender=function(...args){drawCount++;return orig.apply(this,args)}
   const prev=r.info.autoReset
   r.info.autoReset=false;r.info.reset()
   frame()
   const image=r.domElement.toDataURL().split(',')[1]
   m.onBeforeRender=orig;r.info.autoReset=prev
   const pos=m.geometry.attributes.position
   const points=[],pt=new T.Vector3()
   for(let i=0;i<pos.count;i++){
    pt.fromBufferAttribute(pos,i).applyMatrix4(mat).project(s.camera)
    points.push([(1+pt.x)*422,(1-pt.y)*195,pt.z])
   }
   const range=d=>points.reduce(([lo,hi],p)=>[Math.min(lo,p[d]),Math.max(hi,p[d])],[Infinity,-Infinity])
   const bounds=[range(0),range(1),range(2)]
   const grid=[]
   for(let i=-240;i<=240;i+=12)for(let j=-240;j<=240;j+=12)grid.push(+w.isBlocked(x+i,z+j,g.player.r||16))
   const hero={...s.playerScreen(g.player)}
   return {id,image,drawCount,rendered:m.visible,bounds,hero,grid,mat:mat.toArray(),camera:s.camera.matrixWorld.toArray(),proj:s.camera.projectionMatrix.toArray(),sun:s.dirLight.position.toArray(),environment:RS.WorldLife.getEnvironment(),zoom:cam.userZoom,perf:{calls:r.info.render.calls,triangles:r.info.render.triangles,memory:{...r.info.memory}}}
  },{p,id})
  const f=out+'/'+id.split('/')[1]
  fs.writeFileSync(f+'.png',Buffer.from(image,'base64'));fs.writeFileSync(f+'.json',JSON.stringify(state,null,2))
  console.log(id,state.bounds,state.hero,state.drawCount)
  assert(state.drawCount>0)
 }
 fs.writeFileSync(out+'/errors.json',JSON.stringify(errors,null,2))
 assert.equal(errors.length,0)
 }finally{await browser.close();srv.close()}
}
run({root:path.resolve(process.argv[2]),out:path.resolve(process.argv[3]),seed:29003}).catch(e=>{console.error(e);process.exitCode=1})
