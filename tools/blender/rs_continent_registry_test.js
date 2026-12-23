'use strict';
// Read-only contract checks. No game mutation or browser required.
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const assert=require('node:assert/strict');
const {execFileSync}=require('child_process');
const root=path.resolve(__dirname,'../..');
const base='48eea3f2dd56880671d9e8df4f7c145fa78808d1';
const ctx=vm.createContext({console});ctx.window=ctx;
function readSource(name) {return execFileSync('git',['show',base+':js/'+name],{cwd:root,encoding:'utf8'});}
function run(s,n){vm.runInContext(s,ctx,{filename:n});}
for(const n of ['utils.js','data.js','world_mountains.js','regions.js','world_pois.js','world_villages.js','world_cities.js','items.js'])run(readSource(n),n);
const RS=ctx.RS;
const original=JSON.stringify({cfg:RS.CFG,spawn:RS.SPAWN,zones:RS.ZONES,villages:RS.VILLAGES,pois:RS.WorldPois.list,items:RS.ITEMS,dungeons:RS.DUNGEONS});
run(fs.readFileSync(path.join(root,'js/world_continent_data.js'),'utf8'),'world_continent_data.js');
const D=RS.ContinentData,M=D.manifest;
const eq=(a,b)=>assert.equal(JSON.stringify(a),JSON.stringify(b));
eq(M.worldBounds,[120000,80000]);assert.equal(D.regionIds().length,14);
assert.equal(M.routes.length,135);assert.equal(M.connections.length,27);
assert.equal(M.raids.length,4);
assert.equal(M.regions.reduce((n,r)=>n+r.places.length,0),131);
const all=new Set();
for(const r of M.regions){
  assert(Object.isFrozen(r));eq(r.localBounds,[24000,16000]);
  assert(r.minLevel>=1 && r.maxLevel>=r.minLevel);
  assert.equal(D.getRegion(r.id),r);
  assert(D.meetsLevel(r.id,r.minLevel));assert(!D.meetsLevel(r.id,r.minLevel-1));
  for(const p of r.places){
    assert(!all.has(p.id),p.id);all.add(p.id);
    assert.equal(D.getPlace(r.id,p.id),p);assert.equal(p.regionId,r.id);
    eq(D.toLocal(r.id,p.continentX,p.continentY),{x:p.x,y:p.y});
    eq(D.toContinent(r.id,p.x,p.y),{x:p.continentX,y:p.continentY});
    assert.equal(p.localX,p.x);assert.equal(p.localY,p.y);
  }
  for(const rr of r.routes){
    assert(rr.points.length>=2);
    for(const [x,y] of rr.points)assert(D.toContinent(r.id,x,y));
  }
  if(r.id!=='haven'){
    assert.equal(r.places.filter(p=>p.role==='spawn').length,1);
    for(const k of ['town','spawn','dungeon','boss','resource','landmark','cave','extract'])assert.equal(D.getPlace(r.id,r[k].id).role,k);
    for(const id of r.rewards.catalogItemIds)assert(RS.ITEMS[id],id);
    assert(RS.ENEMY_TYPES[r.encounterTemplate.bossArchetype]?.boss);
    for(const id of r.encounterTemplate.roster)assert(RS.ENEMY_TYPES[id],id);
    assert.equal(r.playable,false);
  }
}
assert.equal(M.regions.filter(r=>r.implementation==='pilot').length,1);
const h=D.getRegion('haven');eq(h.origin,[48000,32000]);
assert.equal(h.playable,true);
assert.equal(h.spawn.x,RS.SPAWN.x);assert.equal(h.spawn.y,RS.SPAWN.y);
assert.equal(h.places.filter(p=>p.role==='existing').length,14);
for(const p of h.places){
 let v=p.role==='existing'?RS.WorldPois.byId(p.id):p.id==='haven_crossing'?RS.WorldCities.HAVEN_CROSSING:RS.VILLAGES.find(v=>v.id===p.id);
 assert(v,'original exact identity missing '+p.id);assert.equal(p.x,v.x,p.id);assert.equal(p.y,v.y,p.id);
}
const v=D.getRegion('verdant');
eq(v.origin,[11000,24500]);eq([v.spawn.x,v.spawn.y],[7720,9181]);eq([v.dungeon.x,v.dungeon.y],[12985,2710]);eq([v.boss.x,v.boss.y],[18353,8651]);
assert(!D.meetsLevel('verdant',9));assert(D.meetsLevel('verdant',10));
assert.equal(D.getRegion('__proto__'),null);assert.equal(D.getPlace('haven','constructor'),null);
assert.equal(D.toContinent('verdant',24001,0),null);assert.equal(D.toLocal('haven',0,0),null);assert.equal(D.toLocal('haven','48000',32000),null);
assert.equal(D.toContinent('missing',0,0),null);assert.equal(D.meetsLevel('verdant',Infinity),false);
for(const q of M.connections){assert.equal(q.regionIds.length,2);for(const id of q.regionIds){assert(D.getRegion(id));assert(D.connectionsFor(id).includes(q));}}
for(const raid of M.raids){assert.equal(raid.implementation,'planned');assert.equal(D.getPlace(raid.regionId,raid.entrancePlaceId).role,'raid');assert.equal(raid.bossChain.length,2);for(const stage of raid.bossChain)assert.equal(D.getPlace(stage.regionId,stage.bossPlaceId).role,'boss');}
assert.equal(JSON.stringify({cfg:RS.CFG,spawn:RS.SPAWN,zones:RS.ZONES,villages:RS.VILLAGES,pois:RS.WorldPois.list,items:RS.ITEMS,dungeons:RS.DUNGEONS}),original);
console.log('CONTINENT_REGISTRY_PASS: 14 regions, 131 places, exact original 23 anchors, 135 routes, 27 connections, 4 chains, valid existing catalog and 13 scoped proposed start hubs');
