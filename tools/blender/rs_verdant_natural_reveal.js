'use strict';
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');const root=path.resolve(__dirname,'../..');
const out=path.resolve(process.argv[2]||'../raidscape-continent-design/model-test');fs.mkdirSync(out,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.webp':'image/webp','.svg':'image/svg+xml','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2'};
const srv=http.createServer((req,res)=>{try{let p=decodeURI(new URL(req.url,'http://localhost').pathname);if(p==='/')p='/index.html';if(p.includes('..'))throw Error('invalid');p=path.join(root,p);if(!p.startsWith(root+'/'))throw Error('invalid');let stat=fs.statSync(p);if(!stat.isFile())throw Error('not file');res.writeHead(200,{'Content-Type':mime[path.extname(p)]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-store'});fs.createReadStream(p).pipe(res)}catch{res.writeHead(404).end()}});
(async()=>{
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.message)});
  await page.addInitScript(()=>{const raf=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);let seq=1000000000,queue=new Map();window.requestAnimationFrame=cb=>{const n=++seq;queue.set(n,cb);return n};window.cancelAnimationFrame=n=>queue.delete(n);window.resumeActualFrameLoop=()=>{window.requestAnimationFrame=raf;window.cancelAnimationFrame=cancel;const f=[...queue.values()];queue.clear();f.forEach(cb=>raf(cb));};});
  const wait=(fn,arg,timeout=180000)=>page.waitForFunction(fn,arg,{polling:500,timeout});
  await page.goto('http://127.0.0.1:'+srv.address().port,{waitUntil:'domcontentloaded',timeout:90000});
  await wait(()=>window.__game?.deploy&&window.__game?.titleWorld);
  console.log('BOOT');
  await page.evaluate(()=>{RS.Save.completeOnboarding();for(const id of ['attack','strength','defence','hitpoints','magic','ranged'])RS.Save.data.skills[id].xp=50000;RS.Save.markDiscovered('village:abbey');for(const key of ['biome:verdant-woodland','landmark:verdant-landmark','cave:verdant-dungeon','cave:verdant-cave'])RS.Save.markDiscovered(key);RS.Save.save()});
  const deployed=await page.evaluate(()=>__game.deploy({region:'verdant',seed:424}));
  assert(deployed===true||await page.evaluate(()=>__game.screen==='raid'));
  await wait(()=>__game.screen==='raid'&&__game.world?.continentProfile);
  console.log('DEPLOY');
  const ids=['landmarks/poi_verdant_crown','landmarks/poi_rootbound_sanctum','props/verdant_root_forest_floor'];
  await wait(ids=>ids.every(id=>RS.ModelLibrary.get(id)?.status==='ready'),ids);
  const info=await page.evaluate(ids=>({records:ids.map(id=>{const r=RS.ModelLibrary.get(id);return{id,status:r.status,kind:r.kind,vertices:r.geometry.getAttribute('position').count,materials:r.materials.length,bounds:{min:r.bounds.min.toArray(),max:r.bounds.max.toArray()}}}),props:__game.world.props.filter(p=>['props/tree-verdant-crown','props/verdant-rootbound','props/verdant-root-floor'].includes(p.key)).map(p=>({key:p.key,x:p.x,y:p.y})),portal:__game.world.containers.find(c=>c.dungeonId==='verdant-dungeon'&&c.portal),region:__game.world.region.id}),ids);
  assert(info.records.every(r=>r.status==='ready'&&r.kind==='static'&&r.vertices>1000));
  assert(info.props.some(p=>p.key==='props/tree-verdant-crown')&&info.props.some(p=>p.key==='props/verdant-rootbound'));
  assert.equal(info.portal.dungeonId,'verdant-dungeon');assert.equal(info.portal.y,2744);console.log('MODELS',JSON.stringify({records:info.records,props:info.props.length,portal:[info.portal.x,info.portal.y]}));
  const clear=await page.evaluate(()=>!__game.world.isBlocked(12985,2744,15));assert(clear);
  // Initial setup only uses debugTeleport to a nearby clear starting position.
  // Then actual input moves along approach and normal camera draws real frames.
  await page.evaluate(()=>{__game.debugTeleport(3865,7398,0);window.resumeActualFrameLoop()});
  await page.waitForTimeout(2500);
  await page.screenshot({path:path.join(out,'crown-approach-start-844x390.png'),timeout:90000});
  const before=await page.evaluate(()=>({x:__game.player.x,y:__game.player.y}));
  await page.keyboard.down('d');
  try {await wait(x=>__game.player.x-x>=58,before.x,90000)} finally {await page.keyboard.up('d')}
  await page.waitForTimeout(1500);
  const after=await page.evaluate(()=>({x:__game.player.x,y:__game.player.y}));
  assert(after.x-before.x>=58);
  await page.screenshot({path:path.join(out,'crown-natural-near-844x390.png'),timeout:90000});
  await page.evaluate(()=>__game.debugTeleport(12865,2600,0));
  await page.waitForTimeout(2500);
  await page.screenshot({path:path.join(out,'rootbound-side-context-844x390.png'),timeout:90000});
  fs.writeFileSync(path.join(out,'model-test.json'),JSON.stringify({info,clear,errors,before,after,displacement:after.x-before.x},null,2));
  assert.deepEqual(errors,[]);console.log('VERDANT_NATURAL_REVEAL_PASS');
 }finally{await browser.close();srv.close();}
})().catch(e=>{console.error(e);srv.close();process.exitCode=1});
