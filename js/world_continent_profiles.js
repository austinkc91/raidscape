// Source-grounded regional content compiler. Pure: never registers or unlocks
// a region. The runtime must prove generation/collision/native encounters before
// installing a compiled profile. Existing Haven remains untouched.
(function(){
  'use strict';
  const RS=window.RS=window.RS||{};
  const recipes={
    storm:['#647b78','#c3b797','#9fb9c5',42,37,1200,560, .52,'pine-2 dead','cliff-outcrop','landmark-lighthouse','town-inn-fish',3, 'Windward ridge patrols'],
    frost:['#859a9f','#d9e3e4','#c9e7ff',76,61,1550,700,.46,'pine-2-snow pine-2-snow','cliff-outcrop-ice','lookout-ruin','town-smithy',4,'Snow pass sentinels'],
    aurora:['#475f72','#b4c3c8','#85e4da',60,47,1800,620,.39,'pine-2 magic','rocks-mossy-boulders','wizard-tower','town-chapel',4,'Northern crystal patrols'],
    star:['#39475a','#949aaa','#b9a2e6',91,73,1600,800,.24,'dead magic','cliff-outcrop','wild-obelisk','town-chapel',5,'Astral crag guardians'],
    verdant:['#315d3e','#b7ad76','#83c898',30,22,1700,880,.74,'oak pine-2','rocks-mossy-boulders','tree-verdant-crown','town-inn-saw',3,'Old-growth woodland patrols'],
    ash:['#61443f','#b08262','#eeaa76',68,55,1800,720,.25,'dead','cliff-outcrop','ruin-arch','town-smithy',5,'Volcanic mesa sentinels'],
    emerald:['#235c3a','#8ba774','#91d8a0',48,33,1450,540,.82,'oak willow yew','rocks-mossy-boulders','ruin-arch','town-inn-saw',4,'Canopy ambush patrols'],
    sable:['#394e3a','#a19b6f','#a7c383',13,9,2300,1000,.63,'willow dead','fallen-log','wild-obelisk','stilt-hut',4,'Mire causeway patrols'],
    sun:['#99744f','#dbb881','#ffce83',38,30,2400,1200,.12,'dead','cliff-outcrop','ruin-arch','town-stall-goods',4,'Sandstone ruin sentinels'],
    dread:['#41434b','#a2a099','#c3a8d5',34,28,2000,850,.38,'dead yew','rocks-mossy-boulders','lookout-ruin','town-chapel',5,'Haunted moor patrols'],
    tide:['#718873','#d2c79c','#86dce0',15,12,2100,1100,.25,'willow oak','rocks-mossy-boulders','landmark-lighthouse','town-inn-fish',3,'Shore and reef patrols'],
    obs:['#43383b','#a17b6c','#f3a379',93,70,1500,680,.15,'dead','cliff-outcrop','ruin-arch','town-smithy',5,'Caldera approach sentinels'],
    abyss:['#373348','#9b8ba6','#c8a4fd',100,75,1800,780,.15,'dead magic','cliff-outcrop','wild-obelisk','town-chapel',5,'Rift approach guardians']
  };
  const copy=o=>JSON.parse(JSON.stringify(o));
  // Attempt 2 — Verdant Marches physical pilot. The only region that opts
  // into the 48000x32000 native world (world.js resolvePhysicalBounds). The
  // normalized 24000x16000 continent atlas footprint, place IDs and route
  // IDs 61-68 are preserved; only this region's physical content compiler
  // doubles scale. Every other region keeps the exact previous output.
  const PILOT_W=48000,PILOT_H=32000;
  // Additional authored physical roads (beyond the eight preserved circuit
  // routes): five gate approaches ending exactly on the authored gate
  // anchors plus two Greenwarden supply roads. >=15 physical paths total.
  const PILOT_EXTRA_PATHS=[
    [[13700,5200],[14300,4600],[15400,3900],[16200,1900],[17172,400]],   // east of Moonfern mouth -> route-2 gate
    [[20200,11800],[26400,8600],[31600,5200],[36200,2600],[40196,400]],   // Greenwarden crossroad -> east of Rootbound -> route-4 gate
    [[36706,17302],[42000,20500],[45800,23200],[47600,25500]], // Brambleheart -> route-11 gate
    [[17180,23976],[16800,27200],[16200,29600],[15784,31600]], // Oakwatch -> route-12 gate
    [[27828,24218],[29200,27000],[30400,29400],[31128,31600]], // Elderwood -> route-13 gate
    [[24000,16000],[25600,19800],[27828,24218]],            // Greenwarden -> Elderwood Grove
    [[24000,16000],[20200,11800],[16600,8600],[14300,6500],[13700,5200]] // Greenwarden -> east of Moonfern mouth
  ];
  // Roadmap #4 — Verdant woodland ridge and Rootbound hollow. The native
  // 48k pilot authors two bounded local physical landforms at its named
  // anchors: a woodland ridge beside The Verdant Crown and the Rootbound
  // hollow below Rootbound Sanctum. Relief is analytic, compactly supported
  // (exactly zero outside each ellipse) and physical-only: ground height and
  // visuals, never collision, navigation or rewards. Malformed entries are
  // inert. Only the doubled native pilot consumes landforms, so the 24k
  // atlas fallback and every other region stay bit-identical.
  const LANDFORM_KINDS={ridge:1,basin:-1,plateau:1};
  // Approved bounded schema: rx/ry>=1000, |height|<=100, strictly positive
  // ridge/plateau and strictly negative basin, physical in-bounds center, at
  // most six valid descriptors (an excessive list is rejected whole, inert).
  const LANDFORM_MIN_RADIUS=1000,LANDFORM_MAX_HEIGHT=100,LANDFORM_MAX_COUNT=6;
  const VERDANT_LANDFORMS=[
    {kind:'ridge',cx:7330,cy:14656,rx:2250,ry:1650,rotation:.48,height:65},  // Verdant woodland ridge
    {kind:'basin',cx:25000,cy:5150,rx:1900,ry:1500,rotation:-.25,height:-40} // Rootbound hollow
  ];
  function landformRelief(landforms,x,y,w,h){
    if(!Array.isArray(landforms))return 0;
    if(!Number.isFinite(w)||!Number.isFinite(h))return 0;
    const valid=[];
    for(const f of landforms){
      if(!f||!Object.prototype.hasOwnProperty.call(LANDFORM_KINDS,f.kind))continue;
      const cx=f.cx,cy=f.cy,rx=f.rx,ry=f.ry,rot=f.rotation,height=f.height;
      if(![cx,cy,rx,ry,rot,height].every(Number.isFinite))continue;
      if(rx<LANDFORM_MIN_RADIUS||ry<LANDFORM_MIN_RADIUS)continue;
      if(!(Math.abs(height)<=LANDFORM_MAX_HEIGHT))continue;
      if(LANDFORM_KINDS[f.kind]>0?height<=0:height>=0)continue;
      if(!(cx>=0&&cx<w&&cy>=0&&cy<h))continue;
      valid.push(f);
    }
    if(valid.length>LANDFORM_MAX_COUNT)return 0;
    let sum=0;
    for(const f of valid){
      const cx=f.cx,cy=f.cy,rx=f.rx,ry=f.ry,rot=f.rotation,height=f.height;
      const c=Math.cos(rot),s=Math.sin(rot),dx=x-cx,dy=y-cy;
      const u=(dx*c+dy*s)/rx,v=(-dx*s+dy*c)/ry,q=1-(u*u+v*v);
      if(q<=0)continue;
      // Ridge/basin keep the exact shipped compact q^2 curve. Plateau uses a
      // broad flat crest (t=1-s^2 stays >=85% of center height halfway
      // through the ellipse) with a smooth C1 shoulder that reaches exactly
      // zero at the support edge: no abrupt walls, bounded amplitude.
      if(f.kind==='plateau'){const s=1-q,t=1-s*s;sum+=height*t*t;}
      else sum+=height*q*q;
    }
    return sum;
  }
  function distanceToPath(paths,x,y){
    let d=Infinity;
    for(const pts of paths)for(let i=1;i<pts.length;i++){
      let [ax,ay]=pts[i-1],[bx,by]=pts[i],dx=bx-ax,dy=by-ay;
      const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
      d=Math.min(d,Math.hypot(x-ax-t*dx,y-ay-t*dy));
    }return d;
  }
  function compile(id){
    if(!Object.prototype.hasOwnProperty.call(recipes,id)) return null;
    const D=RS.ContinentData,P=RS.ContinentProgression,r=D&&D.getRegion(id),base=RS.Regions&&RS.Regions.get('isle');
    if(!r||!P||!base)return null;
    const e=P.encounterDefs(id),loot=P.lootPool(id),access=P.extractionAccess(id),b=RS.Biomes.get(r.biomeTemplate);
    if(!e||!loot||!access.ok||!b||b.id!==r.biomeTemplate)return null;
    const [ground,road,accent,elev,amp,wave,detail,density,treeNames,rock,mark,inn,count,patrol]=recipes[id];
    const pilot=id==='verdant';
    const [aw,ah]=r.localBounds,w=pilot?PILOT_W:aw,h=pilot?PILOT_H:ah;
    // Physical pilot: dungeon anchors and the boss lair must sit on the
    // doubled physical ground too, so native entrance portals, cave-entrance
    // props and approach paths line up with the authored place anchors.
    // Copy before scaling: encounter defs are shared across all regions.
    const dungeons=pilot?e.dungeons.map(d=>({...d,x:d.x*2,y:d.y*2})):e.dungeons;
    const bossLair=pilot?{...e.bossLair,x:e.bossLair.x*2,y:e.bossLair.y*2}:e.bossLair;
    const places=copy(r.places),pos=role=>places.find(p=>p.role===role);
    if(pilot)for(const p of places){p.x*=2;p.y*=2;p.localX=p.x;p.localY=p.y;}
    const town=pos('town'),spawn=pos('spawn'),resource=pos('resource'),landmark=pos('landmark'),boss=pos('boss');
    const zones=access.zones.map(z=>({...z,...(pilot?{x:z.x*2,y:z.y*2}:{})}));
    const paths=r.routes.map(p=>copy(p.points));
    if(pilot){
      for(const line of paths)for(const q of line){q[0]*=2;q[1]*=2;}
      for(const line of PILOT_EXTRA_PATHS)paths.push(line.map(q=>q.slice()));
    }
    const inside=p=>Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[0]>=0&&p[0]<w&&p[1]>=0&&p[1]<h;
    if(!paths.length||paths.some(p=>p.length<2||p.some(q=>!inside(q))))return null;
    // Preserve every authored vertex; only add short spurs where an entrance
    // or secondary exit is off-road. Never claim these prove native traversal.
    const authoredCount=paths.length,spurs=[];
    for(const p of [...places,...zones]){
      if(distanceToPath(paths,p.x,p.y)<40)continue;
      let nearest=null,best=Infinity;
      for(const line of paths.slice(0,authoredCount))for(const q of line){
        let dist=Math.hypot(q[0]-p.x,q[1]-p.y);
        if(dist<best){best=dist;nearest=q;}
      }
      const spur=[nearest.slice(),[p.x,p.y]]; paths.push(spur);spurs.push(p.id);
    }
    const dangerZones=[{id:id+'-approach',name:spawn.name,x:spawn.x,y:spawn.y,radius:1450,tier:'safe'},
      {id:id+'-gather',name:resource.name,x:resource.x,y:resource.y,radius:1900,tier:'mid'},
      {id:boss.id,name:boss.name,x:boss.x,y:boss.y,radius:1550,tier:'hot'}];
    // Native camp rosters attached to distinct, authored objectives, leaving
    // the POI footprint and existing road center clear for arrival.
    const anchors=[resource,landmark,...dungeons,boss];
    const camps=[];
    for(let i=0;i<count;i++){
      const p=anchors[i%anchors.length],tier=i===0?'mid':i===1?'safe':'hot';
      for(let k=0;k<12;k++){
        const angle=(i*.71+k*Math.PI/6+id.length*.41),rad=p.role==='boss'?930:620;
        const x=Math.round(p.x+rad*Math.cos(angle)),y=Math.round(p.y+rad*Math.sin(angle));
        if(!inside([x,y])||distanceToPath(paths,x,y)<350||places.some(q=>Math.hypot(q.x-x,q.y-y)<430)||camps.some(q=>Math.hypot(q.x-x,q.y-y)<440))continue;
        camps.push({id:id+'-camp-'+i,name:p.name+' · '+patrol,kind:'camp',x,y,radius:170,tier,roster:copy(e.campRosters[tier])});break;
      }
    }
    if(camps.length!==count)return null;
    const theme=copy(b.theme||{});
    Object.assign(theme,{grassFallback:ground,dirtFallback:road,patchDark:ground,patchLight:accent,labelColor:accent});
    const biome=Object.assign(copy(b),{id:id+(id==='verdant'?'-woodland':'-terrain'),legacyBiomeId:r.biomeTemplate,name:r.name,short:r.name,harvest:P.resourceFor(id),tier:r.minLevel>=60?4:r.minLevel>=35?3:2,
      label:[town.x,town.y],labelColor:accent,poly:[[0,0],[w,0],[w,h],[0,h]],theme,campRosters:copy(e.campRosters)});
    const treeKinds=treeNames.split(' ').map(k=>({key:'props/tree-'+k,r:k==='oak'?32:20,w:1,minS:.42,maxS:.66,tint:accent,tintAlpha:.12}));
    const townProps=[
      ['props/town-guardhouse',-240,-180,.8,82],
      ['props/village-hut-'+(id==='verdant'||id==='emerald'?'thatch':'slate'),240,-180,.85,85],
      ['props/'+inn,240,180,.8,90],
      ['props/town-stall-'+(id==='storm'||id==='tide'?'fish':'goods'),-180,180,.7,45],
      ['props/town-well',0,-100,.75,30]
    ].map(([key,dx,dy,scale,radius])=>({key,dx,dy,scale,radius}));
    // Native pilot hub streets: an octagonal market loop plus cardinal plaza
    // access appended AFTER every preserved route/spur, so the first sixteen
    // path geometries and all authored topology stay byte-identical. The ring
    // and the Greenwarden supply road share their east/west axis by design.
    let hubServices, localScenicRoutes;
    if(pilot){
      const tx=town.x,ty=town.y;
      paths.push([
        [tx-900,ty-400],[tx-650,ty-730],[tx-250,ty-850],[tx,ty-850],[tx+250,ty-850],[tx+650,ty-730],
        [tx+900,ty-400],[tx+1000,ty],[tx+900,ty+400],[tx+650,ty+730],[tx+250,ty+850],[tx,ty+850],
        [tx-250,ty+850],[tx-650,ty+730],[tx-900,ty+400],[tx-1000,ty],[tx-900,ty-400]
      ]);                                                       // octagonal market loop
      paths.push([[tx,ty-850],[tx,ty-400],[tx,ty],[tx,ty+400],[tx,ty+850]]);   // north-south plaza access
      paths.push([[tx-1000,ty],[tx,ty],[tx+1000,ty]]);         // east-west plaza access
      hubServices=[
        {id:'verdant:quest',role:'quest',name:'Greenwarden Lorekeeper',regionId:'verdant',x:tx-400,y:ty-120,approach:{x:tx-400,y:ty-65}},
        {id:'verdant:provision',role:'provision',name:'Greenwarden Quartermaster',regionId:'verdant',x:tx+420,y:ty+120,approach:{x:tx+420,y:ty+65}},
        {id:'verdant:relay',role:'relay',name:'Greenwarden Trail Guide',regionId:'verdant',x:tx,y:ty+430,approach:{x:tx,y:ty+370}}
      ];
      // Verdant Crown ridge pilgrimage trail: appended last, after every
      // preserved route, spur and camp test. A winding mountain lane linking
      // two real named route anchors (10392,16506) and (10554,12284) over the
      // ridge viewpoint (7330,14656). Pure traversal/scenery: this lane
      // authors no unlock, no reward and no collider of its own.
      const ridgeTrail=[[10392,16506],[8550,16600],[7350,15900],[6500,15000],
        [7330,14656],[7600,13700],[9000,13250],[10554,12284]];
      paths.push(ridgeTrail);
      localScenicRoutes=[{
        id:'verdant-crown-ridge-pilgrimage',
        fromAnchor:[10392,16506],toAnchor:[10554,12284],viaViewpoint:[7330,14656],
        name:'Verdant Crown Ridge Pilgrimage',
        points:ridgeTrail.map(q=>[q[0],q[1]])
      }];
      // Authored hub square: civic buildings, market stalls, wayfinding and
      // two planted canopy trees on explicit quarter-turn facings. Radii are
      // conservative covers of the canonical visible footprints and every
      // pair is separated beyond its combined collision envelope; the plaza
      // core, both cardinal streets and every service approach stay clear.
      // Relocate the five inherited hub props onto the civic plan with
      // conservative footprint-cover radii; other regions keep the legacy
      // generic square untouched.
      townProps[0].dx=-200;townProps[0].dy=-620;townProps[0].radius=156;townProps[0].rot=Math.PI/2;
      townProps[1].dx=430;townProps[1].dy=-430;townProps[1].radius=175;townProps[1].rot=Math.PI;
      townProps[2].dx=430;townProps[2].dy=430;townProps[2].radius=174;townProps[2].rot=0;
      townProps[3].dx=240;townProps[3].dy=280;townProps[3].radius=58;townProps[3].rot=0;
      townProps[4].dx=-260;townProps[4].dy=320;townProps[4].radius=41;townProps[4].rot=0;
      townProps.push(
        {key:'props/town-stall-produce',dx:-180,dy:-360,scale:.7,radius:58,rot:Math.PI/2},
        {key:'props/town-stall-cloth',dx:-640,dy:420,scale:.7,radius:58,rot:Math.PI},
        {key:'props/town-lamppost',dx:-120,dy:-300,scale:1.1,radius:12,rot:0},
        {key:'props/town-lamppost',dx:180,dy:-300,scale:1.1,radius:12,rot:Math.PI/2},
        {key:'props/town-lamppost',dx:-160,dy:160,scale:1.1,radius:12,rot:Math.PI},
        {key:'props/town-bench',dx:-300,dy:120,scale:1,radius:49,rot:Math.PI/2},
        {key:'props/town-bench',dx:300,dy:120,scale:1,radius:49,rot:3*Math.PI/2},
        {key:'props/signpost',dx:150,dy:-150,scale:1,radius:15,rot:0},
        {key:'props/roadside-stables',dx:640,dy:-180,scale:.8,radius:119,rot:Math.PI/2},
        {key:'props/town-sawmill',dx:-750,dy:-300,scale:.8,radius:128,rot:0},
        {key:'props/library-hall',dx:-430,dy:430,scale:.85,radius:121,rot:Math.PI/2},
        {key:'props/tree-oak',dx:-620,dy:-160,scale:1,radius:34,rot:0},
        {key:'props/tree-pine-2',dx:640,dy:300,scale:1,radius:22,rot:0},
        // Gate-market stall: its body stands exactly one radius south of the
        // east-gate brazier, so the brazier's own placement check finds the
        // ground taken and the gate road keeps its full walking width.
        {key:'props/town-stall-goods',dx:1158,dy:83,scale:.7,radius:58,rot:Math.PI}
      );
    }
    const profile={id,places,town,spawn,resource,zones,paths,camps,dangerZones,biome,localBounds:[w,h],
      authoredRouteIds:r.routes.map(p=>p.id),authoredRouteCount:authoredCount,additionalSpurs:spurs,
      landmarks:[{id:landmark.id,name:landmark.name,x:landmark.x,y:landmark.y,kind:'shrine',clearR:230,glow:accent}],
      dungeons,bossLairs:[bossLair],terrain:{feature:r.terrainFeature,base:elev,amplitude:amp,wavelength:wave,detail,phase:Object.keys(recipes).indexOf(id)*.79,
        ...(pilot?{landforms:copy(VERDANT_LANDFORMS)}:{})},
      visual:{ground,road,accent,treeDensity:density,treeKinds,rockKey:'props/'+rock,landmarkKey:'props/'+mark,townProps,
        ...(pilot?{townClearance:1400}:{})},
      ...(pilot?{hubServices,localScenicRoutes}:{}),
      objectives:{gather:{placeId:resource.id,nodeType:biome.harvest},landmark:landmark.id,clearCamps:camps.map(c=>c.id),dungeons:dungeons.map(d=>d.id),boss:{placeId:boss.id,archetype:e.bossArchetype},extract:zones.map(z=>z.id)},
      status:{enabled:false,distinctBossImplemented:false,newItemDefinitionsIncluded:false,customHazardImplemented:false,terrainCollisionVerified:false}};
    const region=Object.assign(copy(base),{id,name:r.name,kicker:'CONTINENT · LEVEL '+r.minLevel+'+',desc:r.identity,risk:r.minLevel>=60?4:r.minLevel>=35?3:2,
      riskLabel:r.minLevel>=60?'EXTREME':r.minLevel>=35?'DANGEROUS':'FRONTIER',rewardMul:loot.rewardMul,xpMul:loot.xpMul,tierBonus:loot.tierBonus,
      loot:{bonus:loot.bonus},rewardLine:loot.familyName,tags:['Level '+r.minLevel+'+',r.terrainFeature,'2 exits'],monsters:e.roster.map(k=>RS.ENEMY_TYPES[k].name||k).join(' · '),
      lootLine:loot.familyName,spawn:Object.assign({},spawn,{short:spawn.name,cat:'haven',tier:'safe'}),zones,buildings:[],packCamps:[],mobCamps:camps,population:[],bossLairs:profile.bossLairs,campRosters:e.campRosters,paths,continentProfile:profile,
      ...(pilot?{physicalBounds:{w:PILOT_W,h:PILOT_H}}:{}),
      theme:Object.assign(copy(base.theme||{}),{grassFallback:ground,tint:{color:accent,alpha:.12},preview:{accent,glow:accent+'66'}})});
    return {profile,region,ready:false,validation:{authoredRoutes:authoredCount,checkedBounds:true,knownLoot:true,knownEncounterArchetypes:true,knownBiome:true,requiresNativeSmoke:true}};
  }
  // Directional regional relief: two broad terrain scales. Parameters are
  // [ridgeHeight, wavelength, directionRadians, localRise, localWavelength].
  // Positive elevation offsets avoid accidental below-floor terrain; the
  // steepest combined grade remains bounded on all authored route segments.
  // These are visual landforms, not collision or navigation obstacles.
  const RELIEF={
    verdant:[110,880,.48,28,390],storm:[175,1300,.25,38,460],
    frost:[220,1750,1.0,42,570],aurora:[175,1300,1.3,32,450],
    star:[215,1750,.12,30,550],ash:[170,1350,.82,32,450],
    emerald:[140,1100,1.35,24,350],sable:[45,1100,.4,15,450],
    sun:[145,1280,1.75,28,430],dread:[110,1100,2.1,24,450],
    tide:[65,1050,.1,18,460],obs:[220,1900,.75,38,500],
    abyss:[210,1900,2.6,35,520]
  };
  function sampleHeight(profile,x,y){
    if(!profile||!Number.isFinite(x)||!Number.isFinite(y))return 0;
    const t=profile.terrain;
    const old=t.base+t.amplitude*(.65*Math.sin(x/t.wavelength+t.phase)*Math.cos(y/(t.wavelength*.87))+.27*Math.sin((x+y)/t.detail+t.phase));
    const r=RELIEF[profile.id];if(!r)return old;
    const [high,wave,angle,rise,detail]=r,c=Math.cos(angle),s=Math.sin(angle);
    const u=x*c+y*s,v=-x*s+y*c;
    const broad=high*.5*(1+Math.sin(u/wave+t.phase)*Math.cos(v/(wave*1.35)));
    const local=rise*.5*(1+Math.sin(v/detail+t.phase+.45*Math.sin(u/(detail*2))));
    let h=old+broad+local;
    // Native 48k pilot only: bounded authored local landforms, floored at 0
    // so hollows can never push terrain below the world floor. The 24k
    // fallback profiles never reach this branch.
    if(profile.localBounds&&profile.localBounds[0]===PILOT_W&&profile.localBounds[1]===PILOT_H)
      h=Math.max(0,h+landformRelief(t.landforms,x,y,profile.localBounds[0],profile.localBounds[1]));
    return h;
  }
  function compileAll(){return Object.keys(recipes).map(compile).filter(Boolean);}
  RS.ContinentProfiles={compile,compileAll,sampleHeight,distanceToPath};
})();
