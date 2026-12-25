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
     // Stormfang's route-2 Verdant gate's authored road stays walkable past
     // the legacy 2500u search (first safe point ~2800u); there, extend to
     // 3000u but only accept a landing whose direct segment to the actual
     // gate is body22 clear when sampled every <=5u. All other routes keep
     // the exact legacy range and checks.
     const returnRoad=id(world)==='storm'&&link.routeId==='route-2'&&gate.destination==='verdant';
     const roadClear=q=>{
       const n=Math.ceil(Math.hypot(gate.x-q.x,gate.y-q.y)/5);
       for(let i=0;i<=n;i++)if(world.isBlocked(q.x+(gate.x-q.x)*i/n,q.y+(gate.y-q.y)*i/n,22))return false;
       return true;
     };
     const roads=world.paths.filter(line=>Math.hypot(line.at(-1)[0]-link.x,line.at(-1)[1]-link.y)<1);
     for(const road of roads){
       const a=road.at(-1),b=road.at(-2),dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
       for(let d=160;d<=Math.min(length,returnRoad?3000:2500);d+=80){
         const q={x:a[0]+dx*d/length,y:a[1]+dy*d/length};
         if(!safe(q))continue;
         if(returnRoad&&(Math.hypot(q.x-gate.x,q.y-gate.y)>3000||!roadClear(q)))continue;
         return q;
       }
     }
   }
   // Haven geometry is not modified; choose a nearby clear interior position.
   const x=Math.max(mx+50,Math.min(world.w-mx-50,gate.x)),y=Math.max(my+50,Math.min(world.h-my-50,gate.y+112));
   const at=findClear(world,x,y,22);
   const hq=safe(at)&&Math.hypot(at.x-gate.x,at.y-gate.y)<=3000?at:null;
   // The legacy margin band is stricter than the 3D rig's real clamp at wide
   // userZooms, so some edge gates have no landing spot above. Only in that
   // null case, search bounded inward candidates that pass the production
   // camera's actual framing (2D fallback + mirrored 3D foot/head projection).
   // Safety checks are added, never weakened; roads stay preferred.
   return hq||wideArrival(world,gate,link,viewW,viewH,userZoom);
  }
  // Mirrors Scene3D.syncCamera/_projectWorld (PITCH 44deg, FOV 42, BASE_DIST
  // 410, LOOK_AHEAD 40, fixed north-up yaw) plus the 2D fallback framing, so a
  // candidate is only accepted when the player is actually on-screen for all
  // four aim directions at the real phone viewport.
  function wideArrival(world,gate,link,viewW,viewH,userZoom){
   if(!RS.Camera||!RS.ContinentRuntime||!RS.CFG)return null;
   const W=viewW||844,H=viewH||390,uz=Math.max(.1,userZoom||1);
   const ground=(x,y)=>world.continentProfile?RS.ContinentRuntime.sampleHeight(x,y,world.continentProfile):0;
   const PITCH=44*Math.PI/180,HALF=21*Math.PI/180,BASE=410,LA=40;
   const frameOK=(cx,cy,qx,qy,gy)=>{
    const dist=BASE/uz,t=Math.tan(HALF),asp=W/Math.max(1,H);
    const g0=ground(cx,cy),back=dist*Math.cos(PITCH),la=LA/uz;
    const px=cx,py=g0+dist*Math.sin(PITCH),pz=cy+back;
    let fx=cx-px,fy=g0-py,fz=(cy-la)-pz;const fl=Math.hypot(fx,fy,fz);
    if(fl<1e-6)return false;fx/=fl;fy/=fl;fz/=fl;
    let rx=-fz,rz=fx;const rl=Math.hypot(rx,rz);if(rl<1e-6)return false;rx/=rl;rz/=rl;
    const ux=-rz*fy,uy=rz*fx-rx*fz,uz2=rx*fy;
    for(const h of [gy,gy+65]){
     const vx=qx-px,vy=h-py,vz=qy-pz;
     const zv=vx*fx+vy*fy+vz*fz;if(zv<=20||zv>=6000)return false;
     const xv=vx*rx+vz*rz,yv=vx*ux+vy*uy+vz*uz2;
     const sx=(xv/(zv*t*asp)+1)*.5*W,sy=(1-yv/(zv*t))*.5*H;
     if(!(sx>=16&&sx<=W-16&&sy>=16&&sy<=H-16))return false;
    }
    return true;
   };
   const visible=q=>{
    if(!q||!Number.isFinite(q.x)||!Number.isFinite(q.y))return false;
    if(q.x<40||q.x>world.w-40||q.y<40||q.y>world.h-40)return false;
    if(world.isBlocked(q.x,q.y,22))return false;
    if(Math.hypot(q.x-gate.x,q.y-gate.y)>3000)return false;
    const gy=ground(q.x,q.y);
    for(const aim of [0,Math.PI/2,Math.PI,-Math.PI/2]){
     const cam=new RS.Camera({defaultZoom:uz});cam.snap(q.x,q.y);
     cam.update(30,{x:q.x,y:q.y,vx:0,vy:0},aim,RS.CFG.camera.lookAhead,world,W,H);
     const fb=[W/2+(q.x-cam.x)*cam.zoom,H/2+(q.y-cam.y)*cam.zoom];
     if(!(fb[0]>=16&&fb[0]<=W-16&&fb[1]>=16&&fb[1]<=H-16))return false;
     if(!frameOK(cam.x,cam.y,q.x,q.y,gy))return false;
    }
    return true;
   };
   let best=null;
   const consider=(q,road)=>{
    if(!visible(q))return;
    const score=(road?0:1e5)+Math.hypot(q.x-gate.x,q.y-gate.y);
    if(!best||score<best.score)best={x:q.x,y:q.y,score};
   };
   if(world.continentProfile){
    const roads=world.paths.filter(line=>Math.hypot(line.at(-1)[0]-link.x,line.at(-1)[1]-link.y)<1);
    for(const road of roads){
     const a=road.at(-1),b=road.at(-2),dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
     if(length<1)continue;
     for(let d=80;d<=Math.min(length,2900);d+=80)consider({x:a[0]+dx*d/length,y:a[1]+dy*d/length},true);
    }
   }
   const ix=Math.sign(world.w/2-gate.x)||1,iy=Math.sign(world.h/2-gate.y)||1;
   for(let ox=0;ox<=3000;ox+=140)for(let oy=-1600;oy<=1600;oy+=140){
    const qx=gate.x+ix*ox,qy=gate.y+iy*oy;
    if(Math.hypot(qx-gate.x,qy-gate.y)<=3000)consider({x:qx,y:qy},false);
   }
   return best?{x:best.x,y:best.y}:null;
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
