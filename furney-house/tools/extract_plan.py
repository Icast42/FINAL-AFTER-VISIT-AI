import sys; sys.path.insert(0,'tools')
from common import *
from shapely.affinity import translate
OX,OY=1800.0,1160.0   # page-3 pt origin -> feet
def tf(x,y,dx=0,dy=0): return ((x-dx-OX)/FT,(y-dy-OY)/FT)
def geom_ft(g,dx=0,dy=0):
    from shapely.affinity import affine_transform
    return affine_transform(g,[1/FT,0,0,1/FT,-(OX+dx)/FT,-(OY+dy)/FT])
WIN=re.compile(r"(?:(\d+)\s*-\s*)?(\d+'-\s*\d+\")\s*x\s*(\d+'-\s*\d+\")\s*(FG SLP'D|FG|CSMT)?(.*)")
SF=re.compile(r"(\d+'-\s*\d+\")\s*x\s*(\d+'-\s*\d+\")\s*STOREFRONT")
HDR=re.compile(r"@\s*(\d+'-\s*\d+\")\s*HDR")
def callouts(pg, region, dx, dy):
    L=[l for l in lines(pg) if region.contains(Point((l['bbox'][0]+l['bbox'][2])/2,(l['bbox'][1]+l['bbox'][3])/2))]
    out=[]
    for l in L:
        t=l['t'].replace('  ',' ')
        if l['size']>7.5: continue
        m=SF.search(t)
        cx=(l['bbox'][0]+l['bbox'][2])/2; cy=(l['bbox'][1]+l['bbox'][3])/2
        if m:
            w=ftin(m.group(1)); h=ftin(m.group(2))
            out.append(dict(kind='storefront',n=1,w=w,h=h,head=h,abv=False,pt=tf(cx,cy,dx,dy),text=t)); continue
        m=WIN.match(t)
        if m and ('FG' in t or 'CSMT' in t):
            n=int(m.group(1) or 1); w=ftin(m.group(2)); h=ftin(m.group(3))
            # header line: nearest line containing HDR with same dir within 14pt
            best=None
            for o in L:
                if 'HDR' not in o['t'] or o['dir']!=l['dir']: continue
                ox=(o['bbox'][0]+o['bbox'][2])/2; oy=(o['bbox'][1]+o['bbox'][3])/2
                dd=math.hypot(ox-cx,oy-cy)
                if dd<16 and (best is None or dd<best[0]): best=(dd,o)
            head=ftin(HDR.search(best[1]['t']).group(1)) if best else 8.0
            out.append(dict(kind='csmt' if 'CSMT' in t else ('slope' if "SLP'D" in t else 'fixed'),n=n,w=w,h=h,head=head,abv='ABV' in t,
                            sdl='/DL' in t, safety='SFTY' in t, pt=tf(cx,cy,dx,dy),text=t))
    return out
