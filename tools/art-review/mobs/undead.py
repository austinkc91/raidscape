"""Hand-authored profiles, surfaces and armor for the three nocturnal enemies.
Use original rest axes (+X forward, +Y left, Z up) and per-ring skin weights.
"""
from rs_monster_pack import SculptBuilder, create_armature, make_biped_bones, make_materials, hex_col
from mathutils import Vector as V
from math import pi, sin, cos
from functools import lru_cache

C = lru_cache(None)(hex_col)
sides = [(-1,'R'), (1,'L')]
def wt(x): return {x:1} if isinstance(x,str) else x

class Forge(SculptBuilder):
    def __init__(self,name,bones):
        self.name='mob_'+name
        self.arm=create_armature('EnemyRig_'+self.name, bones)
        super().__init__([b[0] for b in bones])

    def finish(self,label):
        return self.arm,self.finalize_object(self.name,make_materials(),self.arm),label

    def rings(self,rows,colors,joints,trim=0,smooth=True,cap=True,closed=True):
        verts=[]
        for i,row in enumerate(rows):
            ring=[]
            for p in row:
                v=self.bm.verts.new(p)
                self._assign_weights(v,wt(joints[i] if isinstance(joints,list) else joints))
                ring.append(v)
            verts.append(ring)
        n=len(verts[0])
        def face(vs,i,j):
            col=colors(i,j) if callable(colors) else colors[i] if isinstance(colors,list) else colors
            f=self.bm.faces.new(vs)
            f.material_index=trim
            f.smooth=smooth
            for l in f.loops: l[self.color_layer]=C(col)
        for i,(a,b) in enumerate(zip(verts,verts[1:])):
            for j in range(n if closed else n-1):
                k=(j+1)%n
                face([a[j],a[k],b[k],b[j]],i,j)
        if cap:
            face(verts[0][::-1],0,0)
            face(verts[-1],len(verts)-2,0)

    def tube(self,j,col,points,radii,n=6,t=0):
        self.add_tube(points,radii if isinstance(radii,list) else [radii]*len(points),
                      n,C(col),[wt(w) for w in j] if isinstance(j,list) else wt(j),mat_idx=t)

    def loft(self,j,col,profile,n=10,t=0,s=True,fn=None):
        rows=[]
        for i,(x,y,z,d,w) in enumerate(profile):
            row=[]
            for k in range(n):
                a=k*2*pi/n
                p=(x+d*cos(a),y+w*sin(a),z)
                row.append(fn(i,a,*p) if fn else p)
            rows.append(row)
        self.rings(rows,col,j,t,s)

    def gem(self,j,p,d,w,h,col,n=6):
        x,y,z=p
        self.loft(j,col,[(x,y,z-h,d*.16,w*.16),(x,y,z,d,w),(x,y,z+h,d*.16,w*.16)],n,1,False)

iron='434957'; edge='a4b0c0'; black='191822'; brass='bf8e54'; gilt='f6cf86'
rust='78482f'; red='a72935'; leather='4c2e29'; bone='d0b68b'; ivory='f6e6c4'
h='Head'; c='Chest'; p='Pelvis'; sp='Spine'

def sword(b,kn):
    j='ForearmR'
    y=-.34 if kn else -.265
    grip=V((.24,y,.775) if kn else (.205,y,.685))
    u=V((.77,0,.64)); v=V((-.64,0,.77)); w=V((0,1,0))
    length=1.31 if kn else .9
    scale=1 if kn else .79
    def point(t,r=0,z=0):
        return grip+u*t+v*r*scale+w*z*scale
    b.tube(j,leather,[point(-.17),point(.16)],.024,7)
    b.gem(j,point(-.165),.048,.04,.05,brass)
    b.tube(j,brass if kn else rust,[point(t,r) for t,r in [(.206,-.19),(.128,-.145),(.11,0),(.128,.145),(.206,.19)]],
           [.004,.023,.034,.023,.004],6,1)
    b.gem(j,point(.124,0,-.026),.05,.02,.067,brass)
    b.gem(j,point(.124,0,-.044),.029,.015,.045,red if kn else rust)
    profile=[(.13,.079),(.2,.077),(.27,.052),(.32,.064),(.78*length,.043),(.88*length,.037),(length,.001)]
    outline=[(-1,0),(-.68,-.014),(-.17,-.019),(0,-.014),(.17,-.019),(.68,-.014),(1,0),(.68,.014),(0,.019),(-.68,.014)]
    tones=['e1e7ed','7b8c9f',iron,iron,edge,'dee7ef',edge,iron,'798191',edge]
    b.rings([[point(t,k*r,z*(.05 if t==length else 1)) for k,z in outline] for t,r in profile],
            lambda i,k:tones[k],j,1,False)
    if kn:
        b.tube(j,red,[point(.14,0,-.019),point(.48,0,-.018),point(.7,0,-.018)],[.008,.005,.001],4,1)

