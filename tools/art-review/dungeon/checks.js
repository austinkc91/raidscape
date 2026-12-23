'use strict';
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict')
let failures=[]
function check(value,msg){if(!value)failures.push(msg)}
const [before,after]=process.argv.slice(2)
assert.notEqual(fs.realpathSync(before),fs.realpathSync(after),"comparisons require separate captures")
const load=(dir,file)=>JSON.parse(fs.readFileSync(path.join(dir,file+'.json'),'utf8'))
const metal=process.env.METAL==='1'
const pins=require("./pins.json");assert.deepEqual(load(after,"served"),pins);const baselinePins=load(before,"served");assert.equal(Object.keys(baselinePins).length,12);for(const [p,v] of Object.entries(baselinePins))assert(pins[p]&&pins[p]!==v,"unchanged input "+p)
for(const dir of [before,after]){
 const mode=dir===after?'candidate':'baseline'
 const renderer=load(dir,'renderer').renderer
 if(metal)check(/Metal/i.test(renderer)&&!/SwiftShader/i.test(renderer),mode+' Metal required')
 const {errors,bad}=load(dir,'resources')
 check(!errors.length&&!bad.length,mode+' resource failures')
 for(const kind of ['cave','crypt','mine']){
  const k=mode+' '+kind
  const setup=load(dir,kind+'-setup')
  check(setup.loaded.every(o=>o.status==='ready'&&o.key+'.glb'===o.file),k+' all four models and legacy pieces ready')
  check(setup.clearance.every(v=>!v.blocked.length)&&setup.posts.every(v=>v.blocked),k+' collision')
  for(const name of ['north','door','ghost','restore']){
   const m=load(dir,kind+'-'+name)
   const key=k+' '+name,pr=m.pr
   check(!m.blocked,key+' occupied')
   check(pr.ok&&pr.x>844*.12&&pr.x<844*.88&&pr.headY>60&&pr.headY<390*.72,key+' hero projection')
   check(m.hits.every(h=>h.faded),key+' blocker not faded')
   if(name==='ghost'){
    check(m.hits.length>0&&m.faded.length>0,key+' missing live ray hit or fade')
    for(const f of m.faded)check(f.count===1&&f.saved&&f.ghosts.length&&f.ghosts.every(([alpha,transparent,depthWrite])=>alpha===.1&&transparent&&!depthWrite),key+' ghost properties')
   }else check(!m.faded.length,key+' fade not restored')
   if(dir===after){
    const ref=load(before,kind+'-'+name)
    for(const prop of ['camera','projection','weather','sun','time','position','zoom'])check(JSON.stringify(ref[prop])===JSON.stringify(m[prop]),key+' unmatched '+prop)
   }
   const type=n=>'dungeons/'+n+'_'+kind
   check(m.legacy>0,key+' legacy textures')
   for(const [model,n] of Object.entries({wall:18,pillar:12,arch_doorway:2,arch_exit:1})){
    const row=m.rows[type(model)]||[],mat=m.mats[type(model)]||{}
    check(row.length===n,key+' '+model+' count')
    check(row.every(o=>o.min.concat(o.max).every(Number.isFinite)),key+' '+model+' finite bounds')
    if(dir===after){
     check(mat.name==='RS_Dungeon_Kit'&&mat.albedo===1536&&mat.normal===1024,key+' '+model+' material')
     if(name!=='ghost'||model!=='arch_exit')check(mat.opacity===1&&!mat.transparent,key+' '+model+' opacity')
    }
   }
   const walls=m.rows[type('wall')]||[]
   const mid=(w,i)=>(w.min[i]+w.max[i])/2
   for(const [a,t,n] of [[2,330,8],[0,160,5],[0,2240,5]]){
    const axis=2-a,cross=axis===0?1:0
    const row=walls.filter(w=>Math.abs(mid(w,a)-t)<60).sort((l,r)=>l.min[axis]-r.min[axis])
    check(row.length===n,key+' wall layout '+t)
    check(row.every(w=>w.max[1]-w.min[1]>150),key+' bay heights')
    if(n===8&&row.length===8)check(row[7].max[0]-row[0].min[0]>1900,key+' north span')
    for(let i=1;i<row.length;i++){
     const p=row[i-1],q=row[i],gap=q.min[axis]-p.max[axis]
     const overlap=Math.min(q.max[cross],p.max[cross])-Math.max(q.min[cross],p.min[cross])
     check(gap>-30&&gap<3&&overlap>=.7*Math.min(q.max[cross]-q.min[cross],p.max[cross]-p.min[cross]),key+' wall seam '+t+' '+i)
    }
   }
  }
  if(metal){
   const perf=load(dir,kind+'-perf')
   check(perf.warmup===20&&perf.samples===120&&perf.p95>0&&perf.p95<260,k+' warm p95')
  }
 }
}
console.log(JSON.stringify({metal,failures},null,2))
if(failures.length)process.exitCode=1
