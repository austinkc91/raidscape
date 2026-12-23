'use strict';
// Isolated real Chromium: only atlas/registry/art, no production profile or game.
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../..');
const out=path.resolve(process.argv[2]||'../raidscape-continent-design/atlas-test');
fs.mkdirSync(out,{recursive:true});
const files={'/js/world_continent_data.js':'text/javascript','/js/continent_atlas.js':'text/javascript','/assets/art/continent-atlas.jpg':'image/jpeg'};
const html='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#111e22;font:13px Arial;color:#f1e3c5}#mount{padding:8px;max-width:1200px;margin:auto}button{font:inherit}</style></head><body><main id="mount"></main><script src="/js/world_continent_data.js"></script><script src="/js/continent_atlas.js"></script><script>window.chosen=[];window.level=1;window.control=RS.ContinentAtlas.renderInto(document.querySelector("#mount"),{selectedId:"haven",canEnter:id=>id==="haven"||(id==="verdant"&&level>=10),onSelect:id=>chosen.push(id)});</script></body></html>';
const srv=http.createServer((req,res)=>{
 if(req.url==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(html);return}
 if(!(req.url in files)){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'content-type':files[req.url]});res.end(fs.readFileSync(ROOT+req.url));
});
(async()=>{
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  for(const [width,height] of [[844,390],[1280,720]]){
   const p=await b.newPage({viewport:{width,height},deviceScaleFactor:1,hasTouch:width===844,isMobile:width===844});
   const errors=[];p.on('pageerror',e=>errors.push(String(e)));
   await p.goto('http://127.0.0.1:'+srv.address().port);await p.evaluate(()=>document.querySelector('.rs-ca-mapimg').decode());
   assert.equal(await p.locator('.rs-ca-pin').count(),14);
   assert.equal(await p.locator('.rs-ca-region-btn').count(),14);
   assert.equal(await p.locator('.rs-ca-region-name').textContent(),'Haven Kingdom');
   assert.equal(await p.locator('.rs-ca-entry').isEnabled(),true);
   await p.locator('.rs-ca-entry').click();assert.deepEqual(await p.evaluate(()=>chosen),['haven']);
   await p.locator('.rs-ca-pin[aria-label^="Verdant Marches"]').click();
   assert.equal(await p.locator('.rs-ca-region-name').textContent(),'Verdant Marches');
   assert.equal(await p.locator('.rs-ca-entry').isEnabled(),false);
   assert.match(await p.locator('.rs-ca-detail').textContent(),/Rootbound Sanctum/);
   await p.evaluate(()=>{level=10;control.refresh()});
   assert.equal(await p.locator('.rs-ca-entry').isEnabled(),true);
   await p.locator('.rs-ca-entry').click();assert.deepEqual(await p.evaluate(()=>chosen),['haven','verdant']);
   await p.screenshot({path:path.join(out,'verdant-'+width+'x'+height+'.png')});
   await p.locator('.rs-ca-pin[aria-label^="Abyssal Throne"]').click();
   assert.match(await p.locator('.rs-ca-status').textContent(),/Planned/);
   assert.equal(await p.locator('.rs-ca-entry').isEnabled(),false);
   assert.match(await p.locator('.rs-ca-detail').textContent(),/Throne Beyond the Rift/);
   assert.deepEqual(await p.evaluate(()=>chosen),['haven','verdant']);
   await p.screenshot({path:path.join(out,'abyss-'+width+'x'+height+'.png')});
   const facts=await p.evaluate(()=>{const root=document.querySelector('.rs-ca');const pins=[...document.querySelectorAll('.rs-ca-pin')].map(b=>{const q=b.getBoundingClientRect(),m=document.elementFromPoint(q.x+q.width/2,q.y+q.height/2);return {label:b.title,hit:m===b||b.contains(m),w:q.width,h:q.height}});return{overflow:document.documentElement.scrollWidth-innerWidth,root:root.getBoundingClientRect().toJSON(),pins}});
   assert.equal(facts.overflow,0);assert(facts.pins.every(q=>q.hit&&q.w>=26&&q.h>=26),JSON.stringify(facts));
   assert.deepEqual(errors,[]);
   await p.evaluate(()=>control.destroy());assert.equal(await p.locator('.rs-ca').count(),0);
   await p.close();fs.writeFileSync(path.join(out,width+'x'+height+'.json'),JSON.stringify(facts,null,2));
  }
  console.log('CONTINENT_ATLAS_REAL_BROWSER_PASS: 844x390, 1280x720, 14 tappable markers, lock/enabled/inspection/callback/no overflow');
 }finally{await b.close();srv.close();}
})().catch(e=>{console.error(e);srv.close();process.exitCode=1});
