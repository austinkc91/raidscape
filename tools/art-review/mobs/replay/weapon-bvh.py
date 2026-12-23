"""Headless read-only diagnostic of distal weapon triangles against torso triangles."""
import json, struct, sys
from pathlib import Path
import numpy as np
from mathutils import Quaternion, Vector, Matrix
from mathutils.bvhtree import BVHTree
before,after,out=map(Path,sys.argv[sys.argv.index('--')+1:])
def inspect(root,id):
 raw=(root/'assets/models/enemies'/('mob_'+id+'.glb')).read_bytes()
 n=struct.unpack_from('<I',raw,12)[0];g=json.loads(raw[20:20+n]);nodes=g['nodes'];skin=g['skins'][0]
 def read(i):
  a=g['accessors'][i];v=g['bufferViews'][a['bufferView']];assert not v.get('byteStride')
  d={5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']]
  m={'SCALAR':1,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
  value=np.frombuffer(raw,offset=28+n+v.get('byteOffset',0)+a.get('byteOffset',0),dtype=d,count=m*a['count']).reshape(-1,m)
  return value/65535 if a.get('normalized') else value
 names=np.array([nodes[i]['name'] for i in skin['joints']]);ibm=read(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
 meshes=[]
 for prim in g['meshes'][0]['primitives']:
  p,j,w=[read(prim['attributes'][attribute]) for attribute in ['POSITION','JOINTS_0','WEIGHTS_0']]
  f=read(prim['indices']).reshape(-1,3)
  assert np.allclose(w.sum(1),1)
  dominant=names[j[np.arange(len(j)),np.argmax(w,1)]]
  torso=np.isin(dominant,['Pelvis','Spine','Chest','Neck','Head'])
  distal=(dominant=='ForearmR')&((p[:,0]>.78) if id=='troll' else (p[:,1]>1.65))
  meshes.append((np.column_stack([p,np.ones(len(p))]),j,w,f[np.all(torso[f],1)],f[np.all(distal[f],1)]))
 def sample(clip,t):
  transform=[dict(x) for x in nodes]
  def quat(x):return Quaternion((x[3],x[0],x[1],x[2])).normalized()
  for c in clip['channels']:
   a=clip['samplers'][c['sampler']];times=read(a['input']).ravel();values=read(a['output'])
   k=max(0,int(np.searchsorted(times,t,side='right')-1));key=c['target']['path'];v=values[k]
   if a['interpolation']=='LINEAR' and k+1<len(times):
    f=float(np.clip((t-times[k])/(times[k+1]-times[k]),0,1))
    if key=='rotation':
     q=quat(v).slerp(quat(values[k+1]),f);v=[q.x,q.y,q.z,q.w]
    else:v=values[k]*(1-f)+values[k+1]*f
   transform[c['target']['node']][key]=v
  world={}
  def traverse(i,parent):
   n=transform[i];world[i]=parent@Matrix.LocRotScale(Vector(n.get('translation',[0]*3)),quat(n.get('rotation',[0,0,0,1])),Vector(n.get('scale',[1]*3)))
   for child in n.get('children',[]):traverse(child,world[i])
  for i in g['scenes'][g.get('scene',0)]['nodes']:traverse(i,Matrix.Identity(4))
  mat=np.array([np.array(world[i]) for i in skin['joints']])@ibm
  posed=[];body=[];weap=[];offset=0
  for p,j,w,torso,distal in meshes:
   posed.append(np.einsum('nijk,nk,ni->nj',mat[j],p,w)[:,:3]);body.append(torso.astype(int)+offset);weap.append(distal.astype(int)+offset);offset+=len(p)
  points=np.vstack(posed).tolist()
  def tree(groups):return BVHTree.FromPolygons(points,np.vstack(groups).tolist(),all_triangles=True)
  return len(tree(body).overlap(tree(weap)))
 result={'torsoTriangles':sum(len(x[3]) for x in meshes),'distalTriangles':sum(len(x[4]) for x in meshes)}
 assert result['distalTriangles']>0
 for a in g['animations']:
  if a['name'] not in ['Attack','Slam']:continue
  duration=float(max(np.max(read(t['input'])) for t in a['samplers']))
  t=.05394782823065054 if a['name']=='Attack' else .7560360414058238
  result[a['name']]={'duration':duration,'frameTime':t,'frameOverlapPairs':sample(a,t),'uniformSamples':[sample(a,float(x)) for x in np.linspace(0,duration,25)]}
 return result
r={k:{id:inspect(root,id) for id in ['troll','frost_giant']} for k,root in [('before',before),('after',after)]}
assert r['before']==r['after']
out.write_text(json.dumps(r,indent=2))
print(r)
