const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),poses=require('./poses.json'),{verify,pair}=require('./guards')
const summary={rows:[]}
for(const v of poses){
 const frames=['before','after'].map(side=>{
  const folder=path.resolve(process.argv[2],side),frame=require(path.join(folder,v.name+'.json'))
  assert(fs.statSync(path.join(folder,v.name+'.png')).size>0)
  verify(v,frame)
  assert(fs.statSync(path.join(folder,v.name+'-hud.png')).size>0)
  assert(frame.hud.some(x=>x.id==='hud-timer-panel'))
  assert(!frame.hud.some(x=>x.overlap),v.name+' '+side+' HUD overlap '+JSON.stringify(frame.hud.filter(x=>x.overlap)))
  summary.rows.push({side,name:v.name,bounds:frame.bounds,nearest:frame.nearest,hit:frame.hit,camera:frame.camera,zoom:frame.zoom,player:frame.player,phase:frame.phase,clock:frame.clock,weather:frame.weather})
  return frame
 })
 pair(...frames)
}
console.log(JSON.stringify(summary,null,2))
