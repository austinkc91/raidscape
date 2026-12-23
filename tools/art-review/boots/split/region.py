from inspect_robe import *
from scipy.spatial import cKDTree
from collections import Counter
def groups(eps):
 pairs=cKDTree(p).query_pairs(eps,output_type='ndarray')
 x=np.vstack([t[:,[i,(i+1)%3]] for i in range(3)]+[pairs])
 n,c=connected_components(coo_matrix((np.ones(len(x)),x.T),shape=(len(p),len(p))),directed=False)
 return c
if __name__=='__main__':
 for e in [.025,.35,.8,1.25]:
  c=groups(e);print(e,len(np.unique(c)))
  for i,num in Counter(c[t[:,0]]).most_common(6):
   q=p[c==i];print(i,num,q.min(0).round(2),q.max(0).round(2),len(set(map(tuple,q))&set(map(tuple,legs))))
 print('dominant full component')
 c=cc(2)
 for i in [0,18,10,33,27,26,16,20,42]:
  sel=(c==i);print(i,Counter(a['JOINTS_0'][sel,0]))
 print('ranges')
 for i in range(12,18):
  q=p[a['JOINTS_0'][:,0]==i];print(i,len(q),q.min(0),q.max(0))
