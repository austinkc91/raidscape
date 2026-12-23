'use strict'
// Offline, CPU-only. A negative unit fixture tests the exact page probe against
// a foreground mesh, a displaced instance and a wrong model fingerprint.
const {models,T,matrices,lookup,R}=require('./plan.js')
const probe=require('./cliff-probe.js'),plan=require('./plan.json')
const fs=require('fs'),assert=require('node:assert/strict'),cryptoLib=require('crypto')
const path=require('path'),sites=path.resolve(process.argv[4])
const capture=name=>JSON.parse(fs.readFileSync(path.join(sites,name,'records.json')))
const b=capture('baseline'),a=capture('cliff-section')
const checks=[]
global.THREE=T
async function run(){
 assert.deepEqual(b.errors,[]);assert.deepEqual(a.errors,[])
 assert.deepEqual(b.renderer,a.renderer)
 assert.deepEqual(lookup(b.records,'setup').env,lookup(a.records,'setup').env)
 for(const spec of plan.poses){
  const r=lookup(R,spec.id)
  assert.deepEqual(r,lookup(a.records,spec.id))
  assert.equal(r.asset.triangles,3352);assert.equal(r.draws,1);assert.equal(r.instances,3)
  assert.equal(r.col.length,441)
  const files=['baseline','cliff-section'].map(dir=>fs.readFileSync(path.join(sites,dir,spec.id+'.png')))
  for (const buf of files){assert.equal(buf.readUInt32BE(16),844);assert.equal(buf.readUInt32BE(20),390)}
  assert(!files[0].equals(files[1]))
  for(const index of [0,1]){
   const pin=plan.files[index],{mesh}=models[index]
   assert.equal(models[index].file,pin.file)
   const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,844/390,20,6000)
   const bytes=fs.readFileSync(path.join(process.argv[index+2],'assets/models/mountains/cliff_wall.glb'))
   const mat=JSON.parse(bytes.slice(20,20+bytes.readUInt32LE(12))).materials[0]
   const image={width:1024,height:1024}
   Object.assign(mesh.material,{normalScale:{x:mat.normalTexture.scale},roughness:mat.pbrMetallicRoughness.roughnessFactor,metalness:mat.pbrMetallicRoughness.metallicFactor,
    map:{image,encoding:3001},normalMap:{image,encoding:3000}})
   scene.add(mesh);scene.add(camera)
   const who={position:new T.Vector3(r.camera[12],r.camera[13]-410*Math.sin(44*Math.PI/180),r.camera[14]-410*Math.cos(44*Math.PI/180))}
   RS.Scene3D={scene,camera,_w:844,_h:390,playerRig:{root:who}}
   RS.ModelLibrary={get:k=>({geometry:mesh.geometry,status:'ready',file:k+'.glb'})}
   RS.WorldLife={getWeather:()=>r.weather}
   global.__game={screen:'raid',camera:{userZoom:1},world:{isBlocked:()=>r.col[220]==='1'},player:{x:spec.x,y:spec.y,r:15}}
   const row={view:spec.view,index,pngSHA:cryptoLib.createHash('sha256').update(files[index]).digest('hex'),matchingCollisionSamples:r.col.length}
   for(const d of [0,30]){
    new T.Matrix4().fromArray(r.camera).decompose(camera.position,camera.quaternion,camera.scale)
    camera.position.x+=d*Math.cos(spec.angle)
    camera.position.z+=d*Math.sin(spec.angle)
    scene.updateMatrixWorld(true)
    const hit=await probe({spec,pin,index})
    const q=spec.target.proof[2*index+(d>0?1:0)].q
    assert(Math.hypot(q.x-hit.projection[0],q.y-hit.projection[1])<1e-6)
    row[d?'estimatedLeadProjection':'recordedMatrixProjection']=hit.projection
    row.face=hit.face
   }
   const obstruction=new T.Mesh(new T.BoxGeometry(5,5,5),new T.MeshBasicMaterial())
   obstruction.position.copy(camera.position).lerp(new T.Vector3(...spec.target.centers[index]),.65)
   scene.add(obstruction);scene.updateMatrixWorld(true)
   await assert.rejects(()=>probe({spec,pin,index}),/obstructed/)
   scene.remove(obstruction)
   await assert.rejects(()=>probe({spec,pin:plan.files[1-index],index}),/SHA mismatch/)
   mesh.setMatrixAt(spec.target.piece,new T.Matrix4())
   await assert.rejects(()=>probe({spec,pin,index}),/unique visible instance/)
   mesh.setMatrixAt(spec.target.piece,matrices[spec.target.piece])
   checks.push({...row,obstructionRejected:true,wrongGeometryRejected:true,displacedInstanceRejected:true})
  }
 }
 console.log(JSON.stringify({renderer:b.renderer,scope:'CPU replay of local cliff geometry only. Full-scene first hit and live HUD are pending.',checks},null,2))
}
run().catch(e=>{console.error(e);process.exit(1)})
