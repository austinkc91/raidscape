// Region-local continent runtime. Old raid variants retain their original local
// world and save IDs. No 120k x 80k physics/grid is allocated.
(function () {
  'use strict';
  const RS = window.RS = window.RS || {};
  const profiles = new Map();
  const pilotId = 'verdant';
  const registry = () => RS.ContinentData;
  function combatLevel(skills = RS.Skills) { return RS.ContinentProgression.combatLevel(skills); }
  function gate(id, save = RS.Save, skills = RS.Skills) {
    return RS.ContinentProgression.entryCheck(id || 'isle',{save,skills,isPlayable:r=>profiles.has(r)});
  }
  function getProfile(id) { return profiles.get(id) || null; }
  function regionId(world) { return world && world.region && world.region.id || 'isle'; }
  function profileOf(world) { return world && world.continentProfile || null; }
  function localDistanceToPath(paths,x,y) {
    let best=Infinity;
    for (const pts of paths) for(let i=1;i<pts.length;i++) {
      const [ax,ay]=pts[i-1], [bx,by]=pts[i],dx=bx-ax,dy=by-ay;
      const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
      best=Math.min(best,Math.hypot(x-ax-t*dx,y-ay-t*dy));
    }
    return best;
  }
  function sampleHeight(x,y,profile) {
    if(profile && RS.ContinentProfiles)return RS.ContinentProfiles.sampleHeight(profile,x,y);
    // Long-wavelength forested ridges, no hidden impassable water or
    // discontinuous cliffs. Highest gradient remains ordinary walkable land.
    return 24+20*Math.sin(x/1700)*Math.cos(y/1550)+11*Math.sin((x+y)/880);
  }
  function buildProps(world,seed) {
    const p=profileOf(world);
    const rng=RS.U.mulberry32(seed ^ 0x57e2da25);
    const locations=p.places;
    const free=(x,y,r=24)=>x>100&&y>100&&x<world.w-100&&y<world.h-100&&!world.isBlocked(x,y,r);
    const nearPlace=(x,y,d)=>locations.some(q=>Math.hypot(q.x-x,q.y-y)<d);
    // A regional recipe controls material palette, local species, density and
    // terrain fill; preserve authored routes and clearings in every profile.
    const visual=p.visual || {};
    const treeKinds=visual.treeKinds&&visual.treeKinds.length?visual.treeKinds:[{key:'props/tree-oak',minS:.44,maxS:.66,r:32,w:1},{key:'props/tree-pine-2',minS:.44,maxS:.66,r:20,w:1}];
    for(let gy=280;gy<world.h-250;gy+=360) for(let gx=280;gx<world.w-250;gx+=360) {
      const x=gx+(rng()-.5)*235,y=gy+(rng()-.5)*235;
      if (rng()>(visual.treeDensity??.74) || !free(x,y,45) || nearPlace(x,y,410) || localDistanceToPath(world.paths,x,y)<195 || p.camps.some(c=>Math.hypot(c.x-x,c.y-y)<c.radius+50)) continue;
      const def=treeKinds[Math.floor(rng()*treeKinds.length)];
      const scale=def.minS+(def.maxS-def.minS)*rng();
      world._addTree(def.key,x,y,scale,def.r,rng()<.5,def.tint?{tint:{color:def.tint,alpha:def.tintAlpha}}:undefined);
    }
    // Authored entrance and approach landmarks are actual meshes from the
    // existing asset library. New regional bespoke GLBs can replace these
    // visual keys without changing any gameplay coordinates or IDs.
    const place=(key,x,y,s,r,rot=0)=> {
      if(!free(x,y,r))return;
      world._addProp(key,x,y,s,{rot});
      if(r>0)world._addCollider({x,y,r});
    };
    const town=p.town;
    const townRecipe=visual.townProps||[];
    for(const q of townRecipe)place(q.key,town.x+q.dx,town.y+q.dy,q.scale,q.radius);
    for (const q of p.zones) {
      place('props/brazier',q.x-142,q.y+25,.55,18);
      place('props/brazier',q.x+142,q.y+25,.55,18);
    }
    // Region-scoped authored cohorts. Other profiles use their own existing
    // visual key; no Verdant asset leaks into every new region.
    const custom=RS.ContinentLandmarks?.build(world,p,{place,free,localDistanceToPath});
    for(const lm of p.landmarks){
      if(custom?.handledLandmarks.has(lm.id))continue;
      const wanted=visual.landmarkKey||'props/wild-obelisk';
      const aliases={'props/harbor-lighthouse':'props/landmark-lighthouse'};
      const key=aliases[wanted]||wanted;
      place(key,lm.x,lm.y,1.15,38);
    }
    for(const q of p.dungeons){
      if(!custom?.handledDungeons.has(q.id))world._buildCaveEntrance(q);
    }
    world.sortedProps=world.props.slice().sort((a,b)=>a.sortY-b.sortY);
  }
  // Dressing happens after native containers/nodes are generated so the
  // same raid seed never moves or rerolls any existing loot due to art.
  function dressScenery(world){
    const p=profileOf(world);if(!p||!RS.ContinentLandmarks?.dress)return [];
    const free=(x,y,r=24)=>x>100&&y>100&&x<world.w-100&&y<world.h-100&&!world.isBlocked(x,y,r);
    const result=RS.ContinentLandmarks.dress(world,p,{free,localDistanceToPath});
    world.sortedProps=world.props.slice().sort((a,b)=>a.sortY-b.sortY);
    return result;
  }
  function minimap(world,size) {
    const S=size/Math.max(world.w,world.h),X0=(size-world.w*S)/2,Y0=(size-world.h*S)/2;
    const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
    const c=canvas.getContext('2d');c.fillStyle='#162e2b';c.fillRect(0,0,size,size);
    c.save();c.translate(X0,Y0);c.scale(S,S);
    c.fillStyle=world.continentProfile.visual?.ground||'#315d3e';c.fillRect(0,0,world.w,world.h);c.lineCap='round';c.lineJoin='round';
    c.fillStyle='#1d392c';
    for(const p of world.props)if(p.key&&p.key.startsWith('props/tree')){c.beginPath();c.arc(p.x,p.y,85,0,Math.PI*2);c.fill();}
    c.strokeStyle=world.continentProfile.visual?.road||'#b7ad76';c.lineWidth=170;
    for(const path of world.paths){c.beginPath();path.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke();}
    c.fillStyle='#ddd1a2';c.fillRect(world.continentProfile.town.x-250,world.continentProfile.town.y-250,500,500);
    c.restore();return {canvas,S,X0,Y0};
  }
  // Compiled profiles are testable as native World inputs without adding a
  // public region or satisfying the progression gate. Activation is explicit,
  // reserved for profiles that have passed real native integration checks.
  const compiledProfiles = new Map();
  function registerProfile(id, {activate=false}={}) {
    if (!registry()?.getRegion(id) || !RS.Regions || !RS.ContinentProfiles) return null;
    let entry = compiledProfiles.get(id);
    if (!entry) {
      entry=RS.ContinentProfiles.compile(id);
      if (!entry) return null;
      Object.defineProperty(entry.profile.dangerZones,'continentProfile',{value:entry.profile});
      for(const zone of entry.profile.dangerZones)Object.defineProperty(zone,'continentZones',{value:entry.profile.dangerZones});
      compiledProfiles.set(id,entry);
    }
    if (activate && !profiles.has(id)) {
      if (RS.Regions.list.some(r=>r.id===id)) return null;
      entry.profile.status.enabled=true;
      profiles.set(id,entry.profile);
      RS.Regions.list.push(entry.region);
    }
    return entry.region;
  }
  function registerPilot() { return registerProfile(pilotId,{activate:true}); }
  RS.ContinentRuntime={combatLevel,gate,getProfile,profileOf,regionId,localDistanceToPath,sampleHeight,buildProps,dressScenery,minimap,registerProfile,registerPilot};
  // All expansion templates have native constructor/combat/dungeon and
  // extraction persistence acceptance. Unique named boss mechanics and
  // campaign raids remain separate, unimplemented design content.
  for(const id of registry().regionIds())if(id!=='haven')registerProfile(id,{activate:true});
})();
