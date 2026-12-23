#!/usr/bin/env python3
"""Hero v5 boot/robe scope verifier, Python 3.10+, standard library only.
Usage: python3 validate.py original.glb candidate.glb [report.json]
Exit 0 only for verified structural scope and exact retained original seam.
"""
import sys,json,hashlib,struct,math,itertools
from pathlib import Path
from collections import Counter,defaultdict
ORIGINAL='3da49355deef1568c6191c6a7cd467282bff9dcb934ab6262627893ae724e121'
B,L=6,16
A=('POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0')
def check(ok,msg):
 if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def excl(d,*args):return {k:v for k,v in d.items() if k not in args}
def bounds(p):return [[f(c) for c in zip(*p)] for f in (min,max)]
def cyclic(t):return min(t,t[1:]+t[:1],t[2:]+t[:2])
class File:
 def __init__(self,b):
  self.sha=sha(b);self.size=len(b)
  check(struct.unpack_from('<4sII',b)==(b'glTF',2,len(b)),'header mismatch')
  n,kind=struct.unpack_from('<I4s',b,12)
  check(kind==b'JSON' and n%4==0,'bad JSON chunk')
  self.g=g=json.loads(b[20:20+n])
  nbin,kind=struct.unpack_from('<I4s',b,20+n)
  check(kind==b'BIN\0' and nbin%4==0 and len(b)==28+n+nbin,'bad BIN chunk')
  check(len(g['buffers'])==1 and set(g['buffers'][0])=={'byteLength'},'expected 1 embedded buffer')
  raw=memoryview(b)[28+n:];size=g['buffers'][0]['byteLength']
  check(0<=nbin-size<4 and not any(raw[size:]),'bad buffer length or pad')
  views=self.v=[];spans=[]
  for k,v in enumerate(g['bufferViews']):
   a=v.get('byteOffset',0);z=a+v['byteLength']
   check(v['buffer']==0 and 0<=a<z<=size and 'byteStride' not in v,f'bad view {k}')
   spans.append((a,z,k));views.append(raw[a:z])
  spans.sort()
  for (_,x,i),(y,_,j) in zip(spans,spans[1:]):check(x<=y,f'aliased views {i}/{j}')
  self.access=[];self.elem=[]
  for i,a in enumerate(g['accessors']):
   k=a['bufferView'];check(0<=k<len(views) and 'sparse' not in a,f'bad accessor {i}')
   ct={5121:'B',5123:'H',5125:'I',5126:'f'}[a['componentType']];st=struct.Struct('<'+ct*{'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']])
   q=a.get('byteOffset',0);end=q+a['count']*st.size
   check(0<=q<end<=len(views[k]) and (q+g['bufferViews'][k].get('byteOffset',0))%struct.calcsize(ct)==0,f'bad accessor byte range/alignment {i}')
   self.access.append(views[k][q:end]);self.elem.append(st)
 def meshrefs(self,i):
  p=self.g['meshes'][i]['primitives'][0]
  return dict(**p['attributes'],indices=p['indices'])
 def read(self,i):
  refs=self.meshrefs(i);rows=[]
  for k in (*A,'indices'):
   a=refs[k];rows.append(list(self.elem[a].iter_unpack(self.access[a])))
  p,n,u,j,w,ind=rows
  check(len({len(x) for x in rows[:5]})==1 and len(ind)%3==0,f'mesh {i} lengths')
  check(all(math.isfinite(x) for arr in [p,n,u] for tup in arr for x in tup),f'mesh {i} nonfinite')
  ids=[x[0] for x in ind]
  check(min(ids)>=0 and max(ids)<len(p),f'mesh {i} indices')
  for k,bb in [('POSITION',bounds(p)),('indices',[[min(ids)],[max(ids)]])]:
   a=self.g['accessors'][refs[k]]
   check(all(math.isclose(x,y,rel_tol=1e-6,abs_tol=1e-6) for attr,expected in zip(('min','max'),bb) for x,y in zip(a[attr],expected,strict=True)),f'mesh {i} {k} bounds mismatch')
  check(all(abs(sum(x*x for x in r)-1)<.003 for r in n),f'mesh {i} nonunit normal')
  check(all(0<=x<18 for r in j for x in r),f'mesh {i} invalid joint')
  check(all(sum(r)==65535 for r in w),f'mesh {i} weights not normalized')
  t=list(zip(ids[::3],ids[1::3],ids[2::3]))
  bytesByVertex=[b''.join(self.elem[refs[k]].pack(*v) for k,v in zip(A,vals)) for vals in zip(p,n,u,j,w)]
  return Mesh(p,n,u,j,w,t,bytesByVertex)
