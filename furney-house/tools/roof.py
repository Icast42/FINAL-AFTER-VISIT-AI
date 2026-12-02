import sys; sys.path.insert(0,'tools')
from common import *
from shapely.ops import linemerge, snap
from shapely.affinity import affine_transform
import pickle
p=D[6]
R=pymupdf.Rect(2050,930,3420,1950)
edges=[]; blue=[]; chev=[]
for x in p.get_drawings():
    if not x['rect'].intersects(R): continue
    col=tuple(round(v,2) for v in (x.get('color') or ()))
    w=round(x.get('width') or 0,2)
    segs=[(it[1],it[2]) for it in x['items'] if it[0]=='l']
    if col==(0.5,0.0,1.0): blue+=segs
    elif col==(0.0,0.0,0.0) and w in (0.36,0.72): edges+=segs
    elif col==(0.0,0.0,0.0) and w==0.6: chev+=segs
    elif col==(0.0,0.0,0.0): print('other black',w,len(segs))
print(len(edges),len(blue),len(chev))
bx=[q for a,b in blue for q in (a.x,b.x)]; by=[q for a,b in blue for q in (a.y,b.y)]
print('blue bbox',min(bx),min(by),max(bx),max(by),'ft',(max(bx)-min(bx))/9,(max(by)-min(by))/9)
P=pickle.load(open('plan.pkl','rb'))
U1=unary_union(P['w1'])
print('L1 walls bbox ft',U1.bounds)
# chevrons: group segment pairs sharing an endpoint
pts=collections.defaultdict(list)
for a,b in chev:
    pts[(round(a.x,1),round(a.y,1))].append((a,b)); pts[(round(b.x,1),round(b.y,1))].append((b,a))
arrows=[]
for k,v in pts.items():
    if len(v)==2:
        apex=v[0][0]; o1=v[0][1]; o2=v[1][1]
        m=((o1.x+o2.x)/2,(o1.y+o2.y)/2); d=(apex.x-m[0],apex.y-m[1]); L=math.hypot(*d)
        if L>0.5: arrows.append(((apex.x,apex.y),(d[0]/L,d[1]/L)))
print('arrows',len(arrows))
tx=[]
for l in lines(7):
    cx=(l['bbox'][0]+l['bbox'][2])/2; cy=(l['bbox'][1]+l['bbox'][3])/2
    if R.contains(pymupdf.Point(cx,cy)) and '/ 12' in l['t']:
        n=l['t'].split('"')[0].strip(); 
        v=eval(n.replace(' 1/2','+0.5')) if ' 1/2' in n else float(n)
        tx.append(((cx,cy),v))
print('pitch labels',len(tx))
pickle.dump(dict(edges=[((a.x,a.y),(b.x,b.y)) for a,b in edges],blue=[((a.x,a.y),(b.x,b.y)) for a,b in blue],arrows=arrows,pitch=tx),open('roofraw.pkl','wb'))
