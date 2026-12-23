"""Independent spatial component and CPU glTF animation checks. Requires numpy and scipy."""
from validate import File,verify,check
from pathlib import Path
from scipy.spatial.transform import Rotation
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
import numpy as np,json,sys
old,new=[File(Path(path).read_bytes()) for path in sys.argv[1:3]]
verify(old,new,{})
ob,ol,nb,nl=old.read(6),old.read(16),new.read(6),new.read(16)
def separation(eps):
 P=np.asarray(ob.p);T=np.asarray(ob.t)
 Add=cKDTree(P).query_pairs(eps,output_type='ndarray')
 A,B,C=T.T
 x=np.r_[A,B,C,Add[:,0]];y=np.r_[B,C,A,Add[:,1]]
 n,labels=connected_components(coo_matrix((np.ones(x.shape), (x,y)),shape=(len(P),len(P))),directed=False)
 assert n==3
 records=[];hem=set(nl.data[len(ol.p):]);boots=set(nb.data)
 for k in range(n):
  vi=np.where(labels==k)[0];tri=(labels[T[:,0]]==k).sum()
  data={ob.data[i] for i in vi}
  assert data<=hem or data<=boots
  records.append(dict(count=int(tri),vertices=int(len(data)),target='LegsRobe' if data<=hem else 'BootsRobe',bounds=[P[vi].min(axis=0).tolist(),P[vi].max(axis=0).tolist()]))
 return records
out={'components':{str(ep):separation(ep) for ep in (.35,.5,1.,1.25)}}
def ary(file,a):
 return np.asarray(list(file.elem[a].iter_unpack(file.access[a])))
def read(f,m):
 a=f.meshrefs(m)
 pos=ary(f,a['POSITION']);n=len(pos);j=ary(f,a['JOINTS_0']);w=ary(f,a['WEIGHTS_0'])/65535
 return (np.c_[pos,np.ones(n)],j,w)
def skin(m,T):
 pos,j,w=m
 return np.einsum('nijk,nk,ni->nj',T[j,:,:],pos,w)[:,:3]
