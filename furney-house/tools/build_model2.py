import sys; sys.path.insert(0,'tools')
from common import *
import pickle, json
from shapely.geometry import Point, Polygon
model=pickle.load(open('model_partial.pkl','rb'))
r2=lambda v:round(v,2)
# garage walls + openings come fully typed from build_model.py (whole sheet-4 garage plan)
g=model['garage']; X1=g['bbox'][2]; X0=g['bbox'][0]; Y0=g['bbox'][1]; Y1=g['bbox'][3]
# ---------- electrical ----------
# ---------- electrical (sheets 9-10): typed device transcription ----------
# The electrical sheets repeat the floor plan; the electrical layer is what is NOT on the plan sheet at the known offset.
# Symbols are then recognised geometrically (rings, $ glyphs, prongs, squares, fills) and labels (GFI, WP/GFI, HIGH,
# USB, 220V, SD/CMD, EXH., PEND. FIX., ...) are bound to the nearest symbol they annotate.

_ECOLS = {(0.0, 0.0, 0.0), (0.22, 0.22, 0.22), (0.0, 0.0, 0.5), (0.0, 0.0, 1.0)}
_BLUE = (0.0, 0.0, 1.0)
_GREEN = (0.0, 0.5, 0.25)


def _e_segs(page, R):
    out = []
    for x in page.get_drawings():
        col = tuple(round(v, 2) for v in (x.get('color') or ()))
        fill = tuple(round(v, 2) for v in (x.get('fill') or ()))
        w = round(x.get('width') or 0, 2)
        for it in x['items']:
            k = it[0]
            if k == 'l': pts = [(it[1].x, it[1].y), (it[2].x, it[2].y)]
            elif k == 'c': pts = [(it[1].x, it[1].y), (it[4].x, it[4].y)]
            elif k == 're':
                r = it[1]; pts = [(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1), (r.x0, r.y0)]
            elif k == 'qu':
                q = it[1]; pts = [(q.ul.x, q.ul.y), (q.ur.x, q.ur.y), (q.lr.x, q.lr.y), (q.ll.x, q.ll.y), (q.ul.x, q.ul.y)]
            else: continue
            for a, b in zip(pts, pts[1:]):
                if not (R[0] <= a[0] <= R[2] and R[1] <= a[1] <= R[3]): continue
                out.append(dict(a=a, b=b, k=k, col=col, fill=fill, w=w, t=x['type'], L=math.hypot(b[0] - a[0], b[1] - a[1])))
    return out


def _e_layer(E, P, dx, dy, R, RP):
    se = _e_segs(D[E - 1], R); sp = _e_segs(D[P - 1], RP)
    q = 0.5
    def key(s, ox=0.0, oy=0.0):
        a = (round((s['a'][0] - ox) / q), round((s['a'][1] - oy) / q)); b = (round((s['b'][0] - ox) / q), round((s['b'][1] - oy) / q))
        return tuple(sorted([a, b]))
    keys = set()
    for s in sp:
        k = key(s)
        for i in (-1, 0, 1):
            for j in (-1, 0, 1): keys.add(((k[0][0] + i, k[0][1] + j), (k[1][0] + i, k[1][1] + j)))
    return [s for s in se if key(s, dx, dy) not in keys]


