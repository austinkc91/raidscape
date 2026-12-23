#!/usr/bin/env node
'use strict'
const path=require('node:path'),fs=require('node:fs'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const {chromium}=require('playwright')
const root=path.resolve(process.argv[2]||'../housing-v39')
const hashes=require('./pins.json')
const native=process.env.NATIVE==='1'
const check=(file,want)=>assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),want,file)
check(path.join(root,'js/scene3d.js'),'a3800ac025841a411e18442095ce8142e4d39dce33b04527210ce2b9db35711f')
check(path.resolve(process.argv[3],'js/scene3d.js'),'a2ac91700a9d2c714d8a701aab34c7d8b7357fe5547d799dafa1168b876d607f')
const output=path.resolve(process.argv[4]||'results.json')
assert(!fs.existsSync(output),'Use a new output file')
for(const [p,h] of Object.entries(hashes))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex'),h,p)
const ids=['cottage_thatch','cottage_slate','cottage_red','chapel','guardhouse','wizard_tower','library_hall','cottage_ruined'].map(x=>'buildings/'+x)
const server=http.createServer((req,res)=>{
 if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!DOCTYPE html><link rel="icon" href="data:,">')
 const file=req.url.slice(1)
 if(!Object.hasOwn(hashes,file))return res.writeHead(404).end()
 res.writeHead(200,{'Content-Type':{'.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary'}[path.extname(file)]})
 fs.createReadStream(path.join(root,file)).pipe(res)
})
async function test(browser,mode){
 const page=await browser.newPage(),errors=[]
 page.on('pageerror',e=>errors.push(String(e)))
 page.on('requestfailed',req=>errors.push(req.url()))
 await page.goto('http://127.0.0.1:'+server.address().port)
 for(const file of ['vendor/three.min.js','vendor/GLTFLoader.js','js/scene3d.js']){
  await page.addScriptTag({path:mode==='control'&&file==='js/scene3d.js'?path.resolve(process.argv[3],'js/scene3d.js'):path.join(root,file)})
 }
 assert.deepEqual(errors,[])
 const result=await page.evaluate(async({ids,mode})=>{
  const T=THREE, lib=RS.ModelLibrary, renderer=new T.WebGLRenderer(), gl=renderer.getContext()
  const debug=gl.getExtension('WEBGL_debug_renderer_info')
  const disposed=[],parsed=[],handles=[],deleted=[]
  const nativeDelete=gl.deleteTexture.bind(gl)
  gl.deleteTexture=x=>{deleted.push(handles.indexOf(x));return nativeDelete(x)}
  const parse=T.GLTFLoader.prototype.parse
  T.GLTFLoader.prototype.parse=function(buf,url,done,error){
   return parse.call(this,buf,url,g=>{
    const m=g.scene.children[0].material,t=m.emissiveMap
    t.addEventListener('dispose',()=>disposed.push(t.uuid))
    const i=parsed.length
    parsed.push(t.uuid)
    if(mode==='negative'){
     if(i===1)t.wrapS=T.ClampToEdgeWrapping
     if(i===2)t.encoding=T.LinearEncoding
     if(i===3)g.parser.json.images[0].uri='architecture-housing/other.png'
     if(i===4)t.offset.x=.125
    }
    done(g)
   },error)
  }
  const load=id=>new Promise((resolve,reject)=>lib.load(id,r=>r.status==='ready'?resolve(r):reject(String(r.error))))
  const rec=[]
  for(const id of ids)rec.push(await load(id))
  const mats=rec.map(r=>r.materials[0]),tex=mats.map(m=>m.emissiveMap)
  function handle(t){
   renderer.initTexture(t)
   const h=renderer.properties.get(t).__webglTexture
   if(!gl.isTexture(h))throw Error('No physical WebGL texture')
   if(!handles.includes(h))handles.push(h)
   return handles.indexOf(h)
  }
  const memory=()=>renderer.info.memory.textures
  const counts=[memory()],physical=tex.map(handle)
  gl.finish();counts.push(memory())
  const initialDisposed=disposed.slice()
  const materials=mats.map(m=>({uuid:m.uuid,emissive:m.emissive.toArray(),factor:m.emissiveIntensity,map:m.map.uuid,normal:m.normalMap.uuid}))
  const aliases=rec.map((r,i)=>[lib.swayMaterials(r)[0],lib.fadeMaterials(r)[0]].every(m=>m.emissiveMap===tex[i]))
  for(const r of rec)for(const m of [lib.swayMaterials(r)[0],lib.fadeMaterials(r)[0]])m.dispose()
  const warm=[]
  for(const [i,id] of ids.entries()){
   const r=await load(id)
   warm.push(rec[i]===r&&tex[i]===r.materials[0].emissiveMap&&handle(tex[i])===physical[i])
  }
  gl.finish();counts.push(memory())
  const warmDisposed=disposed.slice(),beforeDelete=deleted.slice()
  // End-of-test teardown, after all model consumers are finished.
  for(const t of new Set(tex))t.dispose()
  gl.finish();counts.push(memory())
  const deletedAtEnd=deleted.slice(),validAfter=handles.map(h=>gl.isTexture(h))
  const out={mode,version:T.REVISION,renderer:debug&&gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),parsed,materials,tex:tex.map(t=>t.uuid),sources:tex.map(t=>t.source.uuid),physical,initialDisposed,aliases,warm,warmDisposed,beforeDelete,counts,deletedAtEnd,validAfter,disposed,glError:gl.getError()}
  renderer.dispose()
  return out
 },{ids,mode})
 await page.close()
 assert.deepEqual(errors,[])
 return result
}
;(async()=>{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||process.env.CHROME||(native?undefined:'/usr/bin/chromium'),args:native?['--enable-gpu','--use-angle=metal']:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']})
 try{
 const records=[]
 for(const mode of ['candidate','control','negative']){
  const p=await test(browser,mode),n={control:8,candidate:1,negative:5}[mode]
  records.push(p);fs.writeFileSync(output,JSON.stringify(records,null,2))
  if(native)assert(/Metal/i.test(p.renderer)&&!/swiftshader|llvmpipe|software/i.test(p.renderer),'Native Metal is required')
  console.log(mode,p.renderer,p.counts,p.physical,p.initialDisposed.length,p.deletedAtEnd)
  for(const a of [p.tex,p.sources,p.physical])assert.equal(new Set(a).size,n)
  assert.equal(new Set(p.materials.map(m=>m.uuid)).size,8)
  assert.equal(p.initialDisposed.length,8-n)
  assert(p.initialDisposed.every(id=>!p.tex.includes(id)))
  assert.deepEqual(p.initialDisposed,p.warmDisposed)
  assert.deepEqual(p.beforeDelete,[])
  assert.deepEqual(p.counts,[0,n,n,0])
  assert(p.warm.every(Boolean)&&p.aliases.every(Boolean))
  assert.equal(p.validAfter.some(Boolean),false)
  assert.deepEqual(p.deletedAtEnd,Array.from({length:n},(_,i)=>i))
  assert.deepEqual(p.disposed.slice().sort(),p.parsed.slice().sort())
  assert.equal(p.glError,0)
 }
 const values=x=>x.materials.map(({emissive,factor})=>({emissive,factor}))
 assert.deepEqual(values(records[0]),values(records[1]))
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close())
