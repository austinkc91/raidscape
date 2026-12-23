'use strict'
module.exports=function inspect(v){
 const s=RS.Scene3D,g=__game,w=g.world,c=s.camera,p=g.player,geom=RS.ModelLibrary.get(v.id).geometry,T=THREE
 const width=innerWidth,height=innerHeight,viewport=[width,height],safe=v.name!=='market'?[390,99,558,304]:[210,99,405,304]
 const project=point=>{const q=point.clone().project(c); return new T.Vector3((1+q.x)*width/2,(1-q.y)*height/2,q.z)}
 const meshes=[],matches=[]
 s.scene.traverseVisible(o=>{
  if(!o.isMesh||!o.layers.test(c.layers))return
  const mats=Array.isArray(o.material)?o.material:[o.material]
  if(!mats.some(m=>m&&m.visible&&m.opacity>0&&m.depthWrite))return
  meshes.push(o)
  if(o.geometry!==geom)return
  for(let i=0;i<(o.isInstancedMesh?o.count:1);i++){
    const mat=new T.Matrix4()
    if(o.isInstancedMesh)o.getMatrixAt(i,mat)
    mat.premultiply(o.matrixWorld)
    if(new T.Vector3().setFromMatrixPosition(mat).distanceTo(new T.Vector3(...v.target))<.05)
      matches.push({o,index:o.isInstancedMesh?i:null,mat})
  }
 })
 if(matches.length!==1)throw Error('Expected one visible instance of '+v.id+' at '+v.target+', found '+matches.length)
 const {o,index,mat}=matches[0],attr=geom.attributes.position,box=new T.Box3(),worldBox=new T.Box3(),q=new T.Vector3()
 for(let k=0;k<attr.count;k++){
  q.fromBufferAttribute(attr,k).applyMatrix4(mat)
  worldBox.expandByPoint(q);box.expandByPoint(project(q))
 }
 const bounds=[box.min.x,box.min.y,box.max.x,box.max.y],depth=[box.min.z,box.max.z]
 const inside=bounds[0]>=safe[0]&&bounds[1]>=safe[1]&&bounds[2]<=safe[2]&&bounds[3]<=safe[3]&&depth[0]>-1&&depth[1]<1
 const ray=new T.Raycaster(),aim=[v.target[0],v.target[1]+v.height,v.target[2]],pixel=project(new T.Vector3(...aim)).toArray()
 // Broad phase only. Do not mutate runtime bounds or skip deformable meshes.
 const cache=new Map(),occluders=[]
 for(const mesh of meshes){
  const a=mesh.geometry.attributes.position
  if(!a||mesh.isSkinnedMesh||mesh.morphTargetInfluences||mesh===o){occluders.push([mesh,null]);continue}
  if(!cache.has(a))cache.set(a,new T.Box3().setFromBufferAttribute(a))
  const ranges=[]
  for(let i=0;i<(mesh.isInstancedMesh?mesh.count:1);i++){
    const m=new T.Matrix4()
    if(mesh.isInstancedMesh)mesh.getMatrixAt(i,m)
    m.premultiply(mesh.matrixWorld)
    ranges.push(cache.get(a).clone().applyMatrix4(m).expandByScalar(.05))
  }
  occluders.push([mesh,ranges])
 }
 const point=new T.Vector3()
 const cast=(x,y)=>{
   ray.setFromCamera(new T.Vector2(x*2/width-1,1-y*2/height),c)
   const firstTarget=h=>h.object===o&&(index===null||h.instanceId===index)
   const target=ray.intersectObject(o,false).find(firstTarget)
   if(!target)return {x,y,hit:false}
   ray.far=target.distance+.02
   const relevant=[]
   for(const [mesh,ranges] of occluders){
    if(!ranges||ranges.some(r=>r.containsPoint(ray.ray.origin)||(ray.ray.intersectBox(r,point)&&point.distanceTo(ray.ray.origin)<=ray.far+.05)))relevant.push(mesh)
   }
   const first=ray.intersectObjects(relevant,false)[0]
   ray.far=Infinity
   if(!first)throw Error('Inconsistent nearest hit')
   return {x,y,hit:true,nearest:firstTarget(first),targetDistance:target.distance,firstDistance:first.distance,firstPoint:first.point.toArray(),instance:first.instanceId,firstName:first.object.name||first.object.parent?.name,firstId:first.object.id}
 }
 const center=cast(pixel[0],pixel[1]),samples=[],N=7
 for(let i=0;i<N;i++)for(let j=0;j<N;j++)samples.push(cast(bounds[0]+(i+.5)/N*(bounds[2]-bounds[0]),bounds[1]+(j+.5)/N*(bounds[3]-bounds[1])))
 const hit=samples.filter(x=>x.hit).length,nearest=samples.filter(x=>x.nearest).length
 const path=[]
 for(let d=0;d<=60;d+=3){
  const x=p.x+Math.cos(v.walkAngle??v.angle)*d,y=p.y+Math.sin(v.walkAngle??v.angle)*d
  path.push({x,y,blocked:w.isBlocked(x,y,p.r)})
 }
 const env=RS.WorldLife.getEnvironment()
 return {name:v.name,inside,bounds,safe,depth,hit,nearest,center,aim,pixel,viewport,player:[p.x,p.y,p.angle,p.r],walkable:path.every(x=>!x.blocked),path,zoom:g.camera.userZoom,camera:c.position.toArray(),quaternion:c.quaternion.toArray(),projection:c.projectionMatrix.toArray(),follow:[g.camera.x,g.camera.y],
    id:v.id,objectId:o.id,index,matrix:mat.toArray(),vertices:attr.count,triangles:(geom.index||attr).count/3,worldBounds:[worldBox.min.toArray(),worldBox.max.toArray()],meshes:meshes.length,samples,clock:env.clockText,phase:env.phase,weather:env.weather}
}
