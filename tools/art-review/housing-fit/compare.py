from pathlib import Path
import hashlib,json,subprocess
from PIL import Image
import numpy as np
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def get(k):return json.loads(Path(k).read_text())
def git(*args):return subprocess.check_output(['git','-C','../housing-v39',*args]).decode().strip()
v=get('verified.json')
assert git('rev-parse','HEAD')=='6170e2d0f76a12c75ed61a0ba2f480e28916f3bd'
assert git('rev-parse','HEAD^')=='8dca55e0f05683f650aaf30ae11a74cc05d370d4'
assert set(git('diff','--name-only','HEAD^','HEAD').splitlines())==set(v)|{"js/scene3d.js"}
assert not git('status','--porcelain')
for rel,row in v.items():
 assert sha(Path('../housing-v39')/rel)==row.get('new',row)['sha256']
 if 'old' in row:assert sha(Path('../base-v39')/rel)==row['old']['sha256']
khronos=get('khronos.json')
assert len(khronos)==16
for f,r in khronos.items():
 assert r['issues']['numErrors']==0 and r['issues']['numWarnings']==1
 assert [x['code'] for x in r['issues']['messages'] if x['severity']==1]==['MESH_PRIMITIVE_GENERATED_TANGENT_SPACE']
a,b=get('before/setup.json'),get('after/setup.json')
assert a['renderer']==b['renderer'] and a['zoom']==b['zoom']==.7
assert get('before/errors.json')==get('after/errors.json')==[]
assert get('before/positions.json')==get('after/positions.json')
report={}
for id,old in a['models'].items():
 name=id.split('/')[1];new=b['models'][id];rec=v['assets/models/'+id+'.glb']
 assert old['status']==new['status']=='ready'
 assert old['instances']==new['instances'] and len(old['instances'])>0
 assert old['bounds']==new['bounds']
 assert old['tris']==rec['old']['tris'] and new['tris']==rec['new']['tris']
 assert new['maps']=={'map':[1536,1536],'normalMap':[1024,1024],'emissiveMap':[1536,1536]},new['maps']
 before=get('before/'+name+'.json');after=get('after/'+name+'.json')
 checks=['id','drawCount','rendered','grid','mat','camera','proj','sun','environment','hero','zoom']
 for key in checks:assert before[key]==after[key],(name,key,before[key] if key!='grid' else None,after[key] if key!='grid' else None)
 assert before['drawCount'] and before['rendered'] and before['hero']['ok']
 assert len(before['grid'])==41**2
 imgs=[Image.open(folder+'/'+name+'.png').convert('RGB') for folder in ['before','after']]
 assert imgs[0].size==imgs[1].size
 delta=np.abs(np.asarray(imgs[0],dtype='i2')-np.asarray(imgs[1],dtype='i2')).max(axis=2)
 changed=int((delta>4).sum())
 assert changed>500,(name,changed)
 match=report[name]=dict(instances=len(old['instances']),checks=checks,collisionSamples=len(before['grid']),draws=before['drawCount'],hero=before['hero'],rawCanvasSize=imgs[0].size,changedPixelsOver4=changed,baseline=before['perf'],candidate=after['perf'],beforeBounds=before['bounds'][:2],afterBounds=after['bounds'][:2])
 print(name,match['instances'],imgs[0].size,changed,before['perf'],after['perf'],flush=True)
Path('matched.json').write_text(json.dumps(report,indent=2))

sheet=Image.new('RGB',(1688,len(report)*390))
for i,name in enumerate(report):
 for j,d in enumerate(('before','after')):sheet.paste(Image.open(d+'/'+name+'.png'),(844*j,390*i))
sheet.save('pairs.jpg',quality=94,subsampling=0)
