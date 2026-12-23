"""Highland bestiary. Blender-space +X forward, +Y left, Z up.
Each creature uses the shipping joint positions, vertex paint and two draws.
"""
from rs_monster_pack import *
from math import sin,cos,pi
from random import Random


def weight(w):
    return {w:1.0} if isinstance(w,str) else w


def blend(a,b,t=.5):
    return {a:1-t,b:t}


class Hide(SculptBuilder):
    def __init__(self, bones):
        super().__init__([b[0] for b in bones])
        self.rand=Random(847)

    def section(self, w, color, rows, n=10, mat=0, along=False, shade=None, irregular=0, sharp=False):
        # Ordered transverse profiles, with optional per-ring paint and weights.
        rings=[]
        for k,(x,y,z,a,b,*attrs) in enumerate(rows):
            ww=weight(attrs[0] if attrs else w)
            col=attrs[1] if len(attrs)>1 else color
            ring=[]
            for j in range(n):
                t=j*TAU/n
                r=1+self.rand.uniform(-irregular,irregular)
                h=a*r*cos(t)
                v=b*r*sin(t)
                pos=(x,y+h,z+v) if along else (x+h,y+v,z)
                vert=self.bm.verts.new(pos)
                self._assign_weights(vert,ww)
                c=shade(k,t,col) if shade else col
                ring.append((vert,hex_col(c, self.rand.uniform(.86,1.10))))
            rings.append(ring)
        def face(items):
            f=self.bm.faces.new([a[0] for a in items])
            f.material_index=mat
            f.smooth=not sharp
            for lp,(_,c) in zip(f.loops,items):
                lp[self.color_layer]=c
        for a,b in zip(rings,rings[1:]):
            for j in range(n):
                face([a[j-1],a[j],b[j],b[j-1]])
        face(rings[0][::-1]);face(rings[-1])

    def sweep(self,w,c,pts,radii,n=6,mat=0,tip=None):
        self.add_tube(pts,radii,n,hex_col(c),weight(w),mat_idx=mat,
                      grad_top=hex_col(tip) if tip else None)

    def lock(self,w,c,start,mid,end,r,mat=0,tip=None):
        self.sweep(w,c,[start,mid,end],[r*.76,r,r*.045],5,mat,tip)

    def inset(self,w,c,p,r,rot=(0,0,0),mat=1,n=7):
        self.add_sculpt_ellipsoid(p,*r,hex_col(c),weight(w),n,4,mat,rot)


