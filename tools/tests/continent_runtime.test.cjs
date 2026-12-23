'use strict';
const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');const cp=require('node:child_process');const crypto=require('node:crypto');
const root=require('node:path').resolve(__dirname,'../..');
const source=f=>fs.readFileSync(root+'/js/'+f+'.js','utf8');
const committed=f=>cp.execFileSync('git',['show','48eea3f2dd56880671d9e8df4f7c145fa78808d1:js/'+f+'.js'],{cwd:root,encoding:'utf8'});
const mockCtx=new Proxy({measureText:()=>({width:10}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),createPattern:()=>null},{get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
function load(read,expanded){const store=new Map();const ctx=vm.createContext({console,document:{createElement:()=>({getContext:()=>mockCtx})},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});ctx.window=ctx;
 const files=['utils','data','world_mountains','regions','items','skills','save','loot','world_density','world_biomes','world_risk_layout','world_pois','world_villages','world_roads','world_dungeon_approaches','world_waterways','world_cities','world'];
 if(expanded)files.push('world_continent_data','continent_progression','world_continent_profiles','continent_landmarks','world_continent_runtime');
 for(const f of files)vm.runInContext(read(f),ctx,{filename:f+'.js'});
 ctx.RS.Save.load();return ctx.RS;
}
const rs=load(source,true),w=rs.World.generate(424,rs.Regions.get('verdant'));
assert.equal(w.region.id,'verdant');assert.equal(w.w,24000);assert.equal(w.h,16000);
assert.equal(w.spawn.x,7720);assert.equal(w.spawn.y,9181);assert.equal(w.isBlocked(w.spawn.x,w.spawn.y,22),false);
assert.equal(w.biomeAt(1,1).id,'verdant-woodland');
assert.equal(w.zones.length,2);assert.ok(w.zones.every(z=>!w.isBlocked(z.x,z.y,22)));
assert.equal(w.dungeons.length,2);assert.ok(w.dungeons.every(d=>w.containers.some(c=>c.dungeonId===d.id)));
assert.ok(w.nodes.some(n=>n.type==='wood'));assert.ok(w.containers.some(c=>!c.portal));
assert.ok(w.containers.every(c=>c.regionId==='verdant'));
assert.ok(w.paths.every(p=>p.every(([x,y])=>x>=0&&x<=w.w&&y>=0&&y<=w.h)));
assert.ok(w.colliders.length<4000);assert.ok(w.props.length<4000);
console.log('VERDANT ACTUAL WORLD',JSON.stringify({spawn:w.spawn,props:w.props.length,colliders:w.colliders.length,nodes:w.nodes.length,containers:w.containers.length,zones:w.zones.map(z=>z.id),local:w.w+'x'+w.h}));
function fp(w){return crypto.createHash('sha256').update(JSON.stringify({spawn:w.spawn,props:w.props.map(p=>[p.key,p.x,p.y,p.scale]),colliders:w.colliders.map(c=>[c.x,c.y,c.r,c.w,c.h]),paths:w.paths,zones:w.zones,loot:w.containers.map(c=>[c.type,c.x,c.y,c.seed,c.regionId]),nodes:w.nodes.map(n=>[n.type,n.x,n.y,n.seed])})).digest('hex')}
const baseline=load(committed,false);
const old=baseline.World.generate(424,baseline.Regions.get('isle'));
const now=rs.World.generate(424,rs.Regions.get('isle'));
assert.equal(fp(old),fp(now),'Haven geometry and loot changed');
console.log('HAVEN EXACT LEGACY FINGERPRINT',fp(old));
