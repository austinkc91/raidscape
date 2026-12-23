const fs=require('fs')
module.exports=async({page,shot,record,assert,out})=>{
 const intro=await page.evaluate(()=>{
  const s=RS.Scene3D,g=__game,r=s.playerRig
  let skinned=0,visible=0,renderable=0,vertices=0,maxError=0,missingUV=0
  const textures=new Map()
  r.root.traverse(o=>{
   if(!o.isSkinnedMesh)return
   skinned++;if(o.visible)visible++
   let drawn=true;for(let n=o;n;n=n.parent)if(!n.visible)drawn=false
   if(drawn)renderable++
   let w=o.geometry.attributes.skinWeight,ix=o.geometry.attributes.skinIndex
   for(let i=0;i<w.count;i++){
    const sum=w.getX(i)+w.getY(i)+w.getZ(i)+w.getW(i)
    if(!Number.isFinite(sum)||Math.max(ix.getX(i),ix.getY(i),ix.getZ(i),ix.getW(i))>=o.skeleton.bones.length)throw Error('weight or index')
    maxError=Math.max(maxError,Math.abs(sum-1));vertices++
   }
   for(let m of [].concat(o.material))for(let k of Object.keys(m))if(m[k]?.isTexture){
    if(!o.geometry.attributes.uv)missingUV++
    let im=m[k].image;if(!im?.width)throw Error('texture decode failed '+k)
    textures.set(im,[im.width,im.height])
   }
  })
  const requests=performance.getEntriesByType('resource').filter(e=>e.name.includes('hero/adventurer.glb'))
  const mounts={}
  for(let key of ['weaponMountR','weaponMountL','shieldMountL','backShieldMount'])mounts[key]={parent:r[key].parent.name,position:r[key].position.toArray(),quaternion:r[key].quaternion.toArray()}
  return {skinned,visible,renderable,vertices,maxError,missingUV,textures:[...textures.values()],bones:Object.keys(r.bones),clips:Object.keys(r.actions),mounts,materials:Object.keys(r.matMap),requests:requests.length,bytes:requests[0].decodedBodySize}
 })
 record('hero',intro)
 const v5=intro.bytes===24096032
 assert.equal(v5,out.endsWith('candidate'))
 assert.equal(intro.requests,1);assert.equal(intro.bones.length,18);assert.equal(intro.clips.length,8)
 assert(intro.maxError<.0001&&!intro.missingUV&&intro.renderable>0)
 for(const [k,bone] of Object.entries({weaponMountR:'hand_R',weaponMountL:'hand_L',shieldMountL:'forearm_L',backShieldMount:'chest'}))assert.equal(intro.mounts[k].parent,bone)
 const ids=await page.evaluate(()=>{
   const g=__game,r=RS.Scene3D.playerRig
   for(const s of ['defence','attack','strength','range','magic','ranged'])if(RS.Save.data.skills[s])RS.Skills.addXp(s,RS.Skills.xpForLevel(45))
   const def=(slot,tier)=>Object.values(RS.ITEMS).find(d=>!d.affix&&RS.Equipment.slotOf(d)===slot&&(!tier||d.tier===tier)).id
   const weapon=(kind,icon)=>Object.values(RS.ITEMS).find(d=>!d.affix&&d.cat==='weapon'&&d.kind===kind&&(!icon||d.icon===icon)).id
   let ids={sword:weapon('melee','sword'),staff:weapon('magic','staff'),bow:weapon('ranged'),shield:def('shield'),cape:def('cape'),neck:def('neck'),ring:def('ring'),bronze:def('body','bronze')}
   for(const slot of ['body','head','legs','gloves','boots'])for(const tier of ['leather','rune','mystic'])ids[slot+tier]=def(slot,tier)
   window.applySet=async(spec)=>{
    const inv=g.inventory
    for(const [slot,id] of Object.entries(spec)){
     if((inv.gearIds[slot]||'')===(id||''))continue
     let res
     if(!id)res=inv.unequipToPack(slot)
     else {
       if(!inv.items.some(it=>it.id===id)&&!inv._addRawStack(id,1))throw Error('add '+id)
       res=inv.equipFromPack(inv.items.findIndex(it=>it.id===id))
     }
     if(!res?.ok)throw Error(JSON.stringify({slot,id,res,items:inv.items,weight:inv.weight()}))
     syncRig()
    }
    syncRig()
    for(let id of [r.pendingWeaponGlb,r.pendingShieldGlb])if(id)await new Promise(resolve=>RS.ModelLibrary.load(id,resolve))
    syncRig()
    const vis={},tint={},gear={},mounted=[]
    for(let k in r.parts)vis[k]=r.parts[k].visible
    for(let k in r.matMap)tint[k]=r.matMap[k].color?.getHexString()
    for(let slot of ['body','head','legs','boots','gloves','shield','weapon','cape','ring','neck'])gear[slot]=r['gear'+slot[0].toUpperCase()+slot.slice(1)+'Id']||''
    for(let [k,o] of Object.entries(r.weaponGlbCache))if(o.visible)mounted.push([k,o.parent.name,o.parent.parent.name])
    return {gear,actual:inv.gearIds,vis,tint,mounted,back:{round:r.backShields.round.map(o=>o.visible),kite:r.backShields.kite.map(o=>o.visible)},weaponPart:r.weaponPart,legacy:g.player.armorDef?.id}
   }
   return ids
 })
 record('ids',ids)
 const loadout=await page.evaluate(({bodyleather:body,legsleather:legs})=>{
  const d=RS.Save.data
  for(let id of [body,legs])if(!d.stash.some(it=>it.id===id))d.stash.push({id,count:1})
  RS.Save.setLoadout({gear:{body,legs},ammoCount:0,meds:[null,null]})
  const got={body:d.loadout.gear.body,legs:d.loadout.gear.legs}
  RS.Save.setLoadout({gear:{},ammoCount:0,meds:[null,null]})
  return {got,cleared:{body:d.loadout.gear.body,legs:d.loadout.gear.legs}}
 },ids)
 record('K-loadout',loadout)
 assert.deepEqual(loadout.got,{body:ids.bodyleather,legs:ids.legsleather});assert(!loadout.cleared.body&&!loadout.cleared.legs)
 const motions=await page.evaluate(()=>{
  const r=RS.Scene3D.playerRig,all={}
  for(const clip of r.clips){
    const copy=THREE.SkeletonUtils.clone(r.root),mix=new THREE.AnimationMixer(copy),a=mix.clipAction(clip)
    const bones=[];copy.traverse(o=>{if(o.isBone)bones.push(o)})
    const snap=()=>bones.flatMap(b=>[...b.position.toArray(),...b.quaternion.toArray(),...b.scale.toArray()])
    a.play();mix.update(0);const before=snap()
    const samples=[]
    for(let t of [.12,.37,.68,.94]){
     mix.setTime(t*clip.duration)
     let pose=snap();copy.updateMatrixWorld(true)
     if(!pose.every(Number.isFinite)||!bones.every(b=>b.matrixWorld.elements.every(Number.isFinite)))throw Error('nonfinite '+clip.name)
     samples.push({time:a.time,maxDelta:Math.max(...pose.map((v,i)=>Math.abs(v-before[i])))})
    }
    all[clip.name]={duration:clip.duration,bones:bones.length,samples}
    mix.stopAllAction();mix.uncacheRoot(copy)
  }
  return {all,live:r.actions.Idle.isRunning()}
 })
 record('M-clips',motions)
 assert(motions.live)
 for(let [name,m] of Object.entries(motions.all)){assert.equal(m.bones,18);assert(m.samples.some(x=>x.time>0&&x.maxDelta>1e-5),name)}
 await require('./matrix')({page,shot,record,ids,v5,assert,out})
}
