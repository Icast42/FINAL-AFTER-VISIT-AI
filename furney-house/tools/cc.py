import pymupdf, collections, sys, json
import os
d=pymupdf.open(os.environ.get('FURNEY_PDF','pdf/furney.pdf')); p=d[int(sys.argv[1])-1]
R=pymupdf.Rect(*map(float,sys.argv[2].split(',')))
segs=[]
for x in p.get_drawings():
    col=tuple(round(v,2) for v in (x.get('color') or ()))
    if x['type']=='f': continue
    w=round(x.get('width') or 0,2)
    for it in x['items']:
        if it[0]=='l': a,b=it[1],it[2]
        elif it[0]=='c': a,b=it[1],it[4]
        elif it[0]=='re':
            r=it[1]; 
            for a,b in [((r.x0,r.y0),(r.x1,r.y0)),((r.x1,r.y0),(r.x1,r.y1)),((r.x1,r.y1),(r.x0,r.y1)),((r.x0,r.y1),(r.x0,r.y0))]:
                segs.append((a,b,col,w,'re'))
            continue
        else: continue
        segs.append(((a.x,a.y),(b.x,b.y),col,w,it[0]))
segs=[s for s in segs if R.contains(pymupdf.Point(*s[0]))]
par=list(range(len(segs)))
def f(i):
    while par[i]!=i: par[i]=par[par[i]]; i=par[i]
    return i
key=lambda pt:(round(pt[0]*10),round(pt[1]*10))
idx={}
for i,(a,b,*_) in enumerate(segs):
    for pt in (a,b):
        k=key(pt)
        for dk in [(0,0)]:
            if k in idx: par[f(i)]=f(idx[k])
            else: idx[k]=i
comp=collections.defaultdict(list)
for i in range(len(segs)): comp[f(i)].append(i)
out=[]
for c,ids in comp.items():
    xs=[v for i in ids for v in (segs[i][0][0],segs[i][1][0])]; ys=[v for i in ids for v in (segs[i][0][1],segs[i][1][1])]
    w=max(xs)-min(xs); h=max(ys)-min(ys)
    if w>30 or h>30: continue
    kinds=collections.Counter(segs[i][4] for i in ids)
    out.append(dict(x=(min(xs)+max(xs))/2,y=(min(ys)+max(ys))/2,w=round(w,1),h=round(h,1),n=len(ids),k=dict(kinds),col=segs[ids[0]][2],lw=segs[ids[0]][3]))
sig=collections.Counter((o['w'],o['h'],o['n'],o['col'],o['lw']) for o in out)
for s,v in sig.most_common(40):
    ex=[o for o in out if (o['w'],o['h'],o['n'],o['col'],o['lw'])==s][0]
    print(v,s,round(ex['x']),round(ex['y']))
json.dump(out,open(f'cc{sys.argv[1]}.json','w'))
