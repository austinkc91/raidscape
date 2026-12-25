// Raidscape Shattered Realms atlas. Inspect all planned regions; only the
// runtime can grant an actual deployment. This module never changes game state.
(function(){
  'use strict';
  const RS=window.RS=window.RS||{};
  const STYLE_ID='rs-continent-atlas-style';
  const STYLE=`
.rs-ca{--ca-gold:#e2c489;--ca-muted:#adbdba;--ca-bg:#17272a;color:#f4e6ca;font-family:inherit;display:flex;flex-direction:column;gap:8px;min-width:0}
.rs-ca *{box-sizing:border-box}
.rs-ca-heading{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
.rs-ca-title{font-size:clamp(16px,2vw,24px);letter-spacing:.08em;text-transform:uppercase;font-weight:800;color:var(--ca-gold)}
.rs-ca-kicker{font-weight:600;font-size:10px;line-height:1.2;color:var(--ca-muted);text-transform:uppercase;letter-spacing:.08em}
.rs-ca-view{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(210px,1fr);gap:10px;align-items:start;min-width:0}
.rs-ca-map{position:relative;min-width:0;aspect-ratio:3/2;overflow:hidden;background:#1b353b;border:1px solid #ac9565;border-radius:8px}
.rs-ca-mapimg{position:absolute;width:100%;height:100%;inset:0;object-fit:fill;display:block;pointer-events:none}
.rs-ca-pin{position:absolute;transform:translate(-50%,-50%);width:clamp(27px,3.25vw,40px);height:clamp(27px,3.25vw,40px);min-width:0;padding:0!important;display:grid;place-content:center;line-height:1!important;font-weight:900;font-size:12px!important;letter-spacing:0!important;border:2px solid #9db6b0!important;border-radius:50%!important;background:#162c31e8!important;color:#e9f0e5!important;box-shadow:0 2px 6px #000a;z-index:2;cursor:pointer}
.rs-ca-pin[data-ready="true"]{border-color:#ddc58d!important;color:#fff4c7!important}
.rs-ca-pin[aria-pressed="true"]{border-color:#ffe29b!important;background:#f5d48c!important;color:#24302a!important;box-shadow:0 0 0 3px #a77c4499,0 2px 7px #0009;z-index:3}
.rs-ca-pin[hidden]{display:none!important}
.rs-ca-pin:focus-visible,.rs-ca-entry:focus-visible,.rs-ca-region-btn:focus-visible{outline:2px solid #f5d69a;outline-offset:2px}
.rs-ca-panel{display:flex;flex-direction:column;gap:7px;min-width:0;max-height:100%;padding:10px;border:1px solid #786848;border-radius:8px;background:linear-gradient(#25363a,#172427)}
.rs-ca-region-name{font-size:clamp(16px,2vw,23px);font-weight:800;line-height:1.1;color:var(--ca-gold);margin:0}
.rs-ca-status{display:inline-flex;align-self:flex-start;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;padding:3px 7px;border:1px solid #8d8e76;color:#dbd4bb;border-radius:5px;background:#314040}
.rs-ca-status[data-state="ready"]{color:#bdf2c5;border-color:#7dae88;background:#273e33}
.rs-ca-status[data-state="locked"]{color:#f6d79a;border-color:#a68f55;background:#423729}
.rs-ca-desc{font-size:12px;line-height:1.35;margin:0;color:#e4e5d6}
.rs-ca-detail{font-size:11px;line-height:1.25;color:#c9d5c8;margin:0;display:grid;grid-template-columns:65px 1fr;gap:4px 6px}
.rs-ca-detail dt{margin:0;color:#9fb5ad;font-weight:700}.rs-ca-detail dd{margin:0;min-width:0;overflow-wrap:anywhere}
.rs-ca-entry{width:100%;padding:9px 6px!important;font-size:12px!important;font-weight:800!important;line-height:1.1!important;border:1px solid #d2b578!important;border-radius:6px!important;color:#241e16!important;background:#e4c58b!important;cursor:pointer}
.rs-ca-entry:disabled{background:#353f3f!important;color:#9eaeaa!important;border-color:#5c6c66!important;cursor:not-allowed!important;opacity:1!important}
.rs-ca-list{display:flex;gap:5px;overflow-x:auto;padding-bottom:3px;scrollbar-color:#af9466 #223334;scrollbar-width:thin}
.rs-ca-region-btn{flex:0 0 auto;padding:6px 9px!important;max-width:180px;min-height:28px;font-size:10px!important;line-height:1.1!important;color:#d9dbc6!important;background:#28383b!important;border:1px solid #5e736c!important;border-radius:5px!important;white-space:nowrap;cursor:pointer}
.rs-ca-region-btn[aria-pressed="true"]{border-color:#e2c489!important;color:#ffe0a2!important;background:#423b2b!important}
.rs-ca-foot{font-size:10px;line-height:1.25;color:#aebcb2;margin:0}
.rs-ca-route{font-size:11px;line-height:1.3;margin:0;padding-left:7px;border-left:3px solid #7dae88;color:#d5e6d3;overflow-wrap:anywhere}
.rs-ca-route[data-state="blocked"]{border-left-color:#c9924e;color:#f0dcae}
.rs-ca-route[hidden]{display:none}
.rs-ca-echo{display:flex;flex-direction:column;gap:2px;padding:6px 8px;border:1px dashed #7a6a45;border-radius:6px;background:#20302f;min-width:0}
.rs-ca-echo-title{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:var(--ca-gold)}
.rs-ca-echo-text{font-size:11px;line-height:1.3;margin:0;color:#d8dcc8;overflow-wrap:anywhere}
.rs-ca-pilgrim{display:flex;align-items:center;gap:8px;flex:none;min-width:0;padding:5px 9px;border:1px solid #7a6a45;border-radius:6px;background:linear-gradient(#263632,#1c2a2c);font-size:11px;line-height:1.2}
.rs-ca-pilgrim[hidden]{display:none!important}
.rs-ca-pilgrim-title{font-weight:800;color:var(--ca-gold);text-transform:uppercase;letter-spacing:.06em;font-size:10px;white-space:nowrap}
.rs-ca-pilgrim-progress{font-weight:800;color:#f4e6ca;white-space:nowrap;font-variant-numeric:tabular-nums}
.rs-ca-pilgrim-track{display:flex;gap:3px;align-items:center;flex:none}
.rs-ca-pilgrim-dot{width:7px;height:7px;border-radius:50%;background:#3a4a48;border:1px solid #5e736c;display:inline-block}
.rs-ca-pilgrim-dot.on{background:#e2c489;border-color:#ffe29b}
.rs-ca-pilgrim-next{color:#cfe3d2;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rs-ca-crown{display:flex;align-items:center;gap:8px;flex:none;min-width:0;padding:5px 9px;border:1px solid #57507a;border-radius:6px;background:linear-gradient(#232438,#191a2b);font-size:11px;line-height:1.2}
.rs-ca-crown[hidden]{display:none!important}
.rs-ca-crown-title{font-weight:800;color:#c3b1ff;text-transform:uppercase;letter-spacing:.06em;font-size:10px;white-space:nowrap}
.rs-ca-crown-progress{font-weight:800;color:#e9e2ff;white-space:nowrap;font-variant-numeric:tabular-nums}
.rs-ca-crown-track{display:flex;gap:3px;align-items:center;flex:1;min-width:0;flex-wrap:wrap}
.rs-ca-crown-star{width:7px;height:7px;border-radius:50%;background:#33334e;border:1px solid #52527a;display:inline-block}
.rs-ca-crown-star.on{background:#c9b3ff;border-color:#e6d9ff;box-shadow:0 0 4px #9d7bff}
.rs-ca-crown-star-echo{border-radius:2px;transform:rotate(45deg)}
.rs-ca-crown-note{color:#cfc9e6;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rs-ca-crown-note.earned{color:#ffe9a8;font-weight:800}
.rs-ca-seal-tally{display:flex;align-items:center;gap:8px;flex:none;min-width:0;padding:5px 9px;border:1px solid #6a5a3a;border-radius:6px;background:linear-gradient(#2c2a22,#201f18);font-size:11px;line-height:1.2}
.rs-ca-seal-tally[hidden]{display:none!important}
.rs-ca-seal-tally-title{font-weight:800;color:var(--ca-gold);text-transform:uppercase;letter-spacing:.06em;font-size:10px;white-space:nowrap}
.rs-ca-seal-tally-progress{font-weight:800;color:#f4e6ca;white-space:nowrap;font-variant-numeric:tabular-nums}
.rs-ca-seal{display:flex;flex-direction:column;gap:2px;flex:none;min-width:0;padding:5px 9px;border:1px solid #6a5a3a;border-radius:6px;background:linear-gradient(#26302a,#1c2422);font-size:11px;line-height:1.25}
.rs-ca-seal[hidden]{display:none!important}
.rs-ca-seal-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.rs-ca-seal-title{font-weight:800;color:var(--ca-gold);text-transform:uppercase;letter-spacing:.06em;font-size:10px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rs-ca-seal-progress{font-weight:800;color:#f4e6ca;white-space:nowrap;font-variant-numeric:tabular-nums}
.rs-ca-seal-steps{display:flex;flex-direction:column;gap:1px;min-width:0}
.rs-ca-seal-step{color:#9fb0a4;overflow-wrap:anywhere}
.rs-ca-seal-step.on{color:#e8d9ae}
.rs-ca-seal-note{color:#cfe3d2;font-size:10px}
.rs-ca-seal-note.earned{color:#ffe9a8;font-weight:800}
@media(max-height:500px) and (orientation:landscape){
 .rs-ca{gap:4px}.rs-ca-title{font-size:15px}.rs-ca-view{gap:6px;grid-template-columns:minmax(0,1.4fr) minmax(190px,1fr)}
 .rs-ca-map{width:min(100%,calc((100vh - 90px) * 1.5))}
 .rs-ca-panel{padding:7px;gap:5px}.rs-ca-region-name{font-size:16px}.rs-ca-desc{font-size:10px}.rs-ca-detail{font-size:10px;gap:2px 4px;grid-template-columns:56px 1fr}
 .rs-ca-kicker,.rs-ca-foot{font-size:9px}.rs-ca-route{font-size:10px}.rs-ca-echo{padding:4px 7px;gap:1px}.rs-ca-echo-title{font-size:9px}.rs-ca-echo-text{font-size:10px}.rs-ca-pin{width:30px;height:30px;font-size:11px!important}.rs-ca-region-btn{min-height:28px;padding:4px 7px!important}
 .rs-ca-pilgrim{padding:3px 8px;gap:6px}.rs-ca-pilgrim-title,.rs-ca-pilgrim-progress{font-size:9px}.rs-ca-pilgrim-next{font-size:10px}.rs-ca-pilgrim-dot{width:6px;height:6px}
 .rs-ca-crown{padding:3px 8px;gap:6px}.rs-ca-crown-title,.rs-ca-crown-progress{font-size:9px}.rs-ca-crown-note{font-size:10px}.rs-ca-crown-star{width:6px;height:6px}
 .rs-ca-seal,.rs-ca-seal-tally{padding:3px 8px;gap:4px}.rs-ca-seal-title,.rs-ca-seal-tally-title,.rs-ca-seal-progress,.rs-ca-seal-tally-progress{font-size:9px}.rs-ca-seal-step{font-size:10px}.rs-ca-seal-note{font-size:9px}
 .rs-ca-entry{padding:8px 5px!important;min-height:36px}
}
@media(max-width:560px) and (orientation:portrait){.rs-ca-view{grid-template-columns:1fr}.rs-ca-panel{max-height:none}}
.rs-ca-modal{position:fixed;inset:0;z-index:150;display:flex;box-sizing:border-box;overflow:hidden;background:radial-gradient(ellipse at 20% 30%,#283e3e,#0e1b20 78%);padding:calc(env(safe-area-inset-top,0px) + 7px) calc(env(safe-area-inset-right,0px) + 10px) calc(env(safe-area-inset-bottom,0px) + 7px) calc(env(safe-area-inset-left,0px) + 10px);font-family:Georgia,serif;touch-action:manipulation}
.rs-ca-modal .rs-ca{width:100%;height:100%;max-width:1680px;margin:auto;min-height:0;gap:7px}
.rs-ca-modal .rs-ca-heading{flex:none;align-items:center;flex-wrap:nowrap;min-height:36px}
.rs-ca-titleblock{display:flex;flex-direction:column;gap:2px;min-width:0}
.rs-ca-modal .rs-ca-title{white-space:nowrap;font-size:clamp(16px,2.5vw,29px);letter-spacing:.055em}
.rs-ca-tools{display:flex;gap:6px;align-items:center;flex:none}
.rs-ca-tool{border:1px solid #9e8b60!important;border-radius:6px!important;background:#26373a!important;color:#eddfba!important;min-height:36px;padding:5px 10px!important;font-size:12px!important;font-weight:800!important;cursor:pointer;white-space:nowrap}
.rs-ca-tool:focus-visible{outline:2px solid #f5d69a;outline-offset:2px}
.rs-ca-close{border-color:#c6ac75!important;background:#483d2e!important;min-width:40px}
.rs-ca-modal .rs-ca-view{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1.64fr) minmax(220px,1fr);gap:9px;align-items:stretch}
.rs-ca-modal .rs-ca-map{width:min(100%,calc((100dvh - 64px) * 1.5));height:auto;max-height:100%;aspect-ratio:3/2;justify-self:center;align-self:center;border-radius:7px;box-shadow:0 4px 20px #0007}
.rs-ca-modal .rs-ca-panel{min-height:0;max-height:none;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:10px;align-self:stretch}
.rs-ca-modal .rs-ca-list,.rs-ca-modal .rs-ca-foot-global{display:none}
.rs-ca-modal .rs-ca-pin{width:34px;height:34px;font-size:12px!important}
.rs-ca-place-pin{position:absolute;transform:translate(-50%,-50%);border:1.5px solid #ede0ac!important;border-radius:50%!important;background:#152b30e8!important;color:#f5e9bd!important;min-width:0;padding:0!important;width:25px;height:25px;display:grid;place-content:center;font-size:10px!important;font-weight:800;cursor:pointer;z-index:2}
.rs-ca-place-pin[aria-pressed="true"]{background:#dcb970!important;color:#152b30!important;z-index:4}
.rs-ca-places{display:flex;flex-direction:column;gap:4px;min-height:0}
.rs-ca-modal .rs-ca-places{flex:1 1 0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.rs-ca-modal .rs-ca-panel>.rs-ca-entry{flex:none}
.rs-ca-modal .rs-ca-place-row{flex:none}
.rs-ca-routes{display:flex;flex-direction:column;gap:3px;min-height:0}
.rs-ca-route{display:flex;flex-direction:column;gap:1px;border:1px solid #3d5250;border-radius:6px;padding:4px 6px;background:#1c2b2e}
.rs-ca-route strong{font-size:11px;color:#e8dcc0}
.rs-ca-route span{font-size:10px;color:#a9bfb4}
.rs-ca-place-row{text-align:left;display:flex;gap:8px;align-items:center;background:#26383a!important;color:#e8dfcb!important;border:1px solid #4d6764!important;border-radius:5px!important;min-height:30px;padding:5px 8px!important;font-size:11px!important;cursor:pointer}
.rs-ca-place-row[aria-pressed="true"]{border-color:#e2c489!important;color:#ffe0a2!important}
.rs-ca-place-row strong{font-size:11px;flex:1}.rs-ca-place-row small{font-size:9px;text-transform:uppercase;color:#9fbbb0}
.rs-ca-extent{font-size:10px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#e2c489;margin:0}
/* Fit the native map to both grid dimensions, including space used by wrapped controls. */
@media (orientation:landscape){
 .rs-ca-modal .rs-ca-view:has(.rs-ca-mapcanvas){container-type:size}
 .rs-ca-modal .rs-ca-map:has(.rs-ca-mapcanvas){width:min(100%,calc(150cqh + 1px))}
}
.rs-ca-mapcanvas{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:1}
.rs-ca-mapcap{position:absolute;left:6px;bottom:24px;z-index:1;font-size:9px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#f0e2b6;background:#14262ad9;border:1px solid #8d7c50;border-radius:4px;padding:2px 6px;pointer-events:none}
.rs-ca-mapmark{position:absolute;transform:translate(-50%,-50%);z-index:1;display:grid;place-content:center;width:18px;height:18px;border-radius:50%;font-size:9px;font-weight:800;line-height:1;pointer-events:none}
.rs-ca-zone{background:#2c4a3ae6;border:1.5px solid #8fc79a;color:#d9f2dc}
.rs-ca-spawn{background:#274058e6;border:1.5px solid #8fb7dd;color:#dceafa;width:20px;height:20px}
.rs-ca-gate{width:auto;height:auto;min-width:18px;border-radius:9px;padding:1px 5px;background:#3a3226e6;border:1.5px solid #c9924e;color:#f0dcae}
.rs-ca-gate[data-open="true"]{border-color:#7dae88;color:#c9ecd0;background:#24382be6}
.rs-ca-mapimg{max-width:none!important;max-height:none!important}
@media(max-height:500px) and (orientation:landscape){
 .rs-ca-modal .rs-ca-heading{min-height:34px}.rs-ca-modal .rs-ca-tool{min-height:32px;padding:4px 8px!important;font-size:11px!important}
 .rs-ca-modal .rs-ca-pin{width:31px;height:31px}.rs-ca-modal .rs-ca-panel{padding:7px;gap:5px}
 .rs-ca-modal .rs-ca-view{grid-template-columns:minmax(0,1.62fr) minmax(190px,1fr)}
}
@media(max-width:560px) and (orientation:portrait){
 .rs-ca-modal .rs-ca-view{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}
 .rs-ca-modal .rs-ca-map{width:min(100%,calc(44dvh * 1.5))}.rs-ca-modal .rs-ca-title{font-size:15px}.rs-ca-modal .rs-ca-pin{width:27px;height:27px}
}

`;
  function node(tag, cls, text) {
    const e=document.createElement(tag);
    if(cls)e.className=cls;
    if(text!==undefined)e.textContent=String(text);
    return e;
  }
  function style(){
    if(document.getElementById(STYLE_ID))return;
    const s=node('style');s.id=STYLE_ID;s.textContent=STYLE;document.head.appendChild(s);
  }
  // Field Journal of the Echoes. Read-only reader over the existing Save
  // discovery record: an unrevealed echo offers only a cryptic hint; the exact
  // name and story appear only after the native discovery key is recorded.
  // The journal never marks discovery, pays rewards or touches save state.
  const ECHOES=Object.freeze({
    verdant:{name:'The Root That Remembers',hint:'Older circles hum beneath the canopy; the tallest roots keep one secret.',story:'Deep in the Verdant Crown a druid seedling drank from the first spring and still remembers the day the forest was planted. Its roots trace every footstep taken above them.'},
    storm:{name:'Siren’s Lost Bell',hint:'Where thunder drowns the surf, a drowned bell still keeps the tide’s hours.',story:'A ferryman’s bell still rings beneath Siren’s Teeth, from the storm he refused to abandon his ship in. Sailors swear it tolls only for those listening for something they have lost.'},
    frost:{name:'Frostbound Lantern',hint:'One monastery window burns blue through a hundred winters; its flame never melts.',story:'In the belfry of Aurora Monastery a lantern wrapped in ice has burned since the first blizzard. Pilgrims who warm their hands at it dream of the dawn it was lit to greet.'},
    emerald:{name:'The Unfading Seed',hint:'Every terrace of the Hanging Gardens grew from one seed; one bloom refuses to die.',story:'The Hanging Gardens were grown from a single seed carried by a fallen star-cartographer. One flower of that seed has never wilted, and the vines lean away from any who mean it harm.'},
    sable:{name:'Drowned Crown Fragment',hint:'A king sank with his fen; the reeds glow only where his crown still glimmers.',story:'The last Titan king walked into Sablefen wearing his crown rather than surrender it. Fishers still haul up shards of it, and the bioluminescent reeds brighten around every piece returned.'},
    sun:{name:'The Noon Mirror',hint:'At the pyramid’s heart a pool holds the sky, and at noon it looks back at you.',story:'Beneath the sunken pyramid of the Crown of the Sun a polished stone pool mirrors the noon sky even underground. Those who stare too long see a throne that is already occupied.'},
    ash:{name:'Cinder Memory',hint:'The monolith cools but never darkens; it replays the last light of a burning sky.',story:'The Black Sun Monolith drank the last light of a sun that died in fury. On still nights it glows from within, replaying the final hour of a kingdom that refused to kneel to the dark.'},
    star:{name:'Starfall Fragment',hint:'One star of the broken constellation is still falling; it hums to those who wait.',story:'When the Shattered Constellation broke, one fragment fell into the caldera and has been falling ever since. Starstone mages harvest its light, which shows the sky as it was the night it broke.'},
    aurora:{name:'The Light Beneath',hint:'The spire burns cold; the truest light sleeps under the ice it illuminates.',story:'The Northlight Spire was raised not to hold the light but to hide it: beneath the glacier lies an older radiance the crystals only echo. When the aurora falters, the ice hums a warning.'},
    dread:{name:'The Last Vow',hint:'An oath outlived the city; the basilica keeps a vigil nobody ever ended.',story:'The Pale Basilica’s final vigil was sworn by a guardian who promised to hold the door until dawn. Dawn never came, but the door has never opened, and the bone arches lean in to listen.'},
    tide:{name:'The Pearl in the Fog',hint:'A lantern on the reef lures ships to stone; the fog keeps everything it takes.',story:'Smugglers once hung a pearl inside a reef lantern to light their illegal runs. The pearl is still there, and on foggy nights the tide settles lost ships around it like offerings.'},
    obs:{name:'The Iron Heart',hint:'The forge-god’s crown still beats; every lava channel is a vein of it.',story:'Beneath the Iron Crown the heart of the first forge-god never stopped beating. The lava channels of the Obsidian Crucible are its veins, and the fortress was built to muffle it, not guard it.'},
    abyss:{name:'The Broken Star',hint:'The moon broke so something could look out; the rift keeps its gaze fixed.',story:'The Ruptured Moon was not shattered by impact but by hatching. What emerged wears starlight as a mask, and the cosmic storm above the Abyssal Throne is the sound of its first breath.'}
  });
  function echoJournal(regionId){
    if(typeof regionId!=='string'||!Object.prototype.hasOwnProperty.call(ECHOES,regionId))return null;
    const entry=ECHOES[regionId];
    const D=RS.ContinentData;
    const region=D&&typeof D.getRegion==='function'?D.getRegion(regionId):null;
    const anchorId=regionId+'-landmark';
    // Anchor on the region's actual landmark; legacy or unanchored regions never echo.
    if(!region||!region.landmark||region.landmark.id!==anchorId)return null;
    const key='landmark:'+regionId+'-veil-echo';
    const revealed=!!(RS.Save&&typeof RS.Save.isDiscovered==='function'&&RS.Save.isDiscovered(key));
    if(revealed)return Object.freeze({regionId,anchorId,key,revealed:true,name:entry.name,story:entry.story});
    return Object.freeze({regionId,anchorId,key,revealed:false,hint:entry.hint});
  }
  function readiness(region,options) {
    // Entry authority remains in the caller. A planned region cannot become
    // available just because of a permissive callback.
    const active=region.implementation==='existing'||!!RS.ContinentRuntime?.getProfile?.(region.id)||(!RS.ContinentRuntime&&region.implementation==='pilot');
    if(!active)return {ready:false,state:'planned',label:'Planned — not deployed'};
    let result=region.playable===true;
    if(typeof options.canEnter==='function')result=options.canEnter(region.id);
    const ready=result===true||(result&&typeof result==='object'&&(result.allowed===true||result.ok===true||result.canEnter===true));
    if(ready)return {ready:true,state:'ready',label:'Available'};
    // Until pilot is explicitly active in runtime, no false availability.
    const detail=result&&typeof result==='object'&&(result.reason||result.message);
    return {ready:false,state:'locked',label:detail||'Locked — level or region requirement'};
  }
  function renderInto(container,options={}){
    if(!container || !container.appendChild)throw new TypeError('Atlas container required');
    const D=RS.ContinentData;if(!D)throw new Error('Continent registry unavailable');
    style();
    const root=node('section','rs-ca');
    root.setAttribute('aria-label','Shattered Realms continent atlas');
    const heading=node('div','rs-ca-heading');
    const titleBlock=node('div','rs-ca-titleblock');
    titleBlock.append(node('span','rs-ca-title','The Shattered Realms'),node('span','rs-ca-kicker','14 regions · 131 mapped places'));
    const tools=node('div','rs-ca-tools'),detailToggle=node('button','rs-ca-tool','Region detail');
    detailToggle.type='button';detailToggle.setAttribute('aria-pressed','false');tools.append(detailToggle);
    if(options.onClose){const close=node('button','rs-ca-tool rs-ca-close','← Back');close.type='button';close.setAttribute('aria-label','Close continent atlas');close.addEventListener('click',options.onClose);tools.append(close);}
    heading.append(titleBlock,tools);
    const view=node('div','rs-ca-view'),map=node('div','rs-ca-map'),panel=node('aside','rs-ca-panel'),list=node('div','rs-ca-list');
    const img=node('img','rs-ca-mapimg');img.src='assets/art/continent-atlas.jpg';img.alt='Approved continent geography: home kingdom in the centre, northern mountains, western forests, southern isles, eastern high-risk realms';img.draggable=false;
    map.appendChild(img);view.append(map,panel);
    const foot=node('p','rs-ca-foot rs-ca-foot-global','Gold routes mark regional crossings. Each region requires level and discovery before entry.');
    // Veilbound Pilgrimage compact row: live native discovery progress and the
    // actual enterable recommendation. Pure view; never unlocks or rewards.
    const pilgrim=node('div','rs-ca-pilgrim');
    pilgrim.setAttribute('aria-label','Veilbound Pilgrimage progress');
    function pilgrimRender(){
      const P=RS.ContinentProgression;
      if(!P||typeof P.pilgrimageStatus!=='function'){pilgrim.hidden=true;return;}
      const st=P.pilgrimageStatus();
      pilgrim.hidden=false;pilgrim.replaceChildren();
      pilgrim.append(node('span','rs-ca-pilgrim-title','Veilbound Pilgrimage'),
        node('span','rs-ca-pilgrim-progress',st.discovered+'/'+st.total));
      const track=node('span','rs-ca-pilgrim-track');track.setAttribute('aria-hidden','true');
      for(const c of st.chapters)for(const s of c.steps){
        const d=node('i','rs-ca-pilgrim-dot'+(s.discovered?' on':''));d.title=s.name;track.append(d);
      }
      pilgrim.append(track);
      const note=node('span','rs-ca-pilgrim-next');
      if(st.total===0)note.textContent='No authored landmarks';
      else if(st.discovered>=st.total)note.textContent='Complete — all '+st.total+' landmarks discovered';
      else if(st.next){const r=D.getRegion(st.next.regionId);note.textContent='Next: '+st.next.name+(r?' · '+r.name:'');}
      else{
        const first=st.chapters.flatMap(c=>c.steps).find(s=>!s.discovered);
        const chk=first?P.entryCheck(first.regionId):null;
        note.textContent=first?('Locked — '+(chk&&chk.reason?chk.reason:first.name)):'';
      }
      pilgrim.append(note);
    }
    pilgrimRender();
    // The Constellation Crown compact row: earned-only constellation view.
    // The Veilbound Wayfarer title appears only at exact 26/26 completion;
    // unclaimed progress never displays the title as earned. Pure view.
    const crown=node('div','rs-ca-crown');
    crown.setAttribute('aria-label','Constellation Crown progress');
    function crownRender(){
      const P=RS.ContinentProgression;
      if(!P||typeof P.veilCrownStatus!=='function'){crown.hidden=true;return;}
      const st=P.veilCrownStatus();
      crown.hidden=false;crown.replaceChildren();
      crown.append(node('span','rs-ca-crown-title','The Constellation Crown'),
        node('span','rs-ca-crown-progress',st.discovered+'/'+st.total));
      const track=node('span','rs-ca-crown-track');track.setAttribute('aria-hidden','true');
      for(const s of st.stars){
        const l=node('i','rs-ca-crown-star'+(s.landmark.discovered?' on':''));l.title=s.name+' · landmark';track.append(l);
        const e=node('i','rs-ca-crown-star rs-ca-crown-star-echo'+(s.echo.discovered?' on':''));e.title=s.name+' · echo';track.append(e);
      }
      crown.append(track);
      const note=node('span','rs-ca-crown-note');
      if(st.total===0)note.textContent='No authored stars yet';
      else if(st.complete){note.classList.add('earned');note.textContent=st.title+' — the crown is earned';}
      else note.textContent='Unclaimed — '+(st.total-st.discovered)+' lights remain in the night';
      crown.append(note);
    }
    crownRender();
    // Regional Expedition Seals: compact read-only checklist for the selected
    // region plus the global 0–13 tally row. Pure derived view over existing
    // native discoveries and scoped extraction records; never rewards or unlocks.
    const sealTally=node('div','rs-ca-seal-tally');sealTally.setAttribute('aria-label','Regional Expedition Seals');sealTally.hidden=true;
    const seal=node('div','rs-ca-seal');seal.setAttribute('aria-label','Regional Expedition Seal');seal.hidden=true;
    function sealRender(){
      const P=RS.ContinentProgression;
      const st=P&&typeof P.expeditionSealStatus==='function'?P.expeditionSealStatus():null;
      const row=st&&Array.isArray(st.regions)?st.regions.find(x=>x&&x.regionId===selected):null;
      if(!row||!Array.isArray(row.steps)||!row.steps.length){seal.hidden=true;seal.replaceChildren();}
      else{
        seal.hidden=false;seal.replaceChildren();
        const head=node('span','rs-ca-seal-head');
        head.append(node('span','rs-ca-seal-title','Regional Expedition Seal · '+row.name),
          node('span','rs-ca-seal-progress',(row.completed||0)+' / '+(row.total||5)));
        seal.append(head);
        const steps=node('span','rs-ca-seal-steps');
        for(const s of row.steps)steps.append(node('span','rs-ca-seal-step'+(s.done===true?' on':''),(s.done===true?'✓ ':'· ')+s.label));
        seal.append(steps);
        const note=node('span','rs-ca-seal-note');
        if(row.complete===true){note.classList.add('earned');note.textContent='Seal Earned · 5 / 5';}
        else note.textContent=(row.steps.length-(row.completed||0))+' steps remain';
        seal.append(note);
      }
      const ok=st&&typeof st.earned==='number'&&typeof st.total==='number'&&st.total>0;
      sealTally.hidden=!ok;
      sealTally.replaceChildren();
      if(ok)sealTally.append(node('span','rs-ca-seal-tally-title','Regional Expedition Seals'),
        node('span','rs-ca-seal-tally-progress',st.earned+' / '+st.total));
    }
    root.append(heading,pilgrim,crown,sealTally,view,list,foot);container.replaceChildren(root);
    const markers=new Map(),tabs=new Map();
    // Center coordinates are exactly from the approved design, not inferred
    // from image pixels; button coordinates use the same atlas bounds.
    const [W,H]=D.manifest.worldBounds;
    // Requested native origin (local-map current region). The genuine
    // Isle↔Haven alias denotes the same represented region. Any other id the
    // continent atlas does not represent (legacy Crypts/Foundry worlds) keeps
    // the deterministic Haven fallback *selection*, but is never synthesized
    // into a Haven route origin for the whole atlas session.
    const requestedOrigin=typeof options.selectedId==='string'&&options.selectedId?options.selectedId:null;
    const requestedAtlasId=requestedOrigin==='isle'?'haven':requestedOrigin;
    const unrepresentedOrigin=!!(requestedOrigin&&!D.getRegion(requestedAtlasId));
    let selected=D.getRegion(options.selectedId)?options.selectedId:'haven',detailMode=false,chosenPlace=null;
    // Whispered wayfinder route row: read-only planning hint from this atlas's
    // starting region (local-map current region, or Haven for the home picker)
    // to the selected region. Never unlocks, moves or mutates anything.
    const startId=selected;
    const routeRow=node('p','rs-ca-route');routeRow.hidden=true;routeRow.setAttribute('aria-label','Whispered wayfinder route');
    function routeRender(){
      const G=RS.ContinentTravelGraph;
      if(!G||typeof G.routePlan!=='function'){routeRow.hidden=true;return;}
      if(unrepresentedOrigin){
        // The player's real origin is a legacy region that is not on the
        // continent atlas. Truthful unavailable notice instead of a fabricated
        // Haven origin, for every selected destination this session.
        let name=null;
        try{const lr=RS.Regions&&typeof RS.Regions.get==='function'?RS.Regions.get(requestedOrigin):null;name=lr&&lr.name?String(lr.name):null;}catch(e){name=null;}
        routeRow.hidden=false;
        routeRow.textContent='Route guidance unavailable'+(name?' \u2014 '+name:'')+' is not on the continent atlas; travel from this local region is planned in-game, not here.';
        routeRow.dataset.state='unavailable';
        return;
      }
      routeRow.hidden=false;
      const here=D.getRegion(selected);
      if(selected===startId){routeRow.textContent='No travel needed — '+here.name+' is this map\u2019s starting region.';routeRow.dataset.state='here';return;}
      const plan=G.routePlan(startId,selected);
      if(plan.ok&&plan.steps.length){
        // Complete compact ordered itinerary: every real BFS leg, labelled by
        // its native authored gate from live travelLinks (labels already carry
        // each destination, so names are never duplicated). Never invented.
        const legs=plan.steps.map(step=>{
          const link=G.travelLinks(step.source).find(l=>l.routeId===step.routeId&&l.destination===step.destination);
          return link?link.name:(step.kind==='ferry'?'Ferry':'Trail');
        });
        routeRow.textContent='Route: '+legs.join(' \u2192 ')+(legs.length===1?' \u00b7 direct':'');
        routeRow.dataset.state='route';
      }else if(plan.blocked){
        routeRow.textContent='Blocked \u2014 '+plan.blocked.reason;
        routeRow.dataset.state='blocked';
      }else{routeRow.textContent='';routeRow.dataset.state='';}
    }
    // Actual installed runtime profile for the selected region, when one is
    // registered. Overview art always stays the approved conceptual image;
    // only Region detail may show a native runtime layout.
    function detailProfile(){
      const rt=RS.ContinentRuntime;
      if(!rt||typeof rt.getProfile!=='function')return null;
      return rt.getProfile(selected)||null;
    }
    // Read-only local route comparison for the selected region's authored
    // physical profile. Every figure is measured live from the authored
    // centerline points, the real CFG.metersPerPx and the native danger
    // zones (length-weighted midpoint samples, ≤50u); nothing is hardcoded
    // and no route is presented as guaranteed safe. Hidden unless the
    // profile and region are both actually available.
    function routeChoiceRows(prof,ready){
      const rows=[];
      if(!ready||!prof||!Array.isArray(prof.localRouteChoices)||!prof.localRouteChoices.length)return rows;
      const dz=RS.DangerZones,mpp=RS.CFG&&RS.CFG.metersPerPx;
      const zones=Array.isArray(prof.dangerZones)?prof.dangerZones:null;
      if(!dz||typeof dz.resolve!=='function'||!(mpp>0)||!zones)return rows;
      for(const c of prof.localRouteChoices){
        if(!c||!Array.isArray(c.points)||c.points.length<2)continue;
        let length=0,hot=0;
        for(let i=1;i<c.points.length;i++){
          const a=c.points[i-1],b=c.points[i],d=Math.hypot(b[0]-a[0],b[1]-a[1]);
          if(!(d>0))continue;
          length+=d;
          const nn=Math.ceil(d/50);
          for(let j=0;j<nn;j++){
            const t=(j+.5)/nn;
            const z=dz.resolve(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,zones);
            if(z&&z.name==='hot')hot+=d/nn;
          }
        }
        if(!(length>0))continue;
        const meters=Math.round(length*mpp),hotPercent=Math.round(hot/length*100);
        const row=node('div','rs-ca-route');
        row.setAttribute('data-local-route-id',String(c.id));
        row.setAttribute('data-distance-m',String(meters));
        row.setAttribute('data-hot-percent',String(hotPercent));
        row.append(node('strong','',String(c.name)),node('span','',' · '+meters+' m · '+hotPercent+'% hot exposure along the centerline'));
        rows.push(row);
      }
      return rows;
    }
    function extentLabel(w,h){return Number(w).toLocaleString('en-US')+' \u00d7 '+Number(h).toLocaleString('en-US');}
    function layoutNote(prof){
      if(prof&&Array.isArray(prof.localBounds))return node('p','rs-ca-extent','Regional layout preview \u00b7 '+extentLabel(prof.localBounds[0],prof.localBounds[1]));
      return node('p','rs-ca-extent','Conceptual regional map \u2014 native runtime layout not installed');
    }
    function drawMap(){
      for(const sel of ['.rs-ca-place-pin','.rs-ca-mapcanvas','.rs-ca-mapcap','.rs-ca-mapmark'])for(const b of map.querySelectorAll(sel))b.remove();
      for(const b of markers.values())b.hidden=detailMode;
      const r=D.getRegion(selected);
      detailToggle.textContent=detailMode?'All regions':'Region detail';detailToggle.setAttribute('aria-pressed',String(detailMode));
      if(!detailMode){img.hidden=false;img.style.cssText='';return;}
      img.hidden=true;
      const profile=detailProfile();
      const rt=RS.ContinentRuntime;
      if(!profile||!rt||typeof rt.minimap!=='function'){
        // No installed runtime profile (e.g. Haven): keep the existing
        // conceptual crop, inspect-only and truthfully labelled.
        img.hidden=false;
        const [rw,rh]=r.localBounds,[ox,oy]=r.origin;
        img.style.width=(W/rw*100)+'%';img.style.height=(H/rh*100)+'%';img.style.left=(-ox/rw*100)+'%';img.style.top=(-oy/rh*100)+'%';img.style.right='auto';img.style.bottom='auto';
        r.places.forEach((p,i)=>{
          if(!Number.isFinite(p.localX??p.x)||!Number.isFinite(p.localY??p.y))return;
          const marker=node('button','rs-ca-place-pin',String(i+1));marker.type='button';marker.style.left=((p.localX??p.x)/rw*100)+'%';marker.style.top=((p.localY??p.y)/rh*100)+'%';
          marker.title=p.name+' \u00b7 '+p.role;marker.setAttribute('aria-label',marker.title);marker.setAttribute('aria-pressed',String(chosenPlace===p.id));marker.addEventListener('click',()=>{chosenPlace=p.id;select(selected,true,'pin');});map.append(marker);
        });
        return;
      }
      // Read-only authored native schematic: the existing runtime minimap
      // renderer fed with the profile's true physical extent, authored paths,
      // empty props (representative layout, never live random terrain). The
      // square sheet is cropped at its actual X0/Y0 world rectangle onto the
      // 3:2 map box \u2014 exact aspect, no stretch letterbox.
      const pw=profile.localBounds[0],ph=profile.localBounds[1];
      const sheet=rt.minimap({w:pw,h:ph,paths:profile.paths,props:[],continentProfile:profile},720);
      const view=node('canvas','rs-ca-mapcanvas');view.width=900;view.height=600;
      view.setAttribute('aria-label',r.name+' \u2014 regional layout preview, '+extentLabel(pw,ph));
      const vc=view.getContext('2d');
      if(vc&&typeof vc.drawImage==='function')vc.drawImage(sheet.canvas,sheet.X0,sheet.Y0,pw*sheet.S,ph*sheet.S,0,0,900,600);
      map.append(view);
      map.append(node('div','rs-ca-mapcap','Regional layout preview \u00b7 '+extentLabel(pw,ph)));
      const place=(x,y,cls,text,title,open)=>{
        if(!Number.isFinite(x)||!Number.isFinite(y))return null;
        const m=node('span','rs-ca-mapmark '+cls,text);m.setAttribute('aria-hidden','true');m.title=title;
        if(open!==undefined){
          m.dataset.open=String(open);
          // Keep the anchor at the authored gate. Let the badge extend into the map.
          const shift=t=>t<.05?'0%':t>.95?'-100%':'-50%';
          m.style.transform='translate('+shift(x/pw)+','+shift(y/ph)+')';
        }
        m.style.left=(x/pw*100)+'%';m.style.top=(y/ph*100)+'%';map.append(m);return m;
      };
      for(const z of profile.zones||[]){
        place(z.x,z.y,'rs-ca-zone',z.code||'\u00b7',(z.code==='G'?'Return gate':'Extraction')+' \u00b7 '+z.name);
      }
      if(profile.spawn)place(profile.spawn.x,profile.spawn.y,'rs-ca-spawn','E','Entry \u00b7 '+(profile.spawn.name||'spawn point'));
      const G=RS.ContinentTravelGraph;
      const links=(G&&typeof G.travelLinks==='function')?G.travelLinks(selected):[];
      for(const link of links){
        let open=false;
        try{const chk=G.travelCheck(selected,link.destination,link.routeId);open=!!(chk&&chk.ok);}catch(err){open=false;}
        place(link.x,link.y,'rs-ca-gate',open?'\u2713':'\u2715',link.name+' \u00b7 '+(open?'open':'locked \u2014 entry requirement not met'),open);
      }
      profile.places.forEach((p,i)=>{
        if(!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
        const marker=node('button','rs-ca-place-pin',String(i+1));marker.type='button';marker.style.left=(p.x/pw*100)+'%';marker.style.top=(p.y/ph*100)+'%';
        marker.title=p.name+' \u00b7 '+p.role;marker.setAttribute('aria-label',marker.title);marker.setAttribute('aria-pressed',String(chosenPlace===p.id));marker.addEventListener('click',()=>{chosenPlace=p.id;select(selected,true,'pin');});map.append(marker);
      });
    }
    detailToggle.addEventListener('click',()=>{detailMode=!detailMode;chosenPlace=null;select(selected,true);});
    function select(id,keepDetail=false,focusKind=null){
      const r=D.getRegion(id);if(!r)return false;
      if(!keepDetail){detailMode=false;chosenPlace=null;}
      selected=r.id;
      routeRender();sealRender();
      const check=readiness(r,options);
      for(const [key,b] of markers){b.setAttribute('aria-pressed',String(key===selected));b.dataset.ready=String(readiness(D.getRegion(key),options).ready)}
      for(const [key,b] of tabs)b.setAttribute('aria-pressed',String(key===selected));
      const title=node('h3','rs-ca-region-name',r.name);
      const badge=node('span','rs-ca-status',check.label);badge.dataset.state=check.state;
      const description=node('p','rs-ca-desc',r.identity);
      const info=node('dl','rs-ca-detail');
      function row(k,v){if(v!==undefined&&v!==null&&v!==''){info.append(node('dt','',k),node('dd','',v))}}
      row('Level',r.levelLabel||r.minLevel+'–'+r.maxLevel);
      row('Spawn',r.spawn?.name);
      row('Town',r.town?.name);
      row('Dungeon',r.dungeon?.name);
      row('World boss',r.boss?.name);
      row('Extraction',r.extract?.name);
      row('Loot theme',r.lootTheme);
      if(r.raid){row('Raid',r.raid.name);
        const camp=RS.ContinentCampaigns?.get(r.raid.id);
        if(camp){const stage=RS.ContinentCampaigns.checkpoint(camp.id),access=RS.ContinentCampaigns.check(camp.id);
          row('Campaign',stage===camp.steps.length?'Completed':access.ok?stage+'/'+camp.steps.length+' banked · visit entrance':access.reason);
        }
      }
      const entry=node('button','rs-ca-entry',options.readOnly?'Inspect only · return to local map':check.ready?'Choose '+r.name:check.state==='planned'?'Not yet playable':'Locked');
      entry.type='button';entry.disabled=!!options.readOnly||!check.ready;
      entry.addEventListener('click',()=>{if(!options.readOnly&&readiness(r,options).ready&&typeof options.onSelect==='function')options.onSelect(r.id)});
      const profRows=detailProfile();
      const rowCount=profRows&&Array.isArray(profRows.places)?profRows.places.length:r.places.length;
      const count=node('p','rs-ca-foot',rowCount+' mapped places'+(check.state==='planned'?' · not yet available':'')+'.');
      const echoNode=journalNode(r.id);
      if(detailMode){
        const prof=detailProfile();
        const rows=(prof&&Array.isArray(prof.places))?prof.places:r.places;
        const places=node('div','rs-ca-places');
        rows.forEach((p,i)=>{const b=node('button','rs-ca-place-row');b.type='button';b.setAttribute('aria-pressed',String(chosenPlace===p.id));b.append(node('span','',String(i+1)),node('strong','',p.name),node('small','',p.role));b.addEventListener('click',()=>{chosenPlace=p.id;select(selected,true,'row');});places.append(b);});
        const routeRows=routeChoiceRows(prof,check.ready);
        const routeBlock=routeRows.length?(()=>{const wrap=node('div','rs-ca-routes');routeRows.forEach(r=>wrap.append(r));return wrap;})():null;
        panel.replaceChildren(title,badge,layoutNote(prof),count,...(routeBlock?[routeBlock]:[]),routeRow,places,seal,entry,...(echoNode?[echoNode]:[]));
        if(chosenPlace){const active=places.querySelector('[aria-pressed="true"]');active?.scrollIntoView({block:'nearest'});}
      }else panel.replaceChildren(title,badge,description,info,...(echoNode?[echoNode]:[]),seal,routeRow,entry,count);
      drawMap();
      if(focusKind==='pin')map.querySelector('.rs-ca-place-pin[aria-pressed="true"]')?.focus({preventScroll:true});
      if(focusKind==='row')panel.querySelector('.rs-ca-place-row[aria-pressed="true"]')?.focus({preventScroll:true});
      return true;
    }
    D.regionIds().forEach((id,i)=>{
      const r=D.getRegion(id);
      const b=node('button','rs-ca-pin',String(i+1));
      b.type='button';b.style.left=(r.center[0]/W*100)+'%';b.style.top=(r.center[1]/H*100)+'%';
      b.title=r.name+' · Lv '+r.levelLabel;b.setAttribute('aria-label',b.title);b.addEventListener('click',()=>select(id));map.appendChild(b);markers.set(id,b);
      const tab=node('button','rs-ca-region-btn',r.name+' · '+r.levelLabel);
      tab.type='button';tab.addEventListener('click',()=>select(id));list.appendChild(tab);tabs.set(id,tab);
    });
    select(selected);
    return Object.freeze({select,selectedId:()=>selected,refresh:()=>{pilgrimRender();return select(selected,true);},destroy:()=>{if(root.parentNode===container)container.removeChild(root)}});
  }
  let active=null;
  function open(options={}){
    if(RS.UI?.isPortraitLocked?.())return null;
    if(active)close();
    style();const previous=document.activeElement,host=node('div','rs-ca-modal');host.setAttribute('role','dialog');host.setAttribute('aria-modal','true');host.setAttribute('aria-label','Continent atlas');
    const inert=[];for(const child of document.body.children){if(child instanceof HTMLElement&&child.tagName!=='SCRIPT'&&child.tagName!=='STYLE'){inert.push([child,child.inert]);child.inert=true;}}
    document.body.append(host);
    const controller=renderInto(host,{...options,onClose:()=>close(options.owner)});
    active={host,controller,owner:options.owner||null,previous,inert,onClose:options.onClose};
    host.querySelector('.rs-ca-close')?.focus();
    return controller;
  }
  function close(owner){
    if(!active||(owner&&active.owner!==owner))return false;
    const a=active;active=null;a.controller.destroy();a.host.remove();
    for(const [child,was] of a.inert)child.inert=was;
    if(a.previous?.isConnected)a.previous.focus();if(typeof a.onClose==='function')a.onClose();
    return true;
  }
  function isOpen(){return !!active;}
  // Registered before Discovery's capture handler. Escape/M closes only this
  // atlas; the paused local tactical map stays open beneath it.
  window.addEventListener('keydown',e=>{
    if(!active)return;
    if(e.key==='Escape'||e.key==='m'||e.key==='M'){e.preventDefault();e.stopImmediatePropagation();close();return;}
    if(e.key==='Tab'){
      const nodes=[...active.host.querySelectorAll('button:not(:disabled):not([hidden])')].filter(b=>b.getClientRects().length);
      if(!nodes.length)return;
      const index=nodes.indexOf(document.activeElement);
      if(e.shiftKey&&index<=0){e.preventDefault();nodes[nodes.length-1].focus();}
      else if(!e.shiftKey&&(index<0||index===nodes.length-1)){e.preventDefault();nodes[0].focus();}
      e.stopImmediatePropagation();return;
    }
    const valid=['Enter',' ','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End'].includes(e.key);
    if(!valid)e.preventDefault();e.stopImmediatePropagation();
  },true);
  function journalNode(regionId){
    const ej=echoJournal(regionId);
    if(!ej)return null;
    const box=node('div','rs-ca-echo');
    if(ej.revealed)box.append(node('strong','rs-ca-echo-title','Echo · '+ej.name),node('p','rs-ca-echo-text',ej.story));
    else box.append(node('strong','rs-ca-echo-title','Field journal · sealed echo'),node('p','rs-ca-echo-text',ej.hint));
    return box;
  }
  RS.ContinentAtlas=Object.freeze({renderInto,open,close,isOpen,echoJournal});
})();