def shield(b,kn):
    j='ForearmL'
    origin=V((.28,.31,.924) if kn else (.234,.239,.8))
    out=V((.75,.66,0)); side=V((-.66,.75,0)); up=V((0,0,1))
    def pt(u,v,z=0):
        return origin+side*(u*(.249 if kn else .21))+up*(v*(.41 if kn else .31))+out*(z+.06*(1-u*u))
    shape=[(0,1),(.55,.76),(1,.86),(.9,.25),(.79,-.21),(.49,-.6),(0,-1),(-.49,-.6),(-.79,-.21),(-.9,.25),(-1,.86),(-.55,.76)] if kn else [(sin(k*pi/8),cos(k*pi/8)) for k in range(16)]
    rows=[ [pt(u*r,v*r,z) for u,v in shape] for r,z in [(.97,-.038),(1,-.025),(1,.01),(.93,.022),(.84,.021),(.81,.007),(.12,.026)]]
    b.rings(rows,lambda i,k:[leather,iron,edge,brass if kn else '666978',rust,('363746' if k%2 else '262a39') if kn else ('683d2c' if k%2 else '8b513b')][i],j,1,False)
    for u,v in shape[::2]:
        b.gem(j,pt(.89*u,.89*v,.023),.01,.01,.012,gilt,4)
    x,y,z=(.235,.344,.773) if kn else (.201,.266,.681)
    b.tube(j,leather,[pt(0,-.63,-.025),(x,y,z-.087),(x,y,z+.15),pt(0,.42,-.025)],.023)
    for sign in [-1,1]:
        b.tube(j,iron,[pt(sign*.64,.2,-.017),pt(0,.2,-.071)],[.021,.034],5,1)
    if kn:
        for q in [-1,1]:
            b.tube(j,brass,[pt(q*u,v,.028) for u,v in [(0,-.41),(.28,.23),(.66,.58),(.48,.19),(.2,.01)]],[.003,.027,.003,.014,.008],5,1)
        b.gem(j,pt(0,.17,.035),.04,.044,.122,red)
        b.tube(j,edge,[pt(0,-.87,.025),pt(0,-.23,.04),pt(0,.83,.02)],[.002,.018,.003],5,1)
    else:
        b.tube(j,iron,[pt(0,0,.01),pt(0,0,.042),pt(0,0,.083)],[.098,.079,.035],10,1)
        b.gem(j,pt(0,0,.084),.033,.034,.04,brass)

def fist(b,kn,q,side):
    j='Forearm'+side
    x,y,z=(.235,q*.344,.773) if kn else (.201,q*.266,.681)
    col=iron if kn else bone
    b.loft(j,leather if kn else 'a48a69',[(x,y,z-.048,.04,.03),(x,y,z,.069,.041),(x-.031,y,z+.058,.051,.033)],7)
    for k in range(4):
        t=z-.036+k*.026
        b.tube(j,col,[(x-.028,y+q*.031,t+.018),(x+.032,y+q*.047,t+.006),(x+.068,y+q*.01,t),(x+.05,y-q*.016,t)],[.011,.018,.015,.009],5)
    b.tube(j,col,[(x-.026,y-q*.021,z+.049),(x+.019,y-q*.047,z+.038),(x+.044,y-q*.033,z+.011)],[.02,.016,.012],5)

