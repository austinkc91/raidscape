// Native regional exit + loot/save test. Only Canvas, audio pickup and
// localStorage are shims. This executes real Raid, Player, LootSystem,
// RaidInventory, Save; it does NOT claim to exercise main.finishRaid's UI.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),mockCtx=new Proxy({measureText:()=>({width:10}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),createPattern:()=>null},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
const storage=new Map(),ctx=vm.createContext({console,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},document:{createElement:()=>({getContext:()=>mockCtx})}});ctx.window=ctx;
for(const f of ['utils','data','world_mountains','regions','items','equipment','skills','save','loot','world_density','world_biomes','world_risk_layout','world_pois','world_villages','world_roads','world_dungeon_approaches','world_waterways','world_cities','world','world_continent_data','continent_progression','world_continent_profiles','continent_landmarks','world_continent_runtime','raid','player'])
 vm.runInContext(fs.readFileSync(root+'/js/'+f+'.js','utf8'),ctx,{filename:f+'.js'});
const rs=ctx.RS;rs.Audio={pickup(){}};
const S=rs.Save,C=rs.ContinentProfiles,R=rs.ContinentRuntime;
const countMap=()=>JSON.parse(JSON.stringify(S.data.stash)).reduce((a,s)=>(a[s.id]=(a[s.id]||0)+s.count,a),Object.create(null));
let completed=0;
for(const {profile:p} of C.compileAll()){
 const region=R.registerProfile(p.id);assert.ok(region,p.id);
 for(const zone of p.zones){
  S.resetSave();
  // Exact ordinary native loadout leaves stash and sets durable pendingRaid.
  const before=countMap(),stats=S.data.stats.extractions,loadout=S.prepareDeploy();
  assert.ok(loadout&&S.data.pendingRaid,p.id+' native loadout');
  const w=rs.World.generate(424,region),player=new rs.Player(w.spawn.x,w.spawn.y,{weapon:loadout.weaponDef,armor:loadout.armorDef,gearDefs:loadout.gearDefs,ammoCount:loadout.ammoCount});
  const raid=new rs.Raid(region),loot=new rs.LootSystem(w,player,raid,{},loadout);
  const source=loot.containers.find(c=>!c.portal&&!c.locked&&!c.journal);
  assert.ok(source,p.id+' native container');
  source.items=rs.Loot.rollContainer(source);source.state='open';
  assert.ok(loot.takeAllFromContainer(source)>0,p.id+' native pickup');
  assert.ok(loot.inv.items.length>0&&loot.inv.items.every(s=>rs.ITEMS[s.id]&&s.count>0));
  const remaining=source.items.length;const carry=JSON.stringify(loot.inv.items);
  if(!remaining){assert.equal(loot.takeAllFromContainer(source),0);assert.equal(JSON.stringify(loot.inv.items),carry);}
  const postPickup=countMap();
  // Actual timer state machine: same coords inside dungeon never charge;
  // outside ring not enough; partial entry then leave decays; full exterior.
  player.x=zone.x;player.y=zone.y;
  raid.update(rs.CFG.extractTime+1,player,true);
  assert.equal(raid.state,'active');assert.ok(raid.zones.every(z=>z.progress===0));
  player.x=zone.x+zone.radius+20;raid.update(2,player,false);assert.equal(raid.state,'active');
  player.x=zone.x;raid.update(rs.CFG.extractTime/2,player,false);
  assert.equal(raid.state,'active');assert.ok(raid.activeZone&&raid.activeZone.id===zone.id);
  player.x=zone.x+zone.radius+30;raid.update(rs.CFG.extractTime*3,player,false);
  assert.equal(raid.state,'active');assert.ok(raid.zones.every(z=>z.progress===0));
  player.x=zone.x;raid.update(rs.CFG.extractTime+0.01,player,false);
  assert.equal(raid.state,'extracted');assert.equal(raid.zone.id,zone.id);
  const time=raid.timeLeft;raid.update(3,player,false);assert.equal(raid.timeLeft,time);
  assert.equal(raid.state,'extracted');assert.equal(JSON.stringify(countMap()),JSON.stringify(postPickup));
  // Single native extraction then same final persistence order as main:
  // loot.extract -> clearPendingRaid(true) -> recordRaid(save). Explicitly not
  // a second extract() call; main UI guards once-only completion.
  const gained=JSON.parse(JSON.stringify(loot.inv.items)),summary=loot.extract();
  S.clearPendingRaid(true);S.recordRaid('extracted',{timeLeft:raid.timeLeft,kills:0,distanceM:0},summary);
  assert.equal(S.data.stats.extractions,stats+1);assert.ok(!S.data.pendingRaid);
  const final=countMap();
  for(const item of summary.items){
   const total=summary.items.filter(s=>s.id===item.id).reduce((a,b)=>a+b.count,0);
   assert.equal(final[item.id],(postPickup[item.id]||0)+total,p.id+' stash mismatch '+item.id);
  }
  for(const item of gained)assert.ok(final[item.id]>=(before[item.id]||0)+item.count,p.id+' loot lost on extract '+item.id);
  S.load();assert.equal(JSON.stringify(countMap()),JSON.stringify(final));assert.equal(S.data.stats.extractions,stats+1);assert.ok(!S.data.pendingRaid);
  S.load();assert.equal(JSON.stringify(countMap()),JSON.stringify(final));assert.equal(S.data.stats.extractions,stats+1);
  completed++;
 }
 console.log('PASS',p.id,'2 native exits, indoor decay, loot transfer and durable reload');
}
assert.equal(completed,26);console.log('NATIVE REGIONAL EXTRACTION '+completed+'/26 PASS (native engine and Save, not UI finishRaid)');
