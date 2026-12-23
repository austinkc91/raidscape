from pathlib import Path
import json
from PIL import Image
def read(d):
 a=json.load(open(d+'/records.json'))
 assert a['errors']==[]
 return {r['name']:r['value'] for r in a['records']}
out={}
for group in ['cliff-section','services-settled','trees-settled']:
 base={"services-settled":"service-base","trees-settled":"tree-base"}.get(group,"baseline")
 b=read(base)
 c=read(group)
 report={}
 assert b['setup']['env']==c['setup']['env']
 assert b['setup']['hub']==c['setup']['hub']
 gallery=Image.new('RGB',(1688,len(c['views'])*390))
 for j,v in enumerate(c['views']):
  name=v['name']
  assert v==next(x for x in b['views'] if x['name']==name),name
  mismatches=[k for k in ['hero','camera','proj','zoom','sun','weather','target','projection','col','ghost','local'] if b[name].get(k)!=c[name].get(k)]
  assert not mismatches,(name,mismatches)
  assert len(b[name]['col'])==441
  assert b[name]['draws']>0 and c[name]['draws']>0
  report[name]={k:[r[name][k] for r in [b,c]] for k in ['asset','draws','instances','projection']}
  print(name,report[name]['draws'],report[name]['instances'])
  for i,d in enumerate([base,group]):gallery.paste(Image.open(d+'/'+name+'.png'),(844*i,390*j))
 out[group]=report
 gallery.save(group+'-pairs.jpg',quality=95,subsampling=0)
json.dump(out,open('matched.json','w'),indent=2)
