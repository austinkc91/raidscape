function pose(kind){
 const g=__game,p=g.player,s=RS.Scene3D
 const speed={Idle:0,Walk:176,Run:360}[kind]
 p.speed=speed;p.vx=speed*Math.cos(p.angle);p.vy=speed*Math.sin(p.angle);p.moving=speed>0;p.sprinting=kind==='Run'
 p.walkPhase=2*Math.PI*({Idle:0,Walk:.23,Run:.67}[kind])
 for(let i=0;i<=29;i++)s._updatePlayer(p,i*.05)
}
function flash(){
 const g=__game,p=g.player,r=RS.Scene3D.playerRig
 const read=()=>Object.fromEntries(Object.entries(r.matMap).filter(([,m])=>m.color).map(([n,m])=>[n,m.color.getHexString()]))
 p.hurtFlash=0;syncRig();const before=read()
 p.hurtFlash=1;syncRig();const hit=read()
 p.hurtFlash=0;syncRig();const after=read()
 return {before,hit,after}
}
function measure(){
 const g=__game,s=RS.Scene3D,r=s.playerRig,p=g.player,parts={}
 for(const [name,part] of Object.entries(r.parts)){
  if(!/^HeroGear(Boots|Legs)/.test(name)||!part.visible||name.includes('Mesh'))continue
  const records=[]
  part.traverseVisible(o=>{
   if(!o.isSkinnedMesh)return
   const box=new THREE.Box3(),ndc=new THREE.Box3(),v=new THREE.Vector3(),attr=o.geometry.attributes.position
   for(let i=0;i<attr.count;i++){
    v.fromBufferAttribute(attr,i)
    o.boneTransform(i,v)
    v.applyMatrix4(o.matrixWorld)
    box.expandByPoint(v)
    ndc.expandByPoint(v.project(s.camera))
   }
   records.push({name:o.name,material:o.material.name,tint:o.material.color.getHexString(),vertices:attr.count,triangles:o.geometry.index.count/3,min:box.min.toArray(),max:box.max.toArray(),ndcMin:ndc.min.toArray(),ndcMax:ndc.max.toArray(),maps:Object.keys(o.material).filter(k=>o.material[k]?.isTexture).map(k=>[k,o.material[k].image.width,o.material[k].image.height])})
  })
  if(records.length)parts[name]=records
 }
 return {parts,weights:Object.fromEntries(Object.entries(r.actions).map(([k,a])=>[k,a.getEffectiveWeight()])),times:Object.fromEntries(Object.entries(r.actions).map(([k,a])=>[k,a.time])),speed:p.speed,walkPhase:p.walkPhase,stride:r.stride}
}
module.exports={pose,flash,measure}
