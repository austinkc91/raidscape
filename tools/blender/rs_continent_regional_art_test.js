'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict'),crypto=require('crypto');
const root=path.resolve(__dirname,'../..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const c=vm.createContext({console});c.window=c;
for(const f of ['js/world_continent_data.js','js/continent_landmarks.js'])vm.runInContext(read(f),c);
const RS=c.RS,sw=read('sw.js'),scene=read('js/scene3d.js');
const expected=RS.ContinentData.regionIds().filter(id=>id!=='haven');
assert.equal(expected.length,13);assert.equal(Object.keys(RS.ContinentLandmarks.cohorts).length,13);
const models=Object.entries(RS.ContinentLandmarks.modelAssets);
assert.equal(models.length,19);
for(const [id,file] of models){
 const asset='assets/models/'+file,b=fs.readFileSync(path.join(root,asset));assert.equal(b.subarray(0,4).toString(),'glTF');assert.equal(b.readUInt32LE(8),b.length);
 assert.equal(sw.split("'"+asset+"'").length-1,1);
}
for(const id of expected){
 const r=RS.ContinentData.getRegion(id),co=RS.ContinentLandmarks.cohorts[id];
 const props=[],colliders=[],world={props,paths:[],landmarkFx:[],_addProp:(key,x,y,scale,o)=>props.push({key,x,y,scale,o}),_addFire:()=>{},_addCollider:o=>colliders.push(o)};
 const profile={id,places:r.places,landmarks:[r.landmark],dungeons:[r.dungeon]};
 const result=RS.ContinentLandmarks.build(world,profile,{free:()=>true,localDistanceToPath:()=>999,place:(key,x,y,scale,radius,rot)=>{world._addProp(key,x,y,scale,{rot});if(radius)world._addCollider({x,y,r:radius});}});
 assert(result.handledLandmarks.has(r.landmark.id));assert(props.some(p=>p.x===r.landmark.x&&p.y===r.landmark.y));
 assert(props.every(p=>Object.hasOwn(co.props,p.key)));assert(colliders.every(b=>Number.isFinite(b.x)&&Number.isFinite(b.y)));
 // Geometry-only signature cannot introduce a native portal.
 assert.equal(result.handledDungeons.has(r.dungeon.id),id==='storm'||id==='verdant');
}
const tileStart=scene.indexOf('  const TILE = {'),tileEnd=scene.indexOf('  const TILE_NAMES',tileStart);
const a=scene.indexOf('  const CONTINENT_SURFACES = {'),b=scene.indexOf('  function terrainNode(',a);
assert(a>0&&b>a);vm.runInContext(scene.slice(tileStart,tileEnd)+'\nconst clamp=(n,l,h)=>Math.max(l,Math.min(h,n));\n'+scene.slice(a,b)+'\nglobalThis.styles=CONTINENT_SURFACES;globalThis.trails=CONTINENT_TRAILS;globalThis.atmo=regionalAtmosphere;globalThis.tile=TILE;',c);
assert.deepEqual(Object.keys(c.styles).sort(),Array.from(expected).sort());
assert.deepEqual(Object.keys(c.trails).sort(),Array.from(expected).sort());assert(Object.values(c.trails).every(t=>t[0]>=36&&t[0]<=49));
assert.notEqual(c.styles.frost[1],c.tile.slate);assert.equal(c.trails.frost[1],c.tile.dirt);
assert.equal(new Set(Object.values(c.styles).map(s=>s[0]+':'+s[1])).size>=9,true);
const env={skyHex:0x8ad2f7,fogHex:0xcde9ff,hemiSkyHex:0xcfefff,hemiGroundHex:0xd2b985,dirHex:0xffe9b8,dirIntensity:1.08,hemiIntensity:.68,fogNear:1050,fogFar:2850,nightFactor:0,duskGlow:0};
const before=JSON.stringify(env);for(const id of expected){const next=c.atmo(env,{id});assert.equal(JSON.stringify(env),before);assert.equal(next.dirHex,env.dirHex);assert.equal(next.dirIntensity,env.dirIntensity);assert.equal(next.hemiIntensity,env.hemiIntensity);assert(next.fogFar>next.fogNear&&next.fogNear>=370);assert.notEqual(next.fogHex,env.fogHex);}
const night={...env,nightFactor:1};for(const id of expected){const next=c.atmo(night,{id});assert.equal(next.skyHex,night.skyHex);assert.equal(next.fogHex,night.fogHex);assert.equal(next.hemiSkyHex,night.hemiSkyHex);}
assert.equal(c.atmo(env,{id:'haven'}),env);
console.log('CONTINENT_REGIONAL_ART_PASS: 13 exact anchors, 19 GLBs plus cache registration, no cross-region models/extra portals, 13 material palettes, unchanged legacy/night/light behavior.');
const profileSource=read('js/world_continent_profiles.js'),r0=profileSource.indexOf('  const recipes={'),r1=profileSource.indexOf('  const copy=',r0),h0=profileSource.indexOf('  const RELIEF='),h1=profileSource.indexOf('  function compileAll',h0);
assert(r0>=0&&h0>r1);
vm.runInContext(profileSource.slice(r0,r1)+'\n'+profileSource.slice(h0,h1)+'\nglobalThis.reliefHeight=sampleHeight;globalThis.shapeRecipes=recipes;',c);
const grades=[];
for(const id of expected){
 const r=RS.ContinentData.getRegion(id),v=c.shapeRecipes[id],profile={id,terrain:{base:v[3],amplitude:v[4],wavelength:v[5],detail:v[6],phase:Object.keys(c.shapeRecipes).indexOf(id)*.79}};
 const sample=(x,y)=>c.reliefHeight(profile,x,y);let maxGrade=0,min=Infinity,max=-Infinity,routeGrade=0;
 for(let y=15;y<16000;y+=170)for(let x=15;x<24000;x+=170){const h=sample(x,y);min=Math.min(min,h);max=Math.max(max,h);maxGrade=Math.max(maxGrade,Math.hypot((sample(x+1,y)-sample(x-1,y))/2,(sample(x,y+1)-sample(x,y-1))/2));}
 for(const route of r.routes)for(let i=1;i<route.points.length;i++){const [x0,y0]=route.points[i-1],[x1,y1]=route.points[i],length=Math.hypot(x1-x0,y1-y0),steps=Math.ceil(length/24);let prev=sample(x0,y0);for(let j=1;j<=steps;j++){const h=sample(x0+(x1-x0)*j/steps,y0+(y1-y0)*j/steps);routeGrade=Math.max(routeGrade,Math.abs(h-prev)/(length/steps));prev=h;}}
 assert(maxGrade<=.2,id+' global grade '+maxGrade);assert(routeGrade<=.2,id+' route grade '+routeGrade);assert(min>=0&&max-min>=34);
 grades.push({id,range:[+min.toFixed(1),+max.toFixed(1)],maxGrade:+maxGrade.toFixed(3),routeGrade:+routeGrade.toFixed(3)});
}
console.log('RELIEF_GRADE_PASS',JSON.stringify(grades));
const proof=JSON.parse(read('tools/blender/continent_signature_final_manifest.json'));
assert.equal(proof.length,7);
for(const r of proof){const data=fs.readFileSync(path.join(root,r.runtime_path));assert.equal(data.length,r.runtime_bytes);assert.equal(crypto.createHash('sha256').update(data).digest('hex'),r.runtime_sha256);}
console.log('FINAL_SEVEN_RUNTIME_HASH_PASS');

const coldProof=JSON.parse(read('tools/blender/frost_essential_runtime_manifest.json'));
assert.equal(coldProof.length,2);
for(const r of coldProof){const data=fs.readFileSync(path.join(root,r.runtime_path));assert.equal(data.length,r.runtime_bytes);assert.equal(crypto.createHash('sha256').update(data).digest('hex'),r.runtime_sha256);}
assert.equal(RS.ContinentLandmarks.propModels['props/tree-pine-2-snow'].model,'nature/tree_pine2_snow');
assert.equal(RS.ContinentLandmarks.propModels['props/cliff-outcrop-ice'].model,'nature/cliff_outcrop_ice');
console.log('FROST_NATIVE_COLD_ASSET_HASH_PASS');

const naturalProof=JSON.parse(read('tools/blender/verdant_boulder_runtime_manifest.json'));
assert.equal(naturalProof.length,1);for(const r of naturalProof){const data=fs.readFileSync(path.join(root,r.runtime_path));assert.equal(data.length,r.runtime_bytes);assert.equal(crypto.createHash('sha256').update(data).digest('hex'),r.runtime_sha256);}
assert.equal(RS.ContinentLandmarks.propModels['props/rocks-mossy-boulders-verdant'].model,'nature/boulder_verdant');
console.log('VERDANT_NATIVE_STONE_ASSET_HASH_PASS');
