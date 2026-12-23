'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
function compare(out,native){
 const names=['before','after']
 const data=names.map(dir=>{
  const result=JSON.parse(fs.readFileSync(path.join(out,dir,'records.json')))
  const d=Object.fromEntries(result.records.map(o=>[o.name,o.value]))
  assert.deepEqual(result.errors,[]);assert.equal(d.complete,true)
  if(native)assert(/Metal/i.test(result.renderer.renderer)&&!/swiftshader|llvmpipe/i.test(result.renderer.renderer))
  return d
 })
 const [a,b]=data
 assert.deepEqual(a.prep.environment,b.prep.environment)
 for(const prop of ['bones','clips','mounts','textures','materials'])assert.deepEqual(a.hero[prop],b.hero[prop],prop)
 assert.equal(a.hero.bytes,24096032);assert.equal(b.hero.bytes,24096036)
 const shots={},timings={}
 for(const outfit of ['mixed','robe'])for(const zoom of [1,1.85]){
  const suffix=outfit+'-'+zoom
  for(const prop of ['actual','gear','mounted','back','weaponPart'])assert.deepEqual(a['gear:'+suffix][prop],b['gear:'+suffix][prop],prop)
  for(const d of data){
   const gear=d['gear:'+suffix]
   for(const [k,v] of Object.entries(gear.actual))assert.equal(gear.gear[k],v)
   const mounts=outfit==='mixed'?[['weapons/shield_kite','HeroShieldMountL','forearm_L'],['weapons/sword_long','HeroWeaponMountR','hand_R']]:[['weapons/staff_arcane','HeroWeaponMountR','hand_R']]
   assert.deepEqual(gear.mounted.slice().sort(),mounts.sort())
   const f=d['flash:'+suffix]
   assert.deepEqual(f.before,f.after,'hurt tint must restore all materials')
   assert.equal(f.before.BootsRobe,'8f7dfe')
   assert.notEqual(f.before.BootsRobe,f.hit.BootsRobe)
  }
  assert.deepEqual(a['flash:'+suffix],b['flash:'+suffix])
  if(native&&zoom===1){
   timings[outfit]={}
   for(const [i,d] of data.entries()){
    const r=d['warm:'+outfit]
    assert.equal(r.count,120);assert.equal(r.warmup,20);assert.equal(r.metrics.length,120)
    assert.deepEqual(r.gear,d['gear:'+suffix].actual)
    timings[outfit][names[i]]={p50Ms:r.p50,p95Ms:r.p95,maxCalls:Math.max(...r.metrics.map(m=>m.calls)),maxTriangles:Math.max(...r.metrics.map(m=>m.triangles)),maxTextures:Math.max(...r.metrics.map(m=>m.textures))}
   }
  }
  for(const pose of ['Idle','Walk','Run']){
   const tag=outfit+'-'+pose+'-'+zoom,shot='shot:'+tag,mesh='mesh:'+tag
   for(const prop of ['world','view','projection','zoom','sun','weather','points','palette'])assert.deepEqual(a[shot][prop],b[shot][prop],tag+' '+prop)
   for(const prop of ['weights','times','stride','speed','walkPhase'])assert.deepEqual(a[mesh][prop],b[mesh][prop],tag+' '+prop)
   const summary={}
   for(const [i,d] of data.entries()){
    const frame=d[shot],info=d[mesh],boots=info.parts.HeroGearBootsRobe,legs=info.parts[outfit==='mixed'?'HeroGearLegs':'HeroGearLegsRobe']
    assert.equal(frame.zoom,zoom);assert(info.weights[pose]>.999)
    assert(boots.length&&legs.length)
    assert.equal(boots[0].triangles,i===0?4457:1931)
    if(outfit==='robe')assert.equal(legs[0].triangles,i===0?1950:4476)
    for(const part of [...boots,...legs]){
     assert(part.ndcMin.every(c=>Math.abs(c)<1)&&part.ndcMax.every(c=>Math.abs(c)<1))
     assert(part.maps.length>0)
    }
    const width=parts=>422*(Math.max(...parts.map(p=>p.ndcMax[0]))-Math.min(...parts.map(p=>p.ndcMin[0])))
    const height=parts=>195*(Math.max(...parts.map(p=>p.ndcMax[1]))-Math.min(...parts.map(p=>p.ndcMin[1])))
    summary[names[i]]={bootWidthPx:width(boots),bootHeightPx:height(boots),legWidthPx:width(legs),bootTriangles:boots.reduce((n,p)=>n+p.triangles,0),poseWeight:info.weights[pose],paletteMaxError:Math.max(...frame.palette.map(p=>p.err))}
   }
   assert.deepEqual(a[mesh].parts.HeroGearBootsRobe[0].maps,b[mesh].parts.HeroGearBootsRobe[0].maps)
   assert.equal(b[mesh].parts.HeroGearBootsRobe[0].material,'BootsRobe')
   assert.equal(b[mesh].parts.HeroGearBootsRobe[0].tint,'8f7dfe')
   shots[tag]=summary
  }
 }
 const result={native,shots,timings}
 fs.writeFileSync(path.join(out,'comparison.json'),JSON.stringify(result,null,2))
 console.log(JSON.stringify({native,shots:Object.keys(shots),timings},null,2))
}
module.exports=compare
if(require.main===module)compare(process.argv[2]||'.',false)
