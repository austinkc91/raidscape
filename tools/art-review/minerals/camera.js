'use strict';
const fs=require('fs'),assert=require('node:assert/strict'),path=require('path')
const root=path.resolve(process.argv[2])
global.window=global
const THREE=require(root+'/vendor/three.min.js')
for(const f of ['utils','items','equipment','data','camera','loot','dungeons'])require(root+'/js/'+f+'.js')
const src=fs.readFileSync(root+'/js/scene3d.js','utf8')
const defs=['FOV','BASE_DIST','PITCH','LOOK_AHEAD'].map(n=>src.match(new RegExp('const '+n+' = [^;]+;'))[0]).join('')
const funcs=['syncCamera','_projectWorld'].map(n=>{
 const i=src.indexOf('Scene3D.prototype.'+n+' = function')
 assert(i>0)
 return src.slice(i,src.indexOf('\n  };',i)+5)
}).join('\n')
const {Scene3D,PITCH,BASE_DIST,FOV,LOOK_AHEAD}=Function('function Scene3D(){}'+defs+funcs+';return {Scene3D,PITCH,BASE_DIST,FOV,LOOK_AHEAD}')()
const d=RS.Dungeons,old=require('./failed-attempt.json').records
// Only 2D floor and minimap painting are skipped in this CPU-only fixture.
d.worldClass.prototype._buildFloor=d.worldClass.prototype._buildMinimap=()=>{}
const a=844,b=390,m=16,zlo=new RS.Camera().zoomBy(0.02),zhi=new RS.Camera().zoomBy(10);
const Y=BASE_DIST*Math.sin(PITCH),Z=BASE_DIST*Math.cos(PITCH),k=Math.atan2(Y,Z+LOOK_AHEAD)
const s=Math.sin(k),c=Math.cos(k),f=b/2/Math.tan(Math.PI*FOV/360)
const R=b/2/new RS.Camera().zoomFor(a,b),L=a*R/b
assert.deepEqual([a,b,R,zlo,zhi],[844,390,525,.7,1.85])
// q = 1/zoom. Intersect five affine lower/upper constraints on D,
// cameraZ minus targetZ, at every q, including both horizontal clamp regimes.
// On any resulting interval, all extremal screen ratios are linear-fractional.
function sweep(p,h,margin){
 const w=d.DW_W,H=d.DW_H,edge=Math.min(p.x,w-p.x)
 const lo=1/zhi,hi=1/zlo,sw=w/2/L, t=(b/2-margin)/f, g=(a/2-margin)/f
 const r1=(c+s*t)/(s-c*t),r2=(c-s*t)/(s+c*t)
 const points=[]
 let best=1e9,maxX=-1e9,maxY=-1e9
 for(const [q0,q1,C] of [[lo,sw,[0,L]],[sw,hi,[w/2,0]]]){
  const low=[[-p.y,R+Z],[-r2*h,r2*Y],[(C[0]-edge+g*s*h)/(g*c),(C[1]-g*s*Y)/(g*c)]]
  const high=[[H-p.y,Z-R],[-r1*h,r1*Y]]
  const lines=[...low,...high],breaks=new Set([q0,q1])
  for(const [i,j] of lines)for(const [u,v] of lines)if(j!==v){
   const q=(u-i)/(j-v)
   if(q>=q0&&q<=q1)breaks.add(q)
  }
  for(const q of breaks){
   const at=([i,j])=>i+j*q
   const D=Math.min(...high.map(at)),Dmin=Math.max(...low.map(at)),V=Y*q-h
   if(D+1e-8<Math.max(...low.slice(0,2).map(at)))continue
   const edgeBound=at(C)-g*(c*D+s*V)
   best=Math.min(best,edgeBound)
   if(D+1e-8<Dmin)continue
   // Distance from nearest horizontal edge at the most permissive clamp.
   maxX=Math.max(maxX,a/2-f*(at(C)-edge)/(c*D+s*V))
   maxY=Math.max(maxY,b/2-f*(s*Dmin-c*V)/(c*Dmin+s*V))
   points.push(q)
  }
 }
 return {possible:points.length>0,minEdgeDistanceWorld:best,margin,...points.length&&{zoomRange:[1/Math.max(...points),1/Math.min(...points)],maxScreenDistanceFromSide:maxX,maxScreenY:maxY}}
}
const out={seed:424,viewport:[a,b],zoom:[zlo,zhi],R,L,Y,Z,k,s,c,f,placements:[],witnesses:[],replayed:[],badRequests:[]}
for(const v of [
 ['cave-crystal','gloomfang_cave','crystal_cluster',77.3,640,470,735,538],
 ['crypt-tomb','haven_crypts','crypt_tomb',91.95],
 ['mine-ore','stone_mine','ore_heap',56.32,350,1310,482,1506]]){
 const [view,id,model,ymax,x,y,hx,hy]=v
 const history=n=>old.find(r=>r.name===n+':'+view).value
 const seed=history('entered').seed
 const w=d.createWorld(d.get(id),null,seed^0x9e3779b1,1)
 const key='dungeons/'+model
 const scene=Object.assign(new Scene3D(),{world:w,_w:a,_h:b,camera:new THREE.PerspectiveCamera(FOV,a/b,20,6000),_vp:new THREE.Matrix4()})
 const screen=(...v)=>scene._projectWorld(...v,{})
 const placed=w.props.filter(p=>p.key===key).map(({x,y,rot,scale,solid})=>({x,y,rot,scale,solid}))
 assert.deepEqual(placed,history('placed'))
 out.badRequests.push(history('glb-bytes'))
 for(const p of placed){
  const h=Math.round(ymax*p.scale*.55)
  assert(w.isBlocked(p.x,p.y,4))
  const entry={id,key,...p,height:h,worldSeed:seed,blocked:true,full:sweep(p,h,0),safe:sweep(p,h,m)}
  out.placements.push(entry)
  for(const r of old.filter(r=>r.name.startsWith('view-fail:'+view+':'+p.x+'_'+p.y+':'))){
   const matches=r.value.match(/native camera=(\[[^\]]+\]), zoom=([.0-9]+), hero=(\[[^\]]+\]), target=(\[[^\]]+\])/)
   if(!matches)continue
   const pos=JSON.parse(matches[1]),zoom=+matches[2],hero=JSON.parse(matches[3]),tgt=JSON.parse(matches[4])
   const [ux,uy]=r.name.split(':').at(-1).split('_').map(Number)
   scene.syncCamera({x:pos[0],y:pos[2]-Z/zoom,userZoom:zoom})
   const u=screen(ux,0,uy),t=screen(p.x,h,p.y)
   // Combat can move the hero after teleport. Camera and target are recorded.
   const err=Math.max(Math.abs(t.x-tgt[0]),Math.abs(t.y-tgt[1]))
   assert(err<1e-7,r.name+' '+err)
   out.replayed.push({name:r.name,err,heroShiftPx:Math.hypot(u.x-hero[0],u.y-hero[1])})
  }
  if(x!==p.x||y!==p.y)continue
  const aim=Math.atan2(y-hy,x-hx)
  const cam=new RS.Camera();cam.zoomBy(zhi)
  cam.snap(hx,hy)
  cam.update(30,{x:hx,y:hy,vx:0,vy:0},aim,RS.CFG.camera.lookAhead,w,a,b)
  scene.syncCamera(cam)
  const t=screen(x,h,y),hero=screen(hx,0,hy),dist=Math.hypot(x-hx,y-hy)
  assert(!w.isBlocked(hx,hy,16))
  for(let i=1;i<dist-60;i++)assert(!w.isBlocked(hx+(x-hx)*i/dist,hy+(y-hy)*i/dist,6))
  assert(!w.segBlocked(hx,hy,x+(hx-x)*60/dist,y+(hy-y)*60/dist))
  for(const v of [t,hero])assert(v.ok&&v.x>=m&&v.x<=a-m&&v.y>=m&&v.y<=b-m,JSON.stringify(v))
  out.witnesses.push({view,id,key,target:[x,h,y],spot:[hx,hy,aim],zoom:cam.userZoom,cam:scene.camera.position.toArray(),hero,t,dist,walkableR16:true,clearUntil60:true})
 }
}
assert.equal(out.placements.length,9)
assert.equal(out.replayed.length,39)
assert.deepEqual(out.placements.filter(p=>p.safe.possible).map(p=>p.x),[640,350])
console.log(JSON.stringify(out,null,2))
