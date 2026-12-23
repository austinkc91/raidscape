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
@media(max-height:500px) and (orientation:landscape){
 .rs-ca{gap:4px}.rs-ca-title{font-size:15px}.rs-ca-view{gap:6px;grid-template-columns:minmax(0,1.4fr) minmax(190px,1fr)}
 .rs-ca-map{width:min(100%,calc((100vh - 90px) * 1.5))}
 .rs-ca-panel{padding:7px;gap:5px}.rs-ca-region-name{font-size:16px}.rs-ca-desc{font-size:10px}.rs-ca-detail{font-size:10px;gap:2px 4px;grid-template-columns:56px 1fr}
 .rs-ca-kicker,.rs-ca-foot{font-size:9px}.rs-ca-pin{width:30px;height:30px;font-size:11px!important}.rs-ca-region-btn{min-height:28px;padding:4px 7px!important}
 .rs-ca-entry{padding:8px 5px!important;min-height:36px}
}
@media(max-width:560px) and (orientation:portrait){.rs-ca-view{grid-template-columns:1fr}.rs-ca-panel{max-height:none}}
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
  function readiness(region,options) {
    // Entry authority remains in the caller. A planned region cannot become
    // available just because of a permissive callback.
    const active=region.implementation==='existing'||region.implementation==='pilot'||!!RS.ContinentRuntime?.getProfile?.(region.id);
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
    heading.append(node('span','rs-ca-title','The Shattered Realms'),node('span','rs-ca-kicker','14 regions · 131 mapped places'));
    const view=node('div','rs-ca-view'),map=node('div','rs-ca-map'),panel=node('aside','rs-ca-panel'),list=node('div','rs-ca-list');
    const img=node('img','rs-ca-mapimg');img.src='assets/art/continent-atlas.jpg';img.alt='Approved continent geography: home kingdom in the centre, northern mountains, western forests, southern isles, eastern high-risk realms';img.draggable=false;
    map.appendChild(img);view.append(map,panel);
    const foot=node('p','rs-ca-foot','Gold routes mark regional crossings. Each region requires level and discovery before entry.');
    root.append(heading,view,list,foot);container.replaceChildren(root);
    const markers=new Map(),tabs=new Map();
    // Center coordinates are exactly from the approved design, not inferred
    // from image pixels; button coordinates use the same atlas bounds.
    const [W,H]=D.manifest.worldBounds;
    let selected=D.getRegion(options.selectedId)?options.selectedId:'haven';
    function select(id){
      const r=D.getRegion(id);if(!r)return false;
      selected=r.id;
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
      if(r.raid)row('Raid',r.raid.name);
      const entry=node('button','rs-ca-entry',check.ready?'Choose '+r.name:check.state==='planned'?'Not yet playable':'Locked');
      entry.type='button';entry.disabled=!check.ready;
      entry.addEventListener('click',()=>{if(readiness(r,options).ready&&typeof options.onSelect==='function')options.onSelect(r.id)});
      const count=node('p','rs-ca-foot',r.places.length+' mapped places'+(!RS.ContinentRuntime?.getProfile?.(r.id)&&r.implementation==='planned'?' · concept content only':'')+'.');
      panel.replaceChildren(title,badge,description,info,entry,count);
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
    return Object.freeze({select,selectedId:()=>selected,refresh:()=>select(selected),destroy:()=>{if(root.parentNode===container)container.removeChild(root)}});
  }
  RS.ContinentAtlas=Object.freeze({renderInto});
})();
