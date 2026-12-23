#!/usr/bin/env python3
"""Adversarial tests performed in memory only. Never writes a GLB."""
import validate as v
import json,struct,sys
from pathlib import Path
old=v.File(Path(sys.argv[1]).read_bytes());raw=Path(sys.argv[2]).read_bytes();candidate=v.File(raw)
n=struct.unpack_from('<I',raw,12)[0];g=candidate.g
def av(i):return g['accessors'][i]['bufferView']
def bit(view,byte=0,mask=1):
 out=bytearray(raw)
 out[28+n+g['bufferViews'][view].get('byteOffset',0)+byte]^=mask
 return out
def edit(fn):
 d=json.loads(raw[20:20+n]);fn(d)
 j=json.dumps(d,separators=(',',':')).encode();j+=b' '*(-len(j)%4)
 return struct.pack('<4sIII4s',b'glTF',2,len(j)+len(raw)-n,len(j),b'JSON')+j+raw[20+n:]
b=candidate.meshrefs(6);l=candidate.meshrefs(16)
tests={
'identity':lambda:old,
'corrupt GLB length':lambda:v.File(raw[:-1]),
'changed node mount':lambda:v.File(edit(lambda d:d['nodes'][49].update(translation=[0,1,0]))),
'changed material':lambda:v.File(edit(lambda d:d['materials'][24].update(doubleSided=False))),
'changed joint list':lambda:v.File(edit(lambda d:d['skins'][0]['joints'].reverse())),
'changed IBM':lambda:v.File(bit(av(g['skins'][0]['inverseBindMatrices']))),
'changed animation bytes':lambda:v.File(bit(av(g['animations'][0]['samplers'][0]['output']))),
'changed animation target':lambda:v.File(edit(lambda d:d['animations'][0]['channels'][0]['target'].update(node=14))),
'changed embedded texture':lambda:v.File(bit(g['images'][0]['bufferView'],128)),
'changed non-target mesh':lambda:v.File(bit(av(candidate.meshrefs(4)['NORMAL']))),
'changed original legs prefix':lambda:v.File(bit(av(l['TEXCOORD_0']))),
'changed transferred hem vertex':lambda:v.File(bit(av(l['TEXCOORD_0']),2284*8+3)),
'changed remaining boot vertex':lambda:v.File(bit(av(b['TEXCOORD_0']))),
'broken boot joint':lambda:v.File(bit(av(b['JOINTS_0']),1,128)),
'broken boot weight':lambda:v.File(bit(av(b['WEIGHTS_0']))),
'invalid boot index':lambda:v.File(bit(av(b['indices']),1,128)),
'changed boot winding':lambda:v.File(bit(av(b['indices']),0)),
}
report={}
for k,make in tests.items():
 try:v.verify(old,make(),{})
 except ValueError as e:report[k]=str(e)
 else:raise RuntimeError('failed to catch '+k)
print(json.dumps(report,indent=2))
