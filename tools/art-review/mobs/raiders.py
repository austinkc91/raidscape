"""Raidscape brigands. Original closed-profile lofts and tailored surfaces.
Blender space in metres: +X forward, +Y left. Uses rs_monster_pack's rigs.
"""
from rs_monster_pack import *
from math import sin, cos, pi

ink='211d20'
shadow='362629'
leather='6e4330'
rawhide='a76b44'
warm='d2985c'
brass='c7904c'
glint='ffdf99'
iron='41434a'
steel='898f99'
silver='e5eef2'
wine='732332'
rose='bc3d37'
ash='323842'
slate='565b60'
olive='6d8c50'
lime='a7b96e'
moss='425633'
bone='efd7a5'
H='Head'
C='Chest'
P='Pelvis'
S='Spine'
N='Neck'

def weights(w):
    if isinstance(w,str): return {w:1}
    if isinstance(w,tuple): return {w[0]:1-w[2],w[1]:w[2]}
    return w

class Tailor(SculptBuilder):
    """Wrap authored cross sections into watertight, skinned components."""
    def __init__(self, name, bones):
        super().__init__([b[0] for b in bones])
        self.name=name
        self.arm=create_armature('EnemyRig_'+name,bones)

    def stitch(self,rings,w,color,metal=0,hard=False):
        rows=[]
        for i,ring in enumerate(rings):
            row=[]
            for pt in ring:
                v=self.bm.verts.new(pt)
                self._assign_weights(v,weights(w[i] if isinstance(w,list) else w))
                row.append(v)
            rows.append(row)
        def face(vertices, shade, flat=False):
            f=self.bm.faces.new(vertices)
            f.smooth=not(flat or hard)
            f.material_index=metal
            for l in f.loops:
                p=l.vert.co
                tone=.92+.135*hash_noise(p.x,p.y,p.z)
                l[self.color_layer]=hex_col(shade,tone)
        n=len(rows[0])
        for i,(u,v) in enumerate(zip(rows,rows[1:])):
            shades=color[i] if isinstance(color,list) else color
            for j in range(n):
                k=(j+1)%n
                face((u[j],u[k],v[k],v[j]),shades[j] if isinstance(shades,tuple) else shades)
        for i in (0,-1):
            shade=color[i] if isinstance(color,list) else color
            face(rows[i],shade[0] if isinstance(shade,tuple) else shade,True)

    def profile(self,w,color,sections,n=10,metal=0,warp=None,hard=False):
        rings=[]
        for i,(x,y,z,a,b) in enumerate(sections):
            ring=[]
            for j in range(n):
                ang=2*pi*j/n
                pt=(x+a*cos(ang),y+b*sin(ang),z)
                ring.append(warp(*pt,i,ang) if warp else pt)
            rings.append(ring)
        self.stitch(rings,w,color,metal,hard)

    def vein(self,w,color,points,radii,n=6,metal=0):
        self.add_tube(points,radii,n,hex_col(color),[weights(t) for t in w] if isinstance(w,list) else weights(w),mat_idx=metal)

    def stud(self,w,color,p,r,axis=(1,0,0),n=6):
        q=Vector(p); d=Vector(axis)*r
        self.vein(w,color,[q-d*.24,q+d*.4,q+d*.85],[r,.94*r,.4*r],n,1)

    def end(self,label):
        return self.arm,self.finalize_object(self.name,make_materials(),self.arm),label