class Mesh:
 def __init__(self,p,n,u,j,w,t,entries):
  self.p=p;self.t=t;self.data=entries
  self.rig=[tuple(sorted((b,v) for b,v in zip(bones,weights) if v)) for bones,weights in zip(j,w)]
  self.pt=[(q,r) for q,r in zip(p,self.rig)]
 def faces(self,start=0):
  return Counter(cyclic(tuple(self.data[i] for i in xyz)) for xyz in self.t[start:])
 def edges(self,start=0):
  return Counter(tuple(sorted([self.pt[a],self.pt[b]])) for tri in self.t[start:] for a,b in zip(tri,tri[1:]+tri[:1]) if self.p[a]!=self.p[b])
 def report(self):
  deg=0
  for a,b,c in self.t:
   A0=self.p[a];u=[x-y for x,y in zip(self.p[b],A0)];v=[x-y for x,y in zip(self.p[c],A0)]
   if sum((u[i]*v[(i+1)%3]-u[(i+1)%3]*v[i])**2 for i in range(3))<1e-18:deg+=1
  return dict(vertices=len(self.p),triangles=len(self.t),bounds=bounds(self.p),uniqueReferencedVertices=len(set(itertools.chain.from_iterable(self.t))),degenerateTriangles=deg,jointSlots=sorted({x for row in self.rig for x,v in row}),feetVertices=[sum(any(b==slot for b,v in row) for row in self.rig) for slot in (14,17)])
