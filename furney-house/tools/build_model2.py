import sys; sys.path.insert(0,'tools')
from common import *
import pickle, json
model=pickle.load(open('model_partial.pkl','rb'))
r2=lambda v:round(v,2)
# garage openings (from garage right/left elevations, sheet 7)
g=model['garage']; X1=g['bbox'][2]; X0=g['bbox'][0]; Y0=g['bbox'][1]; Y1=g['bbox'][3]
for o in g['openings']:
    o.update(kind='window',head=7.0,sill=4.0)
g['openings']+= [dict(c=[X1-0.25,58.8],u=[0,1],w=18,t=0.5,kind='garage',head=8,sill=0,ext=True),
                 dict(c=[X1-0.25,39.1],u=[0,1],w=18,t=0.5,kind='garage',head=8,sill=0,ext=True),
                 dict(c=[X1-0.25,26.9],u=[0,1],w=3,t=0.5,kind='door',head=8,sill=0,ext=True,glass=True),
                 dict(c=[(X0+X1)/2,Y1-0.25],u=[1,0],w=7.5,t=0.5,kind='window',head=8,sill=5,ext=True,panes=3)]
# ---------- electrical ----------
def elec(pg,cc_file,dx,dy,lvl,region):
    T=lambda x,y:((x-dx-1800)/18,(y-dy-1160)/18)
    cc=json.load(open(cc_file))
    cans=[];recs=[];sw=[]
    for o in cc:
        col=tuple(o['col'])
        if col!=(0.0,0.0,0.0): continue
        if o['n']==4 and abs(o['w']-6)<0.4 and abs(o['h']-6)<0.4 and o['lw']==0.36: cans.append(T(o['x'],o['y']))
        elif o['n'] in (16,17) and abs(o['w']-12)<0.8 and abs(o['h']-12)<0.8: recs.append(T(o['x'],o['y']))
        elif o['n']==15 and ((abs(o['w']-5.3)<0.5 and abs(o['h']-10.1)<0.6) or (abs(o['h']-5.3)<0.5 and abs(o['w']-10.1)<0.6)): sw.append(T(o['x'],o['y']))
    p=D[pg-1]; wires=[]
    for x in p.get_drawings():
        col=tuple(round(v,2) for v in (x.get('color') or ()))
        if col!=(0.5,0.0,0.0): continue
        for it in x['items']:
            if it[0]=='l': a,b=it[1],it[2]
            elif it[0]=='c': a,b=it[1],it[4]
            else: continue
            if not region.contains(pymupdf.Point(a.x,a.y)): continue
            A=T(a.x,a.y);B=T(b.x,b.y)
            wires.append([r2(A[0]),r2(A[1]),r2(B[0]),r2(B[1])])
    labels=[]
    KEYS={'CLG. FAN':'fan','PEND. FIX':'pendant','HANG. FIX':'chandelier','LINEAR LT':'linear','EXH':'exhaust','SD':'smoke','U.C.L':'ucl','TOE KICK':'toekick','WP/GFI':'wpgfi','GFI':'gfi','220V':'220v','USB':'usb','CT / GFI':'popup','P.B':'pb','F.P':'floorplug','HIGH':'highlow','CEILING HEATERS':'heater','A/C':'ac'}
    for l in lines(pg):
        cx=(l['bbox'][0]+l['bbox'][2])/2; cy=(l['bbox'][1]+l['bbox'][3])/2
        if not region.contains(pymupdf.Point(cx,cy)): continue
        for k,v in KEYS.items():
            if l['t'].startswith(k) or (k in ('SD',) and 'SD' in l['t'] and len(l['t'])<14):
                X,Y=T(cx,cy); labels.append(dict(k=v,x=r2(X),y=r2(Y))); break
    R=lambda L:[[r2(a),r2(b)] for a,b in L]
    print(pg,'cans',len(cans),'recs',len(recs),'switches',len(sw),'wire segs',len(wires),'labels',collections.Counter(l['k'] for l in labels))
    return dict(lvl=lvl,cans=R(cans),recs=R(recs),switches=R(sw),wires=wires,labels=labels)
