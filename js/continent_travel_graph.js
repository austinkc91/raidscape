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
 // Attempt 2 — Verdant Marches physical pilot: the native world is
 // 48000x32000 (region.physicalBounds), so this region's five authored gate
 // anchors are fixed at physical scale instead of the 24k atlas projection.
 // Attempt 31 — Stormfang Coast / Frostveil Crown physical activation: the
 // six reviewed boundary sides of the two newly physical regions are fixed at
 // their exact authored physical anchors. Counterpart regions (Verdant and
 // every legacy atlas side) keep their exact previous atlas-side landings.
 // Aurora Wilds / Starfall Expanse physical activation: only the seven
 // reviewed sides of the two new physical regions move to their exact
 // authored physical anchors. Every reciprocal counterpart (frost route-3,
 // storm, isle, ash, dread and all legacy sides) keeps its exact previous
 // landing. The guard below is per-region (physicalActive), never the prior
 // storm/frost pair's global truthiness.
 const PHYSICAL_GATES={
   verdant:{'route-2':[17172,400],'route-4':[40196,400],'route-11':[47600,25500],'route-12':[15784,31600],'route-13':[31128,31600]},
   storm:{'route-1':[47600,15498],'route-2':[29784,31600]},
   frost:{'route-1':[400,17688],'route-3':[47600,18116],'route-4':[6558,31600],'route-5':[30638,31600]},
   aurora:{'route-3':[400,15090],'route-6':[47600,19758],'route-7':[14594,31600],'route-8':[33068,31600]},
   star:{'route-6':[400,13496],'route-9':[13512,31600],'route-10':[22484,31600]}
 };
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
   const phys=atlas==='verdant'||RS.ContinentRuntime?.physicalActive?.(atlas)
     ? PHYSICAL_GATES[atlas] : null;
   const links=[];
   for(const edge of D().connectionsFor(atlas)){
     if(!Array.isArray(edge.regionIds)||edge.regionIds.length!==2||!edge.regionIds.includes(atlas))continue;
     const other=edge.regionIds.find(v=>v!==atlas),dest=D().getRegion(other);if(!dest)continue;
     let at=position(r,edge);
     // Preserve the existing exact browser-verified pair's landing positions.
     if(edge.id==='route-11'){
       if(atlas==='haven')at={x:429,y:3939};
     }
     if(phys&&phys[edge.id])at={x:phys[edge.id][0],y:phys[edge.id][1]};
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
 // Whispered wayfinder: plan the shortest legal route between two regions.
 // Pure read-only planning over authored links and the real progression gate;
 // never moves the player, mutates the Save or bypasses any lock.
 function routePlan(from,to){
   if(typeof from!=='string'||typeof to!=='string')return {ok:false,steps:[],code:'unknown',reason:'Unknown route.'};
   const f=nativeId(from),t=nativeId(to);
   const fr=D()?.getRegion(atlasId(f));
   if(!fr||fr.id!==atlasId(f))return {ok:false,steps:[],code:'unknown',reason:'Unknown region.'};
   const tr=D()?.getRegion(atlasId(t));
   if(!tr||tr.id!==atlasId(t))return {ok:false,steps:[],code:'unknown',reason:'Unknown region.'};
   if(f===t)return {ok:true,steps:[],blocked:null}; // same region (incl. Haven alias): nothing to do
   const prog=P();
   const gate=id=>{const c=prog?prog.entryCheck(id):null;return c&&c.ok?c:{ok:false,code:(c&&c.code)||'unavailable',reason:(c&&c.reason)||'Travel unavailable.'};};
   // BFS over links; with legal=true only eligible destinations extend the path.
   const bfs=legal=>{
     const prev=new Map([[f,null]]);
     const q=[f];
     for(let i=0;i<q.length&&!prev.has(t);i++){
       const at=q[i];
       for(const l of travelLinks(at)){
         if(prev.has(l.destination))continue;
         if(legal&&!gate(l.destination).ok)continue;
         prev.set(l.destination,{source:l.source,destination:l.destination,routeId:l.routeId,kind:l.kind});
         q.push(l.destination);
       }
     }
     return prev;
   };
   const legal=bfs(true);
   if(legal.has(t)){
     const steps=[];
     for(let cur=t;;){const s=legal.get(cur);if(!s)break;steps.unshift(s);cur=s.source;}
     return {ok:true,steps,blocked:null};
   }
   // No legal route. The blocked frontier must be the FIRST inaccessible region
   // on the candidate shortest target-directed path (never an off-route neighbor):
   // walk the locks-ignored shortest path from the source and stop at its first
   // real gate failure, reporting the exact native reason and no fake steps.
   const any=bfs(false);
   if(!any.has(t))return {ok:false,steps:[],blocked:{regionId:t,code:'unreachable',reason:'No legal route to this region.'}};
   const path=[];
   for(let cur=t;cur!==f;){const s=any.get(cur);if(!s||!s.destination)break;path.unshift(s.destination);cur=s.source;}
   for(const id of path){
     const c=gate(id);
     if(!c.ok)return {ok:false,steps:[],blocked:{regionId:id,code:c.code,reason:c.reason}};
   }
   return {ok:false,steps:[],blocked:{regionId:t,code:'unreachable',reason:'No legal route to this region.'}};
 }
 RS.ContinentTravelGraph=Object.freeze({travelLinks,travelCheck,approaches,routePlan});
})();