def build_mob_wolf():
    bones = [
        ('Root',      None,       (0, 0, 0),            (0, 0, 0.40)),
        ('Pelvis',    'Root',     (-0.42, 0, 0.64),     (-0.10, 0, 0.68)),
        ('Spine',     'Pelvis',   (-0.10, 0, 0.68),     (0.24, 0, 0.74)),
        ('Chest',     'Spine',    (0.24, 0, 0.74),      (0.52, 0, 0.78)),
        ('Neck',      'Chest',    (0.52, 0, 0.78),      (0.68, 0, 0.90)),
        ('Head',      'Neck',     (0.68, 0, 0.90),      (0.96, 0, 0.88)),
        ('Tail1',     'Pelvis',   (-0.52, 0, 0.66),     (-0.82, 0, 0.58)),
        ('Tail2',     'Tail1',    (-0.82, 0, 0.58),     (-1.08, 0, 0.46)),
        ('FrontL',    'Chest',    (0.38, 0.16, 0.68),   (0.40, 0.16, 0.34)),
        ('FrontPawL', 'FrontL',   (0.40, 0.16, 0.34),   (0.42, 0.16, 0.04)),
        ('FrontR',    'Chest',    (0.38, -0.16, 0.68),  (0.40, -0.16, 0.34)),
        ('FrontPawR', 'FrontR',   (0.40, -0.16, 0.34),  (0.42, -0.16, 0.04)),
        ('BackL',     'Pelvis',   (-0.38, 0.15, 0.62),  (-0.46, 0.15, 0.32)),
        ('BackPawL',  'BackL',    (-0.46, 0.15, 0.32),  (-0.38, 0.15, 0.04)),
        ('BackR',     'Pelvis',   (-0.38, -0.15, 0.62), (-0.46, -0.15, 0.32)),
        ('BackPawR',  'BackR',    (-0.46, -0.15, 0.32), (-0.38, -0.15, 0.04)),
    ]
    arm = create_armature('EnemyRig_mob_wolf', bones)
    m=Hide(bones)
    p,s,c,n,h='Pelvis','Spine','Chest','Neck','Head'
    grey,dark,black,cream,rust,tawny='6f7072','414754','1c1b23','ded6bc','92664b','ad9380'
    def mantle(k,a,col):
        v=sin(a)+.16*sin(k*1.95)
        return dark if v>.56 else grey if v>.15 else tawny if v>-.44 else cream
    # Tucked lumbar line, rib barrel, low keel, neck and nape as one skin.
    m.section(p,grey,[
        (-.585,0,.657,.067,.087),(-.527,0,.67,.128,.154),
        (-.397,0,.695,.163,.185),(-.23,0,.70,.145,.156,blend(p,s,.3)),
        (-.082,0,.694,.138,.149,s),(.05,0,.679,.165,.181,s),
        (.19,0,.684,.196,.232,blend(s,c,.66)),(.33,0,.689,.188,.273,c),
        (.452,0,.727,.179,.266,c),(.532,0,.795,.167,.227,blend(c,n)),
        (.612,0,.875,.153,.156,n),(.708,0,.902,.131,.110,blend(n,h,.68)),
    ],16,along=True,shade=mantle,irregular=.027)
    # Tail's coarse guard hairs project in the direction of the sweep.
    t,u='Tail1','Tail2'
    m.section(t,tawny,[(-.49,0,.707,.052,.047,blend(p,t)),(-.63,0,.651,.079,.085),
        (-.755,.01,.562,.096,.104),(-.83,.015,.51,.104,.119,blend(t,u)),
        (-.947,.025,.445,.088,.107,u),(-1.06,.027,.412,.061,.062,u,dark),(-1.15,.023,.398,.006,.013,u,black)],
        n=10,along=True,shade=lambda k,a,col: dark if sin(a)>.1 else col,irregular=.06)
    for i in range(12):
        a=i*2.4
        x=-.643-.029*i
        y=.021+.068*cos(a);z=.642-.021*i+.061*sin(a)
        m.lock(t if i<6 else u,grey if sin(a)>0 else tawny,(x,y*.7,z),(x-.05,y*1.25,z-.023),(x-.17,y*1.2,z-.059+.031*sin(a)),.033)
    # Skull has a long sloping stop and a broken salt-and-pepper mask.
    m.section(h,grey,[
        (.583,0,.907,.066,.078),(.669,0,.936,.142,.14),
        (.754,0,.925,.154,.14),(.815,0,.916,.136,.118),
        (.864,0,.912,.108,.081),(.903,0,.896,.079,.061),
        (.958,0,.888,.074,.061),(1.018,0,.886,.063,.05),(1.049,0,.889,.048,.034)
    ],14,along=True,shade=lambda k,a,col: (cream if sin(a)<-.32 else
        (dark if k in (3,4) and sin(a)<.56 else grey if k<5 else tawny)),irregular=.023)
    m.section(h,cream,[(.715,0,.847,.102,.057),(.825,0,.811,.091,.049),
        (.953,0,.757,.057,.03),(1.004,0,.754,.044,.019)],10,along=True,
        shade=lambda k,a,col:'391d24' if sin(a)>.26 else col)
    m.section(h,black,[(.804,0,.823,.094,.028),(.92,0,.795,.066,.025),
        (.97,0,.783,.039,.018)],10,along=True)
    m.section(h,'241f25',[(1.006,0,.91,.058,.032),(1.046,0,.905,.06,.043),
        (1.079,0,.901,.041,.029)],10,along=True,
        shade=lambda k,a,col: '625759' if sin(a)>.75 else col)
    for side,suffix in ((1,'L'),(-1,'R')):
        y=lambda v:side*v
        m.inset(h,'120f17',(1.071,y(.032),.904),(.011,.016,.011),(0,0,y(.5)))
        # Snarling black lips, canine and opposing teeth.
        m.sweep(h,black,[(.792,y(.092),.813),(.89,y(.071),.828),(.952,y(.061),.837),(1.031,y(.04),.851)],[.011,.012,.012,.007])
        for x,q,z,r,l in [(.93,.059,.84,.01,.03),(.969,.052,.84,.015,.067),(1.006,.04,.845,.009,.022),(.988,.042,.762,.013,-.043)]:
            m.sweep(h,'fff4d4',[(x,y(q),z),(x+.003,y(q),z-l*.47),(x-.007,y(q),z-l)],[r,r*.71,.001],6,1)
        # Almond eye set under a swept brow and above the zygomatic ruff.
        rot=(y(.35),.32,y(-.7))
        m.inset(h,black,(.852,y(.098),.952),(.021,.042,.022),rot)
        m.inset(h,'ffb12d',(.864,y(.101),.953),(.016,.028,.016),rot)
        m.inset(h,black,(.877,y(.109),.953),(.006,.007,.012),rot)
        m.sweep(h,tawny,[(.888,y(.057),.953),(.855,y(.103),.978),(.802,y(.132),.998),(.741,y(.142),1.013)],[.008,.022,.02,.005],7)
        m.sweep(h,cream,[(.889,y(.055),.926),(.853,y(.105),.922),(.795,y(.149),.931),(.679,y(.185),.909)],[.007,.018,.026,.002],6)
        # Broad triangular ears with a recessed, warm-toned concha.
        m.section(h,dark,[(.716,y(.091),.991,.068,.073),(.697,y(.112),1.062,.049,.076),
            (.673,y(.141),1.153,.03,.046),(.656,y(.165),1.218,.004,.006)],9)
        m.section(h,'835a51',[(.744,y(.111),1.04,.012,.042),(.731,y(.116),1.074,.014,.055),
            (.696,y(.149),1.15,.01,.029),(.669,y(.162),1.193,.004,.004)],7,1)
        for i in range(5):
            z=.998-i*.036
            m.lock(h,[grey,dark,tawny,cream,cream][i],(.806,y(.097),z),(.752,y(.142),z-.012),(.636-.015*(i%2),y(.183+.014*(i%3)),z-.044-i*.016),.035)
        # Shoulder and throat ruff, tapered overlapping rather than radial spikes.
        for row in range(3):
            for i in range(8):
                a=i*.392-.015
                x=.649-row*.098+.02*sin(i*3)
                ry=.129+row*.022;rz=.141+row*.035
                yy=y(ry*sin(a));z=.851-row*.052+rz*cos(a)
                col=[dark,dark,grey,grey,tawny,tawny,cream,cream][i]
                m.lock(blend(c,n,(.84,.48,.17)[row]),col,(x,.75*yy,z-.013*cos(a)),
                    (x-.068,yy*1.14,z+.017*cos(a)),(x-.212+.044*i/4,yy*1.49,z+.059*cos(a)-.061*sin(a)+.018*sin(i*9+row)),
                    .041 if row<2 else .037,tip=grey if i<2 else None)
        for i in range(6):
            x=.305-i*.107
            z=.923-.016*i+.014*cos(i*1.21)
            m.lock([c,c,s,s,p,p][i],dark,(x,y(.036),z-.076),(x-.072,y(.04),z-.021),(x-.165,y(.052),z+.006),.036)
        # Front pasterns and rear hocks are distinct load-bearing structures.
        for front in (True,False):
            b=('Front' if front else 'Back')+suffix
            paw=('FrontPaw' if front else 'BackPaw')+suffix
            a=y(.156 if front else .149)
            x=.432 if front else -.421
            if front:
                rows=[(.322,y(.082),.857,.06,.033,blend(c,b,.23),dark),
                 (.363,y(.138),.795,.131,.081,blend(c,b,.67),grey),(.401,a,.676,.108,.089,b,tawny),
                 (.373,a,.531,.082,.065),(.342,a,.449,.068,.054),(.381,a,.356,.055,.049,blend(b,paw)),
                 (.414,a,.214,.039,.037,paw),(.404,a,.144,.043,.041,paw)]
            else:
                rows=[(-.402,y(.08),.814,.067,.039,blend(p,b,.3),dark),
                 (-.432,y(.115),.729,.144,.086,blend(p,b,.74),grey),(-.406,a,.622,.155,.089,b,tawny),
                 (-.34,a,.498,.12,.078,b,tawny),(-.315,a,.417,.086,.063),
                 (-.419,a,.333,.073,.057,blend(b,paw)),(-.507,a,.242,.06,.044,paw),
                 (-.471,a,.165,.042,.034,paw)]
            rows.extend([(x,a,.092,.053,.047,paw),(x+.023,a,.069,.075,.059,paw,tawny),
                         (x+.033,a,.029,.078,.064,paw,tawny),(x+.033,a,.006,.066,.059,paw,'64514a')])
            m.section(b,'c4b49f',rows,n=10,irregular=.026)
            for i in range(4):
                q=i-1.5;tx=x+.112-.012*abs(q);ty=a+q*.031
                m.section(paw,'876b56',[(tx,ty,0,.035,.016),(tx,ty,.024,.043,.021),
                   (tx-.009,ty,.049,.031,.018,paw,'d1b99e'),(tx-.029,ty,.061,.015,.011)],6)
                m.sweep(paw,black,[(tx+.025,ty,.033),(tx+.042,ty,.024),(tx+.051,ty,.011)],[.009,.007,.001],4)
    return arm,m.finalize_object('mob_wolf',make_materials(),arm),'Dire Timber Wolf'

