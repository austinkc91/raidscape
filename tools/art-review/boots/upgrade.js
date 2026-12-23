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
 const hero='assets/models/hero/adventurer.glb'
 const start=await page.evaluate(async name=>{
   const keys=await caches.keys(),cache=await caches.open('raidscape-v35'),buf=await (await cache.match(name)).arrayBuffer()
   return {keys,count:(await cache.keys()).length,hero:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),n=>n.toString(16).padStart(2,'0')).join('')}
 },hero)
 assert.equal(start.count,new Set(readWorker(fs.readFileSync(base+'/sw.js','utf8'))).size);assert.deepEqual(start.keys,['raidscape-v35'])
 assert.equal(start.hero,digest(fs.readFileSync(path.join(base,hero))))
 assert.notEqual(start.hero,bytes[hero])
 assert.equal(version,'v36')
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
   if(now.state==='activated'&&now.caches.length===1&&now.caches[0]==='raidscape-v36')break
   await page.waitForTimeout(100)
 }
 console.log('activation',transitions)
 assert.deepEqual(transitions.at(-1),{state:'activated',caches:['raidscape-v36']})
 await ctx.setOffline(true)
 const actual=await page.evaluate(async paths=>{
  const report={offline:!navigator.onLine,caches:await caches.keys(),results:{}}
  const cache=await caches.open(report.caches[0])
  for(let i=0;i<paths.length;i+=8)await Promise.all(paths.slice(i,i+8).map(async p=>{
   const hit=await cache.match(p)
   const resp=await fetch(p)
   const data=await (p==='index.html'?hit:resp).arrayBuffer()
   report.results[p]={status:resp.status,cached:!!hit,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('')}
  }))
  return report
 },Object.keys(bytes))
 actual.transitions=transitions
 actual.before=start
 actual.workerHashes=[base,root].map(dir=>digest(fs.readFileSync(path.join(dir,'sw.js'))))
 actual.boot=boot
 console.log(start,actual.results[hero])
 fs.writeFileSync(output,JSON.stringify(actual,null,2))
 assert(actual.offline);assert.deepEqual(actual.caches,['raidscape-'+version])
 for(const [p,b] of Object.entries(bytes)){const x=actual.results[p];assert(x.cached&&x.status===200&&b===x.hash,p)}
 const errors=[],failures=[],offlineChecks=[]
 page.on('pageerror',e=>{console.log('page error',e.message);errors.push(e.message)})
 page.on('requestfailed',r=>console.log('failed',r.method(),r.url(),r.failure()?.errorText))
 page.on('requestfailed',r=>{
  const u=new URL(r.url())
  if(r.method()==='HEAD'&&u.pathname==='/index.html'&&u.searchParams.has('__cb')&&r.failure()?.errorText==='net::ERR_INTERNET_DISCONNECTED')offlineChecks.push([r.method(),r.url(),r.failure().errorText])
  else failures.push([r.method(),r.url(),r.failure()?.errorText])
 })
 page.on('response',r=>{if(r.status()>=400)failures.push([r.request().method(),r.url(),r.status()])})
 // Diagnostic mode for software WebGL. Queue frame callbacks until the actual
 // cached model and game are ready, then resume the unmodified production loop.
 await page.addInitScript(()=>{
   const frame=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window)
   const queued=new Map();let i=0
   window.requestAnimationFrame=cb=>{queued.set(++i,cb);return i}
   window.cancelAnimationFrame=id=>queued.delete(id)
   window.resumeFrames=()=>{window.requestAnimationFrame=frame;window.cancelAnimationFrame=cancel;queued.forEach(cb=>frame(cb));queued.clear()}
 })
 await page.goto('http://127.0.0.1:'+server.address().port+'/index.html',{waitUntil:'domcontentloaded',timeout:240000})
 console.log('document',await page.evaluate(()=>[!!window.__game, window.__game?.screen,document.title,window.__rsUpdateCheck]))
 await page.waitForFunction(()=>window.__game?.deploy&&window.__game?.titleWorld&&window.__rsUpdateCheck,null,{timeout:300000,polling:250})
 await page.evaluate(()=>{RS.Save.completeOnboarding();__game.goHome();__game.deploy({region:'isle',seed:424})})
 console.log('deployed',await page.evaluate(()=>[__game.screen,RS.Scene3D.ready]))
 await page.waitForFunction(()=>RS.ModelLibrary.get('hero/adventurer')?.status==='ready',null,{timeout:240000,polling:250})
 console.log('model loaded offline')
 await page.evaluate(()=>window.resumeFrames())
 await page.waitForFunction(()=>__game.screen==='raid'&&RS.Scene3D.ready&&RS.Scene3D.playerRig?.isHero,null,{timeout:300000,polling:250})
 actual.offlineRaid=await page.evaluate(async name=>{
  const hero=RS.ModelLibrary.get('hero/adventurer'),res=await fetch(name)
  const data=await res.arrayBuffer(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('')
  return {updateChecker:window.__rsUpdateCheck,offline:!navigator.onLine,caches:await caches.keys(),hero:hero.status,rig:RS.Scene3D.playerRig.isHero,screen:__game.screen,hash,bytes:data.byteLength}
 },hero)
 actual.queuedFramesUntilModelReady=true;actual.offlineEtagChecks=offlineChecks;actual.errors=errors;actual.failures=failures
 fs.writeFileSync(output,JSON.stringify(actual,null,2))
 console.log(actual.offlineRaid,errors,failures.slice(0,5))
 assert(actual.offlineRaid.offline&&actual.offlineRaid.rig&&actual.offlineRaid.hero==='ready'&&actual.offlineRaid.hash===bytes[hero])
 assert.deepEqual(errors,[]);assert.deepEqual(failures,[])
 console.log('PASS',actual.caches,Object.keys(bytes).length,'distinct URLs,',boot.length,'boot references')
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)})
