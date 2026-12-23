#!/usr/bin/env node
'use strict'
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),cp=require('node:child_process'),crypto=require('node:crypto')
const [base,old,fixed,output]=process.argv.slice(2).map(f=>path.resolve(f))
assert(base&&old&&fixed&&output,'usage: node metal.js BASE OLD FIXED OUTPUT')
const roots={base,old,fixed}
for(const root of Object.values(roots)){
 const rel=path.relative(fs.realpathSync(root),path.join(fs.realpathSync(path.dirname(output)),path.basename(output)))
 assert(rel.startsWith('..'+path.sep),'Use a fresh evidence directory outside all repositories')
}
fs.mkdirSync(output)
const hashes=(root)=>Object.fromEntries(['assets/models/hero/adventurer.glb','assets/models/hero/manifest.json','assets/models/hero/PROVENANCE.md','js/scene3d.js','sw.js'].map(f=>[f,fs.existsSync(path.join(root,f))?crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex'):null]))
const identities=Object.fromEntries(Object.entries(roots).map(([k,v])=>[k,hashes(v)]))
fs.writeFileSync(path.join(output,'identities.json'),JSON.stringify(identities,null,2))
const scenes={base:'1c407b8c728ebf24b8dfb872da64a8ac4bfe711dc9032c9645bbab76f25af85e',old:'ff653574272032be53c9455b0c68d7d54cfae0b809e90a22aa1e6b4af9eece0a',fixed:'6ea3d54377089d4fa4781142bd5349bb1da9ce5d7e34d53cf431bd0332342442'}
for(const [label,next] of Object.entries(identities)){
 assert.equal(next['js/scene3d.js'],scenes[label])
 assert.equal(next['assets/models/hero/adventurer.glb'],label==='base'?'7e84174ebbf20282b262370f3a6beca1977765ef8c5b3029618654f0af92c31e':'3da49355deef1568c6191c6a7cd467282bff9dcb934ab6262627893ae724e121')
 if(label!=='base'){
 assert.equal(next['assets/models/hero/manifest.json'],'7ea25e10895132732b5877bcfbea72c54c65cccebb85a94103146ee618597b51')
 assert.equal(next['assets/models/hero/PROVENANCE.md'],'86f9c3daab111ad53c82b8127043cec69f23c0d395a040479f8b0437551d9a69')
 }
}
for(const [label,root] of Object.entries(roots)){
 cp.execFileSync(process.execPath,[path.join(__dirname,'run.js'),root,path.join(output,label)],{env:{...process.env,NATIVE:'1'},stdio:'inherit'})
}
for(const [label,root] of Object.entries(roots))assert.deepEqual(identities[label],hashes(root))
require('./compare')(output,true)
