import sys; sys.path.insert(0,'tools')
from common import *
import pickle
from shapely.affinity import affine_transform
P=pickle.load(open('plan.pkl','rb'))
r2=lambda v:round(v,2)
def pts(poly): return [[r2(x),r2(y)] for x,y in poly.exterior.coords][:-1]
L2FFL=12.5
model=dict(meta=dict(
    name='Furney Residence', builder='Keith Wing Custom Builders', architect='MSA Architecture + Interiors',
    sheet='2GL-5-9250 · Issue 01.14.26', city='New Braunfels, TX (Comal County)',
    sf=dict(l1=7110,l2=2140,living=9250,balcony=94,carport=358,entry=77,garage=1136,patio1=1131,patio2=825,unconditioned=3620,covered=12870),
    windows=66, storefronts=9, doors=44, l2ffl=L2FFL,
    # Kid's loft + front tower (bed 5) sit 2 risers up: 'LINE OF LOFT FIN FLR' on the rear elevation, 12' + 1'-6" stack
    # on the front, '2-6" RISERS UP' on sheet 4 (audit 12/02). Everything else on L2 is at 12'-6".
    l2raised=dict(ffl=13.5, zones=[[-17.2,3.0,8.5,38.5],[-8.8,-14.6,8.5,3.0]]),
    schedule=dict(windowUnits=66, windowSF=1002.5, storefronts=9, storefrontSF=979.5, storefrontLF=107.5,
                  extDoors=6, garageDoors=2, intDoors=36, pivot=1),
    # sheet 2 impervious cover table
    impervious=dict(drive=8637, flatwork=2078, garageSlab=1148, houseSlab=9495, total=21358)))
# ---------- rooms ----------
def clean_rooms(R,lvl):
    out=[];seen=set()
    for r in R:
        key=(r['name'],round(r['area']))
        if key in seen: continue
        seen.add(key)
        fin=r['finish'] or ''
        f='wood'
        if 'TILE' in fin: f='tile'
        elif 'CONC' in fin: f='conc'
        elif 'RUBBER' in fin: f='rubber'
        elif 'EPOXY' in fin: f='epoxy'
        nm=r['name'] or ''
        if any(k in nm for k in ('BATH','PWDR')) and f=='wood': f='tile'
        if 'UTILITY' in nm: f='tile'
        clg=r['clg'] or (11.0 if lvl==1 else 10.0)
        if clg>15: clg=11.0
        out.append(dict(lvl=lvl,name=nm.title().replace("'S","'s") if nm else '',finish=f,clg=r2(clg),vaulted=r['vaulted'],woodClg=r['woodClg'],poly=[[r2(x),r2(y)] for x,y in r['poly']][:-1],area=r['area']))
    return out
rooms=clean_rooms(P['r1'],1)+clean_rooms(P['r2'],2)
# ---- room corrections from the plan audit (12/02) ----
from shapely.geometry import box as _box
def _P(r): return Polygon(r['poly']).buffer(0)
def _set(rm, g):
    g=g.buffer(0)
    if g.geom_type!='Polygon': g=max(getattr(g,'geoms',[g]),key=lambda q:q.area)
    rm['poly']=[[r2(x),r2(y)] for x,y in g.exterior.coords][:-1]; rm['area']=round(g.area,1)
def _find(name,lvl=1): return [r for r in rooms if r['lvl']==lvl and r['name']==name]
# Great Room / Kitchen split at the 22'-0" trim opening (X≈8.3), not by label Voronoi
_k=_find('Kitchen'); _g=_find('Great Room')
if _k and _g:
    U=unary_union([_P(r) for r in _k+_g])
    main=max(_k,key=lambda r:r['area'])
    _set(_g[0], U.intersection(_box(8.3,-100,200,100))); _set(main, U.intersection(_box(-200,-100,8.3,100)))
    main['clg']=12.0
    for r in _k:
        if r is not main: rooms.remove(r)
# Foyer: one room (a bogus 14' opening at Y 33.2 split it)
_f=_find('Foyer'); _fu=[r for r in rooms if r['lvl']==1 and not r['name'] and _P(r).intersects(_box(12.6,27.3,26.6,38.9)) and _P(r).intersection(_box(12.6,27.3,26.6,38.9)).area>0.6*_P(r).area]
if _f:  # sheet 3: foyer runs from the gallery opening (Y 27.3) to the SF09 entry wall (Y 38.9)
    _set(_f[0], unary_union([_P(r) for r in _f+_fu]+[_box(12.6,27.3,26.6,38.9)])); _f[0]['vaulted']=True; _f[0]['woodClg']=True
    for r in _fu: rooms.remove(r)
