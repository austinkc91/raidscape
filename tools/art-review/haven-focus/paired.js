#!/usr/bin/env node
'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process')
const [mode,...args]=process.argv.slice(2)
assert(mode==='services'&&args.length===3,'node paired.js services BASE CANDIDATE NEW')
const poses=require('./poses.json'),{verify:guard,pair}=require('./guards')
const [base,candidate,out]=args.map(x=>fs.realpathSync(path.dirname(path.resolve(x)))+'/'+path.basename(path.resolve(x)))
const broker=process.env.BROKER,visual=process.env.VISUAL,warm=process.env.WARM
for(const f of [broker,visual,warm])assert(f&&fs.statSync(f).isFile(),'Set BROKER, VISUAL and WARM')
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const pin=require('./29j.json')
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
const focused=[]
const views=dirs.map((dir,i)=>{
 invoke(broker,[[base,candidate][i],dir,path.join(__dirname,mode+'.js'),'424'],{CANDIDATE:String(i)})
 verify()
 const result=JSON.parse(fs.readFileSync(path.join(dir,'browser-harness-result.json')))
 assert(result.ok&&result.errors.length===0&&result.seed===424)
 assert.deepEqual(result.viewport,[844,390])
 assert(/Metal/i.test(result.renderer.renderer)&&!/swiftshader|llvmpipe/i.test(result.renderer.renderer))
 const fields=Object.fromEntries(result.records.map(r=>[r.name,r.value]))
 assert(fields.done)
 focused.push(fields)
 const names=poses.map(v=>v.name)
 for(const v of poses){
  const name=v.name, f=fields['frame-'+name], receipt=fields['visual-proof:'+name]
  guard(v,f)
  for(const edge of [receipt.before,receipt.after]){
    assert.equal(edge.env.clockText,v.clock,name+' visual clock')
    assert.equal(edge.env.weather,f.weather,name+' weather')
    assert(edge.camera.every((x,i)=>Math.abs(x-f.camera[i])<.25),name+' camera')
    assert(edge.player.every((x,i)=>Math.abs(x-f.player[i])<.01),name+' player')
  }
  const w=fields['warm-frames:'+name]
  assert.equal(w.warmup,20);assert.equal(w.raw.length,120);assert.equal(w.summary.count,120)
  assert(w.raw.every(x=>x.ms>0&&x.triangles>0&&x.calls>0))
 }
 return names
})
assert.deepEqual(views[0],views[1])
for(const name of views[0])pair(...focused.map(fields=>fields['frame-'+name]))
invoke(warm,[...dirs,...views[0]])
invoke(visual,[...dirs.map(d=>path.join(d,'browser-harness-result.json')),...views[0]])
console.log('Inspect every PNG pair for actual subject coverage and review absolute native frame budgets.')
