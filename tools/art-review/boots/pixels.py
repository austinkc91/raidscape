"""Read-only crop-level comparison of native-resolution canvas pixels."""
from pathlib import Path
import json, math
import numpy as np
from PIL import Image
root=Path('captures')
variants=['before','after']
data={v:{r['name']:r['value'] for r in json.loads((root/v/'records.json').read_bytes())['records']} for v in variants}
report={}
for source in sorted((root/'before').glob('*.png')):
    tag=source.stem
    frames=[]
    for v in variants:
        with Image.open(root/v/source.name) as png:
            assert png.size==(844,390)
            frames.append(np.asarray(png.convert('RGB')))
    boot=data['before']['mesh:'+tag]['parts']['HeroGearBootsRobe'][0]
    left=math.floor(422*(1+boot['ndcMin'][0]))-2
    right=math.ceil(422*(1+boot['ndcMax'][0]))+2
    top=math.floor(195*(1-boot['ndcMax'][1]))-2
    bottom=math.ceil(195*(1-boot['ndcMin'][1]))+2
    mask=np.any(frames[0]!=frames[1],axis=2)
    inside=mask[top:bottom,left:right]
    report[tag]={'bootRectangleXYXYExclusive':[left,top,right,bottom],'changedInBootRectangle':int(inside.sum()),'changedInHeroCrop':int(mask[58:268,301:543].sum()),'changedInFrame':int(mask.sum())}
print(json.dumps(report,indent=2))