def boot(b,s,gob):
    """Weighted thigh-to-knee transition, buckled turnover and angled toe."""
    t='Thigh'+('L' if s>0 else 'R')
    k='Shin'+t[-1]
    sy=.1 if gob else .122
    scale=.666 if gob else 1
    width=.82 if gob else 1
    def sections(rows):
        return [(x*width,(sy+y*width)*s,z*scale,a*width,d*width) for x,y,z,a,d in rows]
    b.profile([t,t,t,t,(t,k,.36),(t,k,.75),k],
              [ash,ash,slate,ash,ash,ink] if not gob else [leather,leather,rawhide,leather,shadow,shadow],
              sections([(-.01,-.02,.91,.095,.089),(.01,-.02,.79,.117,.107),(.045,.005,.62,.10,.09),
                        (.04,.018,.542,.08,.075),(.067,.018,.505,.084,.075),(.05,.021,.434,.074,.064),
                        (.019,.027,.35,.052,.051)]))
    b.profile(k,[ink,leather,shadow,leather,leather,shadow,rawhide,leather],sections([
        (.025,.04,.058,.062,.054),(.014,.039,.113,.067,.061),(.013,.039,.139,.056,.052),(.01,.038,.159,.067,.059),
        (-.003,.035,.285,.08,.069),(.01,.03,.354,.071,.064),(.012,.03,.356,.085,.076),
        (.013,.029,.375,.086,.077),(.03,.024,.422,.081,.07)]))
    b.profile(k,[ink,rawhide,leather,leather,shadow],sections([
        (.061,.047,0,.127,.063),(.068,.047,.026,.133,.067),(.068,.047,.036,.13,.067),(.069,.047,.064,.123,.064),
        (.028,.04,.096,.084,.061),(.017,.038,.133,.057,.049)]),10,
        warp=lambda x,y,z,i,a:(x,y+.13*s*x,z+max(0,x-.105)*.125))
    for j in range(2):
        h=.19+j*.11
        b.profile(k,rawhide if gob else shadow,sections([
            (.004,.033,h,.08+j*.006,.070+j*.006),(.004,.033,h+.027,.082+j*.005,.073+j*.004)]),
            8,warp=lambda x,y,z,i,a:(x,y,z+cos(a)*.016*(-1 if j else 1)))
        b.stud(k,brass, (.045*width,(sy+.096*width)*s,(h+.016)*scale),.012*width,(.6,s*.8,0),5)

def sword(b,w,grip,tilt,reach,scale):
    """Swept falchion with forged bevels, dark fuller and hooked quillons."""
    pivot=Vector(grip)
    u=Vector((cos(tilt),0,sin(tilt)))
    v=Vector((-u.z,0,u.x))
    n=Vector((0,1,0))
    def p(a,h=0,d=0): return pivot + u*(a*scale)+v*(h*scale)+n*(d*scale)
    b.vein(w,shadow,[p(-.138),p(.099)],[.018*scale,.019*scale],7)
    b.vein(w,brass,[p(-.108),p(-.13),p(-.158),p(-.172)],[.019*scale,.037*scale,.027*scale,.009*scale],7,1)
    b.vein(w,brass,[p(.069,-.12),p(.11,-.094),p(.097,-.044),p(.095,0),p(.1,.06),p(.14,.105),p(.15,.087)],
           [r*scale for r in (.005,.015,.015,.032,.014,.015,.004)],6,1)
    for s in (-1,1): b.stud(w,glint,p(.095,0,.025*s),.014*scale,(0,s,0))
    rows=[]
    for t,rise,width in [(0,0,.031),(.12,.001,.039),(.45,.006,.041),(.72,.040,.054),(.86,.073,.043),(.99,.139,.002)]:
        rings=[]
        for h,d in [(-1,0),(-.7,-.01),(.18,-.014),(.29,-.011),(.55,-.014),(1,0),(.55,.014),(.29,.011),(.18,.014),(-.7,.01)]:
            rings.append(p(.102+t*(reach/scale-.102),rise+h*width,d*(.23 if t>.98 else 1)))
        rows.append(rings)
    b.stitch(rows,w,(silver,steel,iron,iron,steel,steel,iron,iron,steel,silver),1,True)

