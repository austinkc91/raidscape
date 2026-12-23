'use strict'
// WorldLife day = 260 simulation seconds. One real UI clock bucket lasts
// 260 * 5 / 1440 = 0.902777... simulation seconds. Observe the first native
// frame of the SAME reserved bucket on each side. One exposure per site.

// Serialized intact by the broker. Reads existing production state only.
async function waitClock({slot,stage,spec}){
 const started=performance.now(),goal=60*Number(slot.slice(0,2))+Number(slot.slice(3))
 const W=window.RS.WorldLife, g=window.__game, cam=window.RS.Scene3D.camera
 let last=null,frames=0
 function frame(){
  const env=W.getEnvironment()
  const clock=env.clockText
  const [h,m]=clock.split(':').map(Number)
  // Unrounded time is recovered from the actual production sun arc.
  const angle=Math.atan2((-340-env.dirZ)/160,(env.dirX-520)/520)
  const minute=((angle/(2*Math.PI)+1.25)%1)*1440
  return {clock,bucket:h*60+m,minute,now:performance.now(),weather:env.weather,
   phase:env.phase,sun:[env.dirX,env.dirY,env.dirZ],player:[g.player.x,g.player.y],
   cam:cam.position.toArray(),hud:document.querySelector('#hud-world-badge .hwb-time')?.textContent||''}
 }
 return await new Promise((resolve,reject)=>{
  const fail=(why,at)=>reject(Error(spec.view+' '+stage+' '+why+' '+JSON.stringify({slot,last,at})))
  function tick(){
   try{
    const at=frame()
    frames++
    if(g.screen!=='raid'||!g.player.alive||g.insideDungeon||g.camera.userZoom!==(spec.zoom||1))return fail('scene changed',at)
    if(at.now-started>90000)return fail('natural clock timed out',at)
    if(!Number.isFinite(at.minute)||Math.abs(at.minute-(at.bucket+2.5))>2.500001)return fail('live solar arc and displayed clock disagree',at)
    if(last&&(at.minute<last.minute-.00001||at.bucket<last.bucket))return fail('clock regressed',at)
    if(at.bucket>goal)return fail('clock slot elapsed',at)
    if(stage==='prepare'&&at.bucket>=goal-10){
      if(at.bucket>=goal)return fail('insufficient preparation interval',at)
      return resolve({stage,slot,frames,started,last,at})
    }
    if(stage==='edge'&&at.bucket===goal){
      const ageMs=(at.minute-goal)*(260000/1440)
      if(!last||last.bucket!==goal-5||ageMs<-.001||ageMs>50.5)return fail('missed first natural frame',at)
      if(!at.hud.includes(slot)||at.clock!==slot||at.phase!==W.getPhase()||at.weather!==W.getWeather())return fail('HUD or environment incoherent',at)
      if(Math.hypot(at.player[0]-spec.x,at.player[1]-spec.y)>=1)return fail('player displaced',at)
      if(RS.Render.getFloatRects().length)return fail('active world floats',at)
      for(const id of ['hint','levelup-banner','world-event-banner','rare-whisper','rs-prog-toasts']){
       const el=document.getElementById(id)
       if(!el||!el.getClientRects().length||(id==='rs-prog-toasts'&&!el.children.length))continue
       let visible=true
       for(let p=el;p;p=p.parentElement){
        const css=getComputedStyle(p)
        if(css.display==='none'||css.visibility==='hidden'||Number(css.opacity)===0){visible=false;break}
       }
       if(visible)return fail('overlay at shutter '+id,at)
      }
      return resolve({stage,slot,frames,started,last,at,ageMs})
    }
    last=at
    requestAnimationFrame(tick)
   }catch(e){reject(e)}
  }
  tick()
 })
}
module.exports={waitClock}
