// Raidscape — Shattered Realms progression contract. Pure region-local data/adapters.
// No storage or inventory mutation here. World/raid entry and native Loot remain
// authoritative for actual deployment, drops, extraction, persistence and XP.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const LEGACY = new Set(['isle', 'haven', 'foundry', 'crypts']);
  const SKILLS = ['attack', 'strength', 'defence', 'hitpoints', 'magic', 'ranged'];
  const RARITY_CHANCE = Object.freeze({common:.08, uncommon:.055, rare:.026, epic:.008, legendary:.002});
  // The continent design called for a minimum combat level PLUS one discovery.
  // Use exact existing keys or the same landmark:<id> key Discovery already writes.
  // Each predecessor lies on an authored trunk or ferry. These are prospective
  // unlock policies: a region without its actual runtime profile is never enterable.
  const GATES = Object.freeze({
    verdant: [{key:'village:abbey', label:'Abbey in Haven'}],
    storm: [{key:'landmark:verdant-landmark', label:'The Verdant Crown'}],
    tide: [{key:'village:silverwater', label:'Port Silverwater in Haven'}],
    emerald: [{key:'landmark:verdant-landmark', label:'The Verdant Crown'}],
    frost: [{key:'landmark:storm-landmark', label:'Siren’s Teeth'}, {key:'village:highstone',label:'Highstone in Haven'}],
    sable: [{key:'landmark:emerald-landmark', label:'The Hanging Gardens'}, {key:'landmark:verdant-landmark',label:'The Verdant Crown'}],
    aurora: [{key:'landmark:frost-landmark', label:'Aurora Monastery'}],
    sun: [{key:'landmark:sable-landmark', label:'Titan’s Marsh Tomb'}, {key:'village:abbey',label:'Abbey in Haven'}],
    ash: [{key:'landmark:aurora-landmark', label:'The Northlight Spire'}, {key:'landmark:sun-landmark', label:'Crown of the Sun'}],
    star: [{key:'landmark:ash-landmark', label:'Black Sun Monolith'}, {key:'landmark:aurora-landmark',label:'The Northlight Spire'}],
    dread: [{key:'landmark:star-landmark', label:'Shattered Constellation'}, {key:'landmark:sun-landmark',label:'Crown of the Sun'}],
    obs: [{key:'landmark:sable-landmark', label:'Titan’s Marsh Tomb'}, {key:'landmark:sun-landmark',label:'Crown of the Sun'}],
    abyss: [{key:'landmark:obs-landmark', label:'The Iron Crown'}, {key:'landmark:dread-landmark',label:'The Pale Basilica'}]
  });
  // Region-local existing node TYPES and authored visual/encounter templates.
  // Named future reward families are not new item IDs. Registry explicitly
  // lists existing catalog items and underlying existing boss archetypes.
  const REGION_RESOURCE = Object.freeze({
    verdant:'wood', storm:'ore', frost:'ore', aurora:'ore', star:'ore',
    emerald:'wood', sable:'herb', sun:'ore', ash:'ore', dread:'ore',
    tide:'fish', obs:'ore', abyss:'ore'
  });
  function region(id) {
    if (typeof id !== 'string' || !id || !RS.ContinentData ||
        typeof RS.ContinentData.getRegion !== 'function') return null;
    const r=RS.ContinentData.getRegion(id === 'isle' ? 'haven' : id);
    return r && r.id === (id === 'isle' ? 'haven' : id) ? r : null;
  }
  function actualLegacy(id) {
    const key=id==='haven'?'isle':id;
    return (LEGACY.has(id) && RS.Regions && typeof RS.Regions.has==='function'
      && RS.Regions.has(key)) || false;
  }
  function combatLevel(skills=RS.Skills) {
    if (!skills || typeof skills.level !== 'function') return 0;
    const levels={};
    for (const k of SKILLS) {
      const value=skills.level(k);
      if (typeof value!=='number' || !Number.isFinite(value) || value<1 || value>99) return 0;
      levels[k]=value;
    }
    return Math.floor((Math.max((levels.attack+levels.strength)/2,levels.magic,levels.ranged)+levels.defence+levels.hitpoints)/3);
  }
  function result(ok,code,reason,lvl=0,min=0) {
    return {ok,code,reason,combatLevel:lvl,minLevel:min};
  }
  function policy(id,context={}) {
    const save=context.save===undefined?RS.Save:context.save;
    const skills=context.skills===undefined?RS.Skills:context.skills;
    const lvl=combatLevel(skills);
    if(actualLegacy(id)) return result(true,'legacy','',lvl,1);
    const r=region(id);
    if(!r || r.id==='haven' || !Object.prototype.hasOwnProperty.call(GATES,id))
      return result(false,'unknown','Unknown region.',lvl,0);
    const min=Number.isInteger(r.minLevel)?r.minLevel:0;
    if(min<1 || min>99) return result(false,'invalid_level','Region level data unavailable.',lvl,0);
    if(lvl<min) return result(false,'level','Requires combat level '+min+'.',lvl,min);
    const gates=GATES[id];
    if(!save || typeof save.isDiscovered!=='function' ||
       !gates.some(g=>save.isDiscovered(g.key)===true))
      return result(false,'discovery','Discover '+gates.map(g=>g.label).join(' or ')+' to unlock travel.',lvl,min);
    return result(true,'eligible','',lvl,min);
  }
  function canUnlock(id,context={}) {return policy(id,context);}
  function isPlayable(id,context={}) {
    if(actualLegacy(id)) return true;
    const r=region(id);
    if(!r) return false;
    // Runtime specifically supplies a checked, actually installed profile
    // predicate. Without an installed profile, design metadata never unlocks.
    if(typeof context.isPlayable==='function') return context.isPlayable(id)===true;
    return !!(RS.ContinentRuntime && typeof RS.ContinentRuntime.getProfile==='function'
      && RS.ContinentRuntime.getProfile(id));
  }
  function entryCheck(id,context={}) {
    if(actualLegacy(id)) return policy(id,context);
    if(!region(id)) return result(false,'unknown','Unknown region.');
    if(!isPlayable(id,context)) return result(false,'unavailable','This region is not available yet.');
    return policy(id,context);
  }
  function item(id) {
    if(typeof id!=='string' || !id || id.includes('~') || !RS.ITEMS ||
       !Object.prototype.hasOwnProperty.call(RS.ITEMS,id)) return null;
    const def=RS.ITEMS[id];
    return def && def.id===id && RS.RARITY && RS.RARITY[def.rarity] &&
      Number.isFinite(def.maxStack) && def.maxStack>=1 ? def : null;
  }
  function uniqueValid(ids,lookup) {
    return Array.isArray(ids)?[...new Set(ids)].filter(id=>lookup(id)): [];
  }
  function lootPool(id) {
    if(actualLegacy(id)) {
      // Return actual existing policy WITHOUT rewriting or adjusting it.
      const old=RS.Regions.get(id==='haven'?'isle':id);
      return {bonus:(old.loot&&old.loot.bonus||[]).map(b=>({id:b.id,chance:b.chance})),
        tierBonus:old.tierBonus||0,rewardMul:old.rewardMul||1,xpMul:old.xpMul||1,
        signatureItemId:null,catalogItemIds:[],existing:true};
    }
    const r=region(id);
    if(!r || !r.rewards) return null;
    const catalog=uniqueValid(r.rewards.catalogItemIds,item);
    const sig=catalog.includes(r.rewards.signatureItemId)?r.rewards.signatureItemId:null;
    const exclusive=new Set(Object.values(RS.ENEMY_TYPES||{}).flatMap(e=>Array.isArray(e.uniqueDrops)?e.uniqueDrops:[]));
    // Boss-signature items must remain earned through the existing native boss
    // unique-drop machinery; merely listing them in a theme never adds them
    // to ordinary mobs, containers, or an extraction reward.
    const bonus=catalog.filter(key=>!exclusive.has(key)&&!item(key).raidKey).slice(0,4)
      .map(key=>({id:key,chance:RARITY_CHANCE[item(key).rarity]||0}));
    // Higher difficulty may raise an existing tier at most once; do not add
    // arbitrary roll counts or guarantee rare gear. Native boss loot already
    // doubles regional bonus chances and has its own guaranteed core/gear rolls.
    return {bonus,tierBonus:r.minLevel>=35?1:0,
      rewardMul:1+Math.min(.12,.03+Math.floor(r.minLevel/20)*.02),
      xpMul:1+Math.min(.10,.03+Math.floor(r.minLevel/20)*.015),
      signatureItemId:sig,signatureRequiresNativeBoss:!!sig&&exclusive.has(sig),catalogItemIds:catalog,existing:false,
      familyName:r.rewards.familyName,newItemDefinitionsIncluded:false};
  }
  function enemy(id) {
    return typeof id==='string' && RS.ENEMY_TYPES &&
      Object.prototype.hasOwnProperty.call(RS.ENEMY_TYPES,id) && RS.ENEMY_TYPES[id] || null;
  }
  function findPlace(r,role) {
    if(!r||!Array.isArray(r.places))return null;
    const p=r.places.find(p=>p&&p.role===role);
    if(!p||typeof p.id!=='string'||!Number.isFinite(p.x)||!Number.isFinite(p.y))return null;
    const bounds=r.localBounds;
    if(!Array.isArray(bounds)||p.x<0||p.y<0||p.x>=bounds[0]||p.y>=bounds[1])return null;
    return p;
  }
  function roster(types,counts) {
    return types.map((type,i)=>({type,count:Math.max(1,Math.min(3,counts[i]||1))}));
  }
  function encounterDefs(id) {
    if(actualLegacy(id)) return null; // Native original regions deliberately unchanged.
    const r=region(id), t=r&&r.encounterTemplate;
    if(!r||!t) return null;
    const types=uniqueValid(t.roster,id=>enemy(id)&&!enemy(id).boss);
    const archetype=enemy(t.bossArchetype)&&enemy(t.bossArchetype).boss?t.bossArchetype:null;
    const boss=findPlace(r,'boss'), dungeon=findPlace(r,'dungeon'), cave=findPlace(r,'cave');
    if(!types.length||!archetype||!boss||!dungeon||!cave) return null;
    const def=enemy(archetype);
    const kind=['cave','crypt','mine','tower'].includes(t.dungeonKind)?t.dungeonKind:null;
    const floors=Number.isInteger(t.dungeonFloors)&&t.dungeonFloors>=1&&t.dungeonFloors<=6?t.dungeonFloors:0;
    if(!kind||!floors)return null;
    // Emerald's authored signature fang is a native Matriarch exclusive.
    // Keep its overworld Treant archetype; the secondary cave provides the
    // actual local drop, rather than leaking it to ordinary mobs.
    const alternate=['verdant','emerald'].includes(id)&&enemy('wolf_matriarch')?'wolf_matriarch':archetype;
    function dungeonDef(p,k,i) {
      const baseTypes=types.slice(0,3);
      const last=baseTypes.length>1?baseTypes[baseTypes.length-1]:baseTypes[0];
      return {id:p.id,name:p.name,short:p.name,kind:k,biome:r.biomeTemplate,
        floors:i?Math.max(1,floors-1):floors,difficulty:r.minLevel>=35?'hot':'mid',
        glow:def.fxColor||'#8fe4a0',clearR:260,x:p.x,y:p.y,
        trail:[[p.x,Math.min(r.localBounds[1]-100,p.y+420)],[p.x,p.y]],
        hallRoster:roster(baseTypes,[2,1,1]),
        galleryRoster:roster(baseTypes.slice().reverse(),[2,1,1]),
        sanctumRoster:roster([last],[2]),boss:i?alternate:archetype};
    }
    return {regionId:id,roster:types,bossArchetype:archetype,bossName:boss.name,
      // This is a real native archetype encounter, not a newly authored unique boss.
      // UI must distinguish names from implemented mechanics.
      distinctBossImplemented:false,usesExistingArchetype:true,
      bossLair:{id:boss.id,boss:archetype,name:boss.name,short:boss.name,x:boss.x,y:boss.y,
        radius:560,color:def.fxColor||'#8fe4a0'},
      dungeons:[dungeonDef(dungeon,kind,0),dungeonDef(cave,'cave',1)],
      campRosters:{safe:roster(types.slice(0,1),[1]),mid:roster(types.slice(0,2),[2,1]),
        hot:roster(types.slice().reverse().slice(0,3),[2,1,1])}};
  }
  function extractionAccess(id,zoneId) {
    if(actualLegacy(id)) {
      const old=RS.Regions.get(id==='haven'?'isle':id);
      const zs=(old.zones||[]).filter(z=>z&&typeof z.id==='string').map(z=>({...z}));
      if(zoneId===undefined)return {ok:true,zones:zs,existing:true};
      const z=zs.find(z=>z.id===zoneId);
      return z?{ok:true,zone:z,existing:true}:{ok:false,reason:'Unknown extraction zone.'};
    }
    const r=region(id), town=findPlace(r,'town'), field=findPlace(r,'extract');
    if(!r||!town||!field)return {ok:false,reason:'Region extraction is unavailable.'};
    const tx=Math.min(r.localBounds[0]-140,town.x+650);
    const zones=[{id:field.id,name:field.name,code:id==='verdant'?'V':'F',x:field.x,y:field.y,radius:110},
      {id:id+'-town-exit',name:town.name+' Return Gate',code:'G',x:tx,y:town.y,radius:105}];
    // This only describes valid authored exits. Never impose re-entry level/discovery
    // restrictions on somebody already inside a raid, nor bypass Raid position/time.
    if(zoneId===undefined)return {ok:true,zones,existing:false};
    const z=zones.find(z=>z.id===zoneId);
    return z?{ok:true,zone:z,existing:false}:{ok:false,reason:'Unknown extraction zone.'};
  }
  function rewardFor(id,event,context={}) {
    if(!['enemy','boss','dungeon','extraction'].includes(event))return null;
    if(!isPlayable(id,context))return null;
    const p=lootPool(id);if(!p)return null;
    // Descriptive plan only. Existing Loot.rollEnemyDrop/rollContainer and
    // Raid extraction transactions must perform single authoritative awards.
    return {event,regionId:id,tierBonus:p.tierBonus,rewardMul:p.rewardMul,xpMul:p.xpMul,
      bonus:event==='extraction'?[]:p.bonus.map(b=>({...b})),signatureItemId:event==='extraction'?null:p.signatureItemId,grant:null,
      source:event==='extraction'?'Raid extraction transaction':'Existing native Loot tables'};
  }
  function resourceFor(id) {
    if(actualLegacy(id)) return null;
    const r=region(id);
    return r&&Object.prototype.hasOwnProperty.call(REGION_RESOURCE,id)?REGION_RESOURCE[id]:null;
  }
  // Design campaigns use real existing boss mechanics only as templates. Do
  // not advertise them as playable, create loot, or set durable raid completion.
  function campaigns() {
    const rows=RS.ContinentData && RS.ContinentData.manifest && RS.ContinentData.manifest.raids;
    if(!Array.isArray(rows))return [];
    return rows.map(c=>({id:c.id,name:c.name,regionId:c.regionId,entrancePlaceId:c.entrancePlaceId,
      regions:c.requiredRegions.slice(),minLevel:c.minLevel,rewardTheme:c.rewardTheme,
      bossNames:c.bossChain.map(b=>b.name),
      bossArchetypes:c.bossChain.map(b=>encounterDefs(b.regionId)?.bossArchetype||null),
      playable:!!RS.ContinentCampaigns?.get(c.id)&&c.requiredRegions.every(id=>isPlayable(id,{})),reason:RS.ContinentCampaigns?.get(c.id)?'Native campaign uses existing boss mechanics; visit its entrance and extract to bank progress.':'Distinct multi-stage raid and transactional rewards are not implemented.'}));
  }
  // Veilbound Pilgrimage: four authored chapters covering the 13 real
  // signature landmark discoveries. A purely derived view over the existing
  // native landmark:<id> discovery keys written by Discovery. It never grants
  // unlocks, rewards, persistence or economy changes of its own.
  const PILGRIMAGE_CHAPTERS = Object.freeze([
    {name:'The Pilgrim’s Road', regions:['verdant','tide','emerald','sable']},
    {name:'The Storm-Crested North', regions:['storm','frost','aurora']},
    {name:'The Sun and Ash', regions:['sun','ash','star']},
    {name:'The Shattered End', regions:['dread','obs','abyss']}
  ]);
  function pilgrimageStatus(context={}) {
    const D=RS.ContinentData;
    if(!D || typeof D.getRegion!=='function')
      return {chapters:PILGRIMAGE_CHAPTERS.map(c=>({name:c.name,steps:[],complete:false})),total:0,discovered:0,next:null};
    const save=context.save===undefined?RS.Save:context.save;
    const chapters=PILGRIMAGE_CHAPTERS.map(c=>{
      const steps=c.regions.map(id=>{
        const r=D.getRegion(id);
        const key='landmark:'+id+'-landmark';
        return {regionId:id,key,
          name:r&&r.landmark&&typeof r.landmark.name==='string'?r.landmark.name:id,
          discovered:!!(save&&typeof save.isDiscovered==='function'&&save.isDiscovered(key)===true)};
      });
      return {name:c.name,steps,complete:steps.length>0&&steps.every(s=>s.discovered)};
    });
    const all=chapters.flatMap(c=>c.steps);
    const discovered=all.filter(s=>s.discovered).length;
    // Recommend the first undiscovered landmark that is actually enterable
    // right now (native level + discovery gate); otherwise null, never a fake.
    let next=null;
    outer: for(const c of chapters){
      for(const s of c.steps){
        if(!s.discovered&&entryCheck(s.regionId,context).ok){next=s;break outer;}
      }
    }
    return {chapters,total:all.length,discovered,next};
  }
  // The Constellation Crown. Read-only derived view over the 13 native
  // signature landmark keys plus the 13 native veil-echo discovery keys
  // (26 total, haven excluded). Pure observation of existing Save discovery
  // keys: never writes, awards, unlocks or changes economy/gate behavior.
  // The title is revealed only at the exact 26/26 completion; foreign,
  // legacy and duplicate keys can never inflate the count.
  const CROWN_TITLE='Veilbound Wayfarer';
  function veilCrownStatus(context={}) {
    const D=RS.ContinentData;
    if(!D||typeof D.regionIds!=='function'||typeof D.getRegion!=='function')
      return {total:0,discovered:0,complete:false,title:null,stars:[]};
    const save=context.save===undefined?RS.Save:context.save;
    const known=save&&typeof save.isDiscovered==='function'?k=>save.isDiscovered(k)===true:()=>false;
    const stars=[];
    for(const id of D.regionIds()){
      if(id==='haven'||id==='isle')continue;
      const r=D.getRegion(id);
      const lKey='landmark:'+id+'-landmark',eKey='landmark:'+id+'-veil-echo';
      stars.push({regionId:id,name:r&&r.landmark&&typeof r.landmark.name==='string'?r.landmark.name:id,
        landmark:{key:lKey,discovered:known(lKey)},echo:{key:eKey,discovered:known(eKey)}});
    }
    const total=stars.length*2;
    const discovered=stars.reduce((n,s)=>n+(s.landmark.discovered?1:0)+(s.echo.discovered?1:0),0);
    const complete=total>0&&discovered===total;
    return {total,discovered,complete,title:complete?CROWN_TITLE:null,stars};
  }
  // Regional Expedition Seals. Read-only atlas itineraries: each of the 13
  // supported regions (legacy Haven excluded) tracks five real native events —
  // its signature landmark discovery, its veil-echo discovery, two genuine
  // profile dungeon ENTRANCE discoveries, and one truly successful scoped
  // local-gate extraction. Pure observation of existing Save discovery keys
  // and raw scoped extraction records (regionId:zoneId === true): never
  // proximity credit, legacy bare zone keys, foreign or unknown gates, MIA or
  // failed extractions, and never writes, rewards, unlocks or changes economy.
  // Malformed or missing sources fail closed: a region without complete native
  // sources is omitted, and no step is ever done without exact proof.
  function expeditionSealStatus(context={}) {
    const D=RS.ContinentData;
    if(!D||typeof D.regionIds!=='function'||typeof D.getRegion!=='function')
      return {total:0,earned:0,regions:[]};
    const save=context.save===undefined?RS.Save:context.save;
    const known=save&&typeof save.isDiscovered==='function'?k=>save.isDiscovered(k)===true:()=>false;
    let extracted=null;
    if(save&&typeof save.getExtractedZones==='function'){
      try{const raw=save.getExtractedZones();if(raw&&typeof raw==='object')extracted=raw;}catch(err){extracted=null;}
    }
    const rt=RS.ContinentRuntime;
    const regions=[];
    for(const id of D.regionIds()){
      if(id==='haven'||id==='isle')continue;
      const r=D.getRegion(id);
      if(!r||r.id!==id)continue;
      const lm=r.landmark;
      if(!lm||typeof lm.id!=='string'||!lm.id)continue;
      const echo=RS.ContinentLandmarks&&typeof RS.ContinentLandmarks.veilEcho==='function'?RS.ContinentLandmarks.veilEcho(id):null;
      if(!echo||typeof echo.id!=='string'||!echo.id)continue;
      const profile=rt&&typeof rt.getProfile==='function'?rt.getProfile(id):null;
      const dungeons=profile&&Array.isArray(profile.dungeons)?profile.dungeons:null;
      if(!dungeons||dungeons.length!==2||dungeons.some(d=>!d||typeof d.id!=='string'||!d.id))continue;
      const native=RS.Regions&&typeof RS.Regions.get==='function'?RS.Regions.get(id):null;
      const zones=native&&Array.isArray(native.zones)?native.zones:null;
      if(!zones||zones.length!==2||zones.some(z=>!z||typeof z.id!=='string'||!z.id))continue;
      const steps=[
        {key:'landmark:'+lm.id,label:'Discover '+(typeof lm.name==='string'&&lm.name?lm.name:lm.id),done:known('landmark:'+lm.id)},
        {key:'landmark:'+echo.id,label:'Discover Veil Echo',done:known('landmark:'+echo.id)},
        ...dungeons.map(d=>({key:'cave:'+d.id,label:'Discover '+(typeof d.name==='string'&&d.name?d.name:d.id)+' entrance',done:known('cave:'+d.id)})),
        {key:'extract:'+id,label:'Extract successfully through a local gate',zoneIds:zones.map(z=>z.id),
          done:!!extracted&&zones.some(z=>extracted[id+':'+z.id]===true)}
      ];
      if(new Set(steps.map(s=>s.key)).size!==steps.length)continue;
      const completed=steps.filter(s=>s.done===true).length;
      regions.push({regionId:id,name:typeof r.name==='string'?r.name:id,total:steps.length,completed,
        complete:completed===steps.length,steps});
    }
    return {total:regions.length,earned:regions.filter(x=>x.complete).length,regions};
  }
  // 34adv durable earned story. Pure read-only view over the persistent
  // checkpoint ids Save stores from the owning native transactions (the
  // journal-anchored trail start, the vault unlock). Never writes, never
  // grants, never changes economy or gates: earned narrative simply survives
  // MIA/KIA and reload exactly as the native clue flags do, including legacy saves
  // reconstructed by Save from native journal and vault proof.
  const STORY_CHAINS=Object.freeze({
    verdant:Object.freeze([
      Object.freeze({id:'verdant_lantern_vault_journal',name:'The Lantern-Keeper’s Ledger'}),
      Object.freeze({id:'verdant_lantern_vault_unlocked',name:'The Sealed Lantern Vault'})
    ])
  });
  function storyProgress(regionId,context={}) {
    const chain=typeof regionId==='string'&&Object.prototype.hasOwnProperty.call(STORY_CHAINS,regionId)
      ?STORY_CHAINS[regionId]:null;
    if(!chain)
      return {regionId:typeof regionId==='string'?regionId:null,completedCheckpoints:[],nextCheckpointId:null,total:0,complete:false};
    const save=context.save===undefined?RS.Save:context.save;
    const earned=new Set();
    if(save&&typeof save.getStoryCheckpoints==='function') {
      try {
        const list=save.getStoryCheckpoints(regionId);
        if(Array.isArray(list))
          for(let i=0;i<list.length;i++)
            if(typeof list[i]==='string'&&chain.some(c=>c.id===list[i])) earned.add(list[i]);
      } catch (err) { earned.clear(); }
    }
    // Chain order, not write order: the view is deterministic across reloads.
    const completedCheckpoints=chain.filter(c=>earned.has(c.id)).map(c=>c.id);
    const next=chain.find(c=>!earned.has(c.id));
    return {regionId,completedCheckpoints,nextCheckpointId:next?next.id:null,
      total:chain.length,complete:!next};
  }
  RS.ContinentProgression=Object.freeze({combatLevel,canUnlock,entryCheck,isPlayable,lootPool,encounterDefs,
    extractionAccess,rewardFor,resourceFor,campaigns,pilgrimageStatus,veilCrownStatus,expeditionSealStatus,
    storyProgress,getStoryProgress:storyProgress});
})();
