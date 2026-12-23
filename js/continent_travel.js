// Native two-region crossing contract. One active Raid and inventory, with
// a bounded region cache for already-visited worlds. Other regions remain gated.
(function(){
 'use strict';
 const RS=window.RS=window.RS||{};
 const links=Object.freeze({
   isle:{destination:'verdant',x:429,y:3939,name:'Western Trail · Verdant Marches'},
   verdant:{destination:'isle',x:23800,y:12750,name:'Eastern Trail · Haven Kingdom'}
 });
 function id(world){return world&&world.region&&world.region.id||'isle';}
 function linkFor(world){return !world||world.isDungeon?null:links[id(world)]||null;}
 function createGate(world,findClear){
   const link=linkFor(world); if(!link)return null;
   const old=(world.containers||[]).find(c=>c.continentTravel);
   if(old)return old;
   const at=findClear(world,link.x,link.y,24);
   if(!at || world.isBlocked(at.x,at.y,22))return null;
   const gate={type:'dungeon',name:link.name,icon:'key',portal:true,portalKind:'enter',
     continentTravel:true,destination:link.destination,x:at.x,y:at.y,w:0,h:0,r:72,solid:false,
     seed:0,tier:1,regionId:id(world),zoneId:'continent-gate:'+id(world),state:'closed',items:[],
     glintRank:0,glintColor:'#bce6a0',glow:'#bce6a0',locked:false,lockedDenyT:0,searchTime:0,searchT:0,popT:0,
     breakable:false,broken:false,keyCache:false,journal:false,isPortal:true,source:null};
   world.containers.push(gate);
   world.landmarkFx.push({type:'cave',kind:'cave',x:gate.x,y:gate.y,color:gate.glow,name:gate.name});
   return gate;
 }
 function validate(world,player,portal){
   const link=linkFor(world);
   if(!link||!player||!player.alive||!portal||!portal.continentTravel||
     portal.destination!==link.destination||!(world.containers||[]).includes(portal)||
     Math.hypot(player.x-portal.x,player.y-portal.y)>portal.r+45)
     return {ok:false,reason:'Approach the travel gate first.'};
   return RS.ContinentRuntime.gate(link.destination);
 }
 RS.ContinentTravel={linkFor,createGate,validate,id};
})();
