"""Strata landscape set (2026-07-31) -> model['landscape'] refinements and model['site'] pool / spa / deck.

Run after tools/landscape.py. The landscape plan governs the pool, spa, pool deck and all hardscape
(architectural sheet 3 only labels a "POOL AREA"; site information is by others), so:
  * pool / spa / deck / feature wall come from L0.0 / L5.2 (registered on the house slab, scene feet);
  * the tan bands that landscape.py vectorized as "paving" are split into true sawn-limestone paving
    (entry walk, motor-court landing, west entry pad) and LIMESTONE PANCAKE BOULDER RETAINING WALL bands ("band");
  * the driveway outline is smoothed (raster stair-steps removed) and the car-symbol holes in the motor court filled;
  * the planter bed in front of the west wing (drawn on L1.0 as drive stipple) is a mulch bed with stepping pavers;
  * plants: every symbol on L5.1 / L5.2, named from the planting key (symbol-image match), replace the
    colour/size guesses; hardscape features (pots, trough, fire pit, chipping pads, drainage, cistern ...) are listed
    with their drawn positions.
Usage: python3 tools/landscape_plan.py data/model.json plan_plants.json
"""
import json, sys
from shapely.geometry import Polygon, box, MultiPolygon
from shapely.ops import unary_union

R1 = lambda v: round(v, 2)


def ring(g):
    return [[R1(x), R1(y)] for x, y in list(g.exterior.coords)[:-1]]


def polys(g):
    if g.is_empty: return []
    return list(g.geoms) if isinstance(g, MultiPolygon) or hasattr(g, 'geoms') else [g]


def reg(g, min_sf=12):
    out = []
    for p in polys(g):
        if p.geom_type != 'Polygon' or p.area < min_sf: continue
        p = p.simplify(0.15)
        out.append(dict(ext=ring(p), holes=[[[R1(x), R1(y)] for x, y in list(h.coords)[:-1]] for h in p.interiors if Polygon(h).area > 8], sf=round(p.area)))
    return out


def chaikin(pts, n=3):
    for _ in range(n):
        q = []
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            q += [(0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]), (0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1])]
        pts = q
    return pts


def smooth(p, tol=1.1):
    s = p.simplify(tol)
    ext = chaikin(list(s.exterior.coords)[:-1])
    return Polygon(ext)


