'use strict'
module.exports=function hud(bounds) {
 const visible=[]
 for(const id of ['hud-timer-panel','hud-orbs','hud-stance','hud-objectives','hud-contract','hud-wilderness-badge','hud-world-badge','hud-follower','hud-dungeon-badge','hud-extract-ptr','hud-pack','btn-interact','interact-prompt','travel-prompt','extract-prompt','shrine-prompt','btn-attack','btn-heal','minimap-wrap','world-event-banner','hint','rare-whisper','levelup-banner']) {
   const el=document.getElementById(id)
   if(!el||el.closest('.hidden,[aria-hidden="true"]'))continue
   const r=el.getBoundingClientRect(),s=getComputedStyle(el)
   if(!(r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>.01))continue
   visible.push({id,rect:[r.left,r.top,r.right,r.bottom],overlap:bounds[0]<r.right&&bounds[2]>r.left&&bounds[1]<r.bottom&&bounds[3]>r.top})
 }
 return visible
}
