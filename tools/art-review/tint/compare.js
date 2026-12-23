'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
function compare(output,native){
 const load=dir=>{
  const result=JSON.parse(fs.readFileSync(path.join(output,dir,'records.json')))
  const data=Object.fromEntries(result.records.map(o=>[o.name,o.value]))
  assert.deepEqual(result.errors,[]);assert.equal(data.complete,true)
  if(native)assert(/Metal/i.test(result.renderer.renderer)&&!/swiftshader|llvmpipe/i.test(result.renderer.renderer))
  return data
 }
 const base=load('base'),old=load('old'),fixed=load('fixed')
 for(const alt of [base,old]){
  assert.deepEqual(alt.prep.environment,fixed.prep.environment)
  for(const prop of ['mounts','bones','clips'])assert.deepEqual(alt.hero[prop],fixed.hero[prop])
 }
 for(const prop of ['skinned','visible','renderable','vertices','textures','bytes'])assert.deepEqual(old.hero[prop],fixed.hero[prop],prop)
 const roleChecks={
  mixed:{Armor:['Armor','4da3ff'],Legs:['LegsPlate','b8773f'],BootsRobe:['BootsRobe','8f7dff'],GlovesRobe:['GlovesRobe','8f7dff']},
  leather:{ArmorLeather:['LeatherBody','b98a5a'],LegsLeather:['LegsLeather','b98a5a'],BootsLeather:['BootsLeather','b98a5a'],GlovesLeather:['GlovesLeather','b98a5a'],HelmCoif:['CoifLeather','b98a5a']}
 }
 const shots={},timing={}
 for(const label of ['mixed','leather','ranged'])for(const zoom of [1,1.85]){
  const key=label+'-'+zoom,shot='shot:'+key,gear='gear:'+key
  for(const alt of [base,old]){
   for(const prop of ['world','view','projection','zoom','sun','weather','points'])assert.deepEqual(alt[shot][prop],fixed[shot][prop],key+' '+prop)
   assert.equal(alt[shot].zoom,zoom)
   for(const prop of ['actual','gear','back','mounted','weaponPart'])assert.deepEqual(alt[gear][prop],fixed[gear][prop],key+' '+prop)
  }
  const before=old[gear].parts,after=fixed[gear].parts
  const maps=parts=>Object.fromEntries(Object.entries(parts).map(([name,materials])=>[name,materials.map(m=>m.maps)]))
  assert.deepEqual(maps(before),maps(after),key+' map assignments')
  const report={}
  for(const [part,[name,hex]] of Object.entries(roleChecks[label]||roleChecks.mixed)){
   const node='HeroGear'+part,m=after[node].find(m=>m.name===name)
   assert(m&&m.map&&m.maps.length,key+' missing textured '+name)
   for(let i=0;i<6;i+=2)assert(Math.abs(parseInt(m.hex.slice(i,i+2),16)-parseInt(hex.slice(i,i+2),16))<=1,key+' tint '+name+' '+m.hex+' expected '+hex)
   report[node]={base:base[gear].parts[node],old:before[node],fixed:after[node]}
  }
  if(label==='leather')assert(after.HeroGearArmorLeather.some(m=>m.name==='HeroLicensedSkin'&&['ffffff','fefefe'].includes(m.hex)))
  shots[key]=report
  if(native&&zoom===1){
   const stats={}
   for(const [source,data] of Object.entries({base,old,fixed})){
    const r=data['warm:'+label]
    assert.equal(r.count,120);assert.equal(r.warmup,20);assert.equal(r.metrics.length,120)
    assert.deepEqual(r.gear,fixed[gear].actual);assert.deepEqual(r.xyz,fixed[shot].world)
    stats[source]={p50:r.p50,p95:r.p95,maxCalls:Math.max(...r.metrics.map(m=>m.calls)),maxTriangles:Math.max(...r.metrics.map(m=>m.triangles)),maxTextures:Math.max(...r.metrics.map(m=>m.textures))}
   }
   timing[label]=stats
  }
 }
 const result={native,shots,timing}
 console.log(JSON.stringify({native,shots:Object.keys(shots),timing},null,2))
 fs.writeFileSync(path.join(output,'comparison.json'),JSON.stringify(result,null,2))
}
module.exports=compare
if(require.main===module)compare(process.argv[2]||'.',false)
