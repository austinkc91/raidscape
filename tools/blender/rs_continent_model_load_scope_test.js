'use strict';
const vm=require('vm'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');const read=f=>fs.readFileSync(path.join(root,'js',f),'utf8');
const c=vm.createContext({console});c.window=c;
vm.runInContext(read('world_continent_data.js'),c);vm.runInContext(read('continent_landmarks.js'),c);
const scene=read('scene3d.js');const a=scene.indexOf('  Scene3D.prototype._requestPropModels = function () {');const b=scene.indexOf('  Scene3D.prototype.loadModel =',a);
assert(a>0&&b>a);const source=scene.slice(a,b);
vm.runInContext(`const RS=window.RS;
const PROP_MODELS={...RS.ContinentLandmarks.propModels,'props/old':{model:'legacy/old'},'dungeons/old':{model:'legacy/dungeon'}};
const VEG_MODELS={v:{model:'legacy/vegetation'}},STRUCT_MODEL_IDS=['legacy/structures'],MOUNT_MODEL_SPECS={a:{model:'legacy/mount'}},TRAVEL_LANDMARK_MODELS=['legacy/travel'];
function Scene3D(){this._modelReqSeq=0;this._propModelDirty=false;}
let loaded=[];RS.ModelLibrary={available:true,get(){return null},load(id){loaded.push(id)}};
${source}
globalThis.testWorld=(world)=>{loaded=[];const s=new Scene3D();s.world=world;s._requestPropModels();return loaded};
`,c);
const check=(world,expected,legacy=true)=>{
 const ids=Array.from(c.testWorld(world)),cohort=ids.filter(id=>!id.startsWith('legacy/')).sort();
 assert.deepEqual(cohort,expected.slice().sort());
 if(legacy) for(const id of ['legacy/old','legacy/vegetation','legacy/structures','legacy/mount','legacy/travel'])assert(ids.includes(id));
 return ids;
};
check({props:[]},[]);
check({props:[{key:'props/tree-verdant-crown'},{key:'props/verdant-rootbound'}]},['landmarks/poi_verdant_crown','landmarks/poi_rootbound_sanctum']);
check({props:[{key:'props/storm-tempest-tomb'}]},['landmarks/poi_tomb_of_tempest']);
check({props:[{key:'props/storm-siren-teeth',fireOnly:true}]},[]);
check({props:[{key:'props/tree-pine-2-snow'},{key:'props/cliff-outcrop-ice'}]},['nature/tree_pine2_snow','nature/cliff_outcrop_ice']);
check({props:[{key:'props/rocks-mossy-boulders-verdant'}]},['nature/boulder_verdant']);
const dungeon=check({isDungeon:true,props:[{key:'dungeons/old'}]},[],false);assert.deepEqual(dungeon,['legacy/dungeon']);
console.log('CONTINENT_MODEL_LOAD_SCOPE_PASS: title loads no regional cohort; Verdant/Storm only actual placed model keys; legacy and dungeon preloads unchanged');