def level(pg, region, dx=0.0, dy=0.0, name='L1'):
    PS=gray_pieces(pg, region)
    walls=[geom_ft(g,dx,dy) for g in PS]
    walls=[w for w in walls if w.area>0.02]
    U=unary_union(walls)
    info=[]
    for w in walls:
        mr=w.minimum_rotated_rectangle; c=list(mr.exterior.coords)
        e1=(c[1][0]-c[0][0],c[1][1]-c[0][1]); e2=(c[2][0]-c[1][0],c[2][1]-c[1][1])
        l1=math.hypot(*e1); l2=math.hypot(*e2)
        ax=e1 if l1>=l2 else e2; L=max(l1,l2); T=min(l1,l2)
        if L<1e-6: continue
        u=(ax[0]/L,ax[1]/L)
        if abs(u[1])<0.035: u=(1.0,0.0)
        elif abs(u[0])<0.035: u=(0.0,1.0)
        if u[0]<0 or (u[0]==0 and u[1]<0): u=(-u[0],-u[1])
        cx,cy=mr.centroid.x,mr.centroid.y
        a=cx*u[0]+cy*u[1]; cacr=-cx*u[1]+cy*u[0]
        info.append(dict(u=u,a0=a-L/2,a1=a+L/2,c=cacr,T=T,L=L))
    groups=collections.defaultdict(list)
    for i in info:
        if i['L']<1.6*i['T'] or i['T']>1.6: continue
        groups[(round(i['u'][0],3),round(i['u'][1],3))].append(i)
    gaps=[]
    for u,lst in groups.items():
        lst.sort(key=lambda i:i['c'])
        # cluster by across coordinate
        cl=[];cur=[]
        for i in lst:
            if cur and abs(i['c']-cur[-1]['c'])>0.06: cl.append(cur); cur=[]
            cur.append(i)
        if cur: cl.append(cur)
        for grp in cl:
            c0=sum(i['c'] for i in grp)/len(grp); T=max(i['T'] for i in grp)
            # intervals: own pieces + any other wall crossing this band
            iv=[(i['a0'],i['a1'],True) for i in grp]
            band_lo=-500; band_hi=500
            bx=[(a*u[0]-cc*u[1], a*u[1]+cc*u[0]) for a,cc in ((band_lo,c0-T*0.3),(band_hi,c0-T*0.3),(band_hi,c0+T*0.3),(band_lo,c0+T*0.3))]
            band=Polygon(bx)
            for w in walls:
                if not w.intersects(band): continue
                q=w.intersection(band)
                if q.is_empty or q.area<1e-4: continue
                pts=[pp for gq in getattr(q,'geoms',[q]) if gq.geom_type=='Polygon' for pp in gq.exterior.coords]
                if not pts: continue
                al=[pp[0]*u[0]+pp[1]*u[1] for pp in pts]
                iv.append((min(al),max(al),False))
            iv.sort()
            runs=[]
            for a0,a1,own in iv:
                if runs and a0<=runs[-1][1]+0.02:
                    runs[-1][1]=max(runs[-1][1],a1); runs[-1][2]=runs[-1][2] or own
                    runs[-1][3]=runs[-1][3] or not own
                else: runs.append([a0,a1,own,not own])
            for r1,r2 in zip(runs,runs[1:]):
                gl=r2[0]-r1[1]
                if gl<1.25 or gl>24.5: continue
                if not (r1[2] or r2[2]): continue
                corner=not (r1[2] and r2[2])
                am=(r1[1]+r2[0])/2
                cx=am*u[0]-c0*u[1]; cy=am*u[1]+c0*u[0]
                rect=Polygon([(cx+u[0]*s_*gl/2-u[1]*t*T/2, cy+u[1]*s_*gl/2+u[0]*t*T/2) for s_,t in ((-1,-1),(1,-1),(1,1),(-1,1))])
                if rect.intersection(U).area>0.25*rect.area: continue
                gaps.append(dict(c=(cx,cy),u=u,w=gl,t=T,poly=rect,corner=corner))
    for gp in gaps:
        n=(-gp['u'][1],gp['u'][0]); esc=0
        for s in (-1,1):
            hits=0
            for off in (-0.3,0,0.3):
                ox=gp['c'][0]+gp['u'][0]*gp['w']*off; oy=gp['c'][1]+gp['u'][1]*gp['w']*off
                a=(ox+n[0]*s*(gp['t']/2+0.15),oy+n[1]*s*(gp['t']/2+0.15)); b=(ox+n[0]*s*140,oy+n[1]*s*140)
                if LineString([a,b]).intersects(U): hits+=1
            if hits<=1: esc+=1
        gp['ext']=esc>0
    gaps=[g for g in gaps if g['ext'] or g['w']<=10.5]
    return walls,gaps,U
