#!/usr/bin/env node
'use strict'
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),cp=require('node:child_process')
const [before,after,output]=process.argv.slice(2).map(f=>path.resolve(f))
assert(before&&after&&output,'usage: node metal.js BEFORE AFTER OUTPUT')
const roots={before,after}
for(const root of Object.values(roots)){
 const rel=path.relative(fs.realpathSync(root),path.join(fs.realpathSync(path.dirname(output)),path.basename(output)))
 assert(rel.startsWith('..'+path.sep),'Use a fresh output directory outside both checkouts')
}
const identities=require('./fingerprints')(roots)
fs.mkdirSync(output)
fs.writeFileSync(path.join(output,'identities.json'),JSON.stringify(identities,null,2))
for(const [label,root] of Object.entries(roots))cp.execFileSync(process.execPath,[path.join(__dirname,'run.js'),root,path.join(output,label)],{env:{...process.env,NATIVE:'1'},stdio:'inherit'})
assert.deepEqual(identities,require('./fingerprints')(roots))
require('./compare')(output,true)
