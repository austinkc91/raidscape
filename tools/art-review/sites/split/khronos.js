const validator=require('gltf-validator'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process')
const root=path.resolve(process.argv[2])
const sum=b=>crypto.createHash('sha256').update(b).digest('hex')
const read=(rev,rel)=>rev==='split'?fs.readFileSync(path.join(root,rel)):cp.execFileSync('git',['-C',root,'show',rev+':'+rel],{maxBuffer:8*1024*1024})
const cache={}
;(async()=>{
 const result={}
 for(const row of require('./intake.json').atlas_linked_models){
  const file=row.path
  const all=result[file]={}
  for(const rev of (row.replaced?['09f7727','c35bc07','split']:['09f7727','split'])){
   const d=read(rev,file),deps={}
   const r=await validator.validateBytes(d,{uri:file,maxIssues:100000,externalResourceFunction:async uri=>{
    assert(/^nature\/(nature|oak_pine)_(atlas|normal)\.png$/.test(uri))
    const k=rev+':'+uri
    const img=cache[k]??=read(rev,'assets/models/'+uri)
    deps[uri]=sum(img)
    return img
   }})
   const {numErrors,numWarnings,numInfos,messages,truncated}=r.issues
   const code={}
   for(const m of messages){const k=m.severity+' '+m.code;code[k]=(code[k]||0)+1}
   all[rev]={sha256:sum(d),version:r.validatorVersion,dependencies:deps,numErrors,numWarnings,numInfos,code,truncated,errors:messages.filter(o=>o.severity===0),vertices:r.info.totalVertexCount,triangles:r.info.totalTriangleCount,drawCalls:r.info.drawCallCount}
  }
 }
 console.log(JSON.stringify(result,null,2))
 for(const [f,rows] of Object.entries(result)){
  for(const r of Object.values(rows)){assert.equal(r.numErrors,0,f);assert(!r.truncated);assert.equal(Object.keys(r.dependencies).length,2)}
  if(!rows['c35bc07'])assert.deepEqual(rows.split,rows['09f7727'])
  else{
   const candidate=rows.c35bc07,updated=rows.split
   for(const prop of ['numWarnings','code','triangles','vertices','drawCalls'])assert.deepEqual(updated[prop],candidate[prop])
   assert.deepEqual(Object.values(updated.dependencies).sort(),Object.values(candidate.dependencies).sort())
  }
 }
})().catch(e=>{console.error(e);process.exitCode=1})