# The two giant kin share articulation at the knees, knuckles, and elbows.
# The highland brute carries weight low and forward, the ice guard stands upright.
H,C,P,S,N='Head','Chest','Pelvis','Spine','Neck'
horn,hide,leather,gilt,soot,steel='e3cda4','57392a','895538','d0a260','23202a','495265'
moss,skin,light,shadow='748541','757f56','a5a26d','50533c'
ice,ash,rime,blue,mail='82e8f7','b0cad3','e3f4f2','6498b0','273850'


def giant_limbs(m,frost):
    body,hi,lo=(blue,'91bfd0','395871') if frost else (skin,light,shadow)
    for side,name in [(1,'L'),(-1,'R')]:
        y=lambda x:side*x
        u,a,t,b='UpperArm'+name,'Forearm'+name,'Thigh'+name,'Shin'+name
        # Shaped upper arm, elbow, forearm and wrist. Palm and digits stay on forearm.
        ox=-.098 if frost else 0
        def armrow(x,q,z,r,d,w,color):
            return (x+ox,y(q),z*(1.12 if frost else 1),r*(.77 if frost and z>1.6 else .84 if frost else 1),d*(.77 if frost and z>1.6 else .84 if frost else 1),w,color)
        m.section(u,body,[
            armrow(.147,.427,2.009,.082,.069,blend('Shoulder'+name,u,.21),hi),
            armrow(.15,.45,1.94,.179,.178,blend('Shoulder'+name,u),hi),
            armrow(.158,.467,1.775,.214,.198,u,body),
            armrow(.178,.482,1.663,.169,.162,u,lo),
            armrow(.211,.528,1.546,.159,.146,u,body),
            armrow(.196,.542,1.399,.135,.122,blend(u,a),lo),
            armrow(.218,.558,1.278,.177,.155,a,body),
            armrow(.254,.568,1.167,.162,.139,a,hi),
            armrow(.319,.56,.995,.102,.09,a,lo),
            armrow(.364,.55,.915,.122,.107,a,body),
            armrow(.394,.552,.856,.134,.103,a,body),
            armrow(.406,.555,.796,.093,.085,a,lo)],10,irregular=.045)
        if frost:
            m.section(a,steel,[(.231,y(.562),1.11,.119,.111),(.175,y(.56),1.287,.156,.131),
                         (.125,y(.56),1.422,.161,.149)],9,1)
            m.section(b,steel,[(.204,y(.269),.028,.101,.119),(.208,y(.269),.092,.095,.114),(.183,y(.27),.137,.064,.083)],8,1)
        if frost or side==1:
            for z,rad,col in [(1.234,.178,hide if not frost else mail),(1.260,.203,leather if not frost else gilt),
                               (1.077,.174,leather if not frost else steel),(1.008,.147,hide if not frost else gilt)]:
                x=.227+(1.26-z)*.35
                m.section(a,col,[armrow(x,.56,z,rad,rad*.876,a,col),armrow(x-.014,.56,z+.034,rad+.009,rad*.901,a,col)],9,1)
        x0=.326 if frost else .431
        m.section(a,hide if frost else skin,[(x0-.019,y(.553), .848 if frost else .741,.075,.067),
                (x0-.015,y(.553), .928 if frost else .815,.124,.105),
                (x0-.042,y(.552), 1.024 if frost else .895,.122,.108),
                (x0-.081,y(.558), 1.135 if frost else .951,.099,.091)],9)
        z0=.941 if frost else .826
        r=.036 if frost else .044
        for i in range(4):
            x=x0+(.079-.051*i)*(.84 if frost else 1)
            z=z0+(.052-.026*i)
            m.sweep(a,body if not frost else hide,[(x-.038,y(.598),z+.054),
                (x+.022,y(.623),z-.004),(x+.057,y(.561),z-.048),
                (x+.029,y(.502),z-.033)],[r*1.13,r,r*.94,r*.73],5,tip=hi if not frost else leather)
        m.sweep(a,body if not frost else hide,[(x0-.027,y(.487),z0+.093),
            (x0+.036,y(.455),z0+.062),(x0+.102,y(.483),z0-.008)],[r*1.53,r*1.25,r],6)
        # The curved and compressed shins set the troll apart from the booted guard.
        height=1.135 if frost else 1
        m.section(t,lo if not frost else hide,[(x,y(q),z*height,r,d,w) for x,q,z,r,d,w in [
            (0,.195,1.129,.176,.192,t),(.026,.216,.956,.197,.179,t),
            (.077,.241,.799,.165,.148,t),(.104,.256,.64,.134,.119,blend(t,b,.33)),
            (.085,.258,.551,.124,.108,blend(t,b,.78)),(.001,.259,.416,.136,.121,b),
            (-.009,.264,.279,.112,.104,b),(.028,.268,.135,.101,.089,b),
            (.041,.272,.071,.11,.096,b)]],9,irregular=.034)
        if frost:
            m.section(b,mail,[(.042,y(.27),.05,.148,.122),(.024,y(.27),.219,.123,.104),
               (.006,y(.258),.455,.157,.132,b,steel),(.036,y(.256),.603,.169,.147,b,steel)],9,1)
            m.section(b,ash,[(.026,y(.258),.522,.171,.145),(.022,y(.258),.631,.154,.155,b,rime)],9,irregular=.07)
            m.section(b,gilt,[(.037,y(.261),.198,.133,.119),(.037,y(.261),.236,.138,.12)],8,1)
        else:
            m.inset(b,skin,(.164,y(.256),.592),(.068,.106,.117),mat=0)
        m.section(b,lo if not frost else hide,[(.095,y(.268),0,.206,.118),
            (.095,y(.268),.043,.206,.127,b,body if not frost else steel),
            (.104,y(.267),.102,.173,.11),(.052,y(.264),.17,.131,.099)],10)
        if not frost:
            for i in range(4):
                x=.264-.022*i
                q=y(.189+i*.059)
                m.section(b,body,[(x,q,.004,.069,.035),(x,q,.049,.074,.039),(x-.014,q,.079,.06,.026)],6)
                m.sweep(b,'494034',[(x+.044,q,.061),(x+.061,q,.049),(x+.077,q,.026)],[.022,.019,.007],4)


