// Data-driven regional art cohorts. Install exact verified GLBs plus a recipe
// here; renderer loader and world placement plumbing remain unchanged.
// Portals/rewards/discovery are owned by their native gameplay systems.
(function(){
  'use strict';
  const RS=window.RS=window.RS||{};
  const cohorts={
    verdant:{
      models:{
        'landmarks/poi_verdant_crown':'landmarks/poi_verdant_crown.glb',
        'landmarks/poi_rootbound_sanctum':'landmarks/poi_rootbound_sanctum.glb',
        'props/verdant_root_forest_floor':'props/verdant_root_forest_floor.glb',
        'nature/boulder_verdant':'nature/boulder_verdant.glb'
      },
      props:{
        'props/tree-verdant-crown':{model:'landmarks/poi_verdant_crown',sway:{start:.55,amp:3},canopy:{y:.72,r:1.05},fallback:'props/tree-oak'},
        'props/verdant-rootbound':{model:'landmarks/poi_rootbound_sanctum',fallback:'props/cave-mouth'},
        'props/verdant-root-floor':{model:'props/verdant_root_forest_floor',fallback:null},
        'props/rocks-mossy-boulders-verdant':{model:'nature/boulder_verdant',fallback:'props/rocks-mossy-boulders'}
      },
      landmarks:[{id:'verdant-landmark',key:'props/tree-verdant-crown',scale:.74,radius:28}],
      entrances:[{id:'verdant-dungeon',key:'props/verdant-rootbound',scale:1,
        shadow:{rx:112,ry:26,ox:0,oy:7,alpha:.36},
        blockers:[{dx:0,dy:-32,w:182,h:36},{dx:-86,dy:-3,r:26},{dx:86,dy:-3,r:26}]}],
      floor:[{centerIds:['verdant-landmark','verdant-resource','verdant-dungeon'],key:'props/verdant-root-floor',
        scale:.86,radius:36,clearance:68,pathClearance:110,count:6,radii:[190,255],angle:.36}]
    },
    storm:{
      models:{
        'landmarks/poi_siren_teeth':'landmarks/poi_siren_teeth.glb',
        'landmarks/poi_tomb_of_tempest':'landmarks/poi_tomb_of_tempest.glb'
      },
      props:{
        'props/storm-siren-teeth':{model:'landmarks/poi_siren_teeth',fallback:'props/ruin-pillar-tall'},
        'props/storm-tempest-tomb':{model:'landmarks/poi_tomb_of_tempest',fallback:'props/crypt-entrance'}
      },
      landmarks:[{id:'storm-landmark',key:'props/storm-siren-teeth',scale:1,radius:64}],
      entrances:[{id:'storm-dungeon',key:'props/storm-tempest-tomb',scale:1,
        shadow:{rx:120,ry:24,ox:0,oy:7,alpha:.36},
        blockers:[{dx:-88,dy:0,r:26},{dx:88,dy:0,r:26}]}],
      floor:[]
    },
    frost:{
      models:{'landmarks/poi_aurora_monastery':'landmarks/poi_aurora_monastery.glb',
        'nature/tree_pine2_snow':'nature/tree_pine2_snow.glb','nature/cliff_outcrop_ice':'nature/cliff_outcrop_ice.glb'},
      props:{'props/frost-aurora-monastery':{model:'landmarks/poi_aurora_monastery',fallback:'props/lookout-ruin'},
        'props/tree-pine-2-snow':{model:'nature/tree_pine2_snow',sway:{start:.42,amp:14},canopy:{y:.611,r:1.121},fallback:'props/tree-pine-2'},
        'props/cliff-outcrop-ice':{model:'nature/cliff_outcrop_ice',fallback:'props/cliff-outcrop'}},
      // Closed decorative building: actual grounded foundation, not a dungeon portal.
      landmarks:[{id:'frost-landmark',key:'props/frost-aurora-monastery',scale:1,radius:0,
        blockers:[{dx:0,dy:0,w:184,h:120}]}]
    },
    sun:{
      models:{'landmarks/poi_crown_of_sun':'landmarks/poi_crown_of_sun.glb'},
      props:{'props/sun-crown-altar':{model:'landmarks/poi_crown_of_sun',fallback:'props/shrine'}},
      // Raised dais only; inscribed blocker leaves peripheral stair approach.
      landmarks:[{id:'sun-landmark',key:'props/sun-crown-altar',scale:1,radius:60}]
    },
    ash:{
      models:{'landmarks/poi_black_sun_monolith':'landmarks/poi_black_sun_monolith.glb'},
      props:{'props/ash-black-sun':{model:'landmarks/poi_black_sun_monolith',fallback:'props/wild-obelisk'}},
      landmarks:[{id:'ash-landmark',key:'props/ash-black-sun',scale:1,radius:65}]
    },
    abyss:{
      models:{'landmarks/poi_ruptured_moon':'landmarks/poi_ruptured_moon.glb'},
      props:{'props/abyss-ruptured-moon':{model:'landmarks/poi_ruptured_moon',fallback:'props/wild-obelisk'}},
      // Block only the grounded dais, never floating shards overhead.
      landmarks:[{id:'abyss-landmark',key:'props/abyss-ruptured-moon',scale:1,radius:58}]
    },
    emerald:{
      models:{'landmarks/poi_hanging_gardens':'landmarks/poi_hanging_gardens.glb'},
      props:{'props/emerald-hanging-gardens':{model:'landmarks/poi_hanging_gardens',fallback:'props/ruin-arch'}},
      landmarks:[{id:'emerald-landmark',key:'props/emerald-hanging-gardens',scale:1,radius:0,blockers:[{"dx":-34,"dy":-29,"w":116,"h":74}]}]
    },
    sable:{
      models:{'landmarks/poi_titans_marsh_tomb':'landmarks/poi_titans_marsh_tomb.glb'},
      props:{'props/sable-titan-tomb':{model:'landmarks/poi_titans_marsh_tomb',fallback:'props/wild-obelisk'}},
      landmarks:[{id:'sable-landmark',key:'props/sable-titan-tomb',scale:1,radius:62}]
    },
    dread:{
      models:{'landmarks/poi_pale_basilica':'landmarks/poi_pale_basilica.glb'},
      props:{'props/dread-pale-basilica':{model:'landmarks/poi_pale_basilica',fallback:'props/lookout-ruin'}},
      landmarks:[{id:'dread-landmark',key:'props/dread-pale-basilica',scale:1,radius:0,blockers:[{"dx":-59,"dy":0,"w":40,"h":98},{"dx":59,"dy":0,"w":40,"h":98}]}]
    },
    tide:{
      models:{'landmarks/poi_smugglers_lantern':'landmarks/poi_smugglers_lantern.glb'},
      props:{'props/tide-smuggler-lantern':{model:'landmarks/poi_smugglers_lantern',fallback:'props/landmark-lighthouse'}},
      landmarks:[{id:'tide-landmark',key:'props/tide-smuggler-lantern',scale:1,radius:47}]
    },
    aurora:{
      models:{'landmarks/poi_northlight_spire':'landmarks/poi_northlight_spire.glb'},
      props:{'props/aurora-northlight-spire':{model:'landmarks/poi_northlight_spire',fallback:'props/wizard-tower'}},
      landmarks:[{id:'aurora-landmark',key:'props/aurora-northlight-spire',scale:1,radius:60}]
    },
    star:{
      models:{'landmarks/poi_shattered_constellation':'landmarks/poi_shattered_constellation.glb'},
      props:{'props/star-shattered-constellation':{model:'landmarks/poi_shattered_constellation',fallback:'props/wild-obelisk'}},
      landmarks:[{id:'star-landmark',key:'props/star-shattered-constellation',scale:1,radius:69}]
    },
    obs:{
      models:{'landmarks/poi_iron_crown':'landmarks/poi_iron_crown.glb'},
      props:{'props/obs-iron-crown':{model:'landmarks/poi_iron_crown',fallback:'props/ruin-arch'}},
      landmarks:[{id:'obs-landmark',key:'props/obs-iron-crown',scale:1,radius:70}]
    }
  };
  const modelAssets=Object.create(null),propModels=Object.create(null);
  function validNumber(n){return Number.isFinite(n);}
  function validate(){
    const modelIds=new Set(),propIds=new Set();
    for(const [regionId,c] of Object.entries(cohorts)){
      const region=RS.ContinentData?.getRegion(regionId);
      if(!region)throw new Error('unknown art cohort region '+regionId);
      for(const [id,file] of Object.entries(c.models)){
        if(modelIds.has(id)||!/^([a-z0-9_-]+\/)+[a-z0-9_-]+\.glb$/i.test(file))throw new Error('invalid model '+id);
        modelIds.add(id);modelAssets[id]=file;
      }
      for(const [id,spec] of Object.entries(c.props)){
        if(propIds.has(id)||!modelAssets[spec.model])throw new Error('invalid prop '+id);
        propIds.add(id);propModels[id]=spec;
      }
      const hasPlace=(id,role)=>RS.ContinentData.getPlace(regionId,id)?.role===role;
      for(const lm of c.landmarks||[]){
        if(!hasPlace(lm.id,'landmark')||!c.props[lm.key]||!validNumber(lm.scale)||lm.scale<=0||!validNumber(lm.radius)||lm.radius<0)throw new Error('invalid art landmark '+lm.id);
        for(const b of lm.blockers||[])if(!validNumber(b.dx)||!validNumber(b.dy)||!validNumber(b.w)||!validNumber(b.h)||b.w<=0||b.h<=0)throw new Error('invalid grounded landmark footprint '+lm.id);
      }
      for(const e of c.entrances||[]){
        if(!hasPlace(e.id,'dungeon')||!c.props[e.key]||!validNumber(e.scale)||e.scale<=0)throw new Error('invalid art entrance '+e.id);
        for(const b of e.blockers){
          if(!validNumber(b.dx)||!validNumber(b.dy)||!(validNumber(b.r)&&b.r>0||validNumber(b.w)&&b.w>0&&validNumber(b.h)&&b.h>0))throw new Error('invalid entrance blocker '+e.id);
          // Existing native portal trigger (0,+34) and 15-unit player radius
          // cannot overlap any custom facade collider.
          const dx=-b.dx,dy=34-b.dy;
          const overlap=b.r!==undefined?Math.hypot(dx,dy)<15+b.r:
            Math.hypot(Math.max(0,Math.abs(dx)-b.w/2),Math.max(0,Math.abs(dy)-b.h/2))<15;
          if(overlap)throw new Error('blocked native portal '+e.id);
        }
      }
      for(const f of c.floor||[]){
        if(!f.centerIds.every(id=>RS.ContinentData.getPlace(regionId,id))||!c.props[f.key]||!Number.isInteger(f.count)||f.count<1||f.count>12||!Array.isArray(f.radii)||!f.radii.every(n=>validNumber(n)&&n>0)||!validNumber(f.pathClearance)||f.pathClearance<80)throw new Error('invalid floor recipe '+regionId);
      }
    }
  }
  function deepFreeze(o){if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);Object.values(o).forEach(deepFreeze)}return o;}
  validate(); deepFreeze(cohorts);deepFreeze(modelAssets);deepFreeze(propModels);
  function build(world,profile,helpers){
    const handledLandmarks=new Set(),handledDungeons=new Set();
    const c=cohorts[profile?.id];if(!c)return {handledLandmarks,handledDungeons};
    const {place,free,localDistanceToPath}=helpers;
    for(const s of c.landmarks||[]){
      const p=profile.landmarks.find(q=>q.id===s.id);if(!p)continue;
      if(s.blockers){
        if(free(p.x,p.y,Math.max(...s.blockers.map(b=>Math.hypot(b.w/2,b.h/2))))){
          world._addProp(s.key,p.x,p.y,s.scale,{rot:s.rot||0});
          for(const b of s.blockers)world._addCollider({x:p.x+b.dx,y:p.y+b.dy,w:b.w,h:b.h,br:Math.hypot(b.w,b.h)/2});
        }
      }else place(s.key,p.x,p.y,s.scale,s.radius,s.rot||0);
      handledLandmarks.add(p.id);
    }
    for(const f of c.floor||[]){
      const centres=profile.places.filter(p=>f.centerIds.includes(p.id));
      for(const centre of centres)for(let k=0;k<f.count;k++){
        const angle=k*Math.PI*2/f.count+f.angle,radius=f.radii[k%f.radii.length];
        const x=centre.x+Math.cos(angle)*radius,y=centre.y+Math.sin(angle)*radius;
        if(localDistanceToPath(world.paths,x,y)<f.pathClearance||!free(x,y,f.clearance))continue;
        place(f.key,x,y,f.scale,f.radius,angle);
      }
    }
    for(const s of c.entrances||[]){
      const q=profile.dungeons.find(p=>p.id===s.id);if(!q)continue;
      const x=q.x,y=q.y;
      world._addProp(s.key,x,y,s.scale,{rot:s.rot||0,shadow:s.shadow});
      for(const b of s.blockers){
        if(b.r!==undefined)world._addCollider({x:x+b.dx,y:y+b.dy,r:b.r});
        else world._addCollider({x:x+b.dx,y:y+b.dy,w:b.w,h:b.h,br:Math.hypot(b.w,b.h)/2});
      }
      // Standard entrance context, same native portal coordinates in Loot.
      let ux=0,uy=-1;
      if(q.trail&&q.trail.length>=2){
        const a=q.trail[q.trail.length-2],b=q.trail[q.trail.length-1],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
        if(len>0){ux=dx/len;uy=dy/len;}
      }
      world._addFire('props/brazier',x-uy*130+ux*20,y+ux*130+uy*20,.46,'brazier',1,{smoke:true});
      world.landmarkFx.push({type:'cave',kind:q.kind||'cave',x,y,color:q.glow||'#7fd4ff',name:q.name});
      handledDungeons.add(q.id);
    }
    return {handledLandmarks,handledDungeons};
  }
  // Hand-composed signature sites (artist source SHA256 9d0a57b4...).
  // Every authored coordinate is checked against actual route, portal, camp
  // and collider data at build time; an unsafe dressing piece is omitted.
  const scenicSites={"verdant":[{"id":"verdant-landmark","anchor":[8230,15156],"props":[["props/tree-oak",7936,14910,0.31,30,175,-0.874],["props/tree-willow",7800,15020,0.34,29,175,-1.253],["props/tree-pine-2",8040,14750,0.25,23,150,-0.433],["props/rocks-mossy-boulders",7910,15200,0.33,31,135,4.565],["props/fallen-log",7980,15300,0.72,26,130,4.183],["props/verdant-root-floor",8060,15320,0.9,0,112,3.938],["props/verdant-root-floor",8040,15020,0.85,0,110,-0.954],["props/verdant-root-floor",8240,15440,0.74,0,110,3.099],["landmarks/roadside_shrine",8090,15410,0.34,15,105,3.639]]},{"id":"verdant-dungeon","anchor":[25970,5420],"props":[["props/tree-oak",25760,5170,0.29,28,155,-0.715],["props/tree-willow",26180,5140,0.32,28,155,0.65],["props/rocks-mossy-boulders",25650,5300,0.38,34,135,-1.216],["props/rocks-mossy-boulders",26260,5330,0.31,29,132,1.276],["props/verdant-root-floor",25810,5290,0.82,0,110,-0.891],["props/verdant-root-floor",26170,5310,0.92,0,110,1.089],["props/verdant-root-floor",26240,5470,0.73,0,110,1.738],["landmarks/milestone",25820,5600,0.55,10,95,3.836]]}],"storm":[{"id":"storm-landmark","anchor":[4115,7578],"props":[["props/cliff-outcrop",3790,7408,0.4,67,172,-1.089],["props/rocks-mossy-boulders",3897,7593,0.43,38,140,4.644],["props/rocks-mossy-boulders",3967,7760,0.28,25,115,3.824],["props/fallen-log",3925,7513,0.62,24,120,-1.241],["props/tree-dead",3730,7623,0.24,22,135,4.596],["landmarks/milestone",4010,7783,0.5,10,100,3.615]]},{"id":"storm-dungeon","anchor":[12985,2710],"props":[["props/cliff-outcrop",12711,2530,0.43,73,175,-0.99],["props/cliff-outcrop",13215,2506,0.36,61,160,0.845],["props/ruin-pillar-short",12840,2605,0.29,23,115,-0.944],["props/rocks-mossy-boulders",13171,2628,0.34,30,120,1.156],["landmarks/milestone",12875,2915,0.55,10,100,3.634]]}],"frost":[{"id":"frost-landmark","anchor":[4115,7578],"props":[["props/cliff-outcrop",3805,7363,0.43,73,170,-0.964],["props/tree-pine-2",3955,7258,0.29,23,150,-0.464],["props/tree-pine",3745,7583,0.27,21,150,4.699],["props/rocks-mossy-boulders",3895,7678,0.4,36,135,4.286],["props/rocks-mossy-boulders",4016,7818,0.26,24,105,3.533],["landmarks/milestone",3970,7743,0.48,12,100,3.863],["props/ruin-pillar-short",3945,7473,0.22,18,115,-1.018]]}],"ash":[{"id":"ash-landmark","anchor":[4115,7578],"props":[["props/cliff-outcrop",3810,7408,0.46,76,172,-1.062],["props/cliff-outcrop",3780,7618,0.32,55,150,4.594],["props/tree-dead",3875,7293,0.28,23,145,-0.7],["props/rocks-mossy-boulders",3905,7681,0.42,37,135,4.256],["props/ruin-pillar-short",3935,7483,0.23,22,115,-1.085],["landmarks/milestone",4025,7803,0.48,11,105,3.522]]}]};
  // Each region's verge groups use a deliberate foreground-to-background
  // arrangement, not another uniform random grid. Tuple: key, scale, blocker
  // radius, tangent offset, distance from trail centre, optional tint.
  const verge={
    verdant:[['props/verdant-root-floor',.78,0,-48,106],['props/rocks-mossy-boulders',.32,26,34,130],['props/tree-oak',.32,27,-20,190],['props/tree-pine-2',.26,21,69,188]],
    storm:[['props/rocks-mossy-boulders',.31,24,-42,112],['props/cliff-outcrop',.36,44,16,179],['props/tree-dead',.23,18,106,159]],
    frost:[['props/rocks-mossy-boulders',.28,24,-51,115,'#d8e6ed'],['props/tree-pine-2',.30,23,12,151,'#c0d6e1'],['props/cliff-outcrop',.34,42,100,174,'#d3e6ef']],
    aurora:[['props/ruin-pillar-short',.24,18,-48,112,'#99d5dd'],['props/tree-magic',.28,23,17,155,'#87c6df'],['props/cliff-outcrop',.31,38,108,183,'#8d9eae']],
    star:[['props/ruin-pillar-short',.29,20,-47,114,'#aca3d9'],['props/wild-obelisk',.27,23,24,165,'#8f83bc'],['props/cliff-outcrop',.31,38,118,183,'#a4a4c0']],
    ash:[['props/ruin-pillar-short',.24,18,-43,115,'#a37762'],['props/cliff-outcrop',.37,45,22,172,'#5a4742'],['props/tree-dead',.23,18,113,155,'#86665a']],
    emerald:[['props/rocks-mossy-boulders',.33,26,-57,114],['props/tree-willow',.32,27,1,163],['props/tree-yew',.29,24,62,181],['props/fallen-log',.42,22,87,125]],
    sable:[['props/fallen-log',.39,20,-47,110],['props/tree-willow',.27,23,21,154,'#8f9c75'],['props/tree-dead',.23,18,74,185,'#85806c']],
    sun:[['props/ruin-pillar-short',.26,18,-43,114,'#d3af74'],['props/cliff-outcrop',.31,38,32,170,'#b39669']],
    dread:[['props/ruin-pillar-short',.27,19,-43,112,'#a19aab'],['props/tree-dead',.27,20,15,154,'#807986'],['props/rocks-mossy-boulders',.29,22,69,176,'#888192']],
    tide:[['props/fallen-log',.39,20,-50,111],['props/rocks-mossy-boulders',.30,23,14,145,'#b4bea0'],['props/tree-willow',.25,20,69,177,'#a9b79a']],
    obs:[['props/ruin-pillar-short',.25,18,-41,114,'#936f58'],['props/cliff-outcrop',.39,48,30,180,'#6b5550']],
    abyss:[['props/ruin-pillar-short',.27,19,-45,112,'#ab93c4'],['props/wild-obelisk',.30,25,18,166,'#8d72b2'],['props/cliff-outcrop',.32,39,113,185,'#75718d']]
  };
  // Low foreground counterpoints complement the backdrop without a canopy
  // covering the hero, entrance or route. Native ground-level models only.
  const foregroundVerge={
    verdant:[['props/verdant-root-floor',.82,0,-80,107],['props/fallen-log',.35,16,24,151]],
    frost:[['props/cliff-outcrop',.22,26,-78,127,'#b9d5e6'],['props/rocks-mossy-boulders',.20,17,25,154,'#c9dfed']]
  };
  // Profile sites may use authored scenery and four additional registered models.
  const SCENIC_SITE_KEYS=(()=>{
    const keys=new Set(['dungeons/crystal_cluster','landmarks/standing_stones',
      'mountains/plateau_ledge','mountains/rock_face']);
    for(const sites of Object.values(scenicSites))for(const site of sites)for(const row of site.props)keys.add(row[0]);
    for(const table of [verge,foregroundVerge])for(const rows of Object.values(table))for(const row of rows)keys.add(row[0]);
    return keys;
  })();
  function dress(world,profile,helpers){
    const {free,localDistanceToPath}=helpers,id=profile.id,placed=[];
    const gates=RS.ContinentTravelGraph?.travelLinks(id)||[];
    const paths=world.paths,places=profile.places||[],zones=profile.zones||[],camps=profile.camps||[];
    const allowed=(x,y,r,minPath,site)=>{
      const footprint=Math.max(18,r);
      if(!free(x,y,footprint+7)||localDistanceToPath(paths,x,y)<Math.max(minPath,r+72))return false;
      if(camps.some(c=>Math.hypot(c.x-x,c.y-y)<c.radius+footprint+55))return false;
      if(zones.some(z=>Math.hypot(z.x-x,z.y-y)<Math.max(145,(z.r||0)+footprint+35)))return false;
      if(gates.some(g=>Math.hypot(g.x-x,g.y-y)<footprint+190))return false;
      if((world.containers||[]).some(c=>Math.hypot(c.x-x,c.y-y)<footprint+Math.max(65,c.r||0)))return false;
      if((world.nodes||[]).some(n=>Math.hypot(n.x-x,n.y-y)<footprint+Math.max(60,n.r||0)))return false;
      if(places.some(q=>q.id!==site&&Math.hypot(q.x-x,q.y-y)<(site?footprint+90:360)))return false;
      if(placed.some(q=>Math.hypot(q.x-x,q.y-y)<q.radius+footprint+12))return false;
      return true;
    };
    function add(key,x,y,scale,r,minPath,rot,tint,group,site){
      // Frost swaps outdoor models only. Snow pine and ice cliff preserve
      // their source pivots and bounds; boulder-sized motifs use a smaller
      // ice-cliff scale, retaining the prior collision and interaction margin.
      if(id==='verdant'&&key==='props/rocks-mossy-boulders')key='props/rocks-mossy-boulders-verdant';
      if(id==='frost'){
        if(key==='props/tree-pine'||key==='props/tree-pine-2'){key='props/tree-pine-2-snow';tint=null;}
        else if(key==='props/cliff-outcrop'){key='props/cliff-outcrop-ice';tint=null;}
        else if(key==='props/rocks-mossy-boulders'){key='props/cliff-outcrop-ice';scale*=.65;tint=null;}
      }
      if(!allowed(x,y,r,minPath,site))return false;
      const p=world._addProp(key,x,y,scale,{rot,tint:tint?{color:tint,alpha:.27}:null});
      if(p){p.continentScenery=group;p.scenicRadius=r;p.scenicMinPath=minPath;}
      if(r>0)world._addCollider({x,y,r});
      placed.push({x,y,radius:Math.max(18,r),group});return true;
    }
    for(const site of scenicSites[id]||[]){
      const native=places.find(q=>q.id===site.id);
      if(!native)continue;
      // Authored scenicSites anchors are the original exact 24k values. The
      // reviewed physical storm/frost compile doubles every anchor on an
      // exactly 48000x32000 profile, so accept only that exact 2x anchor and
      // translate the whole authored composition by the anchor delta. Local
      // art offsets, scales, blocker radii and clearances are never doubled.
      // Legacy 24k regions keep matching the exact anchor unchanged.
      let dx=0,dy=0;
      if(native.x===site.anchor[0]&&native.y===site.anchor[1]){/* exact 24k fallback */}
      else if(native.x===site.anchor[0]*2&&native.y===site.anchor[1]*2&&
        profile.localBounds&&profile.localBounds[0]===48000&&profile.localBounds[1]===32000){
        dx=site.anchor[0];dy=site.anchor[1];
      }
      else continue;
      for(const [key,x,y,s,r,minPath,rot] of site.props){
        const tint=id==='frost'&&!key.includes('milestone')?'#c6dbe9':id==='ash'?'#8d7064':null;
        add(key,x+dx,y+dy,s,r,minPath,rot,tint,'site:'+site.id,site.id);
      }
    }
    // Reserve authored IDs even when their anchor did not match. Optional
    // sites each get up to 12 rows and cannot extend an earlier composition.
    const bounds=profile.localBounds,profileSites=profile.visual?.scenicSites;
    if(Array.isArray(bounds)&&bounds.length===2&&bounds[0]===48000&&bounds[1]===32000&&
       world.w===48000&&world.h===32000&&Array.isArray(profileSites)){
      const usedIds=new Set((scenicSites[id]||[]).map(site=>site.id));
      for(const site of profileSites.slice(0,4)){
        if(!site||Array.isArray(site)||typeof site.id!=='string'||!site.id||usedIds.has(site.id))continue;
        const native=places.find(q=>q.id===site.id),anchor=site.anchor;
        if(!native||!Array.isArray(anchor)||anchor.length!==2||!Array.isArray(site.props))continue;
        if(!Number.isFinite(anchor[0])||!Number.isFinite(anchor[1])||
           anchor[0]!==native.x||anchor[1]!==native.y)continue;
        usedIds.add(site.id);
        for(const row of site.props.slice(0,12)){
          if(!Array.isArray(row)||row.length!==7)continue;
          const [key,x,y,s,r,minPath,rot]=row;
          if(!SCENIC_SITE_KEYS.has(key)||![x,y,s,r,minPath,rot].every(Number.isFinite))continue;
          if(s<=0||r<0||minPath<0||x<0||y<0||x>=world.w||y>=world.h)continue;
          if(Math.hypot(x-native.x,y-native.y)>720)continue;
          add(key,x,y,s,r,minPath,rot,null,'site:'+site.id,site.id);
        }
      }
    }
    const recipe=verge[id];if(!recipe)return placed;
    // Mid-segment viewpoints are deliberately spaced along authored roads;
    // no copies along procedural gate spurs or into POI forecourts.
    const sourcePaths=profile.paths||paths;
    const authored=sourcePaths.slice(0,profile.authoredRouteCount||sourcePaths.length);
    let groupIndex=0;
    for(let i=0;i<authored.length;i++){
      const line=authored[i];
      for(let j=1;j<line.length&&groupIndex<32;j++){
        const a=line[j-1],b=line[j],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
        if(len<650)continue;
        const ux=dx/len,uy=dy/len,side=(i+j)%2? -1:1;
        const mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2,group='verge:'+i+':'+j;
        groupIndex++;
        // Group side alternates between route legs, preserving open sightline
        // on the opposite side. A small orientation offset keeps silhouette
        // varied without random placement or unbounded prop growth.
        for(const [key,s,r,along,out,tint] of recipe){
          const x=mx+ux*along-uy*out*side,y=my+uy*along+ux*out*side;
          add(key,x,y,s,r,Math.max(102,r+75),Math.atan2(dy,dx)+.26*(j%3-1),tint,group,null);
        }
        for(const [key,s,r,along,out,tint] of ((i+j)%2===1?foregroundVerge[id]||[]:[])){
          const x=mx+ux*along+uy*out*side,y=my+uy*along-ux*out*side;
          add(key,x,y,s,r,Math.max(102,r+75),Math.atan2(dy,dx)-.3,tint,group,null);
        }
      }
    }
    // Storm destination vistas: curated 48k-only compositions at the four
    // physical storm places, appended after every legacy cohort. Each site
    // frames one focal silhouette (cliff/rock face backdrop) with side and
    // foreground accents at deliberate offsets, never a uniform ring. Radii
    // are conservative full-model footprints and clearances exceed the path
    // guard. The 48k bounds gate and exact anchor match keep the legacy 24k
    // places and every other region untouched.
    if(id==='storm'&&world.w===48000&&world.h===32000){
      // Place the guarded Veil Echo before any vista collider so the pedestal
      // keeps its exact baseline collider index (see prePlaceVistaEcho above).
      prePlaceVistaEcho(world,profile);
      const vista={
        'storm-landmark':{anchor:[8230,15156],rows:[
          ['props/cliff-outcrop',8170,14976,.38,60,150,-1.14],
          ['props/rocks-mossy-boulders',8202,15293,.32,30,130,2.1],
          ['props/tree-dead',8321,15367,.23,20,130,.72]]},
        'storm-cave':{anchor:[13418,5798],rows:[
          ['mountains/rock_face',13467,5635,.8,65,155,-1.28],
          ['mountains/plateau_ledge',13668,5805,.85,45,140,.4],
          ['props/fallen-log',13214,5846,.55,22,125,2.9]]},
        'storm-dungeon':{anchor:[25970,5420],rows:[
          ['props/cliff-outcrop',25891,5236,.38,60,150,-1.98],
          ['props/ruin-pillar-short',25924,5573,.24,20,115,1.5],
          ['landmarks/milestone',26198,5387,.52,10,110,-.14]]},
        'storm-resource':{anchor:[27828,24218],rows:[
          ['mountains/rock_face',27802,24040,.8,65,155,-1.72],
          ['mountains/ore_ledge',27927,24344,.85,55,150,.9],
          ['props/rocks-mossy-boulders',27824,24348,.3,28,130,1.6]]}
      };
      for(const siteId of Object.keys(vista)){
        const cfg=vista[siteId],native=places.find(q=>q.id===siteId);
        if(!native||native.x!==cfg.anchor[0]||native.y!==cfg.anchor[1])continue;
        for(const [key,x,y,s,r,minPath,rot] of cfg.rows)
          add(key,x,y,s,r,minPath,rot,null,'storm-vista:'+siteId,siteId);
      }
    }
    return placed;
  }
  // ---- Veil Echo Stones -------------------------------------------------
  // One authored hidden landmark per expansion region: the three original
  // pilots (verdant/storm/frost) plus ten lost echoes of the kingdoms. At
  // world generation the
  // runtime appends the chosen stone to a *cloned* world.landmarks array (the
  // profile's array is shared by every world of the region and stays
  // immutable), so the native one-time Discovery system picks it up for free
  // via its 'landmark:<id>' entry — no Discovery, save or profile edits.
  // Sites are seed-stable, clear and off-route, 180–1100 units from the
  // region's signature landmark. The stone prop reuses existing art but is
  // scaled to avatar height (<=80u) and stands on a small pedestal offset
  // (pedOff) from the walkable discovery marker, so the hero is never
  // occluded at the marker and the solid stone has a real footprint collider
  // (pedR) without blocking the marker or its approach.
  const VEIL_ECHOES = {
    verdant: { id: 'verdant-veil-echo', name: 'The Root That Remembers', prop: 'props/wild-obelisk', scale: 0.18, tint: '#7fae86', glow: '#7ce8a4', clearR: 150, footprint: 32, pedR: 18, pedOff: 80 },
    storm: { id: 'storm-veil-echo', name: 'Siren’s Lost Bell', prop: 'props/waystone-shrine', scale: 0.3, tint: '#8fb8c9', glow: '#7fd4ff', clearR: 150, footprint: 27, pedR: 15, pedOff: 80 },
    frost: { id: 'frost-veil-echo', name: 'Frostbound Lantern', prop: 'props/town-lamppost', scale: 0.55, tint: '#bcd9e8', glow: '#bfe8ff', clearR: 150, footprint: 19, pedR: 12, pedOff: 80 },
    emerald: { id: 'emerald-veil-echo', name: 'The Unfading Seed', prop: 'props/haven-fountain', scale: 0.22, tint: '#86c98f', glow: '#8ef0a0', clearR: 150, footprint: 26, pedR: 16, pedOff: 80 },
    sable: { id: 'sable-veil-echo', name: 'Drowned Crown Fragment', prop: 'props/wild-bone-altar', scale: 0.3, tint: '#6f7f8a', glow: '#a9c3d6', clearR: 150, footprint: 27, pedR: 15, pedOff: 80 },
    sun: { id: 'sun-veil-echo', name: 'The Noon Mirror', prop: 'props/brazier', scale: 0.45, tint: '#e8c47f', glow: '#ffd98a', clearR: 150, footprint: 22, pedR: 13, pedOff: 80 },
    ash: { id: 'ash-veil-echo', name: 'Cinder Memory', prop: 'props/campfire-stone-ring', scale: 0.5, tint: '#8a6f66', glow: '#ff9a6a', clearR: 150, footprint: 30, pedR: 17, pedOff: 80 },
    star: { id: 'star-veil-echo', name: 'Starfall Fragment', prop: 'props/lookout-ruin', scale: 0.4, tint: '#9aa7d6', glow: '#b9c6ff', clearR: 150, footprint: 28, pedR: 16, pedOff: 80 },
    aurora: { id: 'aurora-veil-echo', name: 'The Light Beneath', prop: 'props/harbor-lighthouse', scale: 0.35, tint: '#9fe8d8', glow: '#a4fff0', clearR: 150, footprint: 30, pedR: 17, pedOff: 80 },
    dread: { id: 'dread-veil-echo', name: 'The Last Vow', prop: 'props/gravestone-osrs', scale: 0.55, tint: '#7d7f8a', glow: '#b8a9e8', clearR: 150, footprint: 19, pedR: 12, pedOff: 80 },
    tide: { id: 'tide-veil-echo', name: 'The Pearl in the Fog', prop: 'props/fishing-dock', scale: 0.4, tint: '#7fa8b8', glow: '#8fd8e8', clearR: 150, footprint: 30, pedR: 17, pedOff: 80 },
    obs: { id: 'obs-veil-echo', name: 'The Iron Heart', prop: 'props/mine-entrance', scale: 0.4, tint: '#5f5a55', glow: '#ffb36a', clearR: 150, footprint: 32, pedR: 18, pedOff: 80 },
    abyss: { id: 'abyss-veil-echo', name: 'The Broken Star', prop: 'props/crypt-entrance', scale: 0.45, tint: '#4a4560', glow: '#9a7fff', clearR: 150, footprint: 28, pedR: 16, pedOff: 80 }
  };
  function veilEcho(regionId) {
    return VEIL_ECHOES[regionId] || null;
  }

  // ---- Vista-time Veil Echo pre-placement -------------------------------
  // The runtime appends the region's Veil Echo *after* dress() returns, so a
  // collider pushed by a post-verge composition (the storm destination
  // vistas below) would otherwise shift the echo pedestal collider's _idx and
  // every later push, changing the legacy collision ordering hashes. These
  // helpers mirror the runtime's guarded placement (world_continent_runtime.js
  // placeVeilEchoes/pickEchoSite/pickEchoPedestal, kept verbatim) so the
  // storm-48k vista gate can place the echo first: the pedestal then keeps its
  // exact no-vista _idx, the echo site/pedestal/landmark are byte-identical to
  // the baseline (selection runs before any vista collider exists), and the
  // runtime's own placeVeilEchoes call becomes a no-op via its existing
  // landmark-id guard. Gated to the vista branch only; every other world and
  // the legacy 24k storm path are untouched.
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
    if (RS.ContinentRuntime.localDistanceToPath(world.paths, x, y) < (relaxed ? 95 : 135)) return false;
    for (const c of world.containers || []) if (Math.hypot(c.x - x, c.y - y) < Math.max(c.r || 0, 30) + (relaxed ? 50 : 64)) return false;
    for (const n of world.nodes || []) if (Math.hypot(n.x - x, n.y - y) < 70) return false;
    for (const z of world.zones || p.dangerZones || []) if (Math.hypot(z.x - x, z.y - y) < z.radius + (relaxed ? 55 : 75)) return false;
    for (const c of p.camps || []) if (Math.hypot(c.x - x, c.y - y) < c.radius + (relaxed ? 120 : 160)) return false;
    for (const q of p.places || []) if (Math.hypot(q.x - x, q.y - y) < (q.radius || 0) + (relaxed ? 95 : 130)) return false;
    if (Math.hypot(p.town.x - x, p.town.y - y) < (relaxed ? 330 : 430)) return false;
    const links = RS.ContinentTravelGraph?.travelLinks?.(p.id || (world.region && world.region.id) || 'isle') || [];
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
  function prePlaceVistaEcho(world, profile) {
    const p = profile;
    if (!p || !RS.ContinentLandmarks?.veilEcho) return;
    const rid = world && world.region && world.region.id || 'isle';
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

  RS.ContinentLandmarks=Object.freeze({cohorts,modelAssets,propModels,build,dress,scenicSites:deepFreeze(scenicSites),veilEcho:deepFreeze(veilEcho)});
})();
