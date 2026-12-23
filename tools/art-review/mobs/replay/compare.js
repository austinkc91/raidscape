'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
function compare(output,native){
 const labels=['before','after']
 const reports=labels.map(k=>JSON.parse(fs.readFileSync(path.join(output,k,'records.json'))))
 const data=reports.map(r=>Object.fromEntries(r.records.map(o=>[o.name,o.value])))
 const result={native,requests:{},shots:{}}
 assert.deepEqual(reports[0].setup,reports[1].setup)
 for(const [index,report] of reports.entries()){
  assert.deepEqual(report.errors,[])
  assert.deepEqual(report.bad.filter(([s,url])=>url.includes('/enemies/mob_')),[])
  if(native)assert(/metal/i.test(report.renderer.renderer)&&!/swiftshader|llvmpipe/i.test(report.renderer.renderer))
  const d=data[index];assert.equal(d.complete,true)
  const glbs=d.requests.filter(r=>r.url.endsWith('.glb'))
  const pngs=d.requests.filter(r=>r.url.endsWith('/mob_grain.png'))
  assert.equal(new Set(glbs.map(r=>r.url)).size,8)
  if(index)assert(pngs.length>=1)
  else assert.equal(pngs.length,0)
  result.requests[labels[index]]={glbs:glbs.length,grain:pngs.length,decodedBodyBytes:d.requests.reduce((n,r)=>n+r.decoded,0)}
 }
 for(const name of ['Idle','Attack','Attack-close','Slam-close']){
  const [a,b]=data.map(d=>d[name]),close=name.endsWith('close'),count=close?2:8
  const resultRow={}
  for(const prop of ['view','proj','environment','weather','sun','zoom','pose'])assert.deepEqual(a[prop],b[prop],name+' '+prop)
  assert.equal(a.zoom,close?1.55:1)
  const all=[]
  for(const [index,row] of [a,b].entries()){
   const wanted=index===0?count:1
   assert.equal(row.stats.length,count);assert.equal(new Set(row.stats.map(r=>r.id)).size,count)
   assert.equal(row.uniqueMaps,wanted)
   assert.equal(new Set(row.observed.map(m=>m.map)).size,wanted)
   assert.equal(new Set(row.observed.map(m=>m.uuid)).size,2*count)
   const maxNDC=[],errors=[]
   for(const [i,r] of row.stats.entries()){
    assert(r.visible&&!r.blocked,r.id+' invisible or blocked')
    assert.equal(r.parts.length,2);assert.equal(Object.keys(r.clips).length,8)
    assert.equal(r.clips[row.pose].weight,1,r.id+' wrong pose')
    for(const prop of ['id','pos','ndc','radius','scale','clips','bones'])assert.deepEqual(r[prop],a.stats[i][prop],name+' '+r.id+' '+prop)
    for(const b of r.bones)errors.push(b.err)
    for(const [j,p] of r.parts.entries()){
      assert(row.observed.some(m=>m.id===r.id&&m.uuid===p.uuid&&m.material===p.material&&m.map===p.map),r.id+' unobserved draw')
      assert(p.map&&p.uv.every(Number.isFinite))
      assert(p.uv.some(x=>x<0||x>1),p.name+' expected repeating UVs')
      assert.deepEqual(p.wrap,[1000,1000]);assert.deepEqual(p.size,[128,128])
      for(const prop of ['name','material','size','wrap','repeat','uv','vertices','triangles','min','max'])assert.deepEqual(p[prop],a.stats[i].parts[j][prop],r.id+' '+prop)
      maxNDC.push(...p.min.map(Math.abs),...p.max.map(Math.abs))
    }
   }
   assert(Math.max(...maxNDC)<1,name+' cropped mesh')
   assert(Math.max(...errors)<.005,name+' stale bones')
   resultRow[labels[index]]={rigs:count,observedDraws:row.observed.length,uniqueTextureObjects:row.uniqueMaps,ids:[...new Set(row.observed.map(r=>r.map))],maxAbsNdc:Math.max(...maxNDC),maxPoseError:Math.max(...errors)}
  }
  result.shots[name]=resultRow
 }
 const unique=new Set(Object.values(result.shots).flatMap(s=>s.after.ids))
 assert.equal(unique.size,1,'texture changed across frames')
 fs.writeFileSync(path.join(output,'comparison.json'),JSON.stringify(result,null,2))
 console.log(JSON.stringify({native,requests:result.requests,shots:Object.keys(result.shots),sharedTexture:[...unique]}))
}
module.exports=compare
if(require.main===module)compare(process.argv[2]||'.',false)
