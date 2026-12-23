// Real GLTFLoader + ModelLibrary + _ensurePlayerRig. No renderer replacements.
const {chromium}=require('playwright')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const [base,old,next,output]=process.argv.slice(2).map(p=>path.resolve(p))
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium'})
 try{
 const results={}
 for(const [tag,root] of Object.entries({base,old,next})){
  const p=await browser.newPage()
  await p.route('http://127.0.0.1:34117/**',route=>{
    const url=new URL(route.request().url()).pathname
    if(url==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
    const file=path.resolve(root,'.'+url)
    if(file.startsWith(root+'/')&&fs.existsSync(file))return route.fulfill({path:file})
    return route.abort()
  })
  await p.goto('http://127.0.0.1:34117/')
  for(const f of ['vendor/three.min.js','vendor/GLTFLoader.js','vendor/SkeletonUtils.js','js/utils.js','js/items.js','js/scene3d.js'])await p.addScriptTag({url:'/'+f})
  const data=await p.evaluate(async()=>{
   const rec=await new Promise(resolve=>RS.ModelLibrary.load('hero/adventurer',resolve))
   if(rec.status!=='ready')throw Error('model')
   const scene=RS.Scene3D
   scene.dynGroup=new THREE.Group()
   const mixed={body:'rune_platebody',legs:'bronze_platelegs',gloves:'mystic_gloves',boots:'mystic_boots',head:'leather_coif'}
   const alt={body:'bronze_platebody',legs:'rune_platelegs',gloves:'rune_gauntlets',boots:'rune_boots',head:'rune_helm'}
   const gear=ids=>({gearDefs:Object.fromEntries(Object.entries(ids).map(([slot,id])=>{
     if(!RS.ITEMS[id])throw Error('missing item '+id)
     return [slot,RS.ITEMS[id]]
   }))})
   const ensure=ids=>scene._ensurePlayerRig(gear(ids))
   const primary=ensure(mixed)
   function state(r){
    const visible={}
    for(let [p,obj] of Object.entries(r.parts)){
      if(!/^Hero(Gear|Neutral|Body$|Hair$)/.test(p)||p.includes('Mesh'))continue
      let list=[]
      obj.traverseVisible(o=>{if(o.isMesh)for(const mat of [o.material].flat())list.push([mat.name,mat.color.getHexString(),mat.map?.uuid])})
      if(list.length)visible[p]=list
    }
    return visible
   }
   const colors=Object.fromEntries(Object.entries(mixed).map(([slot,id])=>[slot,RS.TIERS[RS.ITEMS[id].tier].color]))
   const m=state(primary)
   const mats=primary.mats||Object.values(primary.matMap)
   const beforeIds=mats.map(t=>t.uuid),maps=mats.map(t=>t.map?.uuid)
   const roles=['Armor','LegsPlate','GlovesRobe','BootsRobe','CoifLeather','HeroLicensedSkin','LeatherBody']
   let mismatch=0,empty,swapped,neutral
   for(let i=0;i<12;i++){
    swapped=state(ensure(alt))
    empty=state(ensure({}))
    neutral=state(ensure({legs:mixed.legs,boots:mixed.boots}))
    const again=ensure(mixed)
    if(JSON.stringify(state(again))!==JSON.stringify(m)||again!==primary)mismatch++
   }
   scene.playerRig=null
   const second=ensure(alt)
   const isolated=Object.keys(primary.matMap).every(k=>primary.matMap[k]!==second.matMap[k]&&primary.matMap[k].map===second.matMap[k].map)
   const stable=beforeIds.every((uid,i)=>mats[i].uuid===uid&&maps[i]===mats[i].map?.uuid)&&JSON.stringify(state(primary))===JSON.stringify(m)
   return {colors,slots:m,alt:swapped,empty,partial:neutral,cycles:12,mismatch,stable,isolated,materials:mats.length,roleCount:new Set(roles.map(k=>primary.matMap[k]?.uuid).filter(Boolean)).size,sharedPlateMap:primary.matMap.Armor?.map===primary.matMap.LegsPlate?.map,
     mounts:['weaponMountR','weaponMountL','shieldMountL','backShieldMount'].map(k=>primary[k].parent.name)}
  })
  results[tag]={renderer:sha(root+'/js/scene3d.js'),glb:sha(root+'/assets/models/hero/adventurer.glb'),...data}
  console.log(tag,data.materials,data.roleCount,data.mismatch,data.isolated,data.stable,JSON.stringify([data.slots.HeroGearArmor,data.slots.HeroGearLegs,data.slots.HeroGearGlovesRobe,data.slots.HeroGearBootsRobe].map(v=>v?.[0]?.slice(0,2))))
  await p.close()
 }
 fs.writeFileSync(output,JSON.stringify(results,null,2))
 const {base:a,old:o,next:n}=results
 assert.equal(o.glb,'3da49355deef1568c6191c6a7cd467282bff9dcb934ab6262627893ae724e121');assert.equal(n.glb,'35a3053e43fdb5d62b5384c8cf194476f2215bb22bdab8e427b180a0ee268ae0');assert.equal(n.renderer,'6ea3d54377089d4fa4781142bd5349bb1da9ce5d7e34d53cf431bd0332342442')
 assert.equal(o.slots.HeroGearArmor[0][1],o.slots.HeroGearLegs[0][1])
 assert.equal(o.slots.HeroGearLegs[0][1],o.slots.HeroGearGlovesRobe[0][1])
 assert.equal(n.roleCount,7);assert(n.isolated&&n.stable&&n.sharedPlateMap&&!n.mismatch)
 assert.deepEqual(n.mounts,a.mounts);assert.deepEqual(n.mounts,o.mounts)
 function match(item,name,col){
  assert.equal(item[0],name)
  for(let i of [0,2,4])assert(Math.abs(parseInt(item[1].slice(i,i+2),16)-parseInt(col.slice(i+1,i+3),16))<=1)
 }
 for(const [slot,part,role] of [['body','Armor','Armor'],['legs','Legs','LegsPlate'],['gloves','GlovesRobe','GlovesRobe'],['boots','BootsRobe','BootsRobe'],['head','HelmCoif','CoifLeather']]){
  match(n.slots['HeroGear'+part][0],role,n.colors[slot])
 }
 match(n.alt.HeroGearArmor[0],'Armor',n.colors.legs)
 match(n.alt.HeroGearLegs[0],'LegsPlate',n.colors.body)
 match(n.partial.HeroGearLegs[0],'LegsPlate',n.colors.legs)
 for(const part of ['Armor','Legs','Gloves','Boots','TunicSkirt'])assert(n.empty['HeroNeutral'+part])
 assert(!n.empty.HeroGearArmor&&!n.empty.HeroGearLegs&&!n.empty.HeroGearGlovesRobe)
 console.log('PASS')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