def waist(m,frost):
    z=1.275 if frost else 1.073
    r=.315 if frost else .362
    y=.354 if frost else .388
    x=.016
    m.section(P,hide,[(x,0,z-.354,r*.936,y*1.04),(x,0,z-.234,r,y*1.08),(x,0,z+.017,r*.926,y*.96)],14)
    # Split, torn pelt skirt and central loin flap.
    for i in range(16):
        a=TAU*i/16
        col=(mail,'354964',steel,'344e64')[i%4] if frost else (leather,'624533','764930','452d28')[i%4]
        length=(.59 if i in (0,8) else .38+.12*m.rand.random())
        m.section(P,col,[(x+(r*.91+.036*t)*cos(a), (y*.95+.073*t)*sin(a), z-length*t,
                        (.026+.066*abs(sin(a)))*f,(.027+.074*abs(cos(a)))*f,P,c)
                        for t,f,c in [(0,.98,col),(.72,1.07,col),(1,.63,soot if not frost else ash)]],6,irregular=.135,sharp=True)
    m.section(P,hide,[(x,0,z-.088,r+.011,y+.013),(x,0,z+.077,r,y)],16,1)
    m.section(P,gilt if frost else leather,[(x,0,z+.021,r+.017,y+.023),(x,0,z+.056,r+.015,y+.017)],16,1)
    m.section(P,'885531' if not frost else steel,[(x+r,0,z-.11,.032,.056),(x+r+.027,0,z,.046,.135),
                                                     (x+r,0,z+.097,.028,.064)],8,1,sharp=True)
    m.inset(P,horn if not frost else ice,(x+r+.063,0,z),(.028,.055,.042))
    for side in (1,-1):
        m.sweep(P,gilt if frost else horn,[(x+r+.016,side*.075,z-.075),(x+r+.028,side*.132,z),
            (x+r+.017,side*.067,z+.084)],[.014,.018,.009],5,1)


