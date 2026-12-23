const validator=require('gltf-validator'), fs=require('node:fs'), assert=require('node:assert/strict')
;(async()=>{
 const stats=[]
 for(const name of process.argv.slice(2)){
  const r=await validator.validateBytes(fs.readFileSync(name),{maxIssues:100000})
  const issues=r.issues
  const count={}
  for(const m of issues.messages){const k=m.severity+' '+m.code;count[k]=(count[k]||0)+1}
  stats.push({name,version:r.validatorVersion,errors:issues.numErrors,warnings:issues.numWarnings,info:issues.numInfos,hints:issues.numHints,truncated:issues.truncated,byCode:count})
 }
 console.log(JSON.stringify(stats,null,2))
 assert.equal(stats.length,2)
 assert.equal(stats[1].errors,0)
 assert.deepEqual(stats[0].byCode,stats[1].byCode)
})().catch(e=>{console.error(e);process.exitCode=1})
