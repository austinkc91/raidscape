const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const {chromium}=require('playwright')
const root=path.resolve(process.argv[2]), output=path.resolve(process.argv[3])
const base=path.resolve(process.argv[4])
let served=base
const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
const sw=fs.readFileSync(root+'/sw.js','utf8'),version=sw.match(/CACHE_VERSION = '(v\d+(?:-rehearsal)?)'/)[1]
function readWorker(src){
 const update=src.match(/const UPDATE_SRC = '([^']+)'/)[1]
 const entries=src.split('const PRECACHE = [')[1].split('];')[0].split('\n')
  .map(line=>line.replace(/\/\/.*$/,'').trim()).filter(Boolean)
  .map(line=>{
    if(/^UPDATE_SRC,?$/.test(line))return update
    const lit=line.match(/^'([^']+)',?$/)
    assert(lit,'Unparsed precache line '+line)
    return lit[1]
  })
 assert(entries.includes(update))
 return entries
}
const entries=readWorker(sw)
const boot=Array.from(fs.readFileSync(root+'/index.html','utf8').matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g),m=>m[1])
boot.push(sw.match(/const UPDATE_SRC = '([^']+)'/)[1])
for(const p of boot)assert(entries.includes(p),'Missing boot resource '+p)
const bytes=Object.fromEntries(entries.map(p=>[p,digest(fs.readFileSync(path.join(root,p)))]))
const server=http.createServer((req,res)=>{
 let u=decodeURIComponent(new URL(req.url,'http://localhost').pathname).slice(1)
 if(u==='probe'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>offline check</title>')}
 if(!Object.hasOwn(bytes,u)&&u!=='sw.js'){res.writeHead(404);return res.end()}
 const p=path.join(served,u)
 res.setHeader('Content-Type',u.endsWith('.css')?'text/css':u.endsWith('.png')?'image/png':u.endsWith('.jpg')?'image/jpeg':u.endsWith('.js')?'text/javascript':u.endsWith('.html')?'text/html':'application/octet-stream')
 res.setHeader('Content-Length',fs.statSync(p).size)
 fs.createReadStream(p).pipe(res)
})
;(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']})
 try{
 const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true})
 const page=await ctx.newPage()
 await page.goto('http://127.0.0.1:'+server.address().port+'/probe')
 await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready})
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:120000})
 const sample='assets/models/enemies/mob_goblin.glb'
 const oldEntries=new Set(readWorker(fs.readFileSync(base+'/sw.js','utf8')))
 const newEntries=new Set(entries)
 assert.equal(oldEntries.size,536);assert.equal(newEntries.size,537)
 assert.deepEqual([...oldEntries].filter(x=>!newEntries.has(x)),[])
 const additions=[...newEntries].filter(x=>!oldEntries.has(x)).sort()
 assert.deepEqual(additions,['assets/models/enemies/mob_grain.png'])
 const pins=require('./runtime-manifest.json').filter(f=>f.path.startsWith('assets/models/props/'))
 assert.equal(pins.length,4)
 for(const row of pins)assert.equal(bytes[row.path],row.sha256,row.path)
 const dungeon=require('./dungeon-pins.json')
 assert.equal(Object.keys(dungeon).length,14)
 for(const [p,hash] of Object.entries(dungeon))assert.equal(bytes[p],hash,p)
 const mobs=require('./mob-pins.json')
 assert.equal(Object.keys(mobs).length,10)
 for(const [p,hash] of Object.entries(mobs))assert.equal(bytes[p],hash,p)
 assert.equal(bytes['js/lootui.js'],'da0869a47a26e98cd7431a2cb0dc3a08c4fdb6a2ffb31999868c0479df1b0abd')
 for(const p of oldEntries)assert.equal(bytes[p]!==digest(fs.readFileSync(path.join(base,p))),Object.hasOwn(mobs,p),p)
 assert.equal(entries.length,537)
 const old=await page.evaluate(async()=>{const cache=await caches.open('raidscape-v38');return (await cache.keys()).map(r=>new URL(r.url).pathname.slice(1)).sort()})
 assert.deepEqual(old,[...oldEntries].sort())
 const start=await page.evaluate(async name=>{
   const keys=await caches.keys(),cache=await caches.open('raidscape-v38'),buf=await (await cache.match(name)).arrayBuffer()
   return {keys,count:(await cache.keys()).length,sample:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),n=>n.toString(16).padStart(2,'0')).join('')}
 },sample)
 assert.equal(start.count,new Set(readWorker(fs.readFileSync(base+'/sw.js','utf8'))).size);assert.deepEqual(start.keys,['raidscape-v38'])
 assert.equal(start.sample,digest(fs.readFileSync(path.join(base,sample))))
 assert.notEqual(start.sample,bytes[sample])
 assert.equal(version,'v39')
 served=root
 await page.evaluate(async()=>{
  const worker=navigator.serviceWorker
  const active=worker.controller
  const changed=new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('No controller change')),180000)
   worker.addEventListener('controllerchange',()=>{if(active!==worker.controller){clearTimeout(timer);resolve()}},{once:true})
  })
  await (await worker.getRegistration()).update()
  await changed
 })
 const transitions=[]
 for(let i=0;i<1200;i++){
   const now=await page.evaluate(async()=>({state:navigator.serviceWorker.controller.state,caches:await caches.keys()}))
   if(JSON.stringify(now)!==JSON.stringify(transitions.at(-1)))transitions.push(now)
   if(now.state==='activated'&&now.caches.length===1&&now.caches[0]==='raidscape-v39')break
   await page.waitForTimeout(100)
 }
 console.log('activation',transitions)
 assert.deepEqual(transitions.at(-1),{state:'activated',caches:['raidscape-v39']})
 await ctx.setOffline(true)
 const actual=await page.evaluate(async paths=>{
  const report={offline:!navigator.onLine,caches:await caches.keys(),results:{}}
  const cache=await caches.open(report.caches[0]);report.paths=(await cache.keys()).map(r=>new URL(r.url).pathname.slice(1)).sort()
  for(let i=0;i<paths.length;i+=8)await Promise.all(paths.slice(i,i+8).map(async p=>{
   const hit=await cache.match(p)
   const resp=await fetch(p)
   const data=await (p==='index.html'?hit:resp).arrayBuffer()
   const cached=p==='index.html'?data:await hit.arrayBuffer()
   const d8=new Uint8Array(data)
   if(p!=='index.html'&& (cached.byteLength!==data.byteLength || !new Uint8Array(cached).every((v,j)=>v===d8[j])))throw Error('cache and offline fetch differ for '+p)
   report.results[p]={status:resp.status,cached:!!hit,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('')}
  }))
  return report
 },Object.keys(bytes))
 actual.transitions=transitions
 actual.before=start;actual.before.paths=old;actual.additions=additions;actual.verifiedChest=pins;actual.verifiedDungeon=dungeon;actual.verifiedMobs=mobs
 actual.workerHashes=[base,root].map(dir=>digest(fs.readFileSync(path.join(dir,'sw.js'))))
 actual.boot=boot
 console.log(start.count,additions,actual.results[sample])
 fs.writeFileSync(output,JSON.stringify(actual,null,2))
 assert(actual.offline);assert.deepEqual(actual.paths,[...newEntries].sort());assert.deepEqual(actual.caches,['raidscape-'+version])
 for(const [p,b] of Object.entries(bytes)){const x=actual.results[p];assert(x.cached&&x.status===200&&b===x.hash,p)}

 assert.equal(actual.results['assets/models/hero/adventurer.glb'].hash,'35a3053e43fdb5d62b5384c8cf194476f2215bb22bdab8e427b180a0ee268ae0')
 console.log('PASS',actual.caches,Object.keys(bytes).length,'distinct URLs,',boot.length,'boot references, hero, four chest, 14 dungeon, lootui, renderer, eight mobs and grain')
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)})
