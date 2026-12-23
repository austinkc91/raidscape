const {chromium}=require('playwright');
const fs=require('node:fs');const assert=require('node:assert/strict');
const browserPath=process.env.CHROME_PATH;
const base=process.env.GAME_URL||'http://127.0.0.1:8812';
(async()=>{
 const browser=await chromium.launch({executablePath:browserPath,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 await page.addInitScript(()=>{
   const real=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);let held=[],released=false,seq=10000000;
   window.requestAnimationFrame=cb=>{if(released)return real(cb);const id=seq++;held.push({id,cb});return id;};
   window.cancelAnimationFrame=id=>{if(released)cancel(id);else held=held.filter(q=>q.id!==id);};
   window.__resumeNativeFrames=()=>{released=true;const queue=held;held=[];for(const q of queue)real(q.cb);};
 });
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.stack);});
 page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text().slice(0,400));});
 await page.goto(base,{waitUntil:'domcontentloaded',timeout:90000});
 await page.waitForFunction(()=>window.__game?.deploy&&window.__game?.titleWorld,undefined,{timeout:180000,polling:100});
 console.log('BOOT',await page.evaluate(()=>({screen:__game.screen,profile:!!RS.ContinentRuntime.getProfile('verdant'),regions:RS.Regions.list.map(r=>r.id),gate:RS.ContinentRuntime.gate('verdant'),webgl:!!RS.Scene3D?.ready})));
 const blocked=await page.evaluate(()=>{const before=JSON.stringify(RS.Save.data); const ok=__game.deploy({region:'verdant',seed:424}); return {ok,unchanged:JSON.stringify(RS.Save.data)===before}});
 assert.deepEqual(blocked,{ok:false,unchanged:true});
 await page.evaluate(()=>{RS.Save.completeOnboarding();for(const id of ['attack','strength','defence','hitpoints','magic','ranged']) RS.Save.data.skills[id].xp=50000; RS.Save.markDiscovered('village:abbey'); RS.Save.save();});
 const allowed=await page.evaluate(()=>RS.ContinentRuntime.gate('verdant'));
 assert.equal(allowed.ok,true);console.log('GATE',allowed);
 await page.evaluate(()=>document.querySelector('#deploy').click());
 await page.waitForFunction(()=>__game.screen==='base',undefined,{polling:100});
 console.log('HOME',await page.evaluate(()=>!document.querySelector('#base-deploy').disabled));
 await page.evaluate(()=>document.querySelector('#base-deploy').click());
 await page.waitForFunction(()=>__game.screen==='select',undefined,{polling:100});
 const legacyMap=await page.evaluate(()=>{document.querySelector('#select-drop-map-btn').click();const open=RS.Discovery.isMapOpen();RS.Discovery.closeMap();return open});
 assert.equal(legacyMap,true);
 await page.evaluate(()=>document.querySelector('[data-region="verdant"]').click());
 const pickMap=await page.evaluate(()=>{
   const before=RS.Front.state.spawnId;
   document.querySelector('#select-drop-map-btn').click();
   const atlas=!document.querySelector('#select-continent-atlas').hidden;
   const bad=RS.Discovery.isMapOpen(),label=document.querySelector('#select-drop-map-btn').textContent;
   RS.Discovery.toggleMap();
   return {atlas,bad,label,closed:document.querySelector('#select-continent-atlas').hidden,unchanged:RS.Front.state.spawnId===before}
 });
 console.log('SELECT_MAP',pickMap);
 assert.deepEqual(pickMap,{atlas:true,bad:false,label:'CONTINENT ATLAS',closed:true,unchanged:true});
 console.log('SELECT',await page.evaluate(()=>[document.querySelector('#select-dock-region').textContent,document.querySelector('#select-dock-spawn').textContent]));
 await page.evaluate(()=>document.querySelector('#select-deploy').click());
 await page.waitForFunction(()=>__game.screen==='raid'&&__game.world?.continentProfile,undefined,{timeout:180000,polling:100});
 console.log('WORLD',await page.evaluate(()=>({region:__game.world.region.id,spawn:__game.world.spawn,w:__game.world.w,h:__game.world.h,props:__game.world.props.length,loot:__game.world.containers.length,nodes:__game.world.nodes.length,zones:__game.raid.zones,biome:__game.world.biomeAt(__game.player.x,__game.player.y).name,errors:[] })));
 const travel=await page.evaluate(()=>{
   const g=__game,w=g.world,raid=g.raid,inv=g.inventory,player=g.player;
   inv.add('ore',1);const before=JSON.stringify(inv.items),hp=player.hp,mana=player.mana,t=raid.timeLeft;
   const gate=w.containers.find(c=>c.continentTravel);if(!gate)return {error:'no gate'};
   // First deny cross-region portal when player is still at spawn.
   g.lootSys.near=gate;g.lootSys.tryInteract();const farDenied=g.world===w;
   const snapshot=w.containers.find(c=>!c.portal);snapshot.state='empty';snapshot.items=[];
   function use(){const c=g.world.containers.find(c=>c.continentTravel);g.debugTeleport(c.x,c.y);g.lootSys.near=c;g.lootSys.tryInteract();}
   const beforeOther=RS.Save.getExplored('isle');
   const originalSwap=RS.Raiders.regionSwap;let fault=true;
   RS.Raiders.regionSwap=function(ctx){originalSwap(ctx);if(fault){fault=false;throw Error('fixture: fail after raider state swap')}};
   use();
   const faultRestored=g.world===w&&g.raid===raid&&g.inventory===inv&&JSON.stringify(inv.items)===before&&g.combat.world===w;
   const fogFlushed=RS.Save.getExplored('verdant').length>0&&RS.Save.getExplored('isle')===beforeOther;
   RS.Raiders.regionSwap=originalSwap;
   use();const haven=g.world,first=haven.region.id;
   use();const back=g.world===w,empty=snapshot.state==='empty'&&w.containers.includes(snapshot);
   return {farDenied,faultRestored,fogFlushed,first,back,empty,raidSame:g.raid===raid,invSame:g.inventory===inv,playerSame:g.player===player,itemsSame:JSON.stringify(inv.items)===before,hpSame:player.hp===hp,manaSame:player.mana===mana,timerSame:raid.timeLeft===t};
 });
 console.log('ROUND_TRIP',travel);
 assert.deepEqual(travel,{farDenied:true,faultRestored:true,fogFlushed:true,first:'isle',back:true,empty:true,raidSame:true,invSame:true,playerSame:true,itemsSame:true,hpSame:true,manaSame:true,timerSame:true});
 await page.evaluate(()=>__resumeNativeFrames());
 await page.waitForTimeout(1800);
 await page.screenshot({path:'../continent-verdant-844x390.png'});
 const data=await page.evaluate(async()=>{const g=__game,w=g.world; const pts=[];let last=performance.now();await new Promise(resolve=>{function f(t){pts.push(t-last);last=t;if(pts.length>=12)resolve();else requestAnimationFrame(f)}requestAnimationFrame(f)});pts.shift();pts.sort((a,b)=>a-b);return {p50:pts[Math.floor(pts.length*.5)],p95:pts[Math.floor(pts.length*.95)],spawn:w.spawn,nodes:w.nodes.length,containers:w.containers.length,blocked:w.isBlocked(w.spawn.x,w.spawn.y,22),bounds:[w.w,w.h],profile:w.continentProfile?.id};});
 console.log('FRAME',data); assert.equal(data.blocked,false);assert.ok(data.nodes>0&&data.containers>0);assert.equal(data.profile,'verdant');
 const mapProof=await page.evaluate(()=>{
   let forbidden=0;
   const old=[];
   for(const [m,k] of [['WorldRoads','drawAtlasOverlay'],['WorldRoads','drawAtlasBridgeLabels'],['WorldWaterways','drawMapOverlay'],['WorldRiskLayout','drawMapOverlay']]){
     const f=RS[m][k];old.push([m,k,f]);RS[m][k]=function(...args){forbidden++;return f.apply(this,args)};
   }
   __game.openWorldMap();
   const text=document.querySelector('#map-list').textContent;
   const p=RS.SpawnUnlocks.computeBiomeProgress(__game.world);
   for(const [m,k,f] of old)RS[m][k]=f;
   return {forbidden,text,biomes:p.biomes.map(b=>b.name),total:p.total,biomeTotal:p.biomes.reduce((n,b)=>n+b.total,0)};
 });
 console.log('REGIONAL_MAP',mapProof);
 assert.equal(mapProof.forbidden,0);
 assert.deepEqual(mapProof.biomes,['Verdant Marches']);
 assert.equal(mapProof.total,mapProof.biomeTotal);
 assert.match(mapProof.text,/Verdant Marches/);
 assert.match(mapProof.text,/Briar Gate/);
 assert.doesNotMatch(mapProof.text,/Oldwood|Frostpeak|Mirebog|Ruined Haven|Silverwater|Gate Spawns/);
 await page.screenshot({path:'../continent-verdant-map-844x390.png'});
 await page.evaluate(()=>{__game.closeWorldMap();const g=__game,z=g.raid.zones[0];g.debugTeleport(z.x,z.y);g.inventory.add('ore',1);});
 const before=await page.evaluate(()=>({stash:RS.Save.stashCountAny('ore'),raids:RS.Save.data.stats?.raids||0}));
 // The actual native extraction state machine uses game seconds. A synthetic
 // loop advances it deterministically on this CPU-only test computer; the next
 // unmodified native frame performs real finishRaid/recordRaid.
 await page.evaluate(()=>{const g=__game;for(let i=0;i<400&&g.raid.state==='active';i++)g.raid.update(.05,g.player,false);});
 await page.waitForFunction(()=>__game.screen==='result',undefined,{timeout:90000,polling:100});
 const result=await page.evaluate(()=>({outcome:__game.raid.outcome,zone:__game.raid.zone.id,stash:RS.Save.stashCountAny('ore'),raidPending:!!RS.Save.data.pendingRaid,explored:RS.Save.hasExtractedZone('verdant',__game.raid.zone.id)}));
 console.log('EXTRACT_RESULT',before,result);assert.equal(result.outcome,'extracted');assert.equal(result.zone,'verdant-extract');assert.ok(result.stash>=before.stash+1);assert.equal(result.raidPending,false);assert.equal(result.explored,true);
 console.log('ERROR_COUNT',errors.length);if(errors.length)throw Error(errors.join(';'));
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
