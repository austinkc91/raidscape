'use strict';
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');const root=path.resolve(process.env.GAME_ROOT||path.resolve(__dirname,'../..'));
const out=path.resolve(process.argv[2]||'../raidscape-continent-design/model-test');fs.mkdirSync(out,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.webp':'image/webp','.svg':'image/svg+xml','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2'};
const srv=http.createServer((req,res)=>{try{let p=decodeURI(new URL(req.url,'http://localhost').pathname);if(p==='/')p='/index.html';if(p.includes('..'))throw Error('invalid');p=path.join(root,p);if(!p.startsWith(root+'/'))throw Error('invalid');let stat=fs.statSync(p);if(!stat.isFile())throw Error('not file');res.writeHead(200,{'Content-Type':mime[path.extname(p)]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-store'});fs.createReadStream(p).pipe(res)}catch{res.writeHead(404).end()}});

(async()=>{
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 const results=[];
 try{
  for(const region of (process.env.REGIONS||'verdant,frost').split(',')){
   const context=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.message)});
   await page.addInitScript(()=>{const raf=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);let seq=1000000000,queue=new Map();window.requestAnimationFrame=cb=>{const n=++seq;queue.set(n,cb);return n};window.cancelAnimationFrame=n=>queue.delete(n);window.stepActualFrame=()=>new Promise(resolve=>{const f=[...queue.values()];queue.clear();raf(t=>{f.forEach(cb=>cb(t));resolve(f.length)});});});
   const wait=(fn,arg,timeout=180000)=>page.waitForFunction(fn,arg,{polling:500,timeout});
   await page.goto('http://127.0.0.1:'+srv.address().port,{waitUntil:'domcontentloaded',timeout:90000});
   await wait(()=>window.__game?.deploy&&window.__game?.titleWorld);
   const gate=await page.evaluate(region=>{
     const wasActive=!!RS.ContinentRuntime.getProfile(region);
     // Enable ONLY inside this synthetic browser to test a planned profile.
     // No build feature flag or production/save change outside test context.
     if(!wasActive)RS.ContinentRuntime.registerProfile(region,{activate:true});
     RS.Save.completeOnboarding();for(const id of ['attack','strength','defence','hitpoints','magic','ranged'])RS.Save.data.skills[id].xp=10000000;
     for(const key of ['village:abbey','village:highstone','village:silverwater'])RS.Save.markDiscovered(key);
     for(const id of RS.ContinentData.regionIds())for(const [prefix,suffix] of [['landmark','landmark'],['cave','dungeon'],['cave','cave']])RS.Save.markDiscovered(prefix+':'+id+'-'+suffix);
     const p=RS.ContinentRuntime.getProfile(region);RS.Save.markDiscovered('biome:'+p.biome.id);
     RS.Save.save();return {wasActive,gate:RS.ContinentRuntime.gate(region)};
   },region);assert.equal(gate.gate.ok,true);assert.equal(gate.wasActive,true);console.log('GATE',region,gate);
   await page.evaluate(region=>__game.deploy({region,seed:424}),region);
   await wait(region=>__game.screen==='raid'&&__game.world?.continentProfile?.id===region,region);
   const ids=await page.evaluate(region=>Object.keys(RS.ContinentLandmarks.cohorts[region].models),region);
   await wait(ids=>ids.every(id=>RS.ModelLibrary.get(id)?.status==='ready'),ids);
   const info=await page.evaluate(ids=>({records:ids.map(id=>({id,status:RS.ModelLibrary.get(id).status,kind:RS.ModelLibrary.get(id).kind})),profile:__game.world.continentProfile.id,
     props:__game.world.props.filter(p=>RS.ContinentLandmarks.propModels[p.key]).map(p=>({key:p.key,x:p.x,y:p.y})),
     portal:__game.world.containers.find(c=>c.portal&&c.dungeonId===__game.world.continentProfile.id+'-dungeon')}),ids);
   assert(info.records.every(r=>r.status==='ready'&&r.kind==='static'));assert(info.props.length>0);
   const trail=await page.evaluate(()=>{const g=__game,p=g.world.continentProfile;RS.Save.markDiscovered('biome:'+p.biome.id);
     const line=p.paths[0];const x=(line[0][0]+line[1][0])/2,y=(line[0][1]+line[1][1])/2;
     if(g.world.isBlocked(x,y,22))throw Error('trail sample blocked');
     g.debugTeleport(x,y,0);return {x,y};});
   // Real browser schedules the registered renderer callbacks in sequence,
   // but holds the next frame before capture to avoid GPU starvation.
   for(let i=0;i<3;i++)assert(await page.evaluate(()=>window.stepActualFrame())>0);
   // Real gameplay keyboard listener dismisses the ordinary arrival hint;
   // Shift alone never moves the hero; let the native CSS fade complete.
   await page.keyboard.press('Shift');
   // Advance only actual registered game callbacks until the native 0.46s
   // notice fade finishes. Never hide HUD via CSS or alter camera or scene.
   let hint;
   for(let frame=0;frame<14;frame++){
     hint=await page.evaluate(()=>{const e=document.getElementById('hint');return {hidden:e.classList.contains('hidden'),fading:e.classList.contains('fading'),opacity:Number(getComputedStyle(e).opacity)};});
     if(hint.hidden||hint.opacity<=.05)break;
     assert(await page.evaluate(()=>window.stepActualFrame())>0);
   }
   hint=await page.evaluate(()=>{const e=document.getElementById('hint');return {hidden:e.classList.contains('hidden'),fading:e.classList.contains('fading'),opacity:Number(getComputedStyle(e).opacity)};});
   assert(hint.hidden||hint.opacity<=.05,JSON.stringify(hint));
   await page.screenshot({path:path.join(out,region+'-open-trail-default-844x390.png'),timeout:120000});
   const visual=await page.evaluate(()=>{const g=__game;
     const scenic=g.world.props.filter(p=>p.continentScenery==='verge:0:1').map(p=>({key:p.key,x:p.x,y:p.y,scale:p.scale}));
     const env=RS.WorldLife.getEnvironment();
     return {scene:document.querySelector('canvas')?.getBoundingClientRect().toJSON(),hero:{x:g.player.x,y:g.player.y,angle:g.player.angle},camera:{x:g.camera.x,y:g.camera.y,zoom:g.camera.userZoom??g.camera.zoom??1},weather:env?.weatherLabel||env?.weather,nightFactor:env?.nightFactor,scenic};});
   if(process.env.EXPECT_SCENIC!=='0')assert(visual.scenic.length>=2,JSON.stringify(visual));
   const clear=await page.evaluate(()=>{const p=__game.world.continentProfile.dungeons[0];return !__game.world.isBlocked(p.x,p.y+34,15)});
   assert(clear);
   assert.deepEqual(errors,[]);results.push({region,gate,info,trail,visual,hint,clear,errors});fs.writeFileSync(path.join(out,'regional-style-proof.json'),JSON.stringify(results,null,2));console.log('PASS',region,JSON.stringify({models:ids,props:info.props.length,clear,visual}));await context.close();
  }
  fs.writeFileSync(path.join(out,'regional-style-proof.json'),JSON.stringify(results,null,2));console.log('REGION_STYLE_NATIVE_PASS');
 }finally{await browser.close();srv.close();}
})().catch(e=>{console.error(e);srv.close();process.exitCode=1});
