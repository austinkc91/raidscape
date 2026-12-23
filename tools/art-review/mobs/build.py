"""Headless Blender exporter. Base GLBs are the frozen animation and bounds contract."""
import bpy, sys, json, struct, zlib, math, importlib, random
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
here=Path(__file__).resolve().parent
sys.path[:0]=[str(here),str(here.parent/'raidscape/tools/blender')]
pack=struct.pack
def grain(seed):
    # Periodic, multi-octave dyed fibres and mineral mottling.
    rng=random.Random(seed)
    N=128
    layers=[]
    for w,h,a in [(4,4,11),(8,8,10),(16,8,7),(32,16,7),(64,16,8),(128,64,8),(128,128,9)]:
        layers.append((w,h,[[rng.uniform(-a,a) for x in range(w)] for y in range(h)]))
    def pixel(i,j):
        v=225
        for w,h,grid in layers:
            x,y=i*w/N,j*h/N
            l,t=int(x),int(y)
            fx,fy=x-l,y-t
            r=(l+1)%w
            a,b=grid[t],grid[(t+1)%h]
            v+=(1-fy)*(a[l]*(1-fx)+a[r]*fx)+fy*(b[l]*(1-fx)+b[r]*fx)
        return min(255,int(v))
    def chunk(tag,data):
        return pack('>I',len(data))+tag+data+pack('>I',zlib.crc32(tag+data))
    data=b''.join(b'\0'+bytes(pixel(i,j) for i in range(N)) for j in range(N))
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',pack('>IIBBBBB',N,N,8,0,0,0,0))+chunk(b'IDAT',zlib.compress(data,9))+chunk(b'IEND',b'')
def bake(obj,name,ref,fit=True):
    raw=(here/'base'/(ref+'.glb')).read_bytes()
    n=struct.unpack_from('<I',raw,12)[0]
    g=json.loads(raw[20:20+n])
    original=raw[28+n:]
    views=g['bufferViews']
    acc=g['accessors']
    blocks=[original[v['byteOffset']:v['byteOffset']+v['byteLength']] for v in views]
    joints=[g['nodes'][i]['name'] for i in g['skins'][0]['joints']]
    assert g['skins'][0]['inverseBindMatrices']==12
    mesh=obj.data
    mesh.update()
    mesh.calc_loop_triangles()
    coords=[Vector((v.co.x,v.co.z,-v.co.y)) for v in mesh.vertices]
    lo=Vector(list(map(min,zip(*coords))))
    hi=Vector(list(map(max,zip(*coords))))
    target_lo=Vector(list(map(min,zip(acc[0]['min'],acc[6]['min']))))
    target_hi=Vector(list(map(max,zip(acc[0]['max'],acc[6]['max']))))
    scale=Vector([(target_hi[i]-target_lo[i])/(hi[i]-lo[i]) for i in range(3)]) if fit else Vector((1,1,1))
    print(name, 'fit scale',scale,'lo',lo,'hi',hi,flush=True)
    H=hi.y-lo.y
    tree=BVHTree.FromPolygons([v.co for v in mesh.vertices],[p.vertices[:] for p in mesh.polygons])
    ao=[]
    for v in mesh.vertices:
        axis=v.normal
        tangent=axis.orthogonal().normalized()
        side=axis.cross(tangent)
        hits=0
        for i in range(18):
            a=i*2.39996
            r=math.sqrt((i+.5)/18)
            d=axis*math.sqrt(1-r*r)+r*(math.cos(a)*tangent+math.sin(a)*side)
            dist=tree.ray_cast(v.co+axis*(H*.0007),d,H*.10)[3]
            if dist is not None: hits+=1-dist/(H*.10)
        ao.append((1-.65*hits/18)*(.81+.19*(v.co.z-lo.y)/H))
    for m,prim in enumerate(g['meshes'][0]['primitives']):
        p,n,c,j,w,ind,uv=[bytearray() for _ in range(7)]
        unique={}
        positions=[]
        for tri in mesh.loop_triangles:
            if tri.material_index!=m or tri.area<1e-12:continue
            for li in tri.loops:
                loop=mesh.loops[li]
                idx=loop.vertex_index
                vert=mesh.vertices[idx]
                col=mesh.color_attributes.active_color.data[li].color_srgb[:3]
                norm=mesh.corner_normals[li].vector
                key=(idx,tuple(col),tuple(norm))
                if key not in unique:
                    unique[key]=len(unique)
                    pos=coords[idx]
                    loc=target_lo+(pos-lo)*scale if fit else pos
                    positions.append(loc[:])
                    p+=pack('<3f',*loc)
                    nx=Vector((norm.x/scale.x,norm.z/scale.y,-norm.y/scale.z)).normalized()
                    if nx.length<.9: nx=Vector((0,1,0))
                    n+=pack('<3f',*nx)
                    # SculptBuilder writes linear values to a byte loop layer.
                    c+=pack('<4H',*(round(65535*min(1,t*ao[idx]*1.32)) for t in col),65535)
                    influences=sorted([(vg.weight,joints.index(obj.vertex_groups[vg.group].name)) for vg in vert.groups if vg.weight>0],reverse=True)
                    assert 1<=len(influences)<=4
                    influences.extend([(0,0)]*(4-len(influences)))
                    j+=pack('<4B',*(i for _,i in influences))
                    total=sum(t for t,_ in influences)
                    ww=[round(65535*t/total) for t,_ in influences]
                    ww[0]+=65535-sum(ww)
                    w+=pack('<4H',*ww)
                    u=(pos.z+.62*pos.x)/H*3.4
                    v=(pos.y-.43*pos.x)/H*3.4
                    uv+=pack('<2f',u,v)
                ind+=pack('<H',unique[key])
        assert positions
        start=m*6
        assert list(prim['attributes'].values())==list(range(start,start+5)) and prim['indices']==start+5
        for k,block in enumerate([p,n,c,j,w,ind]):
            blocks[start+k]=block
            acc[start+k]['count']=len(unique) if k<5 else len(ind)//2
        acc[start].update(min=list(map(min,zip(*positions))),max=list(map(max,zip(*positions))))
        for k in [2,4]:
            acc[start+k].update(type='VEC4',normalized=True,componentType=5123)
        prim['attributes']['TEXCOORD_0']=len(acc)
        acc.append(dict(bufferView=len(blocks),componentType=5126,count=len(unique),type='VEC2'))
        views.append(dict(buffer=0,target=34962))
        blocks.append(uv)
        print(m,len(unique),'vertices',len(ind)//6,'triangles')
    g['images']=[dict(bufferView=len(blocks),mimeType='image/png',name=name+'_grain')]
    g['textures']=[dict(source=0)]
    views.append(dict(buffer=0))
    blocks.append(grain(name))
    for material in g['materials']:
        material['pbrMetallicRoughness']['baseColorTexture']={'index':0}
    g['asset']['generator']='Raidscape / Blender '+bpy.app.version_string+' / skinned mesh export'
    if not fit:
        for group in ['nodes','meshes','skins']:
            for item in g[group]:
                if 'name' in item:item['name']=item['name'].replace(ref,name)
    binary=bytearray()
    for view,block in zip(views,blocks):
        view.update(byteOffset=len(binary),byteLength=len(block))
        binary+=block
        binary+=b'\0'*(-len(binary)%4)
    g['buffers'][0]['byteLength']=len(binary)
    desc=json.dumps(g,separators=(',',':'),allow_nan=False).encode()
    desc+=b' '*(-len(desc)%4)
    dest=here/'out'/(name+'.glb')
    dest.write_bytes(pack('<4sIII4s',b'glTF',2,28+len(desc)+len(binary),len(desc),b'JSON')+desc+pack('<I4s',len(binary),b'BIN\0')+binary)
if __name__=='__main__':
    module,*names=sys.argv[sys.argv.index('--')+1:]
    builders=importlib.import_module(module)
    for name in names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        arm,obj,label=getattr(builders,'build_'+name)()
        bake(obj,name,name if name.startswith('mob_') else 'mob_bandit',name.startswith('mob_'))
