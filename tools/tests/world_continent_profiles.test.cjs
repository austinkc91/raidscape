// Pure profile compiler tests against actual game data, loot, progression and
// renderer model registry source. Native collision/UI/encounter tests separate.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
global.window=global;global.RS={};
let writes=0;
const storage=new Map();
global.localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem(k,v){writes++;storage.set(k,String(v));},removeItem:k=>storage.delete(k)};
for(const f of ['utils','data','items','regions','skills','save','loot','world_continent_data','continent_progression','world_continent_profiles','continent_landmarks'])require('../../js/'+f+'.js');
const {ContinentData:D,ContinentProfiles:C,ContinentProgression:P}=RS;
const all=C.compileAll(),natives=JSON.stringify(RS.Regions.list),registry=JSON.stringify(D.manifest);
const biomeSource=JSON.stringify(RS.Biomes.list);
const modelText=fs.readFileSync(require.resolve('../../js/scene3d.js'),'utf8');
const modelMap=modelText.slice(modelText.indexOf('const PROP_MODELS = {'),modelText.indexOf('const PROP_MODELS = {')+35000);
let n=0;
function test(label,fn){fn();console.log('PASS',++n,label)}
test('exact 13 expansion profiles; legacy Haven/unknown keys never compile',()=>{
  assert.deepEqual(all.map(x=>x.profile.id).sort(),D.regionIds().filter(x=>x!=='haven').sort());
  for(const id of ['isle','haven','crypts','foundry','__proto__','constructor','bogus',null])assert.equal(C.compile(id),null);
  assert.ok(all.every(x=>!x.ready&&!x.profile.status.enabled));
});
test('bounds, exact routes, authored POIs and short spurs; no unproven collision claim',()=>{
 for(const {profile:p,validation:v} of all){
  const r=D.getRegion(p.id),[w,h]=p.localBounds,scale=p.id==='verdant'?2:1;
  assert.deepEqual(p.localBounds,r.localBounds.map(x=>x*scale));
  assert.deepEqual(p.places,r.places.map(q=>scale===1?q:{...q,x:q.x*scale,y:q.y*scale,localX:q.x*scale,localY:q.y*scale}));assert.deepEqual(p.paths.slice(0,r.routes.length),r.routes.map(r=>r.points.map(([x,y])=>[x*scale,y*scale])));
  assert.ok(v.checkedBounds&&v.requiresNativeSmoke&&!p.status.terrainCollisionVerified);
  assert.ok(p.paths.flat().every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<w&&y>=0&&y<h));
  for(const q of [...p.places,...p.zones])assert.ok(C.distanceToPath(p.paths,q.x,q.y)<40,p.id+' '+q.id);
 }
});
test('13 distinct terrain shapes, bounded slopes and finite elevations across actual map',()=>{
 const unique=new Set();
 for(const {profile:p} of all){
  const heights=[];
  for(let y=0;y<=p.localBounds[1];y+=800)for(let x=0;x<=p.localBounds[0];x+=800){
   // Regional relief intentionally adds up to 220 world units of broad
   // elevation while preserving bounded walkable local grade. The previous
   // 200-unit ceiling belonged to the flatter pilot recipes.
   const z=C.sampleHeight(p,x,y);assert.ok(Number.isFinite(z)&&z>=0&&z<=420,p.id+' '+z);
   assert.ok(Math.abs(C.sampleHeight(p,x+10,y)-z)<=2.0);
   assert.ok(Math.abs(C.sampleHeight(p,x,y+10)-z)<=2.0);
   heights.push(z.toFixed(4));
  }unique.add(heights.join());
 }assert.equal(unique.size,13);assert.equal(new Set(all.map(x=>x.profile.visual.ground)).size,13);
});
test('actual renderer prop keys + native biome and harvest node definitions',()=>{
 for(const {profile:p} of all){
  const r=D.getRegion(p.id);assert.equal(p.biome.id,p.id+(p.id==='verdant'?'-woodland':'-terrain'));assert.equal(p.biome.legacyBiomeId,r.biomeTemplate);
  assert.ok(RS.Biomes.get(p.biome.legacyBiomeId));assert.ok(RS.Loot.NODE_TYPES[p.biome.harvest]);
  const keys=[...p.visual.treeKinds.map(t=>t.key),p.visual.rockKey,p.visual.landmarkKey,...p.visual.townProps.map(x=>x.key)];
  for(const k of keys)assert.ok((modelMap.includes("'"+k+"'")||Object.hasOwn(RS.ContinentLandmarks.propModels,k)),p.id+' invalid renderer key '+k);
 }
});
test('each camp clear of routes/POIs and source-valid archetypes; actual dungeons/exits',()=>{
 for(const {profile:p,region:r} of all){
  assert.ok(p.camps.length>=3&&p.camps.length<=5);
  assert.deepEqual(r.mobCamps,p.camps);
  for(const c of p.camps){
   assert.ok(C.distanceToPath(p.paths,c.x,c.y)>=350);
   assert.ok(p.places.every(q=>Math.hypot(q.x-c.x,q.y-c.y)>=430));
   assert.ok(c.roster.every(e=>RS.ENEMY_TYPES[e.type]&&!RS.ENEMY_TYPES[e.type].boss&&e.count>=1));
  }
  assert.equal(p.dungeons.length,2);assert.equal(p.zones.length,2);assert.equal(p.bossLairs.length,1);
  assert.ok(p.dungeons.every(d=>RS.ENEMY_TYPES[d.boss].boss&&d.floors>0));
  assert.ok(RS.ENEMY_TYPES[p.bossLairs[0].boss].boss);
 }
});
test('actual native loot engine consumes each region bonus with no boss-exclusive leakage',()=>{
 const orig=Math.random;
 try{Math.random=()=>0;
 for(const {profile:p,region:r} of all){
  const pool=P.lootPool(p.id);assert.deepEqual(r.loot.bonus,pool.bonus);
  const result=RS.Loot.rollEnemyDrop({region:r,lootTier:2,def:RS.ENEMY_TYPES[p.camps[0].roster[0].type]});
  for(const b of pool.bonus)assert.ok(result.some(x=>x.id===b.id),p.id+' missing '+b.id);
  assert.ok(result.every(s=>RS.ITEMS[s.id]&&s.count>0));
 }
 }finally{Math.random=orig}
});
test('compile and callers cannot mutate native registries or activate planned realms',()=>{
 for(const {profile:p} of all){
  const q=C.compile(p.id);q.profile.biome.theme.grassFallback='wrong';q.profile.places[0].x=-999;
  assert.notEqual(C.compile(p.id).profile.places[0].x,-999);
  assert.ok(!P.isPlayable(p.id,{isPlayable:()=>false}));
  assert.equal(p.status.distinctBossImplemented,false);assert.equal(p.status.customHazardImplemented,false);
 }
 assert.equal(JSON.stringify(RS.Regions.list),natives);assert.equal(JSON.stringify(RS.Biomes.list),biomeSource);
 assert.equal(JSON.stringify(D.manifest),registry);assert.equal(writes,0);
});
console.log('CONTINENT PROFILES '+n+'/'+n+' PASS (13 source-valid templates, not runtime activation)');
