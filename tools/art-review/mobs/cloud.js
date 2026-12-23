// Diagnostics only. Preserve raw samples even on machines below the repo minimum.
const {run}=require('./native'),fs=require('fs'),path=require('path')
;(async()=>{
 for(const [id,root] of [['before',process.argv[2]],['after',process.argv[3]]]){
  let out=path.resolve(process.argv[4],id)
  fs.mkdirSync(out,{recursive:true})
  const {brokerScenario}=require(path.resolve(root,'tools/blender/rs_asset_performance_harness.js'))
  let data=await run({root:path.resolve(root),out,seed:424,scenario:brokerScenario(10,20)})
  fs.writeFileSync(out+'/diagnostic.json',JSON.stringify(data,null,2))
  console.log(data.records[0].value)
 }
})().catch(e=>{console.error(e);process.exitCode=1})
