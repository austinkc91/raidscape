// Native ordered campaign encounters. Checkpoints and one-time rewards only
// become durable on a successful native extraction.
(function(){
 'use strict';const RS=window.RS=window.RS||{};
 const REWARDS=Object.freeze({'aurora-raid':{id:'coolant',count:5},'ash-raid':{id:'rare_core',count:2},'obs-raid':{id:'runite_bar',count:4},'abyss-raid':{id:'void_core',count:1}});
 function plans(){return (RS.ContinentData?.manifest?.raids||[]).flatMap(c=>{
   const steps=[];for(const b of c.bossChain){const e=RS.ContinentProgression.encounterDefs(b.regionId),d=e?.dungeons?.[0];if(!d||e.bossLair.id!==b.bossPlaceId||!RS.ENEMY_TYPES[d.boss]?.boss)return [];
     steps.push({regionId:b.regionId,type:'dungeon',id:d.id,name:d.name+' sanctum',boss:d.boss,x:d.x,y:d.y});
     steps.push({regionId:b.regionId,type:'lair',id:b.bossPlaceId,name:b.name,boss:e.bossArchetype,x:e.bossLair.x,y:e.bossLair.y});}
   const reward=REWARDS[c.id],end=c.bossChain[c.bossChain.length-1],pool=RS.ContinentProgression.lootPool(end.regionId);if(!reward||!RS.ITEMS[reward.id]||!pool?.catalogItemIds.includes(reward.id))return [];return [{id:c.id,name:c.name,regionId:c.regionId,entrancePlaceId:c.entrancePlaceId,requiredRegions:c.requiredRegions.slice(),minLevel:c.minLevel,steps,reward:{...reward}}];
 });}
 function get(id){return plans().find(p=>p.id===id)||null;}
 function context(){return {save:RS.Save,skills:RS.Skills,isPlayable:id=>!!RS.ContinentRuntime?.getProfile(id)};}
 function check(id,ctx=context()){const p=get(id);if(!p)return {ok:false,reason:'Unknown campaign.'};if(RS.ContinentProgression.combatLevel(ctx.skills)<p.minLevel)return {ok:false,reason:'Requires combat level '+p.minLevel+'.'};
   for(const region of p.requiredRegions){const c=RS.ContinentProgression.entryCheck(region,ctx);if(!c.ok)return c;}return {ok:true,plan:p};}
 function checkpoint(id){const p=get(id),r=RS.Save.data.continentCampaigns?.[id];return p&&r&&Number.isInteger(r.stage)&&r.stage>=0&&r.stage<=p.steps.length?r.stage:0;}
 function stateFor(id){const p=get(id),stage=checkpoint(id);return p?{id,stage,baseStage:stage,complete:stage===p.steps.length,finalized:false}:null;}
 function restore(raid){const id=RS.Save.data.activeContinentCampaign;if(id&&check(id).ok&&!stateFor(id)?.complete)raid.continentCampaign=stateFor(id);}
 function gate(world,findClear){if(!world||world.isDungeon||!world.continentProfile)return null;const p=plans().find(x=>x.regionId===world.region?.id);if(!p)return null;
   const old=world.containers.find(c=>c.continentCampaign===p.id);if(old)return old;const point=(world.continentProfile.places||[]).find(q=>q&&q.id===p.entrancePlaceId&&q.role==='raid');if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))return null;
   const at=findClear(world,point.x,point.y,24);if(!at||world.isBlocked(at.x,at.y,22))return null;
   const c={type:'dungeon',name:p.name+' · Campaign',icon:'key',portal:true,portalKind:'enter',continentCampaign:p.id,x:at.x,y:at.y,w:0,h:0,r:72,solid:false,seed:0,tier:3,regionId:p.regionId,zoneId:'campaign:'+p.id,state:'closed',items:[],glintRank:0,glintColor:'#d6aaff',glow:'#d6aaff',locked:false,lockedDenyT:0,searchTime:0,searchT:0,popT:0,breakable:false,broken:false,keyCache:false,journal:false,isPortal:true,source:null};
   world.containers.push(c);world.landmarkFx.push({type:'cave',kind:'cave',x:c.x,y:c.y,color:c.glow,name:c.name});return c;}
 function begin(raid,world,player,portal){const id=portal?.continentCampaign,p=get(id);if(!p||raid.state!=='active'||world.isDungeon||world.region?.id!==p.regionId||!world.containers.includes(portal)||!player.alive||Math.hypot(player.x-portal.x,player.y-portal.y)>portal.r+45)return {ok:false,reason:'Approach the campaign entrance.'};
   const allowed=check(id);if(!allowed.ok)return allowed;const s=stateFor(id);if(s.complete)return {ok:false,reason:p.name+' already completed. Native encounters remain repeatable.'};
   if(raid.continentCampaign?.id===id)return {ok:true,reason:describe(raid)};
   if(raid.continentCampaign&&raid.continentCampaign.stage>raid.continentCampaign.baseStage)return {ok:false,reason:'Extract to secure current campaign progress before switching.'};
   raid.continentCampaign=s;return {ok:true,reason:describe(raid)};}
 function describe(raid){const s=raid?.continentCampaign,p=s&&get(s.id);if(!p)return '';if(s.stage>=p.steps.length)return p.name+' · All encounters cleared. Extract to claim.';
   const next=p.steps[s.stage],r=RS.ContinentData.getRegion(next.regionId);return p.name+' · '+s.stage+'/'+p.steps.length+' · '+(r?.name||next.regionId)+': '+next.name+' · Extract to checkpoint';}
 function onDeath(raid,enemy,world,combat){const s=raid?.continentCampaign,p=s&&get(s.id),next=p?.steps[s.stage];
   if(!next||s.finalized||raid.state!=='active'||!enemy||enemy.alive!==false||!enemy.def?.boss||enemy.kind!==next.boss||!combat?.enemies?.includes(enemy)||combat.world!==world||world.region?.id!==next.regionId||enemy._unassistedNpcKill===true)return false;
   if(next.type==='dungeon'){if(!world.isDungeon||!world.isBottomFloor||!world.bossSlain||world.id!==next.id||enemy.camp?.id!==next.id+'_sanctum')return false;}
   else if(world.isDungeon||enemy.lair?.id!==next.id||!enemy.lair.slain||!world.bossLairs?.includes(enemy.lair))return false;s.stage++;return true;}
 function finish(raid,outcome,opts){const s=raid?.continentCampaign,p=s&&get(s.id);if(!p||s.finalized||outcome!=='extracted'||raid.state!=='extracted')return null;
   const join=!!(opts&&opts.join);
   if(join!==RS.Save.txOpen())return null;
   if(s.baseStage!==checkpoint(s.id)||s.stage<s.baseStage||s.stage>p.steps.length||checkpoint(s.id)===p.steps.length)return null;const done=s.stage===p.steps.length;
   if(join){
     // 31campaign-atomic — staged inside the caller's open outer extraction
     // transaction: the earned checkpoint and the exact one-time native reward
     // are plain deferred profile writes, durable only with the single outer
     // commit. No finalized state is published here; the caller finalizes only
     // after the real durable commit, and any staged failure fails the whole
     // settlement closed so a storage retry settles everything exactly once.
     try{const records=RS.Save.data.continentCampaigns||(RS.Save.data.continentCampaigns={});records[s.id]={stage:s.stage};RS.Save.data.activeContinentCampaign=done?null:s.id;
       if(done){const before=RS.Save.stashCount(p.reward.id);RS.Save.addToStash([p.reward],true);if(RS.Save.stashCount(p.reward.id)!==before+p.reward.count)throw new Error('Campaign reward was not credited');}
     }catch(e){return {ok:false,reason:'Campaign checkpoint could not be saved. No campaign reward was granted.'};}
     return {ok:true,done,name:p.name,stage:s.stage,goal:p.steps.length,reward:done?p.reward:null};}
   RS.Save.txBegin();try{const records=RS.Save.data.continentCampaigns||(RS.Save.data.continentCampaigns={});records[s.id]={stage:s.stage};RS.Save.data.activeContinentCampaign=done?null:s.id;
     if(done){const before=RS.Save.stashCount(p.reward.id);RS.Save.addToStash([p.reward],true);if(RS.Save.stashCount(p.reward.id)!==before+p.reward.count)throw new Error('Campaign reward was not credited');}
     if(!RS.Save.txCommit()){RS.Save.txAbort();return {ok:false,reason:'Campaign checkpoint could not be saved. No campaign reward was granted.'};}
   }catch(e){RS.Save.txAbort();return {ok:false,reason:'Campaign checkpoint could not be saved. No campaign reward was granted.'};}
   s.finalized=true;return {ok:true,done,name:p.name,stage:s.stage,goal:p.steps.length,reward:done?p.reward:null};}
 // Publishes the finalized campaign state ONLY after the outer settlement's
 // single durable commit has actually landed (joined finishes above never
 // finalize themselves).
 function finalize(raid){const s=raid?.continentCampaign;if(s&&!s.finalized)s.finalized=true;}
 function nextTrail(world,dest){const graph=RS.ContinentTravelGraph,from=world.region?.id;if(!graph||!from||!dest)return null;const used=new Set([from]),q=[[from,null]];
   for(let i=0;i<q.length;i++){const [id,first]=q[i];for(const l of graph.travelLinks(id)){if(used.has(l.destination)||!RS.ContinentRuntime.gate(l.destination).ok)continue;const gate=first||l;if(l.destination===dest)return world.containers.find(x=>x.continentTravel&&x.routeId===gate.routeId&&x.destination===gate.destination)||null;used.add(l.destination);q.push([l.destination,gate]);}}return null;}
 function nearestOpenExit(raid){const zones=raid?.zones;if(!raid||!Array.isArray(zones)||raid._px==null||raid._py==null)return null;
   let best=null,bd=Infinity;for(const z of zones){if(!z||!z.open)continue;const d=Math.hypot(raid._px-z.x,raid._py-z.y);if(d<bd){bd=d;best=z;}}return best;}
 function status(raid,world){const s=raid?.continentCampaign,p=s&&get(s.id);if(!p)return null;const n=p.steps[s.stage];let target=null;
   if(!n)target=nearestOpenExit(raid);
   else if(n.regionId===world.region?.id){
     if(!world.isDungeon){
       if(n.type==='dungeon')target=(world.containers||[]).find(c=>c&&c.portal&&c.dungeonId===n.id)||{x:n.x,y:n.y};
       else if(n.type==='lair')target=(world.bossLairs||[]).find(l=>l&&l.id===n.id)||{x:n.x,y:n.y};
       else target={x:n.x,y:n.y};
     }else if(world.id===n.id&&n.type==='dungeon')target=world.isBottomFloor?world.sanctumCamp:world.stairsDown;else target=world.stairsUp||world.exit;}
   else if(n)target=world.isDungeon?(world.stairsUp||world.exit):nextTrail(world,n.regionId);
   return {text:describe(raid),stage:s.stage,goal:p.steps.length,target};}
 function stripHud(raid){if(!raid||!Array.isArray(raid.objectives))return;for(let i=raid.objectives.length-1;i>=0;i--){const id=raid.objectives[i].id;if(id==='continent-campaign'||id==='continent-campaign-secure')raid.objectives.splice(i,1);}if(raid.pinnedObjectiveId==='continent-campaign'||raid.pinnedObjectiveId==='continent-campaign-secure')raid.pinnedObjectiveId=null;}
 function syncHud(raid,world){const pin=raid?.pinnedObjectiveId;stripHud(raid);const st=status(raid,world);if(!st||!raid?.objectives)return;
   const o={id:'continent-campaign',title:st.text,short:st.text,progress:st.stage,goal:st.goal,done:false,rewardCoins:0,rewardXp:null,rewardMat:null};
   if(st.stage===st.goal){Object.defineProperty(o,'targetX',{enumerable:true,configurable:true,get(){const z=nearestOpenExit(raid);return z?z.x:undefined;}});Object.defineProperty(o,'targetY',{enumerable:true,configurable:true,get(){const z=nearestOpenExit(raid);return z?z.y:undefined;}});}
   else if(st.target){o.targetX=st.target.x;o.targetY=st.target.y;}
   raid.objectives.push(o);
   // Optional choice: an earned intermediate stage not yet extracted. Extracting
   // now banks the earned checkpoint; no extra coins/items/XP, no auto pin or travel.
   const s=raid?.continentCampaign,p=s&&get(s.id);let secure=null;
   if(p&&s&&raid.state==='active'&&s.stage>s.baseStage&&s.stage<p.steps.length){
     const label='Extract now to secure earned '+p.name+' checkpoint ('+s.stage+'/'+p.steps.length+')';
     secure={id:'continent-campaign-secure',title:label,short:label,progress:s.stage,goal:p.steps.length,done:false,rewardCoins:0,rewardXp:null,rewardMat:null};
     Object.defineProperty(secure,'targetX',{enumerable:true,configurable:true,get(){const z=nearestOpenExit(raid);return z?z.x:undefined;}});Object.defineProperty(secure,'targetY',{enumerable:true,configurable:true,get(){const z=nearestOpenExit(raid);return z?z.y:undefined;}});
     raid.objectives.push(secure);}
   if((pin==='continent-campaign'&&o)||(pin==='continent-campaign-secure'&&secure))raid.pinnedObjectiveId=pin;}
 RS.ContinentCampaigns=Object.freeze({plans,get,check,checkpoint,restore,gate,begin,describe,onDeath,finish,finalize,status,syncHud,stripHud});
})();
