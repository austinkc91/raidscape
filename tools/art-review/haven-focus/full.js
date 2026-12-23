const fs=require('fs')
module.exports=async({page,out,record,n})=>{
 const poses=require('./poses.json'),req=out+'/go'+n+'.json',names=fs.existsSync(req)?JSON.parse(fs.readFileSync(req)):poses.map(p=>p.name)
 for(const v of poses.filter(v=>names.includes(v.name))){
  await page.keyboard.press('ShiftLeft')
  const img=await page.evaluate(v=>{
    const g=__game,s=RS.Scene3D
    put(v.target[0]+v.dx,v.target[2]+v.dy,v.angle,v.zoom)
    frame3()
    for(let k=0;k<180;k++)g.camera.update(1/60,g.player,g.player.angle,RS.CFG.camera.lookAhead,g.world,844,390)
    RS.UI.updateHud(g.raid,g.player,g.world,g.camera,844,390,1.45,g.combat,g.lootSys)
    frame3()
    return s.renderer.domElement.toDataURL().split(',')[1]
  },v)
  fs.writeFileSync(out+'/'+v.name+'.png',Buffer.from(img,'base64'))
  const info=await page.evaluate(require('./check'),v)
  await page.keyboard.press('ShiftLeft')
  await page.evaluate(()=>{for(let k=0;k<300;k++)RS.UI.tick(1/60)})
  info.hud=await page.evaluate(require('./hud'),info.bounds)
  fs.writeFileSync(out+'/'+v.name+'.json',JSON.stringify(info,null,2));record(v.name+'-proof',info)
  await page.screenshot({path:out+'/'+v.name+'-hud.png',timeout:60000})
 }
}
