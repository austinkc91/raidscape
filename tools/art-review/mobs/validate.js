const fs=require('fs'),gltf=require('gltf-validator')
;(async()=>{
 const report={}
 for(let f of process.argv.slice(2)){
 const r=await gltf.validateBytes(fs.readFileSync(f),{uri:f,maxIssues:2000})
 report[f]=r
 console.log(f,r.issues.numErrors,r.issues.numWarnings,[...new Set(r.issues.messages.map(e=>e.code))])
 }
 fs.writeFileSync('proof/khronos.json',JSON.stringify(report,null,2))
})()
