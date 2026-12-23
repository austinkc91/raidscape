module.exports=async({page,record,ids,v5,assert,state,strip,shot})=>{
 const native=process.env.NATIVE==='1'
 const bench=async(label)=>{
   const result=await page.evaluate(async({count,warmup})=>{
    const s=RS.Scene3D,renderer=s.renderer,info=renderer.info
    const dts=[],metrics=[]
    let last,prevAuto=info.autoReset
    try{
      info.autoReset=false
      for(let i=0;i<=count+warmup;i++){
        const now=await new Promise(resolve=>realFrame(resolve))
        if(i>warmup)dts.push(now-last)
        last=now
        if(i===count+warmup)break
        info.reset()
        renderGame(1.45+i/60)
        if(i>=warmup)metrics.push({calls:info.render.calls,triangles:info.render.triangles,textures:info.memory.textures,geometries:info.memory.geometries,occlusion:s._occlActive,faded:s._occlFaded?.length||0})
      }
    }finally{info.autoReset=prevAuto}
    const sorted=dts.slice().sort((a,b)=>a-b)
    return {count,warmup,gear:__game.inventory.gearIds,rigBody:s.playerRig.gearBodyId,zoom:__game.camera.userZoom,xyz:s.playerRig.root.position.toArray(),p50:sorted[Math.floor(count*.5)],p95:sorted[Math.floor(count*.95)],dts,metrics}
   },native?{count:120,warmup:20}:{count:2,warmup:1})
   record('warm:'+label,result)
   assert(result.dts.length===result.count&&result.dts.every(n=>n>0))
   assert(result.metrics.every(m=>m.calls>0&&m.triangles>0))
   if(label==='occluded')assert(result.metrics.every(m=>m.occlusion||m.faded>0))
 }
 await page.evaluate(()=>aimAt(10924,8068,1))
 const family=tier=>Object.fromEntries(['head','body','legs','gloves','boots'].map(s=>[s,ids[s+tier]]))
 const specs={bare:{...strip,weapon:ids.sword},leather:family('leather'),metal:family('rune'),robe:family('mystic'),mixed:{body:ids.bodyrune,head:null,legs:ids.legsleather,gloves:ids.glovesmystic,boots:ids.bootsmystic}}
 if(process.env.OCCLUSION_ONLY==='1')await state('warm-mixed',{...strip,weapon:ids.sword,...specs.mixed},false)
 else for(const [label,spec] of Object.entries(specs)){
  await state('warm-'+label,spec,false)
  await bench(label)
 }
 const location=await page.evaluate(()=>{
  const g=__game,s=RS.Scene3D
  let checked=0
  for(let dy=0;dy<=600;dy+=36)for(let dx=-180;dx<=360;dx+=36){
   const x=10924+dx,y=8068-dy
   if(g.world.isBlocked(x,y,g.player.r))continue
   aimAt(x,y,1);syncRig();s._updateChunkCulling();s._updateOcclCue(g.player)
   checked++
   if(s._occlActive)return {x,y,checked}
  }
  return {checked}
 })
 record('occluded-position',location);assert(location.x)
 await bench('occluded')
 await shot('N-occluded')
}