def rooms(pg, region, walls, gaps, dx, dy):
    closed=unary_union(walls+[g['poly'].buffer(0.05) for g in gaps]).buffer(0.25).buffer(-0.25)
    env=closed.envelope.buffer(6)
    sp=env.difference(closed)
    comps=[c for c in getattr(sp,'geoms',[sp]) if c.geom_type=='Polygon']
    outer=max(comps,key=lambda c:c.area)
    rms=[c for c in comps if c is not outer and c.area>8]
    L=[l for l in lines(pg) if region.contains(Point((l['bbox'][0]+l['bbox'][2])/2,(l['bbox'][1]+l['bbox'][3])/2))]
    names=[]
    for l in L:
        if 12.2<l['size']<12.8 and l['dir']==(1.0,0.0):
            cx,cy=tf((l['bbox'][0]+l['bbox'][2])/2,(l['bbox'][1]+l['bbox'][3])/2,dx,dy)
            # finish: line just below
            fin=None
            for o in L:
                if 9.3<o['size']<9.9 and 0<o['bbox'][1]-l['bbox'][3]<6 and abs((o['bbox'][0]+o['bbox'][2])/2-(l['bbox'][0]+l['bbox'][2])/2)<30:
                    fin=o['t']
            names.append(dict(name=l['t'],pt=(cx,cy),finish=fin))
    clg=[]
    for l in L:
        if 'CLG. HT' in l['t']:
            v=ftin(l['t']); 
            if v: clg.append((tf((l['bbox'][0]+l['bbox'][2])/2,(l['bbox'][1]+l['bbox'][3])/2,dx,dy),v,'WOOD' in l['t']))
    vault=[tf((l['bbox'][0]+l['bbox'][2])/2,(l['bbox'][1]+l['bbox'][3])/2,dx,dy) for l in L if 'VAULTED' in l['t']]
    tg=[tf((l['bbox'][0]+l['bbox'][2])/2,(l['bbox'][1]+l['bbox'][3])/2,dx,dy) for l in L if 'WOOD TG' in l['t'] or 'WOOD TO CEILING' in l['t']]
    out=[]
    from shapely.ops import voronoi_diagram
    from shapely.geometry import MultiPoint
    for r in rms:
        inside=[n for n in names if r.contains(Point(n['pt']))]
        parts=[(r,inside[0] if inside else None)]
        if len(inside)>1:
            vd=voronoi_diagram(MultiPoint([n['pt'] for n in inside]),envelope=r.envelope.buffer(5))
            parts=[]
            for cell in vd.geoms:
                for n in inside:
                    if cell.contains(Point(n['pt'])):
                        sub=cell.intersection(r)
                        for s in getattr(sub,'geoms',[sub]):
                            if s.geom_type=='Polygon' and s.area>1: parts.append((s,n))
        for poly_,n in parts:
            cs=[(c,v,w) for c,v,w in clg if poly_.contains(Point(c))]
            ch=max([v for c,v,w in cs]) if cs else None
            vt=any(poly_.contains(Point(v)) for v in vault)
            wood=any(poly_.contains(Point(v)) for v in tg) or any(w for c,v,w in cs)
            out.append(dict(name=n['name'] if n else None, finish=n['finish'] if n else None, clg=ch, vaulted=vt, woodClg=wood,
                            poly=[(round(x,3),round(y,3)) for x,y in poly_.exterior.coords], area=round(poly_.area,1)))
    return out, outer

def seglines(pg, dx, dy):
    p=D[pg-1]; out=[]
    for x in p.get_drawings():
        col=x.get('color')
        if not col or max(col)>0.05 or x['type']=='f': continue
        for it in x['items']:
            if it[0]=='l':
                a=tf(it[1].x,it[1].y,dx,dy); b=tf(it[2].x,it[2].y,dx,dy)
                L=math.hypot(b[0]-a[0],b[1]-a[1])
                if L>1.5: out.append((a,b,L))
    return out
def match_callouts(gaps, cos, segs, U):
    for co in cos:
        if co['abv']: continue
        W=co['n']*co['w'] if co['kind']!='storefront' else co['w']
        best=None
        for g in gaps:
            if not g['ext']: continue
            d=math.hypot(g['c'][0]-co['pt'][0],g['c'][1]-co['pt'][1])
            if d<9 and abs(g['w']-W)<1.6 and (best is None or d<best[0]): best=(d,g)
        if best: 
            best[1].setdefault('cos',[]).append(co); continue
        # line based
        cand=None
        for a,b,L in segs:
            if abs(L-W)>0.9: continue
            m=((a[0]+b[0])/2,(a[1]+b[1])/2)
            d=math.hypot(m[0]-co['pt'][0],m[1]-co['pt'][1])
            if d<7 and (cand is None or d<cand[0]): cand=(d,a,b,L,m)
        if cand:
            d,a,b,L,m=cand
            u=((b[0]-a[0])/L,(b[1]-a[1])/L)
            if abs(u[1])<0.05: u=(1.0,0.0)
            elif abs(u[0])<0.05: u=(0.0,1.0)
            if u[0]<0 or (u[0]==0 and u[1]<0): u=(-u[0],-u[1])
            T=0.5
            rect=Polygon([(m[0]+u[0]*s_*L/2-u[1]*t*T/2, m[1]+u[1]*s_*L/2+u[0]*t*T/2) for s_,t in ((-1,-1),(1,-1),(1,1),(-1,1))])
            g=dict(c=m,u=u,w=L,t=T,poly=rect,ext=True,cos=[co],fromLine=True)
            gaps.append(g)
        else:
            print('UNMATCHED callout',co['text'],[round(v,1) for v in co['pt']])
    # ABV callouts -> nearest gap that has a main callout
    for co in cos:
        if not co['abv']: continue
        best=None
        for g in gaps:
            if not g.get('cos'): continue
            d=math.hypot(g['c'][0]-co['pt'][0],g['c'][1]-co['pt'][1])
            if d<9 and (best is None or d<best[0]): best=(d,g)
        if best: best[1].setdefault('abv',[]).append(co)
        else: print('UNMATCHED ABV',co['text'])