def arm(b,s,gob):
    upper='UpperArm'+('L' if s>0 else 'R')
    fore='Forearm'+upper[-1]
    shoulder='Shoulder'+upper[-1]
    scale=.79 if gob else 1
    y=.22 if gob else .26
    z=.878 if gob else 1.357
    x=.077 if gob else .047
    grip=Vector((.265 if gob else .221,s*(.226 if gob else .267),.447 if gob else .707))
    def xyz(a,d,h):
        return Vector((x+a*scale,(y+d*scale)*s,z+h*(.666 if gob else 1)))
    b.vein([(shoulder,upper,.6),upper,upper,upper,(upper,fore,.45),fore,fore,fore],
           olive if gob else ash,
           [xyz(0,-.032,.021),xyz(0,0,-.06),xyz(.014,.018,-.146),xyz(.028,.028,-.256),xyz(.032,.037,-.353),xyz(.092,.026,-.438),
            grip+Vector((-.054,0,.079))*scale,grip],
           [r*scale for r in (.067,.088,.079,.06,.059,.057,.041,.039)],9)
    b.vein(upper,moss if gob else slate,[xyz(.018,.022,-.176),xyz(.022,.022,-.211)],
           [.08*scale,.075*scale],8)
    # Flared vambrace with a welt along each end.
    a=xyz(.071,.029,-.415)
    d=grip+Vector((-.024,0,.047))*scale
    b.vein(fore,leather,[a,a.lerp(d,.32),d],[.078*scale,.076*scale,.053*scale],8)
    for u,r in ((.025,.081),(.826,.059)):
        b.vein(fore,rawhide,[a.lerp(d,u),a.lerp(d,u+.106)],[r*scale,(r-.002)*scale],8)
    # Under-palm, articulated fingers wrapped over the steel tang, opposed thumb.
    tilt=.55 if s<0 else .32
    u=Vector((cos(tilt),0,sin(tilt)))
    v=Vector((-u.z,0,u.x))
    n=Vector((0,s,0))
    def hand(x,y,z): return grip+(u*x+n*y+v*z)*scale
    b.vein(fore,olive if gob else shadow,[hand(-.064,.004,.024),hand(.001,.012,.022),hand(.053,.005,.007)],
           [(.036*scale,.046*scale),(.043*scale,.041*scale),(.021*scale,.027*scale)],7)
    for i in range(4):
        dx=.04-i*.026
        b.vein(fore,olive if gob else leather,[hand(dx,.032,.016),hand(dx,.042,-.012),hand(dx,.022,-.036),hand(dx,-.008,-.029)],
               [scale*r for r in (.015,.015,.013,.009)],5)
    b.vein(fore,olive if gob else leather,[hand(.027,-.016,.037),hand(.053,-.037,.005),hand(.025,-.03,-.021)],
           [scale*r for r in (.024,.019,.013)],6)
    if not gob or s<0:
        sword(b,fore,grip,tilt,.693 if gob else (.60 if s>0 else .86),scale)
    # Asymmetric lapped shoulder lame and brass studs.
    if s>0 or not gob:
        r=scale*(1.15 if gob else .97 if s>0 else .87)
        w=(upper,shoulder,.59)
        b.profile(w,[brass,iron if gob else leather,steel if gob else rawhide,iron if gob else leather],
                  [(x,(y+.003)*s,z+zz*r,aa*r,dd*r) for zz,aa,dd in
                   [(-.069,.111,.094),(-.055,.117,.101),(.041,.115,.094),(.078,.09,.079),(.099,.058,.045)]],
                  10,1,warp=lambda x,y,z,i,a:(x,y,z-.035*s*sin(a)))
        for j in (-1,0,1):
            b.stud(w,brass,(x+.11*r*cos(j*.59),s*(y+.096*r*sin(j*.59)),z-.027*r-.035*sin(j*.59)),.011*r,
                   (cos(j*.59),s*sin(j*.59),0),5)

def belt(b,gob):
    a=.146 if gob else .164
    y=.16 if gob else .19
    h=.577 if gob else .914
    x=.018
    r=.82 if gob else 1
    b.profile(P,[rawhide,shadow,rawhide],[(x,0,h+z*r,a,y) for z in (-.048,-.039,.031,.039)],14,1)
    def p(d,z,offset=.01):
        return Vector((x+a+offset,d*r,h+z*r))
    b.vein(P,brass,[p(i,j) for i,j in [(-.05,-.034),(-.05,.034),(.05,.034),(.05,-.034),(-.052,-.034)]],
           [.009*r]*5,5,1)
    b.vein(P,glint,[p(-.051,0),p(.009,0)],[.006*r,.005*r],5,1)
    b.profile(P,[leather,rawhide,shadow],[(x+.098,.135*r,h+z*r,u*r,v*r) for z,u,v in
        [(-.139,.038,.04),(-.106,.058,.06),(-.041,.057,.055),(.018,.038,.043)]],8,
        warp=lambda x,y,z,i,t:(x-.045*sin(t),y,z))
    b.stud(P,brass,(x+.157,.127*r,h-.064*r),.012*r)
    for j in (-1.08,-.69,.53):
        b.stud(P,brass,(x+a*cos(j),y*sin(j),h),.01*r,(cos(j),sin(j),0),5)