for r in _find('Game Room'): r['name']='Game Room + Golf Sim'
_m=_find('Mud Rm.')
if _m:
    g=_P(_m[0]); _set(_m[0], g.intersection(_box(-200,18,200,200)))
    hall=g.intersection(_box(-200,-200,200,18))
    if hall.area>20:
        rooms.append(dict(lvl=1,name='Stair Hall',finish='wood',clg=11.0,vaulted=False,woodClg=False,poly=[],area=0)); _set(rooms[-1],hall)
for r in rooms:
    if r['lvl']==2 and not r['name'] and r['area']>300: r['name']='Landing / Hall'
if not _find("Kid's Loft",2):
    rooms.append(dict(lvl=2,name="Kid's Loft",finish='wood',clg=10.0,vaulted=False,woodClg=False,poly=[[-8.6,-14.4],[8.3,-14.4],[8.3,5.8],[-8.6,5.8]],area=round(16.9*20.2,1)))
if not _find('Balcony',2):
    rooms.append(dict(lvl=2,name='Balcony',finish='tile',clg=10.0,vaulted=False,woodClg=False,poly=[[-8.4,-21.3],[5.8,-21.3],[5.8,-14.4],[-8.4,-14.4]],area=round(14.2*6.9,1)))
model['rooms']=rooms
# ---------- footprints ----------
def footprint(walls,gaps,close=1.2):
    U=unary_union(walls+[g['poly'].buffer(0.05) for g in gaps]).buffer(close).buffer(-close)
    polys=[Polygon(g.exterior) for g in getattr(U,'geoms',[U]) if g.geom_type=='Polygon']
    return unary_union(polys)
FP1=footprint(P['w1'],P['g1']); FP2=footprint(P['w2'],P['g2'])
FP2=unary_union([FP2,_box(-8.6,-14.4,8.3,5.8)])  # Kid's Loft (audit 12/02)
model['l2footprint']=[pts(g) for g in getattr(FP2,'geoms',[FP2]) if g.area>50]
# second-floor deck pieces at their two finish levels; open-to-below at the stair cut out
_RAISED=unary_union([_box(*z) for z in model['meta']['l2raised']['zones']])
_HOLE=_box(-27.6,3.0,-19.8,21.2)
def _ser(g):
    out=[]
    for q in getattr(g,'geoms',[g]):
        if q.geom_type!='Polygon' or q.area<4: continue
        out.append(dict(ext=pts(q),holes=[[[r2(x),r2(y)] for x,y in h.coords][:-1] for h in q.interiors]))
    return out
model['l2deck']=[dict(z=L2FFL,polys=_ser(FP2.difference(_RAISED).difference(_HOLE))),dict(z=model['meta']['l2raised']['ffl'],polys=_ser(FP2.intersection(_RAISED)))]
# ---------- walls ----------
_rr=pickle.load(open('roofraw.pkl','rb'))
_T=lambda p:((p[0]-2094.48)/9-68.913,(p[1]-982.08)/9-51.638)
BLUE=unary_union([LineString([_T(a),_T(b)]) for a,b in _rr['blue'] if min(a[0],b[0])>2050])
FP2B=unary_union([g.exterior for g in getattr(FP2,'geoms',[FP2])])
_BU=BLUE.buffer(0.75)
FBLUE=unary_union([Polygon(r) for g in getattr(_BU,'geoms',[_BU]) for r in g.interiors if Polygon(r).area>400])
BLUEB=BLUE.buffer(0.9)
FP2BB=FP2B.buffer(0.9)
print('FBLUE area',round(FBLUE.area))

def wall_info(w):
    mr=w.minimum_rotated_rectangle; c=list(mr.exterior.coords)
    e1=(c[1][0]-c[0][0],c[1][1]-c[0][1]); e2=(c[2][0]-c[1][0],c[2][1]-c[1][1])
    l1=math.hypot(*e1); l2=math.hypot(*e2)
    ax=e1 if l1>=l2 else e2; L=max(l1,l2); T=min(l1,l2)
    u=(ax[0]/L,ax[1]/L) if L>0 else (1,0)
    return mr.centroid, u, L, T
def room_at(x,y,lvl):
    for r in rooms:
        if r['lvl']==lvl and Polygon(r['poly']).contains(Point(x,y)): return r
    return None
