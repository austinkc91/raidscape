from pathlib import Path
import json,hashlib,numpy as np,struct,sys
from PIL import Image, ImageDraw
base,kit=[Path(p)/'assets/models' for p in sys.argv[1:3]]
sha=lambda a:hashlib.sha256(a).hexdigest()
maps={};report={'maps':{},'uses':{}}
for suffix in ['atlas','normal']:
 f='mountains/mountain_'+suffix+'.png'
 a,b=[np.array(Image.open(d/f).convert('RGB'),dtype=int) for d in [base,kit]]
 diff=np.abs(b-a)
 maps[f]=diff
 report['maps'][f]={'base':sha((base/f).read_bytes()),'candidate':sha((kit/f).read_bytes()),'fraction':np.any(diff,axis=2).mean(),'difference':diff.mean()}
for f in kit.rglob('*.glb'):
 raw=f.read_bytes()
 if not b'mountains/mountain_' in raw:continue
 n=struct.unpack_from('<I',raw,12)[0]
 j=json.loads(raw[20:20+n])
 deps=[v.get('uri') for v in j.get('images',[]) if v.get('uri') in maps]
 if not deps:continue
 def arr(i,k):
  a=j['accessors'][i];v=j['bufferViews'][a['bufferView']]
  dtype=np.dtype({5126:'<f4',5123:'<u2',5125:'<u4',5121:'u1'}[a['componentType']])
  return np.ndarray((a['count'],k),dtype=dtype,buffer=raw,offset=28+n+v.get('byteOffset',0)+a.get('byteOffset',0),strides=(v.get('byteStride',k*dtype.itemsize),dtype.itemsize))
 mask=Image.new('1',(1024,1024))
 pen=ImageDraw.Draw(mask)
 for m in j['meshes']:
  for p in m['primitives']:
   assert p.get('mode',4)==4
   uv=arr(p['attributes']['TEXCOORD_0'],2)
   idx=arr(p['indices'],1).ravel() if 'indices' in p else np.arange(len(uv))
   for tri in (uv[idx].reshape(-1,3,2)*1024):
    for y in range(int(np.floor(tri[:,1].min()/1024)),1+int(np.floor(tri[:,1].max()/1024))):
     for x in range(int(np.floor(tri[:,0].min()/1024)),1+int(np.floor(tri[:,0].max()/1024))):
      pen.polygon([tuple(r)for r in tri-[1024*x,1024*y]],fill=1)
 mask=np.asarray(mask,dtype=bool)
 key=f.relative_to(kit)
 rec=report['uses'][str(key)]={'sameMeshFile':raw==(base/key).read_bytes(),'texels':int(mask.sum())}
 for dep in deps:
  d=maps[dep][mask];rec[dep]={'different':np.any(d,axis=1).mean(),'meanAbsChannelChange':d.mean()}
print(json.dumps(report,indent=2))