def bandit_hood(b):
    # Face framed by a deep arched opening with a stitched raised hem.
    b.profile(H,['462b24','996046','bc8360','a86c49','693827'],[
        (.098,0,1.50,.062,.055),(.102,0,1.552,.081,.073),(.10,0,1.592,.099,.09),
        (.092,0,1.617,.098,.088),(.087,0,1.657,.11,.094),(.064,0,1.713,.079,.074)],14)
    for s in (1,-1):
        def q(*args):return [(x,y*s,z) for x,y,z in args]
        b.vein(H,'432721',q((.19,.011,1.604),(.184,.043,1.610),(.151,.079,1.616)),[.009,.019,.008],7)
        b.vein(H,'eed8ae',q((.198,.017,1.605),(.199,.04,1.609),(.182,.063,1.613)),[.002,.008,.002],6)
        b.stud(H,'231c17',(.204,.038*s,1.609),.007)
        b.vein(H,ink,q((.192,.008,1.615),(.189,.047,1.631),(.152,.081,1.627)),[.006,.011,.003],6)
    # Scarf pulled over the bridge of the nose. Vary every fold.
    b.profile(H,[wine,'963037',rose,'842433',rose],[
        (.084,0,1.452,.088,.086),(.095,0,1.496,.098,.082),(.10,0,1.532,.111,.089),(.10,0,1.54,.105,.089),
        (.096,0,1.573,.117,.105),(.095,0,1.59,.125,.107)],16,warp=lambda x,y,z,i,t:
        (x,y,z+.012*sin(t*2+i*.6)+(.02 if i<4 else .008)*(cos(t*2)-1)))
    rows=[]
    cord=[]
    for i in range(17):
        t=(i-8)/8*pi*.54
        k=sin(t); v=cos(t)
        y=.13*k
        z=1.5+.174*v
        x=.128+.108*v**4
        cord.append((x+.002,y,z))
        profile=[(x-.05,y*.88,z-.019),(x,y,z),(x+.003,y*1.044,z+.011),(x-.019,y*1.09,z+.032),
                 (.082,y*1.21,z+.108),(-.046,y*1.14,z+.112),(-.148,y*.81,z+.066),
                 (-.184,y*.57,z-.002),(-.101,y*.54,z-.054),(.001,y*.73,z-.062)]
        rows.append(profile)
    b.stitch(rows,H,(ink,rawhide,leather,ash,ash,slate,ash,ash,ink,ink))
    b.vein(H,rawhide,cord,[.006]*17,5)
    b.profile([C,C,(C,N,.64),N,N],[ash,slate,ash,slate],[
        (.036,0,1.34,.198,.237),(.039,0,1.386,.205,.234),(.045,0,1.426,.185,.2),
        (.042,0,1.481,.186,.196),(.047,0,1.522,.156,.155)],16,warp=lambda x,y,z,i,t:
        (x,y,z-.068*max(0,cos(t))**4+.023*sin(t*2+i)))
    b.profile(H,ash,[(-.03,0,1.437,.11,.1),(-.064,0,1.53,.115,.127),(-.061,0,1.637,.112,.103),(-.017,0,1.727,.087,.068)],12)
    b.stud(C,brass,(.214,.117,1.36),.039,(.85,.48,.1),10)
    b.stud(C,wine,(.239,.135,1.365),.02,(.85,.48,.1),8)

