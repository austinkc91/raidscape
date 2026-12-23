from pathlib import Path
import hashlib,base64,json,struct,io,sys
from PIL import Image
from playwright.sync_api import sync_playwright
sha=lambda b:hashlib.sha256(b).hexdigest()
def parse(p):
 b=p.read_bytes();n=struct.unpack_from('<I',b,12)[0];g=json.loads(b[20:20+n]);blob=b[28+n:]
 return b,g,[blob[v['byteOffset']:v['byteOffset']+v['byteLength']] for v in g['bufferViews']]
rows={}
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium')
 page=b.new_page()
 for fn in ['three.min.js','GLTFLoader.js']:
  page.add_script_tag(path='../raidscape/vendor/'+fn)
 for p in sorted(Path('out').glob('*.glb')):
  npc=p.name.startswith('npc_')
  data,g,v=parse(p)
  old,ref,vs=parse(Path('base')/('mob_bandit.glb' if npc else p.name))
  assert ref['animations']==g['animations']
  assert vs[12:]==v[12:len(vs)]
  assert g['accessors'][12:len(vs)]==ref['accessors'][12:]
  if not npc:
   assert all(g[k]==ref[k] for k in ['nodes','skins','scenes'])
   for k in ['min','max']:
    fn=min if k=='min' else max
    for axis in range(3):
     ext=lambda h:fn(h['accessors'][i][k][axis] for i in (0,6))
     assert abs(ext(g)-ext(ref))<1e-6
  assert len(g['images'])==1 and not g['images'][0].get('uri')
  im=Image.open(io.BytesIO(v[g['images'][0]['bufferView']]))
  im.load();assert im.size==(128,128)
  proof=page.evaluate("""async data=>{
  const T=THREE
  let gltf=await new Promise((r,j)=>new T.GLTFLoader().parse(Uint8Array.from(atob(data),x=>x.charCodeAt(0)).buffer,'',r,j))
  const root=gltf.scene,m=new T.AnimationMixer(root),meshes=[],out={}
  root.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o)})
  if(meshes.length!==2||gltf.animations.length!==8)throw Error('rig contract')
  for(let clip of gltf.animations){
   const act=m.clipAction(clip);act.reset().play();let frames=[]
   for(let f of [0,.19,.4,.62,.84,.999]){
    act.time=clip.duration*f;m.update(0);root.updateMatrixWorld(true)
    let box=new T.Box3(),v=new T.Vector3()
    for(let obj of meshes){
      const pos=obj.geometry.attributes.position
      for(let i=0;i<pos.count;i++){
       v.fromBufferAttribute(pos,i);obj.boneTransform(i,v);v.applyMatrix4(obj.matrixWorld)
       if(!Number.isFinite(v.lengthSq())||v.length()>10)throw Error('skin invalid')
       box.expandByPoint(v)
      }
    }
    frames.push([box.min.toArray(),box.max.toArray()])
   }
   if(JSON.stringify(frames[0])===JSON.stringify(frames[2]))throw Error('unchanged '+clip.name)
   act.stop();out[clip.name]=frames
  }
  return out
  }""",base64.b64encode(data).decode())
  rows[p.name]=dict(sha256=sha(data),bytes=len(data),base=sha(old),triangles=sum(g['accessors'][i]['count']//3 for i in [5,11]),vertices=sum(g['accessors'][i]['count'] for i in [0,6]),joints=len(g['skins'][0]['joints']),texture=im.size,poses=proof)
  print(p.name,'PASS',flush=True)
 b.close()
Path('proof/animation.json').write_text(json.dumps(rows,indent=1))
