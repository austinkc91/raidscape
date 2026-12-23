'use strict'
const fs=require('fs'),crypto=require('crypto'),assert=require('node:assert/strict'),path=require('path')
const [base,cand,sites]=process.argv.slice(2).map(v=>path.resolve(v))
global.window=global
for (const f of ['utils','items','equipment','data','world_mountains']) require(base+'/js/'+f+'.js')
const T=require(base+'/vendor/three.min.js')
const read=p=>JSON.parse(fs.readFileSync(p))
const R=read(sites+'/baseline/records.json').records,lookup=(R,k)=>R.find(f=>f.name===k).value
const wall=RS.Mountains.passes.find(p=>p.id==='pinecrest_gap').walls.find(w=>w.model==='mountains/cliff_wall')
const locals=lookup(R,'cliff-south').local
const matrices=wall.pieces.map(({x,y,rot,scale})=>{
 const px=x-240*scale*Math.cos(rot),pz=y-240*scale*Math.sin(rot)
 const pos=locals.find(([a,_,b])=>Math.hypot(a-px,b-pz)<.002)
 assert(pos)
 const m=new T.Matrix4().makeRotationY(-rot).scale(new T.Vector3(scale,scale,scale)).setPosition(...pos)
 return m.fromArray(new Float32Array(m.elements))
})
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
function load(root){
 const b=fs.readFileSync(root+'/assets/models/mountains/cliff_wall.glb')
 const end=20+b.readUInt32LE(12),g=JSON.parse(b.slice(20,end)),p=g.meshes[0].primitives[0]
 assert.equal(g.nodes.length,1)
 for(const k of ['matrix','translation','rotation','scale'])assert(!g.nodes[0][k])
 const data=i=>{
  const a=g.accessors[i],v=g.bufferViews[a.bufferView],C=({5123:Uint16Array,5126:Float32Array,5125:Uint32Array})[a.componentType]
  assert(!v.byteStride&&!a.sparse)
  return new C(b.buffer,b.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1))
 }
 const idx=data(p.indices),pos=data(p.attributes.POSITION)
 const seq=Float32Array.from(Array.from(idx).flatMap(i=>Array.from(pos.slice(3*i,3*i+3))))
 const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(seq,3))
 const mesh=new T.InstancedMesh(geo,new T.MeshBasicMaterial({side:T.DoubleSide}),matrices.length)
 matrices.forEach((m,i)=>mesh.setMatrixAt(i,m))
 return {mesh,seq,digest:sha(Buffer.from(seq.buffer)),file:sha(b),uris:g.images.map(v=>v.uri)}
}
const models=[load(base),load(cand)]
if(require.main!==module)module.exports={models,T,matrices,lookup,R}
else {
const plans={files:models.map(({digest,file,uris})=>({digest,file,uris})),poses:[]}
const near=(u,v)=>Math.hypot(u.x-v.x,u.y-v.y)
for(const [id,view] of [['cliff-south','pinecrest-southwall'],['cliff-arch','pinecrest-arch-joins']]){
 const r=lookup(R,id),[x,y,angle]=lookup(R,'views').find(v=>v.name===id).pos
 const cameras=[0,30].map(a=>{
  const m=new T.Matrix4().fromArray(r.camera),eye=new T.Vector3().setFromMatrixPosition(m)
  eye.x+=Math.cos(angle)*a;eye.z+=Math.sin(angle)*a
  m.setPosition(eye)
  const vp=new T.Matrix4().fromArray(r.proj).multiply(m.invert())
  return {eye,proj:q=>{const pt=q.clone().applyMatrix4(vp);return {x:(pt.x+1)*422,y:(1-pt.y)*195,z:pt.z}}}
 })
 let candidates=[]
 for(let piece=0;piece<3;piece++)for(let face=0;face<3352;face++){
  const versions=models.map(({mesh})=>{
   const pts=[0,1,2].map(i=>new T.Vector3().fromBufferAttribute(mesh.geometry.attributes.position,face*3+i).applyMatrix4(matrices[piece]))
   const center=new T.Vector3()
   const weights=face===611?[.1,.3,.6]:face===737?[.45,.15,.4]:[1/3,1/3,1/3]
   pts.forEach((pt,j)=>center.addScaledVector(pt,weights[j]))
   return {center,pts}
  })
  const delta=versions[0].center.distanceTo(versions[1].center)
  let good=true,proof=[]
  for(const [i,{pts,center}] of versions.entries())for(const {eye,proj} of cameras){
   const q=proj(center),v=pts.map(proj),margin=Math.min(q.x,844-q.x,q.y,390-q.y)
   if(margin<25||q.z>1||q.z< -1||center.distanceTo(eye)>595){good=false;break}
   const radius=Math.min(...v.map((pt,j)=>{const other=v[(j+1)%3];return Math.abs((other.x-pt.x)*(q.y-pt.y)-(other.y-pt.y)*(q.x-pt.x))/near(pt,other)}))
   if(radius<1){good=false;break}
   const hits=new T.Raycaster(eye,center.clone().sub(eye).normalize(),0,600).intersectObject(models[i].mesh,false).filter(v=>Math.abs(proj(v.point).z)<1)
   const hit=hits[0]
   if(!hit||hit.instanceId!==piece||hit.faceIndex!==face||hit.point.distanceTo(center)>.002){good=false;break}
   proof.push({q,radius,margin,distance:hit.distance})
  }
  if(!good)continue
  const rating=Math.min(...proof.map(({q,radius,distance,margin})=>Math.min(radius,14)*2+Math.min(100,margin)*.45+Math.min(distance,200)*.06-Math.max(0,q.y-270)*.17-Math.max(0,q.x-560)*.15-Math.max(0,260-q.x)*.15))
  candidates.push({piece,face,rating,delta,matrix:matrices[piece].toArray(),centers:versions.map(v=>v.center.toArray()),proof})
 }
 candidates.sort((a,b)=>b.rating-a.rating)
 const target=candidates.find(t=>t.face===(id==='cliff-south'?611:737))
 assert(target&&target.delta<.01)
 target.weights=target.face===611?[.1,.3,.6]:[.45,.15,.4]
 plans.poses.push({id,view,x,y,angle,origin:r.target,originProjection:r.projection,checked:candidates.length,target})
}
console.log(JSON.stringify(plans,null,2))
}
