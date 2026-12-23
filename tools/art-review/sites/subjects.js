'use strict'
module.exports=function subjects(){
 const w=__game.world,s=RS.Scene3D
 const heavy=w.props.filter(q=>Number.isFinite(q.x)&&Number.isFinite(q.y)&&!/grass|clump|fern|mushroom|flower|reed|twig/.test(q.key))
 return [['oak','props/tree-oak','tree_oak'],['pine','props/tree-pine','tree_pine'],['pine2','props/tree-pine-2','tree_pine2'],['boulder','props/rocks-mossy-boulders','boulder']].map(([name,key,model])=>{
  const id=RS.ModelLibrary.propModels[key]?.model
  if(id!=='nature/'+model)throw Error(key+' uses '+id)
  const list=[]
  for(const p of heavy.filter(p=>p.key===key&&p.x>1500&&p.y>1700&&p.x<w.w-1500&&p.y<w.h-1200)){
   const neighbors=heavy.filter(q=>q!==p&&Math.abs(q.x-p.x)<720&&q.y>p.y-260&&q.y<p.y+730)
   for(const dx of [136,-136]){
    const dy=name==='boulder'?45:-28,x=p.x+dx,y=p.y+dy
    if(w.isBlocked(x,y,Math.max(16,__game.player.r))||w.isWater?.(x,y)||w.segBlocked?.(x,y,x-dx*.52,y-dy*.52))continue
    const h=s.terrainY(p.x,p.y),ground=s.terrainY(x,y)
    if(Math.abs(ground-h)>26)continue
    let score=Math.abs(ground-h)*1.2+Math.hypot(x-2338,y-8565)*.004
    for(const q of neighbors){
     const r=Math.max(0,Math.abs(q.x-(p.x+x)/2)-68),z=q.y-p.y
     const large=/tree|house|hut|building|forge|cottage|tower|cliff|ruin|gate|wall|haven/.test(q.key)
     const e=large?300:112
     score+=Math.max(0,e-Math.hypot(r,z<0?-z:z<(large?480:120)?0:z-(large?480:120)))*(large?5:1)
    }
    list.push({score,name,key,id,x,y,a:Math.atan2(-dy,-dx),target:[p.x,h+(name==='boulder'?28:80),p.y]})
   }
  }
  if(!list.length)throw Error('No legal view for '+key)
  return list.sort((a,b)=>a.score-b.score)[0]
 })
}
