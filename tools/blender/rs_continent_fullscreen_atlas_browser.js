'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..'),out=path.resolve(process.argv[2]||'../continent-fullscreen-proof');fs.mkdirSync(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.glb':'model/gltf-binary','.woff2':'font/woff2','.mp3':'audio/mpeg','.ogg':'audio/ogg'};
const server=http.createServer((req,res)=>{try{let file=decodeURI(new URL(req.url,'http://localhost').pathname);if(file==='/')file='/index.html';file=path.join(root,file);if(!file.startsWith(root+'/')||!fs.statSync(file).isFile())throw Error('not found');res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});fs.createReadStream(file).pipe(res)}catch{res.writeHead(404).end()}});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:1,hasTouch:true,isMobile:true});
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
  // Hold frame callbacks only; actual native HTML/JS and real Front/Discovery
  // handlers still boot and run. No synthetic DOM, fake page or gameplay render.
  await page.addInitScript(()=>{let seq=0;const held=new Map();window.requestAnimationFrame=cb=>{held.set(++seq,cb);return seq};window.cancelAnimationFrame=id=>held.delete(id);});
  const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:300,timeout:120000});
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'domcontentloaded',timeout:90000});
  await wait(()=>window.__game?.goHome&&window.__game?.titleWorld&&window.RS?.ContinentAtlas);
  await page.evaluate(()=>{RS.Save.completeOnboarding();for(const id of ['attack','strength','defence','hitpoints','magic','ranged'])RS.Save.data.skills[id].xp=50000;RS.Save.markDiscovered('village:abbey');RS.Save.save();document.querySelector('#deploy').click();});
  await wait(()=>__game.screen==='base');
  await page.evaluate(()=>document.querySelector('#base-deploy').click());await wait(()=>__game.screen==='select');
  await page.locator('#select-continent-toggle').click();await wait(()=>RS.ContinentAtlas.isOpen());
  await page.locator('.rs-ca-mapimg').evaluate(i=>i.decode());
  const proofs=[];
  for(const size of [{width:844,height:390},{width:1280,height:720}]){
   await page.setViewportSize(size);
   await page.locator('.rs-ca-pin[aria-label^="Verdant Marches"]').click();
   assert(await page.locator('.rs-ca-entry').isEnabled());
   const facts=await page.evaluate(()=>{
    const modal=document.querySelector('.rs-ca-modal'),map=modal.querySelector('.rs-ca-map'),panel=modal.querySelector('.rs-ca-panel');
    const r=modal.getBoundingClientRect(),m=map.getBoundingClientRect();
    const pins=[...modal.querySelectorAll('.rs-ca-pin')].map(b=>{const q=b.getBoundingClientRect(),hit=document.elementFromPoint(q.x+q.width/2,q.y+q.height/2);return {name:b.title,visible:q.top>=m.top&&q.bottom<=m.bottom&&q.left>=m.left&&q.right<=m.right,hit:hit===b||b.contains(hit),w:q.width,h:q.height}});
    return {modal:{x:r.x,y:r.y,w:r.width,h:r.height},map:{x:m.x,y:m.y,w:m.width,h:m.height},panel:{client:panel.clientHeight,scroll:panel.scrollHeight},pins,underlyingInert:document.querySelector('#raid-select').inert,oldDropHit:document.elementFromPoint(innerWidth*.9,innerHeight*.7)?.closest('#select-drop-map')!==null,overflow:document.documentElement.scrollWidth-innerWidth};
   });
   assert.equal(facts.pins.length,14);assert(facts.pins.every(p=>p.visible&&p.hit&&p.w>=30&&p.h>=30),JSON.stringify(facts));
   assert.equal(facts.modal.w,size.width);assert.equal(facts.modal.h,size.height);assert.equal(facts.overflow,0);assert(facts.underlyingInert);assert.equal(facts.oldDropHit,false);
   assert(Math.abs(facts.map.w/facts.map.h-1.5)<.04,JSON.stringify(facts.map));
   await page.screenshot({path:path.join(out,'actual-fullscreen-atlas-'+size.width+'x'+size.height+'.png'),timeout:90000});
   console.log('ACTUAL_ATLAS_FRAME',size.width,JSON.stringify({pins:facts.pins.length,map:facts.map,panel:facts.panel}));
   await page.locator('.rs-ca-pin[aria-label^="Abyssal Throne"]').click();assert(await page.locator('.rs-ca-entry').isDisabled());
   assert.match(await page.locator('.rs-ca-status').textContent(),/Planned|Locked|Requires|Discover/i);
   await page.locator('.rs-ca-pin[aria-label^="Verdant Marches"]').click();
   await page.locator('.rs-ca-tool').filter({hasText:'Region detail'}).click();
   const n=await page.evaluate(()=>RS.ContinentData.getRegion('verdant').places.length);
   assert.equal(await page.locator('.rs-ca-place-row').count(),n);assert.equal(await page.locator('.rs-ca-place-pin').count(),n);
   assert.equal(await page.locator('.rs-ca-pin:visible').count(),0);
   await page.locator('.rs-ca-place-row').filter({hasText:'Rootbound Sanctum'}).click();
   assert.equal(await page.locator('.rs-ca-place-row[aria-pressed="true"]').count(),1);
   const detailLayout=await page.evaluate(()=>{const list=document.querySelector('.rs-ca-places'),entry=document.querySelector('.rs-ca-entry'),a=list.getBoundingClientRect(),b=entry.getBoundingClientRect();return {listBottom:a.bottom,chooseTop:b.top,scroll:getComputedStyle(list).overflowY,scrollHeight:list.scrollHeight,clientHeight:list.clientHeight};});
   assert(detailLayout.listBottom<=detailLayout.chooseTop&&detailLayout.scroll==='auto',JSON.stringify(detailLayout));

   await page.screenshot({path:path.join(out,'actual-region-detail-'+size.width+'x'+size.height+'.png'),timeout:90000});
   await page.locator('.rs-ca-tool').filter({hasText:'All regions'}).click();assert.equal(await page.locator('.rs-ca-pin:visible').count(),14);
   proofs.push(facts);
  }
  await page.keyboard.press('Escape');assert.equal(await page.locator('.rs-ca-modal').count(),0);assert.equal(await page.evaluate(()=>document.querySelector('#raid-select').inert),false);
  await page.locator('#select-continent-toggle').click();await page.locator('.rs-ca-pin[aria-label^="Verdant Marches"]').click();await page.locator('.rs-ca-entry').click();
  assert.equal(await page.evaluate(()=>RS.Front.state.regionId),'verdant');assert.equal(await page.locator('.rs-ca-modal').count(),0);
  // Actual local tactical map remains a separate view. Main raid deploy and
  // native gameplay smoke are covered in existing region browser tests.
  assert.equal(await page.evaluate(()=>document.querySelector('#world-map-modal').classList.contains('hidden')),true);
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'actual-fullscreen-proof.json'),JSON.stringify({proofs,errors},null,2));console.log('ACTUAL_FULLSCREEN_ATLAS_PASS');
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