def troll_face(m):
    m.section(H,skin,[(.438,0,1.838,.106,.112,H,shadow),(.418,0,1.916,.165,.172),
        (.367,0,2.002,.19,.196),(.324,0,2.09,.196,.208),(.304,0,2.178,.204,.203,H,light),
        (.252,0,2.287,.172,.171,H,skin),(.209,0,2.346,.087,.097,H,shadow)],14,irregular=.049)
    # Prognathous jaw, flared nares, pinched upper lip, inset eyes.
    m.section(H,'8d8054',[(.551,0,1.922,.041,.101),(.549,0,1.974,.064,.128),
        (.507,0,2.037,.068,.103,H,skin)],10)
    m.sweep(H,soot,[(.501,-.138,1.977),(.563,-.098,1.959),(.611,0,1.97),(.563,.098,1.959),(.501,.138,1.977)],
            [.003,.011,.014,.009,.004],6)
    m.section(H,'927549',[(.547,0,2.012,.039,.059),(.567,0,2.044,.068,.095),
        (.538,0,2.097,.063,.069,H,light),(.502,0,2.174,.053,.039,H,skin)],9)
    for i in (-1,1):
        y=lambda q:i*q
        m.inset(H,soot,(.606,y(.049),2.031),(.022,.024,.012),(0,.13,y(.37)))
        m.inset(H,shadow,(.496,y(.104),2.114),(.047,.076,.04),(0,0,y(.52)),mat=0)
        m.inset(H,'ffc55d',(.533,y(.116),2.115),(.021,.039,.019),(y(.28),0,y(.49)))
        m.inset(H,soot,(.55,y(.122),2.114),(.008,.012,.015))
        m.sweep(H,skin,[(.533,y(.02),2.126),(.52,y(.083),2.157),
            (.464,y(.151),2.188),(.358,y(.194),2.169)],[.029,.058,.064,.019],7,tip=light)
        m.sweep(H,skin,[(.432,y(.174),2.105),(.492,y(.142),2.062),
            (.516,y(.108),2.023)],[.037,.041,.02],6,tip=light)
        m.sweep(H,'876749',[(.535,y(.113),1.943),(.585,y(.137),1.991),
            (.621,y(.154),2.058),(.63,y(.16),2.124),(.613,y(.17),2.166)],[.045,.037,.028,.015,.002],8,1,tip='fff2ca')
        m.sweep(H,horn,[(.587,y(.061),1.94),(.617,y(.065),1.998)],[.019,.002],5,1)
        m.sweep(H,skin,[(.305,y(.153),2.103),(.264,y(.26),2.125),(.163,y(.388),2.219)],
                [(.066,.095),(.056,.073),(.002,.004)],7,tip=light)
        m.sweep(H,'775445',[(.37,y(.164),2.111),(.319,y(.242),2.123),(.203,y(.35),2.189)],
                [.034,.032,.003],6)
        if i==1:
            m.sweep(H,gilt,[(.275+.061*cos(a*.785),.283,2.067+.066*sin(a*.785)) for a in range(9)],[.012]*9,4,1)
    for i in range(3):
        m.sweep(H,light,[(.438,-.104,2.202+.026*i),(.502-.022*i,-.008,2.207+.026*i),
                         (.446,.087,2.219+.016*i)],[.002,.011,.002],4)


