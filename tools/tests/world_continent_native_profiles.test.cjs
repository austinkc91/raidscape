// Native World fixture (only Canvas drawing and localStorage shims). Verifies
// the candidate installed profiles, actual encounter and crossing portals.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),performance=require('node:perf_hooks').performance;
const root=path.resolve(__dirname,'../..');
const mockCtx=new Proxy({measureText:()=>({width:10}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),createPattern:()=>null},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
const store=new Map();
const ctx=vm.createContext({console,document:{createElement:()=>({getContext:()=>mockCtx})},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});ctx.window=ctx;
for(const f of ['utils','data','world_mountains','regions','items','skills','save','loot','world_density','world_biomes','world_risk_layout','world_pois','world_villages','world_roads','world_dungeon_approaches','world_waterways','world_cities','world','world_continent_data','continent_progression','world_continent_profiles','continent_landmarks','world_continent_runtime','continent_travel_graph','continent_travel','dungeons','combat'])
 vm.runInContext(fs.readFileSync(root+'/js/'+f+'.js','utf8'),ctx,{filename:f+'.js'});
const rs=ctx.RS,R=rs.ContinentRuntime,C=rs.ContinentProfiles;rs.Save.load();
const main=fs.readFileSync(root+'/js/main.js','utf8');
const clear=vm.runInContext('('+main.slice(main.indexOf('function findClearSpawn('),main.indexOf('  function deploy(',main.indexOf('function findClearSpawn('))).trim()+')',ctx);
let gatesTotal=0;
const fail=[],signatures=new Set(),start=performance.now(),before=process.memoryUsage().heapUsed;
for(const {profile:p} of C.compileAll()){
 const issue=(ok,msg)=>{if(!ok)fail.push(p.id+': '+msg)};
 const t=performance.now(),entry=R.registerProfile(p.id);
 issue(!!entry,'native profile registration failed');if(!entry)continue;
 issue(!!R.getProfile(p.id),'candidate profile not installed');
 issue(rs.Regions.list.some(r=>r.id===p.id),'candidate region missing from public list');
 issue(!R.gate(p.id).ok,'fresh level-1 save unlocked expansion');
 let w=rs.World.generate(424,entry);
 issue(w.w===24000&&w.h===16000,'local bounds');
 issue(w.spawn.x===p.spawn.x&&w.spawn.y===p.spawn.y&&!w.isBlocked(w.spawn.x,w.spawn.y,22),'spawn blocked/moved');
 issue(w.zones.length===2&&w.zones.every(z=>!w.isBlocked(z.x,z.y,22)),'extraction center blocked');
 issue(w.mobCamps.length===p.camps.length&&w.bossLairs.length===1,'native encounter descriptors missing');
 issue(w.containers.every(q=>q.regionId===p.id),'wrong loot region identity');
 issue(w.dungeons.length===2&&w.dungeons.every(d=>w.containers.some(q=>q.portal&&q.dungeonId===d.id&&!w.isBlocked(q.x,q.y,18))),'dungeon portal missing or blocked');
 issue(w.nodes.some(q=>q.type===p.biome.harvest),'native regional harvest missing '+p.biome.harvest);
 const gates=rs.ContinentTravel.createGates(w,clear),links=rs.ContinentTravelGraph.travelLinks(p.id);
 issue(gates.length===links.length,'actual incident portal count '+gates.length+'/'+links.length);
 issue(rs.ContinentTravel.createGates(w,clear).every(g=>gates.includes(g)),'duplicate portal generation');
 gatesTotal+=gates.length;
 for(const g of gates){
   issue(!w.isBlocked(g.x,g.y,22),'gate center blocked '+g.routeId);
   const arrival=rs.ContinentTravel.arrival(w,g,clear,844,390,390/rs.CFG.camera.viewHeight,1);issue(arrival&&!w.isBlocked(arrival.x,arrival.y,22),'gate landing blocked '+g.routeId);
   issue(!rs.ContinentTravel.validate(w,{alive:true,x:g.x,y:g.y},g).ok,'locked low level travel allowed');
   issue(!rs.ContinentTravel.validate(w,{alive:true,x:g.x,y:g.y},{...g}).ok,'forged gate object accepted');
 }
 const player={x:w.spawn.x,y:w.spawn.y},combat=new rs.Combat(w,player,{duration:600},{},424);
 issue(combat.enemies.length>0&&combat.enemies.some(e=>e.kind===p.bossLairs[0].boss),'actual overworld mobs or boss missing');
 issue(combat.enemies.filter(e=>!e.def.boss).every(e=>p.camps.some(c=>c.roster.some(q=>q.type===e.kind))),'wrong actual overworld roster');
 for(const d of p.dungeons){
   const def=rs.Dungeons.get(d.id,w);issue(def&&def.id===d.id,'actual dungeon lookup missing');
   issue(rs.Dungeons.get('old-wrong-dungeon',w)===null,'cross-region portal lookup');
   const landing=rs.Dungeons.landingPoint(w,def);issue(landing&&!w.isBlocked(landing.x,landing.y,22),'dungeon return blocked');
   const dw=rs.Dungeons.createWorld(def,w,424,def.floors);
   issue(dw.isBottomFloor&&dw.region.id===p.id&&!dw.isBlocked(dw.spawn.x,dw.spawn.y,22),'actual dungeon world invalid');
   const session={world:dw,def};
   combat._spawnDungeonEnemies(session);
   issue(session.enemies.some(e=>e.kind===def.boss),'actual dungeon boss missing '+def.id);
 }
 const keys=[...new Set(w.props.map(q=>q.key))].sort();
 const landmarkKey=rs.ContinentLandmarks.cohorts[p.id]?.landmarks?.find(q=>q.id===p.landmarks[0].id)?.key||p.visual.landmarkKey;
 issue(keys.includes(landmarkKey),'authored model missing '+landmarkKey);
 issue(keys.some(k=>p.visual.treeKinds.some(t=>t.key===k)),'regional tree recipe missing');
 issue(w.props.length<4000&&w.colliders.length<4000,'regional density unbounded');
 let roadSamples=0,blockedRoadSamples=0;
 for(const line of w.paths)for(let i=1;i<line.length;i++){
  const [x,y]=line[i-1],[xx,yy]=line[i],steps=Math.max(1,Math.ceil(Math.hypot(x-xx,y-yy)/100));
  for(let k=0;k<=steps;k++){
   const px=x+(xx-x)*k/steps,py=y+(yy-y)*k/steps;
   // A path can terminate at a landmark/dungeon facade. Check approach
   // corridor outside actual POI's local interaction/structure envelope.
   if(p.places.some(q=>Math.hypot(q.x-px,q.y-py)<300))continue;
   roadSamples++;if(w.isBlocked(px,py,22))blockedRoadSamples++;
  }
 }
 issue(blockedRoadSamples===0,'road collisions outside POI envelope '+blockedRoadSamples+'/'+roadSamples);
 const signature=JSON.stringify(keys.map(k=>[k,w.props.filter(q=>q.key===k).length]));
 signatures.add(signature);
 console.log(JSON.stringify({id:p.id,ms:Math.round(performance.now()-t),props:w.props.length,colliders:w.colliders.length,nodes:w.nodes.map(q=>q.type).reduce((a,k)=>(a[k]=(a[k]||0)+1,a),{}),containers:w.containers.length,roadSamples,blockedRoadSamples,gates:gates.length,local:w.w+'x'+w.h}));
 w=null;if(global.gc)global.gc();
}
if(signatures.size!==13)fail.push('non-distinct native prop distribution '+signatures.size+'/13');
console.log(JSON.stringify({elapsedMs:Math.round(performance.now()-start),heapDeltaMiB:Math.round((process.memoryUsage().heapUsed-before)/1048576),nativeSignatures:signatures.size,gatesTotal,failures:fail},null,2));
assert.equal(fail.length,0,fail.join('\n'));
