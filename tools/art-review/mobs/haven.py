"""Original portraits in the Haven Crossing roster order. +X gaze, metre scale."""
from raiders import Tailor,boot,make_biped_bones,cos,sin,pi,Vector
from math import exp
# skin, shadow, hair, coat, light, lining, belt fitting
dyes={
 'aldric':('ca906e','8e5041','c5b49c','213945','355564','83362c','e2af57'),
 'bramble':('9e5f40','71392d','3b211f','923d22','bd6134','214943','ebc872'),
 'thoren':('c48861','844532','874025','47312c','7c4933','9c3524','c38948'),
 'elara':('e1a17c','a25849','723323','29466a','3e6c98','517a83','caab6a'),
 'garrick':('b67b55','814738','41312a','435366','80909d','1d564c','d9b67b'),
 'vael':('8d563e','603528','bcb7a7','393c39','666057','742931','c0c6c3')}
H,C,S,P,N='Head','Chest','Spine','Pelvis','Neck'
dark='281e20';steel='536370';linen='d6c19b';leather='563125'
def face(b,id,skin,low,hair,body,light,accent,trim):
    woman=id in ['elara','bramble']
    broad=id in ['thoren','garrick']
    beard=id in ['thoren','aldric','garrick']
    width=.099 if woman else .115 if broad else .106
    x=.065
    def pt(dx,y,z):return (x+dx,y,z)
    b.profile([C,N,N,H],skin,[(.05,0,1.39,.078,.082),(.062,0,1.48,.068,.067),(.062,0,1.53,.059,.065),(.063,0,1.59,.068,.074)])
    # Asymmetric facial outline. Brow shelf, recessed sockets, high cheek plane and jaw.
    def warp(x,y,z,i,a):
        f=max(0,cos(a))
        if i==5:x-=.017*exp(-((abs(y)-.042)/.026)**2)*f
        return x,y,z-.012*(1-f) if i in [2,3,4] else z
    b.profile(H,[low,skin,skin,skin,skin,skin,skin,skin,hair,hair],[
        (x+dx,0,z,r,d*width) for dx,z,r,d in [
        (.065,1.492,.029,.31),(.039,1.511,.072,.55 if woman else .67),
        (.012,1.545,.092,.79 if woman else .89),(.002,1.58,.10,.88),
        (0,1.603,.109,1),(0,1.632,.102,.95),(-.002,1.657,.114,.96),
        (-.005,1.685,.112,.99),(-.012,1.724,.098,.9),(-.013,1.752,.063,.58),(-.013,1.762,.028,.26)]],20,warp=warp)
    b.profile(H,[low,skin,skin],[(.183,0,1.581,.015,.018),(.185,0,1.596,.024 if not woman else .019,.021),(.17,0,1.628,.012,.012),(.164,0,1.656,.01,.011)],8)
    for s in (-1,1):
        def row(coords):return [(x+a,s*d,z) for a,d,z in coords]
        b.vein(H,low,row([(.0,width*.9,1.568),(-.007,width,1.6),(-.01,width+.008,1.644)]),[.011,.022,.009])
        b.vein(H,skin,row([(.005,width,1.572),(.008,width+.012,1.611),(-.012,width+.018,1.641),(-.026,width,1.65)]),[.006,.01,.009,.006],5)
        b.vein(H,low,row([(.101,.016,1.628),(.094,.043,1.632),(.074,.072,1.635)]),[.006,.015,.006])
        b.vein(H,'ebcfab',row([(.105,.022,1.629),(.101,.041,1.631),(.086,.064,1.635)]),[.002,.008,.002])
        b.stud(H,'243230',pt(.107,.039*s,1.631),.007,(1,s*.2,0))
        b.stud(H,'f7e4bc',pt(.113,.038*s,1.634),.002,(1,s*.2,0),4)
        b.vein(H,dark,row([(.106,.016,1.632),(.102,.04,1.64),(.083,.069,1.635)]),[.001,.003,.0015],5)
        b.vein(H,hair if id!='vael' else dark,row([(.115,.011,1.648),(.108,.033,1.653),(.095,.061,1.66),(.064,.083,1.645)]),[.005,.011 if not woman else .007,.007,.002])
        b.vein(H,low,row([(.103,.001,1.551),(.102,.018,1.552),(.095,.033,1.549)]),[.004,.005,.001],5)
        b.vein(H,dark,row([(.107,0,1.548),(.106,.019,1.548),(.096,.035,1.548)]),[.0015,.002,.001],5)
        if beard:
            length={'thoren':.166,'aldric':.105,'garrick':.045}[id]
            for j in range(6):
                t=j/5
                b.vein(H,hair if j%2 else {'thoren':'672d1b','aldric':'918172','garrick':'352721'}[id],
                    row([(.092-.071*t*t,.013+.083*t,1.536+.068*t*t),(.109-.062*t*t,.009+.075*t,1.502+.05*t*t),
                         (.119-.042*t*t,.008+.055*t,1.503-length*.62+.03*t*t),(.107-.033*t,.003+.055*t,1.49-length+length*.49*t*t)]),
                    [.012,.025,.019,.002],6)
            b.vein(H,hair,row([(.122,.001,1.57),(.121,.025,1.566),(.109,.05,1.546),(.109,.064,1.508)]),[.009,.015,.016,.003],7)
    def hairline(x,y,z,i,a):return x,y,z-(1-max(0,cos(a)))**2*[.158,.10,.062,.019,0][i]
    b.profile(H,hair,[(.054,0,1.682,.118,width+.007),(.053,0,1.71,.126,width+.013),(.044,0,1.745,.106,width),(.048,0,1.772,.071,.078),(.054,0,1.787,.02,.024)],16,warp=hairline)
    if id in ['elara','vael','garrick','thoren']:
        for j in range(-5,6):
            t=j/5
            b.vein(H,hair,[(.167-.07*t*t,t*.093,1.671-.037*t*t),(.158-.066*t*t,.1*t,1.723),(.088-.04*t*t,t*.112+.019,1.77-.051*t*t),(-.025,t*.095+.02,1.737-.032*t*t),(-.083,t*.061,1.647-.032*t*t)],[.002,.021,.025,.028,.008],6)
    if id in ['elara','vael']:
        for s in [-1,1]:
            for j in range(3):
                b.vein(H,hair,[(.096-j*.052,.09*s,1.696),(.104-.055*j,.105*s,1.62),(.09-.065*j,.108*s,1.547),(.108-.092*j,.12*s,1.467),(.153-.125*j,.125*s,1.363)],[.017,.023,.022,.022,.002],6)
        if id=='elara':
            for j in range(10):
                b.vein(H,hair if j%3 else '964a2f',[(-.08,.016*(-1)**j,1.68-.043*j),(-.115-.006*j,-.017*(-1)**j,1.643-.043*j),(-.12-.007*j,.017*(-1)**j,1.597-.043*j)],[.039-j*.002,.045-j*.002,.027-j*.002],7)
            b.vein(H,trim,[(-.179,0,1.259),(-.18,0,1.23)],[.032,.029],8,1)
    if id in ['aldric','bramble']:
        b.profile(H,[dark,trim,accent,body,light,body],[(.05,0,1.675,.135,.119),(.05,0,1.686,.14,.124),(.05,0,1.692,.14,.125),(.05,0,1.728,.144,.129),(.045,0,1.739,.17,.146),(.02,.023,1.78,.151,.123),(.006,.03,1.812,.077,.071)],16,warp=lambda x,y,z,i,a:(x,y,z+sin(a)*.02))
        b.stud(H,trim,(.173,-.065,1.701),.024,(.92,-.44,0),8)
        if id=='bramble':
            for i in range(4):
                b.vein(H,accent if i%2 else trim,[(.17,-.077,1.714),(.122,-.129,1.763),(.055,-.14-.01*i,1.79+.04*i),(-.05,-.16,1.81+.046*i)],[.005,.014,.02,.001],6)
