#!/usr/bin/env node
'use strict'
// Static portability guard plus arithmetic checks. Never opens a game or creates image evidence.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const {minute,slots}=require('./shutter.js')
const roots=process.argv.slice(2)
assert.equal(roots.length,2)
const sha=x=>crypto.createHash('sha256').update(x).digest('hex')
const receipts=[]
for(const root of roots){
 const read=name=>fs.readFileSync(path.join(root,'js',name+'.js'),'utf8')
 const src=read('worldlife'),ui=read('ui'),main=read('main'),input=read('input')
 for(const phrase of ['const CYCLE_SECONDS = 260;','const START_DAY_TIME = 0.34;','state.dayTime = (state.dayTime + dt / CYCLE_SECONDS) % 1;','Math.floor((totalMin % 60) / 5) * 5','env.dirX = 520 + Math.cos(arcAng) * 520;','env.dirZ = -340 - Math.sin(arcAng) * 160;'])assert(src.includes(phrase),'clock source drift: '+phrase)
 assert(main.includes('if (dt > 0.05) dt = 0.05;')&&main.includes('api.input = input;'),'frame or input contract changed')
 assert(ui.includes("window.addEventListener('keydown', function () { dismissHint(); });")&&ui.includes('hintFade = 0.46;'),'hint lifecycle changed')
 assert(input.includes("k.has('KeyD')")&&!input.includes("'KeyU'"),'movement contract changed')
 receipts.push({root,worldlife:sha(src),ui:sha(ui),main:sha(main),input:sha(input)})
}
const plan=require('./plan.json')
assert.deepEqual(plan.poses.map(p=>p.target.face),[611,737])
const timings=[]
for(const [view,slot] of Object.entries(slots)){
 const m=Number(slot.slice(0,2))*60+Number(slot.slice(3))
 const start=(m/1440-.34)*260
 const edge=260*5/1440
 for(let step=0;step<=50;step++){
  const t=m/1440+(step/1000)/260,a=(t-.25)*Math.PI*2
  assert(Math.abs(minute({dirX:520+520*Math.cos(a),dirZ:-340-160*Math.sin(a)})-t*1440)<1e-9)
 }
 timings.push({view,slot,afterDeploySimulationSeconds:start,bucketSimulationMs:edge*1000,minimumSimulationMsAfterFirstFrame:edge*1000-50})
}
console.log(JSON.stringify({scope:'Source and timing arithmetic only. Native captures and traversal outstanding.',roots:receipts,timings},null,2))