def siding_rule(lvl,cx,cy,n):
    # Stone vs vertical wood siding per face, read off the four elevations (sheets 5-6, re-audited 12/02 with
    # material-coded orthographic renders laid over each sheet).
    nx,ny=n
    south=ny>0.7; north=ny<-0.7; east=nx>0.7; west=nx<-0.7
    if lvl==2:
        if north: return 'stone' if (-37.8<cx<-22.0) or (-8.7<cx<5.9) else 'siding'   # Bed 3 gable + kid's-loft balcony wall
        if west: return 'siding' if (-13.8<cy<16.6) or cy>23.5 else 'stone'   # media-room wall under the metal shed + tower side; Bed 3 + stair hall stone
        if east: return 'siding' if cy>8.5 else 'stone'           # tower side siding; loft / Bed 3 east faces stone
        if south: return 'siding' if (-9.4<cx<7.4) or (-46.5<cx<-36.4) else 'stone'   # tower (x -9.3..6.1 on sheet 5) + media-room front
        return 'siding'
    if south and -10.6<cx<7.4: return 'siding'      # tower
    if south and 7.2<cx<14.5: return 'siding'       # shed west of the entry
    if south and 27.6<cx<33.6: return 'siding'      # shed east of the entry (bay between entry and study gables)
    if south and 50.5<cx<66.7: return 'siding'      # primary bath/closet wing front (steam bump-out is stone)
    if north and 49<cx<66.7: return 'siding'        # primary bath rear
    if north and 28<cx<34.5: return 'siding'
    if north and -23.0<cx<-9.6: return 'siding'     # den rear incl. the storefront's header (sheet 6)
    if north and 5.5<cx<9.8: return 'siding'        # strip beside the great-room doors (sheet 6)
    if east and cx>65.5 and 15.8<cy<28: return 'siding'   # primary bath east wall + gable (sheet 6 right elev.)
    return 'stone'
walls=[]
def add_walls(W,G,lvl,FP,Ulist):
    U=unary_union(W)
    for w in W:
        cen,u,L,T=wall_info(w)
        n=(-u[1],u[0]); post=L<1.6*T and L<2.6
        ext=False; out=None
        if not post:
            # roof-plan wall outline (blue dashed on sheet 7) marks the exterior envelope
            REFB = BLUEB if lvl==1 else FP2BB
            REFP = FBLUE if lvl==1 else FP
            for s in (-1,1):
                fx,fy=cen.x+n[0]*s*T/2, cen.y+n[1]*s*T/2
                seg=LineString([(fx-u[0]*L*0.45,fy-u[1]*L*0.45),(fx+u[0]*L*0.45,fy+u[1]*L*0.45)])
                if seg.intersection(REFB).length > 0.6*seg.length:
                    pin=Point(cen.x+n[0]*s*(T/2+0.6),cen.y+n[1]*s*(T/2+0.6))
                    pout=Point(cen.x-n[0]*s*(T/2+0.6),cen.y-n[1]*s*(T/2+0.6))
                    if not REFP.contains(pin) and REFP.contains(pout): ext=True; out=(n[0]*s,n[1]*s); break
            for s in (-1,1) if not ext else ():
                hits=0
                for off in (-0.25,0,0.25):
                    ox=cen.x+u[0]*L*off; oy=cen.y+u[1]*L*off
                    a=(ox+n[0]*s*(T/2+0.1),oy+n[1]*s*(T/2+0.1)); b=(ox+n[0]*s*150,oy+n[1]*s*150)
                    if LineString([a,b]).intersects(U.difference(w.buffer(0.02))): hits+=1
                if hits<=1: ext=True; out=(n[0]*s,n[1]*s); break
        # heights from rooms on each side
        hs=[]
        for s in (-1,1):
            r=room_at(cen.x+n[0]*s*(T/2+0.8),cen.y+n[1]*s*(T/2+0.8),lvl)
            if r: hs.append(min(r['clg'],14.0))
        h=max(hs) if hs else (11.0 if lvl==1 else 10.0)
        if lvl==1 and h<11: h=11.0
        if lvl==2: h=10.0
        if post: h=11.0
        mat='int'
        if ext: mat=siding_rule(lvl,cen.x,cen.y,out)
        if post: mat='stone'
        walls.append(dict(lvl=lvl,r=[r2(cen.x),r2(cen.y),round(u[0],4),round(u[1],4),r2(L),r2(T)],poly=pts(w),h=r2(h),ext=ext,n=[r2(out[0]),r2(out[1])] if out else None,mat=mat,post=post,t=r2(T)))
add_walls(P['w1'],P['g1'],1,FP1,None)
add_walls(P['w2'],P['g2'],2,FP2,None)
# ---- interior walls the roof-plan outline mislabels as exterior (2nd-floor walls drawn dashed over 1st-floor partitions) ----
_RP={1:[],2:[]}
for _r in rooms: _RP[_r['lvl']].append((Polygon(_r['poly']).buffer(0),_r['name']))
def _room_at(x,y,l):
    for g,nm in _RP[l]:
        if g.contains(Point(x,y)): return nm or 'room'
    return None