def _uf(segs, eps=0.15):
    par = list(range(len(segs)))
    def f(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    idx = {}
    for i, s in enumerate(segs):
        for p in (s['a'], s['b']):
            k = (round(p[0] / eps), round(p[1] / eps))
            for a in (-1, 0, 1):
                for b in (-1, 0, 1):
                    j = idx.get((k[0] + a, k[1] + b))
                    if j is not None: par[f(i)] = f(j)
            idx[k] = i
    C = collections.defaultdict(list)
    for i in range(len(segs)): C[f(i)].append(segs[i])
    return list(C.values())


def _bbox(segs):
    xs = [p[0] for s in segs for p in (s['a'], s['b'])]; ys = [p[1] for s in segs for p in (s['a'], s['b'])]
    return min(xs), min(ys), max(xs), max(ys)


class _Grid:
    def __init__(self, S, G=8):
        self.G = G; self.d = collections.defaultdict(list); self.S = S
        for i, s in enumerate(S):
            x0, x1 = sorted((s['a'][0], s['b'][0])); y0, y1 = sorted((s['a'][1], s['b'][1]))
            for gx in range(int(x0 // G), int(x1 // G) + 1):
                for gy in range(int(y0 // G), int(y1 // G) + 1): self.d[(gx, gy)].append(i)
    def near(self, x, y, R):
        G = self.G; out = set()
        for gx in range(int((x - R) // G), int((x + R) // G) + 1):
            for gy in range(int((y - R) // G), int((y + R) // G) + 1): out.update(self.d.get((gx, gy), ()))
        return [self.S[i] for i in out]


def _rings(S, maxlen=3.6):
    """closed circular polylines (as drawn, 16+ chords) even when strokes inside touch them"""
    out = []
    for comp in _uf([s for s in S if s['L'] < maxlen]):
        if len(comp) < 6: continue
        x0, y0, x1, y1 = _bbox(comp); w, h = x1 - x0, y1 - y0
        if w < 0.8 or h < 0.8 or abs(w - h) > 0.25 * max(w, h): continue
        cx, cy, R = (x0 + x1) / 2, (y0 + y1) / 2, (w + h) / 4
        on = [s for s in comp if all(abs(math.hypot(p[0] - cx, p[1] - cy) - R) < 0.13 * R + 0.05 for p in (s['a'], s['b']))]
        if len(on) < 8: continue
        P = [p for s in on for p in (s['a'], s['b'])]
        d = [math.hypot(p[0] - cx, p[1] - cy) for p in P]; m = sum(d) / len(d)
        sd = (sum((v - m) ** 2 for v in d) / len(d)) ** 0.5
        cov = len(set(int(((math.atan2(p[1] - cy, p[0] - cx) + math.pi) / (2 * math.pi)) * 16) % 16 for p in P))
        if sd / m < 0.12 and cov >= 12: out.append(dict(x=cx, y=cy, r=m, interior=len(comp) - len(on)))
    return out


def _ring_ctx(r, grid):
    x, y, R = r['x'], r['y'], r['r']
    segs = grid.near(x, y, R + 26)
    def cover(axis):
        offs = collections.defaultdict(list)
        for s in segs:
            if axis == 'h' and abs(s['a'][1] - s['b'][1]) > 0.05: continue
            if axis == 'v' and abs(s['a'][0] - s['b'][0]) > 0.05: continue
            if s['L'] < 0.8: continue
            o = (s['a'][1] - y) if axis == 'h' else (s['a'][0] - x)
            if abs(o) > R * 0.7: continue
            lo = (min(s['a'][0], s['b'][0]) - x) if axis == 'h' else (min(s['a'][1], s['b'][1]) - y)
            hi = (max(s['a'][0], s['b'][0]) - x) if axis == 'h' else (max(s['a'][1], s['b'][1]) - y)
            offs[round(o * 4) / 4].append((lo, hi))
        return [o for o, iv in offs.items() if min(a for a, b in iv) < -R * 0.9 and max(b for a, b in iv) > R * 0.9]
    r['ph'] = cover('h'); r['pv'] = cover('v')
    r['nin'] = sum(1 for s in segs if math.hypot((s['a'][0] + s['b'][0]) / 2 - x, (s['a'][1] + s['b'][1]) / 2 - y) < R * 0.75)
    st = []
    for s in segs:
        da = math.hypot(s['a'][0] - x, s['a'][1] - y); db = math.hypot(s['b'][0] - x, s['b'][1] - y)
        lo, hi = min(da, db), max(da, db)
        if abs(lo - R) < 0.6 and R + 1.5 < hi < R + 9:
            p = s['a'] if da > db else s['b']; st.append(math.degrees(math.atan2(p[1] - y, p[0] - x)))
    r['stems'] = st
    r['sq'] = sum(1 for s in segs if 2 * R * 0.9 < s['L'] < 2 * R * 1.4 and (abs(abs(s['a'][1] - y) - s['L'] / 2) < 0.6 or abs(abs(s['a'][0] - x) - s['L'] / 2) < 0.6))
    r['outer'] = sum(1 for s in segs if R + 3 < math.hypot((s['a'][0] + s['b'][0]) / 2 - x, (s['a'][1] + s['b'][1]) / 2 - y) < R + 26)
    return r


def _blue_recs(S):
    """dashed blue receptacles (concealed / appliance): 2 parallel prong lines (3 for 220V) through a dashed circle"""
    B = [s for s in S if s['col'] == _BLUE]
    prong = [s for s in B if 4 < s['L'] < 9]
    arcs = [s for s in B if 0.5 < s['L'] < 3.2]
    pairs = []
    for i in range(len(prong)):
        a = prong[i]; ua = ((a['b'][0] - a['a'][0]) / a['L'], (a['b'][1] - a['a'][1]) / a['L'])
        for j in range(i + 1, len(prong)):
            b = prong[j]; ub = ((b['b'][0] - b['a'][0]) / b['L'], (b['b'][1] - b['a'][1]) / b['L'])
            if abs(ua[0] * ub[1] - ua[1] * ub[0]) > 0.09: continue
            mx, my = (b['a'][0] + b['b'][0]) / 2 - a['a'][0], (b['a'][1] + b['b'][1]) / 2 - a['a'][1]
            perp = abs(-mx * ua[1] + my * ua[0])
            if not 1.2 < perp < 3.7: continue
            ta = sorted([0, a['L']]); tb = sorted([(b['a'][0] - a['a'][0]) * ua[0] + (b['a'][1] - a['a'][1]) * ua[1], (b['b'][0] - a['a'][0]) * ua[0] + (b['b'][1] - a['a'][1]) * ua[1]])
            if min(ta[1], tb[1]) - max(ta[0], tb[0]) < 2.5: continue
            pairs.append((a, b, ua))
    # cluster pairs → symbols
    syms = []
    for a, b, u in pairs:
        c = ((a['a'][0] + a['b'][0] + b['a'][0] + b['b'][0]) / 4, (a['a'][1] + a['b'][1] + b['a'][1] + b['b'][1]) / 4)
        for sm in syms:
            if math.hypot(sm['c'][0] - c[0], sm['c'][1] - c[1]) < 14 and abs(abs(sm['u'][0] * u[0] + sm['u'][1] * u[1]) - 1) < 0.02:
                sm['lines'].update([id(a), id(b)]); sm['segs'] += [a, b]; break
        else: syms.append(dict(c=c, u=u, lines={id(a), id(b)}, segs=[a, b]))
    out = []
    for sm in syms:
        u = sm['u']; n = (-u[1], u[0])
        P = [p for s in sm['segs'] for p in (s['a'], s['b'])]
        offs = sorted(set(round((p[0] * n[0] + p[1] * n[1]) * 2) / 2 for p in P))
        mid = sum(p[0] * n[0] + p[1] * n[1] for p in P) / len(P)
        along = [p[0] * u[0] + p[1] * u[1] for p in P]
        a0, a1 = min(along), max(along)
        near = [s for s in arcs if abs(((s['a'][0] + s['b'][0]) / 2) * n[0] + ((s['a'][1] + s['b'][1]) / 2) * n[1] - mid) < 8 and a0 - 4 < ((s['a'][0] + s['b'][0]) / 2) * u[0] + ((s['a'][1] + s['b'][1]) / 2) * u[1] < a1 + 4]
        if near:
            al = [p[0] * u[0] + p[1] * u[1] for s in near for p in (s['a'], s['b'])]
            ca = (min(al) + max(al)) / 2
        else: ca = (a0 + a1) / 2
        x = ca * u[0] + mid * n[0]; y = ca * u[1] + mid * n[1]
        out.append(dict(x=x, y=y, lines=len(offs), u=u))
    return out


def _find_circle_local(segs, rmin, rmax):
    """circle centre from consecutive short chords (any segment count); returns (x, y, r, votes)"""
    V = collections.defaultdict(list)
    sh = [s for s in segs if 0.05 < s['L'] < 4]
    for i, s in enumerate(sh):
        for e, p in ((0, s['a']), (1, s['b'])): V[(round(p[0] * 20), round(p[1] * 20))].append((i, e))
    votes = []
    for lst in V.values():
        for x in range(len(lst)):
            for y in range(x + 1, len(lst)):
                (i, ei), (j, ej) = lst[x], lst[y]
                si, sj = sh[i], sh[j]
                p = si['a'] if ei == 0 else si['b']; a = si['b'] if ei == 0 else si['a']; b = sj['b'] if ej == 0 else sj['a']
                ax, ay = a; bx, by = p; cx, cy = b
                d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
                if abs(d) < 1e-9: continue
                ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d
                uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d
                r = math.hypot(ax - ux, ay - uy)
                if rmin <= r <= rmax: votes.append((ux, uy, r))
    best = None
    for v in votes:
        sup = [w for w in votes if math.hypot(w[0] - v[0], w[1] - v[1]) < 0.8 and abs(w[2] - v[2]) < 1.0]
        if best is None or len(sup) > len(best): best = sup
    if not best: return None
    return (sum(w[0] for w in best) / len(best), sum(w[1] for w in best) / len(best), sorted(w[2] for w in best)[len(best) // 2], len(best))


def _texts(pg, R):
    seen = set(); out = []
    for b in D[pg - 1].get_text('dict', clip=pymupdf.Rect(*R))['blocks']:
        for l in b.get('lines', []):
            t = ' '.join(s['text'] for s in l['spans']).strip()
            if not t: continue
            k = (t, round(l['bbox'][0]), round(l['bbox'][1]))
            if k in seen: continue
            seen.add(k); out.append(dict(t=t, bb=l['bbox'], size=l['spans'][0]['size'], dir=l['dir'], blue=l['spans'][0]['color'] == 0x0000ff))
    return out


def _rdist(x, y, bb):
    dx = max(bb[0] - x, 0, x - bb[2]); dy = max(bb[1] - y, 0, y - bb[3]); return math.hypot(dx, dy)


def _bind(labels, cands, maxd):
    """greedy one-to-one label → symbol binding by distance from symbol centre to the label box"""
    pairs = sorted((_rdist(c['x'], c['y'], l['bb']), li, ci) for li, l in enumerate(labels) for ci, c in enumerate(cands) if _rdist(c['x'], c['y'], l['bb']) < maxd)
    ul, uc, out = set(), set(), []
    for d, li, ci in pairs:
        if li in ul or ci in uc: continue
        ul.add(li); uc.add(ci); out.append((labels[li], cands[ci]))
    return out, [l for i, l in enumerate(labels) if i not in ul]


def elec_devices(E, P, ddx, ddy, R, RP, lvl, rooms, T):
    """E/P: electrical sheet and its plan sheet; (ddx, ddy): sheet-to-sheet offset; T: page → plan feet"""
    layer = _e_layer(E, P, ddx, ddy, R, RP)
    S = [s for s in layer if s['t'] != 'f']
    SC = [s for s in S if s['col'] in _ECOLS]
    grid = _Grid(SC)
    fills = [s for s in layer if s['t'] in ('f', 'fs') and s['fill'] == (0.0, 0.0, 0.0)]
    TX = _texts(E, R)
    L = lambda pred: [t for t in TX if pred(t['t'])]
    sym = []  # symbols in page coordinates
    def add(t, x, y, **k): d = dict(t=t, x=x, y=y); d.update(k); sym.append(d); return d
    base = _rings(SC)
    # second pass without axis-aligned strokes: rings that a wall / stringer line runs straight through (stair cans)
    for r in _rings([s for s in SC if not (abs(s['a'][0] - s['b'][0]) < 0.02 or abs(s['a'][1] - s['b'][1]) < 0.02)]):
        if not any(math.hypot(q['x'] - r['x'], q['y'] - r['y']) < 1.0 and abs(q['r'] - r['r']) < 1.0 for q in base): base.append(r)
    # rings that touch a $ glyph or another short-stroke symbol merge into one component and fail the bbox test:
    # fit the circle from its chords, peel its strokes off, and keep the remainder for the $ test below
    resid = []
    for comp in _uf([s for s in SC if s['L'] < 3.6]):
        peeled = False
        for _ in range(3):
            if len(comp) < 20: break
            c = _find_circle_local(comp, 2.2, 8.6)
            if not c or c[3] < 6: break
            cx, cy, rr = c[0], c[1], c[2]
            on = [s for s in comp if all(abs(math.hypot(p[0] - cx, p[1] - cy) - rr) < 0.13 * rr + 0.05 for p in (s['a'], s['b']))]
            Pn = [p for s in on for p in (s['a'], s['b'])]
            if len(on) < 8: break
            dd = [math.hypot(p[0] - cx, p[1] - cy) for p in Pn]; m = sum(dd) / len(dd)
            sd = (sum((v - m) ** 2 for v in dd) / len(dd)) ** 0.5
            cov = len(set(int(((math.atan2(p[1] - cy, p[0] - cx) + math.pi) / (2 * math.pi)) * 16) % 16 for p in Pn))
            if sd / m >= 0.12 or cov < 12: break
            if not any(math.hypot(q['x'] - cx, q['y'] - cy) < 1.0 and abs(q['r'] - m) < 1.0 for q in base): base.append(dict(x=cx, y=cy, r=m, interior=0, split=1))
            ids = {id(s) for s in on}; comp = [s for s in comp if id(s) not in ids]; peeled = True
        if peeled: resid += comp
    rings = [_ring_ctx(r, grid) for r in base]
    for r in rings:
        rad = r['r']
        if 2.4 < rad < 3.6:
            if r['sq'] >= 2 and not any(math.hypot(q['x'] - r['x'], q['y'] - r['y']) < 1 and 5 < q['r'] < 7 for q in rings): add('can', r['x'], r['y'])
        elif 3.6 <= rad < 4.6: add('_r4', r['x'], r['y'])
        elif rad < 1.6: add('_r1', r['x'], r['y'])
        elif 5 < rad < 7:
            if len(r['ph']) >= 2 or len(r['pv']) >= 2: add('rec', r['x'], r['y'], o='h' if len(r['ph']) >= 2 else 'v')
            elif r['interior'] > 3 or r['nin'] > 6: add('_r6in', r['x'], r['y'])
            elif r['stems']: add('_wall', r['x'], r['y'], ang=r['stems'][0])
            else: add('_r6', r['x'], r['y'])
            if r['stems'] and sym[-1]['t'] == '_r6in': sym[-1]['stem'] = 1
        elif 7 <= rad < 8.6: add('fan' if r['outer'] > 25 else 'flush', r['x'], r['y'])
    # $ switch glyphs
    for comp in _uf([s for s in SC if s['L'] < 3.6]) + _uf(resid):
        x0, y0, x1, y1 = _bbox(comp); w, h = x1 - x0, y1 - y0
        if 13 <= len(comp) <= 17 and ((4.3 < w < 6.2 and 8.8 < h < 11) or (4.3 < h < 6.2 and 8.8 < w < 11)):
            add('switch', (x0 + x1) / 2, (y0 + y1) / 2)
    # blue (concealed / appliance) receptacles
    for b in _blue_recs(S): add('_blue', b['x'], b['y'], lines=b['lines'])
    # whole-geometry comps for squares, bow-ties (double flood), diamonds (TV/data), rectangles
    comps = _uf([s for s in SC if s['L'] < 30])
    for comp in comps:
        x0, y0, x1, y1 = _bbox(comp); w, h = x1 - x0, y1 - y0; n = len(comp)
        if 6 <= n <= 9 and 9 < w < 15 and 9 < h < 15:
            cnt = collections.Counter((round(p[0], 1), round(p[1], 1)) for s in comp for p in (s['a'], s['b']))
            apex, k = cnt.most_common(1)[0]
            if k >= 4: add('_flood', apex[0], apex[1])
        elif 5 <= n <= 8 and ((13 < w < 19 and 2.8 < h < 6) or (13 < h < 19 and 2.8 < w < 6)):
            dia = [s for s in comp if 1.5 < s['L'] < 4.5 and abs(s['a'][0] - s['b'][0]) > 0.5 and abs(s['a'][1] - s['b'][1]) > 0.5]
            if len(dia) == 4:
                dx0, dy0, dx1, dy1 = _bbox(dia)
                ends = collections.Counter((round(p[0], 1), round(p[1], 1)) for q in dia for p in (q['a'], q['b']))
                if abs((dx1 - dx0) - (dy1 - dy0)) > 1.0 or max(q['L'] for q in dia) > 1.3 * min(q['L'] for q in dia) or any(v != 2 for v in ends.values()): continue
                P = [p for s in dia for p in (s['a'], s['b'])]
                add('_diamond', sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P))
    # accent lights: half-filled circle in an 8" square (+ direction triangle)
    for comp in _uf(fills, eps=0.3):
        x0, y0, x1, y1 = _bbox(comp); w, h = x1 - x0, y1 - y0
        if (2.2 < w < 4.2 and 6 < h < 8.2) or (2.2 < h < 4.2 and 6 < w < 8.2):
            sq = [s for s in grid.near((x0 + x1) / 2, (y0 + y1) / 2, 8) if 7 < s['L'] < 9.5 and (abs(s['a'][0] - s['b'][0]) < 0.05 or abs(s['a'][1] - s['b'][1]) < 0.05)]
            if sq:
                bx0, by0, bx1, by1 = _bbox(sq); add('accent', (bx0 + bx1) / 2, (by0 + by1) / 2)
            else: add('accent', (x0 + x1) / 2, (y0 + y1) / 2)
    # ---------- label-driven symbols ----------
    def nearest(lab, kinds, maxd):
        c = [s for s in sym if s['t'] in kinds and not s.get('bound')]
        c = [(s, _rdist(s['x'], s['y'], lab['bb'])) for s in c]
        c = [x for x in c if x[1] < maxd]
        return min(c, key=lambda x: x[1])[0] if c else None
    unk = []
    for lab in L(lambda t: t.startswith('EXH')):
        s = nearest(lab, ('_r6in', '_r6'), 30)
        if s: s['t'] = 'exhaust'; s['bound'] = 1
        else: unk.append(('EXH.', lab))
    for lab in sorted(L(lambda t: t.startswith('110V SD/') or t == 'SD' or t.startswith('110V SD')), key=lambda l: 0 if 'SD/' in l['t'] else 1):
        s = nearest(lab, ('_r6in', '_r6'), 30)
        if s:
            s['t'] = 'smoke_co' if 'SD/' in lab['t'] else 'smoke'; s['bound'] = 1
        else: unk.append((lab['t'], lab))
    for lab in L(lambda t: t.startswith('PEND. FIX')):
        s = nearest(lab, ('_r4',), 30)
        if s: s['t'] = 'pendant'; s['bound'] = 1
        else: unk.append(('PEND', lab))
    for lab in L(lambda t: t.startswith('F.P')):
        s = nearest(lab, ('_r1',), 20)
        if s: s['t'] = 'rec_floor'; s['bound'] = 1
        else: unk.append(('F.P.', lab))
    for lab in L(lambda t: t.startswith('HANG. FIX')):
        cx, cy = (lab['bb'][0] + lab['bb'][2]) / 2, (lab['bb'][1] + lab['bb'][3]) / 2
        c = _find_circle_local(grid.near(cx, cy, 45), 1.5, 6)
        if c and math.hypot(c[0] - cx, c[1] - cy) < 45: add('chandelier', c[0], c[1], bound=1)
        else: unk.append(('HANG', lab))
    for lab in L(lambda t: t.startswith('LINEAR LT')):
        cx, cy = (lab['bb'][0] + lab['bb'][2]) / 2, (lab['bb'][1] + lab['bb'][3]) / 2
        best = None
        for comp in _uf([s for s in SC if math.hypot((s['a'][0] + s['b'][0]) / 2 - cx, (s['a'][1] + s['b'][1]) / 2 - cy) < 90]):
            if len(comp) < 4: continue
            x0, y0, x1, y1 = _bbox(comp); w, h = x1 - x0, y1 - y0
            if max(w, h) > 30 and min(w, h) > 4 and max(w, h) / min(w, h) > 3 and _rdist(cx, cy, (x0, y0, x1, y1)) < 60:
                if best is None or _rdist(cx, cy, (x0, y0, x1, y1)) < best[0]: best = (_rdist(cx, cy, (x0, y0, x1, y1)), (x0, y0, x1, y1))
        if not best:  # dashed outline: two parallel dashed lines 8-16 pt apart
            dsh = [q for q in grid.near(cx, cy, 90) if q['col'] == (0.0, 0.0, 0.0) and 2.5 < q['L'] < 6.5 and (abs(q['a'][0] - q['b'][0]) < 0.05 or abs(q['a'][1] - q['b'][1]) < 0.05)]
            ln = collections.defaultdict(list)
            for q in dsh: ln[('v', round(q['a'][0] * 2) / 2) if abs(q['a'][0] - q['b'][0]) < 0.05 else ('h', round(q['a'][1] * 2) / 2)].append(q)
            for (o, c0), l0 in ln.items():
                for (o2, c1), l1 in ln.items():
                    if o2 != o or not 8 < c1 - c0 < 16 or len(l0) < 5 or len(l1) < 5: continue
                    x0, y0, x1, y1 = _bbox(l0 + l1); d = _rdist(cx, cy, (x0, y0, x1, y1))
                    if d < 70 and (best is None or d < best[0]): best = (d, (x0, y0, x1, y1))
        if best:
            x0, y0, x1, y1 = best[1]; add('linear', (x0 + x1) / 2, (y0 + y1) / 2, len=max(x1 - x0, y1 - y0) / 18, dir='v' if (y1 - y0) > (x1 - x0) else 'h', bound=1)
        else: unk.append(('LINEAR', lab))
    for lab in L(lambda t: t.startswith('CT / GFI')):
        cx, cy = lab['bb'][0], (lab['bb'][1] + lab['bb'][3]) / 2
        c = _find_circle_local([s for s in grid.near(cx - 20, cy, 25)], 1.2, 3.5)
        if c and c[3] >= 4: add('rec_ct', c[0], c[1], bound=1)
        else: unk.append(('CT', lab))
    for lab in L(lambda t: t.startswith('P.B')):
        cand = [comp for comp in _uf(fills, eps=0.3)]
        lx, ly = (lab['bb'][0] + lab['bb'][2]) / 2, (lab['bb'][1] + lab['bb'][3]) / 2
        cand += [[q for q in comp if q['L'] < 5.5] for comp in _uf([q for q in grid.near(lx, ly, 20) if 2.4 < q['L'] < 5.5 and (abs(q['a'][0] - q['b'][0]) < 0.05 or abs(q['a'][1] - q['b'][1]) < 0.05)])]
        best = None
        for comp in cand:
            if not comp: continue
            x0, y0, x1, y1 = _bbox(comp)
            if max(x1 - x0, y1 - y0) > 5.5 or min(x1 - x0, y1 - y0) < 1.5 or abs((x1 - x0) - (y1 - y0)) > 1.2: continue
            d = _rdist((x0 + x1) / 2, (y0 + y1) / 2, lab['bb'])
            if d < 15 and (best is None or d < best[0]): best = (d, ((x0 + x1) / 2, (y0 + y1) / 2))
        if best: add('pb', best[1][0], best[1][1], bound=1)
        else: unk.append(('P.B.', lab))
    for lab in L(lambda t: t.startswith('65" A.F.F')):
        best = None
        for comp in comps:
            x0, y0, x1, y1 = _bbox(comp); w, h = x1 - x0, y1 - y0
            if 18 < max(w, h) < 23 and 5.5 < min(w, h) < 8:
                d = _rdist((x0 + x1) / 2, (y0 + y1) / 2, lab['bb'])
                if d < 30 and (best is None or d < best[0]): best = (d, (x0, y0, x1, y1))
        if best:
            x0, y0, x1, y1 = best[1]; add('av_box', (x0 + x1) / 2, (y0 + y1) / 2, bound=1)
            sym[:] = [q for q in sym if not (q['t'] == 'can' and x0 - 1 < q['x'] < x1 + 1 and y0 - 1 < q['y'] < y1 + 1)]  # the box's own circles
        else: unk.append(('65AFF', lab))
    # under-cabinet light strips (dashed 1.6" strips) near each U.C.L. label
    dash = [s for s in SC if s['col'] == (0.0, 0.0, 0.0) and s['w'] == 0.36 and 1.2 < s['L'] < 5.5 and (abs(s['a'][0] - s['b'][0]) < 0.05 or abs(s['a'][1] - s['b'][1]) < 0.05)]
    used = set()
    for lab in L(lambda t: t.startswith('U.C.L')):
        cx, cy = (lab['bb'][0] + lab['bb'][2]) / 2, (lab['bb'][1] + lab['bb'][3]) / 2
        lines = collections.defaultdict(list)
        for s in dash:
            if id(s) in used or math.hypot((s['a'][0] + s['b'][0]) / 2 - cx, (s['a'][1] + s['b'][1]) / 2 - cy) > 45: continue
            hz = abs(s['a'][1] - s['b'][1]) < 0.05
            lines[('h', round(s['a'][1] * 4) / 4) if hz else ('v', round(s['a'][0] * 4) / 4)].append(s)
        best = None
        for (o, c0), lst in lines.items():
            for (o2, c1), lst2 in lines.items():
                if o2 != o or not 1.2 < c1 - c0 < 2.2 or len(lst) < 2 or len(lst2) < 2: continue
                segs = lst + lst2
                x0, y0, x1, y1 = _bbox(segs)
                d = _rdist(cx, cy, (x0, y0, x1, y1))
                if best is None or d < best[0]: best = (d, segs, o, (x0, y0, x1, y1))
        if best and best[0] < 30:
            for s in best[1]: used.add(id(s))
            x0, y0, x1, y1 = best[3]; add('ucl', (x0 + x1) / 2, (y0 + y1) / 2, len=max(x1 - x0, y1 - y0) / 18, dir=best[2], bound=1)
        else: unk.append(('UCL', lab))
    # toe-kick LED runs (green dash-dot)
    G = [s for s in S if s['col'] == _GREEN and s['L'] > 0.3]
    runs = collections.defaultdict(list)
    for s in G:
        hz = abs(s['a'][1] - s['b'][1]) < 0.3; vt = abs(s['a'][0] - s['b'][0]) < 0.3
        if not (hz or vt): continue
        runs[('h', round(s['a'][1])) if hz else ('v', round(s['a'][0]))].append(s)
    for (o, c), lst in runs.items():
        lst.sort(key=lambda s: min(s['a'][0], s['b'][0]) if o == 'h' else min(s['a'][1], s['b'][1]))
        cur = []
        def flush(cur):
            if not cur: return
            x0, y0, x1, y1 = _bbox(cur)
            if max(x1 - x0, y1 - y0) > 8: add('toekick', (x0 + x1) / 2, (y0 + y1) / 2, len=max(x1 - x0, y1 - y0) / 18, dir=o)
        last = None
        for s in lst:
            a = min(s['a'][0], s['b'][0]) if o == 'h' else min(s['a'][1], s['b'][1]); b = max(s['a'][0], s['b'][0]) if o == 'h' else max(s['a'][1], s['b'][1])
            if last is not None and a - last > 8: flush(cur); cur = []
            cur.append(s); last = b if last is None else max(last, b)
        flush(cur)
    # ---------- label modifiers ----------
    recs = [s for s in sym if s['t'] == 'rec']; blues = [s for s in sym if s['t'] == '_blue']
    for s in blues: s['t'] = 'rec_appl'
    diam = [s for s in sym if s['t'] == '_diamond']
    for lab, s in _bind(L(lambda t: t == 'OUTLET'), blues, 100)[0]: s['t'] = 'rec_drawer'
    for lab, s in _bind(L(lambda t: t == '220V'), blues + recs, 22)[0]: s['t'] = 'rec_220'
    for lab, s in _bind(L(lambda t: t == 'WP/GFI'), recs, 16)[0]: s['t'] = 'rec_wp'
    gl = L(lambda t: t == 'GFI')
    for lab, s in _bind([l for l in gl if not l['blue']], [s for s in recs if s['t'] == 'rec'], 16)[0] + _bind([l for l in gl if l['blue']], [s for s in blues if s['t'] in ('rec_appl', 'rec_drawer')], 16)[0]:
        if s['t'] == 'rec': s['t'] = 'rec_gfi'
        else: s['gfi'] = True
    for lab, s in _bind(L(lambda t: t.startswith('# USB')), [s for s in recs if s['t'] == 'rec'], 16)[0]: s['t'] = 'rec_usb'
    hi = L(lambda t: t.startswith('HIGH'))
    for lab, s in _bind(hi, [s for s in recs if s['t'] == 'rec'] + diam, 16)[0]:
        s['t'] = 'tv_data' if s['t'] == '_diamond' else 'rec_high'
    for s in diam:
        if s['t'] == '_diamond': s['t'] = 'tv_data'
    cans = [s for s in sym if s['t'] == 'can']
    for lab, s in _bind(L(lambda t: t == 'WP'), cans, 16)[0]: s['wet'] = True
    sw = [s for s in sym if s['t'] == 'switch']
    # subscripts sit at (+5, +3.5) pt from their $ glyph in the text's own frame (measured: 58/58 digits)
    for lab in L(lambda t: t in ('3', '4', '5', 'D')):
        cx, cy = (lab['bb'][0] + lab['bb'][2]) / 2, (lab['bb'][1] + lab['bb'][3]) / 2; d = lab['dir']; dn = (-d[1], d[0])
        best = None
        for q in sw:
            vx, vy = cx - q['x'], cy - q['y']; al = vx * d[0] + vy * d[1]; dw = vx * dn[0] + vy * dn[1]
            err = math.hypot(al - 5, dw - 3.5)
            if err < 2.2 and (best is None or err < best[0]): best = (err, q)
        if best: best[1]['t'] = {'3': 'switch3', '4': 'switch4', '5': 'switch5', 'D': 'switch_dim'}[lab['t']]
        else: unk.append(('digit ' + lab['t'], lab))
    # ---------- typing of leftovers ----------
    pg_rooms = [Polygon(r['poly']) for r in rooms if r['lvl'] == lvl and len(r['poly']) >= 3]
    def inside(xf, yf): return any(p.buffer(0.6).contains(Point(xf, yf)) for p in pg_rooms)
    for s in sym:
        if s['t'] == '_r6in' and s.get('stem'): s['t'] = '_wall'
        if s['t'] == '_wall': s['t'] = 'sconce' if inside(*T(s['x'], s['y'])) else 'ext_light'
        elif s['t'] == '_flood': s['t'] = 'flood'
    heat = L(lambda t: t.startswith('CEILING HEATERS'))
    for lab in heat:
        add('heater', (lab['bb'][0] + lab['bb'][2]) / 2, (lab['bb'][1] + lab['bb'][3]) / 2, unplaced=True)
    leftovers = [s for s in sym if s['t'].startswith('_')]
    # ---------- mounting heights & notes ----------
    AFF = {'rec': (1.33, 'standard 16"'), 'rec_usb': (1.33, 'standard 16"'), 'rec_gfi': (3.5, 'counter/vanity GFI (standard)'),
           'rec_wp': (1.5, 'exterior WP/GFI (standard)'), 'rec_high': (5.42, 'HIGH V.I.F. - 65" A.F.F. per the TV notes on this sheet; verify in field'),
           'rec_220': (3.5, '220V (standard)'), 'rec_floor': (0.0, 'floor box (F.P.)'), 'rec_ct': (3.0, 'countertop pop-up (CT/GFI)'),
           'rec_drawer': (2.5, 'in-drawer receptacle (DRAWER OUTLET)'), 'rec_appl': (1.33, 'appliance/concealed receptacle (dashed on plan)'),
           'av_box': (5.42, '65" A.F.F. per plan note'), 'tv_data': (5.42, 'TV/data jack - HIGH V.I.F.; 65" A.F.F. assumed'),
           'switch': (4.0, 'standard'), 'switch3': (4.0, '3-way'), 'switch4': (4.0, '4-way'), 'switch5': (4.0, '"$5" as drawn (no legend in set)'),
           'switch_dim': (4.0, 'dimmer'), 'pb': (4.0, 'push button'), 'sconce': (6.5, 'wall bracket light (standard)'),
           'ext_light': (7.0, 'exterior wall light (standard)'), 'flood': (9.0, 'double flood at eave (height assumed)')}
    def room_name(xf, yf):
        for r in rooms:
            if r['lvl'] == lvl and len(r['poly']) >= 3 and Polygon(r['poly']).buffer(0.6).contains(Point(xf, yf)): return (r['name'] or '').upper()
        return ''
    WET = ('BATH', 'PWDR', 'KITCHEN', 'PANTRY', 'UTILITY', 'GAME', 'MUD', 'CRAFT', 'BREAKFAST')
    devs = []
    for s in sym:
        if s['t'].startswith('_'): continue
        xf, yf = T(s['x'], s['y'])
        t = s['t']; aff, note = AFF.get(t, (None, ''))
        rn = room_name(xf, yf)
        if t == 'rec_220' and ('KITCHEN' in rn or 'PANTRY' in rn): aff, note = 0.5, '220V range receptacle behind range (standard)'
        if t == 'rec_gfi' and not any(k in rn for k in WET): aff, note = 1.33, 'GFI (standard 16")'
        if t == 'pb':
            if 'KITCHEN' in rn or 'PANTRY' in rn: aff, note = 3.0, 'push button at counter (disposal air switch)'
            else: aff, note = 4.0, 'door push button (doorbell)'
        if t == 'can' and s.get('wet'): note = 'WP wet-location (shower/tub)'
        if t == 'heater': note = 'CEILING HEATERS noted on plan; no symbol or location drawn (placed at the note)'
        if t == 'accent': note = 'beam/wall-mounted directional accent light'
        if t in ('rec_appl', 'rec_drawer') and s.get('gfi'): note += ' · GFI'
        if t == 'rec_appl' and s.get('lines') == 3: t, aff, note = 'rec_220', 3.5, '220V (dashed, behind appliance)'
        if t == 'ucl': aff, note = 4.5, 'under-cabinet LED strip (underside of uppers, 54" standard)'
        if t == 'toekick': aff, note = 0.3, 'toe-kick LED strip'
        if not note: note = {'can': 'recessed LED can', 'pendant': 'pendant (PEND. FIX.)', 'chandelier': 'hanging fixture (HANG. FIX.)', 'linear': 'linear fixture (LINEAR LT.)',
                             'fan': 'ceiling fan w/ light (CLG. FAN)', 'flush': 'surface-mounted ceiling light', 'smoke': '110V smoke detector (SD)',
                             'smoke_co': '110V smoke/CO combo (SD/CMD)', 'exhaust': 'exhaust fan (EXH.)'}.get(t, '')
        d = dict(t=t, x=r2(xf), y=r2(yf), aff=aff, note=note)
        for k in ('len', 'dir', 'o'):
            if k in s: d[k] = r2(s[k]) if isinstance(s[k], float) else s[k]
        devs.append(d)
    devs.sort(key=lambda d: (d['t'], d['y'], d['x']))
    return devs, leftovers, unk

# sheet → its architectural plan sheet, with the plan's own offset inside the model frame
_PLAN_OF = {9: (3, 0.0, 0.0, (200, 0, 3300, 2200)), 10: (4, 1126.3, 14.1, (1990, 560, 3200, 2000))}
_LABEL_K = {'fan': 'fan', 'pendant': 'pendant', 'chandelier': 'chandelier', 'linear': 'linear', 'exhaust': 'exhaust', 'smoke': 'smoke', 'smoke_co': 'smoke',
            'ucl': 'ucl', 'toekick': 'toekick', 'rec_wp': 'wpgfi', 'rec_gfi': 'gfi', 'rec_220': '220v', 'rec_usb': 'usb', 'rec_ct': 'popup', 'pb': 'pb',
            'rec_floor': 'floorplug', 'rec_high': 'highlow', 'heater': 'heater'}
def elec(pg,cc_file,dx,dy,lvl,region):
    """Typed transcription of an electrical sheet. cc_file kept for call compatibility (not needed any more)."""
    T=lambda x,y:((x-dx-1800)/18,(y-dy-1160)/18)
    P,ox,oy,RP=_PLAN_OF[pg]
    R=(region.x0,region.y0,region.x1,region.y1)
    devices,left,unk=elec_devices(pg,P,dx-ox,dy-oy,R,RP,lvl,model['rooms'],T)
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
    # legacy arrays the renderer reads, now derived from the typed devices (exact symbol positions)
    cans=[[d['x'],d['y']] for d in devices if d['t']=='can']
    recs=[[d['x'],d['y']] for d in devices if d['t'].startswith('rec') or d['t']=='av_box']
    switches=[[d['x'],d['y']] for d in devices if d['t'].startswith('switch')]
    labels=[dict(k=_LABEL_K[d['t']],x=d['x'],y=d['y']) for d in devices if d['t'] in _LABEL_K]
    for l in lines(pg):
        cx=(l['bbox'][0]+l['bbox'][2])/2; cy=(l['bbox'][1]+l['bbox'][3])/2
        if region.contains(pymupdf.Point(cx,cy)) and l['t'].startswith('A/C'):
            X,Y=T(cx,cy); labels.append(dict(k='ac',x=r2(X),y=r2(Y)))
    print(pg,'devices',len(devices),dict(sorted(collections.Counter(d['t'] for d in devices).items())),'wire segs',len(wires))
    if unk: print(pg,'  unbound labels',[(u[0],[round(v) for v in u[1]['bb'][:2]]) for u in unk])
    if left: print(pg,'  unclassified symbols',collections.Counter(s['t'] for s in left))
    return dict(lvl=lvl,cans=cans,recs=recs,switches=switches,wires=wires,labels=labels,devices=devices)
E1=elec(9,'cc9.json',97.8,62.7,1,pymupdf.Rect(300,100,3350,2250))
E2=elec(10,'cc10.json',268.2+1126.3,292.44+14.1,2,pymupdf.Rect(2300,900,3420,2200))
# Detached garage electrical plan (sheet 7, 02): same orientation as sheet 4, framing 21'-8" x 49'-11" registered on
# the model garage (pt = 18*ft + (470.9+136.66*18, 1220.9-20.61*18)). Read off a 1-ft grid crop; z is absolute (garage
# slab at FFE 987.5, plate at +10').
GZ=0.0   # garage FFE 987.5 = house FFE (Strata landscape set)
def gd(t,x,y,aff=None,note='',**k):
    d=dict(t=t,x=x,y=y,aff=None,z=round(GZ+aff,2) if aff is not None else round(GZ+9.4,2),note=note); d.update(k); return d
EG=dict(lvl=1,garage=True,wires=[],devices=[
  gd('panel24',-127.6,25.1,None,'2x4 LED',dir='h'),gd('panel24',-129.6,35.0,None,'2x4 LED',dir='v'),gd('panel24',-129.6,48.0,None,'2x4 LED',dir='v'),gd('panel24',-129.6,62.0,None,'2x4 LED',dir='v'),
  gd('rec_gfi',-133.8,21.1,1.33),gd('rec_gfi',-121.0,21.1,1.33),gd('rec_gfi',-115.8,22.8,1.33),
  gd('rec_gfi',-135.9,26.1,1.33),gd('rec_gfi',-135.9,38.3,1.33),gd('rec_gfi',-135.9,52.6,1.33),gd('rec_gfi',-135.9,64.7,1.33),
  gd('rec_gfi',-132.3,70.3,1.33),gd('rec_gfi',-119.3,70.3,1.33),
  gd('rec_ev',-135.9,39.3,2.0,'EV plug (240V)'),gd('rec_ev',-135.9,63.7,2.0,'EV plug (240V)'),
  gd('rec',-115.6,47.6,9.0,'G.D.O. receptacle'),gd('rec',-115.6,67.7,9.0,'G.D.O. receptacle'),
  gd('switch',-115.7,27.6,4.0),gd('switch',-115.7,28.0,4.0),gd('switch',-115.7,28.4,4.0),
  gd('rec_wp',-125.5,19.6,1.5,'WP/GFI at generator pad'),gd('rec_220',-124.5,19.6,4.0,'Generator transfer / disconnect'),
  gd('ext_light',-133.4,71.4,6.3),gd('ext_light',-119.4,71.4,6.3),
  gd('ext_light',-114.1,29.2,7.0),gd('ext_light',-114.1,48.4,7.0),gd('ext_light',-114.1,69.3,7.0),
  gd('flood',-137.4,20.2,9.0),gd('flood',-137.4,70.9,9.0)])
model['electrical']=[E1,E2,EG]
# ---------- plumbing fixtures (positions read from sheet 3/4 at 1/4" scale) ----------
F=[]
def fx(t,lvl,x,y,label,**k): F.append(dict(t=t,lvl=lvl,x=x,y=y,label=label,**k))
# L1
fx('wc',1,-30.4,29.7,'Bath 2 toilet'); fx('lav',1,-23.7,34.6,'Bath 2 lav'); fx('shower',1,-30.4,34.4,'Bath 2 shower')
fx('wc',1,-32.9,-22.8,'Powder 1 toilet'); fx('lav',1,-29.9,-22.2,'Powder 1 lav')
fx('sink',1,-58.1,-26.3,'Game room bar sink'); fx('ice',1,-60.0,-26.3,'Game room ice maker')
fx('sink',1,-58.3,-29.4,'Outdoor kitchen utility sink',outdoor=True); fx('grill',1,-65.9,-33.2,'BBQ grill (gas)',outdoor=True)
fx('fp',1,-62.2,-41.9,'Patio 1 fireplace 50" (gas)',outdoor=True)
fx('fp',1,-30.4,-11.5,'Den 60" DV fireplace (gas)'); fx('fp',1,33.1,8.4,'Great room 50" fireplace (gas)')
fx('ksink',1,-2.2,8.7,'Kitchen sink + disposal'); fx('dw',1,-2.3,6.1,'Dishwasher'); fx('range',1,-9.0,8.7,'48" range (gas)')
fx('ref',1,-2.0,19.1,'48" fridge (ice/water)'); fx('ice',1,-13.6,19.6,'Pantry ice maker')
fx('usink',1,-1.3,27.4,'Utility sink'); fx('wd',1,-1.3,35.7,'Washer / dryer'); fx('dogwash',1,3.5,28.8,'Dog water station')
fx('lav',1,57.8,0.2,'Primary bath lav'); fx('lav',1,60.9,0.2,'Primary bath lav'); fx('lav',1,64.7,19.2,'Primary bath lav 2')
fx('steam',1,66.2,4.3,'Steam shower'); fx('tub',1,66.0,11.1,'UM tub in deck'); fx('wc',1,64.0,25.0,'Primary toilet')
fx('wd',1,55.2,25.25,'Primary WIC stack W/D',stack=True)
fx('lav',1,41.6,28.0,'Bath 6 lav'); fx('wc',1,45.1,28.2,'Bath 6 toilet'); fx('shower',1,47.9,30.6,'Bath 6 shower')
fx('wh',1,-46.2,36.4,'Tankless water heater (gas)'); fx('ws',1,-38.1,40.8,'Water softener')
fx('pool',1,-70.5,-42.0,'Pool equipment',outdoor=True)
fx('hb',1,-69.5,0,'Hose bib',outdoor=True); fx('hb',1,70.8,20,'Hose bib',outdoor=True); fx('hb',1,10,-22.8,'Hose bib',outdoor=True); fx('hb',1,-20,52.9,'Hose bib',outdoor=True)
# detached garage hose bibs (sheet 7 garage plan): north by the generator pad, west, south
fx('hb',1,-118.7,19.9,'Garage hose bib (sheet 7)',outdoor=True,garage=True); fx('hb',1,-137.4,43.7,'Garage hose bib (sheet 7)',outdoor=True,garage=True); fx('hb',1,-116.5,71.3,'Garage hose bib (sheet 7)',outdoor=True,garage=True)
# L2
fx('tub',2,-28.4,-10.2,'Bath 3 tub/shower'); fx('wc',2,-31.2,-8.5,'Bath 3 toilet'); fx('lav',2,-35.3,-7.9,'Bath 3 lav')
fx('tub',2,-21.4,-4.4,'Bath 4 tub/shower'); fx('wc',2,-17.8,-6.7,'Bath 4 toilet'); fx('lav',2,-9.9,-4.4,'Bath 4 lav')
fx('wc',2,1.4,7.0,'Powder 2 toilet'); fx('lav',2,2.1,10.7,'Powder 2 lav')
fx('tub',2,2.3,14.3,'Bath 5 tub/shower'); fx('wc',2,4.0,17.6,'Bath 5 toilet'); fx('lav',2,4.4,21.3,'Bath 5 lav')

# ---------- casework: every built-in on sheets 3-4, sized from the sheet 8 interior elevations ----------
# (lvl, type, x0, y0, x1, y1, extra) in plan feet, read off 1-ft grid crops of the 1/4" plans (audit 12/02)
CW = []
def cw(lvl,t,x0,y0,x1,y1,label,**k): CW.append(dict(lvl=lvl,t=t,r=[x0,y0,x1,y1],label=label,**k))
# kitchen: range wall 2'-6" + 48" range + 2'-6", uppers 2'-2" | 4'-8" hood | 2'-2", 3'-6" uppers + 2'-0" stack
cw(1,'base',-10.05,4.35,-7.95,6.65,'Kitchen range wall base'); cw(1,'base',-10.05,10.75,-7.95,13.3,'Kitchen range wall base')
cw(1,'hood',-10.05,6.4,-8.3,11.0,'Range hood (plaster, 4\'-8")',z0=4.5,z1=8.0)
cw(1,'upper',-10.05,4.35,-9.0,6.4,'Kitchen uppers',z0=4.5,z1=10.0); cw(1,'upper',-10.05,11.0,-9.0,13.3,'Kitchen uppers',z0=4.5,z1=10.0)
cw(1,'base',-3.08,4.2,-1.0,13.25,'Kitchen island cabinets (DW, sink, trash)'); cw(1,'top',-3.08,4.2,2.06,13.25,'Kitchen island top 5\'-1" x 9\'-1"')
cw(1,'leg',1.6,4.45,1.9,4.75,'Island leg'); cw(1,'leg',1.6,12.7,1.9,13.0,'Island leg')
cw(1,'upper',-4.3,18.1,0.06,20.2,'Cabinet over 48" ref',z0=7.0,z1=10.0)
cw(1,'base',0.06,18.2,5.25,20.2,'Kitchen base (5\'-0")'); cw(1,'upper',0.06,19.2,5.25,20.2,'Kitchen uppers',z0=4.5,z1=10.0)
cw(1,'base',-8.4,-2.5,-4.66,-0.5,'Kitchen base (3\'-9")'); cw(1,'upper',-8.4,-2.5,-4.66,-1.5,'Kitchen uppers',z0=4.5,z1=10.0)
cw(1,'base',1.0,-2.5,4.75,-0.5,'Kitchen base (3\'-9")'); cw(1,'upper',1.0,-2.5,4.75,-1.5,'Kitchen uppers',z0=4.5,z1=10.0)
# butler's pantry / wet bar
cw(1,'base',-18.7,4.4,-16.7,19.36,'Wet bar (24" FRZ, 24" REF, DW drawers, bar sink)'); cw(1,'upper',-18.7,10.0,-17.7,19.36,'Wet bar uppers',z0=4.5,z1=8.0)
cw(1,'base',-16.7,19.36,-11.4,21.1,'Pantry base (ice, U.C. ref)'); cw(1,'tall',-11.4,19.4,-8.95,21.1,'B.I. coffee & micro drawer tower',z1=8.0)
cw(1,'tall',-12.4,5.6,-10.9,13.1,'Pantry wall unit cabinets',z1=8.0)
# game room bar (floating shelves above), outdoor kitchen
cw(1,'base',-68.6,-27.27,-57.0,-25.33,'Game room bar (trash, bar sink, ice)'); cw(1,'shelf',-68.6,-27.27,-60.0,-26.4,'Floating shelves',z=[5.0,6.4])
cw(1,'base',-65.0,-30.67,-55.67,-28.07,'Outdoor kitchen (U.C. ref, utility sink)',outdoor=True); cw(1,'base',-66.83,-36.2,-65.0,-28.07,'Outdoor kitchen grill counter',outdoor=True)
# mud bench, utility, craft
cw(1,'bench',-39.33,25.83,-30.0,27.93,'Mud bench w/ cubbies + uppers',wall='s')
cw(1,'base',-9.0,25.9,5.3,27.93,'Utility counter (sink, dog food pull-out, dog water station)'); cw(1,'upper',-9.0,25.9,2.0,26.9,'Utility uppers',z0=4.5,z1=8.0)
cw(1,'base',-4.33,34.67,1.67,37.33,'Counter over washer & dryer')
cw(1,'desk',-15.67,32.67,-9.0,34.67,'Craft room desk')
# baths
cw(1,'vanity',-31.5,-23.17,-29.0,-21.17,'Powder 1 vanity'); cw(1,'tall',-36.0,-23.8,-34.83,-21.2,'Powder 1 storage cabinet',z1=7.0)
cw(1,'vanity',-24.4,32.5,-22.67,35.5,'Bath 2 vanity'); cw(1,'vanity',39.95,27.0,42.7,28.8,'Bath 6 vanity')
cw(1,'vanity',52.6,-0.9,63.4,0.95,'Primary double vanity w/ knee space'); cw(1,'tall',52.4,1.0,54.2,6.9,'Primary bath linen tower',z1=8.0)
cw(1,'vanity',63.9,16.6,65.6,22.6,'Primary bath vanity 2'); cw(1,'deck',63.9,7.5,68.3,14.8,'Tub deck (stone)',z1=1.75)
cw(2,'vanity',-37.7,-8.85,-31.9,-7.15,'Bath 3 vanity'); cw(2,'vanity',-10.4,-6.6,-8.75,-3.4,'Bath 4 vanity')
cw(2,'vanity',1.65,8.3,3.1,10.6,'Powder 2 vanity'); cw(2,'vanity',4.1,18.6,5.85,23.8,'Bath 5 vanity')
# primary closet systems
cw(1,'closet',39.9,15.0,41.9,26.6,'Primary WIC closet system'); cw(1,'closet',41.9,25.3,50.5,27.0,'Primary WIC closet system')
cw(1,'closet',45.5,14.1,53.9,15.4,'Primary WIC closet system'); cw(1,'island',44.3,18.7,49.3,21.9,'Primary WIC island (drawers)')
# great room: 6'-0" built-ins each side of the fireplace, 3'-0" base + open shelves to 10'-0", raised stone hearth
cw(1,'base',33.0,-1.9,34.83,4.0,'Great room built-in base'); cw(1,'shelves',33.3,-1.9,34.83,4.0,'Great room open shelves',z0=3.0,z1=10.0)
cw(1,'base',33.0,13.4,34.83,19.4,'Great room built-in base'); cw(1,'shelves',33.3,13.4,34.83,19.4,'Great room open shelves',z0=3.0,z1=10.0)
cw(1,'hearth',30.5,5.0,32.0,12.3,'Raised stone hearth',z1=1.5)
cw(1,'hearth',-29.3,-16.2,-27.8,-8.4,'Den raised hearth bench (stone)',z1=1.5)
model['casework']=CW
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
 dict(id='Media shed',type='shed',endFill=True,endMat='siding',x0=-46.6,x1=-36.7,y0=-14.2,y1=16.8,low='w',zlow=22.65,pitch=3,mat=MET),
 # L2 rear gable (bedroom 3) 8/12 ridge N-S x=-29.4
 dict(id='Bed 3 gable',type='gable',axis='y',x0=-37.6,x1=-21.2,y0=-28.6,y1=-6.0,ridge=-29.4,zr=28.35,pitch=8,mat=TILE),
 # tower gable (bedroom 5) 8/12 ridge x=-1.6
 dict(id='Tower gable',type='gable',axis='y',oh=1.4,x0=-10.4,x1=7.3,y0=8.0,y1=37.9,ridge=-1.6,zr=28.9,pitch=8,mat=TILE),
 # game room gable 4/12 ridge y=-4.4
 dict(id='Game room',type='gable',axis='x',x0=-69.9,x1=-46.6,y0=-29.0,y1=22.7,ridge=-4.4,zr=21.15,pitch=4,mat=TILE),
 dict(id='Game room ext',type='gable',axis='x',x0=-46.6,x1=-37.6,y0=-29.0,y1=-13.8,ridge=-4.4,zr=21.15,pitch=4,mat=TILE),
 # patio 1 shed 1.5/12 sloping north
 dict(id='Patio 1',type='shed',x0=-68.9,x1=-21.6,y0=-53.0,y1=-28.6,low='n',zlow=11.25,pitch=1.5,mat=MET),
 # carport / mud shed 3/12 sloping west
 dict(id='Carport shed',type='shed',endFill=True,endMat='siding',x0=-56.9,x1=-31.7,y0=16.4,y1=43.2,low='w',zlow=11.08,pitch=3,mat=MET),
 # bedroom 2 wing gable 8/12 ridge x=-27.1
 dict(id='Bed 2 gable',type='gable',axis='y',x0=-37.7,x1=-16.4,y0=24.6,y1=52.7,ridge=-27.1,zr=20.4,pitch=8,mat=TILE),
 # metal shed between bed-2 wing and tower (8/12 sloping south)
 dict(id='Mud metal',type='shed',endFill=True,x0=-23.1,x1=-10.4,y0=25.4,y1=36.4,low='s',zlow=11.07,pitch=8,mat=MET),  # 8/12, top 18.4
 # great room / kitchen big roof 8/12 ridge y=8.4
 dict(id='Great room',type='gable',axis='x',x0=6.4,x1=53.5,y0=-1.3,y1=20.6,ridge=8.4,zr=23.8,pitch=8,mat=TILE),  # eaves N 17.3 / S 15.7
 # its south slope runs on past the study gable to the primary-bath eave (sheet 7 valley), same plane
 dict(id='Great room S ext',type='shed',x0=44.0,x1=53.5,y0=20.6,y1=28.4,low='s',zlow=10.297,pitch=8,mat=TILE),
 # rear covered patio 2 shed (metal) sloping north
 dict(id='Patio 2',type='shed',x0=6.4,x1=34.0,y0=-22.6,y1=-1.3,low='n',zlow=12.24,pitch=3,mat=MET),  # 12.06 → 17.4
 # primary bedroom rear gable 8/12 ridge x=43.7
 dict(id='Primary gable',type='gable',axis='y',x0=33.6,x1=53.8,y0=-22.3,y1=5.3,ridge=43.7,zr=20.0,pitch=8,mat=TILE),
 # primary bath wing 8/12 ridge y=12.2
 dict(id='Primary bath',type='gable',axis='x',x0=53.5,x1=66.6,y0=-2.6,y1=28.4,ridge=12.2,zr=21.0,pitch=8,mat=TILE),  # eaves N 10.9 / S 10.0
 dict(id='Steam shed',type='shed',endFill=True,x0=66.6,x1=70.5,y0=-0.3,y1=16.2,low='e',zlow=10.7,pitch=3,mat=MET),
 # entry gable 8/12 ridge x=19.6
 dict(id='Entry gable',type='gable',axis='y',x0=10.8,x1=28.5,y0=12.4,y1=40.4,ridge=19.6,zr=19.26,pitch=8,mat=TILE),
 dict(id='Shed W of entry',type='shed',endFill=True,fillEnds=['e'],x0=5.95,x1=10.9,y0=20.6,y1=34.7,low='s',zlow=10.97,pitch=4,mat=MET),
 # the entry sheds run on (same plane) into valleys with the entry / study gables (sheet 7); the valley wedges beside the
 # entry gable stop short of the vaulted foyer so they never read as its ceiling
 dict(id='Shed W of entry valley',type='shed',x0=10.9,x1=14.5,y0=20.6,y1=27.2,low='s',zlow=13.47,pitch=4,mat=MET),
 dict(id='Shed E of entry',type='shed',endFill=True,x0=28.4,x1=39.2,y0=20.6,y1=34.7,low='s',zlow=10.97,pitch=4,mat=MET),
 dict(id='Shed E of entry valley',type='shed',x0=24.7,x1=28.4,y0=20.6,y1=27.2,low='s',zlow=13.47,pitch=4,mat=MET),
 # study gable 8/12 ridge x=41.8
 dict(id='Study gable',type='gable',axis='y',x0=32.5,x1=51.1,y0=14.0,y1=50.7,ridge=41.8,zr=17.6,pitch=8,mat=TILE),
 # entry awning (metal, flat)
 dict(id='Entry awning',type='flat',x0=13.3,x1=26.0,y0=38.6,y1=43.0,z=10.0,th=1.05,mat=MET),  # top 10.0, bottom 8.95
 # detached garage 8/12 ridge N-S
 dict(id='Garage',type='gable',axis='y',x0=X0-1.2,x1=X1+1.2,y0=Y0-1.2,y1=Y1+1.2,ridge=(X0+X1)/2,zr=17.56,pitch=8,mat=TILE,ends=[{'side':'s','mat':'siding'},{'side':'n','mat':'stone'}]),
]
model['roofs']=roofs
model['chimneys']=[dict(x0=-64.1,x1=-60.3,y0=-45.9,y1=-38.6,top=18.1,label='Patio 1 fireplace'),
                   dict(x0=5.1,x1=8.9,y0=4.8,y1=9.9,top=36.3,label='Faux chimney'),
                   dict(x0=31.9,x1=35.9,y0=6.7,y1=10.8,top=29.0,label='Great room fireplace')]
json.dump(model,open('model.json','w'),separators=(',',':'))
import os; print('model.json',os.path.getsize('model.json')//1024,'KB')
