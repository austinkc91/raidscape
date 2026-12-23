const fs=require('fs'),crypto=require('crypto'),path=require('path'),assert=require('assert/strict')
const inspect=root=>{
 const bytes=fs.readFileSync(path.join(root,'assets/models/hero/adventurer.glb'))
 const n=bytes.readUInt32LE(12),g=JSON.parse(bytes.subarray(20,20+n)),origin=28+n,sha256=crypto.createHash('sha256').update(bytes).digest('hex')
 function read(ix){
  const a=g.accessors[ix],v=g.bufferViews[a.bufferView],off=origin+(v.byteOffset||0)+(a.byteOffset||0),w={SCALAR:1,VEC3:3,VEC4:4}[a.type],f={5121:'readUInt8',5123:'readUInt16LE',5125:'readUInt32LE',5126:'readFloatLE'}[a.componentType],bytesPerComponent={5121:1,5123:2,5125:4,5126:4}[a.componentType]
  if(a.sparse||!f||!w||v.buffer!==0)throw Error('unsupported data')
  return Array.from({length:a.count},(_,i)=>Array.from({length:w},(_,j)=>bytes[f](off+(v.byteStride||w*bytesPerComponent)*i+j*bytesPerComponent)))
 }
 function mesh(name){
  const node=g.nodes.find(n=>n.name===name)
  const seen=new Map(),edges=new Map(),points=[],triangles=[]
  for(const p of g.meshes[node.mesh].primitives){
   const positions=read(p.attributes.POSITION).map(v=>v.join(',')),indices=read(p.indices).flat()
   assert(!p.mode||p.mode===4)
   for(let i=0;i<indices.length;i+=3){
    let tri=indices.slice(i,i+3).map(j=>positions[j]);triangles.push(tri)
    for(let k=0;k<3;k++){
     seen.set(tri[k],true)
     const key=[tri[k],tri[(k+1)%3]].sort().join('|')
     edges.set(key,(edges.get(key)||0)+1)
    }
   }
  }
  const open=new Set([...edges].filter(([k,n])=>n===1).map(([k])=>k))
  const openVerts=new Set([...open].flatMap(e=>e.split('|')))
  return {edges,open,openVerts,seen}
 }
 const node=g.nodes.find(n=>n.name==='HeroGearBootsRobe'),meshData=g.meshes[node.mesh]
 assert.equal(meshData.primitives.length,1)
 const p=meshData.primitives[0],coord=read(p.attributes.POSITION),ix=read(p.indices).flat()
 const boneIds=read(p.attributes.JOINTS_0),weights=read(p.attributes.WEIGHTS_0),names=g.skins[node.skin].joints.map(k=>g.nodes[k].name)
 const bones=boneIds.map((ids,i)=>names[ids[weights[i].indexOf(Math.max(...weights[i]))]])
 const legs=g.meshes[g.nodes.find(n=>n.name==='HeroGearLegsRobe').mesh].primitives[0]
 const legVerts=new Set(read(legs.attributes.POSITION).map(p=>p.join(',')))
 const legMatch=coord.map(x=>legVerts.has(x.join(',')))
 function components(eps,edgeOnly){
  const key=coord.map((v,i)=>eps<0?String(i):eps===0?v.join(','):v.map(x=>Math.round(x/eps)).join(','))
  const own=new Map(),parent=Array.from({length:ix.length/3},(_,i)=>i)
  function find(k){while(k!==parent[k]){parent[k]=parent[parent[k]];k=parent[k]}return k}
  for(let i=0;i<ix.length;i+=3)for(let j=0;j<3;j++){
   const a=key[ix[i+j]],b=key[ix[i+(j+1)%3]]
   if(edgeOnly&&a===b)continue
   const link=edgeOnly?[a,b].sort().join('|'):a
   if(own.has(link))parent[find(i/3)]=find(own.get(link))
   else own.set(link,i/3)
  }
  const groups=new Map()
  for(let i=0;i<ix.length;i+=3){
   const r=find(i/3)
   if(!groups.has(r))groups.set(r,{n:0,verts:new Set()})
   const grp=groups.get(r);grp.n++;for(let j=0;j<3;j++)grp.verts.add(ix[i+j])
  }
  const pieces=[...groups.values()].map(({n,verts})=>{
   const points=[...verts].map(i=>coord[i]),box=[0,1,2].map(k=>[Math.min(...points.map(v=>v[k])),Math.max(...points.map(v=>v[k]))])
   let dominant={},matched=0
   for(const i of verts){dominant[bones[i]]=(dominant[bones[i]]||0)+1;if(legMatch[i])matched++}
   return {triangles:n,indexedVertices:verts.size,box,dominantBone:dominant,matchingLegVertices:matched}
  }).sort((x,y)=>y.triangles-x.triangles)
  return {link:edgeOnly?'edge':'vertex',coordinates:eps<0?'index':eps===0?'exact':'rounded to '+eps,pieceCount:pieces.length,trianglesInComponentsTouchingRobeLegs:pieces.reduce((n,p)=>n+(p.matchingLegVertices?p.triangles:0),0),largest:pieces.slice(0,12)}
 }
 const runs=[]
 for(const eps of [-1,0,0.0001,0.001,0.01])for(const edgeOnly of [true,false])runs.push(components(eps,edgeOnly))
 return {sha256,node:node.name,children:node.children||[],mesh:node.mesh,primitiveCount:meshData.primitives.length,triangles:ix.length/3,material:g.materials[p.material].name,runs}
}
const result=inspect(process.argv[2])
console.log(JSON.stringify(result,null,2))