_fixed=0
for w in walls:
    if not w['ext'] or w['post'] or not w['n']: continue
    cx,cy,ux,uy,L,T=w['r']; nx,ny=w['n']
    a=_room_at(cx+nx*(T/2+1.0),cy+ny*(T/2+1.0),w['lvl']); b=_room_at(cx-nx*(T/2+1.0),cy-ny*(T/2+1.0),w['lvl'])
    if a and b and 'Balcony' not in (a,b):
        w['ext']=False; w['n']=None; w['mat']='int'; _fixed+=1
print('walls corrected to interior',_fixed)
# ---- interior stone walls called out on sheet 3: follow each label's leader arrow to the wall it points at ----
_stone=0
_p3=D[2]; _segs=[(it[1],it[2]) for _x in _p3.get_drawings() for it in _x['items'] if it[0]=='l' and abs((_x.get('width') or 0)-0.6)<0.05]
for l in lines(3):
    t=l['t'].upper()
    if 'STONE' not in t or 'TALL' in t: continue
    R=pymupdf.Rect(l['bbox'][0]-8,l['bbox'][1]-8,l['bbox'][2]+8,l['bbox'][3]+8)
    lx=((l['bbox'][0]+l['bbox'][2])/2-1800)/18; ly=((l['bbox'][1]+l['bbox'][3])/2-1160)/18
    tip=None
    for A_,B_ in _segs:
        for P_,Q_ in ((A_,B_),(B_,A_)):
            if R.contains(P_) and not R.contains(Q_):
                L_=math.hypot(Q_.x-P_.x,Q_.y-P_.y)
                if 8<L_<120 and (tip is None or L_<tip[0]): tip=(L_,(Q_.x-1800)/18,(Q_.y-1160)/18)
    px,py=(tip[1],tip[2]) if tip else (lx,ly)
    best=None
    for w in walls:
        if w['lvl']!=1 or w['post']: continue
        cx,cy,ux,uy,L,T=w['r']
        al=abs((px-cx)*ux+(py-cy)*uy)-L/2; ac=abs(-(px-cx)*uy+(py-cy)*ux)-T/2
        d=math.hypot(max(al,0),max(ac,0))
        if best is None or d<best[0]: best=(d,w)
    if best and best[0]<(2.5 if tip else 3.5):
        w=best[1]; cx,cy,ux,uy,L,T=w['r']; nx,ny=-uy,ux
        if w['ext']:   # accent stone on the inside face of an exterior wall
            if not w.get('stoneInner'): _stone+=1
            w['stoneInner']=True; continue
        sgn=1 if (lx-cx)*nx+(ly-cy)*ny>0 else -1
        f=[round(nx*sgn,3),round(ny*sgn,3)]
        if w.get('stoneFace') and w['stoneFace']!=f: w['stoneBoth']=True   # labelled from both sides
        elif not w.get('stoneFace'): _stone+=1
        w['stoneFace']=f
# stone the callouts alone miss, from the sheet 2 interior perspectives and the sheet 8 great room elevation:
# both foyer side walls full height, and the great-room wall around the fireplace built-ins
def _stone_face(xc,yc,face,ext_inner=False):
    global _stone
    for w in walls:
        if w['lvl']!=1 or w['post']: continue
        cx,cy,ux,uy,L,T=w['r']
        if abs((xc-cx)*ux+(yc-cy)*uy)>L/2+0.1 or abs(-(xc-cx)*uy+(yc-cy)*ux)>T/2+0.2: continue
        if w['ext']: w['stoneInner']=True
        elif w.get('stoneFace') and w['stoneFace']!=face: w['stoneBoth']=True
        else: w['stoneFace']=face
        _stone+=1
for xc,yc,face in ((12.38,30.15,[1.0,0.0]),(12.38,34.23,[1.0,0.0]),(26.88,30.15,[-1.0,0.0]),(26.88,34.27,[-1.0,0.0]),(35.22,9.47,[-1.0,0.0])):
    _stone_face(xc,yc,face)
print('interior stone faces',_stone)
# ---------- openings ----------
ops=[]
def on_envelope(g,lvl):
    if g.get('cos'): return True
    c=Point(g['c'])
    return (BLUE.distance(c) < 1.1) if lvl==1 else (FP2B.distance(c) < 1.0)
def _overlap(g,h):
    if abs(g['u'][0]-h['u'][0])>0.01 or abs(g['u'][1]-h['u'][1])>0.01: return 0
    u=g['u']; acr=abs(-(g['c'][0]-h['c'][0])*u[1]+(g['c'][1]-h['c'][1])*u[0])
    if acr>0.5: return 0
    a=g['c'][0]*u[0]+g['c'][1]*u[1]; b=h['c'][0]*u[0]+h['c'][1]*u[1]
    return max(0,min(a+g['w']/2,b+h['w']/2)-max(a-g['w']/2,b-h['w']/2))
