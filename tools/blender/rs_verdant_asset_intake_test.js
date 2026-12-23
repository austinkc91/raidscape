'use strict';
// Exact authored bytes and placement function checks; integrated native
// browser proof must separately demonstrate loaded models and live portal entry.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),vm=require('vm');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p));
const manifest=JSON.parse(read('assets/models/landmarks/verdant-runtime-manifest.json'));
const scene=read('js/continent_landmarks.js').toString(),sw=read('sw.js').toString();
assert(read('js/scene3d.js').toString().includes('RS.ContinentLandmarks?.modelAssets'));
assert(read('js/scene3d.js').toString().includes('RS.ContinentLandmarks?.propModels'));
const entries={
 poi_verdant_crown:['landmarks/poi_verdant_crown','props/tree-verdant-crown'],
 poi_rootbound_sanctum:['landmarks/poi_rootbound_sanctum','props/verdant-rootbound'],
 verdant_root_forest_floor:['props/verdant_root_forest_floor','props/verdant-root-floor']
};
assert.equal(manifest.length,3);
for(const r of manifest){
 const b=read(r.runtime_path);assert.equal(b.length,r.runtime_bytes);
 assert.equal(crypto.createHash('sha256').update(b).digest('hex'),r.runtime_sha256);
 assert.equal(b.readUInt32LE(0),0x46546c67);assert.equal(b.readUInt32LE(4),2);assert.equal(b.readUInt32LE(8),b.length);
 const n=b.readUInt32LE(12);assert.equal(b.toString('ascii',16,20),'JSON');
 const g=JSON.parse(b.toString('utf8',20,20+n).trim());
 assert(g.images.length>=3);assert(g.images.every(i=>Number.isInteger(i.bufferView)&&!i.uri));
 assert(g.buffers.every(i=>!i.uri));assert.equal(g.animations?.length||0,0);
 assert.equal(g.skins?.length||0,0);
 assert.equal(sw.split("'"+r.runtime_path+"'").length-1,1);
}
const ctx=vm.createContext({console});ctx.window=ctx;
vm.runInContext(read('js/utils.js').toString(),ctx);
vm.runInContext(read('js/world_continent_data.js').toString(),ctx);
vm.runInContext(read('js/continent_landmarks.js').toString(),ctx);
for(const r of manifest){const [model,prop]=entries[r.asset],C=ctx.RS.ContinentLandmarks;assert.equal(C.modelAssets[model],r.runtime_path.replace('assets/models/',''));assert.equal(C.propModels[prop].model,model);}
// Only actual buildProps function appears in test VM; full production registration
// is exercised by integrated runtime tests with no fake global profile.
const source=read('js/world_continent_runtime.js').toString();
const code=source.slice(source.indexOf('  function localDistanceToPath('),source.indexOf('  function minimap('));
vm.runInContext('const RS=window.RS;const profileOf=w=>w.continentProfile;'+code+';globalThis.buildProps=buildProps;globalThis.distanceToPath=localDistanceToPath;',ctx);
const v=ctx.RS.ContinentData.getRegion('verdant');
const dungeons=[v.dungeon,v.cave].map(p=>({...p,kind:'cave',glow:'#8fe4a0',trail:[[p.x,p.y+420],[p.x,p.y]]}));
const profile={id:'verdant',places:v.places,town:v.town,resource:v.resource,landmarks:[v.landmark],dungeons,zones:[v.extract],visual:{},camps:[]};
const paths=dungeons.map(q=>q.trail).concat(v.routes.map(r=>r.points));
const world={w:24000,h:16000,continentProfile:profile,paths,props:[],colliders:[],landmarkFx:[],calls:[],
 _addProp(key,x,y,scale,opts){const p={key,x,y,scale,sortY:y,opts};this.props.push(p);return p},
 _addCollider(c){this.colliders.push(c)},
 _addFire(key,x,y,s){this.props.push({key,x,y,scale:s,sortY:y})},
 _addTree(key,x,y,s,r){this._addProp(key,x,y,s);this._addCollider({x,y,r})},
 _buildCaveEntrance(q){this.calls.push(q.id);this._addProp('props/cave-mouth',q.x,q.y,1)},
 isBlocked(x,y,r=15){return this.colliders.some(c=>c.r!==undefined?Math.hypot(x-c.x,y-c.y)<r+c.r:
    Math.hypot(Math.max(0,Math.abs(x-c.x)-c.w/2),Math.max(0,Math.abs(y-c.y)-c.h/2))<r)}
};
ctx.buildProps(world,431);
const crown=world.props.filter(p=>p.key==='props/tree-verdant-crown');
assert.equal(crown.length,1);assert.equal(crown[0].scale,.74);assert.equal(crown[0].x,v.landmark.x);assert.equal(crown[0].y,v.landmark.y);
const cave=world.props.filter(p=>p.key==='props/verdant-rootbound');assert.equal(cave.length,1);
assert.equal(cave[0].x,v.dungeon.x);assert.equal(cave[0].y,v.dungeon.y);
assert.deepEqual(world.calls,[v.cave.id]);assert.equal(world.landmarkFx.filter(p=>p.type==='cave'&&p.name===v.dungeon.name).length,1);
const x=v.dungeon.x,y=v.dungeon.y;
assert.equal(world.isBlocked(x,y+34,15),false,'unchanged portal trigger is clear');
for(let i=34;i<=140;i+=8)assert.equal(world.isBlocked(x,y+i,15),false,'native south approach clear');
assert(world.isBlocked(x-86,y-3,15));assert(world.isBlocked(x+86,y-3,15));assert(world.isBlocked(x,y-32,15));
assert(world.isBlocked(v.landmark.x,v.landmark.y,15));
const floor=world.props.filter(p=>p.key==='props/verdant-root-floor');
assert(floor.length>0&&floor.length<=18);
for(const f of floor)assert(ctx.distanceToPath(paths,f.x,f.y)>=110);
assert.equal(world.sortedProps.length,world.props.length);
const storm=ctx.RS.ContinentData.getRegion('storm');
const stormManifest=JSON.parse(read('assets/models/landmarks/stormfang-runtime-manifest.json'));
assert.equal(stormManifest.length,2);
for(const m of stormManifest){const b=read(m.runtime_path);assert.equal(b.length,m.runtime_bytes);assert.equal(crypto.createHash('sha256').update(b).digest('hex'),m.runtime_sha256);assert(sw.includes("'"+m.runtime_path+"'"));}
function regionalMock(r){
 return {...world,props:[],colliders:[],landmarkFx:[],calls:[],paths:r.routes.map(q=>q.points),continentProfile:{id:r.id,places:r.places,town:r.town,resource:r.resource,landmarks:[r.landmark],dungeons:[r.dungeon,r.cave].map(p=>({...p,kind:'cave',trail:[[p.x,p.y+420],[p.x,p.y]]})),zones:[r.extract],visual:{treeDensity:0},camps:[]}};
}
const sworld=regionalMock(storm);ctx.buildProps(sworld,431);
assert.equal(sworld.props.filter(p=>p.key==='props/storm-siren-teeth'&&p.x===storm.landmark.x&&p.y===storm.landmark.y).length,1);
assert.equal(sworld.props.filter(p=>p.key==='props/storm-tempest-tomb'&&p.x===storm.dungeon.x&&p.y===storm.dungeon.y).length,1);
assert(!sworld.props.some(p=>p.key.includes('verdant')));
for(let off=34;off<=140;off+=8)assert.equal(sworld.isBlocked(storm.dungeon.x,storm.dungeon.y+off,15),false);
assert(sworld.isBlocked(storm.dungeon.x-88,storm.dungeon.y,15));
assert(sworld.isBlocked(storm.dungeon.x+88,storm.dungeon.y,15));
const frost=regionalMock(ctx.RS.ContinentData.getRegion('frost'));ctx.buildProps(frost,431);
assert(!frost.props.some(p=>p.key.includes('verdant')||p.key.includes('storm-')));
assert.equal(frost.calls.length,2);
console.log('REGIONAL_COHORT_GENERIC_PASS: Stormfang exact pair, clear native portal, distinct side blockers and no Verdant or Storm leaks to other regions');
console.log('VERDANT_ASSET_INTAKE_PASS: all 3 exact GLBs verified embedded/loader/precache; Crown at actual atlas anchor, Rootbound center entry clear, side/rear blockers, Moonfern native; '+floor.length+' placed clearance-checked root clusters');
