const fs=require('fs'),path=require('path')
module.exports=async env=>{
 const {page,record,out}=env
 const ids=['props/haven_bank_booth','props/haven_market_stall','props/haven_smithy_forge']
 const models=await page.evaluate(ids=>ids.map(id=>({id,...identity(id)})),ids)
 record('models',models)
 let n=1
 for(;;){
  const file=path.resolve(out,'go'+n)
  if(!fs.existsSync(file)){await page.waitForTimeout(500);continue}
  const name=fs.readFileSync(file,'utf8').trim()
  if(name==='done')break
  try{
   const fn=path.resolve(__dirname,name+'.js')
   for(const key in require.cache)if(key.startsWith(__dirname))delete require.cache[key]
   await require(fn)({...env,models,ids,n})
   record('step-'+n,'OK')
  }catch(e){console.error(e.message,e.stack);record('step-'+n,e.message)}
  n++
 }
}