def dedupe(G):
    out=[]
    for g in sorted(G,key=lambda g:(-len(g.get('cos',[])),g.get('corner',False))):
        if any(_overlap(g,h)>0.5*min(g['w'],h['w']) for h in out): continue
        out.append(g)
    return out
# ---------- door tags (sheet 3 = L1, sheet 4 = L2): every door on the plan carries a Dxx tag + size ----------
TAG_KIND={'D07':'door','D08':'pocket','D09':'pivot2','D18':'hidden','D02':'door','D04':'door','D05':'door','D06':'door'}
EXT_TAGS={'D02','D04','D05','D06'}
def door_tags(pg,dx,dy,xmin):
    L=lines(pg); out=[]
    for l in L:
        t=l['t'].strip()
        if not re.fullmatch(r'D\d\d',t) or t not in TAG_KIND: continue
        cx=(l['bbox'][0]+l['bbox'][2])/2; cy=(l['bbox'][1]+l['bbox'][3])/2
        if cx<xmin: continue
        best=None
        for o in L:
            if ' x ' in o['t'].replace('  ',' ') and "8'-0" in o['t']:
                ox=(o['bbox'][0]+o['bbox'][2])/2; oy=(o['bbox'][1]+o['bbox'][3])/2
                d=math.hypot(ox-cx,oy-cy)
                if d<30 and (best is None or d<best[0]): best=(d,o['t'])
        w=ftin(best[1]) if best else 3.0
        out.append(dict(tag=t,x=(cx-dx-1800.0)/FT,y=(cy-dy-1160.0)/FT,w=w))
    return out
TAGS={1:door_tags(3,0,0,0), 2:door_tags(4,1126.3,14.1,1790)}
def assign_tags(G,lvl):
    ut=set(); ug=set(); res={}
    # pass 1 strict width, pass 2 looser (corner gaps run to the next wall face), pass 3 exterior tags may claim a
    # gap that a nearby window callout grabbed (balcony door)
    for dwmax,dmax,allow_cos in ((0.75,6.5,False),(1.45,7.5,False),(0.75,1.6,True)):
        pairs=[]
        for ti,t in enumerate(TAGS[lvl]):
            if ti in ut: continue
            if allow_cos and t['tag'] not in EXT_TAGS: continue
            for gi,g in enumerate(G):
                if gi in ug or (g.get('cos') and not allow_cos): continue
                dw=abs(g['w']-t['w'])
                if dw>dwmax: continue
                d=math.hypot(g['c'][0]-t['x'],g['c'][1]-t['y'])
                if d>dmax: continue
                pairs.append((d+2*dw,ti,gi))
        pairs.sort()
        for sc,ti,gi in pairs:
            if ti in ut or gi in ug: continue
            ut.add(ti); ug.add(gi); res[gi]=TAGS[lvl][ti]
    left=[t for i,t in enumerate(TAGS[lvl]) if i not in ut]
    return res,left