def cudgel(m):
    w='ForearmR'
    d=Vector((.645,0,.765)).normalized()
    o=Vector((.456,-.54,.829))
    def q(t,r=0,a=0):
        return o+d*t+Vector((d.z*cos(a),sin(a),-d.x*cos(a)))*r
    m.sweep(w,hide,[q(t) for t in [-.27,-.211,-.134,.15,.354,.556,.838,.967]],
        [.059,.076,.042,.05,.077,.125,.171,.13],10,tip='97633c')
    for i in range(8):
        a=i*.785
        m.sweep(w,[hide,'ab7041','785138'][i%3],
          [q(.265,.054,a+.227),q(.63,.119,a+.08),q(.838,.148,a),q(.932+.088*m.rand.random(),.13,a-.11)],
          [.009,.026,.035,.015],5)
        if i%2==0:
            m.sweep(w,steel,[q(.73,.116,a),q(.769,.17,a),q(.865,.193 if i==6 else .228,a)],
                    [.049,.042,.003],5,1,tip='929499')
    for t,r,col in [(-.22,.08,leather),(.197,.067,leather),(.51,.139,'846140'),(.568,.151,hide),(.822,.189,steel)]:
        m.sweep(w,col,[q(t),q(t+.043)],[r,r+.006],9,1)
    m.sweep(w,'c49760',[q(.962),q(.976)],[.12,.108],9)


def build_mob_troll():
    bones=make_biped_bones(h=2.42,shoulder_w=.48,hip_w=.22,hunch=.18)
    arm=create_armature('EnemyRig_mob_troll',bones)
    m=Hide(bones)
    m.section(S,skin,[(.024,0,.996,.29,.34,P,shadow),(.082,0,1.16,.317,.351,blend(P,S)),
        (.142,0,1.326,.366,.379),(.121,0,1.507,.344,.429,blend(S,C)),
        (.121,0,1.692,.348,.497,C),(.11,0,1.845,.362,.502,C,light),
        (.075,0,2.026,.286,.378,C),(.072,0,2.144,.229,.216,blend(C,N)),
        (.185,0,2.215,.133,.164,N)],16,irregular=.036)
    for side in (1,-1):
        m.inset(C,skin,(.322,.185*side,1.781),(.164,.257,.132),(side*.207,.12,0),0,10)
        if side==1:
            for i in range(2):
                m.sweep(C,'a58b69',[(.413,side*.347,1.85-i*.056),(.484,side*.216,1.806-i*.047),
                    (.431,side*.109,1.715-i*.046)],[.002,.012,.002],4)
        # Ochre striations settle into the bent tibia.
        for z,q in [(.265,.115),(.32,.131)]:
            m.section('Shin'+('L' if side>0 else 'R'),hide,[(-.004,side*.262,z,q+.013,q+.009),
                (-.004,side*.262,z+.036,q+.027,q+.013)],8,1)
        for j in range(3):
            m.lock(P,horn,(.293,side*(.174+j*.047),1.123),(.372-.039*j,side*(.188+j*.047),1.03),
                   (.398-.038*j,side*(.209+j*.044),.854+j*.026),.031,1)
    for i,(x,y,z,r) in enumerate([(-.155,0,1.511,.147),(-.15,.18,1.788,.147),(-.149,-.188,1.811,.143),
         (-.166,0,1.968,.156),(-.064,.278,1.96,.156),(-.058,-.273,1.991,.152),
         (.063,.43,1.914,.14),(.019,-.45,1.94,.163),(-.064,.084,2.127,.135),(-.047,-.12,2.128,.114)]):
        m.section(C,'49463a',[(x,y,z-r*.58,r*.86,r*.81),(x,y,z+.023,r,r,C,'62604d'),
                    (x-.021,y,z+r*.77,r*.76,r*.61,C,moss),(x-.054,y,z+r*1.2,r*.39,r*.28,C,'99a45b')],
                    6,1,irregular=.29,sharp=True)
        for j in range(2):
            m.lock(C,moss,(x,y,z+r*.69),(x-.062,y-.048+j*.096,z+r),(x-.099,y-.097+j*.213,z+r*.39),.05,tip='acb665')
    giant_limbs(m,False)
    waist(m,False)
    troll_face(m)
    cudgel(m)
    return arm,m.finalize_object('mob_troll',make_materials(),arm),'Mountain Troll'


