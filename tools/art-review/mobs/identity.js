const {chromium}=require('playwright'), fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const [root,out]=process.argv.slice(2).map(p=>path.resolve(p)),native=process.env.NATIVE==='1'
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||(native?undefined:'/usr/bin/chromium'),args:native?['--enable-gpu','--use-angle=metal']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 try {
 const p=await browser.newPage()
 const resources=[]
 p.on('pageerror',e=>console.error(e.message))
 await p.route('http://127.0.0.1:34271/**',route=>{
  const url=new URL(route.request().url()).pathname
  if(url==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
  const file=path.resolve(root,'.'+url)
  resources.push(url)
  if(file.startsWith(root+'/')&&fs.existsSync(file))return route.fulfill({path:file})
  return route.abort()
 })
 await p.goto('http://127.0.0.1:34271/')
 for(const f of ['vendor/three.min.js','vendor/GLTFLoader.js','vendor/SkeletonUtils.js','js/utils.js','js/items.js','js/scene3d.js'])await p.addScriptTag({url:'/'+f})
 const result=await p.evaluate(async()=>{
  const R=new THREE.WebGLRenderer(),gl=R.getContext(),m=RS.ModelLibrary
  const renderer=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  const ids=Object.keys(m.assets).filter(k=>k.startsWith('enemies/mob_')).sort()
  const disposed=[],orig=THREE.Texture.prototype.dispose
  THREE.Texture.prototype.dispose=function(){disposed.push(this.uuid);return orig.call(this)}
  const records=await Promise.all(ids.map(id=>new Promise(r=>m.load(id,r))))
  const scene=new THREE.Scene(),cam=new THREE.OrthographicCamera(-8,8,3,-1,.1,30)
  cam.position.set(0,0,10);scene.add(new THREE.AmbientLight(0xffffff,1))
  R.setSize(768,192)
  const sets=[],rigs=[],rows=[]
  for(const rec of records){
    if(rec.status!=='ready')throw Error(rec.id+' '+rec.error)
    const rig=m.createRig(rec.id)
    const group=[]
    rig.root.traverse(o=>{
     if(!o.isSkinnedMesh)return
     const t=o.material.map
     if(!t?.image)throw Error('missing '+rec.id)
     sets.push(t)
     group.push({geometry:o.geometry.uuid,count:o.geometry.index.count,role:o.material.name,id:t.uuid,encoding:t.encoding,flip:t.flipY,wrap:[t.wrapS,t.wrapT],filter:[t.minFilter,t.magFilter],size:[t.image.width,t.image.height]})
     o.frustumCulled=false
    })
    scene.add(rig.root);rig.root.position.x+=rigs.length*2-7
    rigs.push(rig); rows.push({model:rec.id,parts:group})
  }
  R.render(scene,cam)
  const calls=R.info.render.calls,geo=R.info.memory.geometries,textures=R.info.memory.textures,triangles=R.info.render.triangles
  const buffers=sets.map(t=>R.properties.get(t).__webglTexture)
  const uploads=new Set(buffers).size
  for(const rig of rigs){rig.dispose();scene.remove(rig.root)}
  const again=m.createRig(ids[0]);scene.add(again.root)
  R.render(scene,cam)
  const reuse=[];again.root.traverse(o=>{if(o.isSkinnedMesh)reuse.push(o.material.map===sets[0] && R.properties.get(o.material.map).__webglTexture===buffers[0])})
  return {renderer,rows,disposed,calls,geo,triangles,textures,unique:new Set(sets).size,uploads,allUploaded:buffers.every(x=>x&&gl.isTexture(x)),reuse}
 })
 fs.writeFileSync(out,JSON.stringify({...result,resources},null,2))
 console.log(result.renderer, result.unique,result.uploads,result.calls,result.geo,result.triangles,result.textures,result.disposed.length,result.reuse)
 if(native)assert(/Metal/i.test(result.renderer)&&!/SwiftShader|Software/i.test(result.renderer))
 assert.equal(result.rows.length,8)
 assert.equal(result.calls,16);assert.equal(result.geo,16);assert.equal(result.triangles,53300)
 assert.equal(result.unique,1);assert.equal(result.uploads,1);assert(result.allUploaded&&result.reuse.length===2&&result.reuse.every(Boolean))
 assert.equal(result.disposed.length,7);assert.equal(new Set(result.disposed).size,7)
 for(const r of result.rows){
  assert.deepEqual(r.parts.map(p=>p.role).sort(),['EnemyBody','EnemyTrim'])
  for(const p of r.parts){
   assert(!result.disposed.includes(p.id));assert.deepEqual(p.size,[128,128]);assert.equal(p.encoding,3001);assert.equal(p.flip,false);assert.deepEqual(p.wrap,[1000,1000]);assert.deepEqual(p.filter,[1008,1006])
  }
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