UNASSIGNED=[]
ENV_UNTAGGED=[]
def add_ops(G,lvl):
    G=dedupe(G)
    tagmap,left=assign_tags(G,lvl)
    UNASSIGNED.extend([(lvl,t['tag'],round(t['x'],1),round(t['y'],1),round(t['w'],2)) for t in left])
    first=len(ops)
    for gi,g in enumerate(G):
        tg=tagmap.get(gi)
        if g.get('weak') and not tg: continue   # corner gap that no door tag claims: leave as before (not an opening)
        g['ext']=bool(on_envelope(g,lvl)) if not tg else (tg['tag'] in EXT_TAGS)
        cos=g.get('cos',[])
        o=dict(lvl=lvl,c=[r2(g['c'][0]),r2(g['c'][1])],u=[r2(g['u'][0]),r2(g['u'][1])],w=r2(g['w']),t=r2(g['t']),ext=bool(g['ext']))
        if g.get('fromLine'): o['_line']=True
        if tg:
            k=TAG_KIND[tg['tag']]
            o.update(kind=k,tag=tg['tag'],doorW=r2(tg['w']),head=8.0,sill=0,glass=tg['tag'] in EXT_TAGS)
            if k=='pivot2': o['leaves']=2
            ops.append(o); continue
        if cos:
            co=cos[0]
            if co['kind']=='storefront':
                o.update(kind='storefront',head=r2(co['head']),sill=0,panes=max(2,round(g['w']/4)))
            else:
                o.update(kind='window',head=r2(co['head']),sill=r2(max(0,co['head']-co['h'])),panes=co['n'],sdl=co.get('sdl',False),op=co['kind'])
            if g.get('abv'):
                a=g['abv'][0]; o['transom']=dict(head=r2(a['head']),h=r2(a['h']),n=a['n'])
        elif g['ext'] and g['w']>6.6:
            if lvl==2: o.update(kind='window',head=8.0,sill=2.0,panes=max(1,round(g['w']/3)),op='csmt',sdl=True)
            else: o.update(kind='open',head=9.0,sill=0)   # open side of a covered patio
        else:
            # every door on the plan is tagged; an untagged gap is a trim / cased opening (no slab)
            if g['ext']: ENV_UNTAGGED.append((lvl,[round(v,2) for v in g['c']],round(g['w'],2))); o['_env']=True
            o.update(kind='cased',ext=False,head=(9.0 if g['w']>6.6 else 8.0) if lvl==1 else 8.0,sill=0)
        ops.append(o)
    # an untagged envelope gap sitting right behind a window/storefront that was found from its glass lines is the
    # real wall gap of that window: give it the window and drop the line-based duplicate
    mine=ops[first:]; drop=set()
    for e in mine:
        if not e.pop('_env',False): continue
        best=None
        for i,wv in enumerate(mine):
            if wv is e or wv['kind'] not in ('window','storefront') or id(wv) in drop: continue
            if abs(abs(wv['u'][0])-abs(e['u'][0]))>0.01: continue
            d=math.hypot(wv['c'][0]-e['c'][0],wv['c'][1]-e['c'][1])
            if d<2.0 and abs(wv['w']-e['w'])<1.2 and (best is None or d<best[0]): best=(d,wv)
        if best:
            wv=best[1]
            for k in ('kind','head','sill','panes','op','sdl','transom'):
                if k in wv: e[k]=wv[k]
            e['ext']=True
            if wv.get('_line'): drop.add(id(wv))
    ops[first:]=[o for o in mine if id(o) not in drop]
    for o in ops[first:]: o.pop('_line',None); o.pop('_env',None)
add_ops(P['g1'],1); add_ops(P['g2'],2)

for o in ops:
    best=None
    for i,w in enumerate(walls):
        if w['lvl']!=o['lvl'] or w['post']: continue
        cx,cy,ux,uy,L,T=w['r']
        par=abs(ux*o['u'][0]+uy*o['u'][1])
        if par<0.9: continue
        # across distance between centerlines
        acr=abs(-(o['c'][0]-cx)*uy+(o['c'][1]-cy)*ux)
        if acr>0.5: continue
        al=abs((o['c'][0]-cx)*ux+(o['c'][1]-cy)*uy)-L/2-o['w']/2
        d=max(al,0)+acr
        if al>0.6: continue
        if best is None or d<best[0]: best=(d,i)
    o['host']=best[1] if best else -1
for o in ops:   # second, looser pass (gap next to a short stub that reads as a post)
    if o['host']>=0: continue
    best=None
    for i,w in enumerate(walls):
        if w['lvl']!=o['lvl']: continue
        cx,cy,ux,uy,L,T=w['r']
        if abs(ux*o['u'][0]+uy*o['u'][1])<0.9 and not w['post']: continue
        acr=abs(-(o['c'][0]-cx)*o['u'][1]+(o['c'][1]-cy)*o['u'][0])
        al=abs((o['c'][0]-cx)*o['u'][0]+(o['c'][1]-cy)*o['u'][1])-o['w']/2
        if acr>0.9 or al>2.0 or w['post'] and not o.get('tag'): continue
        d=acr+max(al,0)
        if best is None or d<best[0]: best=(d,i)
    if best: o['host']=best[1]
print('door tags unassigned',UNASSIGNED)
print('untagged envelope gaps',ENV_UNTAGGED)
print('ops without host',sum(1 for o in ops if o['host']<0),[ (o['kind'],o['c']) for o in ops if o['host']<0][:8])
# second floor has no free-standing columns: short stubs are wall pieces (e.g. beside the loft's north window)
for w in walls:
    if w['lvl']==2 and w['post'] and FP2.buffer(0.3).contains(Point(w['r'][0],w['r'][1])):  # balcony posts stay posts
        cx,cy=w['r'][0],w['r'][1]
        w['post']=False
        if FP2B.distance(Point(cx,cy))<0.6:
            w['ext']=True
            inside=FP2.contains(Point(cx,cy+0.8)); w['n']=[0.0,-1.0] if inside else [0.0,1.0]
            w['mat']=siding_rule(2,cx,cy,w['n'])