def main(model_path, plants_path):
    m = json.load(open(model_path))
    L = m['landscape']; R = L['regions']
    topoly = lambda r: Polygon(r['ext'], r.get('holes', [])).buffer(0)

    # ---------- pool, spa, deck (L0.0 / L5.2) ----------
    water = unary_union([box(-1.2, -51.1, 49.9, -37.1), box(27.0, -37.1, 37.9, -34.6)])
    spa_o, spa_i = [37.9, -39.9, 51.4, -27.9], [39.4, -39.2, 49.4, -29.5]
    fwall = [49.9, -52.2, 51.3, -27.9]
    water = water.difference(box(*spa_o)).difference(box(*fwall))
    coping = water.buffer(1.0, join_style=2).difference(box(*spa_o)).difference(box(*fwall))
    coping = coping.intersection(box(-30, -52.2, 60, -20))
    deck = box(-22.0, -52.2, 53.5, -24.5)
    hole = unary_union([coping, box(*spa_o), box(*fwall)]).intersection(deck.buffer(-0.01))
    m['site']['pool'] = dict(
        source='Strata L0.0 / L5.2 (landscape set governs; sheet 3 only labels POOL AREA)',
        water=ring(water), coping=ring(coping.union(water)), deckHole=ring(hole),
        deck=-1.0,                         # deck top: 2 risers below FFE (steps at the house, L5.2)
        ledge=[-1.2, 6.8], steps=[6.8, 8.4, 9.9], bench=[27.0, -37.1, 37.9, -34.6],
        spa=dict(inner=spa_i, outer=spa_o), featureWall=fwall,
        stairsE=dict(x0=53.5, x1=57.1, flights=[[-25.5, -37.5, 11], [-43.5, -52.2, 9]]),
        stairsNW=dict(x0=-18.6, x1=-2.4, z0=-52.2, z1=-61.0, n=10),
        stepsS=[[7.0, 31.5], [36.5, 53.5]], stepsW=[-25.6, -22.0],
        pots=[[-4.1, -50.2, 3.0], [24.1, -34.1, 3.0], [-17.0, -26.0, 3.0]])
    m['site']['deck'] = ring(deck)

    # ---------- paving -> true paving + pancake-boulder wall bands ----------
    walk = box(13.6, 43.0, 26.4, 78.6)
    landing = box(3.0, 78.6, 33.0, 108.0)
    westpad = box(-56.5, 42.5, -43.6, 57.2)
    stepping = Polygon([(-44.5, 53.0), (-13.0, 52.6), (13.6, 47.0), (13.6, 54.2), (-12.0, 58.7), (-44.5, 58.7)])
    true_pave = unary_union([walk, landing, westpad])
    pav_all = [topoly(r) for r in R['paving']]
    # stair holes in the entry walk are filled (solid treads are modelled); the lawn/bed hole stays
    fill = lambda g: unary_union([Polygon(q.exterior, [h for h in q.interiors if Polygon(h).area > 120]).buffer(0) for q in polys(g)])
    pav_all[1] = fill(pav_all[1])
    allp = unary_union(pav_all)
    R['paving'] = reg(allp.intersection(unary_union([walk, landing])), 20)
    R['gravel'] = reg(unary_union([westpad, stepping]), 20)   # pavers with block spacers are modelled one by one on a gravel bed
    R['band'] = reg(allp.difference(true_pave).difference(stepping), 15)

    # ---------- drive: smooth outline, fill car-symbol holes; bed + stepping pavers in front of the west wing ----------
    d1 = max(polys(topoly(R['drive'][1])), key=lambda g: g.area)
    island = [h for h in d1.interiors if Polygon(h).area > 1500]
    d1s = Polygon(smooth(Polygon(d1.exterior)).exterior, [smooth(Polygon(h), 0.6).exterior.coords for h in island]).buffer(0)
    bed = Polygon(Polygon(R['drive'][0]['ext']).buffer(0).buffer(0.6).buffer(-0.6).exterior)
    R['drive'] = reg(d1s.difference(unary_union([bed, westpad, walk])), 200)
    R['mulch'] += reg(bed.difference(unary_union([westpad, walk])), 20)
    for r in R['mulch']:
        xs = [p[0] for p in r['ext']]; ys = [p[1] for p in r['ext']]
        if min(xs) < -140 and max(ys) < 16: r['raised'] = 3.0   # L5.1: LIMESTONE BLOCK RETAINING WALL T.O.W. 990.5'
    # nothing overlaps the pool deck; small planter between the two runs of steps at the house (L5.2)
    R['mulch'] = [r for q in R['mulch'] for r in (reg(topoly(q).difference(deck), 20) if topoly(q).intersects(deck) else [q])]
    R['mulch'].append(dict(ext=[[31.5, -24.5], [36.5, -24.5], [36.5, -21.6], [31.5, -21.6]], holes=[], sf=15))
    # garage-pad strip south of the detached garage (L5.1: 3 Pride of Barbados in a bed inside the L-wall)
    R['mulch'].append(dict(ext=[[-140.6, 71.0], [-117.0, 71.0], [-117.0, 76.2], [-140.6, 76.2]], holes=[], sf=123))
    R['gravel'] = reg(unary_union([topoly(r) for r in R['gravel']]).difference(unary_union([topoly(r) for r in R['mulch'] + R['paving']])), 6)
    # west side-yard path (L5.2) runs in the lawn along the west wing
    lawn = unary_union([topoly(r) for r in R['lawn']] + [box(-80.8, -62.0, -75.6, 5.0)])
    R['lawn'] = reg(lawn.difference(unary_union([topoly(r) for r in R['mulch'] + R['turf'] + R['gravel']])), 200)
    # parking stalls along the motor court (car symbols on L1.0 broke the stipple): close the drive's notches and
    # run it up to the neighbouring surfaces so no grass shows between drive, landing and walls
    d = unary_union([topoly(r) for r in R['drive']])
    d = d.buffer(8, join_style=1).buffer(-8, join_style=1).buffer(2.5, join_style=2)
    others = unary_union([topoly(r) for k in ('paving', 'band', 'mulch', 'meadow', 'gravel', 'lawn') for r in R[k]] + [box(*m['garage']['bbox'])] + [Polygon(q) for q in m['site']['slab']])
    R['drive'] = reg(d.difference(others.buffer(0.05)), 200)
    L['sf'] = {k: sum(p['sf'] for p in v) for k, v in R.items()}

    # ---------- plants (L5.1 / L5.2 symbols, named from the planting key) ----------
    P = json.load(open(plants_path))
    trees = {(-130.8, -6.3): 'Live oak', (-121.0, 3.1): 'Live oak', (-134.5, 6.2): 'Live oak', (66.7, -12.7): 'Live oak',
             (-9.6, 115.7): 'Live oak', (29.8, 56.4): 'Anacacho orchid'}
    out = []
    for p in P:
        sp = p['sp']
        if sp == 'Decorative planter': continue
        if sp == 'TREE?':
            sp = next((v for (x, y), v in trees.items() if abs(x - p['x']) < 0.6 and abs(y - p['y']) < 0.6), None)
            if not sp: continue
        out.append([sp, p['x'], p['y'], p['d']])
    # Pride of Barbados column on the east side bed (L5.1, 6' symbols)
    for x, y in [(70.0, 18.9), (69.8, 24.2), (69.9, 29.4), (69.4, 34.7), (68.8, 40.2)]:
        if not any(q[0] == 'Pride of Barbados' and abs(q[1] - x) < 1 and abs(q[2] - y) < 1 for q in out): out.append(['Pride of Barbados', x, y, 6.0])
    for x in (-133.0, -127.0, -121.0): out.append(['Pride of Barbados', x, 73.4, 6.0])   # garage-pad strip
    L['plants'] = [dict(sp=s, x=x, y=y, d=d) for s, x, y, d in out]

    # ---------- hardscape features ----------
    L['features'] = dict(
        source='Strata L1.0 / L2.0 / L5.1 / L5.2 / L6.0; positions registered on the house slab (scene ft)',
        pots=[[8.5, 36.0, 3.0], [9.9, 38.3, 2.3], [7.8, 38.5, 1.7], [31.2, 36.0, 3.0], [29.8, 38.3, 2.3], [31.9, 38.5, 1.7],
              [15.3, 42.0, 2.3], [24.4, 42.0, 2.3], [-113.1, 7.0, 3.0], [-110.1, 6.8, 2.3], [-113.4, 9.9, 2.3]],
        trough=[-4.6, 41.6, 3.2, 43.9],                     # L5.1 WATER FEAT. / L6.0 limestone trough water feature
        steppingPavers=dict(pts=[[-40.6, 56.6], [-36.1, 56.6], [-31.6, 56.6], [-27.1, 56.6], [-22.6, 56.6], [-18.1, 56.6], [-13.6, 55.6],
                                 [-9.1, 54.8], [-4.6, 54.0], [-0.1, 53.2], [4.4, 52.3], [8.9, 51.4]], w=3.0, d=4.0),
        westPad=[-56.0, 43.4, -44.2, 56.6],
        entryStairs=[dict(x0=15.0, x1=25.0, z0=58.4, z1=63.0, top=-1.0, bot=-3.0, n=4), dict(x0=15.0, x1=25.0, z0=73.6, z1=77.8, top=-3.25, bot=-5.25, n=4)],
        walkProfile=[[43.0, -0.25], [45.5, -0.25], [58.4, -1.0], [63.0, -3.0], [73.6, -3.25], [77.8, -5.25], [108.0, -5.5]],
        westPath=dict(x0=-80.4, x1=-76.6, z0=-62.0, z1=5.0, pitch=2.6, paver=2.0),   # L5.2 sawn limestone pavers with block spacers
        utility=dict(pad=[-76.0, 5.0, -70.6, 21.2], wall=[[-76.9, 3.8], [-76.9, 22.0], [-70.4, 22.0]], h=5.0),
        garagePadWall=[[-141.8, 17.0], [-141.8, 77.0], [-139.8, 79.0], [-117.0, 79.0]],
        firePit=dict(c=[-96.0, -71.0], d=3.5, gravel=[[-110.5, -62.0], [-82.0, -61.0], [-78.0, -66.0], [-79.5, -77.0], [-90.0, -80.5], [-104.0, -79.0], [-111.0, -72.0]], chairs=3),
        chipping=[[-87.0, -88.0], [-52.0, -95.0], [-10.0, -96.0], [10.0, -85.0]],
        cups=[[-121.0, -79.0], [-53.0, -77.0], [-23.0, -85.0], [37.0, -80.0]],
        curbWalls=[[-112.0, 101.0], [-140.0, 177.0]],
        inlets=[dict(k='catch basin inlet', x=-138.5, y=75.0), dict(k='catch basin inlet', x=4.3, y=76.0), dict(k='atrium drain inlet', x=27.1, y=85.6)],
        culvert=dict(inlet=[-118.0, 152.0], outlet=[-71.0, 174.0], d=1.5),
        outlets=[[-71.0, 174.0], [52.0, 108.0]],
        cistern=dict(c=[-199.0, 103.0], d=10.0, h=9.0),
        garage2=[[-228.0, 18.0], [-202.0, 24.0], [-207.0, 47.0], [-233.0, 40.0]],
        boulders=[[-18.0, 41.0, 3.0], [-13.0, 42.0, 2.5], [-8.0, 101.0, 3.5], [-36.0, 104.0, 3.0], [-32.0, 106.0, 2.5], [-62.0, 122.0, 3.5],
                  [-52.0, 128.0, 3.0], [-50.0, 132.0, 2.5], [-8.0, 135.0, 3.0], [-2.0, 133.0, 2.5]])
    json.dump(m, open(model_path, 'w'), separators=(',', ':'))
    print({k: len(v) for k, v in R.items()}, len(L['plants']), 'plants')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
