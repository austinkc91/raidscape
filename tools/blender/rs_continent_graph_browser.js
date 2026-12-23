'use strict';
const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const out=process.env.PROOF_DIR||'../continent-graph-browser-proof';
fs.mkdirSync(out,{recursive:true});
const base=process.env.GAME_URL||'http://127.0.0.1:8824';
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  let errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message)});
  page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text().slice(0,300))});
  await page.addInitScript(()=>{
    const real=requestAnimationFrame.bind(window),cancel=cancelAnimationFrame.bind(window);
    let pending=[],paused=true,seq=10000000;
    window.requestAnimationFrame=cb=>{if(!paused)return real(cb);const id=seq++;pending.push({id,cb});return id;};
    window.cancelAnimationFrame=id=>{if(!paused)cancel(id);else pending=pending.filter(q=>q.id!==id);};
    window.__resumeNativeFrames=()=>{paused=false;const queue=pending;pending=[];for(const q of queue)real(q.cb)};
    window.__pauseNativeFrames=()=>{paused=true};
  });
  try{
    await page.goto(base,{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>window.__game?.deploy&&window.__game?.titleWorld,undefined,{timeout:180000,polling:100});
    const fresh=await page.evaluate(()=>{
      const before=JSON.stringify(RS.Save.data);
      const ids=RS.ContinentData.regionIds().filter(x=>x!=='haven');
      return {active:ids.filter(x=>!!RS.ContinentRuntime.getProfile(x)).length,locked:ids.every(x=>!RS.ContinentRuntime.gate(x).ok),
        denied:ids.every(x=>__game.deploy({region:x,seed:424})===false),unchanged:JSON.stringify(RS.Save.data)===before};
    });
    assert.deepEqual(fresh,{active:13,locked:true,denied:true,unchanged:true});console.log('FRESH',fresh);
    await page.evaluate(()=>{
      RS.Save.completeOnboarding();for(const id of ['attack','strength','defence','hitpoints','magic','ranged'])RS.Save.data.skills[id].xp=RS.Skills.xpForLevel(99);
      RS.Save.markDiscovered('village:abbey');RS.Save.save();
    });
    assert.deepEqual(await page.evaluate(()=>({verdant:RS.ContinentRuntime.gate('verdant').ok,storm:RS.ContinentRuntime.gate('storm').ok,abyss:RS.ContinentRuntime.gate('abyss').ok})),{verdant:true,storm:false,abyss:false});
    await page.evaluate(()=>document.querySelector('#deploy').click());
    await page.waitForFunction(()=>__game.screen==='base',undefined,{polling:100});
    await page.evaluate(()=>document.querySelector('#base-deploy').click());
    await page.waitForFunction(()=>__game.screen==='select',undefined,{polling:100});
    await page.evaluate(()=>document.querySelector('#select-continent-toggle').click());
    await page.waitForFunction(()=>document.querySelectorAll('.rs-ca-pin').length===14,undefined,{polling:100});
    await page.evaluate(async()=>{await document.querySelector('.rs-ca-mapimg').decode();});
    const atlas=await page.evaluate(()=>{
      const r=RS.ContinentData.getRegion('abyss');
      [...document.querySelectorAll('.rs-ca-pin')].find(b=>b.title.startsWith(r.name)).click();
      return {pins:document.querySelectorAll('.rs-ca-pin').length,selected:document.querySelector('.rs-ca-region-name').textContent,
        locked:document.querySelector('.rs-ca-entry').disabled,reason:document.querySelector('.rs-ca-status').textContent};
    });
    assert.equal(atlas.pins,14);assert.equal(atlas.locked,true);console.log('ATLAS_LOCKED',JSON.stringify(atlas));
    await page.screenshot({path:path.join(out,'continent-atlas-locked-844x390.png')});
    await page.evaluate(()=>{
      RS.Save.markDiscovered('landmark:obs-landmark');
      const r=RS.ContinentData.getRegion('abyss');
      [...document.querySelectorAll('.rs-ca-pin')].find(b=>b.title.startsWith(r.name)).click();
    });
    const unlocked=await page.evaluate(()=>({label:document.querySelector('.rs-ca-status').textContent,enabled:!document.querySelector('.rs-ca-entry').disabled}));
    assert.equal(unlocked.enabled,true);console.log('ATLAS_UNLOCKED',JSON.stringify(unlocked));
    await page.screenshot({path:path.join(out,'continent-atlas-unlocked-844x390.png')});
    await page.evaluate(()=>document.querySelector('#select-continent-toggle').click());
    await page.evaluate(()=>document.querySelector('[data-region="verdant"]').click());
    await page.evaluate(()=>document.querySelector('#select-deploy').click());
    await page.waitForFunction(()=>__game.screen==='raid'&&__game.world?.region.id==='verdant',undefined,{timeout:180000,polling:100});
    const setup=await page.evaluate(()=>{
      const g=__game,w=g.world,raid=g.raid,inv=g.inventory,player=g.player;
      const gate=w.containers.find(c=>c.continentTravel&&c.destination==='storm');
      if(!gate)throw Error('missing Storm crossing');
      g.lootSys.near=gate;g.lootSys.tryInteract();const far=g.world===w;
      g.debugTeleport(gate.x,gate.y);g.lootSys.near=gate;g.lootSys.tryInteract();const locked=g.world===w;
      inv.add('ore',1);const loot=w.containers.find(c=>!c.portal);
      loot.state='empty';loot.items=[];
      window.__graphFixture={w,raid,inv,player,loot,items:JSON.stringify(inv.items),hp:player.hp,mana:player.mana,t:raid.timeLeft,pending:JSON.stringify(RS.Save.data.pendingRaid),stash:JSON.stringify(RS.Save.data.stash),worlds:new Map([['verdant',w]])};
      return {far,locked,portals:w.containers.filter(c=>c.continentTravel).length};
    });
    assert.deepEqual(setup,{far:true,locked:true,portals:5});console.log('LOCKED',setup);
    await page.evaluate(()=>{
      for(const key of ['village:abbey','village:silverwater','village:highstone',...RS.ContinentData.regionIds().filter(x=>x!=='haven').map(x=>'landmark:'+x+'-landmark')])RS.Save.markDiscovered(key);
      const f=window.__graphFixture;f.pending=JSON.stringify(RS.Save.data.pendingRaid);f.stash=JSON.stringify(RS.Save.data.stash);
    });
    const denial=await page.evaluate(()=>{
      const g=__game,gate=g.world.containers.find(c=>c.continentTravel&&c.destination==='storm');
      const foreign={...gate},bad=RS.ContinentTravel.validate(g.world,g.player,foreign);
      return !bad.ok;
    });assert.equal(denial,true);
    const sequence=['storm','frost','aurora','star','ash','dread','abyss','obs','sun','sable','tide','emerald','verdant','isle','verdant'];
    const records=[];
    for(const dest of sequence){
      const before=Date.now();
      const rec=await page.evaluate(({dest,fault})=>{
        const g=__game,f=window.__graphFixture,w=g.world,source=w.region.id;
        const gate=w.containers.find(c=>c.continentTravel&&c.destination===dest);
        if(!gate)throw Error('missing '+source+' → '+dest);
        const use=()=>{g.debugTeleport(gate.x,gate.y);g.lootSys.near=gate;g.lootSys.tryInteract();};
        let rollback=true;
        if(fault){
          const orig=RS.Raiders.regionSwap;let inject=true;
          RS.Raiders.regionSwap=function(ctx){orig(ctx);if(inject){inject=false;throw Error('fixture: graph rollback after Raider swap');}};
          try{use();rollback=g.world===w&&g.combat.world===w&&g.raid===f.raid&&g.inventory===f.inv&&JSON.stringify(g.inventory.items)===f.items;}
          finally{RS.Raiders.regionSwap=orig;}
        }
        use();const sameDest=g.world.region.id===dest;
        const known=f.worlds.get(dest);const identity=!known||known===g.world;if(!known&&sameDest)f.worlds.set(dest,g.world);
        const expected=RS.ContinentTravelGraph.travelLinks(dest),gates=g.world.containers.filter(c=>c.continentTravel);
        return {source,dest,current:g.world.region.id,sameDest,rollback,identity,gateCount:gates.length,expected:expected.length,
          pairs:gates.every(x=>expected.some(l=>l.routeId===x.routeId&&l.destination===x.destination)),clear:!g.world.isBlocked(g.player.x,g.player.y,22),
          sameRaid:g.raid===f.raid,samePack:g.inventory===f.inv,samePlayer:g.player===f.player,
          items:JSON.stringify(g.inventory.items)===f.items,pending:JSON.stringify(RS.Save.data.pendingRaid)===f.pending,
          stash:JSON.stringify(RS.Save.data.stash)===f.stash,timer:g.raid.timeLeft===f.t,hp:g.player.hp===f.hp,mana:g.player.mana===f.mana,
          empty:f.loot.state==='empty'&&f.loot.items.length===0,visited:f.worlds.size};
      },{dest,fault:dest==='frost'});
      rec.ms=Date.now()-before;records.push(rec);console.log('CROSS',JSON.stringify(rec));
      for(const key of ['sameDest','rollback','identity','pairs','clear','sameRaid','samePack','samePlayer','items','pending','stash','timer','hp','mana','empty'])assert.equal(rec[key],true,key+' '+JSON.stringify(rec));
      assert.equal(rec.gateCount,rec.expected,dest+' gate count');
      fs.writeFileSync(path.join(out,'transitions.json'),JSON.stringify(records,null,2));
    }
    assert.equal(records.at(-1).visited,14);console.log('ALL_14_REAL_WORLD_TRANSITIONS_PASS');
    const source=fs.readFileSync(path.join(__dirname,'../../js/main.js'),'utf8');
    const findClearCode=source.slice(source.indexOf('function findClearSpawn('),source.indexOf('  function deploy(',source.indexOf('function findClearSpawn('))).trim();
    const sides=await page.evaluate(code=>{
      const clear=Function('return ('+code+')')(),f=window.__graphFixture;let total=0,fail=[];
      for(const [id,w] of f.worlds)for(const g of w.containers.filter(c=>c.continentTravel)){
        total++;const arrival=RS.ContinentTravel.arrival(w,g,clear,844,390,__game.camera.zoomFor(844,390),__game.camera.userZoom);
        if(!arrival||w.isBlocked(arrival.x,arrival.y,22))fail.push(id+':'+g.routeId);
      }return {total,fail};
    },findClearCode);
    console.log('ALL_GATE_ARRIVALS',JSON.stringify(sides));assert.deepEqual(sides,{total:54,fail:[]});
    // Resume actual native frames for rendered proof in final Verdant. Travel
    // to two contrasting regions and capture real 844x390 render/map; pause
    // frames for deterministic gate calls, not for actual screenshot.
    for(const target of ['verdant','storm','frost']){
      if(target!=='verdant'){
        await page.evaluate(d=>{__pauseNativeFrames();const g=__game,c=g.world.containers.find(q=>q.continentTravel&&q.destination===d);g.debugTeleport(c.x,c.y);g.lootSys.near=c;g.lootSys.tryInteract();},target);
        assert.equal(await page.evaluate(()=>__game.world.region.id),target);
      }
      await page.evaluate(()=>__resumeNativeFrames());
      await page.waitForFunction(()=>{const q=RS.Scene3D.playerScreen(__game.player);return q.ok&&q.x>10&&q.x<innerWidth-10&&q.headY>8&&q.feetY<innerHeight-8;},undefined,{timeout:120000,polling:100});
      const projection=await page.evaluate(()=>({...RS.Scene3D.playerScreen(__game.player)}));
      console.log('VISIBLE_PLAYER',target,JSON.stringify(projection));
      await page.screenshot({path:path.join(out,target+'-844x390.png')});
      await page.evaluate(()=>__game.openWorldMap());
      await page.screenshot({path:path.join(out,target+'-map-844x390.png')});
      await page.evaluate(()=>{__game.closeWorldMap();__pauseNativeFrames();});
    }
    const before=await page.evaluate(()=>{const g=__game,z=g.raid.zones[0];g.debugTeleport(z.x,z.y);g.inventory.add('ore',1);return {stash:RS.Save.stashCountAny('ore'),raids:RS.Save.data.stats.raids};});
    await page.evaluate(()=>{const g=__game;for(let i=0;i<400&&g.raid.state==='active';i++)g.raid.update(.05,g.player,false);__resumeNativeFrames();});
    await page.waitForFunction(()=>__game.screen==='result',undefined,{timeout:90000,polling:100});
    const result=await page.evaluate(()=>({outcome:__game.raid.outcome,zone:__game.raid.zone.id,region:__game.raid.region.id,stash:RS.Save.stashCountAny('ore'),pending:!!RS.Save.data.pendingRaid,raids:RS.Save.data.stats.raids}));
    assert.equal(result.outcome,'extracted');assert.equal(result.region,'frost');assert.equal(result.pending,false);assert.ok(result.stash>=before.stash+1);assert.equal(result.raids,before.raids+1);
    console.log('EXTRACT',JSON.stringify(result));console.log('ERROR_COUNT',errors.length);assert.equal(errors.length,0);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
