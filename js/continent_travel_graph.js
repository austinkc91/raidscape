// Future multi-region crossing policy. No registrations, world swaps, Save
// mutations or portal creation. Runtime owns actual gate/collision/session
// proof and uses this policy only after integration.
(function(){
 'use strict';
 const RS=window.RS=window.RS||{};
 const atlasId=id=>id==='isle'?'haven':id;
 const nativeId=id=>id==='haven'?'isle':id;
 const D=()=>RS.ContinentData;
 const P=()=>RS.ContinentProgression;
 function position(r,edge){
   const [w,h]=r.localBounds,margin=200;
   // Orient the existing authored polyline from this region's center.
   const points=(edge.regionIds[0]===r.id?edge.points:edge.points.slice().reverse())
     .map(q=>[q[0]-r.origin[0],q[1]-r.origin[1]]);
   const inside=([x,y])=>x>=margin&&x<=w-margin&&y>=margin&&y<=h-margin;
   for(let i=1;i<points.length;i++){
     const a=points[i-1],b=points[i];
     if(!inside(a)||inside(b))continue;
     const dx=b[0]-a[0],dy=b[1]-a[1];
     const ts=[];
     if(dx<0)ts.push((margin-a[0])/dx);if(dx>0)ts.push((w-margin-a[0])/dx);
     if(dy<0)ts.push((margin-a[1])/dy);if(dy>0)ts.push((h-margin-a[1])/dy);
     const t=Math.min(...ts.filter(v=>v>=0&&v<=1));
     if(!Number.isFinite(t))return null;
     return {x:Math.round(a[0]+dx*t),y:Math.round(a[1]+dy*t)};
   }
   return null;
 }
 function travelLinks(id){
   const atlas=atlasId(id),r=D()?.getRegion(atlas);
   if(!r||r.id!==atlas)return [];
   const links=[];
   for(const edge of D().connectionsFor(atlas)){
     if(!Array.isArray(edge.regionIds)||edge.regionIds.length!==2||!edge.regionIds.includes(atlas))continue;
     const other=edge.regionIds.find(v=>v!==atlas),dest=D().getRegion(other);if(!dest)continue;
     let at=position(r,edge);
     // Preserve the existing exact browser-verified pair's landing positions.
     if(edge.id==='route-11'){
       if(atlas==='haven')at={x:429,y:3939};
       else if(atlas==='verdant')at={x:23800,y:12750};
     }
     if(!at)continue;
     links.push({routeId:edge.id,source:nativeId(atlas),destination:nativeId(other),kind:edge.kind,
       x:at.x,y:at.y,name:(edge.kind==='ferry'?'Ferry':'Trail')+' · '+dest.name});
   }
   return links;
 }
 // Return separate per-world approach paths; never mutate atlas, legacy
 // terrain or the shared compiled profile. Project to the nearest polyline
 // segment so the road actually connects rather than ending in a forest.
 function approaches(id,paths){
   const out=paths.map(line=>line.map(q=>q.slice()));
   if(atlasId(id)==='haven')return out; // preserves exact original Haven roads
   for(const link of travelLinks(id)){
     let best=null,dist=Infinity;
     for(const line of paths)for(let i=1;i<line.length;i++){
       const [ax,ay]=line[i-1],[bx,by]=line[i],dx=bx-ax,dy=by-ay;
       const t=Math.max(0,Math.min(1,((link.x-ax)*dx+(link.y-ay)*dy)/(dx*dx+dy*dy||1)));
       const x=ax+t*dx,y=ay+t*dy,d=Math.hypot(link.x-x,link.y-y);
       if(d<dist){dist=d;best=[x,y];}
     }
     if(best&&dist>20)out.push([best,[link.x,link.y]]);
   }return out;
 }
 function travelCheck(from,to,routeId,context={}){
   if(typeof from!=='string'||typeof to!=='string'||typeof routeId!=='string')return {ok:false,code:'route',reason:'Unknown travel route.'};
   const f=nativeId(from),t=nativeId(to);
   const link=travelLinks(f).find(x=>x.routeId===routeId&&x.destination===t);
   if(!link)return {ok:false,code:'route',reason:'No authored connection to this region.'};
   const source=P()?.entryCheck(f,context);
   if(!source||!source.ok)return Object.assign({},source||{ok:false,reason:'Source region unavailable.'},{source:true});
   const check=P()?.entryCheck(t,context);
   if(!check||!check.ok)return check||{ok:false,code:'unavailable',reason:'Travel unavailable.'};
   return Object.assign({},check,{link});
 }
 RS.ContinentTravelGraph=Object.freeze({travelLinks,travelCheck,approaches});
})();
