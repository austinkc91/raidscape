// Native World fixture (only Canvas drawing and localStorage shims). Verifies
// the candidate installed profiles, actual encounter and crossing portals.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),performance=require('node:perf_hooks').performance;
const root=path.resolve(__dirname,'../..');
const mockCtx=new Proxy({measureText:()=>({width:10}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),createPattern:()=>null},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
const store=new Map();
const ctx=vm.createContext({console,document:{createElement:()=>({getContext:()=>mockCtx})},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});ctx.window=ctx;
for(const f of ['utils','data','world_mountains','regions','items','skills','save','loot','world_density','world_biomes','world_risk_layout','world_pois','world_villages','world_roads','world_dungeon_approaches','world_waterways','world_cities','world','world_continent_data','continent_progression','world_continent_profiles','continent_landmarks','world_continent_runtime','world_physical_storm','world_physical_frost','world_physical_aurora','world_physical_star','continent_travel_graph','continent_travel','dungeons','combat'])
 vm.runInContext(fs.readFileSync(root+'/js/'+f+'.js','utf8'),ctx,{filename:f+'.js'});
const rs=ctx.RS,R=rs.ContinentRuntime,C=rs.ContinentProfiles;rs.Save.load();
const main=fs.readFileSync(root+'/js/main.js','utf8');
const clear=vm.runInContext('('+main.slice(main.indexOf('function findClearSpawn('),main.indexOf('  function deploy(',main.indexOf('function findClearSpawn('))).trim()+')',ctx);

const snapshot=w=>JSON.stringify({
 spawn:w.spawn,paths:w.paths,zones:w.zones,dungeons:w.dungeons,
 loot:w.containers.map(c=>({type:c.type,x:c.x,y:c.y,portal:c.portal,dungeonId:c.dungeonId,regionId:c.regionId,items:c.items})),
 nodes:w.nodes.map(n=>({type:n.type,x:n.x,y:n.y})),
 gates:rs.ContinentTravel.createGates(w,clear).map(g=>({routeId:g.routeId,x:g.x,y:g.y,landing:rs.ContinentTravel.arrival(w,g,clear,844,390,390/rs.CFG.camera.viewHeight,1)}))
});
const summaries=[];
for(const {profile:compiled} of C.compileAll()){
 const entry=R.registerProfile(compiled.id),p=R.getProfile(compiled.id),dress=R.dressScenery;
 R.dressScenery=()=>[];
 let old;
 try{old=rs.World.generate(424,entry);}finally{R.dressScenery=dress;}
 const before=snapshot(old);
 if(p.id==='frost'){
  // Directly replay the previous two cold-region tree keys using the exact
  // same recipe and seed, proving the model-only swap never moved gameplay.
  const actual=entry.continentProfile||R.getProfile(p.id),kinds=actual.visual.treeKinds;
  let previous;
  try{
   actual.visual.treeKinds=kinds.map((k,i)=>({...k,key:i===0?'props/tree-pine':'props/tree-pine-2'}));
   R.dressScenery=()=>[];previous=rs.World.generate(424,entry);
  }finally{actual.visual.treeKinds=kinds;R.dressScenery=dress;}
  assert.equal(snapshot(previous),before,'Frost snow pine swap changed seeded gameplay');
  const collision=w=>JSON.stringify(w.colliders.map(c=>({x:c.x,y:c.y,r:c.r,w:c.w,h:c.h,br:c.br})));
  assert.equal(collision(previous),collision(old),'Frost snow pine swap changed collider geometry');
 }
 const w=rs.World.generate(424,entry),after=snapshot(w);
 assert.equal(after,before,p.id+' seeded native spawn/routes/loot/resources/gates changed');
 const added=w.props.filter(q=>q.continentScenery),site=added.filter(q=>q.continentScenery.startsWith('site:')),verge=added.filter(q=>q.continentScenery.startsWith('verge:'));
 const extras=w.props.slice(old.props.length).filter(q=>!q.continentScenery),echo=rs.ContinentLandmarks.veilEcho(p.id),marks=w.landmarks.filter(x=>x.veilEcho);assert.equal(marks.length,echo?1:0,p.id+' actual Echo marker count');assert.equal(extras.length,marks.length,p.id+' unexpected extra untagged prop');if(echo){assert.equal(extras[0].key,echo.prop,p.id+' exact Echo pedestal');assert.ok(w.colliders.some(c=>c.x===extras[0].x&&c.y===extras[0].y-6&&c.r===(echo.pedR||14)),p.id+' exact Echo collider');}assert.equal(w.props.length,old.props.length+added.length+extras.length,p.id+' unrelated prop change');assert.equal(JSON.stringify(w.props.slice(0,old.props.length)),JSON.stringify(old.props),p.id+' original props changed');const maxSite=(rs.ContinentLandmarks.scenicSites[p.id]||[]).reduce((n,s)=>n+s.props.length,0)+(p.localBounds[0]===48000&&p.visual.scenicSites?48:0),groups=new Set(verge.map(q=>q.continentScenery));assert(groups.size<=32&&[...groups].every(g=>verge.filter(q=>q.continentScenery===g).length<=6)&&site.length<=maxSite,p.id+' unbounded scenic groups');assert(added.length>=10&&added.length<=32*6+maxSite,p.id+' scenic count '+added.length);
 const keys=[...new Set(added.map(q=>q.key))];assert(keys.length>=2,p.id+' no mixed grouping');
 for(const q of added){
   assert(R.localDistanceToPath(w.paths,q.x,q.y)>=Math.max(q.scenicMinPath,q.scenicRadius+72)-.001,p.id+' blocked authored path');
   assert(w.containers.every(c=>Math.hypot(c.x-q.x,c.y-q.y)>=Math.max(18,q.scenicRadius)+Math.max(65,c.r||0)-.001||c.continentTravel),p.id+' blocked actual loot');
   assert(w.nodes.every(n=>Math.hypot(n.x-q.x,n.y-q.y)>=Math.max(18,q.scenicRadius)+Math.max(60,n.r||0)-.001),p.id+' blocked actual node');
 }
 let roadSamples=0;
 for(const line of w.paths)for(let i=1;i<line.length;i++){
  const [x,y]=line[i-1],[xx,yy]=line[i],steps=Math.max(1,Math.ceil(Math.hypot(x-xx,y-yy)/80));
  for(let k=0;k<=steps;k++){
   const px=x+(xx-x)*k/steps,py=y+(yy-y)*k/steps;
   if(p.places.some(q=>Math.hypot(q.x-px,q.y-py)<300))continue;
   roadSamples++;assert.equal(w.isBlocked(px,py,22),old.isBlocked(px,py,22),p.id+' new blocked path sample');
  }
 }
 const focal=verge.filter(q=>q.continentScenery==='verge:0:1');
 if(p.id==='verdant'||p.id==='frost')assert(focal.length>=2,p.id+' first authored trail viewpoint not dressed');
 summaries.push({id:p.id,added:added.length,site:site.length,verge:verge.length,groups:new Set(verge.map(q=>q.continentScenery)).size,keys,focal:focal.length,roadSamples,identicalSeededGameplay:true});
}
console.log('NATIVE_SCENIC_ART_PASS',JSON.stringify(summaries,null,2));
