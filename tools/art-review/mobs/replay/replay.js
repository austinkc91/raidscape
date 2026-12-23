#!/usr/bin/env node
'use strict'
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),cp=require('node:child_process')
const [before,after,out]=process.argv.slice(2).map(p=>path.resolve(p))
assert(before&&after&&out,'usage: node replay.js BEFORE AFTER FRESH_OUTPUT')
const roots={before,after}
for(const root of Object.values(roots)){
 const rel=path.relative(fs.realpathSync(root),path.join(fs.realpathSync(path.dirname(out)),path.basename(out)))
 assert(rel.startsWith('..'+path.sep),'Use a fresh output directory outside both checkouts')
}
const identities=require('./identity')(roots)
fs.mkdirSync(out)
fs.writeFileSync(path.join(out,'identities.json'),JSON.stringify(identities,null,2))
const native=process.env.CLOUD!=='1'
for(const [label,root] of Object.entries(roots))cp.execFileSync(process.execPath,[path.join(__dirname,'run.js'),root,path.join(out,label)],{env:{...process.env,NATIVE:native?'1':'0',OFFLINE:''},stdio:'inherit'})
assert.deepEqual(identities,require('./identity')(roots))
require('./compare')(out,native)