g=new.g;ibm=ary(new,g['skins'][0]['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
bones=g['skins'][0]['joints']
def gltf_transforms(a):
 values={}
 for c in a['channels']:
  target=c['target'];s=a['samplers'][c['sampler']];key=target['node'],target['path'];v=ary(new,s['output'])
  time=ary(new,s['input'])[:,0]
  if values:assert np.array_equal(time,t)
  t=time
  assert s['interpolation']=='LINEAR'
  values[key]=v
 transforms={}
 def visit(i,world):
  tr=np.tile(np.eye(4),(len(t),1,1))
  tr[:,:3,3]=values[(i,'translation')]
  tr[:,:3,:3]=Rotation.from_quat(values[(i,'rotation')]).as_matrix()*values[(i,'scale')][:,None,:]
  transforms[i]=world@tr
  for k in g['nodes'][i].get('children',[]):visit(k,transforms[i])
 visit(17,np.eye(4))
 return t,np.stack([transforms[i] for i in bones],axis=1)@ibm
# Verify exact continuous seam partition using oriented influences.
seam=set(ob.edges())&set(ol.edges())
hem=seam&set(nl.edges(len(ol.t)));cuff=seam&set(nb.edges())
assert len(hem)==150 and len(cuff)==37 and not hem&cuff
def endpoints(edges):return sorted({pt for e in edges for pt in e})
def pick(m,P):
 d={v:i for i,v in enumerate(m.pt)}
 return np.array([d[pt] for pt in P])
def pt_tri_min(q,tri):
 # Exact closest point to each triangle. Handle outside projection by testing
 # the three closed edges. AABB lower bound culls triangles with no chance.
 low=tri.min(axis=1);high=tri.max(axis=1)
 distances=[]
 for pt in q:
  best=np.sum((tri[:,0]-pt)**2,axis=1).min()
  near=np.sum((np.clip(pt,low,high)-pt)**2,axis=1)<=best+1e-10
  A,B,C=tri[near].transpose(1,0,2)
  dot=lambda x,y:np.sum(x*y,axis=1)
  E=B-A;F=C-A;D=pt-A
  N=np.cross(E,F);S=dot(N,N)
  inside=(S>1e-18)&(dot(np.cross(E,D),N)>=0)&(dot(np.cross(D,F),N)>=0)&(dot(np.cross(C-B,pt-B),N)>=0)
  if inside.any():best=min(best,(dot(D,N)[inside]**2/S[inside]).min())
  for x,y in [(A,B),(B,C),(C,A)]:
   d=y-x;v=x-pt;k=np.clip(-dot(d,v)/np.maximum(dot(d,d),1e-20),0,1)
   best=min(best,np.sum((v+k[:,None]*d)**2,axis=1).min())
  distances.append(float(np.sqrt(best)))
 return distances
oldBoot=read(old,6);newBoot=read(new,6);newLeg=read(new,16)
plate=read(new,4);plateT=np.asarray(new.read(4).t)
plateLeg=read(new,14);plateLegT=np.asarray(new.read(14).t)
plateEdges=set(new.read(4).edges())&set(new.read(14).edges())
plateLegI=pick(new.read(14),endpoints(plateEdges));plateBootI=pick(new.read(4),endpoints(plateEdges))
out.update(plateEdges=len(plateEdges),plateEndpoints=len(plateLegI))

src={d:i for i,d in enumerate(ob.data)}
order=np.array([src[d] for d in nb.data+nl.data[len(ol.data):]])
cp=endpoints(cuff)
legsI=pick(ol,cp);bootsI=pick(nb,cp)
out.update(hemSeamEdges=len(hem),cuffSeamEdges=len(cuff),cuffVertices=len(cp),cuffBounds=[np.min([pt for pt,_ in cp],axis=0).tolist(),np.max([pt for pt,_ in cp],axis=0).tolist()])
out['clips']={}
for a in g['animations']:
 times,T=gltf_transforms(a)
 maxDelta=0.;maxCuffError=0.;samples={};plates={};reverse={};maxPlateError=0.
 for i,(t,tform) in enumerate(zip(times,T)):
  p=skin(oldBoot,tform);h=skin(newLeg,tform);b=skin(newBoot,tform)
  moved=np.vstack((b,h[len(ol.p):]))
  maxDelta=max(maxDelta,float(np.linalg.norm(p[order]-moved,axis=1).max()))
  maxCuffError=max(maxCuffError,float(np.linalg.norm(b[bootsI]-h[legsI],axis=1).max()))
  pl=skin(plateLeg,tform);pb=skin(plate,tform)
  maxPlateError=max(maxPlateError,float(np.linalg.norm(pl[plateLegI]-pb[plateBootI],axis=1).max()))
  if i in {0,len(times)//2,len(times)-1}:
   d=pt_tri_min(pl[plateLegI],b[np.asarray(nb.t)])
   plates[str(i)]={'max':max(d),'median':float(np.median(d)),'min':min(d)}
   d=pt_tri_min(b[bootsI],pl[plateLegT])
   reverse[str(i)]={'max':max(d),'median':float(np.median(d)),'min':min(d)}
   d=pt_tri_min(h[legsI],skin(plate,tform)[plateT])
   samples[str(i)]={'max':max(d),'median':float(np.median(d)),'min':min(d)}
 assert maxDelta<1e-6 and maxCuffError<1e-6 and maxPlateError<1e-6
 out['clips'][a['name']]=dict(keys=len(times),maxDeformedVertexDelta=maxDelta,maxRobeCuffSeparation=maxCuffError,plateBootToRobeLegCuffDistance=samples,maxPlateCuffSeparation=maxPlateError,plateLegCuffToRobeBootSurface=plates,robeBootCuffToPlateLegSurface=reverse)
print(json.dumps(out,indent=2))