# Bedroom 4 north wall: the callout is three 3'-0" x 6'-0" units @ 8'-0" HDR (CSMT/DL + FG/DL + CSMT/DL, sheet 4);
# only the west unit was matched, leaving a 6' hole in the rear wall (watertightness check 12/02).
# One mulled 9' rough opening (three units), like the other mulled callouts.
if not any(o['lvl']==2 and abs(o['c'][1]+21.46)<0.4 and -16.4<o['c'][0]<-10.4 for o in ops):
    ops=[o for o in ops if not (o['lvl']==2 and abs(o['c'][1]+21.46)<0.4 and abs(o['c'][0]+17.89)<0.3)]
    ops.append(dict(lvl=2,c=[-14.89,-21.46],u=[1.0,0.0],w=9.0,t=0.5,ext=True,kind='window',head=8.0,sill=2.0,panes=3,sdl=True,op='csmt',host=-1))
# D05 (outdoor storage closet, water-softener closet) is a plain single swing door per the door schedule (sheet 1)
for o in ops:
    if o.get('tag')=='D05': o['glass']=False
# finished column wraps drawn around the 6" posts (1.08 pt squares on sheets 3-4): patio, carport, balcony, hearth
COLS=[(1,32.47,5.09,1.33,1.42),(1,32.47,12.35,1.33,1.42),(1,5.7,-21.04,1.42,1.41),(1,35.22,-21.04,1.42,1.41),(1,52.23,-21.04,1.41,1.41),(1,-54.78,41.99,1.42,1.42),(2,5.7,-21.04,1.41,1.42)]
for lv,cxc,cyc,sx,sy in COLS:
    for w in walls:
        if w['lvl']==lv and abs(w['r'][0]-cxc)<0.35 and abs(w['r'][1]-cyc)<0.35 and w['r'][4]<2.6:
            w['r'][0],w['r'][1]=cxc,cyc; w['r'][2],w['r'][3]=1.0,0.0; w['r'][4],w['r'][5]=sx,sy; w['t']=sy; w['col']=True; w['post']=True; w['mat']='stone'
for o in ops:
    if o['host']<0:
        best=None
        for i,w in enumerate(walls):
            if w['lvl']!=o['lvl'] or w['post']: continue
            cx,cy,ux,uy,L,T=w['r']
            if abs(ux*o['u'][0]+uy*o['u'][1])<0.9: continue
            acr=abs(-(o['c'][0]-cx)*uy+(o['c'][1]-cy)*ux); al=abs((o['c'][0]-cx)*ux+(o['c'][1]-cy)*uy)-L/2-o['w']/2
            if acr<0.5 and al<0.6 and (best is None or al<best[0]): best=(al,i)
        if best: o['host']=best[1]
# untagged gaps under 2'-5" are wall junctions / fireplace chases, not openings (the plans tag every door)
ops=[o for o in ops if not (o['kind']=='cased' and not o.get('tag') and o['w']<2.4)]
# bogus 14' 'opening' through the foyer (no wall there on sheet 3) — audit 12/02
ops=[o for o in ops if not (o['lvl']==1 and abs(o['c'][0]-19.63)<0.3 and abs(o['c'][1]-33.23)<0.3 and o['w']>12)]
# interior walls run up to the highest ceiling beside them (great room 14', kitchen 12', L2 landing 11'), sampled
# at three points per side; they were capped at 11' on L1 / 10' on L2 and the ceiling floated above them
_RG=[(r['lvl'],min(r['clg'],14.0),Polygon(r['poly']).buffer(0)) for r in rooms]
for w in walls:
    if w['ext'] or w['post']: continue
    cx,cy,ux,uy,L,T=w['r']; n=(-uy,ux); hs=[]
    for s_ in (-1,1):
        for off in (-0.3,0,0.3):
            p=Point(cx+ux*L*off+n[0]*s_*(T/2+0.8),cy+uy*L*off+n[1]*s_*(T/2+0.8))
            hs+=[c for l,c,g in _RG if l==w['lvl'] and g.contains(p)]
    if hs and max(hs)>w['h']+0.05: w['h']=r2(max(hs))
