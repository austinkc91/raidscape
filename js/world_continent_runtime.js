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
    // Ignore invalid radii entirely so default scatter keeps its RNG sequence.
    const radius=visual.townClearance;
    const townClear=Number.isFinite(radius)&&radius>0&&radius<=2000 ? radius : 0;
    for(let gy=280;gy<world.h-250;gy+=360) for(let gx=280;gx<world.w-250;gx+=360) {
      const x=gx+(rng()-.5)*235,y=gy+(rng()-.5)*235;
      if (rng()>(visual.treeDensity??.74) || !free(x,y,45) || nearPlace(x,y,410) || localDistanceToPath(world.paths,x,y)<195 || p.camps.some(c=>Math.hypot(c.x-x,c.y-y)<c.radius+50) || (townClear>0&&Math.hypot(x-p.town.x,y-p.town.y)<townClear)) continue;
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
    // Optional authored facing: only finite numeric rot values are consumed;
    // missing, non-numeric or non-finite values keep the legacy zero facing.
    for(const q of townRecipe){const rot=(typeof q.rot==='number'&&isFinite(q.rot))?q.rot:0;place(q.key,town.x+q.dx,town.y+q.dy,q.scale,q.radius,rot);}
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
  // ---- Veil Echo Stones -------------------------------------------------
  // One authored hidden landmark per pilot region, appended during dressing
  // (after native containers/nodes exist, so sites can avoid them). The
  // profile's landmarks array is shared by every world of the region, so it
  // is cloned before the echo entry is appended: profiles stay immutable and
  // the native Discovery 'landmark:<id>' entry is derived from the world only.
  function echoVeilHash(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  function echoSiteOk(world, p, anchor, x, y, relaxed) {
    // Rim margin doubles as discovery-approach slack: the fixture approach
    // point sits at x+500 clamped to w-200, so the site must stay well left.
    if (x < 160 || y < 160 || x > world.w - 460 || y > world.h - 160) return false;
    const dA = Math.hypot(x - anchor.x, y - anchor.y);
    if (dA < 240 || dA > 1000) return false; // inside the authored 180–1100 band
    if (world.isBlocked(x, y, 30)) return false;
    if (localDistanceToPath(world.paths, x, y) < (relaxed ? 95 : 135)) return false;
    for (const c of world.containers || []) if (Math.hypot(c.x - x, c.y - y) < Math.max(c.r || 0, 30) + (relaxed ? 50 : 64)) return false;
    for (const n of world.nodes || []) if (Math.hypot(n.x - x, n.y - y) < 70) return false;
    for (const z of world.zones || p.dangerZones || []) if (Math.hypot(z.x - x, z.y - y) < z.radius + (relaxed ? 55 : 75)) return false;
    for (const c of p.camps || []) if (Math.hypot(c.x - x, c.y - y) < c.radius + (relaxed ? 120 : 160)) return false;
    for (const q of p.places || []) if (Math.hypot(q.x - x, q.y - y) < (q.radius || 0) + (relaxed ? 95 : 130)) return false;
    if (Math.hypot(p.town.x - x, p.town.y - y) < (relaxed ? 330 : 430)) return false;
    const links = RS.ContinentTravelGraph?.travelLinks?.(p.id || regionId(world)) || [];
    for (const g of links) if (Math.hypot(g.x - x, g.y - y) < (relaxed ? 150 : 200)) return false;
    return true;
  }
  function pickEchoSite(world, p, anchor, rng) {
    const GOLD = Math.PI * (3 - Math.sqrt(5));
    // Fixed iteration count and fixed rng draws per step: identical output
    // for identical (seed, region), independent of earlier world dressing.
    for (let pass = 0; pass < 2; pass++) {
      const relaxed = pass === 1;
      let fallback = null;
      for (let i = 0; i < 2600; i++) {
        const a = i * GOLD + rng() * 0.5;
        const rad = 240 + 760 * ((i * 0.6180339887503608 + rng()) % 1);
        const x = Math.round(anchor.x + Math.cos(a) * rad), y = Math.round(anchor.y + Math.sin(a) * rad);
        if (!relaxed) {
          const d = Math.hypot(x - anchor.x, y - anchor.y);
          if (d < 380 || d > 860) continue; // prefer a readable mid-band site
        }
        if (echoSiteOk(world, p, anchor, x, y, false)) return { x, y };
        if (!fallback && echoSiteOk(world, p, anchor, x, y, true)) fallback = { x, y };
      }
      if (fallback) return fallback;
    }
    return null;
  }
  // Pedestal spot for the echo stone: near the walkable discovery marker but
  // offset far enough that the (solid, colliding) stone never occludes or
  // blocks the hero standing at the marker, its approach, loot or zones.
  function echoPedestalOk(world, x, y, fp) {
    if (x < 140 || y < 140 || x > world.w - 140 || y > world.h - 140) return false;
    if (world.isBlocked(x, y, 18)) return false; // clear ground, no tree/water clash
    for (const c of world.containers || []) if (Math.hypot(c.x - x, c.y - y) <= Math.max(c.r || 0, 30) + fp / 2 + 10) return false;
    for (const z of world.zones || []) if (Math.hypot(z.x - x, z.y - y) <= z.radius + fp / 2) return false;
    return true;
  }
  function pickEchoPedestal(world, site, recipe, rng) {
    const fp = recipe.footprint || 24;
    const need = Math.max(55, fp / 2 + 28); // >=55u and clear of the stone's own footprint
    const ring = [recipe.pedOff || 80, (recipe.pedOff || 80) + 24, (recipe.pedOff || 80) - 18];
    // Fixed candidate count and fixed rng draws: identical output per (seed, region).
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + rng() * Math.PI * 2;
      for (const d of ring) {
        if (d < need || d >= 135) continue;
        const x = Math.round(site.x + Math.cos(a) * d), y = Math.round(site.y + Math.sin(a) * d);
        if (echoPedestalOk(world, x, y, fp)) return { x, y };
      }
    }
    // Deterministic last resort: first angle at the base offset (site itself is verified clear).
    const a = rng() * Math.PI * 2;
    return { x: Math.round(site.x + Math.cos(a) * (recipe.pedOff || 80)), y: Math.round(site.y + Math.sin(a) * (recipe.pedOff || 80)) };
  }
  function placeVeilEchoes(world) {
    const p = profileOf(world);
    if (!p || !RS.ContinentLandmarks?.veilEcho) return;
    const rid = regionId(world);
    const recipe = RS.ContinentLandmarks.veilEcho(rid);
    if (!recipe) return;
    const marks = world.landmarks || [];
    if (marks.some(l => l && l.id === recipe.id)) return;
    const anchor = (p.landmarks || []).find(l => l && l.id === rid + '-landmark');
    if (!anchor) return;
    const rng = RS.U.mulberry32(((world.seed >>> 0) ^ 0x9e3779b9 ^ echoVeilHash(recipe.id)) >>> 0);
    const site = pickEchoSite(world, p, anchor, rng);
    if (!site) return;
    const next = marks.slice(); // clone: never mutate the shared profile array
    next.push({ id: recipe.id, name: recipe.name, x: site.x, y: site.y, kind: 'shrine', clearR: recipe.clearR, glow: recipe.glow, veilEcho: true });
    world.landmarks = next;
    // Tiny stone on its own pedestal beside (never on) the walkable marker:
    // the discovery landmark/discovery key and the shrine beacon stay at site.
    const ped = pickEchoPedestal(world, site, recipe, rng);
    world._addProp(recipe.prop, ped.x, ped.y, recipe.scale, { tint: recipe.tint, shadow: { rx: 22, ry: 7, ox: 1, oy: 3, alpha: 0.32 } });
    // Real solid footprint for the stone itself (existing world collider API),
    // sized below the marker standoff so the marker/approach stay walkable.
    world._addCollider({ x: ped.x, y: ped.y - 6, r: recipe.pedR || 14 });
    world.landmarkFx.push({ type: 'shrine', x: site.x, y: site.y, color: recipe.glow, name: recipe.name });
  }
  // Stormfang — Salt Lantern Wayfarer's Rest: one deliberate physically visible
  // native stone-ring campfire on the sheltered Siren's Road final approach to
  // Salt Lantern, off but reachable from the road. Deterministic bounded scan
  // (no RNG draws), fails closed when the authored identity/geometry is absent
  // or every candidate slot is unsafe — never a pretend shelter in blocked land.
  function addStormSaltLanternRestFire(world){
    if(regionId(world)!=='storm'||world.w!==48000||world.h!==32000)return;
    const p=profileOf(world);
    if(!p||p.id!=='storm'||world.campfires.length)return; // never duplicate on re-dress
    const matches=(p.transitRoutes||[]).filter(r=>r&&r.id==='storm-siren-salt-lantern-fork');
    if(matches.length!==1)return; // unique authored fork only
    const route=matches[0];
    if(route.destinationPlaceId!=='storm-extract'||!(p.places||[]).some(q=>q&&q.id==='storm-extract'))return;
    const sp=route.shelteredPoints;
    if(!Array.isArray(sp)||sp.length<2)return;
    const s=sp[sp.length-2],e=sp[sp.length-1];
    if(!Array.isArray(s)||!Array.isArray(e)||s[0]!==16924||s[1]!==21962||e[0]!==17180||e[1]!==23976)return;
    const dx=e[0]-s[0],dy=e[1]-s[1],len=Math.hypot(dx,dy);
    if(!(len>0))return;
    const safe=(x,y)=>!!(RS.DangerZones&&RS.DangerZones.tierNameAt(x,y,world.dangerZones)==='safe');
    const clear=(x,y,r)=>!world.isBlocked(x,y,r);
    for(let ti=4;ti<=13;ti++){ // t=.20…(.05)…=.65 of the last sheltered leg
      const t=ti/20,ax=s[0]+dx*t,ay=s[1]+dy*t;
      for(const side of[-1,1]){
        for(let off=220;off<=500;off+=40){ // either side, 220…500 by 40
          const x=ax-dy/len*side*off,y=ay+dx/len*side*off;
          if(x<=160||y<=160||x>=world.w-160||y>=world.h-160)continue;
          if(!clear(x,y,155)||!safe(x,y))continue; // body155 clear + native risk center
          if(Math.hypot(x-e[0],y-e[1])<700)continue; // gate
          if(localDistanceToPath([route.nominalPoints||[]],x,y)<600)continue; // exposed nominal branch
          if(localDistanceToPath(world.paths,x,y)<190)continue; // every road
          let ring=true;
          for(let k=0;k<16&&ring;k++){ // full native safe ring
            const a=k*Math.PI/8,px=x+132*Math.cos(a),py=y+132*Math.sin(a);
            if(!safe(px,py)||!clear(px,py,25))ring=false;
          }
          if(!ring)continue;
          const ux=(ax-x)/off,uy=(ay-y)/off; // radius-25 approach leg→ring
          let approach=true;const n=Math.ceil(off/20);
          for(let j=0;j<=n&&approach;j++){const f=j/n;
            if(!clear(ax+((x+ux*72)-ax)*f,ay+((y+uy*72)-ay)*f,25))approach=false;}
          if(!approach)continue;
          let crowded=false;
          for(const c of world.containers.concat(world.nodes))
            if(Math.hypot(c.x-x,c.y-y)<190+(c.r||0)){crowded=true;break;}
          if(crowded)continue;
          if((p.camps||[]).some(c=>c&&Math.hypot(c.x-x,c.y-y)<600+(c.radius||0)))continue;
          world._addFire('props/campfire-stone-ring',x,y,.46,'campfire',.84,{smoke:true,safeR:132});
          return; // exactly one native rest fire
        }
      }
    }
  }
  // P175 Sablefen Mire — Venomreed Bog: one native wet-pursuit ellipse near
  // the Venomreed Beds resource and sable-camp-0. Fixed legacy shape, no RNG,
  // no other object moves. Fail closed on identity, native collision, approach
  // geometry, authority or tier checks; never duplicate a registration.
  const VENOMREED_BOG_ID = 'sable-venomreed-bog';
  function addVenomreedBog(world, p) {
    if (!p || p.id !== 'sable' || !Array.isArray(world.mudPools)) return;
    if (world.mudPools.some(z => z && z.id === VENOMREED_BOG_ID)) return;
    const at = { x: 13690, y: 12380 };
    const pool = { id: VENOMREED_BOG_ID, x: at.x, y: at.y, rx: 104, ry: 78, rot: 0, cs: 1, sn: 0 };
    const clear = (x, y) => !world.isBlocked(x, y, 22) && !world.campfireAt(x, y, 22);
    if (!clear(at.x, at.y)) return;
    for (let j = 0; j < 16; j++) for (const rr of [0.4, 0.8, 1, 1.22]) {
      if (!clear(at.x + Math.cos(j * Math.PI / 8) * pool.rx * rr, at.y + Math.sin(j * Math.PI / 8) * pool.ry * rr)) return;
    }
    const seg = (ax, ay, bx, by) => {
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 12);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        if (!clear(ax + (bx - ax) * t, ay + (by - ay) * t)) return false;
      }
      return true;
    };
    const south = { x: 13690, y: 12535 }, east = { x: 13845, y: 12380 }, north = { x: 13690, y: 12225 };
    if (!seg(south.x, south.y, north.x, north.y)) return;
    if (!seg(south.x, south.y, east.x, east.y)) return;
    if (!seg(east.x, east.y, north.x, north.y)) return;
    if (localDistanceToPath(world.paths, at.x, at.y) <= 250) return;
    for (const z of world.nodes.concat(world.containers)) {
      if (!Number.isFinite(z.x) || !Number.isFinite(z.y)) continue;
      if (Math.hypot(z.x - at.x, z.y - at.y) <= 165 + (z.r || Math.max(z.w || 0, z.h || 0) / 2)) return;
    }
    for (const z of (RS.ContinentTravelGraph?.travelLinks('sable') || [])) {
      if (Math.hypot(z.x - at.x, z.y - at.y) <= 320) return;
    }
    for (const z of world.zones || []) {
      if (Math.hypot(z.x - at.x, z.y - at.y) <= 320 + (z.radius || z.r || 0)) return;
    }
    const camp = (p.camps || []).find(c => c && c.id === 'sable-camp-0');
    if (!camp || Math.hypot(camp.x - at.x, camp.y - at.y) >= 500) return;
    const resource = (p.places || []).find(q => q && q.id === 'sable-resource');
    if (!resource || Math.hypot(resource.x - at.x, resource.y - at.y) <= 300) return;
    if (!RS.DangerZones?.tierNameAt || RS.DangerZones.tierNameAt(at.x, at.y, world.dangerZones) !== 'hot') return;
    world.mudPools.push(pool);
  }
  function dressScenery(world){
    const p=profileOf(world);if(!p||!RS.ContinentLandmarks?.dress)return [];
    const free=(x,y,r=24)=>x>100&&y>100&&x<world.w-100&&y<world.h-100&&!world.isBlocked(x,y,r);
    const result=RS.ContinentLandmarks.dress(world,p,{free,localDistanceToPath});
    placeVeilEchoes(world);
    addStormSaltLanternRestFire(world);
    addVenomreedBog(world, p);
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
  // Pristine native compile snapshots, captured the moment a reviewed staged
  // physical layout is activated. Staged factories source exclusively from
  // these references, so repeated builds derive from the immutable native
  // 24k compile and can never double-scale an already physical profile.
  const nativeSources = new Map();
  const physicalPair = ['storm', 'frost'];
  // Independent atomic groups. The shipped storm/frost pair keeps its own
  // group; aurora/star publishes together only when both reviewed factories
  // are present and valid. Otherwise each new region stays at its real old
  // 24k native compile with the original logical graph, in any load order.
  const physicalGroups = [physicalPair, ['aurora', 'star']];
  function groupOf(id) { return physicalGroups.find(group => group.includes(id)) || null; }
  function nativeSource(id) {
    const snap = nativeSources.get(id);
    if (snap) return snap;
    const entry = compiledProfiles.get(id);
    return entry ? { profile: entry.profile, region: entry.region, entry } : null;
  }
  function groupActive(group) {
    return group.every(id => {
      const entry = compiledProfiles.get(id);
      return !!entry && nativeSources.has(id) && profiles.get(id) === entry.profile &&
        RS.Regions.list.includes(entry.region);
    });
  }
  function physicalPairActive() { return groupActive(physicalPair); }
  // Per-region guard. Consumers such as the travel graph must ask about the
  // exact region; never reuse the prior pair's global truthiness for a
  // different group.
  function physicalActive(id) {
    const entry = compiledProfiles.get(id);
    return !!entry && nativeSources.has(id) && profiles.get(id) === entry.profile &&
      RS.Regions.list.includes(entry.region);
  }
  // Either factory may register first. Keep both native entries live until
  // both replacements and their original registry slots have been checked.
  function activatePhysical(id, layout) {
    const group = groupOf(id);
    if (!group) return null;
    if (groupActive(group)) return compiledProfiles.get(id).region;
    const factories = RS.PhysicalRegionLayouts;
    if (!group.every(key => typeof factories?.[key] === 'function')) return null;
    const staged = [];
    for (const key of group) {
      const entry = compiledProfiles.get(key);
      if (!entry || profiles.get(key) !== entry.profile) return null;
      const at = RS.Regions.list.indexOf(entry.region);
      if (at < 0) return null;
      let candidate = null;
      try { candidate = key === id && layout !== undefined ? layout : factories[key](); }
      catch (err) { return null; }
      const p = candidate?.profile, r = candidate?.region;
      if (p?.id !== key || r?.id !== key || r.continentProfile !== p || !p.status ||
          p.localBounds?.[0] !== 48000 || p.localBounds[1] !== 32000 ||
          r.physicalBounds?.w !== 48000 || r.physicalBounds.h !== 32000) return null;
      p.status.enabled = true;
      staged.push({ key, at, entry, profile: p, region: r });
    }
    for (const { key, at, entry, profile, region } of staged) {
      nativeSources.set(key, { profile: entry.profile, region: entry.region, entry });
      RS.Regions.list[at] = region;
      profiles.set(key, profile);
      compiledProfiles.set(key, { profile, region, ready: true, validation: entry.validation });
    }
    return compiledProfiles.get(id).region;
  }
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
  // ---------- optional physical watercourse runtime contract ----------
  // Dormant unless a continentProfile explicitly opts in with
  // watercourseRuntimeEnabled === true plus a watercourses array. Every
  // course is validated atomically: one malformed, parallel, undersized,
  // off-center, out-of-bounds or duplicated course rejects the whole layout
  // so a half-valid network can never add invisible barriers. Input
  // descriptors are never mutated; normalized output is fully detached.
  const WC_MIN_WIDTH = 30, WC_MAX_WIDTH = 800, WC_MAX_POINTS = 32;
  const WC_MAX_LENGTH = 2000;
  const WC_ANGLE_EPS = 0.05, WC_CENTER_PAD = 20;
  function wcFinite(v) { return typeof v === 'number' && Number.isFinite(v); }
  function wcNearestOnCourse(points, x, y) {
    let best = Infinity, fx = 0, fy = 0;
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const qx = ax + t * dx, qy = ay + t * dy;
      const d = Math.hypot(x - qx, y - qy);
      if (d < best) {
        best = d;
        const inv = 1 / (Math.sqrt(l2) || 1);
        fx = dx * inv; fy = dy * inv;
      }
    }
    return { dist: best, fx, fy };
  }
  function normalizeWatercourse(c, bw, bh, R, bridgeIds) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
    if (typeof c.id !== 'string' || !c.id) return null;
    if (!Array.isArray(c.points) || c.points.length < 2 || c.points.length > WC_MAX_POINTS) return null;
    const points = [];
    for (const p of c.points) {
      if (!Array.isArray(p) || p.length < 2 || !wcFinite(p[0]) || !wcFinite(p[1])) return null;
      if (p[0] < 0 || p[0] > bw || p[1] < 0 || p[1] > bh) return null;
      if (points.some(([x, y]) => x === p[0] && y === p[1])) return null;
      points.push([p[0], p[1]]);
    }
    if (!wcFinite(c.width) || c.width < WC_MIN_WIDTH || c.width > WC_MAX_WIDTH) return null;
    if (!Array.isArray(c.bridges) || !c.bridges.length) return null;
    const bridges = [];
    for (const b of c.bridges) {
      if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
      if (typeof b.id !== 'string' || !b.id || bridgeIds.has(b.id)) return null;
      bridgeIds.add(b.id);
      if (!wcFinite(b.x) || !wcFinite(b.y) || !wcFinite(b.length) || !wcFinite(b.width) || !wcFinite(b.angle)) return null;
      if (b.x < 0 || b.x > bw || b.y < 0 || b.y > bh) return null;
      // Deck must carry an actor across the channel with landing room on
      // both banks, and be wide enough for a real body plus margin.
      if (b.length < c.width + 120 || b.length > WC_MAX_LENGTH ||
          b.width < Math.max(60, 2 * R) || b.width > 400) return null;
      const cos = Math.cos(b.angle), sin = Math.sin(b.angle);
      // Project the rotated rectangle onto both axes to bound all four corners.
      const ex = (Math.abs(cos) * b.length + Math.abs(sin) * b.width) / 2;
      const ey = (Math.abs(sin) * b.length + Math.abs(cos) * b.width) / 2;
      if (b.x < ex || b.x > bw - ex || b.y < ey || b.y > bh - ey) return null;
      // A lawful crossing runs across the local flow, never along it.
      const near = wcNearestOnCourse(points, b.x, b.y);
      if (near.dist > c.width / 2 + WC_CENTER_PAD) return null;
      const axisDotFlow = Math.abs(cos * near.fx + sin * near.fy);
      if (axisDotFlow > WC_ANGLE_EPS) return null;
      // At the last fully supported center on either end, the whole body
      // must already be on dry land. Check every segment, including bends.
      const margin = (RS.World?.PLAY_MARGIN ?? 44) + R;
      for (const sign of [-1, 1]) {
        const u = sign * (b.length / 2 - R);
        const x = b.x + u * cos, y = b.y + u * sin;
        if (x < margin || x > bw - margin || y < margin || y > bh - margin ||
            localDistanceToPath([points], x, y) < c.width / 2 + R) return null;
      }
      bridges.push({ id: b.id, x: b.x, y: b.y, length: b.length, width: b.width, angle: b.angle });
    }
    return {
      id: c.id,
      name: typeof c.name === 'string' ? c.name : '',
      width: c.width,
      points,
      bridges,
    };
  }
  function watercourseLayout(continentProfile, bounds) {
    if (!continentProfile || continentProfile.watercourseRuntimeEnabled !== true) return [];
    const raw = Array.isArray(continentProfile.watercourses) ? continentProfile.watercourses : [];
    if (!raw.length) return [];
    const local = continentProfile.localBounds;
    if (!Array.isArray(local) || local[0] !== 48000 || local[1] !== 32000) return [];
    const [bw, bh] = local;
    if (bounds !== undefined && (bounds?.w !== bw || bounds?.h !== bh)) return [];
    // Reserve clearance for a radius-25 body even with a smaller base player.
    const R = Math.max(25, RS.CFG?.player?.radius || 0);
    const out = [], seen = new Set(), bridgeIds = new Set();
    for (const c of raw) {
      const n = normalizeWatercourse(c, bw, bh, R, bridgeIds);
      if (!n || seen.has(n.id)) return [];
      seen.add(n.id);
      out.push(n);
    }
    // A deck only exempts its own channel in World.isBlocked. Another
    // channel cutting the crossing or either approach would strand the player.
    for (const owner of out) for (const b of owner.bridges) {
      const dx = Math.cos(b.angle) * (b.length / 2 + R);
      const dy = Math.sin(b.angle) * (b.length / 2 + R);
      for (const other of out) {
        if (other === owner) continue;
        const reach = other.width / 2 + R;
        for (let i = 1; i < other.points.length; i++) {
          if (RS.World.segSegDist2(b.x - dx, b.y - dy, b.x + dx, b.y + dy,
              ...other.points[i - 1], ...other.points[i]) < reach * reach) return [];
        }
      }
    }
    return out;
  }
  // ---- Opt-in transit-only route choices (authored request -> resolved path) ----
  // Physical profiles may carry transitRoutes descriptors. The world builder
  // calls this resolver once after dressScenery (every seeded prop, node and
  // container is real) and before spawn fixing / shadow / minimap. Resolution
  // is deterministic (no RNG) and strictly fail-closed: an invalid or foreign
  // descriptor, a blocked corridor, a probe overrun or a route that is not
  // genuinely faster AND riskier than the sheltered road all yield null, and
  // the world keeps its original authored paths untouched. Nothing is removed
  // or moved; a successful resolve only appends one path and one record.
  const TRANSIT_MAX_POINTS = 40;
  const TRANSIT_PROBE_CAP = 19000; // resolver-only cap inside the 20k budget
  const TRANSIT_CORRIDOR = 325;    // u from the nominal line (330.1 authority)
  const TRANSIT_BODY = 75;         // clearance body used while resolving
  const TRANSIT_WALK = 252;        // authored travel speed, u/s

  const trSame = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === 2 && b.length === 2 && a[0] === b[0] && a[1] === b[1];
  const trPoint = v => Array.isArray(v) && v.length === 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]);
  const trPath = v => Array.isArray(v) && v.length >= 2 && Array.from(v).every(trPoint);

  function transitAnchor(items, id) {
    if (!Array.isArray(items) || typeof id !== 'string' || !id) return null;
    const matches = items.filter(item => item && item.id === id);
    return matches.length === 1 ? [matches[0].x, matches[0].y] : null;
  }

  // The approach and sheltered leg may cross road boundaries or run in
  // reverse. Every consecutive pair must already be a real road segment.
  function transitFollowsRoads(paths, points) {
    if (!Array.isArray(paths)) return false;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (!paths.some(road => Array.isArray(road) && road.some((p, j) =>
        trSame(p, a) && (trSame(road[j - 1], b) || trSame(road[j + 1], b))))) return false;
    }
    return true;
  }

  function validateTransitDescriptor(d, world) {
    const profile = world.continentProfile;
    if (!d || typeof d !== 'object' || typeof d.id !== 'string' || !d.id) return null;
    if (!trPoint(d.junction) || !trPath(d.nominalPoints) || !trPath(d.shelteredPoints)) return null;
    const lb = profile.localBounds;
    if (!Array.isArray(lb) || lb.length !== 2) return null;
    const inside = q => q[0] >= 0 && q[1] >= 0 && q[0] <= lb[0] && q[1] <= lb[1];
    if (![d.junction].concat(d.nominalPoints, d.shelteredPoints).every(inside)) return null;
    const sheltered = d.shelteredPoints, nominal = d.nominalPoints;
    if (!trSame(nominal[0], d.junction) || !trSame(sheltered[0], d.junction)) return null;
    const end = nominal[nominal.length - 1];
    if (!trSame(end, sheltered[sheltered.length - 1])) return null;
    const start = transitAnchor(profile.landmarks, d.fromLandmarkId);
    if (!trSame(start, transitAnchor(profile.places, d.fromLandmarkId))) return null;
    if (!trSame(end, transitAnchor(profile.places, d.destinationPlaceId))) return null;
    if (!trPoint(start) || !trSame(start, transitAnchor(world.landmarks, d.fromLandmarkId))) return null;
    const approach = [start, ...sheltered];
    // Backtracking would inflate the sheltered time comparison.
    if (new Set(approach.map(p => p.join(','))).size !== approach.length) return null;
    for (const source of [profile, world]) {
      if (!trSame(end, transitAnchor(source.zones, d.destinationPlaceId))) return null;
      if (!transitFollowsRoads(source.paths, approach)) return null;
    }
    return d;
  }

  // Same measurement authority the world/UI use: DangerZones territory at
  // <=20u subsegment starts, sampleHeight gradient over subsegment ends.
  function transitMeasure(profile, pts) {
    const by = { safe: 0, mid: 0, hot: 0 };
    let len = 0, grade = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.ceil(d / 20);
      if (!Number.isFinite(d) || n < 1) return null;
      len += d;
      for (let k = 0; k < n; k++) {
        const u0 = k / n, u1 = (k + 1) / n;
        const x = a[0] + (b[0] - a[0]) * u0, y = a[1] + (b[1] - a[1]) * u0;
        const nx = a[0] + (b[0] - a[0]) * u1, ny = a[1] + (b[1] - a[1]) * u1;
        const res = RS.DangerZones.resolve(x, y, profile.dangerZones);
        by[res.name] += d / n;
        grade = Math.max(grade, Math.abs(sampleHeight(nx, ny, profile) - sampleHeight(x, y, profile)) / (d / n));
      }
    }
    return { len, by, grade };
  }

  // Corridor DP over stations along the nominal line: bounded lateral offsets,
  // edge-checked legality (clearance body 75, protected-node margins, corridor
  // window), shortest-length chain; endpoints pinned to the authored junction
  // and exit. Deterministic; no RNG anywhere in the resolver.
  function transitChain(profile, d, nominal, protectedItems, probe) {
    const blocked = (x, y) => probe(x, y, TRANSIT_BODY);
    const legal = (x, y) => {
      if (localDistanceToPath([nominal], x, y) > TRANSIT_CORRIDOR) return false;
      if (blocked(x, y)) return false;
      for (const q of protectedItems) {
        const dx = q.x - x, dy = q.y - y, rr = 49 + q.r + 2;
        if (dx * dx + dy * dy < rr * rr) return false;
      }
      return true;
    };
    let L = 0;
    for (let i = 1; i < nominal.length; i++) L += Math.hypot(nominal[i][0] - nominal[i - 1][0], nominal[i][1] - nominal[i - 1][1]);
    if (!Number.isFinite(L) || L < 100) return null;
    const STEP = 260, offs = [0, -260, -130, 130, 260];
    const at = t => {
      let rem = t;
      for (let i = 1; i < nominal.length; i++) {
        const a = nominal[i - 1], b = nominal[i];
        const sl = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (rem <= sl || i === nominal.length - 1) {
          const u = sl ? Math.min(1, rem / sl) : 0;
          const tx = (b[0] - a[0]) / (sl || 1), ty = (b[1] - a[1]) / (sl || 1);
          return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, tx, ty };
        }
        rem -= sl;
      }
      return null;
    };
    const ts = [];
    for (let t = 0; t <= L + 1e-6; t += STEP) ts.push(Math.min(t, L));
    if (ts[ts.length - 1] !== L) ts.push(L);
    const st = ts.map((t, i) => {
      if (i === 0 || i === ts.length - 1) { const p = at(t); return [{ x: p.x, y: p.y }]; }
      const base = at(t), out = [];
      for (const o of offs) {
        const x = base.x - base.ty * o, y = base.y + base.tx * o;
        if (legal(x, y)) out.push({ x, y });
      }
      return out;
    });
    if (st[0].length !== 1 || st[st.length - 1].length !== 1) return null;
    const segOk = (a, b) => {
      const dlen = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.ceil(dlen / 20);
      for (let k = 1; k <= n; k++) {
        const u = k / n;
        if (!legal(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u)) return false;
      }
      return true;
    };
    const dist = st.map(s => s.map(() => Infinity)), prev = st.map(s => s.map(() => -1));
    dist[0][0] = 0;
    for (let i = 1; i < st.length; i++) {
      for (let j = 0; j < st[i].length; j++) {
        for (let k = 0; k < st[i - 1].length; k++) {
          if (dist[i - 1][k] === Infinity) continue;
          const a = st[i - 1][k], b = st[i][j];
          if (!segOk(a, b)) continue;
          const alt = dist[i - 1][k] + Math.hypot(b.x - a.x, b.y - a.y);
          if (alt < dist[i][j]) { dist[i][j] = alt; prev[i][j] = k; }
        }
      }
    }
    const last = st.length - 1;
    let bi = -1;
    for (let j = 0; j < st[last].length; j++) if (bi < 0 || dist[last][j] < dist[last][bi]) bi = j;
    if (bi < 0 || !Number.isFinite(dist[last][bi])) return null;
    const chain = [];
    let j = bi;
    for (let i = last; i >= 0; i--) { chain.unshift(st[i][j]); j = prev[i][j]; }
    return chain.map(q => [q.x, q.y]);
  }

  // Final authority sweep on the decimated record before it is published:
  // 10u fine scan, 25u wide scan (clearance 75), protected margins, exact
  // endpoints, then the truth gate (faster AND riskier than the sheltered
  // road, corridor/grade/length windows). Anything short yields null.
  function transitVerify(profile, d, nominal, sheltered, exposed, protectedItems, probe) {
    if (!Array.isArray(exposed) || exposed.length < 2 || exposed.length > TRANSIT_MAX_POINTS) return null;
    if (!trSame(exposed[0], nominal[0]) || !trSame(exposed[exposed.length - 1], nominal[nominal.length - 1])) return null;
    for (let i = 1; i < exposed.length; i++) {
      const p = exposed[i - 1], q = exposed[i];
      const dlen = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = Math.ceil(dlen / 10);
      for (let k = 0; k <= n; k++) {
        const u = n ? k / n : 0;
        const x = p[0] + (q[0] - p[0]) * u, y = p[1] + (q[1] - p[1]) * u;
        if (probe(x, y, 25)) return null;
        if (localDistanceToPath([nominal], x, y) > 330.1) return null;
        for (const it of protectedItems) {
          const dx = it.x - x, dy = it.y - y, rr = 49 + it.r;
          if (dx * dx + dy * dy < rr * rr) return null;
        }
      }
      const m = Math.ceil(dlen / 25);
      for (let k = 0; k <= m; k++) {
        const u = k / m;
        if (probe(p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, TRANSIT_BODY)) return null;
      }
    }
    const em = transitMeasure(profile, exposed), sm = transitMeasure(profile, sheltered);
    if (!em || !sm || !Number.isFinite(em.len) || !Number.isFinite(sm.len) || sm.len <= 0) return null;
    if (em.by.hot > 0 || em.grade > 0.15) return null;
    if (em.len > sm.len * 0.94) return null;
    if (em.len / TRANSIT_WALK > sm.len / TRANSIT_WALK - 2.5) return null;
    if (em.by.mid < em.len * 0.75) return null;
    if (em.by.safe >= sm.by.safe * 0.4) return null;
    return { exposed, em, sm };
  }

  function resolveTransitRoutes(world) {
    if (!world || !world.continentProfile) return null;
    const profile = world.continentProfile;
    const list = profile.transitRoutes;
    if (!Array.isArray(list) || list.length !== 1) return null;
    const d = validateTransitDescriptor(list[0], world);
    if (!d) return null;
    const nominal = d.nominalPoints.map(q => [q[0], q[1]]);
    const sheltered = d.shelteredPoints.map(q => [q[0], q[1]]);
    const protectedItems = [];
    for (const n of (world.nodes || [])) protectedItems.push({ x: n.x, y: n.y, r: Number.isFinite(n.r) ? n.r : 20 });
    for (const c of (world.containers || [])) protectedItems.push({ x: c.x, y: c.y, r: Number.isFinite(c.r) ? c.r : 20 });
    const probes = { n: 0 };
    const probe = (x, y, r) => { probes.n++; return world.isBlocked(x, y, r); };
    const chain = transitChain(profile, d, nominal, protectedItems, probe);
    if (!chain || probes.n > TRANSIT_PROBE_CAP) return null;
    // Reduce to <=40 points by dropping only the straightest interior
    // station at a time, keeping the resolved polyline as close as possible
    // to the edge-validated chain; exact endpoints are preserved.
    let out = chain;
    while (out.length > TRANSIT_MAX_POINTS) {
      let bi = 1, bd = Infinity;
      for (let i = 1; i < out.length - 1; i++) {
        const a = out[i - 1], b = out[i], c = out[i + 1];
        const dv = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1);
        if (dv < bd) { bd = dv; bi = i; }
      }
      out.splice(bi, 1);
    }
    const verified = transitVerify(profile, d, nominal, sheltered, out, protectedItems, probe);
    if (!verified || probes.n > TRANSIT_PROBE_CAP) return null;
    const { exposed, em, sm } = verified;
    const record = {
      id: d.id,
      name: typeof d.name === 'string' ? d.name : 'Transit fork',
      fromLandmarkId: d.fromLandmarkId,
      junction: [d.junction[0], d.junction[1]],
      destinationPlaceId: d.destinationPlaceId,
      sheltered: { points: sheltered.map(q => [q[0], q[1]]), length: sm.len, riskDistance: { safe: sm.by.safe, mid: sm.by.mid, hot: sm.by.hot } },
      exposed: { points: exposed.map(q => [q[0], q[1]]), length: em.len, riskDistance: { safe: em.by.safe, mid: em.by.mid, hot: em.by.hot } },
      travelSecondsSaved: Math.max(0, (sm.len - em.len) / TRANSIT_WALK)
    };
    return { record, points: record.exposed.points };
  }
  RS.ContinentRuntime={combatLevel,gate,getProfile,profileOf,regionId,localDistanceToPath,sampleHeight,buildProps,dressScenery,minimap,watercourseLayout,registerProfile,registerPilot,activatePhysical,physicalPairActive,physicalActive,physicalGroupActive:groupActive,nativeSource,resolveTransitRoutes};
  // All expansion templates have native constructor/combat/dungeon and
  // extraction persistence acceptance. Unique named boss mechanics and
  // campaign raids remain separate, unimplemented design content.
  for(const id of registry().regionIds())if(id!=='haven')registerProfile(id,{activate:true});
})();