def ice_axe(m):
    # The blade fans from a wrapped eye to a broad crescent edge.
    w='ForearmR'
    d=Vector((.246,0,.97)).normalized()
    o=Vector((.365,-.542,.956))
    def q(t,x=0,y=0):
        return o+d*t+Vector((d.z*x,y,-d.x*x))
    m.sweep(w,hide,[q(t) for t in (-.489,-.414,-.28,.39,.7,.974)],[.034,.045,.031,.036,.043,.041],8,1)
    for t in (-.47,-.372,-.18,.17,.495,.84,.969):
        m.sweep(w,gilt,[q(t),q(t+.028)],[.051,.052],8,1)
    for side in (1,-1):
        # Cross-sections are measured along the axe's vertical tangent
        # at each reach from the shaft.
        length=.383 if side==1 else .248
        for col,x0,x1,a,b,e,f in [
            (steel,0,.47,.11,.083,.058,.045),
            (mail,.42,.91,.088,.237,.047,.026),
            (ice,.87,1,.219,.302,.028,.006)]:
            rows=[]
            for u,r,depth in [(x0,a,e),(x1,b,f)]:
                x=length*u*side
                pt=q(.787+.033*u,x)
                row=[]
                for sign,thick in [(-1,0),(-.78,-.81),(0,-1),(.78,-.81),(1,0),(.78,.81),(0,1),(-.78,.81)]:
                    # Bearded blade with an extended lower spur.
                    bias=.082*sign**2*u*side
                    p=pt+d*(sign*r if sign>0 else sign*r*1.14)+Vector((0,depth*thick,0))-Vector((bias,0,-.25*bias))
                    v=m.bm.verts.new(p)
                    m._assign_weights(v,weight(w))
                    row.append(v)
                rows.append(row)
            l,r=rows
            for vs in [l,r[::-1]]+[[l[i-1],l[i],r[i],r[i-1]] for i in range(8)]:
                face=m.bm.faces.new(vs)
                m._paint_face(face,hex_col(col),mat_idx=1)
                face.smooth=False
        for j in (-1,1):
            m.sweep(w,gilt,[q(.732,.116*side,.047*j),q(.805,side*length*.7,.04*j),
                           q(.863,.124*side,.047*j)],[.008,.013,.008],4,1)
    m.sweep(w,steel,[q(.675),q(.82),q(.932)],[.06,.091,.063],8,1)
    m.sweep(w,ice,[q(.982),q(1.061),q(1.193)],[.043,.056,.002],6,1)
    m.inset(w,ice,q(.812,0,.086),(.05,.026,.057))
    m.inset(w,ice,q(.812,0,-.086),(.05,.026,.057))


def frost_head(m):
    m.section(H,blue,[(.173,0,2.281,.104,.126),(.162,0,2.353,.141,.136),
        (.144,0,2.443,.167,.152,H,'87b4ca'),(.107,0,2.516,.161,.16),
        (.104,0,2.623,.146,.133)],12)
    # Broken grooves on a steel helm, nose guard, etched horns rooted in bronze.
    m.section(H,steel,[(.105,0,2.493,.201,.196),(.1,0,2.608,.195,.182),
                       (.083,0,2.695,.137,.137),(.075,0,2.757,.047,.044)],14,1,sharp=True)
    m.section(H,gilt,[(.105,0,2.507,.207,.204),(.105,0,2.544,.212,.205)],14,1)
    m.section(H,mail,[(.111,0,2.521,.207,.204),(.111,0,2.541,.21,.205)],14,1)
    m.sweep(H,gilt,[(.308,0,2.434),(.305,0,2.563),(.226,0,2.688),(.091,0,2.758),(-.065,0,2.646)],
            [.014,.039,.031,.028,.014],5,1)
    m.inset(H,ice,(.335,0,2.569),(.016,.026,.045))
    m.section(H,blue,[(.311,0,2.376,.029,.041),(.315,0,2.409,.054,.049),
                       (.297,0,2.48,.03,.02)],7)
    for side in (1,-1):
        y=lambda a:a*side
        m.sweep(H,mail,[(.116,y(.149),2.568),(.162,y(.158),2.445),(.239,y(.148),2.374)],
                [.07,.061,.026],6,1)
        m.sweep(H,gilt,[(.183,y(.157),2.553),(.213,y(.154),2.463),(.26,y(.151),2.376)],
                [.014,.015,.004],5,1)
        m.sweep(H,soot,[(.302,y(.019),2.46),(.286,y(.079),2.468),(.228,y(.134),2.495)],[.018,.044,.014],7)
        rot=(side*.24,0,side*.50)
        m.inset(H,ice,(.311,y(.088),2.465),(.016,.037,.015),rot)
        m.sweep(H,ash,[(.332,y(.031),2.481),(.304,y(.082),2.504),(.232,y(.149),2.515)],
                [.009,.022,.008],5)
        m.sweep(H,'236d88',[(.081,y(.139),2.601),(.076,y(.249),2.637),(.026,y(.349),2.767),
           (.031,y(.376),2.894),(.091,y(.339),3.026),(.164,y(.28),3.11)],
           [.097,.087,.063,.047,.027,.002],8,1,tip='ddfeff')
        m.sweep(H,gilt,[(.086,y(.179),2.603),(.079,y(.223),2.635)],[.102,.098],8,1)
        m.sweep(H,mail,[(.076,y(.231),2.639),(.063,y(.267),2.665)],[.089,.091],8,1)
        # Rope-like side braids and flowing beard over the breastplate.
        m.sweep(H,rime,[(.232,y(.133),2.386),(.284,y(.158),2.265),(.381,y(.129),2.124),
                (.42,y(.123),2.004),(.392,y(.102),1.913)],[.054,.06,.049,.035,.008],6)
        for z in [2.002,2.05]:
            m.section(H,gilt,[(.413,y(.124),z,.044,.042),(.411,y(.124),z+.028,.045,.048)],7,1)
        m.sweep(H,rime,[(.334,y(.002),2.371),(.326,y(.067),2.362),
                 (.311,y(.129),2.322),(.348,y(.162),2.234)],[.021,.038,.024,.002],6)
    for i in range(-4,5):
        col=[ash,rime,'80a2b7'][i%3]
        m.sweep(blend(H,C,.21),col,[(.278,i*.028,2.341),(.343,i*.031,2.207),
                  (.41,i*.024,2.079),(.438,i*.019,1.941+.027*abs(i)),
                  (.413,i*.021,1.789+.064*abs(i))],[.04,.051,.043,.034,.003],5)