model['walls']=walls; model['openings']=ops
model['doorTagsUnplaced']=[dict(lvl=a,tag=b,x=c,y=d,w=e) for a,b,c,d,e in UNASSIGNED]
# ---------- garage (detached) ----------
# Sheet 4 garage plan: framing 21'-8" x 49'-11". Placed from the 1"=60' site plan registered on the house outline
# (framing X -136.66..-114.98, Y 20.61..70.55, audit 12/02). Openings, per the sheet 4 callouts:
#   west  3 x  3'-0" x 4'-0" FG/DL @ 8'-0" HDR      east  D02 3'-0" x 8'-0" 1/2-lite door + 2 x D01 18'-0" x 8'-0"
#   south 3-unit mulled 3'-0" x 5'-0" FG/DL @ 9'-8" HDR                   north solid (generator area outside)
WG=P['wg']; UG=unary_union(WG); gb=UG.bounds
GX0,GY0=-136.66,20.61
def gtf(x,y): return (x-gb[0]+GX0, y-gb[1]+GY0)
gw=[]
for w in WG:
    q=affine_transform(w,[1,0,0,1,-gb[0]+GX0,-gb[1]+GY0])
    gw.append(dict(poly=pts(q),h=10.0,mat='stone'))
gx0,gy0,gx1,gy1=GX0,GY0,GX0+(gb[2]-gb[0]),GY0+(gb[3]-gb[1])
gops=[]
for g in P['gg']:
    c=gtf(*g['c']); u=list(g['u']); W=g['w']
    o=dict(c=[r2(c[0]),r2(c[1])],u=u,w=r2(W),t=r2(g['t']),ext=True)
    if abs(u[1])>0.9 and c[0]>(gx0+gx1)/2:      # east wall
        o.update(kind='garage',tag='D01',head=8.0,sill=0) if W>14 else o.update(kind='door',tag='D02',head=8.0,sill=0,glass=True)
    elif abs(u[1])>0.9:                          # west wall
        o.update(kind='window',head=8.0,sill=4.0,panes=1,sdl=True)
    elif c[1]>(gy0+gy1)/2:                       # south wall
        o.update(kind='window',head=9.67,sill=4.67,panes=3,sdl=True)
    else:
        o.update(kind='window',head=8.0,sill=4.0,panes=1,sdl=True)
    gops.append(o)
model['garage']=dict(walls=gw,openings=gops,bbox=[r2(gx0),r2(gy0),r2(gx1),r2(gy1)])
print('garage bbox',model['garage']['bbox'],'ops',[(o['kind'],o['w']) for o in gops])
# ---------- site from impervious plan (page 2) ----------
p2=D[1]; ds=p2.get_drawings(extended=True)
SX=613.8/138.06; SY=465.72/103.374
def t2(x,y): return ((x-827.04)/SX-68.913,(y-945.84)/SY-51.638)
def clip_poly(idx):
    g=poly(ds[idx]['items'])
    g=affine_transform(g,[1/SX,0,0,1/SY,-827.04/SX-68.913,-945.84/SY-51.638])
    return g.buffer(0)
site={}
for k,i in (('slab',729),('flatwork',731),('drive',733),('island',1148)):
    g=clip_poly(i)
    if k=='slab':
        parts=[Polygon(q.exterior) for q in getattr(g,'geoms',[g]) if q.geom_type=='Polygon']
        g=unary_union(parts+[FP1]).buffer(1.0).buffer(-1.0)
        g=unary_union([Polygon(q.exterior) for q in getattr(g,'geoms',[g]) if q.geom_type=='Polygon'])
        g=g.simplify(0.05)
    site[k]=[pts(q) for q in getattr(g,'geoms',[g]) if q.geom_type=='Polygon' and q.area>20]
    print(k,[round(Polygon(q).area) for q in site[k]])
site['pool']=dict(water=[[-4.5,-47.1],[25.4,-47.1],[25.4,-41.1],[31.5,-41.1],[31.5,-32.1],[-4.5,-32.1]],
                  coping=[[-5.5,-48.1],[25.5,-48.1],[25.5,-41.1],[32.5,-41.1],[32.5,-31.1],[-5.5,-31.1]],
                  spa=dict(inner=[26.5,-50.1,34.5,-42.1],outer=[25.5,-51.1,35.5,-41.1]))
site['deck']=[[-21.6,-22.7],[39.7,-22.7],[39.7,-22.0],[52.9,-21.0],[57.3,-21.0],[57.3,-36.4],[43.8,-36.4],[43.8,-59.5],[22.1,-59.5],[22.1,-55.1],[-21.6,-55.1]]
import site_terrain
site['terrain']=site_terrain.build()   # existing grade from the sheet 2 contours (z relative to FF)
model['site']=site
import landscape
model['landscape']=landscape.build(model)   # Strata landscape set: surfaces + grading (FFE 987.5)
pickle.dump(model,open('model_partial.pkl','wb'))
print('walls',len(walls),'ext',sum(w['ext'] for w in walls),'posts',sum(w['post'] for w in walls),'ops',len(ops))
import collections
print(collections.Counter((o['lvl'],o['kind']) for o in ops))
print(collections.Counter((w['lvl'],w['mat']) for w in walls))