def build_mob_bandit():
    b=Tailor('mob_bandit',make_biped_bones(h=1.78,shoulder_w=.26,hip_w=.13,hunch=.05))
    for s in (-1,1):
        boot(b,s,False)
        arm(b,s,False)
    b.profile([P,P,S,S,(S,C,.55),C,C,N],[shadow,leather,leather,leather,rawhide,leather,shadow],[
        (0,0,.784,.149,.178),(.009,0,.915,.145,.173),(.019,0,1.005,.149,.166),(.019,0,1.066,.133,.152),
        (.037,0,1.18,.149,.2),(.055,0,1.269,.155,.228),(.051,0,1.379,.134,.228),(.059,0,1.51,.074,.084)],14)
    b.profile(P,[wine,rose,wine],[(.013,0,.86,.168,.189),(.014,0,.929,.17,.193),(.01,0,.956,.163,.191),(.019,0,.994,.158,.177)],16,
              warp=lambda x,y,z,i,t:(x,y,z+.019*sin(t*2+i*.4)))
    belt(b,False)
    # Coat split front/back with a wind-lifted, pleated cloak.
    for s in (-1,1):
        rows=[]
        for i in range(8):
            t=(.08+i*.13)*pi
            r=sin(17*t)*.012
            rows.append([(.18*cos(t),s*.188*sin(t),.89),(.208*cos(t)+r,s*.222*sin(t),.69),
                (.219*cos(t-.23)+r-.028,s*.252*sin(t),.596+.085*cos(t)),(.2*cos(t-.23)+r-.024,s*.237*sin(t),.597+.085*cos(t)),
                (.152*cos(t),s*.145*sin(t),.88)])
        b.stitch(rows,P,(leather,shadow,rawhide,ink,shadow))
    rows=[]
    for i in range(25):
        t=i/12-1
        r=.04*sin(16*t+.6)+.014*sin(31*t)
        x=-.498+r+.138*t*t-.041*t
        z=.463+.18*t*t+.06*sin(7*t)+r
        y=t*.291
        rows.append([(-.068,.208*t,1.437),(-.19+.067*t*t+r*.42,.25*t,1.184),(-.256+r,.284*t,.887),
            (x+.016,y,z+.032),(x,y,z),(x+.022,y,z+.011),(-.219+r,.284*t,.895),(-.131+r*.45,.25*t,1.2),(-.052,.208*t,1.428),(x+.038,y,z+.038)])
    # Sweep lengthways so each tier bends into its own bone.
    b.stitch(list(map(list,zip(*[[row[i] for i in (0,1,2,3,4)] for row in rows]+
                               [[row[i] for i in (8,7,6,9,5)] for row in reversed(rows)]))),
             [C,(S,C,.47),P,P,P],[ash,ash,ash,wine])
    # Crossbelt with brass slide and rivets.
    b.vein([S,S,(S,C,.7),C,C],shadow,[(.066,-.111,.945),(.175,-.061,1.095),(.211,.029,1.20),(.202,.119,1.289),(.065,.146,1.431)],
           [(.036,.024)]*5,8)
    for x,y,z in ((.22,.001,1.17),(.225,.032,1.201),(.221,.061,1.23)):
        b.stud(C,brass,(x,y,z),.01)
    # Crimson knot streaming behind the hip.
    b.stitch([[(-.002,-.174,.916),(.11,-.16,.917),(.11,-.147,.934),(0,-.164,.933)],
              [(-.061,-.216,.764),(.053,-.207,.759),(.054,-.196,.756),(-.06,-.204,.767)],
              [(-.174,-.243,.61),(-.072,-.246,.567),(-.066,-.238,.57),(-.174,-.234,.61)],
              [(-.316,-.219,.532),(-.241,-.248,.443),(-.239,-.241,.446),(-.315,-.213,.535)]],
              P,[rose,wine,rose])
    bandit_hood(b)
    return b.end('Highway Bandit')

