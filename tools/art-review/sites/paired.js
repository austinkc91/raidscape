#!/usr/bin/env node
'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process')
const [mode,...args]=process.argv.slice(2)
assert(['trees','services'].includes(mode)&&args.length===3,'node paired.js trees|services BASE CANDIDATE NEW')
const [base,candidate,out]=args.map(x=>fs.realpathSync(path.dirname(path.resolve(x)))+'/'+path.basename(path.resolve(x)))
const broker=process.env.BROKER,visual=process.env.VISUAL,warm=process.env.WARM
for(const f of [broker,visual,warm])assert(f&&fs.statSync(f).isFile(),'Set BROKER, VISUAL and WARM')
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const tree=mode==='trees',pin=require(tree?'./30l.json':'./29j.json')
function verify(){
 for(const [root,ref] of [[base,pin.base],[candidate,pin.head]]){
  assert(path.relative(fs.realpathSync(root),out).startsWith('..'+path.sep))
  const git=(...a)=>cp.execFileSync('git',['-C',root,...a],{encoding:'utf8'}).trim()
  assert.equal(git('rev-parse','HEAD'),ref)
  assert.equal(git('status','--porcelain'),'','Use clean pinned roots')
 }
 for(const [file,desc] of Object.entries(pin.files))assert.equal(hash(path.join(candidate,file)),desc.sha256)
 for(const [file,sha] of Object.entries(pin.dependencies))assert.equal(hash(path.join(candidate,file)),sha)
}
verify()
fs.mkdirSync(out)
const dirs=[path.join(out,'before'),path.join(out,'after')]
function invoke(file,argv,env={}){cp.execFileSync(process.execPath,[file,...argv],{stdio:'inherit',env:{...process.env,HARNESS_NATIVE_GPU:'1',...env}})}
const views=dirs.map((dir,i)=>{
 invoke(broker,[[base,candidate][i],dir,path.join(__dirname,mode+'.js'),'424'],{CANDIDATE:String(i)})
 verify()
 const result=JSON.parse(fs.readFileSync(path.join(dir,'browser-harness-result.json')))
 assert(result.ok&&result.errors.length===0&&result.seed===424)
 assert.deepEqual(result.viewport,[844,390])
 assert(/Metal/i.test(result.renderer.renderer)&&!/swiftshader|llvmpipe/i.test(result.renderer.renderer))
 const fields=Object.fromEntries(result.records.map(r=>[r.name,r.value]))
 assert(fields.done)
 if(tree){
  assert(fields.decodedTreeMaps?.models?.tree_oak?.length&&fields.decodedTreeMaps.models.tree_pine?.length)
  for(const [k,sha] of Object.entries(fields.served.hashes)){
   assert.equal(sha,hash(path.join([base,candidate][i],'assets/models',k)),k)
  }
  for(const k of ['nature/nature_atlas.png','nature/nature_normal.png',...(i?['nature/oak_pine_atlas.png','nature/oak_pine_normal.png']:[])]){
   assert.equal(fields.served.hashes[k],pin.dependencies['assets/models/'+k])
  }
 }
 const names=tree?fields.visualViews:['bank','market','forge'].map(k=>fields['target-'+k+'-retry']?k+'-retry':k)
 for(const name of tree?['idle','idle-repeat']:['bank','market','forge']){
  const w=fields['warm-frames:'+name]
  assert.equal(w.warmup,20);assert.equal(w.raw.length,120);assert.equal(w.summary.count,120)
  assert(w.raw.every(x=>x.ms>0&&x.triangles>0&&x.calls>0))
 }
 return names
})
assert.deepEqual(views[0],views[1])
invoke(warm,[...dirs,...tree?['idle','idle-repeat']:views[0].map(k=>k.replace('-retry',''))])
invoke(visual,[...dirs.map(d=>path.join(d,'browser-harness-result.json')),...views[0]])
console.log('Inspect every PNG pair for actual subject coverage and review absolute native frame budgets.')
