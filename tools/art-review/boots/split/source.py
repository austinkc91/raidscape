import struct,json,numpy as np,pathlib
from pathlib import Path
class Source:
 def __init__(s,file):
  s.raw=Path(file).read_bytes();n=struct.unpack_from('<I',s.raw,12)[0];s.g=json.loads(s.raw[20:20+n]);s.b=s.raw[28+n:]
 def view(s,i):
  v=s.g['bufferViews'][i];a=v.get('byteOffset',0);return s.b[a:a+v['byteLength']]
 def acc(s,i):
  a=s.g['accessors'][i];v=s.view(a['bufferView'])
  return np.frombuffer(v,dtype={5126:'<f4',5125:'<u4',5123:'<u2',5121:'u1'}[a['componentType']],offset=a.get('byteOffset',0)).reshape(a['count'],-1)
 def prim(s,i):return s.g['meshes'][i]['primitives'][0]
 def arrays(s,i):
  p=s.prim(i);return {k:s.acc(a) for k,a in p['attributes'].items()},s.acc(p['indices']).reshape(-1,3)
import os
src=Source(os.environ['V5_INPUT'])
if __name__=='__main__':
 g=src.g
 for m in [22,24,25,40,59]:print(m,g['materials'][m])
 for i,t in enumerate(g['textures']):print(i,t['source'],g['images'][t['source']].get('name',''))
 for m in [4,5,6,14,15,16,38]:
  a,t=src.arrays(m);p=a['POSITION'][np.unique(t)]
  print(m,len(p),p.min(0),p.max(0))
  q=a['TEXCOORD_0'][np.unique(t)];print(q.min(0),q.max(0))
 print([g['nodes'][i]['name'] for i in g['skins'][0]['joints']])
