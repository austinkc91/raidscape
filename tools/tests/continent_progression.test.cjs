// Isolated in-memory storage; actual game Save, Skills, Items, Loot and registry.
// Run: node tools/tests/continent_progression.test.cjs
'use strict';
const assert=require('node:assert/strict');
global.window=global;global.RS={};
let writes=0;
const storage=new Map();
global.localStorage={getItem:k=>storage.has(k)?storage.get(k):null,
  setItem(k,v){writes++;storage.set(k,String(v));},removeItem:k=>storage.delete(k)};
for(const f of ['utils','data','items','regions','skills','save','loot','world_continent_data','continent_progression'])
  require('../../js/'+f+'.js');
const {ContinentProgression:P,ContinentData:D,Save,Skills,Items,ITEMS,ENEMY_TYPES,Loot}=RS;
let n=0;
function check(desc,fn){fn();n++;console.log('PASS',desc)}
const context={save:Save,skills:Skills,isPlayable:id=>id==='verdant'};
const keys=['attack','strength','defence','hitpoints','magic','ranged'];
function levels(val){for(const id of keys)Save.data.skills[id].xp=Skills.xpForLevel(typeof val==='number'?val:val[id]||1);}
function snapshot(){return JSON.stringify(Save.data)}
Save.load();
check('fresh actual Save/Skills: level 1, legacy entry allowed, Verdant denied by level',()=>{
  assert.equal(P.combatLevel(),1);
  assert.equal(P.entryCheck('haven',context).ok,true);
  assert.equal(P.entryCheck('isle',context).ok,true);
  assert.equal(P.entryCheck('verdant',context).code,'level');
});
check('actual level boundary 9→10 and Abbey discovery gate',()=>{
  levels(9);assert.equal(P.entryCheck('verdant',context).code,'level');
  levels(10);assert.equal(P.entryCheck('verdant',context).code,'discovery');
  assert.equal(Save.markDiscovered('village:abbey'),true);
  assert.equal(P.entryCheck('verdant',context).ok,true);
});
check('strongest style not forced melee; malformed skill values fail closed',()=>{
  levels({magic:28,defence:1,hitpoints:1});
  assert.equal(P.combatLevel(),10);
  assert.equal(P.entryCheck('verdant',context).ok,true);
  assert.equal(P.combatLevel({level:()=>Infinity}),0);
  assert.equal(P.combatLevel({level:()=>'99'}),0);
});
check('all planned realms remain unavailable at level 99',()=>{
  levels(99);
  for(const id of D.regionIds().filter(id=>id!=='haven'&&id!=='verdant'))
    assert.equal(P.entryCheck(id,context).code,'unavailable',id);
  for(const id of [null,'','bogus','__proto__','constructor'])
    assert.equal(P.entryCheck(id,context).ok,false);
});
check('planned design progression exact native discovery record gates, no bypass',()=>{
  const active={...context,isPlayable:()=>true};
  assert.equal(P.entryCheck('storm',active).code,'discovery');
  assert.equal(Save.markDiscovered('landmark:verdant-landmark'),true);
  assert.equal(P.entryCheck('storm',active).ok,true);
  levels(14);assert.equal(P.entryCheck('storm',active).code,'level');
  levels(15);assert.equal(P.entryCheck('storm',active).ok,true);
});
check('all 13 expansion region templates consume only actual catalog, mob and zone definitions',()=>{
  const exclusive=new Set(Object.values(ENEMY_TYPES).flatMap(e=>e.uniqueDrops||[]));
  for(const id of D.regionIds().filter(id=>id!=='haven')){
    const r=D.getRegion(id),p=P.lootPool(id),e=P.encounterDefs(id),x=P.extractionAccess(id);
    assert.ok(p&&e&&x.ok,id);
    assert.equal(p.newItemDefinitionsIncluded,false);
    assert.equal(new Set(p.catalogItemIds).size,p.catalogItemIds.length);
    for(const k of p.catalogItemIds){assert.ok(ITEMS[k],id+' '+k);assert.ok(RS.RARITY[ITEMS[k].rarity]);}
    for(const b of p.bonus){assert.ok(ITEMS[b.id]);assert.ok(b.chance>0&&b.chance<=.08);assert.ok(!exclusive.has(b.id));assert.ok(!ITEMS[b.id].raidKey);}
    assert.ok(p.bonus.reduce((sum,b)=>sum+b.chance,0)<=.32);
    assert.ok(p.tierBonus>=0&&p.tierBonus<=1);assert.ok(p.xpMul<=1.10);assert.ok(p.rewardMul<=1.12);
    assert.ok(ENEMY_TYPES[e.bossArchetype].boss);assert.equal(e.distinctBossImplemented,false);
    assert.equal(e.bossLair.name,r.places.find(p=>p.role==='boss').name);
    for(const type of e.roster)assert.ok(ENEMY_TYPES[type]&&!ENEMY_TYPES[type].boss);
    for(const d of e.dungeons){assert.ok(ENEMY_TYPES[d.boss].boss);assert.ok(d.floors>=1&&d.floors<=6);
      for(const k of ['hallRoster','galleryRoster','sanctumRoster']) for(const s of d[k])assert.ok(ENEMY_TYPES[s.type]&&s.count>0);
      assert.ok(d.x>=0&&d.x<r.localBounds[0]&&d.y>=0&&d.y<r.localBounds[1]);}
    assert.equal(x.zones.length,2);assert.notEqual(x.zones[0].id,x.zones[1].id);
    assert.ok(x.zones.every(z=>z.x>=0&&z.x<r.localBounds[0]&&z.y>=0&&z.y<r.localBounds[1]));
    assert.equal(P.extractionAccess(id,x.zones[0].id).ok,true);
    assert.equal(P.extractionAccess(id,'not-a-gate').ok,false);
    assert.ok(Loot.NODE_TYPES[P.resourceFor(id)],id+' harvest node');
  }
});
check('all regional boss-exclusive catalog rewards have an actual local native drop source',()=>{
  const exclusive=new Set(Object.values(ENEMY_TYPES).flatMap(e=>e.uniqueDrops||[]));
  for(const id of D.regionIds().filter(id=>id!=='haven')){
    const l=P.lootPool(id),e=P.encounterDefs(id);
    const local=new Set([e.bossArchetype,...e.dungeons.map(d=>d.boss)].flatMap(k=>ENEMY_TYPES[k].uniqueDrops||[]));
    for(const item of l.catalogItemIds.filter(k=>exclusive.has(k))){
      assert.ok(local.has(item),id+' exclusive reward unavailable '+item);
      assert.ok(!l.bonus.some(b=>b.id===item));
      // Exercise the actual native enemy-death/drop path, including gear
      // postprocessing. Only rendering effects are stubbed; Save is real.
      const type=[e.bossArchetype,...e.dungeons.map(d=>d.boss)].find(k=>ENEMY_TYPES[k].uniqueDrops.includes(item));
      const def=ENEMY_TYPES[type],roll=(def.uniqueDrops.indexOf(item)+.1)/def.uniqueDrops.length;
      const oldRandom=Math.random,oldRender=RS.Render;
      const seq=[0,0,roll];RS.Render={spawnFloat(){},spawnSparks(){},spawnGlint(){}};
      try{
        Math.random=()=>seq.length?seq.shift():0;
        const system=Object.create(RS.LootSystem.prototype);
        system.world={};system.containers=[];
        system.onEnemyDeath({type,def,dropLoot:{items:[]},lootTier:4,region:{id},rank:'boss',x:0,y:0});
        assert.ok(system.containers.some(c=>c.items.some(i=>i.id===item)),id+' native boss failed to drop '+item);
      }finally{Math.random=oldRandom;RS.Render=oldRender;}

    }
  }
  assert.equal(P.encounterDefs('emerald').dungeons[1].boss,'wolf_matriarch');
});
check('actual native Verdant loot engine consumes bonus without new grants',()=>{
  const p=P.lootPool('verdant');
  const r={id:'verdant',tierBonus:p.tierBonus,loot:{bonus:p.bonus}};
  const e={region:r,lootTier:2,def:ENEMY_TYPES.goblin};
  const base=snapshot(),writeBefore=writes;const oldRandom=Math.random;
  try {
    // Force the existing native weighted roll and bonus gates, not a fake loot function.
    Math.random=()=>0;
    const drop=Loot.rollEnemyDrop(e);
    for(const b of p.bonus)assert.ok(drop.some(s=>s.id===b.id),'native bonus missing '+b.id);
    for(const s of drop)assert.ok(ITEMS[s.id]&&Number.isInteger(s.count)&&s.count>0);
    const bossDrop=Loot.rollEnemyDrop({region:r,lootTier:4,def:ENEMY_TYPES.elder_treant});
    assert.ok(bossDrop.length&&bossDrop.every(s=>ITEMS[s.id]&&s.count>0));
    assert.equal(snapshot(),base);assert.equal(writes,writeBefore);
  } finally {Math.random=oldRandom;}
});
check('reward planning and valid exits are read-only and never a second payout',()=>{
  levels(10);const before=snapshot(),w=writes;
  const r=P.rewardFor('verdant','enemy',context);assert.ok(r);assert.equal(r.grant,null);
  assert.equal(P.rewardFor('verdant','extraction',context).bonus.length,0);
  assert.equal(P.rewardFor('storm','enemy',context),null);assert.equal(P.rewardFor('verdant','invalid',context),null);
  levels(1);assert.equal(P.entryCheck('verdant',context).ok,false);
  assert.equal(P.extractionAccess('verdant','verdant-extract').ok,true);
  // Compare pure calls only, fixture level changes are explicitly outside these checks.
  levels(10);assert.equal(snapshot(),before);assert.equal(writes,w);
});
check('legacy region depth, loot, exits untouched; returned copies cannot mutate source',()=>{
  const r=RS.Regions.get('isle'),before=JSON.stringify(r);
  assert.equal(P.entryCheck('isle',context).ok,true);
  const p=P.lootPool('isle');const zs=P.extractionAccess('isle');
  assert.deepEqual(p.bonus,r.loot.bonus);assert.deepEqual(zs.zones,r.zones);
  p.bonus[0].chance=1;zs.zones[0].x=-99;
  assert.equal(JSON.stringify(r),before);
  assert.equal(P.encounterDefs('isle'),null);
});
check('four exact authored campaigns remain planned, no invented rewards/grants',()=>{
  const campaigns=P.campaigns();
  assert.deepEqual(campaigns.map(c=>c.id),D.manifest.raids.map(c=>c.id));
  for(const c of campaigns){
    assert.equal(c.playable,false);assert.equal(c.bossArchetypes.length,2);
    c.bossArchetypes.forEach(id=>assert.ok(ENEMY_TYPES[id].boss));
  }
});
console.log('CONTINENT PROGRESSION '+n+'/'+n+' PASS (actual Save/Skills/Items/Loot/native registry)');
