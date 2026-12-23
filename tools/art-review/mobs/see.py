from playwright.sync_api import sync_playwright
from pathlib import Path
import sys,base64,json
root=Path(__file__).resolve().parent
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--enable-unsafe-swiftshader','--no-sandbox'])
 page=b.new_page()
 page.on('pageerror',lambda e:print(e))
 page.on('console',lambda m:print(m.text[:240]) if m.type in ('error','warning') else None)
 for f in ['three.min.js','GLTFLoader.js']:
  page.add_script_tag(path=root.parent/'raidscape'/'vendor'/f)
 page.evaluate("""()=>{
 const T=THREE,r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
 r.outputEncoding=T.sRGBEncoding
 r.setSize(540,590)
 const s=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,40)
 s.background=new T.Color(0x26323b)
 s.add(new T.HemisphereLight(0xe8f3ff,0xb6a393,1.12))
 function key(x,y,z,color,value){let k=new T.DirectionalLight(color,value); k.position.set(x,y,z);s.add(k)}
 key(4,6,1,0xffe8ca,2.0)
 key(-3,4,-3,0xbedfff,2.25)
 window.draw=async ([data,yaw,pitch,clip,time])=>{
 const g=await new Promise((resolve,reject)=>new T.GLTFLoader().parse(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer,'',resolve,reject))
 const root=g.scene
 s.add(root)
 const bb=new T.Box3().setFromObject(root),size=bb.getSize(new T.Vector3())
 const target=bb.getCenter(new T.Vector3())
 let scale=Math.max(size.y,.87*size.x)*.61
 camera.left=-scale*540/590;camera.right=-camera.left;camera.top=scale;camera.bottom=-scale
 camera.position.copy(target).addScaledVector(new T.Vector3(Math.cos(yaw),pitch,Math.sin(yaw)),5)
 camera.lookAt(target);camera.updateProjectionMatrix()
 if(clip){const m=new T.AnimationMixer(root);m.clipAction(T.AnimationClip.findByName(g.animations,clip)).play();m.update(time)}
 r.render(s,camera)
 s.remove(root)
 return r.domElement.toDataURL().split(',')[1]
 }
}""")
 for f in sys.argv[2:]:
  src=Path(f)
  name=Path(sys.argv[1])/(src.parent.name+'-'+src.stem+'.png')
  name.parent.mkdir(exist_ok=True,parents=True)
  import os
  data=page.evaluate('window.draw',[base64.b64encode(src.read_bytes()).decode(),float(os.getenv('YAW','.67')),float(os.getenv('PITCH','.22')),os.getenv('CLIP','Idle'),float(os.getenv('TIME','.25'))])
  name.write_bytes(base64.b64decode(data))
  print(name)
 b.close()