def verify(old,new,R):
 check(old.sha==ORIGINAL,'unexpected source SHA256')
 R.update(original=old.sha,candidate=new.sha,originalBytes=old.size,candidateBytes=new.size)
 a,b=old.g,new.g
 for key in set(a)|set(b):
  if key not in ('accessors','bufferViews','buffers','meshes'):check(a.get(key)==b.get(key),key+' changed')
 check(set(a)==set(b),'changed root keys')
 check(len(a['meshes'])==len(b['meshes'])==39,'mesh count changed')
 for i,m in enumerate(a['meshes']):
  n=b['meshes'][i]
  if i not in (B,L):
   check(m==n,f'non-target mesh {i} primitive definitions')
  else:
   check(excl(m,'primitives')==excl(n,'primitives') and len(n['primitives'])==1,f'mesh {i} altered')
   check(excl(m['primitives'][0],'attributes','indices')==excl(n['primitives'][0],'attributes','indices'),f'mesh {i} primitive definition')
   check(old.meshrefs(i).keys()==new.meshrefs(i).keys(),f'mesh {i} attribute schema')
 check(excl(a['materials'][24],'name')==excl(a['materials'][40],'name'),'source hem material mismatch')
 # Exclude every protected accessor from the mutable set, including shared uses.
 protected=set()
 for i,m in enumerate(a['meshes']):
  if i in (B,L):continue
  for p in m['primitives']:protected.update((*p['attributes'].values(),p['indices']))
 prims=len([p for i,m in enumerate(a['meshes']) if i not in (B,L) for p in m['primitives']])
 anim={c['name']:{s[k] for s in c['samplers'] for k in ('input','output')} for c in a['animations']}
 for refs in anim.values():protected.update(refs)
 ibm=a['skins'][0]['inverseBindMatrices'];protected.add(ibm)
 oldscope={v for i in (B,L) for v in old.meshrefs(i).values()}-protected
 newscope={v for i in (B,L) for v in new.meshrefs(i).values()}
 check(len(oldscope)==len(newscope)==12,'mutable-accessor alias')
 for i in newscope:check(i in oldscope or len(old.access)<=i<len(new.access),'non-target accessor reused')
 check(set(range(len(old.access),len(new.access)))<=newscope,'unexpected new accessor')
 check(len(new.access)>=len(old.access),'dropped accessor')
 oldviews={a['accessors'][i]['bufferView'] for i in oldscope}
 newviews={b['accessors'][i]['bufferView'] for i in newscope}
 imageviews={im['bufferView'] for im in a['images']}
 check(len(newviews)==12 and not (imageviews & newviews),'shared candidate view')
 check(len(new.v)>=len(old.v) and set(range(len(old.v),len(new.v)))<=newviews,'unexpected deleted/new views')
 check(all(i in oldviews or i>=len(old.v) for i in newviews),'reused unrelated view')
 stable=set(range(len(old.access)))-oldscope
 for i in stable:
  check(a['accessors'][i]==b['accessors'][i] and old.access[i]==new.access[i],f'non-target accessor {i} changed')
 for i,v in enumerate(a['bufferViews']):
  if i in oldviews and i in newviews:continue
  check(excl(v,'byteOffset')==excl(b['bufferViews'][i],'byteOffset') and old.v[i]==new.v[i],f'non-target view {i} changed')
 for i in oldscope-newscope:
  check(a['accessors'][i]==b['accessors'][i] and old.access[i]==new.access[i],f'orphan source accessor {i} altered')
 for m in (B,L):
  for k,x in old.meshrefs(m).items():
   y=new.meshrefs(m)[k];ao=a['accessors'][x];an=b['accessors'][y]
   check(excl(ao,'bufferView','count','min','max')==excl(an,'bufferView','count','min','max'),f'{m} {k} accessor type')
   v0=a['bufferViews'][ao['bufferView']];v1=b['bufferViews'][an['bufferView']]
   check(excl(v0,'byteOffset','byteLength')==excl(v1,'byteOffset','byteLength'),f'{m} {k} view metadata')
   check(v1['byteLength']==len(new.access[y]) and v1.get('byteOffset',0)%4==0,f'{m} {k} view padding')
   if m==L:check(new.access[y][:len(old.access[x])]==old.access[x],f'LegsRobe {k} prefix changed')
 R['unchanged']=dict(meshes=37,primitives=prims,allNodes=len(a['nodes']),allMaterials=len(a['materials']),allTextures=len(a['textures']),embeddedImageSHA256={str(i):sha(old.v[i]) for i in sorted(imageviews)},jointNames=[a['nodes'][i]['name'] for i in a['skins'][0]['joints']],inverseBindMatrices=sha(old.access[ibm]),clipAccessorDigests={name:sha(b''.join(old.access[v] for v in sorted(refs))) for name,refs in anim.items()},allNonTargetAccessors=len(stable),nonTargetSHA256=sha(b''.join(old.access[v] for v in sorted(stable))),legsRobePrefixAccessors=6)
 ob,ol,nb,nl=old.read(B),old.read(L),new.read(B),new.read(L)
 R['mesh']={name:q.report() for name,q in [('bootsOriginal',ob),('bootsNew',nb),('legsOriginal',ol),('legsNew',nl)]}
 F=ob.faces();T=nl.faces(len(ol.t));G=nb.faces();c=nl.edges(len(ol.t));d=nb.edges();e=ob.edges();f=ol.edges()
 seam={k for k in e.keys() & f.keys() if e[k]==f[k]==1}
 check(len(seam)==187,'unexpected source seam')
 U=seam-c.keys()-d.keys()
 R['seam']=dict(weightedEdges=len(seam),rehomed=len(seam&c.keys()),remainingInBoots=len(seam&d.keys()),missingInPureRobe=len(U),missingInRobeLegsWithOtherBoots=len(seam-c.keys()),examples=list(sorted(U))[:10],movedFaces=T.total(),missingOrModifiedSourceFaces=(T-F).total(),duplicateMovedFaces=(T&G).total(),untouchedOriginalBootFaces=(F&G).total())
 check(len(nl.t)>len(ol.t) and len(nl.p)>len(ol.p),'no rehomed hem')
 check(not T-F,'hem triangle absent from source or modified vertex bytes/winding')
 check(not T&G,'duplicate hem triangles still in boots')
 check(T+G==F,'original triangle multiset mismatch (lost, duplicated, reoriented or modified triangle)')
 check(Counter(nl.data[len(ol.data):])+Counter(nb.data)==Counter(ob.data),'unreferenced or altered vertex data')
 check(len(T)==2526 and T.total()==2526 and G.total()==1931,'inexact expected split')
 check(len(seam&c.keys())==150 and len(seam&d.keys())==37,'unexpected hem/cuff edge split')
 check(not U,'lost weighted boundary edges across pure robe')
 check(all(R['mesh']['bootsNew']['feetVertices']),'foot joint lost')
 check(nb.faces()!=ob.faces(),'boots unchanged')
 R['seam'].update(triangleMultisetExact=True,vertexMultisetExact=True)
 check(all(new.g['nodes'][x]['skin']==0 for x in [24,34]),'skin missing')
 return R
def main():
 R={'ok':False}
 try:
  verify(*[File(Path(x).read_bytes()) for x in sys.argv[1:3]],R)
  R['ok']=True
 except Exception as e:
  R['error']=f'{type(e).__name__}: {e}'
 raw=json.dumps(R,indent=2)
 if len(sys.argv)>3:Path(sys.argv[3]).write_text(raw+'\n')
 print(raw)
 return int(not R['ok'])
if __name__=='__main__':sys.exit(main())
