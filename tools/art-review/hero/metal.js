#!/usr/bin/env node
'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),cp=require('node:child_process'),crypto=require('node:crypto')
const [base,head,output]=process.argv.slice(2).map(f=>path.resolve(f))
assert(base&&head&&output,'usage: node metal.js BASE CHECKOUT OUTPUT')
for(const root of [base,head]){
 const rel=path.relative(fs.realpathSync(root),output)
 assert(rel.startsWith('..'+path.sep),'Use a new evidence directory outside both repositories')
}
fs.mkdirSync(output)
const hashes=(root)=>Object.fromEntries(['assets/models/hero/adventurer.glb','assets/models/hero/manifest.json','assets/models/hero/PROVENANCE.md','js/scene3d.js','sw.js'].map(f=>[f,fs.existsSync(path.join(root,f))?crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex'):null]))
const old=hashes(base),next=hashes(head)
fs.writeFileSync(path.join(output,'identities.json'),JSON.stringify({old,next},null,2))
assert.equal(old['assets/models/hero/adventurer.glb'],'7e84174ebbf20282b262370f3a6beca1977765ef8c5b3029618654f0af92c31e')
assert.equal(next['assets/models/hero/adventurer.glb'],'3da49355deef1568c6191c6a7cd467282bff9dcb934ab6262627893ae724e121')
assert.equal(next['assets/models/hero/manifest.json'],'7ea25e10895132732b5877bcfbea72c54c65cccebb85a94103146ee618597b51')
assert.equal(next['assets/models/hero/PROVENANCE.md'],'9e4adef2738390f1f8a894b47331a21ce748df08701b5a3ddb223ef2928604d4')
for(const [label,root] of [['before',base],['candidate',head]]){
 cp.execFileSync(process.execPath,[path.join(__dirname,'run.js'),root,path.join(output,label)],{env:{...process.env,NATIVE:'1'},stdio:'inherit'})
}
assert.deepEqual(old,hashes(base));assert.deepEqual(next,hashes(head))
require('./compare')(output,true)
