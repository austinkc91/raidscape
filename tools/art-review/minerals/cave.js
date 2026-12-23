'use strict';
// Indoor visualShot scenario for the existing native broker. Exactly one pose.
module.exports=async({page,assert,record,origin,visualShot})=>{
  const key='dungeons/crystal_cluster',dungeon='gloomfang_cave'
  const [x,y]=[735,538], aim=Math.atan2(470-y,640-x)
  const gpu=await page.evaluate(()=>{
    const gl=RS.Scene3D.renderer.getContext()
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  })
  record('gpu',gpu)
  assert(/Metal/i.test(gpu)&&!/SwiftShader|Software/i.test(gpu),'Native Metal required')
  assert(await page.evaluate(d=>__game.debugEnterDungeon(d),dungeon),'Portal unavailable')
  await page.waitForFunction(k=>__game.insideDungeon&&RS.ModelLibrary.isReady(k),{timeout:45000},key)
  const site=await page.evaluate(([key,x,y])=>{
    const w=__game.world,p=w.props.find(p=>p.key===key&&p.x===640&&p.y===470)
    const id=RS.ModelLibrary.propModels[key].model,r=RS.ModelLibrary.get(id)
    const dist=Math.hypot(p.x-x,p.y-y),radius=__game.player.r
    return {id,dungeon:w.id,zone:w.zone.id,floor:w.floorIndex,seed:w.seed,
      file:r.file,status:r.status,catalog:RS.ModelLibrary.assets[id],error:r.error||null,
      target:[p.x,Math.round(77.3*p.scale*.55),p.y],solid:p.solid,blocked:w.isBlocked(p.x,p.y,4),
      radius,clear:!w.isBlocked(x,y,Math.max(16,radius)) &&
        !w.segBlocked(x,y,p.x+(x-p.x)*60/dist,p.y+(y-p.y)*60/dist)}
  },[key,x,y])
  record('site',site)
  assert(site.id===key&&site.dungeon===dungeon&&site.floor===1&&site.seed===3775752668&&site.solid&&site.blocked&&site.clear&&site.target[1]===34,'Authored placement or collision drift')
  assert(site.status==='ready'&&!site.error&&site.file===key+'.glb'&&site.catalog===site.file,'Wrong GLB record')
  const pin=await page.evaluate(async url=>{
    const r=await fetch(url,{cache:'no-store'}),b=await r.arrayBuffer()
    return {url,status:r.status,size:b.byteLength,sha:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('')}
  },new URL('assets/models/'+site.catalog,origin+'/').href)
  record('crystal-net',pin)
  assert(pin.status===200&&pin.sha===process.env.CRYSTAL_SHA,'Wrong served GLB')
  await page.mouse.move(422,300)
  await page.mouse.wheel({deltaY:-500})
  await page.waitForFunction(()=>Math.abs(__game.camera.userZoom-1.85)<1e-6,{timeout:5000})
  assert(await page.evaluate(([x,y,a])=>__game.debugTeleport(x,y,a),[x,y,aim]),'Teleport failed')
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
  // Fail once on lost framing. No DOM edits, hidden combat, weather or zoom overrides.
  const read=()=>page.evaluate(()=>{
    const g=__game,s=RS.Scene3D
    const t=s.screenAt(640,470,34,{}),u=s.screenAt(g.player.x,g.player.y,0,{})
    const vis=p=>p.ok&&p.x>=16&&p.x<=828&&p.y>=16&&p.y<=374
    const b=document.getElementById('hud-orbs').getBoundingClientRect()
    return {camera:s.camera.position.toArray(),zoom:g.camera.userZoom,hero:u,target:t,
      vitals:[b.left,b.top,b.right,b.bottom],weather:RS.WorldLife.getWeather(),
      ok:vis(t)&&vis(u)&&Math.hypot(g.player.x-735,g.player.y-538)<2&&
        !g.world.isBlocked(g.player.x,g.player.y,g.player.r)&&
        !(t.x>=b.left&&t.x<=b.right&&t.y>=b.top&&t.y<=b.bottom)}
  })
  const pre=await read();record('preflight',pre)
  assert(pre.ok,'Live framing, occupancy or HUD overlap failure')
  await visualShot('cave-crystal',{mode:'indoor',label:'placed crystal cluster at 640,470',world:site.target,
    dungeonId:site.dungeon,zoneId:site.zone,floor:site.floor,propKey:key,modelId:site.id},{timeoutMs:20000})
  const post=await read();record('shutter',post)
  assert(post.ok&&Math.abs(post.zoom-1.85)<1e-6,'Lost framing at shutter')
}
