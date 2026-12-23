'use strict'
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('node:assert/strict')
const pin=require('./30g.json')
const [base,art,before,after]=process.argv.slice(2).map(x=>path.resolve(x))
function sha(root,file){return crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')}
for (const [file,desc] of Object.entries(pin.files))assert.equal(sha(art,file),desc.sha256)
for (const [file,hash] of Object.entries(pin.dependencies))for(const root of [base,art])assert.equal(sha(root,file),hash)
const key='assets/models/dungeons/crystal_cluster.glb'
const frames=[before,after].map((dir,i)=>{
 const a=require(path.join(dir,'cave.json'))
 assert.equal(a.sha,sha([base,art][i],key))
 assert.equal(a.seed,3775752668)
 assert.deepEqual(a.errors,[])
 assert.deepEqual(a.bad,[])
 assert(a.hits[0].target&&a.hits[0].instance===2&&a.draws.includes(3))
 assert(a.occupied&&!a.blocked&&a.target.ok&&a.hero.ok&&a.zoom===1.85)
 const frame=fs.readFileSync(path.join(dir,'cave.png'))
 assert.equal(frame.readUInt32BE(16),844)
 assert.equal(frame.readUInt32BE(20),390)
 console.log(a.sha,a.tris,a.hits[0].face,sha(dir,'cave.png'))
 return a
})
for(const k of ['seed','zoom','projection','camera','weather','sun','hero','target','nearestEnemy','enemies','w'])assert.deepEqual(frames[0][k],frames[1][k],k)
assert.deepEqual(frames.map(f=>f.tris),[1304,372])
