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
        'props/verdant_root_forest_floor':'props/verdant_root_forest_floor.glb'
      },
      props:{
        'props/tree-verdant-crown':{model:'landmarks/poi_verdant_crown',sway:{start:.55,amp:3},canopy:{y:.72,r:1.05},fallback:'props/tree-oak'},
        'props/verdant-rootbound':{model:'landmarks/poi_rootbound_sanctum',fallback:'props/cave-mouth'},
        'props/verdant-root-floor':{model:'props/verdant_root_forest_floor',fallback:null}
      },
      landmarks:[{id:'verdant-landmark',key:'props/tree-verdant-crown',scale:1,radius:28}],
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
      models:{'landmarks/poi_aurora_monastery':'landmarks/poi_aurora_monastery.glb'},
      props:{'props/frost-aurora-monastery':{model:'landmarks/poi_aurora_monastery',fallback:'props/lookout-ruin'}},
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
  RS.ContinentLandmarks=Object.freeze({cohorts,modelAssets,propModels,build});
})();
