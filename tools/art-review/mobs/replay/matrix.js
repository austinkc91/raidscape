module.exports=async({page,assert,record,nativeGPU,out,setup})=>{
 const fs=require('fs')
 await page.evaluate(()=>sceneFrame())
 const capture=require('./capture')
 for(const [name,pose,zoom] of [['Idle','Idle',1],['Attack','Attack',1],['Attack-close','Attack',1.55],['Slam-close','Slam',1.55]]){
  const {image,...meta}=await page.evaluate(capture,{pose,zoom,px:setup.px,py:setup.py})
  fs.writeFileSync(out+'/'+name+'.png',Buffer.from(image,'base64'))
  record(name,meta)
 }
 const requests=await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>/\/enemies\/mob_.*\.(glb|png)$/.test(e.name)).map(e=>({url:new URL(e.name).pathname,transfer:e.transferSize,decoded:e.decodedBodySize})))
 record('requests',requests)
}