def ser_gap(g):
    return dict(c=[round(g['c'][0],3),round(g['c'][1],3)],u=[round(g['u'][0],4),round(g['u'][1],4)],w=round(g['w'],3),t=round(g['t'],3),ext=g['ext'])
if __name__=='__main__':
    res={}
    # L1
    R1=box(400,150,3150,2150)
    w1,g1,U1=level(3,R1,name='L1')
    c1=callouts(3,R1,0,0)
    match_callouts(g1,c1,seglines(3,0,0),U1)
    for g in g1:
        if g.get('corner') and not g.get('cos') and g['ext'] and g['w']<=4.2: g['weak']=True  # kept only if a door tag claims it
    g1[:]=[g for g in g1 if not g.get('corner') or g.get('cos') or g['w']<=4.2]
    r1,o1=rooms(3,R1,w1,g1,0,0)
    # L2 from page 4: second floor plan region (x>1800)
    DX,DY=1126.3,14.1
    R2=box(1790,560,3400,2120)
    w2,g2,U2=level(4,R2,DX,DY,'L2')
    c2=callouts(4,R2,DX,DY)
    match_callouts(g2,c2,seglines(4,DX,DY),U2)
    for g in g2:
        if g.get('corner') and not g.get('cos') and g['ext'] and g['w']<=4.2: g['weak']=True  # kept only if a door tag claims it
    g2[:]=[g for g in g2 if not g.get('corner') or g.get('cos') or g['w']<=4.2]
    # Kid's Loft north wall: the wall-gap finder misses this window because the gap meets a corner (audit 12/02).
    if not any(abs(g['c'][0]+1.385)<0.6 and abs(g['c'][1]+14.13)<0.6 for g in g2):
        cx_,cy_,w_,t_=-1.385,-14.13,2.99,0.5
        g2.append(dict(c=(cx_,cy_),u=(1.0,0.0),w=w_,t=t_,ext=True,poly=box(cx_-w_/2,cy_-t_/2,cx_+w_/2,cy_+t_/2),
                       cos=[dict(kind='fixed',n=1,w=3.0,h=6.0,head=8.0,abv=False,sdl=True,safety=True,pt=(cx_,cy_),text="3'-0\" x 6'-0\" FG /DL SFTY GL (added)")]))
    r2,o2=rooms(4,R2,w2,g2,DX,DY)
    # garage from page 4 left
    RG=box(900,1000,1480,2080)   # whole garage plan on sheet 4 (21'-8" x 49'-11" framing)
    wg,gg,UG=level(4,RG,0,0,'G')
    print('L1 walls',len(w1),'gaps',len(g1),'ext',sum(g['ext'] for g in g1),'callouts',len(c1),'rooms',len(r1))
    print('L2 walls',len(w2),'gaps',len(g2),'ext',sum(g['ext'] for g in g2),'callouts',len(c2),'rooms',len(r2))
    print('G walls',len(wg),'gaps',len(gg))
    for r in r1+r2: print('  room',r['name'],r['finish'],r['clg'],r['vaulted'],r['area'])
    import pickle
    pickle.dump(dict(w1=w1,g1=g1,c1=c1,r1=r1,w2=w2,g2=g2,c2=c2,r2=r2,wg=wg,gg=gg),open('plan.pkl','wb'))
