module.exports=async({page,shot,record,ids,v5,assert,out})=>{
 const state=async(label,spec,show=true)=>{
  const t=await page.evaluate(spec=>applySet(spec),spec)
  record('state:'+label,t)
  for(let [slot,id] of Object.entries(spec)){
   assert.equal((t.actual[slot]||''),id||'',label+' '+slot+' inventory')
   if(v5||slot!=='body'||id)assert.equal(t.gear[slot],id||'',label+' '+slot+' rig')
  }
  const x=t.vis
  if(v5){
   for(let [slot,key] of Object.entries({body:'Armor',legs:'Legs',gloves:'Gloves',boots:'Boots'})){
    assert.equal(x['HeroNeutral'+key],!t.actual[slot],label+': '+key)
    assert.equal(['','Leather','Robe'].filter(suffix=>x['HeroGear'+key+suffix]).length,t.actual[slot]?1:0,label+' '+slot)
   }
   assert.equal(x.HeroNeutralTunicSkirt,!t.actual.body);assert.equal(x.HeroHair,!t.actual.head)
  }
  if(show)await shot(label)
  return t
 }
 const strip={head:null,legs:null,boots:null,body:null,gloves:null,neck:null,ring:null,cape:null,shield:null}
 if(process.env.OCCLUSION_ONLY==='1')return require('./warm')({page,record,ids,v5,assert,state,strip,shot})
 const bare=await state('A-neutral',strip)
 const b=await state('B-leather',{head:ids.headleather,body:ids.bodyleather,boots:ids.bootsleather,legs:ids.legsleather,gloves:ids.glovesleather})
 assert(b.vis.HeroGearArmorLeather&&!b.vis.HeroHair)
 await page.evaluate(()=>aimAt(10924,8068,1.85))
 await shot('B-leather-maxzoom')
 const low=await state('C0-bronze',{body:ids.bronze},false)
 const c=await state('C-metal',{head:ids.headrune,body:ids.bodyrune})
 assert(c.vis.HeroGearArmor&&!c.vis.HeroHair)
 const d=await state('D-robe',{head:ids.headmystic,body:ids.bodymystic})
 assert(d.vis.HeroGearArmorRobe&&!d.vis.HeroHair)
 const tiers=await page.evaluate(()=>Object.fromEntries(['bronze','rune','mystic'].map(t=>[t,RS.TIERS[t].color.toLowerCase().slice(1)])))
 record('tier-comparison',{tiers,low:low.tint.Armor,high:c.tint.Armor,robe:d.tint.RobeBody})
 for(let [got,want] of [[low.tint.Armor,tiers.bronze],[c.tint.Armor,tiers.rune],[d.tint.RobeBody,tiers.mystic]]){
  assert([0,2,4].every(i=>Math.abs(parseInt(got.slice(i,i+2),16)-parseInt(want.slice(i,i+2),16))<=6),got+' vs '+want)
 }
 assert.notEqual(low.tint.Armor,c.tint.Armor)
 const e=await state('E-nohead',{head:null});assert(e.vis.HeroHair)
 const f=await state('F-bodyless-legs',{body:null})
 if(v5)assert(f.vis.HeroNeutralTunicSkirt&&f.vis.HeroGearLegsLeather&&!f.vis.HeroNeutralLegs)
 else record('baseline-stale-gear',{rig:f.gear.body,inventory:f.actual.body||null})
 await state('G-mixed',{body:ids.bodyrune,gloves:ids.glovesmystic,boots:ids.bootsmystic})
 const h=await state('H-accessories',{cape:ids.cape,neck:ids.neck,ring:ids.ring})
 assert(h.vis.HeroGearCape&&h.vis.HeroGearPendant&&h.vis.HeroGearRing)
 const i=await state('I1-melee',{weapon:ids.sword,shield:ids.shield})
 assert.equal(i.weaponPart,'HeroWeaponSword');assert(i.mounted.some(m=>m[2]==='forearm_L')&&i.mounted.some(m=>m[2]==='hand_R'))
 const j=await state('I2-staff',{weapon:ids.staff})
 assert.equal(j.weaponPart,'HeroWeaponStaff')
 const k=await state('I3-bow',{weapon:ids.bow})
 assert(/^HeroWeaponBow/.test(k.weaponPart)&&k.vis.HeroGearQuiver)
 assert(k.mounted.some(m=>m[2]==='chest')&&!k.back.round.some(Boolean)&&!k.back.kite.some(Boolean))
 await state('J1-empty',{body:null,legs:null},false)
 await state('J2-leather',{body:ids.bodyleather},false)
 await state('J3-remove',{body:null},false)
 await state('J4-return',{body:ids.bodyleather,head:ids.headleather},false)
 await state('J5-hair',{head:null})
 await require('./warm')({page,record,ids,v5,assert,state,strip,shot})
}
