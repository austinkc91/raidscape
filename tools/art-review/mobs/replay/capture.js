module.exports=({pose,zoom,px,py})=>{
 const s=RS.Scene3D,g=__game,w=g.world,cam=g.camera,info=s.renderer.info
 const close=zoom>1
 const list=actors.filter((_,i)=>!close||i===4||i===5)
 for(const e of list){
  const i=actors.indexOf(e)
  if(close){e.x=px+(i===4?-83:83);e.y=py+24}
  e.windup=-1;e.attackAnimKind=pose==='Slam'?'slam':'melee'
  e.attackAnimT=pose==='Idle'?0:.244
  e.hitAnimT=0;e.alertAnimT=0;e.vx=e.vy=0
 }
 cam.zoomBy(zoom/cam.userZoom)
 const render=()=>s.render({mode:'raid',cam,world:w,player:g.player,combat:Object.assign(Object.create(g.combat),{enemies:list}),lootSys:g.lootSys,raid:g.raid,zones:g.raid.zones,activeZone:g.raid.activeZone,time:1.3})
 const auto=info.autoReset
 info.autoReset=false
 info.reset();render()
 const observed=[],restore=[],maps=new Set()
 for(const e of list){
  const id=ids[actors.indexOf(e)],rig=s.enemyGlbs[id].bound.get(e)
  if(!rig)throw Error('no rig '+id)
  rig.root.traverseVisible(o=>{
   if(!o.isSkinnedMesh)return
   const orig=o.onAfterRender
   o.onAfterRender=function(renderer,scene,camera,geometry,material,...args){
    if(camera===s.camera)maps.add(material.map);if(camera===s.camera)observed.push({id,mesh:o.name,uuid:o.uuid,material:material.name,map:material.map?.uuid})
    return orig.call(this,renderer,scene,camera,geometry,material,...args)
   }
   restore.push(()=>o.onAfterRender=orig)
  })
 }
 try{info.reset();render()}finally{for(const f of restore)f();info.autoReset=auto}
 const image=s.renderer.domElement.toDataURL().split(',')[1]
 const stats=list.map(e=>{
  const id=ids[actors.indexOf(e)],rig=s.enemyGlbs[id].bound.get(e),parts=[]
  rig.root.traverseVisible(o=>{
   if(!o.isSkinnedMesh)return
   const m=o.material,tex=m.map,uv=o.geometry.attributes.uv,pos=o.geometry.attributes.position,ndc=new THREE.Box3(),v=new THREE.Vector3()
   let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity
   for(let i=0;i<pos.count;i++){
    const u=uv.getX(i),t=uv.getY(i)
    u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,t);v1=Math.max(v1,t)
    v.fromBufferAttribute(pos,i);o.boneTransform(i,v);v.applyMatrix4(o.matrixWorld).project(s.camera);ndc.expandByPoint(v)
   }
   parts.push({name:o.name,uuid:o.uuid,material:m.name,map:tex?.uuid,size:[tex?.image?.width,tex?.image?.height],wrap:[tex?.wrapS,tex?.wrapT],repeat:[tex?.repeat.x,tex?.repeat.y],uv:[u0,u1,v0,v1],vertices:pos.count,triangles:o.geometry.index.count/3,min:ndc.min.toArray(),max:ndc.max.toArray()})
  })
  const skeleton=rig.skeleton
  const bones=skeleton.bones.map((b,i)=>{
   const mat=new THREE.Matrix4().multiplyMatrices(b.matrixWorld,skeleton.boneInverses[i])
   return {name:b.name,ndc:b.getWorldPosition(new THREE.Vector3()).project(s.camera).toArray(),err:Math.max(...mat.elements.map((x,j)=>Math.abs(x-skeleton.boneMatrices[16*i+j])))}
  })
  return {id,radius:e.r??null,blocked:e.r==null?null:w.isBlocked(e.x,e.y,e.r),pos:rig.root.position.toArray(),scale:rig.root.scale.x,visible:rig.root.visible,ndc:rig.root.position.clone().project(s.camera).toArray(),clips:Object.fromEntries(Object.entries(rig.actions).map(([k,a])=>[k,{weight:a.getEffectiveWeight(),time:a.time}])),parts,bones}
 })
 return {image,stats,observed,uniqueMaps:maps.size,pose,view:s.camera.matrixWorld.toArray(),proj:s.camera.projectionMatrix.toArray(),environment:RS.WorldLife.getEnvironment(),weather:RS.WorldLife.getWeather(),sun:s.dirLight.position.toArray(),zoom:cam.userZoom,draws:info.render.calls,triangles:info.render.triangles,textures:info.memory.textures}
}
