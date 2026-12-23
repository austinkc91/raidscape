import json
from PIL import Image,ImageDraw
def read(d):
 p=json.load(open(d+'/records.json'))
 assert not p['errors']
 r={x['name']:x['value'] for x in p['records']}
 assert r['complete']
 return r
a,b=read('before'),read('after')
sheet=Image.new('RGB',(520,6*220),'#182632');draw=ImageDraw.Draw(sheet)
summary={}
for i,z in enumerate(['1','1.85']):
 for j,p in enumerate(['Idle','Walk','Run']):
  name=f'robe-{p}-{z}';m='mesh:'+name;s='shot:'+name
  for k in ['world','view','projection','zoom','sun','weather','points','palette']:assert a[s][k]==b[s][k]
  for k in ['weights','times','stride','speed','walkPhase']:assert a[m][k]==b[m][k]
  for k in ['actual','gear','mounted','back','weaponPart']:assert a['gear:robe-'+z][k]==b['gear:robe-'+z][k]
  assert a[m]['parts']['HeroGearBoots']==b[m]['parts']['HeroGearBoots']
  assert b[m]['parts']['HeroGearLegsRobe'][0]['triangles']==4476
  assert a[m]['parts']['HeroGearLegsRobe'][0]['triangles']==1950
  assert b['gear:robe-'+z]['actual']['boots']=='rune_boots'
  assert b['gear:robe-'+z]['actual']['legs']=='mystic_robelegs'
  summary[name]=[b[m]['parts'][x][0]['tint'] for x in ['HeroGearBoots','HeroGearLegsRobe']]
  for l,d in enumerate(['before','after']):
   y=(i*3+j)*220
   sheet.paste(Image.open(d+'/'+name+'.png').crop((292,66,552,262)),(l*260,y+24))
   draw.text((l*260+7,y+6),f'{d}    {p}    {z}x',fill='white')
sheet.save('reverse.png');json.dump(summary,open('summary.json','w'),indent=2)
print(summary)
