'use strict';
// Executed in the live page via the existing native harness. Read-only.
module.exports=async function probe({spec,pin,index}) {
  const T=window.THREE,g=window.__game,RS=window.RS,s=RS.Scene3D
  const cam=s.camera, key='mountains/cliff_wall'
  const rec=RS.ModelLibrary.get(key), geo=rec.geometry, pos=geo.attributes.position
  const ensure=(cond,msg)=>{if(!cond)throw Error(spec.view+': '+msg)}
  ensure(g.screen==='raid'&&!g.insideDungeon,'wrong scene')
  ensure(s._w===844&&s._h===390&&g.camera.userZoom===1,'wrong viewport or zoom')
  ensure(Math.hypot(g.player.x-spec.x,g.player.y-spec.y)<1&&!g.world.isBlocked(g.player.x,g.player.y,g.player.r),'hero displaced or blocked')
  ensure(rec.status==='ready'&&rec.file===key+'.glb'&&!geo.index&&pos.count===10056,'wrong loaded model')
  const sum=await crypto.subtle.digest('SHA-256',new Uint8Array(pos.array.buffer,pos.array.byteOffset,pos.array.byteLength))
  const digest=Array.from(new Uint8Array(sum),n=>n.toString(16).padStart(2,'0')).join('')
  ensure(digest===pin.digest,'loaded geometry SHA mismatch')
  const planned=spec.target,face=planned.face
  const matches=[],meshes=[]
  s.scene.traverseVisible(o=>{
    if(!o.isMesh||!o.geometry||!o.material||!cam.layers.test(o.layers))return
    if(![].concat(o.material).some(m=>m.visible&&(!m.transparent||m.opacity>0)))return
    meshes.push(o)
    if(o.geometry!==geo||!o.isInstancedMesh)return
    for(let i=0;i<o.count;i++){
      const M=new T.Matrix4();o.getMatrixAt(i,M);M.premultiply(o.matrixWorld)
      if(M.elements.every((n,j)=>Math.abs(n-planned.matrix[j])<(j>=12?.002:1e-5)))matches.push({o,i,M})
    }
  })
  ensure(matches.length===1,'expected a unique visible instance matching the planned world transform, found '+matches.length)
  const {o,i,M}=matches[0], mat=[].concat(o.material)[0]
  ensure(mat.visible&&!mat.transparent&&mat.opacity===1&&mat.depthWrite&&mat.colorWrite,'cliff is hidden or fading')
  ensure(mat.map.image.width===1024&&mat.map.image.height===1024&&mat.normalMap.image.width===1024&&mat.normalMap.image.height===1024,'map dimensions')
  ensure(mat.map.encoding===3001&&mat.normalMap.encoding===3000&&mat.metalness===0,'map encoding or metalness')
  ensure(Math.abs(mat.roughness-[.88,.92][index])<1e-5&&Math.abs(Math.abs(mat.normalScale.x)-[1,.83][index])<.01,'roughness or normal scale')
  const world=new T.Vector3()
  planned.weights.forEach((w,j)=>world.addScaledVector(new T.Vector3().fromBufferAttribute(pos,3*face+j).applyMatrix4(M),w))
  ensure(world.distanceTo(new T.Vector3(...planned.centers[index]))<.002,'world point shifted off pinned triangle')
  const project=v=>{const p=v.clone().project(cam);return [(1+p.x)*422,(1-p.y)*195,p.z]}
  const xy=project(world),hero=project(s.playerRig.root.position)
  const safe=([x,y,z])=>x>=16&&x<=828&&y>=16&&y<=374&&z>=-1&&z<=1
  ensure(safe(xy)&&safe(hero),'unreachable target or hero '+JSON.stringify({xy,hero}))
  const dir=world.clone().sub(cam.position),d=dir.length()
  ensure(d>0&&d<600,'distance outside original limit')
  const ray=new T.Raycaster(cam.position,dir.normalize(),0,d+.02)
  const hit=ray.intersectObjects(meshes,false).find(h=>{
    const material=[].concat(h.object.material)[h.face?.materialIndex||0]
    const z=project(h.point)[2]
    return z>=-1&&z<=1&&material&&material.visible&&(!material.transparent||material.opacity>0)
  })
  ensure(hit&&hit.object===o&&hit.object.geometry===geo&&hit.instanceId===i&&hit.faceIndex===face&&hit.point.distanceTo(world)<.002,
    'unreachable or obstructed target. First hit '+JSON.stringify(hit?{name:hit.object.name,correctGeometry:hit.object.geometry===geo,instanceId:hit.instanceId,faceIndex:hit.faceIndex,distance:hit.distance}:'none'))
  return {key,digest,view:spec.view,piece:planned.piece,world:world.toArray(),hit:hit.point.toArray(),face:hit.faceIndex,instance:hit.instanceId,transform:M.toArray(),distance:hit.distance,
    projection:xy,hero,cam:cam.position.toArray(),player:[g.player.x,g.player.y],weather:RS.WorldLife.getWeather(),zoom:g.camera.userZoom}
}