E1=elec(9,'cc9.json',97.8,62.7,1,pymupdf.Rect(300,100,3350,2250))
E2=elec(10,'cc10.json',268.2+1126.3,292.44+14.1,2,pymupdf.Rect(2300,900,3420,2200))
model['electrical']=[E1,E2]
# ---------- plumbing fixtures (positions read from sheet 3/4 at 1/4" scale) ----------
F=[]
def fx(t,lvl,x,y,label,**k): F.append(dict(t=t,lvl=lvl,x=x,y=y,label=label,**k))
# L1
fx('wc',1,-30.4,29.7,'Bath 2 toilet'); fx('lav',1,-23.7,34.6,'Bath 2 lav'); fx('shower',1,-30.4,34.4,'Bath 2 shower')
fx('wc',1,-32.9,-22.8,'Powder 1 toilet'); fx('lav',1,-29.9,-22.2,'Powder 1 lav')
fx('sink',1,-58.1,-26.3,'Game room bar sink'); fx('ice',1,-60.0,-26.3,'Game room ice maker')
fx('sink',1,-58.3,-29.4,'Outdoor kitchen utility sink',outdoor=True); fx('grill',1,-65.0,-33.1,'BBQ grill (gas)',outdoor=True)
fx('fp',1,-62.2,-41.9,'Patio 1 fireplace 50" (gas)',outdoor=True)
fx('fp',1,-30.4,-11.5,'Den 60" DV fireplace (gas)'); fx('fp',1,33.1,8.4,'Great room 50" fireplace (gas)')
fx('ksink',1,-2.3,8.0,'Kitchen sink + disposal'); fx('dw',1,-2.3,6.1,'Dishwasher'); fx('range',1,-9.1,8.0,'48" range (gas)')
fx('ref',1,-2.0,19.1,'48" fridge (ice/water)'); fx('ice',1,-13.6,19.6,'Pantry ice maker')
fx('usink',1,-1.3,27.4,'Utility sink'); fx('wd',1,-1.3,35.7,'Washer / dryer'); fx('dogwash',1,3.5,28.8,'Dog water station')
fx('lav',1,57.8,0.2,'Primary bath lav'); fx('lav',1,60.9,0.2,'Primary bath lav'); fx('lav',1,64.7,19.2,'Primary bath lav 2')
fx('steam',1,66.2,4.3,'Steam shower'); fx('tub',1,66.0,11.1,'UM tub in deck'); fx('wc',1,64.0,25.0,'Primary toilet')
fx('wd',1,53.3,25.0,'Primary WIC stack W/D')
fx('lav',1,41.6,28.0,'Bath 6 lav'); fx('wc',1,45.1,28.2,'Bath 6 toilet'); fx('shower',1,47.9,30.6,'Bath 6 shower')
fx('wh',1,-46.2,36.4,'Tankless water heater (gas)'); fx('ws',1,-38.1,40.8,'Water softener')
fx('pool',1,-70.5,-42.0,'Pool equipment',outdoor=True)
fx('hb',1,-69.5,0,'Hose bib',outdoor=True); fx('hb',1,70.8,20,'Hose bib',outdoor=True); fx('hb',1,10,-22.8,'Hose bib',outdoor=True); fx('hb',1,-20,52.9,'Hose bib',outdoor=True)
# L2
fx('tub',2,-28.4,-10.2,'Bath 3 tub/shower'); fx('wc',2,-31.2,-8.5,'Bath 3 toilet'); fx('lav',2,-35.3,-7.9,'Bath 3 lav')
fx('tub',2,-21.4,-4.4,'Bath 4 tub/shower'); fx('wc',2,-17.8,-6.7,'Bath 4 toilet'); fx('lav',2,-9.9,-4.4,'Bath 4 lav')
fx('wc',2,1.4,7.0,'Powder 2 toilet'); fx('lav',2,2.1,10.7,'Powder 2 lav')
fx('tub',2,2.3,14.3,'Bath 5 tub/shower'); fx('wc',2,4.0,17.6,'Bath 5 toilet'); fx('lav',2,4.4,21.3,'Bath 5 lav')
model['plumbing']=dict(fixtures=F, service=dict(water=[-38.1,55.0], septic=[-12.0,62.0], gasMeter=[-45.5,24.6]))
# ---------- HVAC (designed; plans show A/C closets + 4 condensers) ----------
model['hvac']=dict(
  condensers=[[-72.4,7.3],[-72.4,13.0],[-72.4,19.0],[68.6,24.4]],
  ahu=[dict(id='HP-1',lvl=2,x=-34.5,y=-5.7,serves='Game room · Exercise · Den · Patio side',tons=5),
       dict(id='HP-2',lvl=2,x=-23.0,y=22.6,serves='Kitchen · Mud · Craft · Utility · Bed 2',tons=5),
       dict(id='HP-3',lvl=2,x=4.4,y=8.9,serves='Second floor',tons=4),
       dict(id='HP-4',lvl=1,x=50.0,y=20.0,serves='Great room · Primary suite · Study · Foyer',tons=5)])
