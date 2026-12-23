const fs=require('fs'), validator=require('gltf-validator'), path=require('path'), assert=require('node:assert/strict')
;(async()=>{
const report={}
for(const root of ['../base-v39','../housing-v39'])for(const name of require('./incoming/runtime-manifest.json').assets.map(x=>x.path)){
 const base=path.join(root,'assets/models')
 const file=path.join(base,name)
 const r=await validator.validateBytes(fs.readFileSync(file),{uri:file,externalResourceFunction:async uri=>fs.readFileSync(path.join(base,uri))})
 console.log(file,r.issues)
 assert.equal(r.issues.numErrors,0)
 report[file]=r
}
fs.writeFileSync('khronos.json',JSON.stringify(report,null,2))
})().catch(e=>{console.error(e);process.exitCode=1})
