'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')
function inspect(root){
 const hashes=Object.fromEntries(['assets/models/hero/adventurer.glb','assets/models/hero/manifest.json','assets/models/hero/PROVENANCE.md','js/scene3d.js','sw.js'].map(f=>[f,digest(fs.readFileSync(path.join(root,f)))]))
 const b=fs.readFileSync(path.join(root,'assets/models/hero/adventurer.glb')),len=b.readUInt32LE(12),g=JSON.parse(b.subarray(20,20+len)),origin=28+len
 const images=g.images.map(img=>{
   assert.equal(img.uri,undefined)
   const v=g.bufferViews[img.bufferView],start=origin+(v.byteOffset||0),end=start+v.byteLength
   assert.equal(v.buffer,0);assert(end<=b.length)
   return {mime:img.mimeType,sha256:digest(b.subarray(start,end)),bytes:v.byteLength}
 })
 return {hashes,images}
}
function verify(roots){
 const before=inspect(roots.before),after=inspect(roots.after)
 assert.equal(before.hashes['assets/models/hero/adventurer.glb'],'3da49355deef1568c6191c6a7cd467282bff9dcb934ab6262627893ae724e121')
 assert.equal(after.hashes['assets/models/hero/adventurer.glb'],'35a3053e43fdb5d62b5384c8cf194476f2215bb22bdab8e427b180a0ee268ae0')
 assert.equal(before.hashes['js/scene3d.js'],'6ea3d54377089d4fa4781142bd5349bb1da9ce5d7e34d53cf431bd0332342442')
 assert.equal(after.hashes['js/scene3d.js'],before.hashes['js/scene3d.js'])
 assert.equal(before.images.length,23);assert.deepEqual(before.images,after.images)
 assert.equal(before.hashes['assets/models/hero/manifest.json'],'7ea25e10895132732b5877bcfbea72c54c65cccebb85a94103146ee618597b51')
 assert.equal(after.hashes['assets/models/hero/manifest.json'],'7cc774aba1859a97678fbcd75592cd4725716831d98bda14ae928d589ec78e15')
 assert.equal(before.hashes['assets/models/hero/PROVENANCE.md'],'86f9c3daab111ad53c82b8127043cec69f23c0d395a040479f8b0437551d9a69')
 assert.equal(after.hashes['assets/models/hero/PROVENANCE.md'],'a468c18acf936acaaa2306518061c28fa881fc63fce42e8dc560f2acf033d681')
 before.reference='0f2839d6a3c171397e5aa7822b2448edf3479748'
 after.reference='9c5660bf893c939c166302b419e086038672f53c'
 return {before,after}
}
module.exports=verify
if(require.main===module)console.log(JSON.stringify(verify({before:process.argv[2],after:process.argv[3]}),null,2))