def build_mob_frost_giant():
    bones=make_biped_bones(h=2.76,shoulder_w=.46,hip_w=.22,hunch=.06)
    arm=create_armature('EnemyRig_mob_frost_giant',bones)
    m=Hide(bones)
    m.section(S,mail,[(0,0,1.161,.266,.319,P),(.018,0,1.333,.284,.345,blend(P,S)),
        (.047,0,1.563,.244,.326),(.066,0,1.773,.278,.394,blend(S,C)),
        (.078,0,1.947,.316,.475,C,steel),(.063,0,2.104,.286,.481,C),
        (.063,0,2.23,.235,.334,C),(.119,0,2.403,.128,.159,N)],14)
    for i in range(3):
        z=1.386+.121*i
        w=blend(S,C,.21*i)
        m.section(w,'364965',[(.04,0,z,.288+i*.009,.366+.031*i),(.04,0,z+.151,.277+.01*i,.366+.032*i)],12,1)
        m.section(w,gilt,[(.04,0,z,.292+i*.009,.37+.031*i),(.04,0,z+.017,.292+.01*i,.369+.032*i)],12,1)
    for side,name in [(1,'L'),(-1,'R')]:
        y=lambda a:side*a
        sh='Shoulder'+name
        m.sweep(C,gilt,[(.079,y(.444),2.024),(.302,y(.308),1.912),(.368,0,1.739)],
                [.036,.028,.015],5,1)
        m.sweep(C,steel,[(.079,y(.446),2.081),(.302,y(.318),1.965),(.367,0,1.821)],
                [.042,.048,.035],5,1)
        # Lapped shoulder shells with flaked ice crests.
        for z,r,col in [(1.915,.217,steel),(2.014,.229,mail),(2.109,.222,steel)]:
            m.section(sh,col,[(.036,y(.463),z,r,r*.946,sh,gilt),(.036,y(.463),z+.025,r+.004,r*.965),
                (.026,y(.443),z+.115,r*.912,r*.864),(.025,y(.404),z+.179,r*.37,r*.416)],9,1,sharp=True)
        for j in range(3):
            x=.153-.131*j
            m.section(sh,ice,[(x,y(.461),2.153,.064,.079,sh,'37668c'),(x,y(.51),2.292,.069,.066),
                (x-.052,y(.617),2.531-.081*abs(j-1),.031,.037,sh,'b9eeff'),
                (x-.071,y(.635),2.664-.124*abs(j-1),.003,.004,sh,rime)],6,1,sharp=True)
        for i in range(10):
            a=i*pi/9
            x=.059+.203*cos(a)
            q=.302*sin(a)
            col=[ash,'87a3b6',rime][i%3]
            m.lock(blend(C,sh,.49),col,(x,y(q),2.278),(x+.064*cos(a),y(q+.066),2.227),
                (x+.102*cos(a),y(q+.137),2.093-.061*cos(i*4)),.079,tip=rime)
    giant_limbs(m,True)
    waist(m,True)
    frost_head(m)
    ice_axe(m)
    return arm,m.finalize_object('mob_frost_giant',make_materials(),arm),'Frost Giant'
