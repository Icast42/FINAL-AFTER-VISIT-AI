import pymupdf, re, math, json, collections
from shapely.geometry import Polygon, MultiPolygon, box, Point, LineString, mapping
from shapely.ops import unary_union, polygonize, nearest_points
import os
D=pymupdf.open(os.environ.get('FURNEY_PDF','pdf/furney.pdf'))
FT=18.0
def rings(items):
    rs=[];cur=[];last=None
    for it in items:
        k=it[0]
        if k in('l','c'):
            a=it[1]; b=it[2] if k=='l' else it[4]
            if last is None or abs(a.x-last[0])>0.01 or abs(a.y-last[1])>0.01:
                if len(cur)>=3: rs.append(cur)
                cur=[(a.x,a.y)]
            cur.append((b.x,b.y)); last=(b.x,b.y)
        elif k=='re':
            if len(cur)>=3: rs.append(cur)
            cur=[];last=None; r=it[1]; rs.append([(r.x0,r.y0),(r.x1,r.y0),(r.x1,r.y1),(r.x0,r.y1)])
        elif k=='qu':
            if len(cur)>=3: rs.append(cur)
            cur=[];last=None; q=it[1]; rs.append([(q.ul.x,q.ul.y),(q.ur.x,q.ur.y),(q.lr.x,q.lr.y),(q.ll.x,q.ll.y)])
    if len(cur)>=3: rs.append(cur)
    return rs
def poly(items):
    g=None
    for r in rings(items):
        pr=Polygon(r).buffer(0)
        g=pr if g is None else g.symmetric_difference(pr)
    return g
def gray_walls(pg, region=None):
    """returns list of (wallgeom, fillrect_geom, clipped:boolean) in pt"""
    p=D[pg-1]; clips={}; out=[]
    for x in p.get_drawings(extended=True):
        lv=x.get('level',0)
        if x['type']=='clip':
            clips[lv]=poly(x['items'])
            for k in list(clips):
                if k>lv: del clips[k]
            continue
        if x['type']=='group': continue
        f=x.get('fill')
        if x['type'] in('f','fs') and f and abs(f[0]-0.5)<0.02 and abs(f[1]-0.5)<0.02 and abs(f[2]-0.5)<0.02:
            g=poly(x['items'])
            if g is None or g.is_empty: continue
            if region is not None and not region.intersects(g): continue
            full=g; clipped=False
            for k,c in clips.items():
                if k<lv and c is not None:
                    g=g.intersection(c); clipped=True
            if not g.is_empty: out.append((g,full,clipped))
    return out
def lines(pg):
    p=D[pg-1]; out=[]
    for b in p.get_text('dict')['blocks']:
        for l in b.get('lines',[]):
            t=' '.join(s['text'] for s in l['spans']).strip()
            if t: out.append(dict(t=t,bbox=l['bbox'],dir=l['dir'],size=l['spans'][0]['size']))
    return out
def ftin(s):
    m=re.match(r"\s*(\d+)'\s*-?\s*(\d+)?\s*(\d+/\d+)?\"?",s)
    if not m: return None
    v=int(m.group(1))+(int(m.group(2) or 0))/12
    if m.group(3):
        a,b=m.group(3).split('/'); v+=int(a)/int(b)/12
    return v
def gray_pieces(pg, region=None):
    """wall pieces (shapely polys, pt). clipped fills -> each clip ring ∩ fill"""
    p=D[pg-1]; clips={}; out=[]
    for x in p.get_drawings(extended=True):
        lv=x.get('level',0)
        if x['type']=='clip':
            clips[lv]=[Polygon(r).buffer(0) for r in rings(x['items'])]
            for k in list(clips):
                if k>lv: del clips[k]
            continue
        if x['type']=='group': continue
        f=x.get('fill')
        if x['type'] in('f','fs') and f and abs(f[0]-0.5)<0.02 and abs(f[1]-0.5)<0.02 and abs(f[2]-0.5)<0.02:
            g=poly(x['items'])
            if g is None or g.is_empty: continue
            if region is not None and not region.intersects(g): continue
            act=[c for k,c in clips.items() if k<lv]
            if act:
                gc=g
                for rs in act:
                    pu=None
                    for r in rs: pu=r if pu is None else pu.symmetric_difference(r)
                    gc=gc.intersection(pu)
                seen=set()
                for rs in act:
                  for r in rs:
                    q=r.intersection(gc)
                    key=tuple(round(v,1) for v in q.bounds) if not q.is_empty else None
                    if key in seen: continue
                    seen.add(key)
                    if not q.is_empty and q.area>0.5:
                        for s in getattr(q,'geoms',[q]):
                            if s.geom_type=='Polygon': out.append(s)
            else:
                for s in getattr(g,'geoms',[g]):
                    if s.geom_type=='Polygon': out.append(s)
    return out
