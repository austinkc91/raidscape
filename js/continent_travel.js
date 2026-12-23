// Native continent crossings, exact authored regional edge IDs. Each
// world owns one gate per incident edge. Locked gates remain inspectable;
// validation requires actual paired graph edge, position and progression.
(function(){
 'use strict';
 const RS=window.RS=window.RS||{};
 function id(world){return world&&world.region&&world.region.id||'isle';}
 function linksFor(world){return !world||world.isDungeon?[]:RS.ContinentTravelGraph.travelLinks(id(world));}
 function createGates(world,findClear){
   const list=[];
   for(const link of linksFor(world)){
     const old=(world.containers||[]).find(c=>c.continentTravel&&c.routeId===link.routeId&&c.destination===link.destination);
     if(old){list.push(old);continue;}
     const at=findClear(world,link.x,link.y,24);
     if(!at||!Number.isFinite(at.x)||!Number.isFinite(at.y)||world.isBlocked(at.x,at.y,22)||Math.hypot(at.x-link.x,at.y-link.y)>960)continue;
     if((world.containers||[]).some(c=>c.continentTravel&&Math.hypot(c.x-at.x,c.y-at.y)<190))continue;
     const gate={type:'dungeon',name:link.name,icon:'key',portal:true,portalKind:'enter',
       continentTravel:true,routeId:link.routeId,routeKind:link.kind,destination:link.destination,
       x:at.x,y:at.y,w:0,h:0,r:72,solid:false,
       seed:0,tier:1,regionId:id(world),zoneId:'continent-gate:'+link.routeId+':'+id(world),state:'closed',items:[],
       glintRank:0,glintColor:'#bce6a0',glow:'#bce6a0',locked:false,lockedDenyT:0,searchTime:0,searchT:0,popT:0,
       breakable:false,broken:false,keyCache:false,journal:false,isPortal:true,source:null};
     world.containers.push(gate);
     world.landmarkFx.push({type:'cave',kind:'cave',x:gate.x,y:gate.y,color:gate.glow,name:gate.name});
     list.push(gate);
   }return list;
 }
 function validate(world,player,portal){
   if(!world||world.isDungeon||!player||!player.alive||!portal||!portal.continentTravel||
     portal.regionId!==id(world)||!Number.isFinite(portal.x)||!Number.isFinite(portal.y)||portal.r!==72||!(world.containers||[]).includes(portal)||
     !Number.isFinite(player.x)||!Number.isFinite(player.y)||Math.hypot(player.x-portal.x,player.y-portal.y)>portal.r+45)
     return {ok:false,reason:'Approach the travel gate first.'};
   const link=linksFor(world).find(l=>l.routeId===portal.routeId&&l.destination===portal.destination);
   if(!link||Math.hypot(portal.x-link.x,portal.y-link.y)>960||world.isBlocked(portal.x,portal.y,22))return {ok:false,reason:'Travel gate is unavailable.'};
   return RS.ContinentTravelGraph.travelCheck(id(world),portal.destination,portal.routeId);
 }
 // 3D render framing is narrower than the legacy 2D camera's world clamp.
 // Keep the authored gate on the boundary, but land on its inward road
 // in the camera-safe band so the player remains visible at phone size.
 function arrival(world,gate,findClear,viewW,viewH,zoom,userZoom){
   const scale=Math.max(.1,zoom||1)*Math.max(.1,userZoom||1);
   const mx=Math.min(world.w/2-1,viewW/(2*scale)+100),my=Math.min(world.h/2-1,viewH/(2*scale)+100);
   const safe=q=>q&&q.x>=mx&&q.x<=world.w-mx&&q.y>=my&&q.y<=world.h-my&&!world.isBlocked(q.x,q.y,22);
   const link=linksFor(world).find(l=>l.routeId===gate.routeId&&l.destination===gate.destination);
   if(!link)return null;
   if(world.continentProfile){
     // New realm approach paths end at the exact edge anchor; search inward
     // along that path rather than landing blindly off-road in dense trees.
     const roads=world.paths.filter(line=>Math.hypot(line.at(-1)[0]-link.x,line.at(-1)[1]-link.y)<1);
     for(const road of roads){
       const a=road.at(-1),b=road.at(-2),dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
       for(let d=160;d<=Math.min(length,2500);d+=80){
         const q={x:a[0]+dx*d/length,y:a[1]+dy*d/length};
         if(safe(q))return q;
       }
     }
   }
   // Haven geometry is not modified; choose a nearby clear interior position.
   const x=Math.max(mx+50,Math.min(world.w-mx-50,gate.x)),y=Math.max(my+50,Math.min(world.h-my-50,gate.y+112));
   const at=findClear(world,x,y,22);
   return safe(at)&&Math.hypot(at.x-gate.x,at.y-gate.y)<=3000?at:null;
 }
 function seedFor(seed,dest){
   if(dest==='verdant')return ((seed||1)^0x65726461)>>>0;
   if(dest==='isle')return ((seed||1)^0x68617665)>>>0;
   let hash=2166136261;
   for(const c of dest)hash=Math.imul(hash^c.charCodeAt(0),16777619);
   return ((seed||1)^hash)>>>0;
 }
 RS.ContinentTravel={linksFor,createGates,validate,id,seedFor,arrival};
})();
