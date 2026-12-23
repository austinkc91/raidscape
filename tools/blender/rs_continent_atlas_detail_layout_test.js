'use strict';
// Focused UI regression: actual atlas CSS/module and approved image. The
// integrated game's full-screen open/close/select path is separately tested.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
const html='<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0"><button id=origin>Open</button><script src="/js/world_continent_data.js"></script><script src="/js/continent_atlas.js"></script><script>document.querySelector("#origin").onclick=()=>RS.ContinentAtlas.open({selectedId:"verdant",canEnter:()=>true});</script>';
const srv=http.createServer((q,r)=>{if(q.url==='/'){r.setHeader('Content-Type','text/html');return r.end(html)}const f=path.join(root,q.url);if(!f.startsWith(root+'/')||!fs.existsSync(f))return r.writeHead(404).end();r.setHeader('Content-Type',q.url.endsWith('.jpg')?'image/jpeg':'application/javascript');r.end(fs.readFileSync(f))});
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});try{
 const page=await b.newPage({viewport:{width:844,height:390},deviceScaleFactor:1});
 await page.goto('http://127.0.0.1:'+srv.address().port);await page.locator('#origin').click();await page.locator('.rs-ca-mapimg').evaluate(i=>i.decode());
 for(const [width,height] of [[844,390],[1280,720]]){
  await page.setViewportSize({width,height});await page.locator('.rs-ca-tool').filter({hasText:'Region detail'}).click();
  await page.locator('.rs-ca-place-row').last().scrollIntoViewIfNeeded();
  const facts=await page.evaluate(()=>{const list=document.querySelector('.rs-ca-places'),entry=document.querySelector('.rs-ca-entry'),item=list.lastElementChild,a=list.getBoundingClientRect(),b=entry.getBoundingClientRect(),q=item.getBoundingClientRect();const hit=document.elementFromPoint(q.x+q.width/2,q.y+q.height/2);return {listBottom:a.bottom,chooseTop:b.top,scroll:getComputedStyle(list).overflowY,scrollTop:list.scrollTop,scrollHeight:list.scrollHeight,clientHeight:list.clientHeight,lastHit:hit===item||item.contains(hit),chooseVisible:b.bottom<=innerHeight};});
  assert(facts.listBottom<=facts.chooseTop&&facts.scroll==='auto'&&facts.lastHit&&facts.chooseVisible,JSON.stringify(facts));
  if(width===844)assert(facts.scrollHeight>facts.clientHeight&&facts.scrollTop>0,JSON.stringify(facts));
  await page.locator('.rs-ca-place-row').last().click();assert.equal(await page.locator('.rs-ca-place-row[aria-pressed="true"]').count(),1);
  assert(await page.evaluate(()=>document.activeElement===document.querySelector('.rs-ca-place-row[aria-pressed="true"]')));
  await page.locator('.rs-ca-place-pin').first().click();
  assert(await page.evaluate(()=>document.activeElement===document.querySelector('.rs-ca-place-pin[aria-pressed="true"]')));

  await page.locator('.rs-ca-tool').filter({hasText:'All regions'}).click();assert.equal(await page.locator('.rs-ca-pin:visible').count(),14);
  console.log('ATLAS_DETAIL_LAYOUT_PASS',width,height,JSON.stringify(facts));
 }
 await page.evaluate(()=>{RS.ContinentAtlas.close();RS.UI={isPortraitLocked:()=>true};window.assertion=RS.ContinentAtlas.open()===null;});
 assert.equal(await page.evaluate(()=>assertion),true);
 const main=fs.readFileSync(path.join(root,'js/main.js'),'utf8');const start=main.indexOf('function updatePortraitLock()'),end=main.indexOf('let lastLandscapeLockTry',start);assert(main.slice(start,end).includes('RS.ContinentAtlas.close()'));
}finally{await b.close();srv.close()}})().catch(e=>{console.error(e);srv.close();process.exitCode=1});