def build_mob_dark_knight():
    b=Forge('dark_knight',make_biped_bones(2.02,.33,.15,.03))
    # Cape with directional folds and torn tapered hem.
    rows=[]
    for i,(x,w,z) in enumerate([(-.05,.27,1.645),(-.183,.30,1.45),(-.237,.287,1.15),(-.374,.31,.88),(-.54,.345,.53),(-.656,.387,.33),(-.665,.392,.30)]):
        row=[]
        for k in range(23):
            t=k/11-1
            ripple=sin(t*19+i*.4)*(.022+.004*i)+sin(7*t+i*.41)*.032
            rag=(.16*abs(t)+.06*sin(k*23)+.055*cos(4*k)) if i>3 else 0
            row.append((x+ripple+.065*t*t,t*w,z+rag*(.32 if i==4 else 1)))
        rows.append(row)
    b.rings(rows,lambda i,k: 'cf7552' if i==5 or k in (0,21) else ['751b2c','932433','5b1627','671828'][k%4],
            [c,c,sp,p,p,p,p],0,True,False,False)
    # Rounded mail, blackened ridged cuirass and sliding faulds.
    b.loft([p,p,sp,c,c,'Neck'],black,[(0,0,.845,.164,.213),(0,0,1.04,.166,.212),(.01,0,1.26,.165,.195),(.04,0,1.49,.185,.292),(.04,0,1.61,.149,.243),(.04,0,1.735,.12,.129)],12)
    def ridge(i,a,x,y,z):
        return (x+.041*max(0,cos(a))**18,y,z-(.1 if i<2 else .015)*max(0,cos(a))**4)
    b.loft([sp,sp,c,c,c,c],lambda i,k: brass if i==0 else ['383d4d','556072','333748','262933'][k%4],
        [(.02,0,1.297,.18,.225),(.02,0,1.32,.183,.23),(.04,0,1.46,.205,.302),(.046,0,1.57,.196,.29),(.041,0,1.634,.157,.257),(.048,0,1.664,.135,.15)],16,1,False,ridge)
    for z,x,r in [(1.035,.175,.237),(1.135,.18,.222),(1.231,.19,.23)]:
        b.loft(sp if z>1.1 else p,[edge,iron,'292d3b'],[(.01,0,z,x,r),(.01,0,z+.014,x,r),(.01,0,z+.062,x-.008,r-.01),(.01,0,z+.12,x-.026,r-.024)],12,1,False,ridge)
    b.loft(p,[brass,leather,brass],[(0,0,.934,.203,.248),(0,0,.948,.208,.246),(0,0,1.014,.2,.239),(0,0,1.028,.197,.236)],14)
    b.gem(p,(.216,0,.977),.033,.068,.081,brass)
    b.gem(p,(.249,0,.977),.015,.038,.055,red)
    b.loft('Neck',[brass,iron,edge],[(.048,0,1.594,.198,.214),(.048,0,1.61,.2,.213),(.043,0,1.685,.153,.16),(.04,0,1.709,.156,.166)],14,1)
    # Sallet and fluted face guard.
    b.loft(h,['252533','303340','12111a','12111a','3b404e','575a67','272a3a'],
           [(.064,0,1.68,.117,.104),(.072,0,1.758,.138,.122),(.076,0,1.835,.148,.139),(.07,0,1.897,.148,.139),(.053,0,1.919,.158,.143),(.041,0,1.996,.15,.14),(.03,0,2.055,.099,.097),(.024,0,2.081,.036,.038)],16,1)
    def visor(i,a,x,y,z):
        front=max(0,cos(a))
        return x+.046*front**16,y,z-(.042 if i<2 else .02)*front**6
    b.loft(h,['242634','434857','8d7659'],[(.082,0,1.723,.124,.114),(.076,0,1.8,.144,.139),(.068,0,1.855,.16,.152),(.068,0,1.866,.16,.15)],16,1,False,visor)
    b.loft(h,[brass,'333743','555964'],[(.055,0,1.922,.18,.155),(.055,0,1.939,.18,.156),(.043,0,1.981,.161,.149),(.035,0,2.005,.15,.138)],16,1,False,visor)
    b.tube(h,brass,[(.263,0,1.855),(.277,0,1.927),(.212,0,2.003),(.09,0,2.069),(-.05,0,2.069)],[.008,.025,.021,.015,.007],5,1)
    b.gem(c,(.291,0,1.483),.021,.056,.109,brass)
    b.gem(c,(.309,0,1.483),.02,.039,.079,'d6312a')
    for q,s in sides:
        b.tube(h,'ff4528',[(.236,q*.009,1.866),(.217,q*.058,1.88),(.165,q*.111,1.899)],[.004,.016,.003],5,1)
        for k in range(3):
            y=.031+.026*k
            b.tube(h,black,[(.222-.016*k,q*y,1.765),(.243-.012*k,q*y,1.824)],.006,4)
        b.tube(h,'33242b',[(.04,q*.12,1.949),(.041,q*.202,1.975),(.023,q*.259,2.042),(-.001,q*.271,2.145),(.02,q*.239,2.222),(.054,q*.19,2.286)],[.065,.059,.044,.034,.016,.001],9,1)
        b.tube(h,brass,[(.04,q*.137,1.95),(.04,q*.179,1.964)],[.075,.066],9,1)
        b.tube(h,brass,[(.027,q*.246,2.026),(.021,q*.256,2.046)],[.05,.046],8,1)
        b.tube(c,brass,[(.283,q*.014,1.519),(.23,q*.141,1.544),(.161,q*.23,1.592),(.117,q*.264,1.635)],[.012,.018,.013,.002],5,1)
        u='UpperArm'+s; f='Forearm'+s; sh='Shoulder'+s
        b.tube([u,u,{u:.5,f:.5},f,f],black,[(.043,q*.329,1.56),(.059,q*.351,1.34),(.069,q*.371,1.141),(.174,q*.362,.922),(.228,q*.344,.793)],[.088,.078,.065,.053,.046],8)
        for i in range(3):
            a=1.32+i*.091; r=.118+i*.032
            b.loft(sh if i else u,[brass if i==2 else edge,'363948','525865'],
                [(.047,q*.34,a,r,r*.84),(.047,q*.34,a+.019,r,r*.84),(.036,q*.329,a+.089,r*.84,r*.76),(.022,q*.31,a+.16,r*.58,r*.5)],10,1,False)
        for k in range(2):
            b.tube(sh,brass if k==0 else iron,[(.06-.12*k,q*.364,1.619),(.053-.12*k,q*.432,1.7),(.005-.136*k,q*.477,1.83-.061*k)],[.05,.031,.002],6,1)
        b.gem(u,(.076,q*.39,1.166),.107,.092,.117,iron)
        b.tube(f,'52586a',[(.093,q*.365,1.134),(.11,q*.366,1.039),(.201,q*.351,.857)],[.083,.101,.061],9,1)
        b.tube(f,brass,[(.104,q*.366,1.069),(.112,q*.366,1.046)],[.101,.106],9,1)
        b.tube(f,edge,[(.195,q*.351,.891),(.207,q*.351,.856)],[.072,.075],8,1)
        fist(b,True,q,s)
        thigh='Thigh'+s; shin='Shin'+s
        b.tube([thigh,thigh,{thigh:.5,shin:.5},shin,shin],black,[(0,q*.146,.977),(.025,q*.153,.719),(.04,q*.16,.508),(.022,q*.16,.355),(.01,q*.16,.061)],[.108,.086,.075,.066,.059],9)
        for k in range(3):
            z=.65+k*.101
            b.loft(thigh,[brass if k==0 else edge,iron],[(.02,q*.154,z,.155,.132),(.02,q*.154,z+.019,.156,.13),(.013,q*.145,z+.16,.133,.121)],9,1,False)
        b.tube(shin,edge,[(.105,q*.16,.113),(.124,q*.16,.325),(.146,q*.16,.441)],[.004,.013,.019],5,1)
        b.gem(shin,(.089,q*.16,.513),.111,.109,.133,'595d69')
        b.gem(shin,(.178,q*.16,.514),.026,.055,.084,brass)
        b.loft(shin,[iron,'3c4050','505465',brass],[(.016,q*.16,.087,.085,.074),(.01,q*.16,.188,.086,.073),(.009,q*.16,.355,.109,.088),(.026,q*.16,.437,.115,.091),(.029,q*.16,.452,.122,.095)],10,1,False)
        b.loft(shin,[black,iron,'666b78'],[(.081,q*.16,0,.174,.095),(.081,q*.16,.037,.176,.095),(.071,q*.16,.082,.153,.094),(.017,q*.16,.151,.082,.078)],10,1,False)
        for k in range(2):
            b.tube(shin,edge,[(.167-k*.057,q*.235,.063),(.175-k*.057,q*.16,.093+.021*k),(.167-k*.057,q*.085,.063)],.009,5,1)
    sword(b,True); shield(b,True)
    return b.finish('Dark Knight')

