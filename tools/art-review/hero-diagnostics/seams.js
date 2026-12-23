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
 const report={}
 for(const suffix of ['', 'Leather', 'Robe', 'RobeWithPlate']){
  const boots=mesh('HeroGearBoots'+(suffix==='RobeWithPlate'?'Robe':suffix)),legs=mesh('HeroGearLegs'+(suffix==='RobeWithPlate'?'':suffix))
  let shared=[...boots.open].filter(e=>legs.open.has(e))
  let vertices=[...new Set(shared.flatMap(e=>e.split('|')))].map(k=>k.split(',').map(Number))
  report[suffix||'Plate']={bootOpenEdges:boots.open.size,legOpenEdges:legs.open.size,sharedVertexCount:[...boots.seen.keys()].filter(k=>legs.seen.has(k)).length,sharedOpenEdges:shared.length,sharedOpenVertices:vertices.length,sharedOpenVerticesOutsideZ20:vertices.filter(v=>Math.abs(v[2])>20).length,sharedOpenYMin:Math.min(...vertices.map(v=>v[1])),sharedOpenYMax:Math.max(...vertices.map(v=>v[1])),sample:shared.slice(0,3)}
 }
 return {sha256,report}
}
const [base,old,fixed]=process.argv.slice(2).map(inspect)
assert.deepEqual(old,fixed)
console.log(JSON.stringify({base,old,fixed},null,2))
