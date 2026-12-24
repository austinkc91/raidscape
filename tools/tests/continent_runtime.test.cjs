'use strict';
// Continent runtime physical regression (test-only maintenance, split 1 of stale 5).
//
// Historical supersession (documented, not weakened):
// - The old checked-in assertion compared the live world against committed source
//   at git 48eea3f2dd56880671d9e8df4f7c145fa78808d1 and pinned Verdant at
//   24000x16000 with spawn 7720,9181. That obsolete comparison and fingerprint
//   (48eea3f era) are superseded: the approved Verdant physical pilot is now
//   native 48000x32000 with spawn 15440,18362 (world_continent_profiles.js
//   PILOT_W/PILOT_H scaling of the legacy 24000x16000 local layout).
// - Two freshly generated worlds from the same mutable source are NOT compared
//   against each other (both drift together). Instead the legacy Isle (Haven
//   Kingdom) world is pinned to the exact fixed current approved deterministic
//   fingerprint below, captured after the approved named trails/Highstone/
//   Silverwater and prior city improvements. Do not replace it with a newly
//   generated fingerprint or compare to the obsolete 48eea3f value.
// - This test is self-contained: it loads only js/ next to it (no git history),
//   so an isolated copied-source run and operator mutation guards work.
const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'../..');
const source=f=>fs.readFileSync(root+'/js/'+f+'.js','utf8');
const LEGACY_ISLE_FINGERPRINT='5955c5bcc22e3516b414da394a2aee36b1901bd5e2828de4e34bf296c37da84e';
const mockCtx=new Proxy({measureText:()=>({width:10}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),createPattern:()=>null},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
function load(){const store=new Map();const ctx=vm.createContext({console,document:{createElement:()=>({getContext:()=>mockCtx})},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});ctx.window=ctx;
 const files=['utils','data','world_mountains','regions','items','skills','save','loot','world_density','world_biomes','world_risk_layout','world_pois','world_villages','world_roads','world_dungeon_approaches','world_waterways','world_cities','world','world_continent_data','continent_progression','world_continent_profiles','continent_landmarks','world_continent_runtime'];
 for(const f of files)vm.runInContext(source(f),ctx,{filename:f+'.js'});
 ctx.RS.Save.load();return ctx.RS;
}
// Exact fingerprint shape kept byte-identical to the frozen author fixture so
// the pinned legacy value stays comparable across source copies.
function fp(w){return require('node:crypto').createHash('sha256').update(JSON.stringify({spawn:w.spawn,props:w.props.map(p=>[p.key,p.x,p.y,p.scale]),colliders:w.colliders.map(c=>[c.x,c.y,c.r,c.w,c.h]),paths:w.paths,zones:w.zones,loot:w.containers.map(c=>[c.type,c.x,c.y,c.seed,c.regionId]),nodes:w.nodes.map(n=>[n.type,n.x,n.y,n.seed])})).digest('hex')}
const rs=load();
// --- Verdant Marches: approved native physical pilot world ---
const w=rs.World.generate(424,rs.Regions.get('verdant'));
assert.equal(w.region.id,'verdant');
assert.equal(w.w,48000);assert.equal(w.h,32000);
assert.equal(w.spawn.x,15440);assert.equal(w.spawn.y,18362);
assert.equal(w.isBlocked(w.spawn.x,w.spawn.y,22),false,'spawn body22 must be clear');
assert.equal(w.biomeAt(1,1).id,'verdant-woodland');
// Two real extraction/gateway centers, both walkable at body 22.
assert.equal(w.zones.length,2);assert.ok(w.zones.every(z=>!w.isBlocked(z.x,z.y,22)));
assert.equal(w.zones.map(z=>z.id).sort().join(','),'verdant-extract,verdant-town-exit');
// Both dungeon portals present with real portal containers.
assert.equal(w.dungeons.length,2);
assert.ok(w.dungeons.every(d=>w.containers.some(c=>c.dungeonId===d.id)));
assert.ok(w.containers.some(c=>c.portal&&c.dungeonId==='verdant-dungeon'),'verdant-dungeon portal container');
assert.ok(w.containers.some(c=>c.portal&&c.dungeonId==='verdant-cave'),'verdant-cave portal container');
assert.equal(w.containers.filter(c=>c.portal).length,2);
// Wood/resource nodes and ordinary (non-portal) region loot.
assert.ok(w.nodes.some(n=>n.type==='wood'));
assert.ok(w.containers.some(c=>!c.portal));
assert.ok(w.containers.every(c=>c.regionId==='verdant'));
// Path bounds and 4x-scaled density ceiling.
assert.ok(w.paths.every(p=>p.every(([x,y])=>x>=0&&x<=w.w&&y>=0&&y<=w.h)));
assert.ok(w.colliders.length<16000,'collider density ceiling');
assert.ok(w.props.length<16000,'prop density ceiling');
console.log('VERDANT ACTUAL WORLD',JSON.stringify({spawn:w.spawn,props:w.props.length,colliders:w.colliders.length,nodes:w.nodes.length,containers:w.containers.length,zones:w.zones.map(z=>z.id),local:w.w+'x'+w.h}));
// --- Legacy Isle (Haven Kingdom): exact fixed current approved fingerprint ---
const now=rs.World.generate(424,rs.Regions.get('isle'));
assert.equal(now.w,24000);assert.equal(now.h,16000);
assert.equal(fp(now),LEGACY_ISLE_FINGERPRINT,'legacy Isle geometry and loot changed vs fixed approved fingerprint');
console.log('HAVEN EXACT LEGACY FINGERPRINT',fp(now));