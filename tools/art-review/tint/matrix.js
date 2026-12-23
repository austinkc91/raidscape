module.exports=async({page,record,ids,v5,assert,shot,out})=>{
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
 const specs={
 mixed:{weapon:ids.sword,shield:ids.shield,head:null,body:'rune_platebody',legs:'bronze_platelegs',gloves:'mystic_gloves',boots:'mystic_boots'},
 leather:{body:ids.bodyleather,legs:ids.legsleather,boots:ids.bootsleather,gloves:ids.glovesleather,head:ids.headleather,cape:ids.cape},
 ranged:{body:'rune_platebody',legs:'bronze_platelegs',gloves:'mystic_gloves',boots:'mystic_boots',head:null,weapon:ids.bow,shield:ids.shield,cape:null}
 }
 for(const zoom of [1,1.85]){
 await page.evaluate(z=>aimAt(10924,8068,z),zoom)
 for(const [label,spec] of Object.entries(specs)){
 const st=await page.evaluate(spec=>applySet(spec),spec)
 const parts=await page.evaluate(()=>{const r=RS.Scene3D.playerRig,parts={};for(const [k,p] of Object.entries(r.parts)){if(k.includes('Mesh')||!p.visible||!/^Hero(Gear|Body|Hair)/.test(k)) continue;const data=[];p.traverseVisible(o=>{if(o.material)data.push({name:o.material.name,hex:o.material.color.getHexString(),map:o.material.map?.image?.width,maps:Object.keys(o.material).filter(key=>o.material[key]?.isTexture).sort().map(key=>[key,o.material[key].image.width,o.material[key].image.height])})});if(data.length)parts[k]=data}return parts})
 record('gear:'+label+'-'+zoom,{...st,parts})
 if(native&&zoom===1)await bench(label)
 await shot(label+'-'+zoom)
 for(const [slot,id] of Object.entries(spec))assert.equal(st.actual[slot]||'',id||'')
 assert(st.mounted.some(m=>m[2]==='hand_R')&&st.mounted.some(m=>m[2]===(label==='ranged'?'chest':'forearm_L')))
 }
 }
}