def build_mob_skeleton():
    b=Forge('skeleton',make_biped_bones(1.74,.25,.12,.03))
    # Vault, tapering maxilla and recessed orbits beneath jutting brows.
    b.loft(h,['a17f5b',bone,'b99c73',bone,'ead5b1',ivory,'e1cfaa'],
        [(.123,0,1.492,.054,.051),(.116,0,1.532,.066,.065),(.068,0,1.554,.094,.087),(.056,0,1.582,.10,.095),(.055,0,1.622,.112,.109),(.05,0,1.669,.109,.103),(.047,0,1.703,.078,.082),(.042,0,1.722,.035,.039)],16)
    b.loft(h,['a6845f',bone,'33252a'],[(.134,0,1.434,.038,.04),(.126,0,1.445,.056,.055),(.117,0,1.462,.064,.064),(.125,0,1.5,.05,.05)],10)
    b.gem(h,(.18,0,1.537),.011,.019,.034,'302329')
    for q,s in sides:
        b.tube(h,bone,[(.076,q*.076,1.54),(.075,q*.066,1.479),(.119,q*.049,1.453),(.162,q*.024,1.451)],[.018,.022,.018,.014])
        socket=[(.163,.015,1.575),(.167,.025,1.555),(.15,.057,1.55),(.126,.085,1.568),(.128,.083,1.601),(.151,.065,1.619),(.174,.026,1.606),(.177,.012,1.597)]
        center=V((.164,q*.048,1.583))
        orbit=[V((x,q*y,z)) for x,y,z in socket]
        b.rings([[center.lerp(v,r)+V((d,0,0)) for v in orbit] for r,d in [(1.25,-.013),(1.13,.009),(.93,.01),(.75,.002),(.12,.002)]],
                [bone,ivory,'6b4d39','1e1620'],h)
        b.gem(h,(.17,q*.045,1.582),.012,.012,.016,'64d6e1')
        b.gem(h,(.181,q*.045,1.583),.004,.007,.009,'eaffff')
        b.tube(h,ivory,[(.18,q*.003,1.607),(.17,q*.039,1.619),(.139,q*.074,1.629),(.084,q*.101,1.624)],[.009,.018,.017,.004])
        b.tube(h,bone,[(.174,q*.027,1.544),(.139,q*.079,1.549),(.105,q*.093,1.552),(.038,q*.089,1.571)],[.008,.018,.014,.008])
        for k in range(4):
            y=.007+k*.014
            x=.18-.002*k*k
            b.tube(h,ivory,[(x,q*y,1.506),(x+.001,q*y,1.482+.003*sin(k*4+q))],[.009,.006],5)
            if k!=2 or q<0:
                b.tube(h,'ead2a4',[(x,q*y,1.456),(x+.001,q*y,1.477)],[.009,.005],5)
    b.tube(h,'877250',[(.037,0,1.722),(.084,-.031,1.715),(.109,-.016,1.698),(.141,-.038,1.675),(.151,-.027,1.658)],[.001,.003,.002,.003,.001],4)
    # Vertebrae, breastbone and rib arcs. Lower floating ribs terminate short.
    b.tube([p,p,sp,sp,c,'Neck',h],'9d805c',
        [(0,0,.811),(-.056,0,.932),(-.057,0,1.064),(-.079,0,1.221),(-.045,0,1.336),(.031,0,1.441),(.047,0,1.559)],
        [.043,.032,.027,.028,.03,.029,.04],7)
    for k in range(13):
        z=.897+k*.045
        x=-.057+.073*max(0,(z-1.31)/.115)-.024*sin(9*(z-.962))
        j=p if k<2 else sp if k<7 else c if k<11 else 'Neck'
        b.loft(j,[bone,'ead5b0'],[(x,0,z,.033,.036),(x-.004,0,z+.021,.044,.046),(x,0,z+.034,.034,.04)],6)
    b.tube([sp,c,c,c],ivory,[(.147,0,1.086),(.165,0,1.191),(.15,0,1.288),(.138,0,1.35)],[.012,.023,.026,.035],6)
    for q,s in sides:
        for k in range(7):
            z=1.025+.047*k
            w=.188-.007*(k-3)**2
            pts=[(-.066,q*.012,z+.032),(-.091,q*w*.53,z+.041),(-.046,q*w*.93,z+.017),(.038,q*w,z-.029),(.106,q*w*.8,z-.057),(.146,q*w*.48,z-.044),(.155,q*.009,z-.013)]
            r=[.014,.016,.017,.015,.014,.013,.012]
            count=4+k if k<3 else 7
            if k<3:r[count-1]=.004
            if k==6:pts[-1]=(.139,q*.008,z-.021)
            b.tube({sp:max(0,1-k*.23),c:min(1,k*.23)},bone,pts[:count],r[:count],6)
        shoulder='Shoulder'+s
        b.tube(shoulder,ivory,[(.136,q*.01,1.333),(.117,q*.069,1.345),(.081,q*.138,1.351),(.066,q*.203,1.329),(.03,q*.245,1.341)],[.026,.015,.016,.023,.029])
        b.tube(c,bone,[(-.067,q*.103,1.219),(-.063,q*.144,1.309),(.015,q*.222,1.339)],[.013,.044,.024],6)
        u='UpperArm'+s; f='Forearm'+s
        b.tube([shoulder,u,u,u,u,{u:.55,f:.45}],bone,[(.039,q*.24,1.344),(.034,q*.263,1.29),(.018,q*.268,1.2),(.028,q*.283,1.081),(.053,q*.286,1.011),(.062,q*.28,.986)],[.046,.035,.023,.02,.041,.031],8)
        for k in [-1,1]:
            b.tube(f,ivory if k==1 else bone,[(.062+.019*k,q*.284,1.001),(.094+.026*k,q*.293,.926),(.143+.019*k,q*(.269-.013*k),.789),(.181+.011*k,q*(.265-.012*k),.717)],[.023,.014,.012,.02],6)
        for k in range(2 if q==1 else 1):
            a=1.267+.056*k
            b.loft(shoulder,[brass if k else '989180','75513e','614637'],[(.013,q*.25,a,.11,.098),(.013,q*.25,a+.017,.112,.101),(.021,q*.234,a+.074,.101,.089),(.033,q*.21,a+.107,.064,.049)],10,1,False)
        for k in range(3):
            b.gem(shoulder,(.11-.023*k,q*(.208+.052*k),1.314+.056*(q>0)),.012,.011,.013,brass,4)
        b.tube(f,rust,[(.137,q*.277,.835),(.171,q*.266,.747)],[.052,.043],8)
        b.tube(f,brass,[(.139,q*.277,.834),(.145,q*.275,.819)],[.054,.054],8,1)
        fist(b,False,q,s)
        # Ilium, femur, kneecap, tapered greaves, segmented foot.
        thigh='Thigh'+s; shin='Shin'+s
        b.tube(p,bone,[(.031,q*.015,.803),(.008,q*.12,.794),(-.029,q*.145,.869),(-.069,q*.109,.92)],[.027,.032,.054,.039],7)
        b.tube(thigh,ivory,[(.012,q*.122,.815),(.001,q*.138,.758),(-.007,q*.128,.593),(.021,q*.124,.471),(.023,q*.129,.441)],[.049,.029,.025,.043,.042],7)
        b.tube(shin,bone,[(.024,q*.13,.45),(.012,q*.125,.346),(.008,q*.13,.113),(.014,q*.131,.048)],[.042,.026,.023,.036],7)
        b.gem(shin,(.067,q*.13,.443),.025,.035,.047,bone)
        b.loft(shin,[brass,'5f4a41','816253',iron,brass],[(.016,q*.13,.086,.046,.043),(.017,q*.13,.099,.051,.044),(.017,q*.13,.173,.049,.049),(.012,q*.13,.307,.067,.054),(.021,q*.13,.375,.066,.057),(.023,q*.13,.39,.074,.063)],9,1,False)
        b.tube(shin,edge,[(.064,q*.13,.12),(.082,q*.13,.31),(.096,q*.13,.393)],[.004,.009,.012],5,1)
        for k in range(-2,3):
            b.tube(shin,bone,[(.011,q*.13+k*.007,.051),(.084,q*.135+k*.021,.032),(.11,q*.135+k*.021,.018),(.153-.008*abs(k),q*.135+k*.022,.012)],[.016,.013,.009,.012],5)
    # Belt and decayed surcoat with broken hems.
    b.loft(p,[leather,'583d32',leather],[(0,0,.802,.124,.181),(0,0,.818,.126,.188),(0,0,.873,.114,.194),(0,0,.886,.114,.187)],14)
    b.gem(p,(.124,0,.842),.023,.062,.057,brass)
    b.gem(p,(.147,0,.842),.008,.04,.03,iron)
    for k in range(10):
        angle=k*pi/5
        end=.476+.122*sin(k*7.6)
        rows=[]
        for r,w,z in [(.122,.19,.831),(.136,.213,.73),(.141,.24,end+.025),(.143,.242,end)]:
            rows.append([(r*cos(angle+.158*m),w*sin(angle+.158*m),z+(.058*sin(7*m+k) if z<.7 else 0)) for m in range(-2,3)])
        b.rings(rows,['532736' if k%2 else '58313a','672e37' if k%2 else '784141','b18b61'],p,0,True,False,False)
    sword(b,False);shield(b,False)
    return b.finish('Crypt Skeleton')

