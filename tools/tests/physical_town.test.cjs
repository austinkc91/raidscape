// Exercise the physical Storm layout through native world generation.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const mockCtx=new Proxy({measureText:()=>({width:10}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),createPattern:()=>null},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
const store=new Map();
const ctx=vm.createContext({console,document:{createElement:()=>({getContext:()=>mockCtx})},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});ctx.window=ctx;
for(const f of ['utils','data','world_mountains','regions','items','skills','save','loot','world_density','world_biomes','world_risk_layout','world_pois','world_villages','world_roads','world_dungeon_approaches','world_waterways','world_cities','world','world_continent_data','continent_progression','world_continent_profiles','continent_landmarks','world_continent_runtime','continent_travel_graph','continent_travel','dungeons','combat'])
 vm.runInContext(fs.readFileSync(root+'/js/'+f+'.js','utf8'),ctx,{filename:f+'.js'});
const rs=ctx.RS;rs.Save.load();
vm.runInContext(fs.readFileSync(root+'/js/world_physical_storm.js','utf8'),ctx);
const {profile,region}=rs.PhysicalRegionLayouts.storm();
// Record natural scatter separately from hand-placed scenery using the same keys.
const addTree=rs.World.prototype._addTree;
let natural;
rs.World.prototype._addTree=function(key,x,y,...rest){
  natural.push({key,x,y});
  return addTree.call(this,key,x,y,...rest);
};
function generate(options) {
  natural=[];
  profile.visual={...original,...options};
  return rs.World.generate(424,region).props;
}
const original=profile.visual;
const trees=props=>props.filter(p=>p.key.startsWith('props/tree-'));
const baseline=generate({});
const defaultNatural=natural;
const scatter=props=>trees(props).map(p=>[p.key,p.x,p.y,p.scale,p.flip]);
for(const townClearance of [2000.01,2001,1000000,Infinity,NaN,'2000',0,-1]){
  assert.deepEqual(scatter(generate({townClearance})),scatter(baseline),String(townClearance));
}
const townProps=original.townProps.map((q,i)=>({...q,rot:[-.75,'1',Infinity][i]}));
const cleared=generate({townClearance:2000,townProps});
const inside=p=>Math.hypot(p.x-profile.town.x,p.y-profile.town.y)<2000;
assert.ok(defaultNatural.some(inside));
assert.ok(!natural.some(inside));
assert.ok(natural.some(p=>!inside(p)));
for(const [i,q] of townProps.slice(0,3).entries()){
  const prop=cleared.find(p=>p.key===q.key&&p.x===profile.town.x+q.dx&&p.y===profile.town.y+q.dy);
  assert.equal(prop.rot,i===0?-.75:0);
}
