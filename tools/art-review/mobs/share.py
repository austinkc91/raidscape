"""Extract one representative periodic grain and remove only the final image payload."""
import sys,struct,json,io,hashlib
from pathlib import Path
from PIL import Image
import numpy as np
src,dest=map(Path,sys.argv[1:3]); rows={}; text={}
for f in sorted(src.glob('mob_*.glb')):
 b=f.read_bytes(); n=struct.unpack_from('<I',b,12)[0]
 g=json.loads(b[20:20+n]); binary=b[28+n:]
 assert len(g['images'])==1 and g['images'][0]['bufferView']==len(g['bufferViews'])-1
 v=g['bufferViews'].pop(); off=v['byteOffset']; data=binary[off:off+v['byteLength']]
 assert len(binary)-off-len(data)<4 and off%4==0 and g['textures']==[{'source':0}] and not g.get('samplers')
 pixels=np.asarray(Image.open(io.BytesIO(data)),dtype=float)
 assert pixels.shape==(128,128)
 rows[f.name]=g,binary[:off],data,pixels
assert len(rows)==8
# Mean-square medoid. One original seamless grayscale tile, no resampling.
best=min(rows,key=lambda k:sum(np.square(rows[k][3]-row[3]).mean() for row in rows.values()))
grain=rows[best][2]
print(best,len(grain),hashlib.sha256(grain).hexdigest())
(dest/'mob_grain.png').write_bytes(grain)
for name,(g,geo,_,px) in rows.items():
 g['images']=[dict(uri='enemies/mob_grain.png',mimeType='image/png',name='mob_grain')]
 g['buffers'][0]['byteLength']=len(geo)
 desc=json.dumps(g,separators=(',',':'),ensure_ascii=False).encode()
 desc+=b' '*(-len(desc)%4)
 out=struct.pack('<4sIII4s',b'glTF',2,28+len(desc)+len(geo),len(desc),b'JSON')+desc+struct.pack('<I4s',len(geo),b'BIN\0')+geo
 (dest/name).write_bytes(out)
 print(name,len(out),hashlib.sha256(out).hexdigest(),px.mean().round(3))
