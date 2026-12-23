'use strict'
const fs=require('fs'),path=require('path'),crypto=require('crypto')
function inspect(root){
 const b=fs.readFileSync(path.join(root,'assets/models/hero/adventurer.glb')),len=b.readUInt32LE(12),g=JSON.parse(b.subarray(20,20+len)),origin=28+len
 function read(ix){
  const a=g.accessors[ix],v=g.bufferViews[a.bufferView],off=origin+(v.byteOffset||0)+(a.byteOffset||0),w={SCALAR:1,VEC3:3,VEC4:4}[a.type],f={5121:'readUInt8',5123:'readUInt16LE',5125:'readUInt32LE',5126:'readFloatLE'}[a.componentType],bytes={5121:1,5123:2,5125:4,5126:4}[a.componentType]
  if(a.sparse||!f||!w||v.buffer!==0)throw Error('unsupported data')
  return Array.from({length:a.count},(_,i)=>Array.from({length:w},(_,j)=>b[f](off+(v.byteStride||w*bytes)*i+j*bytes)/(a.normalized?2**(8*bytes)-1:1)))
 }
 const parts={}
 for(const node of g.nodes.filter(n=>/^Hero(GearBoots|NeutralBoots|GearLegs|Body)/.test(n.name)&&n.mesh!==undefined)){
  let points=[],jointCounts={},faces=0,wideFaces=0
  for(const p of g.meshes[node.mesh].primitives){
   let coord=read(p.attributes.POSITION),joint=read(p.attributes.JOINTS_0),weight=read(p.attributes.WEIGHTS_0),indices=p.indices!==undefined?read(p.indices).flat():coord.map((_,i)=>i)
   for(let i=0;i<indices.length;i+=3){
    faces++
    if(indices.slice(i,i+3).every(j=>Math.abs(coord[j][2])>20))wideFaces++
   }
   for(const i of new Set(indices)){
    points.push(coord[i])
    const name=g.nodes[g.skins[node.skin].joints[joint[i][weight[i].indexOf(Math.max(...weight[i]))]]].name
    jointCounts[name]=(jointCounts[name]||0)+1
   }
  }
  const extents=pts=>Object.fromEntries(['X','Y','Z'].map((axis,i)=>{
    const xs=pts.map(v=>v[i]).sort((x,y)=>x-y),q=x=>xs[Math.floor(x*(xs.length-1))]
    return [axis,{min:q(0),max:q(1),extent:q(1)-q(0),p01:q(.01),p99:q(.99),central98width:q(.99)-q(.01)}]
  }))
  const byHeight={}
  for(let y=0;y<50;y+=10){
    const segment=points.filter(p=>p[1]>=y&&p[1]<y+10)
    if(segment.length>0)byHeight[y]={vertices:segment.length,width:extents(segment).Z.extent,depth:extents(segment).X.extent}
  }
  parts[node.name]={indexedVertices:points.length,triangles:faces,extent:extents(points),byHeight,dominantBone:jointCounts,verticesOutsideZ20:points.filter(p=>Math.abs(p[2])>20).length,trianglesFullyOutsideZ20:wideFaces}
 }
 return {sha256:crypto.createHash('sha256').update(b).digest('hex'),parts}
}
const result=Object.fromEntries(process.argv.slice(2).map((r,i)=>[['base','old','fixed'][i],inspect(r)]))
require('node:assert/strict').deepEqual(result.fixed,result.old)
console.log(JSON.stringify(result,null,2))
