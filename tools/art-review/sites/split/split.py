"""Run only against a clean frozen c35bc07 worktree. Stage exactly six paths."""
from pathlib import Path
import struct,json,sys,subprocess
root=Path(sys.argv[1])
P='c35bc07c6bd976507d7c7a7f0c495a771b33ba7e';B='09f7727065c25093682d327d2881f5942d9c3412'
def git(*args):return subprocess.check_output(['git','-C',str(root),*args])
def original(c,rel):return git('show',c+':'+str(rel))
assert git('rev-parse','HEAD','HEAD^').decode().split()==[P,B]
assert not git('status','--porcelain')
folder=Path('assets/models/nature');writes={}
for tail in ('atlas.png','normal.png'):
 shared=folder/('nature_'+tail);dedicated=folder/('oak_pine_'+tail)
 assert not (root/dedicated).exists()
 writes[dedicated]=original(P,shared)
 writes[shared]=original(B,shared)
for name in ['tree_oak.glb','tree_pine.glb']:
 rel=folder/name;b=original(P,rel)
 n=struct.unpack_from('<I',b,12)[0]
 chunk=b[20:20+n]
 for tail in [b'atlas.png',b'normal.png']:
  old=b'nature/nature_'+tail;new=b'nature/oak_pine_'+tail
  assert chunk.count(old)==1
  chunk=chunk.replace(old,new)
 assert len(chunk)==n+4
 writes[rel]=b[:8]+struct.pack('<II',len(b)+4,n+4)+b[16:20]+chunk+b[20+n:]
for rel,data in writes.items():(root/rel).write_bytes(data)
git('add','--',*map(str,writes))
