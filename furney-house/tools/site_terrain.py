"""Existing grade from the 1"=60' site plan (sheet 2): 1-ft contour dashes are chained into lines, the labelled
5-ft contours fix their elevations, every other line snaps to the nearest whole foot, and a Laplace solve fills
the grid. Output: model feet, z relative to the finished floor, FFE 987.5' (house and detached garage, Strata landscape set).
Registration: the house outline on the site plan is 167 x 127 pt = 139' x 106' at 1.2 pt/ft."""
import re, json, numpy as np, pymupdf
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from common import D
A, BX, BY = 1.2, 2843.5, 1728.5          # sheet-2 pt = A * model ft + B
FF = 987.5   # FFE of house and detached garage (Strata landscape set, every sheet)
X0, Y0, X1, Y1, G = -330.0, -220.0, 330.0, 230.0, 2.0
def _dashes():
    p = D[1]; R = pymupdf.Rect(2400, 1450, 3350, 2250)
    for x in p.get_drawings():
        if not x['rect'].intersects(R): continue
        c = tuple(round(v, 2) for v in (x.get('color') or ())); w = round(x.get('width') or 0, 2)
        segs = [(it[1], it[-1]) for it in x['items'] if it[0] in 'lc']
        if c == (0.5, 0.5, 0.5) and w == 0.36 and len(segs) > 3000: return np.array([[a.x, a.y, b.x, b.y] for a, b in segs])
    raise SystemExit('contour dashes not found on sheet 2')
def _lines(segs):
    n = len(segs); P = np.vstack([segs[:, :2], segs[:, 2:]]); par = list(range(n))
    def f(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    for a, b in cKDTree(P).query_pairs(0.05):
        ra, rb = f(a % n), f(b % n)
        if ra != rb: par[ra] = rb
    groups = {}
    for i in range(n): groups.setdefault(f(i), []).append(i)
    dashes = []
    for g in groups.values():
        pts = np.vstack([segs[g, :2], segs[g, 2:]]); k = cKDTree(pts)
        cnt = np.array([len(k.query_ball_point(q, 0.05)) for q in pts]); ends = pts[cnt == 1]
        if len(ends) < 2: ends = pts
        e1 = ends[0]; e2 = ends[np.argmax(((ends - e1) ** 2).sum(1))]
        dashes.append((e1, e2, pts))
    E = []
    for di, (a, b, _) in enumerate(dashes):
        u = (b - a) / (np.linalg.norm(b - a) + 1e-9); E += [(di, a, -u), (di, b, u)]
    te = cKDTree(np.array([e[1] for e in E])); cands = []
    for k, (di, p, o) in enumerate(E):
        for j in te.query_ball_point(p, 9.0):
            dj, q, o2 = E[j]
            if dj == di: continue
            v = q - p; dv = np.linalg.norm(v)
            if dv < 1e-6: cands.append((0, k, j)); continue
            v /= dv; c1 = v @ o; c2 = -v @ o2
            if c1 > 0.8 and c2 > 0.8 and -(o @ o2) > 0.7: cands.append((dv * (2.5 - c1 - c2), k, j))
    cands.sort(); used = set(); par2 = list(range(len(dashes)))
    def g2(i):
        while par2[i] != i: par2[i] = par2[par2[i]]; i = par2[i]
        return i
    for _, k, j in cands:
        if k in used or j in used: continue
        used.add(k); used.add(j); ra, rb = g2(E[k][0]), g2(E[j][0])
        if ra != rb: par2[ra] = rb
    L = {}
    for i in range(len(dashes)): L.setdefault(g2(i), []).append(i)
    tom = lambda q: np.column_stack([(q[:, 0] - BX) / A, (q[:, 1] - BY) / A])
    return [tom(np.vstack([dashes[i][2] for i in v])) for v in L.values()]
def _labels():
    out = []
    for b in D[1].get_text('dict')['blocks']:
        for l in b.get('lines', []):
            t = ' '.join(s['text'] for s in l['spans']).strip()
            if re.fullmatch(r'9[5-9]\d', t):
                out.append((int(t), ((l['bbox'][0] + l['bbox'][2]) / 2 - BX) / A, ((l['bbox'][1] + l['bbox'][3]) / 2 - BY) / A))
    return out
def _solve(lines, vals, pts, gw, gh):
    fixed = np.full((gh, gw), np.nan)
    for k, v in vals.items():
        q = lines[k]; i = ((q[:, 0] - X0) / G).astype(int); j = ((q[:, 1] - Y0) / G).astype(int)
        ok = (i >= 0) & (i < gw) & (j >= 0) & (j < gh); fixed[j[ok], i[ok]] = v
    for v, x, y in pts:
        i, j = int((x - X0) / G), int((y - Y0) / G)
        if 0 <= i < gw and 0 <= j < gh: fixed[j, i] = v
    free = np.isnan(fixed); idx = -np.ones((gh, gw), int); idx[free] = np.arange(free.sum()); N = int(free.sum())
    rows, cols, vv = [], [], []; rhs = np.zeros(N); jj, ii = np.mgrid[0:gh, 0:gw]
    for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        nj, ni = jj + dj, ii + di; ok = free & (nj >= 0) & (nj < gh) & (ni >= 0) & (ni < gw)
        k = idx[ok]; rows += list(k); cols += list(k); vv += [1.0] * len(k)
        nb = idx[nj[ok], ni[ok]]; fv = fixed[nj[ok], ni[ok]]; m = nb >= 0
        rows += list(k[m]); cols += list(nb[m]); vv += [-1.0] * int(m.sum()); np.add.at(rhs, k[~m], fv[~m])
    T = fixed.copy(); T[free] = spsolve(coo_matrix((vv, (rows, cols)), shape=(N, N)).tocsr(), rhs); return T
def build(step=4.0):
    lines = _lines(_dashes()); labels = _labels()
    gw, gh = int((X1 - X0) / G), int((Y1 - Y0) / G)
    trees = [cKDTree(q) for q in lines]; vals = {}
    for v, x, y in labels:
        best = min(((t.query([x, y])[0], k_) for k_, t in enumerate(trees)))
        if best[0] < 10: vals[best[1]] = v
    T0 = _solve(lines, vals, labels, gw, gh)
    at = lambda T, x, y: T[int((y - Y0) / G), int((x - X0) / G)]
    allv = dict(vals)
    for k, q in enumerate(lines):
        if k in allv or len(q) < 6: continue
        zs = [at(T0, x, y) for x, y in q if X0 < x < X1 - 1 and Y0 < y < Y1 - 1]
        if len(zs) >= 6: allv[k] = int(round(float(np.median(zs))))
    T = _solve(lines, allv, labels, gw, gh)
    res = [abs(at(T, x, y) - v) for v, x, y in labels if X0 < x < X1 and Y0 < y < Y1]
    s = int(step / G); Ts = T[::s, ::s]
    print('terrain: %d contour lines, %d labelled, label residual max %.2f ft, grid %dx%d @ %g ft' % (len(lines), len(vals), max(res), Ts.shape[1], Ts.shape[0], step))
    return dict(x0=X0, y0=Y0, step=step, nx=int(Ts.shape[1]), ny=int(Ts.shape[0]), ff=FF, z=[round(float(v) - FF, 2) for v in Ts.ravel()])
if __name__ == '__main__':
    json.dump(build(), open('terrain.json', 'w'))