# ---------- roofs (primitives decoded from sheet 7 roof plan + elevation heights) ----------
# heights checked against elevations/sections, sheets 5-8 & 10; eave/rake edges = sheet 7 roof-plan outlines (audit 12/02)
TILE='tile'; MET='metal'
roofs=[
 # L2 main gable 4/12, ridge E-W at y=1.4
 dict(id='L2 main',type='gable',axis='x',x0=-36.7,x1=6.4,y0=-22.6,y1=25.4,ridge=1.4,zr=31.5,pitch=4,mat=TILE),  # ridge 31.5, eaves 23.5
 # L2 media room shed 3/12 sloping west
 dict(id='Media shed',type='shed',endFill=True,x0=-46.6,x1=-36.7,y0=-14.2,y1=16.8,low='w',zlow=22.65,pitch=3,mat=MET),
 # L2 rear gable (bedroom 3) 8/12 ridge N-S x=-29.4
 dict(id='Bed 3 gable',type='gable',axis='y',x0=-37.6,x1=-21.2,y0=-28.6,y1=-6.0,ridge=-29.4,zr=28.35,pitch=8,mat=TILE),
 # tower gable (bedroom 5) 8/12 ridge x=-1.6
 dict(id='Tower gable',type='gable',axis='y',x0=-10.4,x1=7.3,y0=8.0,y1=37.9,ridge=-1.6,zr=28.9,pitch=8,mat=TILE),
 # game room gable 4/12 ridge y=-4.4
 dict(id='Game room',type='gable',axis='x',x0=-69.9,x1=-46.6,y0=-29.0,y1=22.7,ridge=-4.4,zr=21.15,pitch=4,mat=TILE),
 dict(id='Game room ext',type='gable',axis='x',x0=-46.6,x1=-37.6,y0=-22.7,y1=-13.8,ridge=-4.4,zr=21.15,pitch=4,mat=TILE),
 # patio 1 shed 1.5/12 sloping north
 dict(id='Patio 1',type='shed',x0=-68.9,x1=-21.6,y0=-53.0,y1=-28.6,low='n',zlow=11.25,pitch=1.5,mat=MET),
 # carport / mud shed 3/12 sloping west
 dict(id='Carport shed',type='shed',endFill=True,x0=-56.9,x1=-31.7,y0=16.4,y1=43.2,low='w',zlow=11.08,pitch=3,mat=MET),
 # bedroom 2 wing gable 8/12 ridge x=-27.1
 dict(id='Bed 2 gable',type='gable',axis='y',x0=-37.7,x1=-16.4,y0=24.6,y1=52.7,ridge=-27.1,zr=20.4,pitch=8,mat=TILE),
 # metal shed between bed-2 wing and tower (8/12 sloping south)
 dict(id='Mud metal',type='shed',endFill=True,x0=-23.1,x1=-10.4,y0=25.4,y1=36.4,low='s',zlow=11.07,pitch=8,mat=MET),  # 8/12, top 18.4
 # great room / kitchen big roof 8/12 ridge y=8.4
 dict(id='Great room',type='gable',axis='x',x0=6.4,x1=53.5,y0=-1.3,y1=20.6,ridge=8.4,zr=23.8,pitch=8,mat=TILE),  # eaves N 17.3 / S 15.7
 # rear covered patio 2 shed (metal) sloping north
 dict(id='Patio 2',type='shed',x0=6.4,x1=34.0,y0=-22.6,y1=-1.3,low='n',zlow=12.24,pitch=3,mat=MET),  # 12.06 → 17.4
 # primary bedroom rear gable 8/12 ridge x=43.7
 dict(id='Primary gable',type='gable',axis='y',x0=33.6,x1=53.8,y0=-22.3,y1=5.3,ridge=43.7,zr=20.0,pitch=8,mat=TILE),
 # primary bath wing 8/12 ridge y=12.2
 dict(id='Primary bath',type='gable',axis='x',x0=53.5,x1=66.6,y0=-2.6,y1=28.4,ridge=12.2,zr=21.0,pitch=8,mat=TILE),  # eaves N 10.9 / S 10.0
 dict(id='Steam shed',type='shed',endFill=True,x0=66.6,x1=70.5,y0=-0.3,y1=16.2,low='e',zlow=10.7,pitch=3,mat=MET),
 # entry gable 8/12 ridge x=19.6
 dict(id='Entry gable',type='gable',axis='y',x0=10.8,x1=28.5,y0=12.4,y1=40.4,ridge=19.6,zr=19.26,pitch=8,mat=TILE),
 dict(id='Shed W of entry',type='shed',endFill=True,x0=7.3,x1=10.9,y0=20.6,y1=34.7,low='s',zlow=10.97,pitch=4,mat=MET),
 dict(id='Shed E of entry',type='shed',endFill=True,x0=28.4,x1=33.0,y0=20.6,y1=34.7,low='s',zlow=10.97,pitch=4,mat=MET),
 # study gable 8/12 ridge x=41.8
 dict(id='Study gable',type='gable',axis='y',x0=32.5,x1=51.1,y0=14.0,y1=50.7,ridge=41.8,zr=17.6,pitch=8,mat=TILE),
 # entry awning (metal, flat)
 dict(id='Entry awning',type='flat',x0=13.3,x1=26.0,y0=38.6,y1=43.0,z=10.0,th=1.05,mat=MET),  # top 10.0, bottom 8.95
 # detached garage 8/12 ridge N-S
 dict(id='Garage',type='gable',axis='y',x0=X0-1.2,x1=X1+1.2,y0=Y0-1.2,y1=Y1+1.2,ridge=(X0+X1)/2,zr=-0.5+17.56,pitch=8,mat=TILE,ends=[{'side':'s','mat':'siding'},{'side':'n','mat':'stone'}]),
]
model['roofs']=roofs
model['chimneys']=[dict(x0=-64.1,x1=-60.3,y0=-45.9,y1=-38.6,top=18.1,label='Patio 1 fireplace'),
                   dict(x0=5.1,x1=8.9,y0=4.8,y1=9.9,top=36.3,label='Faux chimney'),
                   dict(x0=31.9,x1=35.9,y0=6.7,y1=10.8,top=29.0,label='Great room fireplace')]
json.dump(model,open('model.json','w'),separators=(',',':'))
import os; print('model.json',os.path.getsize('model.json')//1024,'KB')