def build_mob_wraith():
    bones = [
        ('Root',      None,       (0, 0, 0),            (0, 0, 0.50)),
        ('Pelvis',    'Root',     (0, 0, 0.85),         (0, 0, 1.15)),
        ('Spine',     'Pelvis',   (0, 0, 1.15),         (0.04, 0, 1.42)),
        ('Chest',     'Spine',    (0.04, 0, 1.42),      (0.06, 0, 1.62)),
        ('Head',      'Chest',    (0.06, 0, 1.62),      (0.08, 0, 1.94)),
        ('CloakL',    'Pelvis',   (0, 0.18, 0.88),      (-0.08, 0.26, 0.18)),
        ('CloakR',    'Pelvis',   (0, -0.18, 0.88),     (-0.08, -0.26, 0.18)),
        ('CloakBack', 'Pelvis',   (-0.14, 0, 0.90),     (-0.30, 0, 0.16)),
        ('ShoulderL', 'Chest',    (0.04, 0.14, 1.54),   (0.04, 0.28, 1.54)),
        ('UpperArmL', 'ShoulderL',(0.04, 0.28, 1.54),   (0.10, 0.34, 1.24)),
        ('ForearmL',  'UpperArmL',(0.10, 0.34, 1.24),   (0.28, 0.30, 1.06)),
        ('ShoulderR', 'Chest',    (0.04, -0.14, 1.54),  (0.04, -0.28, 1.54)),
        ('UpperArmR', 'ShoulderR',(0.04, -0.28, 1.54),  (0.10, -0.34, 1.24)),
        ('ForearmR',  'UpperArmR',(0.10, -0.34, 1.24),  (0.28, -0.30, 1.06)),
    ]
    b=Forge('wraith',bones)
    void='0a0813'; dusk='292239'; violet='594573'; dusk2='39314d'; ash='9788a7'; ghost='b59fea'; glow='d4f8ff'
    # Ogee-shaped hollow hood with an inner shroud, bound edge and inlaid mask.
    arc=[(0,1),(.28,.84),(.61,.67),(.84,.43),(.95,.09),(.91,-.35),(.88,-.73),(.65,-.91),(.27,-1)]
    profile=arc+[(0,-1.04)]+[(-x,y) for x,y in reversed(arc[1:])]
    rows=[]
    for x,w,hgt,z in [(-.225,.007,.006,1.765),(-.167,.056,.060,1.838),(-.08,.115,.127,1.804),(.023,.168,.176,1.759),(.12,.172,.178,1.743),(.206,.153,.191,1.736),(.213,.148,.187,1.736),(.219,.13,.171,1.736),(.196,.123,.164,1.736),(.087,.069,.088,1.721)]:
        rows.append([(x+.039*v**3-.022*u*u,w*u,z+v*hgt) for u,v in profile])
    b.rings(rows,lambda i,k: [dusk2,dusk2,dusk2,violet if k in (0,3,5,12,14,17) else '47365c',dusk2,ash,'72628b',dusk,void][i],h)
    b.gem(h,(.251,0,1.909),.012,.027,.031,'9a7eb3')
    b.gem(h,(.265,0,1.908),.005,.011,.021,glow)
    for q,s in sides:
        b.tube(h,ghost,[(.164,.012*q,1.756),(.172,.042*q,1.763),(.154,.094*q,1.795)],[.003,.018,.002],6,1)
        b.tube(h,glow,[(.169,.043*q,1.743),(.174,.046*q,1.764),(.17,.042*q,1.788)],[.002,.016,.002],5,1)
        b.tube(h,'8b82a3',[(.163,.105*q,1.781),(.159,.083*q,1.709),(.161,.04*q,1.682),(.172,.018*q,1.625)],[.002,.017,.014,.001],5,1)
        b.tube(h,'aba0bc',[(.158,.032*q,1.725),(.17,.015*q,1.695),(.173,.012*q,1.66)],[.002,.009,.002],4,1)

    # Underrobe and multiple independent hems attached to three cloak joints.
    def folds(i,a,x,y,z):
        f=1+.083*sin(8*a+i*.47)+.04*cos(13*a-i*.4)
        return x*f,y*f,z+.071*sin(5*a)*max(0,1-.35*i)
    b.loft(['CloakBack',{'Pelvis':.54,'CloakBack':.46},p,p,sp,sp,c,c],
           ['826e9f',violet,dusk,dusk2,dusk,dusk2,dusk],
           [(-.178,0,.214,.081,.117),(-.104,0,.403,.193,.2),(-.041,0,.76,.152,.19),(0,0,.95,.131,.156),(.009,0,1.162,.128,.15),(.021,0,1.333,.163,.229),(.044,0,1.487,.164,.273),(.04,0,1.571,.12,.199)],24,0,True,folds)
    for k in range(19):
        a=k*pi*2/19
        joint='CloakBack' if cos(a)<-.42 else 'CloakL' if sin(a)>0 else 'CloakR'
        low=.25+.145*cos(4.1*k)+.069*sin(3.21*k)
        if k==0:low=.004
        layer=k%2
        rows=[]
        for i,(z,x,r,w) in enumerate([(1.107,.013,.153,.183),(.964,0,.166,.205),(.739,-.045,.196,.241),(.54,-.091,.226,.281),(.417,-.145,.239,.313),(.292,-.184,.198,.33),(.187,-.233,.173,.295),(.139,-.27,.149,.27)]):
            row=[]
            for m in range(-2,3):
                phase=a+.118*m*(1 if i<5 else (7.08-i)*.47)+.162*sin(i*.93+a*3)
                f=1+.094*layer+.072*cos(1.83*m+i*.45)
                posz=z if i<4 else .492+(.5-.5*cos((i-3)*pi/4))*(low-.492)+.008*m
                posx=x+r*cos(phase)*f+sin(7*a+i)*.028
                posy=w*sin(phase)*f
                row.append((posx,posy,posz))
            rows.append(row)
        b.rings(rows,lambda i,m: ([dusk2,dusk2,dusk2,violet,'715889','9c79c6',ghost] if layer else [dusk,dusk,dusk,dusk2,'473859','675289','9380bd'])[i] if m else ['534664','433659','66507a','846398','9e81b6','b799d5','cab1e6'][i],
                [sp,p,p,{p:.65,joint:.35},{p:.25,joint:.75},joint,joint,joint],0,True,False,False)
    b.loft(sp,[ash,dusk,violet,'b5a2b4'],[(.006,0,1.014,.159,.193),(.006,0,1.032,.163,.194),(.012,0,1.084,.172,.192),(.013,0,1.112,.164,.197),(.012,0,1.124,.166,.195)],16,1)
    b.gem(sp,(.185,0,1.066),.021,.058,.071,ash)
    b.gem(sp,(.203,0,1.066),.02,.039,.049,ghost)
    # Cowl flares over layers of pointed, ribbed mantle.
    for k in range(3):
        z=1.381+k*.076
        def mantle(i,a,x,y,z):
            return (x+.011*sin(9*a+i),y,z-(.223-.052*k)*max(0,cos(a))**5+.024*cos(6*a+i))
        b.loft(c,['c4a98c' if k!=1 else '655187',dusk2 if k!=1 else violet,dusk],[(.031,0,z,.223,.354),(.031,0,z+.023,.226,.354),(.034,0,z+.09,.191,.315),(.039,0,z+.161,.146,.164)],24,0,True,mantle)
    b.gem(c,(.265,0,1.425),.043,.078,.123,ash)
    b.gem(c,(.286,0,1.437),.033,.066,.101,dusk)
    b.gem(c,(.31,0,1.452),.024,.036,.068,ghost)
    b.gem(c,(.327,0,1.453),.014,.02,.045,glow)
    for q,s in sides:
        sh='Shoulder'+s; u='UpperArm'+s; f='Forearm'+s
        for k in range(3):
            b.tube(c,ash,[(.243,q*.04,1.35-k*.053),(.211,q*.168,1.42-k*.046),(.149,q*.235,1.479-k*.033),(.044,q*.31,1.545)],[.013,.018,.019,.004],5,1)
        # Caught and torn sleeves.
        b.tube([sh,u,u,{u:.45,f:.55},f,f],dusk2,[(.04,.276*q,1.531),(.061,.294*q,1.428),(.075,q*.306,1.31),(.102,q*.319,1.249),(.146,q*.325,1.203),(.226,q*.306,1.118)],[.099,.093,.073,.083,.069,.048],9)
        for k in range(4):
            sx=.125-k*.064
            b.tube(sh,ash if k==1 else '544565',[(sx*.6,q*.216,1.597),(sx,q*.307,1.532),(sx-.014,q*.372,1.478),(sx-.036,q*.375,1.311+.037*k)],[.034,.057,.038,.001],5,1)
        for k in range(4):
            y=(.253+k*.036)*q
            b.tube([u,u,{f:.55,u:.45},f,f],violet if k%2 else dusk2,[(.056,y,1.354),(.091,y,1.246),(.09,y,1.112),(.019,y,.946),(-.026+.043*k,y,.721+.118*sin(2*k))],[.04,.061,.05,.025,.001],6)
        b.tube(f,ash,[(.129,q*.32,1.249),(.149,q*.323,1.221)],[.093,.088],9,1)
        b.tube(f,iron,[(.144,q*.323,1.223),(.24,q*.303,1.112)],[.087,.061],9,1)
        b.tube(f,ghost,[(.223,q*.306,1.138),(.235,q*.301,1.111)],[.066,.065],8,1)
        b.tube(f,'ad99bb',[(.218,q*.31,1.119),(.269,q*.299,1.064),(.306,q*.301,1.054)],[.034,.049,.046],7)
        for k in range(4):
            if q==1:
                y=.303+(k-1.5)*.025
                r=.03*sin(k*pi/3)
                path=[(.284,y,1.065),(.353,y,1.039),(.409+r,y+(k-1.5)*.019,.998),(.429+r,y+(k-1.5)*.022,.93),(.403+r,y+(k-1.5)*.025,.896)]
            else:
                z=1.099-.027*k
                path=[(.264,-.316,z),(.306,-.352,z),(.354,-.342,z-.004),(.363,-.304,z-.015),(.338,-.273,z-.027)]
            b.tube(f,ghost,path,[.013,.016,.012,.009,.001],5,1)
        b.tube(f,ghost,[(.263,q*.282,1.093),(.309,q*.246,1.073),(.349,q*.243,1.046),(.354,q*.256,1.012)],[.019,.017,.012,.002],6,1)
    # Bent ash haft, etched lunar cutting edge and scythe counter-hook.
    j='ForearmR'
    haft_start=len(b.bm.verts)
    b.tube(j,'493753',[(.171,-.292,.329),(.24,-.295,.64),(.316,-.307,1.092),(.331,-.353,1.443),(.347,-.359,1.745),(.386,-.366,1.887)],[.017,.023,.027,.023,.027,.035],8,1)
    b.gem(j,(.174,-.292,.345),.032,.032,.117,ash)
    b.gem(j,(.369,-.36,1.8),.061,.044,.116,ash)
    b.gem(j,(.367,-.398,1.811),.035,.016,.058,ghost)
    b.tube(j,ash,[(.383,-.358,1.844),(.277,-.349,1.822),(.198,-.334,1.762),(.19,-.322,1.69)],[.048,.035,.018,.001],6,1)
    for z in [.633,.836,.946,1.177,1.363,1.64,1.688]:
        x=.319+(z-1.09)*(.037 if z>1.09 else .166)
        y=-.308-max(0,min(.05,(z-1.09)*.131))
        b.tube(j,ash,[(x,y,z),(x+.002,y,z+.02)],[.032,.032],8,1)
    rows=[]
    for x,z,d,e in [(.374,1.868,.092,.003),(.458,1.901,.123,.018),(.529,1.935,.124,.024),(.54,1.9,.139,.028),(.667,1.908,.143,.047),(.822,1.88,.158,.069),(.951,1.815,.132,.083),(1.057,1.707,.129,.078),(1.136,1.579,.092,.065),(1.178,1.453,.038,.044),(1.19,1.344,.001,.001)]:
        rows.append([(x-e*frac,-.351+thick*(1 if d>.01 else .04)+.082*(x-.38),z-d*frac) for frac,thick in [(0,0),(.09,-.016),(.55,-.021),(.71,-.013),(1,0),(.71,.013),(.55,.021),(.09,.016)]])
    b.rings(rows,lambda i,k:[ash,'574874','a586cd','ecd9ff','ecd9ff','a586cd','574874',ash][k],j,1,False)
    for i in range(4):
        x=.489+i*.101
        b.gem(j,(x,-.372+.082*(x-.38),1.85-.007*i*i),.016,.007,.028,glow,4)
    # Shorten the shaft above the grip to keep the eyes readable from oblique views.
    for i,v in enumerate(b.bm.verts):
        if i>=haft_start:
            v.co.z-=.285*max(0,min(1,(v.co.z-1.169)/.517))
    return b.finish('Hollow Wraith')
