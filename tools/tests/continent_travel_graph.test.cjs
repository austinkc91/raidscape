// Test-only maintenance (split 2): actual physical continent travel graph.
// Runs standalone from an isolated copied source/index/target tree (only js/,
// index.html and this file are needed; no external checkout or mutable
// dependency). Scripts load in the ACTUAL index.html order, including the
// four world_physical_* activation scripts, so the five activated physical
// regions (Verdant pilot + Storm/Frost/Aurora/Star) are the real registered
// natives used here. Manual World/LootSystem/Raid reuse below is a policy
// reuse proof, NOT a full actual UI gate crossing; the existing verified
// runtime gate/transaction suites remain the authority for that.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const mockCtx=new Proxy({measureText:()=>({width:10}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),createPattern:()=>null},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
const storage=new Map();
const ctx=vm.createContext({console,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},document:{createElement:()=>({getContext:()=>mockCtx})}});ctx.window=ctx;
// Actual registered load order from index.html; the graph needs the runtime,
// all compiled profiles and the activated physical region scripts.
const need=new Set(['utils','data','world_mountains','regions','items','equipment','skills','save','loot','world_density','world_biomes','world_risk_layout','world_pois','world_villages','world_roads','world_dungeon_approaches','world_waterways','world_cities','world','world_continent_data','continent_progression','world_continent_profiles','continent_landmarks','world_continent_runtime','world_physical_storm','world_physical_frost','world_physical_aurora','world_physical_star','continent_travel_graph','raid','player']);
let loaded=0;
for(const m of fs.readFileSync(root+'/index.html','utf8').matchAll(/<script\s+src="js\/([\w-]+)\.js"/g)){const f=m[1];if(need.has(f)){vm.runInContext(fs.readFileSync(root+'/js/'+f+'.js','utf8'),ctx,{filename:f+'.js'});loaded++;}}
assert.ok(loaded>=need.size,'index.html must load every graph module in real order');
const rs=ctx.RS;rs.Audio={pickup(){}};
const {ContinentData:D,ContinentTravelGraph:G,ContinentProgression:P,Save:S,Skills}=rs;
const native=id=>id==='haven'?'isle':id;
const atlas=id=>id==='isle'?'haven':id;
const skills=['attack','strength','defence','hitpoints','magic','ranged'];
const lvl=n=>{for(const s of skills)S.data.skills[s].xp=Skills.xpForLevel(n);};
const compiled=id=>id==='isle'||!!rs.ContinentRuntime.registerProfile(id);
const context={save:S,skills:Skills,isPlayable:compiled};
S.resetSave();lvl(99);
// Control: the five activated physical regions are the real registered
// natives at 48000x32000, not stale compile-only 24000x16000 snapshots.
const expectedPhysical=['verdant','storm','frost','aurora','star'];
const actualPhysical=D.regionIds().filter(id=>{const r=rs.Regions.get(native(id));return r?.physicalBounds?.w===48000&&r?.physicalBounds?.h===32000;});
assert.deepEqual([...actualPhysical].sort(),[...expectedPhysical].sort(),'activated physical region set');
const links=D.regionIds().flatMap(id=>G.travelLinks(id));
assert.equal(links.length,54);assert.equal(new Set(links.map(l=>l.routeId)).size,27);
for(const l of links){
 const edge=D.connectionsFor(atlas(l.source)).find(e=>e.id===l.routeId);
 assert.ok(edge&&edge.regionIds.includes(atlas(l.destination)));
 assert.equal(l.kind,edge.kind);
 const rev=links.find(q=>q.routeId===l.routeId&&q.source===l.destination&&q.destination===l.source);assert.ok(rev);
 // Actual registered native bounds: physical regions gate at physical scale.
 const reg=rs.Regions.get(l.source);
 const w=reg?.physicalBounds?reg.physicalBounds.w:D.getRegion(atlas(l.source)).localBounds[0];
 const h=reg?.physicalBounds?reg.physicalBounds.h:D.getRegion(atlas(l.source)).localBounds[1];
 assert.ok(l.x>=200&&l.x<=w-200&&l.y>=200&&l.y<=h-200,JSON.stringify(l)+' outside '+w+'x'+h);
 assert.equal(G.travelCheck(l.source,l.destination,'fake',context).ok,false);
 if(l.destination!=='isle')assert.equal(G.travelCheck(l.source,l.destination,l.routeId,context).ok,false,'high level alone unlocked '+l.destination);
}
console.log('PASS exact 27 authored bidirectional edges within actual native physical/atlas bounds; no phantom edge, level-only or wrong route bypass');
const keys=['village:abbey','village:silverwater','village:highstone',...D.regionIds().filter(x=>x!=='haven').map(x=>'landmark:'+x+'-landmark')];
for(const k of keys)S.markDiscovered(k);
for(const l of links){
 const required=Math.max(l.source==='isle'?1:D.getRegion(atlas(l.source)).minLevel,l.destination==='isle'?1:D.getRegion(atlas(l.destination)).minLevel);
 lvl(required);assert.equal(G.travelCheck(l.source,l.destination,l.routeId,context).ok,true,JSON.stringify(l));
 lvl(required-1);assert.equal(G.travelCheck(l.source,l.destination,l.routeId,context).ok,false,'low level allowed '+JSON.stringify(l));
 lvl(99);const deny={...context,isPlayable:()=>false};
 if(l.source!=='isle'||l.destination!=='isle')assert.equal(G.travelCheck(l.source,l.destination,l.routeId,deny).ok,false,'inactive profile accepted');
}
assert.equal(G.travelCheck('isle','abyss','route-11',context).ok,false);
console.log('PASS all 54 directions enforce real Save/Skills source+destination min-level/discovery and installed status');
assert.equal(G.travelLinks('constructor').length,0);assert.equal(G.travelLinks('crypts').length,0);
assert.equal(G.travelCheck('isle','isle','route-11',context).ok,false);
console.log('PASS unknown source, legacy noncontinent, self and unrelated destination fail');
lvl(99);S.save();
const dep=S.prepareDeploy(),originalPending=JSON.stringify(S.data.pendingRaid),base=rs.Regions.get('isle');
let world=rs.World.generate(424,base);
const player=new rs.Player(world.spawn.x,world.spawn.y,{weapon:dep.weaponDef,armor:dep.armorDef,gearDefs:dep.gearDefs,ammoCount:dep.ammoCount});
const raid=new rs.Raid(base),loot=new rs.LootSystem(world,player,raid,{},dep),pack=loot.inv;
const cache=new Map([['isle',{world,zones:raid.zones}]]);
const sequence=['isle','verdant','storm','frost','aurora','star','ash','dread','abyss','obs','sun','sable','tide','emerald','verdant','isle'];
const before=JSON.stringify(S.data.stash),firstWorld=world,life=player.hp,timer=raid.timeLeft;
for(let i=1;i<sequence.length;i++){
 const from=sequence[i-1],to=sequence[i],edge=G.travelLinks(from).find(q=>q.destination===to);
 assert.ok(edge,from+' '+to);
 assert.ok(G.travelCheck(from,to,edge.routeId,context).ok);
 if(!cache.has(to)){
  // Actual registered active region (physical where activated), never a
  // compile-only stale native snapshot.
  const r=rs.Regions.get(to);assert.ok(r&&r.id===native(to),'missing registered region '+to);
  const w=rs.World.generate(424,r);
  cache.set(to,{world:w,zones:new rs.Raid(r).zones});
 }
 const entry=cache.get(to);world=entry.world;
 loot.setWorld(world);raid.region=world.region;raid.zones=entry.zones;
 // Identity checks use ok(msg) not equal(a,b): node:assert's failure path
 // inspects whole object graphs (inv -> player -> world) and can hang on the
 // real 48000x32000 world; ok() keeps the strict === comparison with a cheap
 // message while still failing loudly on lost pack identity.
 assert.ok(loot.inv===pack,'persistent pack identity lost across setWorld');
 assert.equal(raid.timeLeft,timer);assert.equal(player.hp,life);
 assert.equal(JSON.stringify(S.data.pendingRaid),originalPending);assert.equal(JSON.stringify(S.data.stash),before);
 if(to==='verdant'){
  const c=loot.containers.find(c=>!c.portal&&!c.locked);
  if(i===1){c.items=[{id:'coins',count:1}];loot.takeAllFromContainer(c);assert.equal(c.items.length,0);}
  else assert.equal(c.items.length,0,'return respawned depleted container');
 }
}
assert.ok(world===firstWorld,'world identity changed across reuse loop');assert.ok(loot.inv===pack,'persistent pack identity lost at loop end');assert.equal(cache.size,14);
assert.equal(loot.inv.items.find(s=>s.id==='coins').count,1);
console.log('PASS independent native World/LootSystem/Raid reuse across 15 exact graph steps (all 14 realms), no duplicate loadout/loot, unchanged timer/pack/player; manual policy reuse only, not a full actual UI gate crossing');