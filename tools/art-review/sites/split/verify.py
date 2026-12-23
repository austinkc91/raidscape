"""Compare index blobs and on-disk assets to the parent and frozen transfer."""
import struct,json,hashlib,sys,subprocess,io
from pathlib import Path
from PIL import Image
import numpy as np
root=Path(sys.argv[1]);P='c35bc07c6bd976507d7c7a7f0c495a771b33ba7e';B='09f7727065c25093682d327d2881f5942d9c3412'
def git(*args):return subprocess.check_output(['git','-C',str(root),*args])
def check(cond,tag):
 if not cond:raise ValueError(tag)
def sha(b):return hashlib.sha256(b).hexdigest()
def data(ref,path):
 b=git('show',ref+':'+str(path))
 if ref=='':check(b==(root/path).read_bytes(),'unstaged '+str(path))
 return b
def parts(b):
 check(struct.unpack_from('<4sII',b)==(b'glTF',2,len(b)),'GLB header')
 n,tag=struct.unpack_from('<I4s',b,12)
 check(tag==b'JSON' and n%4==0,'JSON header')
 desc=b[20:20+n];binary=b[20+n:];z,k=struct.unpack_from('<I4s',binary)
 check(z+8==len(binary) and z%4==0 and k==b'BIN\0','BIN header')
 g=json.loads(desc)
 check(0<=z-g['buffers'][0]['byteLength']<4,'padding')
 return g,desc,binary
def uris(g):return [im['uri'] for im in g.get('images',[]) if 'uri' in im]
def attrs(g,bin):
 out={}
 for i,p in enumerate(g['meshes'][0]['primitives']):
  for key,a in dict(p['attributes'],indices=p['indices']).items():
   acc=g['accessors'][a];v=g['bufferViews'][acc['bufferView']]
   start=8+v.get('byteOffset',0)
   raw=bin[start:start+v['byteLength']]
   check(len(raw)==v['byteLength'] and not v.get('byteStride'),'view')
   dtype={5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[acc['componentType']]
   n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[acc['type']]
   ar=np.frombuffer(raw,dtype=dtype).reshape(acc['count'],n)
   check(np.isfinite(ar).all(),'finite')
   out[str(i)+'/'+key]=dict(index=a,count=acc['count'],byteLength=len(raw),sha256=sha(raw),bounds=[ar.min(axis=0).tolist(),ar.max(axis=0).tolist()])
 return out
m=json.load(open('intake.json'));h=json.load(open('handoff-manifest.json'))
textures=m['required_exact_shared_textures'];trees=m['selected_models']
refs=[x['path'] for x in textures];new=[f.replace('/nature_','/oak_pine_') for f in refs]
ids=[x['path'] for x in trees];allfiles={x['path'] for x in m['atlas_linked_models']}
R=dict(base=B,source=P,handoff=h['head'],maps={},targets={},unchanged={})
check(set(git('diff','--cached','--name-only',P).decode().splitlines())==set(refs+new+ids),'six staged paths')
check(set(git('diff','--cached','--name-only',B).decode().splitlines())==set(new+ids),'four net paths')
for k,ref in h['owned_candidate'].items():
 buf=data(P,k)
 check(sha(buf)==ref['sha256'] and len(buf)==ref['bytes'],'handoff hash')
for x,f in zip(textures,new):
 rel=x['path'];stock=data(B,rel);frozen=data(P,rel)
 check(sha(stock)==x['original_sha256'] and sha(frozen)==x['sha256'],'input SHA')
 check(data('',rel)==stock and data('',f)==frozen,'wrong map content')
 for name,d in [(rel,stock),(f,frozen)]:
  im=Image.open(io.BytesIO(d));im.load()
  check(im.format=='PNG' and list(im.size)==x['dimensions'],'dimensions')
  R['maps'][name]=dict(sha256=sha(d),bytes=len(d),mode=im.mode,dimensions=list(im.size),decodedRGBA=sha(im.convert('RGBA').tobytes()))
shared=[s.removeprefix('assets/models/') for s in refs];special=[s.removeprefix('assets/models/') for s in new]
links={};count=0
for file in (root/'assets/models').rglob('*.glb'):
 b=file.read_bytes();g,_,_=parts(b);count+=1
 us=uris(g)
 if set(us)&set(shared+special):links[str(file.relative_to(root))]=us
check(set(links)==allfiles and len(links)==28,'unexpected dependency')
R['allGLBsScanned']=count
for row in m['atlas_linked_models']:
 name=row['path'];stock=data(B,name);actual=data('',name);orig,_,_=parts(stock);G,desc,binary=parts(actual)
 check(uris(orig)==shared and row['uris']==shared,'stock URIs')
 check(sha(stock)==row['original_sha256'],'baseline differs from source manifest '+name)
 if not row['replaced']:
  check(actual==stock and links[name]==shared and name not in ids,'changed protected model')
  R['unchanged'][name]=dict(sha256=sha(actual),uris=links[name],mapSHA256=[R['maps'][f]['sha256'] for f in refs])
  continue
 frozen=data(P,name);before,oldDesc,oldBin=parts(frozen)
 check(uris(before)==shared and uris(G)==special and name in ids,'wrong isolated URI')
 check(oldBin==binary and len(desc)==len(oldDesc)+4 and len(actual)==len(frozen)+4,'binary chunk changed')
 # Independent reverse operation: every original JSON byte and the exact
 # original GLB, including padding, must be recovered.
 reverted=desc
 for path,prior in zip(special,shared):
  check(reverted.count(path.encode())==1,'unexpected replacement count')
  reverted=reverted.replace(path.encode(),prior.encode())
 check(oldDesc==reverted,'JSON byte difference')
 restored=struct.pack('<4sIII4s',b'glTF',2,len(actual)-4,len(desc)-4,b'JSON')+reverted+binary
 check(restored==frozen,'full roundtrip')
 check({**G,'images':before['images']}==before and G['images']==[dict(uri=u) for u in special],'other metadata')
 check(attrs(before,oldBin)==attrs(G,binary),'attribute identity')
 R['targets'][name]=dict(originalSHA256=sha(stock),frozenSHA256=sha(frozen),splitSHA256=sha(actual),originalBytes=len(stock),frozenBytes=len(frozen),splitBytes=len(actual),unchangedBINChunkSHA256=sha(binary),unchangedBINPayloadSHA256=sha(binary[8:]),unchangedBINPayloadBytes=len(binary)-8,attributes=attrs(G,binary),uris=uris(G),mapSHA256=[R['maps'][f]['sha256'] for f in new],exactRoundtrip=True)
check(len(R['unchanged'])==26 and len(R['targets'])==2,'inventory')
src=data('','js/scene3d.js');sw=data('','sw.js')
check(src==data(B,'js/scene3d.js') and sw==data(B,'sw.js'),'renderer or SW changed')
check(b"const MODEL_BASE = 'assets/models/';" in src and b'loader.parse(buf, MODEL_BASE' in src,'URI base')
check(all(p.encode() not in sw for p in new),'new entries expected only in later release')
R.update(sceneSHA256=sha(src),swSHA256=sha(sw),nextCacheAdditions=new,ok=True)
print(json.dumps(R,indent=2))