def goblin_face(b):
    # Project the heavy lower jaw ahead of the neck, hollow the temple,
    # and cut the muzzle into a narrow lip and a forward-pointing bridge.
    b.profile(H,[moss,'748b4d','93a75c','596439','73874a',olive,moss,olive,olive],[
        (.185,0,.904,.076,.064),(.211,0,.92,.09,.074),(.207,0,.954,.11,.084),
        (.198,0,.969,.109,.089),(.191,0,.982,.121,.093),(.184,0,1.011,.116,.098),
        (.167,0,1.036,.11,.118),(.153,0,1.069,.117,.121),(.145,0,1.116,.131,.115),
        (.133,0,1.174,.092,.099)],16,warp=lambda x,y,z,i,a:
        (x,y,z+.014*abs(sin(a)) if i<5 else z))
    b.profile(H,[moss,lime,olive,lime],[
        (.342,0,.99,.011,.009),(.323,0,1.004,.032,.026),(.309,0,1.024,.033,.031),
        (.28,0,1.056,.024,.022),(.256,0,1.094,.015,.019)],8)
    b.vein(H,ink,[(.254,-.073,.99),(.294,-.051,.98),(.31,0,.969),(.294,.051,.98),(.254,.073,.99)],
           [.003,.007,.009,.007,.003],6)
    for s in (-1,1):
        def q(*args): return [(x,s*y,z) for x,y,z in args]
        # Swept auricle, rim, recessed bowl, pointed tip.
        ears=[
           [(.173,.095,1.106),(.163,.109,1.087),(.172,.108,1.052),(.161,.098,.994),(.131,.106,1.01),(.098,.092,1.061),(.121,.094,1.099)],
           [(.151,.167,1.122),(.157,.173,1.099),(.124,.159,1.069),(.15,.168,1.037),(.108,.156,1.033),(.067,.152,1.082),(.094,.161,1.11)],
           [(.066,.258,1.136),(.066,.26,1.126),(.045,.244,1.106),(.058,.237,1.081),(.029,.232,1.089),(.017,.244,1.111),(.028,.255,1.122)],
           [(-.063,.342,1.192),(-.061,.341,1.186),(-.062,.34,1.182),(-.064,.337,1.179),(-.066,.338,1.182),(-.068,.34,1.185),(-.067,.341,1.191)]]
        b.stitch([q(*row) for row in ears],H,(lime,'825238','9e6b45',olive,moss,olive,olive))
        # Brow ridge and orbital recess, lower eyelid and zygomatic arch.
        b.vein(H,moss,q((.271,.014,1.055),(.255,.057,1.064),(.215,.099,1.068)),[.015,.032,.021],7)
        b.vein(H,'252018',q((.279,.021,1.05),(.264,.058,1.058),(.22,.097,1.072)),[.011,.031,.012],8)
        b.vein(H,'ffb02c',q((.288,.026,1.048),(.29,.052,1.054),(.26,.078,1.066)),[.003,.014,.002],8,1)
        b.vein(H,ink,q((.302,.052,1.044),(.304,.052,1.054),(.302,.052,1.065)),[.002,.006,.003],5)
        b.vein(H,olive,q((.263,.015,1.068),(.274,.056,1.089),(.229,.098,1.099),(.171,.123,1.09)),[.016,.025,.029,.006],7)
        b.vein(H,lime,q((.282,.012,1.07),(.29,.053,1.091),(.235,.112,1.104)),[.005,.011,.005],6)
        b.vein(H,olive,q((.274,.033,1.029),(.257,.079,1.032),(.226,.102,1.049),(.165,.119,1.058)),
               [.007,.022,.024,.009],7)
        b.vein(H,moss,q((.257,.043,1.019),(.267,.064,1.005),(.241,.075,.988)),[.009,.01,.004],5)
        b.stud(H,moss,(.331,.022*s,1.007),.008,(.62,.78*s,-.35),5)
        b.vein(H,bone,q((.287,.054,.954),(.312,.055,.973),(.326,.059,1.005),(.319,.063,1.033)),[.013,.015,.009,.001],7,1)
        b.vein(H,bone,q((.301,.026,.978),(.315,.026,.96)),[.007,.002],5,1)
    # Copper ear ring on the sword side.
    pts=[(.118+.024*cos(i*pi/6),-.161+.018*cos(i*pi/6),1.026+.036*sin(i*pi/6)) for i in range(13)]
    b.vein(H,brass,pts,[.0065]*len(pts),5,1)
    # Seamed nasal helm with raised bronze rim, trove of horn tips.
    b.profile(H,[brass,iron,steel,iron],[(.135,0,1.096,.153,.14),(.135,0,1.114,.156,.145),
        (.13,0,1.17,.146,.135),(.125,0,1.214,.104,.098),(.12,0,1.235,.047,.043)],14,1,
        warp=lambda x,y,z,i,t:(x,y,z+.016*cos(t) if i<2 else z))
    b.vein(H,brass,[(.288,0,1.101),(.281,0,1.17),(.214,0,1.225),(.124,0,1.244),(.032,0,1.206),(-.017,0,1.146)],
           [.009,.016,.013,.014,.012,.006],6,1)
    for s in (-1,1):
        for j in (.47,.89,1.32):
            b.stud(H,brass,(.13+.151*cos(j),s*.138*sin(j),1.133+.015*cos(j)),.009,(cos(j),s*sin(j),0),5)
        horn=q((.12,.105,1.158),(.122,.149,1.168),(.105,.202,1.204),(.112,.222,1.255),(.146,.208,1.311),(.188,.188,1.351))
        b.vein(H,bone,horn,[.047,.044,.034,.024,.013,.0015],8,1)
        b.vein(H,brass,horn[:2],[.057,.049],8,1)
        b.vein(H,leather,[Vector(horn[1]).lerp(Vector(horn[2]),t) for t in (.08,.23)],[.046,.043],8,1)

