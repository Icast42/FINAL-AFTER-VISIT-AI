"""Strata Landscape set (2026-07-31, sheets L0.0-L6.0) -> model['landscape'].

The colored areas on L0.0 (1/16" = 1'-0") are raster hatches, so surfaces are classified from the rendered sheet
and vectorized; the driveway (a stipple of tiny vector marks on L1.x grading, also 1/16") comes from the density of
those marks. Both sheets register to the model on the house slab outline (template match, scale 1.00).
Spot elevations, TOW/BOW/TOS/BOS and proposed contour labels come from the grading sheet text.
Elevations are written relative to the finished floor, FFE 987.5' (house and detached garage, every sheet)."""
import os, re, json, numpy as np, cv2, pymupdf
FFE = 987.5
PX = 4.0                      # px per ft in the working raster
PDF = os.environ.get('FURNEY_LANDSCAPE_PDF', 'pdf/landscape.pdf')
COLORS = {'native': (247, 243, 237), 'lawn': (217, 230, 217), 'mulch': (203, 186, 166), 'meadow': (233, 237, 229), 'paving': (233, 219, 193),
          'turf': (201, 218, 200), 'turf2': (159, 175, 150), 'wall': (218, 207, 183), 'water': (208, 231, 254), 'gray': (244, 244, 244), 'white': (255, 255, 255)}
def _render(doc, pg):
    z = PX / 4.5
    pix = doc[pg - 1].get_pixmap(matrix=pymupdf.Matrix(z, z), alpha=False)
    return np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).copy(), z
def _register(im, slab):
    xs = [p[0] for q in slab for p in q]; ys = [p[1] for q in slab for p in q]
    x0, y0 = min(xs) - 5, min(ys) - 5
    t = np.zeros((int((max(ys) - y0 + 5) * PX), int((max(xs) - x0 + 5) * PX)), np.uint8)
    for q in slab: cv2.polylines(t, [np.array([[(x - x0) * PX, (y - y0) * PX] for x, y in q], np.int32)], True, 255, 3)
    e = (cv2.cvtColor(im, cv2.COLOR_RGB2GRAY) < 60).astype(np.float32) * 255
    r = cv2.matchTemplate(cv2.GaussianBlur(e, (9, 9), 0), cv2.GaussianBlur(t.astype(np.float32), (9, 9), 0), cv2.TM_CCORR_NORMED)
    _, mx, _, (lx, ly) = cv2.minMaxLoc(r)
    return lx - x0 * PX, ly - y0 * PX, mx
def _classify(im):
    sm = cv2.medianBlur(im, 9).astype(np.int32)
    names = list(COLORS); cen = np.array([COLORS[k] for k in names])
    d = ((sm[:, :, None, :] - cen[None, None]) ** 2).sum(-1)
    cls = d.argmin(-1); cls[d.min(-1) > 300] = names.index('white')
    return cls, names
def _drive(doc, pg, z, ox, oy, shape):
    p = doc[pg - 1]; M = p.rotation_matrix; dots = np.zeros(shape, np.float32)
    for x in p.get_drawings():
        if tuple(round(v, 2) for v in (x.get('color') or ())) != (0.2, 0.2, 0.2) or round(x.get('width') or 0, 2) != 0.72: continue
        for it in x['items']:
            if it[0] != 'l': continue
            a, b = it[1] * M, it[2] * M
            if abs(a.x - b.x) + abs(a.y - b.y) > 2.0: continue
            u, v = int((a.x + b.x) / 2 * z), int((a.y + b.y) / 2 * z)
            if 0 <= u < shape[1] and 0 <= v < shape[0]: dots[v, u] += 1
    m = (cv2.boxFilter(dots, -1, (25, 25), normalize=False) >= 2).astype(np.uint8) * 255
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21)))
    return cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))) > 0
def _polys(mask, ox, oy, min_sf=30, eps=2.0):
    m = mask.astype(np.uint8) * 255
    cs, hier = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out = []
    if hier is None: return out
    for i, c in enumerate(cs):
        if hier[0][i][3] != -1 or cv2.contourArea(c) / PX / PX < min_sf: continue
        ring = lambda cc: [[round((float(p[0][0]) - ox) / PX, 2), round((float(p[0][1]) - oy) / PX, 2)] for p in cv2.approxPolyDP(cc, eps, True)]
        holes, j = [], hier[0][i][2]
        while j != -1:
            if cv2.contourArea(cs[j]) / PX / PX > 8: holes.append(ring(cs[j]))
            j = hier[0][j][0]
        r = ring(c)
        if len(r) >= 3: out.append(dict(ext=r, holes=[h for h in holes if len(h) >= 3], sf=round(cv2.contourArea(c) / PX / PX)))
    return out
