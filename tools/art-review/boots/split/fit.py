"""Lossless Wizard garment split. Run in this directory with Python, NumPy, SciPy."""
from region import *
from hashlib import sha256
from copy import deepcopy
import sys
assert sha256(src.raw).hexdigest()=='3da49355deef1568c6191c6a7cd467282bff9dcb934ab6262627893ae724e121'
g=deepcopy(src.g)
for k in ['pbrMetallicRoughness','normalTexture','doubleSided']:assert g['materials'][24][k]==g['materials'][40][k]
# Measure connectivity through near-duplicate UV seam vertices for classification only.
# No welds, resampling, simplification or changes to the vertices in the output.
clusters=groups(.35)
for eps in [.50,.80,1.25]:assert np.array_equal(groups(eps),clusters)
assert len(set(clusters))==3
hem=clusters==clusters[p[:,0].argmin()]
assert (hem[t].all(1)==hem[t].any(1)).all()
assert set(np.unique(a['JOINTS_0'][~hem,0]))=={13,14,16,17}
shoe=~hem
assert len(t[hem[t[:,0]]])==2526
changes={}
def repack(i,keep):
 prim=src.prim(i)
 indices=t[keep[t[:,0]]]
 assert np.array_equal(np.unique(indices),np.where(keep)[0])
 remapped=(np.cumsum(keep)-1)[indices]
 new={k:u[keep] for k,u in a.items()}
 if i==16:
  before,orig=src.arrays(16)
  remapped=np.vstack([orig,remapped+len(before['POSITION'])])
  new={k:np.vstack([before[k],v]) for k,v in new.items()}
 assert remapped.max()<65535
 for k,acc in list(prim['attributes'].items())+[('index',prim['indices'])]:
  u=new[k] if k!='index' else remapped.astype('<u2').reshape(-1,1)
  d=g['accessors'][acc];d['count']=len(u)
  if 'min' in d:d['min']=u.min(0).tolist();d['max']=u.max(0).tolist()
  changes[d['bufferView']]=u.tobytes()
 print(i,len(new['POSITION']),len(remapped))
repack(6,shoe)
repack(16,hem)
binout=bytearray()
for j,v in enumerate(g['bufferViews']):
 payload=changes.get(j,src.view(j))
 v['byteOffset']=len(binout);v['byteLength']=len(payload)
 binout.extend(payload);binout.extend(b'\0'*(-len(binout)%4))
g['buffers'][0]['byteLength']=len(binout)
desc=json.dumps(g,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
desc+=b' '*(-len(desc)%4)
out=struct.pack('<4sIII4s',b'glTF',2,len(desc)+len(binout)+28,len(desc),b'JSON')+desc+struct.pack('<I4s',len(binout),b'BIN\0')+binout
print('file',len(out),'bin',len(binout),'SHA256',sha256(out).hexdigest())
Path(sys.argv[1]).write_bytes(out)
