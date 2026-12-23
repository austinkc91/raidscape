from source import *
from scipy.sparse.csgraph import connected_components
from scipy.sparse import coo_matrix
a,t=src.arrays(6)
p=a['POSITION'];legs=src.arrays(16)[0]['POSITION']
def cc(eps):
 _,u=np.unique(np.round(p,eps),axis=0,return_inverse=True);u=u.ravel()
 x=u[t];x=x[:,[0,1,2,0]]
 n,c=connected_components(coo_matrix((np.ones(len(t)*3),(x[:,:-1].ravel(),x[:,1:].ravel())),shape=(u.max()+1,)*2),directed=False)
 return c[u]
def show(eps):
 c=cc(eps);q=c[t[:,0]];seam=set(map(tuple,legs))
 for i in sorted(np.unique(q),key=lambda i:-(q==i).sum()):
  sub=p[c==i];num=(q==i).sum()
  if num<8:continue
  print(i,num,np.round(sub.min(0),1),np.round(sub.max(0),1),len(set(map(tuple,sub))&seam))
if __name__=='__main__':show(2)
