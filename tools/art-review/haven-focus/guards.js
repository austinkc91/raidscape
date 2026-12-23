'use strict'
const assert=require('node:assert/strict')
function verify(v,f){
 const name=v.name
 assert.equal(f.name,name)
 assert.deepEqual(f.viewport,[844,390])
 assert.equal(f.zoom,.7)
 assert.equal(f.id,v.id)
 assert(Math.hypot(f.player[0]-v.target[0]-v.dx,f.player[1]-v.target[2]-v.dy)<.1,name+' player position')
 assert(Math.abs(Math.sin((f.player[2]-v.angle)/2))<.001,name+' aim')
 assert(f.player[3]>0&&f.walkable,name+' player-radius path blocked')
 assert(f.inside,name+' full model outside HUD-safe rectangle '+f.bounds)
 assert(f.center.nearest,name+' fixed target is occluded or misses geometry '+JSON.stringify(f.center))
 assert(f.hit>=12&&f.nearest/f.hit>=.9,name+' first-hit coverage '+f.nearest+'/'+f.hit)
 assert(f.pixel[1]<=390*.65&&f.pixel[1]>=390*.15,name+' aim too high or low')
}
function pair(a,b){
 for(const key of ['id','name','viewport','player','matrix','aim','zoom','quaternion','projection','clock','phase','weather'])assert.deepEqual(a[key],b[key],a.name+' '+key)
 for(const key of ['camera','follow','pixel'])assert(a[key].every((q,i)=>Math.abs(q-b[key][i])<.25),a.name+' matched '+key)
}
module.exports={verify,pair}
