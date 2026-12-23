// Compare decoded production pixels after rendering, without rebinding any material.
module.exports=async function treeBinding(page,split){
 const result=await page.evaluate(async split=>{
   const lib=RS.ModelLibrary
   const ids=['tree_oak','tree_pine','tree_pine2','boulder']
   async function hash(img){
     const c=document.createElement('canvas')
     c.width=img.width;c.height=img.height
     const ctx=c.getContext('2d')
     ctx.drawImage(img,0,0)
     const raw=ctx.getImageData(0,0,c.width,c.height).data
     return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),v=>v.toString(16).padStart(2,'0')).join('')
   }
   const expected={},models={}
   for(const name of split?['nature','oak_pine']:['nature']){
     expected[name]={}
     for(const [slot,suffix] of [['map','atlas'],['normalMap','normal']]){
       const img=new Image()
       img.src='/assets/models/nature/'+name+'_'+suffix+'.png'
       await img.decode()
       expected[name][slot]=await hash(img)
     }
   }
   for(const id of ids){
     const rec=lib.get('nature/'+id)
     if(rec?.status!=='ready')throw Error('Model missing '+id)
     const name=split&&['tree_oak','tree_pine'].includes(id)?'oak_pine':'nature'
     models[id]=[]
     for(const m of rec.materials){
       const entry={}
       for(const slot of ['map','normalMap']){
         const tex=m[slot]
         if(!tex?.image)throw Error('Missing '+id+' '+slot)
         const pixels=await hash(tex.image)
         if(pixels!==expected[name][slot])throw Error('Unexpected live texture '+id+' '+slot+' '+pixels)
         entry[slot]={uuid:tex.uuid,source:tex.source?.uuid,pixels}
       }
       models[id].push(entry)
     }
     if(!models[id].length)throw Error('Empty '+id)
   }
   return {expected,models,memory:{...RS.Scene3D.renderer.info.memory}}
 },split)
 return result
}
