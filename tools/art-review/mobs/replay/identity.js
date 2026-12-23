'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
const ids=['mob_goblin','mob_skeleton','mob_bandit','mob_wolf','mob_troll','mob_frost_giant','mob_wraith','mob_dark_knight']
const read=(root,f)=>fs.readFileSync(path.join(root,f))
function parse(root,id){
 const b=read(root,'assets/models/enemies/'+id+'.glb')
 const n=b.readUInt32LE(12),g=JSON.parse(b.subarray(20,20+n)),start=n+28
 assert.equal(b.readUInt32LE(8),b.length)
 assert.equal(g.meshes[0].primitives.length,2);assert.equal(g.animations.length,8)
 assert.equal(g.textures.length,1);assert.equal(g.images.length,1)
 for(const p of g.meshes[0].primitives)assert.equal(g.materials[p.material].pbrMetallicRoughness.baseColorTexture.index,0)
 const views=g.bufferViews.map(v=>{
  assert.equal(v.buffer,0)
  const off=start+(v.byteOffset||0)
  assert(off+v.byteLength<=b.length)
  return digest(b.subarray(off,off+v.byteLength))
 })
 return {g,views,bytes:b.length,hash:digest(b)}
}
function verify({before,after}){
 const get=root=>Object.fromEntries(['js/scene3d.js','sw.js','assets/models/hero/adventurer.glb','assets/models/enemies/manifest.json',...ids.map(id=>'assets/models/enemies/'+id+'.glb')].map(f=>[f,digest(read(root,f))]))
 const hashes={before:get(before),after:get(after)}
 hashes.after['assets/models/enemies/mob_grain.png']=digest(read(after,'assets/models/enemies/mob_grain.png'))
 assert.deepEqual(hashes,require('./pinned.json'))
 const checks={}
 for(const id of ids){
  const a=parse(before,id),b=parse(after,id)
  for(const k of ['nodes','skins','scenes','accessors','animations','meshes','textures','materials','samplers'])assert.deepEqual(a.g[k],b.g[k],id+' '+k)
  assert.equal(b.g.images[0].uri,'enemies/mob_grain.png')
  assert.equal(a.g.images[0].bufferView,a.views.length-1)
  assert.deepEqual(a.views.slice(0,-1),b.views,id+' binary payload')
  assert.deepEqual(a.g.bufferViews.slice(0,-1),b.g.bufferViews)
  checks[id]={beforeBytes:a.bytes,afterBytes:b.bytes,oldEmbeddedPng:a.views.at(-1),verifiedBufferViews:b.views.length,payloadSha256:digest(JSON.stringify(b.views)),animations:b.g.animations.map(m=>m.name),joints:b.g.skins[0].joints.length}
 }
 return {hashes,checks}
}
module.exports=verify
if(require.main===module)console.log(JSON.stringify(verify({before:process.argv[2],after:process.argv[3]}),null,2))