def _labels(doc, pg, z, ox, oy):
    p = doc[pg - 1]; M = p.rotation_matrix; out = []
    for b in p.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            t = ' '.join(s['text'] for s in l['spans']).strip()
            m = re.match(r'^(TOW|BOW|TOS|BOS|SPOT EL|TW|BW):\s*(9\d\d(?:\.\d+)?)$', t) or re.match(r'^()(98\d|97\d)$', t)
            if not m: continue
            r = pymupdf.Rect(l['bbox']) * M
            x = ((r.x0 + r.x1) / 2 * z - ox) / PX; y = ((r.y0 + r.y1) / 2 * z - oy) / PX
            out.append(dict(k=m.group(1) or 'contour', z=round(float(m.group(2)) - FFE, 3), x=round(x, 1), y=round(y, 1)))
    return out
def _plants(doc, L0, ox0, oy0):
    """Plant symbols on L5.1 / L5.2 (1/8" = 1'-0"): those sheets register onto L0 by edge correlation (same drawing),
    then colour + size pick out Texas redbud (pink), Texas mountain laurel (lavender) and the green trees/shrubs."""
    E0 = cv2.GaussianBlur((cv2.cvtColor(L0, cv2.COLOR_RGB2GRAY) < 90).astype(np.float32), (5, 5), 0)
    found = []
    for pg in (8, 9):
        im4 = np.frombuffer(doc[pg - 1].get_pixmap(matrix=pymupdf.Matrix(4 / 9, 4 / 9), alpha=False).samples, np.uint8)
        im4 = im4.reshape(int(round(doc[pg - 1].rect.height * 4 / 9)), -1, 3)
        x0, y0, x1, y1 = 150, 40, 1080, 700
        t = cv2.GaussianBlur((cv2.cvtColor(im4[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY) < 90).astype(np.float32), (5, 5), 0)
        _, mx, _, (lx, ly) = cv2.minMaxLoc(cv2.matchTemplate(E0, t, cv2.TM_CCORR_NORMED))
        ox, oy = ox0 - lx + x0, oy0 - ly + y0
        pix = doc[pg - 1].get_pixmap(matrix=pymupdf.Matrix(8 / 9, 8 / 9), alpha=False)
        im = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).copy()
        im[:, :300] = 255; im[:, 2160:] = 255
        hsv = cv2.cvtColor(im, cv2.COLOR_RGB2HSV).astype(int); H, Sa, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]
        for kind, m in {'redbud': (H >= 140) & (H <= 170) & (Sa > 50), 'laurel': (H >= 118) & (H < 140) & (Sa > 35), 'green': (H >= 30) & (H <= 90) & (Sa > 45) & (V < 235)}.items():
            m = cv2.morphologyEx(m.astype(np.uint8) * 255, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
            n, lab, st, cen = cv2.connectedComponentsWithStats(m)
            for i in range(1, n):
                w, h = st[i, 2] / 8, st[i, 3] / 8
                if st[i, 4] / 64 < 0.6 or max(w, h) > 40 or min(w, h) < 0.6 or max(w, h) / max(min(w, h), 0.1) > 2.2: continue
                found.append(dict(k=kind, x=round((cen[i][0] / 2 - ox) / PX, 1), y=round((cen[i][1] / 2 - oy) / PX, 1), d=round((w + h) / 2, 1)))
    out = []
    for p in sorted(found, key=lambda p: -p['d']):
        if not any(q['k'] == p['k'] and abs(q['x'] - p['x']) < 1.5 and abs(q['y'] - p['y']) < 1.5 for q in out): out.append(p)
    for p in out:  # name them from the planting key by colour and canopy size
        p['sp'] = ('Texas redbud' if p['k'] == 'redbud' else 'Texas mountain laurel' if p['k'] == 'laurel' else
                   'Live oak' if p['d'] >= 16 else 'Mission olive' if p['d'] >= 7 else 'Shrub / perennial' if p['d'] >= 2.5 else 'Ornamental grass')
    return out

def build(model):
    doc = pymupdf.open(PDF)
    slab = model['site']['slab']
    im0, z0 = _render(doc, 1); ox0, oy0, s0 = _register(im0, slab)
    im3, z3 = _render(doc, 3); ox3, oy3, s3 = _register(im3, slab)
    cls, names = _classify(im0)
    # footprints of the buildings and the pool are already modelled
    blk = np.zeros(cls.shape, np.uint8)
    for q in slab: cv2.fillPoly(blk, [np.array([[ox0 + x * PX, oy0 + y * PX] for x, y in q], np.int32)], 1)
    GB = model['garage']['bbox']; cv2.rectangle(blk, (int(ox0 + GB[0] * PX), int(oy0 + GB[1] * PX)), (int(ox0 + GB[2] * PX), int(oy0 + GB[3] * PX)), 1, -1)
    blk = cv2.dilate(blk, np.ones((5, 5), np.uint8)) > 0
    drive = _drive(doc, 3, z3, 0, 0, im3.shape[:2])
    # drive raster is in sheet-3 px; move it into sheet-1 px (pure translation, same scale)
    Mt = np.float32([[1, 0, ox0 - ox3], [0, 1, oy0 - oy3]]); drive = cv2.warpAffine(drive.astype(np.uint8), Mt, (cls.shape[1], cls.shape[0])) > 0
    regions = {}
    def put(k, mask, **kw): regions[k] = _polys(mask & ~blk, ox0, oy0, **kw)
    C = lambda *ks: np.isin(cls, [names.index(k) for k in ks])
    # holes in the stipple (labels, plant and car symbols drawn over the drive) are still drive
    inv = (~drive).astype(np.uint8); n, lab, st, _ = cv2.connectedComponentsWithStats(inv)
    for i in range(1, n):
        if st[i, 4] / PX / PX < 900 and st[i, 0] > 0 and st[i, 1] > 0: drive[lab == i] = True
    drive &= ~C('paving', 'wall', 'lawn', 'mulch', 'water', 'meadow')
    put('drive', drive, min_sf=200)
    yy = (np.arange(cls.shape[0])[:, None] - oy0) / PX
    rear = (yy < -52)
    # rear terraces: medium/dark green = artificial-turf walking zones, the light ovals inside them = putting greens
    put('turf', C('turf', 'turf2') & rear, min_sf=60, eps=3.0)
    lawn_c = C('lawn')
    n, lab, st, _ = cv2.connectedComponentsWithStats(lawn_c.astype(np.uint8))
    putt = np.zeros_like(lawn_c)
    for i in range(1, n):
        if st[i, 4] / PX / PX < 1500 and (st[i, 1] - oy0) / PX < -52: putt |= lab == i
    put('putting', putt); put('lawn', lawn_c & ~putt, min_sf=200)
    put('mulch', C('mulch'), min_sf=60, eps=3.0); put('meadow', C('meadow'), min_sf=200)
    # tan bands: wide ones are sawn limestone paving, thin ones (< 3' wide) are the limestone block / boulder walls
    pw = (C('paving', 'wall') & ~blk).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(pw)
    band = np.zeros(pw.shape, bool); pave = np.zeros(pw.shape, bool)
    for i in range(1, n):
        comp = (lab == i).astype(np.uint8); a = st[i, 4] / PX / PX
        if a < 4: continue
        cs, _ = cv2.findContours(comp, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); per = sum(cv2.arcLength(c, True) for c in cs) / PX
        (band if 2 * a / max(per, 1e-6) < 1.6 else pave)[lab == i] = True
    put('paving', pave); put('wall', band, min_sf=6, eps=1.5)
    labels = _labels(doc, 3, z3, ox3, oy3)
    plants = _plants(doc, im0, ox0, oy0)
    sf = {k: sum(p['sf'] for p in v) for k, v in regions.items()}
    print('landscape: registration L0 %.3f L1 %.3f; ' % (s0, s3) + ', '.join(f'{k} {v:,} SF' for k, v in sf.items()) + f'; {len(labels)} elevation labels; {len(plants)} plants')
    return dict(ffe=FFE, source='Strata Landscape 2026-07-31, L0.0-L6.0', regions=regions, sf=sf, elev=labels, plants=plants)