def haven(id):
    b=Tailor('npc_'+id,make_biped_bones(h=1.78,shoulder_w=.26,hip_w=.13,hunch=.05))
    skin,low,hair,body,light,accent,trim=dyes[id]
    face(b,id,*dyes[id])
    armor=id in ['garrick','vael']; robe=id in ['elara','aldric']
    smith=id=='thoren'
    width={'thoren':1.14,'elara':.85,'aldric':.95,'bramble':1.02}.get(id,1)
    for s in [-1,1]:
        boot(b,s,False)
        side='L' if s>0 else 'R'
        A,F,D='UpperArm'+side,'Forearm'+side,'Shoulder'+side
        wool=linen if smith else accent if armor else light
        def limb(rows):return [(x,y*s,z,r,r*.95) for x,y,z,r in rows]
        b.profile([(D,A,.54),A,A,A,A,(A,F,.36),F,F,F,F],[wool,wool,wool,wool,body,skin if smith else wool,skin if smith else body,leather,trim],
            limb([(.045,.199,1.414,.043),(.048,.237,1.38,.088),(.053,.25,1.298,.1 if smith else .085),
                  (.066,.277,1.216,.079),(.068,.285,1.144,.082),(.074,.296,1.101,.069),
                  (.088,.295,1.008,.065),(.113,.291,.93,.073),(.173,.282,.801,.049),(.18,.28,.782,.052)]),10)
        if armor:
            for z in [1.255,1.33]:
                b.profile((A,D,.47),[trim,body,light,body],limb([(.046,.277,z,.118),(.046,.273,z+.017,.119),(.046,.255,z+.066,.126),(.046,.246,z+.114,.096),(.046,.243,z+.15,.039)]),10,1,warp=lambda x,y,z,i,a:(x,y,z-.041*s*sin(a)))
                b.stud((A,D,.47),trim,(.169,.264*s,z+.05),.014)
        # articulated fingers and left thumb, hand at neutral carry
        glove=leather if armor or smith else skin
        b.profile(F,glove,limb([(.179,.282,.811,.04),(.19,.276,.76,.045),(.211,.274,.714,.05),(.211,.27,.689,.041)]),8)
        for j in range(4):
            x=.18+j*.023;z=.658-.008*min(j,3-j)
            b.vein(F,glove,[(x,.297*s,.714),(x+.002,.299*s,z+.028),(x+.006,.286*s,z),(x+.003,.255*s,z-.005)],[.014,.014,.012,.009],5)
        b.vein(F,glove,[(.213,.258*s,.752),(.253,.247*s,.711),(.251,.239*s,.68)],[.024,.019,.01],6)
    def fold(x,y,z,i,a):
        r=1+(.022+.018*(1-i/6))*sin(10*a+.2*i)
        return x*r,y*r,z+.012*sin(3*a+.4*i)
    b.profile([P,P,(P,S,.58),S,(S,C,.5),C,C,C,N],[body,body,body,body,light,light,body,accent],
      [(x,0,z,r*width,d*width) for x,z,r,d in [(0,.787,.149,.193),(.01,.9,.132,.163),(.016,1,.135,.158),(.025,1.096,.148,.181),(.046,1.203,.152,.208),(.047,1.299,.17,.223),(.05,1.371,.15,.235),(.044,1.436,.12,.185),(.055,1.468,.079,.102)]],20,warp=fold)
    length=.145 if robe else .47 if smith else .58 if not armor else .63
    b.profile(P,[accent,trim,body,body,light,body],
      [(x,0,z,r,d) for x,z,r,d in [(.019,length,.22,.29),(.019,length+.031,.222,.29),(.02,length+.043,.225,.29),(.01,length+.085,.217,.28),(.005,(length+.89)/2,.19,.248),(0,.814,.164,.221),(.01,.94,.144*width,.175*width)]],30,warp=fold)
    # Overlapping vertical gore with paired narrow gold selvedges.
    rows=[]
    for z,x,d in [(length+.027,.245,.093),((length+.89)/2,.219,.075),(.8,.18,.059),(.933,.164*width,.065)]:
        rows.append([(x-.018,-d,z),(x-.011,-d+.012,z),(x+.008,0,z),(x-.011,d-.012,z),(x-.018,d,z),(x-.035,0,z)])
    b.stitch(rows,P,(trim,accent,accent,trim,accent,accent))
    b.profile((P,S,.45),[trim,leather,trim],[(.011,0,z,.155*width,.193*width) for z in [.903,.913,.972,.981]],16,1)
    b.stud(S,trim,(.014+.155*width,0,.943),.046,n=8)
    b.stud(S,accent,(.035+.155*width,0,.943),.026,n=6)
    for s in [-1,1]:
        b.vein([C,C,C,S],leather if smith else trim,[(.108,.133*s,1.439),(.183*width,.126*s,1.321),(.205*width,.062*s,1.251),(.166*width,0,1.117)],[.022 if smith else .01]*4)
    if smith:
        b.stitch([[(x-.033,-d,z),(x+.018,0,z),(x-.033,d,z),(x-.07,0,z)] for x,d,z in [(.16,.118,1.38),(.212,.127,1.29),(.188,.14,1.16),(.17,.143,.985)]],[C,C,S,S],light)
    else:
        b.profile(C,[accent,trim,accent],[(.051,0,1.395,.169,.243),(.052,0,1.434,.16,.21),(.05,0,1.451,.131,.15),(.047,0,1.507,.107,.118)],18,warp=lambda x,y,z,i,a:(x,y,z-.08*cos(a)**3*(1-i/3)))
        b.stud(C,trim,(.212,-.067,1.35),.034,n=8)
    if id in ['aldric','bramble']:
        for i in range(2 if id=='bramble' else 1):
            y=.185*(-1)**i
            b.profile(P,[leather,light,leather,trim,leather],[(.078,y,z,r,r*.89) for z,r in [(.765,.035),(.792,.074),(.841,.077),(.883,.038),(.898,.035),(.922,.044)]],9)
            b.stud(P,trim,(.15,y,.833),.019,n=6)
    if id=='elara' or id=='aldric':
        # leather-bound folio with a contrasting page block and corner bands
        b.profile('ForearmL',[trim,body,linen,body,trim],[(.207,.348,z,.134,.043) for z in [.603,.615,.631,.796,.818,.827]],8,1,warp=lambda x,y,z,i,a:(x,y,z-.37*(x-.207)))
        b.stud('ForearmL',trim,(.206,.392,.717),.036,(0,1,0),6)
    if smith or armor:
        F='ForearmR'
        b.vein(F,leather,[(.134,-.261,.557),(.213,-.264,.7),(.348,-.266,.922)],[.022,.021,.02],8)
        b.stud(F,trim,(.134,-.261,.557),.032,(0,0,-1))
        if smith:
            b.profile(F,[steel,'84959c',steel],[(.354,-.264,z,r,d) for z,r,d in [(.863,.055,.116),(.877,.069,.122),(.974,.07,.132),(.989,.057,.119)]],8,1,hard=True)
        else:
            # narrow leaf blade, hammered guard
            b.vein(F,trim,[(.222,-.266,.906),(.296,-.266,.842),(.388,-.266,.801)],[.012,.022,.012],7,1)
            b.stitch([[(x+dx,-.266+dy,z-dx*.56) for dx,dy in [(r,0),(0,.012),(-r,0),(0,-.012)]] for x,z,r in [(.31,.862,.03),(.37,.971,.036),(.532,1.25,.023),(.598,1.367,.001)]],F,('ccd6da',steel,'abbac3','e1e5e5'),1,True)
    if id=='vael':
        for s in [-1,1]:
            for i in range(7):
                a=i*.21
                b.vein(C,linen if i%2 else 'ac967a',[(.06+.15*cos(a),s*.183*sin(a),1.41),(.06+.169*cos(a),s*.227*sin(a),1.371),(.062+.18*cos(a),s*.23*sin(a),1.304+.031*cos(i))],[.025,.019,.001],6)
    return b.end(id)
for key in dyes:
    globals()['build_npc_'+key]=lambda key=key:haven(key)