def buckler(b):
    # Riveted hide facing, dished forged boss and perimeter binding.
    w='ForearmL'
    c=Vector((.313,.245,.485))
    n=Vector((.747,.657,.063)).normalized()
    u=Vector((-n.y,n.x,0)).normalized()
    v=n.cross(u)
    def p(r,t,h): return c+r*(cos(t)*u+sin(t)*v)+h*n
    def ring(r,h):return [p(r,i*pi/10,h) for i in range(20)]
    b.stitch([ring(r,h) for r,h in ((.065,.006),(.165,-.021),(.174,-.011),(.174,.011),(.164,.02),(.15,.019),(.145,.014),(.076,.04),(.067,.053),(.038,.081),(.015,.086))],
        w,[shadow,leather,iron,steel,brass,iron,leather,brass,iron,steel],1)
    for j in range(10):
        a=j*pi/5
        b.stud(w,brass,p(.137,a,.019),.009,n,5)
        if j%2==0:
            b.stitch([[p(r,a+dt,h+d) for dt,d in [(-wid,0),(0,.01),(wid,0),(0,-.008)]]
                      for r,h,wid in [(.069,.046,.226),(.096,.035,.106),(.125,.024,.006)]],
                     w,rawhide,1,True)
    b.stud(w,brass,p(0,0,.081),.021,n,8)
    b.vein(w,leather,[p(.104,pi/2,-.011),(.265,.223,.444),p(.119,-pi/2,-.012)],[.018,.018,.018],6)

def build_mob_goblin():
    b=Tailor('mob_goblin',make_biped_bones(h=1.18,shoulder_w=.21,hip_w=.1,hunch=.09))
    for s in (-1,1):
        arm(b,s,True)
        boot(b,s,True)
    b.profile([P,P,S,S,(S,C,.5),C,C,N],[shadow,leather,leather,leather,rawhide,leather,moss],[
        (0,0,.484,.112,.132),(.014,0,.552,.126,.154),(.026,0,.651,.116,.134),(.04,0,.704,.116,.132),
        (.06,0,.775,.151,.175),(.073,0,.842,.156,.203),(.078,0,.91,.116,.177),(.139,0,1.037,.091,.101)],14)
    # Shingled leather skirt with a notched dyed loin panel.
    for i in range(11):
        a=2*pi*i/11
        rows=[]
        z=.413+.022*cos(a*3) if i else .324
        for h,r,span in [(.568,.145,.322),(.469,.172,.276),(z,.18,.191)]:
            rows.append([(.014+(r+d)*cos(a+t)+.042*min(0,cos(a+t))**2,(r+d+.026)*sin(a+t),h+dz) for t,d,dz in
                         [(-span,0,0),(0,.009,-.014),(span,0,0),(span,-.013,.006),(0,-.012,.004),(-span,-.013,.006)]])
        b.stitch(rows,P,[wine,rose] if not i else [shadow,leather],0)
    belt(b,True)
    b.vein([S,S,C,C,C],shadow,[(.065,-.091,.605),(.154,-.07,.7),(.232,.014,.82),(.198,.116,.87),(.083,.194,.91)],
           [(.039,.021)]*5,8)
    for y,z in ((.031,.831),(.002,.803),(-.03,.772)):
        b.stud(C,brass,(.243-.66*abs(z-.818),y,z),.009)
    # One high, spurred shoulder with a hook of tusk.
    b.vein(('UpperArmL','ShoulderL',.59),bone,[(.067,.259,.91),(.051,.298,.972),(.037,.311,1.019)],[.024,.018,.001],7,1)
    # Frayed burgundy gorget, brass pin, sewn shoulder wrap.
    b.profile([C,C,C,(C,N,.31)], [wine,'993934',wine],[
        (.084,0,.878,.142,.181),(.081,0,.905,.148,.197),(.099,0,.94,.139,.169),(.109,0,.973,.114,.118)],
        16,warp=lambda x,y,z,i,t:(x,y,z-.045*max(0,cos(t))**2+.017*sin(t*2+.45*i)))
    b.stud(C,brass,(.213,-.094,.867),.021,(.89,-.45,.1),8)
    w=('UpperArmR','ShoulderR',.55)
    b.profile(w,[rawhide,leather,shadow],[(.082,-.228,.817,.084,.082),(.081,-.227,.832,.087,.088),
        (.078,-.216,.91,.09,.087),(.071,-.192,.952,.052,.056)],10,
        warp=lambda x,y,z,i,t:(x,y,z+.026*sin(t)))
    for j in (-1,0,1):
        b.stud(w,brass,(.08+.086*cos(j*.73),-.227+.084*sin(j*.73),.853+.026*sin(j*.73)),.0075,
               (cos(j*.73),sin(j*.73),0),5)
    goblin_face(b)
    buckler(b)
    return b.end('Goblin Marauder')
