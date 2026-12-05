// Walk-mode navigation for first-time visitors: a navigation grid per level (built once, lazily, from the walk's own
// floor / wall predicates passed in by main.js), A* with a clearance cost and line-of-sight smoothing, tap-to-walk,
// a "Go to room" menu with Jump, a floor-plan minimap, a door magnet, gentle hints, Unstuck and gamepad support.
// Nothing here changes the model: casework and fixture footprints are read from it to block the walker.
import * as THREE from "three";

const CELL = 0.5, X0 = -140, X1 = 74, Y0 = -58, Y1 = 72; // plan bounds: garage + motor court to the primary wing, pool deck to the front walk
const NX = Math.round((X1 - X0) / CELL), NY = Math.round((Y1 - Y0) / CELL), N = NX * NY;
const WALK_SPD = 10.8, STAIR_SPD = 7.6; // auto-walk never exceeds the walk speed; it slows on the stair
const FURN_M = 0.75; // walker clearance from casework and fixtures (walls already keep 0.8')
const F_FLOOR = 1, F_WALL = 2, F_FURN = 4, F_EDGE = 8, F_STAIR = 16, F_WALK = 32;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angWrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const gxOf = (x) => Math.floor((x - X0) / CELL), gyOf = (y) => Math.floor((y - Y0) / CELL);
const cxOf = (gx) => X0 + (gx + 0.5) * CELL, cyOf = (gy) => Y0 + (gy + 0.5) * CELL;
const idxOf = (x, y) => { const gx = gxOf(x), gy = gyOf(y); return gx < 0 || gy < 0 || gx >= NX || gy >= NY ? -1 : gy * NX + gx; };

/* ───────── casework + fixture footprints (the walker's furniture collision) ───────── */
// casework rects from the model; overhead pieces (uppers, hoods, floating shelves) are not obstacles. Fixtures get a
// footprint from their type, set against the wall they back onto: toilet 1'-8" x 2'-4", alcove tub 5' x 2'-6", range and
// 48" fridge 4' x 2'-6", stacked W/D 2'-6" square, the steam shower bench. Showers themselves stay walk-in (the pans are
// curbless on the model: there is no curb to block).
export function footprints(H, passes) {
  const M = H.model, byL = { 1: [], 2: [] };
  const wallsOf = (lvl) => M.walls.filter((w) => w.lvl === lvl || (lvl === 1 && w.lvl === 0));
  const add = (lvl, cx, cy, ux, uy, hl, hd, label, kind) => {
    const e = Math.abs(ux) * hl + Math.abs(uy) * hd, f = Math.abs(uy) * hl + Math.abs(ux) * hd;
    (byL[lvl] || (byL[lvl] = [])).push({ lvl, cx, cy, ux, uy, hl, hd, label, kind, bb: [cx - e, cy - f, cx + e, cy + f] });
  };
  const SKIP = new Set(["upper", "hood", "shelf"]);
  for (const c of M.casework || []) {
    if (SKIP.has(c.t) || (c.z0 != null && c.z0 >= 3.5)) continue;
    const [x0, y0, x1, y1] = c.r;
    add(c.lvl, (x0 + x1) / 2, (y0 + y1) / 2, 1, 0, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, c.label || c.t, "casework");
  }
  const face = (x, y, lvl) => { // nearest wall face: the back of a fixture
    let best = null;
    for (const w of wallsOf(lvl)) {
      const [cx, cy, ux, uy, L, t] = w.r, a = (x - cx) * ux + (y - cy) * uy, p = -(x - cx) * uy + (y - cy) * ux;
      if (Math.abs(a) > L / 2 + 0.2) continue;
      const d = Math.abs(p) - t / 2; if (d < -0.05 || d > 4) continue;
      if (!best || d < best.d) { const s = Math.sign(p) || 1; best = { d, n: [-uy * s, ux * s], b: [cx + ux * a - uy * s * t / 2, cy + uy * a + ux * s * t / 2] }; }
    }
    return best;
  };
  const inCase = (f) => (M.casework || []).some((c) => c.lvl === f.lvl && f.x > c.r[0] - 0.3 && f.x < c.r[2] + 0.3 && f.y > c.r[1] - 0.3 && f.y < c.r[3] + 0.3 && !SKIP.has(c.t) && !(c.z0 >= 3.5) || (c.lvl === f.lvl && /over 48" ref/i.test(c.label || "") && f.x > c.r[0] - 0.3 && f.x < c.r[2] + 0.3 && f.y > c.r[1] - 0.3 && f.y < c.r[3] + 0.3 && f.t !== "ref"));
  const SIZE = { wc: [1.7, 2.35], tub: [5.0, 2.5], range: [4.0, 2.5], ref: [4.0, 2.5], wd: [2.6, 2.6] };
  for (const f of (M.plumbing && M.plumbing.fixtures) || []) {
    if (f.t === "steam") { add(f.lvl, f.x + 1.1, f.y, 0, 1, 1.75, 0.6, f.label, "fixture"); continue; } // steam shower bench
    if (f.t === "ws") { add(f.lvl, f.x, f.y, 1, 0, 0.8, 0.8, f.label, "fixture"); continue; }
    if (f.t === "pool") { add(f.lvl, f.x, f.y, 1, 0, 2, 1.5, f.label, "fixture"); continue; }
    const sz = SIZE[f.t]; if (!sz || (f.t === "wd" && !f.stack)) continue;
    if (f.t === "tub" && inCase(f)) continue; // drop-in tub in a stone deck: the deck is the obstacle
    const fc = face(f.x, f.y, f.lvl);
    const n = fc ? fc.n : [0, 1], b = fc ? fc.b : [f.x - n[0] * sz[1] / 2, f.y - n[1] * sz[1] / 2];
    add(f.lvl, b[0] + n[0] * sz[1] / 2, b[1] + n[1] * sz[1] / 2, n[1], -n[0], sz[0] / 2, sz[1] / 2, f.label, "fixture");
  }
  // the space just in front of a doorway stays passable: clearance margins (never the footprint itself) are waived there
  const doorZone = (x, y, lvl) => passes(lvl).some((o) => { const dx = x - o.c[0], dy = y - o.c[1]; return Math.abs(dx * o.u[0] + dy * o.u[1]) < o.w / 2 && Math.abs(-dx * o.u[1] + dy * o.u[0]) < 2.0; });
  function hit(x, y, lvl, m = FURN_M) {
    const L = byL[lvl]; if (!L) return false;
    for (const s of L) {
      if (x < s.bb[0] - m || x > s.bb[2] + m || y < s.bb[1] - m || y > s.bb[3] + m) continue;
      const dx = x - s.cx, dy = y - s.cy, a = Math.abs(dx * s.ux + dy * s.uy), d = Math.abs(-dx * s.uy + dy * s.ux);
      if (a >= s.hl + m || d >= s.hd + m) continue;
      if (a < s.hl && d < s.hd) return true;
      if (!doorZone(x, y, lvl)) return true;
    }
    return false;
  }
  return { byL, hit, inside: (x, y, lvl) => { const L = byL[lvl] || []; for (const s of L) { const dx = x - s.cx, dy = y - s.cy; if (Math.abs(dx * s.ux + dy * s.uy) < s.hl && Math.abs(-dx * s.uy + dy * s.ux) < s.hd) return s; } return null; } };
}

/* ───────── binary heap keyed on a Float64 score ───────── */
function Heap(cap) {
  let id = new Int32Array(cap), sc = new Float64Array(cap), n = 0;
  const grow = () => { const i2 = new Int32Array(id.length * 2), s2 = new Float64Array(id.length * 2); i2.set(id); s2.set(sc); id = i2; sc = s2; };
  return {
    get size() { return n; }, clear() { n = 0; },
    push(v, s) { if (n >= id.length) grow(); let i = n++; while (i > 0) { const p = (i - 1) >> 1; if (sc[p] <= s) break; id[i] = id[p]; sc[i] = sc[p]; i = p; } id[i] = v; sc[i] = s; },
    pop() { const top = id[0], lv = id[--n], ls = sc[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && sc[c + 1] < sc[c]) c++; if (sc[c] >= ls) break; id[i] = id[c]; sc[i] = sc[c]; i = c; } id[i] = lv; sc[i] = ls; return top; },
  };
}

export function createNav(ctx) {
  const { H, camera, renderer, scene, walk, canvas } = ctx;
  const $ = (s) => document.querySelector(s);
  const FFL2 = H.FFL2;
  const G = {}; // per level: { fl: Uint8Array flags, z: Float32Array, clr: Uint8Array, room: Int16Array }
  let link = null, ready = false, stats = { ms: 0, gpu: false, cells: 0, walkable: {} };
  const R = { auto: null, lookT: 0, speedK: 1, hint: { t0: 0, shown: 0, last: -1e9, blocked: 0, spin: [], learned: false, el: null }, bad: 0, mapDirty: true, lastMap: 0, gpPrev: [], viewLvl: 1, posed: false };

  /* ── heightmap: the top surface below a plane, rendered once from above (replaces ~200k downward raycasts) ── */
  function heightMap(top) {
    const SS = 2, W = NX * SS, HH = NY * SS;
    if (!renderer.capabilities.isWebGL2) return null;
    const rt = new THREE.WebGLRenderTarget(W, HH, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    // the walk's raycasts see a face only from its front unless its material is double-sided: render the same way (single-
    // sided materials, then double-sided ones, then the water alone) and keep the top surface below the plane
    const mk = (side) => new THREE.ShaderMaterial({
      vertexShader: "varying float vY;\nvoid main(){ vec4 p = vec4(position, 1.0);\n#ifdef USE_INSTANCING\n p = instanceMatrix * p;\n#endif\n vec4 w = modelMatrix * p; vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: "varying float vY;\nvoid main(){ gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }",
      side,
    });
    const mats = [mk(THREE.FrontSide), mk(THREE.DoubleSide), mk(THREE.DoubleSide)];
    const cam = new THREE.OrthographicCamera(X0, X1, -Y0, -Y1, 0, top + 80);
    cam.position.set(0, top, 0); cam.rotation.set(-Math.PI / 2, 0, 0); cam.updateMatrixWorld(true);
    const keep = new Set(["site", "landscape", "exterior", "foundation", "interior"].map((k) => H.G[k]).filter(Boolean));
    const vis = []; const hide = (o) => { vis.push([o, o.visible]); o.visible = false; };
    for (const o of scene.children) if (o !== H.root) hide(o);
    for (const o of H.root.children) if (!keep.has(o)) hide(o);
    const skipM = new Set([H.M.leaf, H.M.trunk].filter(Boolean)), cat = [];
    for (const g of keep) g.traverse((o) => {
      if (!o.isMesh || !o.visible) return; const m = [].concat(o.material)[0];
      if (skipM.has(m) || (m && m.transparent && m.opacity < 0.2)) { hide(o); return; }
      cat.push([o, m === H.M.water || /\bwater\b/i.test(o.userData.info || "") ? 2 : m && m.side !== THREE.FrontSide ? 1 : 0]);
    });
    const prev = { rt: renderer.getRenderTarget(), bg: scene.background, ov: scene.overrideMaterial, fog: scene.fog, cc: renderer.getClearColor(new THREE.Color()), ca: renderer.getClearAlpha(), sh: renderer.shadowMap.autoUpdate, ac: renderer.autoClear };
    const out = [];
    try {
      scene.background = null; scene.fog = null; renderer.shadowMap.autoUpdate = false; renderer.autoClear = true;
      renderer.setClearColor(0x000000, 0);
      for (let pass = 0; pass < 3; pass++) {
        for (const [o, c] of cat) o.visible = c === pass;
        scene.overrideMaterial = mats[pass];
        renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
        const buf = new Float32Array(W * HH * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, HH, buf); out.push(buf);
      }
    } finally {
      for (const [o] of cat) o.visible = true;
      for (let k = vis.length - 1; k >= 0; k--) vis[k][0].visible = vis[k][1];
      renderer.setRenderTarget(prev.rt); scene.background = prev.bg; scene.overrideMaterial = prev.ov; scene.fog = prev.fog;
      renderer.setClearColor(prev.cc, prev.ca); renderer.shadowMap.autoUpdate = prev.sh; renderer.autoClear = prev.ac;
      rt.dispose(); for (const m of mats) m.dispose();
    }
    const [one, two, wet] = out, hm = new Float32Array(N); let any = 0;
    for (let gy = 0; gy < NY; gy++) for (let gx = 0; gx < NX; gx++) {
      let z = -1e9, wat = false;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const r = HH - 1 - (gy * SS + sy), p = (r * W + gx * SS + sx) * 4; // read-back rows start at the bottom (plan +y)
        let zz = -1e9; if (one[p + 3] > 0.5) zz = one[p]; if (two[p + 3] > 0.5 && two[p] > zz) zz = two[p];
        if (wet[p + 3] > 0.5 && wet[p] >= zz - 0.05) wat = true;
        if (zz > z) z = zz;
      }
      hm[gy * NX + gx] = wat ? NaN : z; if (z > -1e8) any++;
    }
    return any > N * 0.05 ? hm : null; // a context that can't render floats reads back nothing: fall back to raycasts
  }

  /* ── rooms rasterised at cell centres (the same even-odd test as inPoly) ── */
  function roomRaster(lvl) {
    const ras = new Int16Array(N).fill(-1), rooms = H.model.rooms;
    for (let ri = rooms.length - 1; ri >= 0; ri--) {
      const r = rooms[ri]; if (r.lvl !== lvl) continue;
      const P = r.poly; let ya = 1e9, yb = -1e9; for (const p of P) { ya = Math.min(ya, p[1]); yb = Math.max(yb, p[1]); }
      for (let gy = Math.max(0, gyOf(ya)); gy <= Math.min(NY - 1, gyOf(yb)); gy++) {
        const yc = cyOf(gy), xs = [];
        for (let k = 0, j = P.length - 1; k < P.length; j = k++) { const a = P[k], b = P[j]; if ((a[1] > yc) !== (b[1] > yc)) xs.push(a[0] + ((yc - a[1]) * (b[0] - a[0])) / (b[1] - a[1])); }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let gx = Math.max(0, Math.ceil((xs[k] - X0) / CELL - 0.5)); gx <= Math.min(NX - 1, Math.floor((xs[k + 1] - X0) / CELL - 0.5)); gx++) ras[gy * NX + gx] = ri;
      }
    }
    return ras;
  }
  // cells close enough to a wall or glass that the wall predicate has to be asked
  function nearMask(lvl) {
    const m = new Uint8Array(N), pad = 0.8 + CELL;
    for (const [cx, cy, ux, uy, L, t] of ctx.barriers(lvl)) {
      const e = Math.abs(ux) * (L / 2 + pad) + Math.abs(uy) * (t / 2 + pad), f = Math.abs(uy) * (L / 2 + pad) + Math.abs(ux) * (t / 2 + pad);
      for (let gy = Math.max(0, gyOf(cy - f)); gy <= Math.min(NY - 1, gyOf(cy + f)); gy++) for (let gx = Math.max(0, gxOf(cx - e)); gx <= Math.min(NX - 1, gxOf(cx + e)); gx++) m[gy * NX + gx] = 1;
    }
    return m;
  }

  function build() {
    if (ready) return stats;
    const t0 = performance.now();
    let hm = { 1: null, 2: null };
    try { hm = { 1: heightMap(7.0), 2: heightMap(FFL2 + 3) }; } catch (e) { console.warn("nav heightmap", e); }
    const tH = performance.now();
    stats.gpu = !!(hm[1] && hm[2]);
    const ras = { 1: roomRaster(1), 2: roomRaster(2) }, near = { 1: nearMask(1), 2: nearMask(2) };
    // the detached garage's walls (not in the house wall list) keep the same 0.8' margin on the grid
    const gar = new Uint8Array(N);
    for (const w of (H.model.garage && H.model.garage.walls) || []) {
      const xs = w.poly.map((q) => q[0]), ys = w.poly.map((q) => q[1]);
      for (let gy = Math.max(0, gyOf(Math.min(...ys) - 0.8)); gy <= Math.min(NY - 1, gyOf(Math.max(...ys) + 0.8)); gy++) for (let gx = Math.max(0, gxOf(Math.min(...xs) - 0.8)); gx <= Math.min(NX - 1, gxOf(Math.max(...xs) + 0.8)); gx++) gar[gy * NX + gx] = 1;
    }
    // second floor: only cells over a room, a deck or the stair can have floor (walkFloor returns none elsewhere)
    const cand2 = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (ras[2][i] >= 0) cand2[i] = 1;
    const fillPoly = (P, m) => { let ya = 1e9, yb = -1e9; for (const p of P) { ya = Math.min(ya, p[1]); yb = Math.max(yb, p[1]); }
      for (let gy = Math.max(0, gyOf(ya) - 1); gy <= Math.min(NY - 1, gyOf(yb) + 1); gy++) { const yc = cyOf(gy), xs = []; for (let k = 0, j = P.length - 1; k < P.length; j = k++) { const a = P[k], b = P[j]; if ((a[1] > yc) !== (b[1] > yc)) xs.push(a[0] + ((yc - a[1]) * (b[0] - a[0])) / (b[1] - a[1])); } xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) for (let gx = Math.max(0, gxOf(xs[k]) - 1); gx <= Math.min(NX - 1, gxOf(xs[k + 1]) + 1); gx++) m[gy * NX + gx] = 1; } };
    for (const d of H.model.l2deck || []) for (const pp of d.polys) fillPoly(pp.ext, cand2);
    for (let gy = gyOf(1.5); gy <= gyOf(22.5); gy++) for (let gx = gxOf(-30.5); gx <= gxOf(-22.5); gx++) cand2[gy * NX + gx] = 1; // the stair
    const tR = performance.now();
    const roomAt0 = H.roomAt;
    H.roomAt = (x, y, l) => { const i = idxOf(x, y); if (i < 0 || !ras[l] || Math.abs(x - (X0 + (i % NX + 0.5) * CELL)) > 1e-6 || Math.abs(y - (Y0 + (Math.floor(i / NX) + 0.5) * CELL)) > 1e-6) return roomAt0(x, y, l); const k = ras[l][i]; return k >= 0 ? H.model.rooms[k] : undefined; };
    ctx.setSurfaceHook((x, y, z0) => { const m = hm[z0 > FFL2 ? 2 : 1], i = idxOf(x, y); if (!m || i < 0) return undefined; const v = m[i]; return Number.isNaN(v) ? NaN : v < -1e8 || v > z0 + 0.01 ? null : v; });
    try {
      for (const L of [1, 2]) {
        const fl = new Uint8Array(N), z = new Float32Array(N).fill(NaN), cur = L === 2 ? FFL2 : 0;
        for (let gy = 0; gy < NY; gy++) for (let gx = 0; gx < NX; gx++) {
          const i = gy * NX + gx, x = cxOf(gx), y = cyOf(gy);
          if (L === 2 && !cand2[i]) continue;
          const f = ctx.walkFloor(x, y, L, cur);
          if (!f || Number.isNaN(f.z)) continue;
          z[i] = f.z; let b = F_FLOOR | (f.stair ? F_STAIR : 0);
          if ((f.stair || near[f.lvl][i]) && ctx.wallBlocked(x, y, f.lvl)) b |= F_WALL;
          if (L === 1 && gar[i]) b |= F_WALL;
          if (ctx.furnBlocked(x, y, f.lvl)) b |= F_FURN;
          fl[i] = b;
        }
        // drops and rises bigger than a stride (terrace walls, the pool edge, the guard at an open-to-below, the stair's
        // sides) keep a one-cell margin, like the walls' own
        const edge = new Uint8Array(N);
        for (let gy = 0; gy < NY; gy++) for (let gx = 0; gx < NX; gx++) {
          const i = gy * NX + gx; if (fl[i] !== (fl[i] & (F_FLOOR | F_STAIR))) continue; if (!(fl[i] & F_FLOOR)) continue;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const qx = gx + dx, qy = gy + dy; if (qx < 0 || qy < 0 || qx >= NX || qy >= NY) { edge[i] = 1; break; }
            const j = qy * NX + qx;
            if (!(fl[j] & F_FLOOR)) { edge[i] = 1; break; }
            if (!(fl[j] & (F_WALL | F_FURN)) && Math.abs(z[j] - z[i]) > ctx.STEP) { edge[i] = 1; break; }
          }
        }
        for (let gy = 0; gy < NY; gy++) for (let gx = 0; gx < NX; gx++) if (edge[gy * NX + gx])
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const qx = gx + dx, qy = gy + dy; if (qx >= 0 && qy >= 0 && qx < NX && qy < NY) fl[qy * NX + qx] |= F_EDGE; }
        let nw = 0;
        for (let i = 0; i < N; i++) if ((fl[i] & F_FLOOR) && !(fl[i] & (F_WALL | F_FURN | F_EDGE))) { fl[i] |= F_WALK; nw++; }
        // clearance: cells to the nearest non-walkable cell (8-connected), capped
        const clr = new Uint8Array(N);
        for (let i = 0; i < N; i++) clr[i] = fl[i] & F_WALK ? 8 : 0;
        for (let gy = 0; gy < NY; gy++) for (let gx = 0; gx < NX; gx++) { const i = gy * NX + gx; if (!clr[i]) continue; let m = clr[i]; if (gx > 0) m = Math.min(m, clr[i - 1] + 1); if (gy > 0) { m = Math.min(m, clr[i - NX] + 1); if (gx > 0) m = Math.min(m, clr[i - NX - 1] + 1); if (gx < NX - 1) m = Math.min(m, clr[i - NX + 1] + 1); } if (gx === 0 || gy === 0 || gx === NX - 1 || gy === NY - 1) m = 1; clr[i] = m; }
        for (let gy = NY - 1; gy >= 0; gy--) for (let gx = NX - 1; gx >= 0; gx--) { const i = gy * NX + gx; if (!clr[i]) continue; let m = clr[i]; if (gx < NX - 1) m = Math.min(m, clr[i + 1] + 1); if (gy < NY - 1) { m = Math.min(m, clr[i + NX] + 1); if (gx < NX - 1) m = Math.min(m, clr[i + NX + 1] + 1); if (gx > 0) m = Math.min(m, clr[i + NX - 1] + 1); } clr[i] = m; }
        G[L] = { fl, z, clr, room: ras[L] };
        stats.walkable[L] = nw;
      }
    } finally { H.roomAt = roomAt0; ctx.setSurfaceHook(null); }
    // the stair joins the levels: a tread cell walkable on both grids at the same height
    link = new Uint8Array(N); let nl = 0;
    for (let i = 0; i < N; i++) if ((G[1].fl[i] & F_WALK) && (G[2].fl[i] & F_WALK) && (G[1].fl[i] & F_STAIR) && Math.abs(G[1].z[i] - G[2].z[i]) < 0.02) { link[i] = 1; nl++; }
    const tC = performance.now();
    components();
    ready = true; buildDests(); R.mapDirty = true;
    stats = { ...stats, ms: Math.round(performance.now() - t0), heightmapMs: Math.round(tH - t0), rasterMs: Math.round(tR - tH), cellsMs: Math.round(tC - tR), cells: N * 2, links: nl, cell: CELL, bounds: [X0, Y0, X1, Y1] };
    return stats;
  }
  const ensure = () => { if (!ready) build(); return ready; };
  // connected pieces of the walkable graph (both levels, joined at the stair): a room only counts as reachable if its
  // standing spot is in the same piece as the rest of the house
  let comp = null;
  function components() {
    comp = new Int32Array(2 * N).fill(-1); let id = 0; const q = new Int32Array(2 * N);
    for (let s0 = 0; s0 < 2 * N; s0++) {
      const L0 = s0 < N ? 1 : 2; if (comp[s0] >= 0 || !(G[L0].fl[s0 - (L0 - 1) * N] & F_WALK)) continue;
      let h = 0, t = 0; q[t++] = s0; comp[s0] = id;
      while (h < t) {
        const u = q[h++], L = u < N ? 1 : 2, i = u - (L - 1) * N, g = G[L], ux = i % NX, uy = (i / NX) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue; const qx = ux + dx, qy = uy + dy; if (qx < 0 || qy < 0 || qx >= NX || qy >= NY) continue;
          const j = qy * NX + qx, v = (L - 1) * N + j; if (comp[v] >= 0 || !(g.fl[j] & F_WALK) || Math.abs(g.z[j] - g.z[i]) > ctx.STEP) continue;
          if (dx && dy && (!(g.fl[i + dx] & F_WALK) || !(g.fl[i + dy * NX] & F_WALK))) continue;
          comp[v] = id; q[t++] = v;
        }
        if (link[i]) { const v = (2 - L) * N + i; if (comp[v] < 0) { comp[v] = id; q[t++] = v; } }
      }
      id++;
    }
  }
  const compOf = (L, i) => (comp && i >= 0 ? comp[(L - 1) * N + i] : -1);
  const walkable = (L, i) => i >= 0 && G[L] && (G[L].fl[i] & F_WALK) > 0;

  /* ── A* over both levels (node = level * N + cell), octile moves, clearance cost ── */
  const gS = new Float64Array(2 * N), came = new Int32Array(2 * N), stamp = new Uint32Array(2 * N), closed = new Uint32Array(2 * N); let gen = 0;
  const heap = Heap(1 << 16);
  const PEN = [3, 1.6, 0.8, 0.35, 0.12, 0, 0, 0, 0];
  // av: { x, y, r } — narrow (clearance-1) cells within r ft of a spot are left out (a squeeze the walker stalled in);
  // the start's own neighbourhood stays open
  function astar(sL, si, gL, gi, av) {
    gen++; heap.clear();
    const sx = cxOf(si % NX), sy = cyOf((si / NX) | 0), shut = av ? (j) => { const x = cxOf(j % NX), y = cyOf((j / NX) | 0); return Math.hypot(x - av.x, y - av.y) < av.r && Math.hypot(x - sx, y - sy) > 1.2; } : null;
    const s = (sL - 1) * N + si, goal = (gL - 1) * N + gi, gx = gi % NX, gy = (gi / NX) | 0;
    const hf = (i) => { const dx = Math.abs(i % NX - gx), dy = Math.abs(((i / NX) | 0) - gy); return (Math.max(dx, dy) + 0.4142 * Math.min(dx, dy)); };
    stamp[s] = gen; gS[s] = 0; came[s] = -1; heap.push(s, hf(si));
    let exp = 0;
    while (heap.size) {
      const u = heap.pop(); if (closed[u] === gen) continue; closed[u] = gen;
      if (u === goal) break;
      if (++exp > 400000) return null;
      const L = u < N ? 1 : 2, i = u - (L - 1) * N, g = G[L], ux = i % NX, uy = (i / NX) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const qx = ux + dx, qy = uy + dy; if (qx < 0 || qy < 0 || qx >= NX || qy >= NY) continue;
        const j = qy * NX + qx; if (!(g.fl[j] & F_WALK) || Math.abs(g.z[j] - g.z[i]) > ctx.STEP) continue;
        if (dx && dy && (!(g.fl[i + dx] & F_WALK) || !(g.fl[i + dy * NX] & F_WALK))) continue;
        if (shut && g.clr[j] <= 1 && shut(j)) continue;
        const v = (L - 1) * N + j; if (closed[v] === gen) continue;
        const c = gS[u] + (dx && dy ? 1.4142 : 1) * (1 + PEN[Math.min(8, g.clr[j])]);
        if (stamp[v] !== gen || c < gS[v]) { stamp[v] = gen; gS[v] = c; came[v] = u; heap.push(v, c + hf(j)); }
      }
      if (link[i]) { const v = (2 - L) * N + i; if (closed[v] !== gen && (stamp[v] !== gen || gS[u] + 0.1 < gS[v])) { stamp[v] = gen; gS[v] = gS[u] + 0.1; came[v] = u; heap.push(v, gS[v] + hf(i)); } }
    }
    if (closed[goal] !== gen) return null;
    const out = []; for (let v = goal; v >= 0; v = came[v]) { out.push(v); if (v === s) break; }
    return out.reverse();
  }
  // walking distance (ft, same moves as A*, no clearance cost) from one cell to every cell on both levels: one flood per
  // tour stop orders the stops by real path length (Float32Array(2N), Infinity where unreachable)
  function distField(sL, si) {
    ensure(); const d = new Float32Array(2 * N).fill(Infinity), s = (sL - 1) * N + si; if (si < 0) return d;
    const hp = Heap(1 << 14); d[s] = 0; hp.push(s, 0);
    while (hp.size) {
      const u = hp.pop(), L = u < N ? 1 : 2, i = u - (L - 1) * N, g = G[L], ux = i % NX, uy = (i / NX) | 0, du = d[u];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const qx = ux + dx, qy = uy + dy; if (qx < 0 || qy < 0 || qx >= NX || qy >= NY) continue;
        const j = qy * NX + qx; if (!(g.fl[j] & F_WALK) || Math.abs(g.z[j] - g.z[i]) > ctx.STEP) continue;
        if (dx && dy && (!(g.fl[i + dx] & F_WALK) || !(g.fl[i + dy * NX] & F_WALK))) continue;
        const v = (L - 1) * N + j, c = du + (dx && dy ? 1.4142 : 1) * CELL; if (c < d[v] - 1e-4) { d[v] = c; hp.push(v, c); }
      }
      if (link[i]) { const v = (2 - L) * N + i; if (du < d[v] - 1e-4) { d[v] = du; hp.push(v, du); } }
    }
    return d;
  }
  // line of sight on one level grid: every 0.25' sample on walkable floor with no step, clear of walls by `need` cells
  function los(L, ax, ay, bx, by, need) {
    const g = G[L], d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / 0.25)); let zp = null;
    for (let k = 0; k <= n; k++) {
      const t = k / n, i = idxOf(ax + (bx - ax) * t, ay + (by - ay) * t);
      if (i < 0 || !(g.fl[i] & F_WALK) || g.clr[i] < need) return false;
      if (zp != null && Math.abs(g.z[i] - zp) > ctx.STEP) return false; zp = g.z[i];
    }
    return true;
  }
  function smooth(nodes) {
    const P = nodes.map((v) => { const L = v < N ? 1 : 2, i = v - (L - 1) * N; return { x: cxOf(i % NX), y: cyOf((i / NX) | 0), L, i, z: G[L].z[i], stair: !!(G[L].fl[i] & F_STAIR) }; });
    const runs = []; let cur = [P[0]];
    for (let k = 1; k < P.length; k++) { if (P[k].L !== P[k - 1].L) { runs.push(cur); cur = [P[k]]; } else cur.push(P[k]); }
    runs.push(cur);
    const out = [];
    for (const run of runs) {
      let a = 0; out.push(run[0]);
      while (a < run.length - 1) {
        let b = a + 1;
        const clrA = G[run[a].L].clr[run[a].i];
        for (let c = run.length - 1; c > a + 1; c--) { // farthest visible point (paths are short; this stays cheap)
          const need = Math.min(2, clrA, G[run[c].L].clr[run[c].i]);
          if (los(run[a].L, run[a].x, run[a].y, run[c].x, run[c].y, need)) { b = c; break; }
        }
        out.push(run[b]); a = b;
      }
    }
    // drop exact duplicates from the level switch
    return out.filter((p, k) => !k || Math.hypot(p.x - out[k - 1].x, p.y - out[k - 1].y) > 0.05 || p.L !== out[k - 1].L);
  }
  // nearest walkable cell on level L to (x, y) within r feet, preferring clearance; returns cell index or -1
  function snap(L, x, y, r = 6, minClr = 1) {
    if (!G[L]) return -1; const g = G[L], cx = gxOf(x), cy = gyOf(y), R_ = Math.ceil(r / CELL); let best = -1, bs = 1e9;
    for (let dy = -R_; dy <= R_; dy++) for (let dx = -R_; dx <= R_; dx++) {
      const qx = cx + dx, qy = cy + dy; if (qx < 0 || qy < 0 || qx >= NX || qy >= NY) continue;
      const i = qy * NX + qx; if (!(g.fl[i] & F_WALK) || g.clr[i] < minClr) continue;
      const d = Math.hypot(cxOf(qx) - x, cyOf(qy) - y); if (d > r) continue;
      const s = d - Math.min(g.clr[i], 3) * 0.12; if (s < bs) { bs = s; best = i; }
    }
    return best;
  }
  // which grid the walker is on right now (the one whose floor matches the walker's height)
  function here() {
    const x = camera.position.x, y = camera.position.z, fz = walk.fz ?? walk.z;
    let best = null;
    for (const L of [walk.lvl, 3 - walk.lvl]) {
      if (!G[L]) continue;
      const i = snap(L, x, y, 3, 1); if (i < 0) continue;
      const dz = Math.abs(G[L].z[i] - fz); if (dz > 1.6) continue;
      const d = Math.hypot(cxOf(i % NX) - x, cyOf((i / NX) | 0) - y) + dz;
      if (!best || d < best.d - (L === walk.lvl ? 0.3 : 0)) best = { L, i, d };
    }
    return best;
  }
  function findPath(L, x, y, opts = {}) {
    ensure();
    const h = opts.from || here(); if (!h) return null;
    const gi = opts.cell != null ? opts.cell : snap(L, x, y, opts.r || 6, 2) >= 0 ? snap(L, x, y, opts.r || 6, 2) : snap(L, x, y, opts.r || 6, 1);
    if (gi < 0) return null;
    const nodes = astar(h.L, h.i, L, gi, opts.avoid) || (opts.avoid ? astar(h.L, h.i, L, gi) : null); if (!nodes) return null;
    const pts = smooth(nodes);
    pts[0] = { ...pts[0], x: camera.position.x, y: camera.position.z };
    return { pts, L, gi, x: cxOf(gi % NX), y: cyOf((gi / NX) | 0), z: G[L].z[gi] };
  }

  /* ── auto-walk: pure pursuit along the smoothed path, eased speed, slower on the stair ── */
  const marker = new THREE.Group(); marker.visible = false; marker.renderOrder = 6;
  { const m1 = new THREE.MeshBasicMaterial({ color: 0x19c3e6, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const m2 = m1.clone(); m2.opacity = 0.35;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 48), m1), dot = new THREE.Mesh(new THREE.CircleGeometry(0.13, 24), m1), halo = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.95, 48), m2);
    for (const o of [ring, dot, halo]) { o.rotation.x = -Math.PI / 2; o.renderOrder = 6; marker.add(o); }
    marker.userData.halo = halo; scene.add(marker); }
  function go(path, label, opts = {}) {
    if (!path) { ctx.toast(label ? `No walkable route to ${label}` : "No walkable route there"); return false; }
    walk.tour = null; R.posed = false;
    if (path.pts.length < 2) path.pts.push({ ...path.pts[0], x: path.x, y: path.y });
    R.auto = { pts: path.pts, seg: 0, L: path.L, goal: [path.x, path.y], gz: path.z, label, endYaw: opts.endYaw, t: 0, chk: { t: 0, x: camera.position.x, y: camera.position.z }, replans: 0, done: false, avoid: opts.avoid };
    marker.position.set(path.x, path.z + 0.04, path.y); marker.visible = opts.marker !== false; ctx.requestRender();
    hideHint(); R.mapDirty = true;
    return true;
  }
  function cancel() { if (R.auto) { R.auto = null; marker.visible = false; ctx.requestRender(); R.mapDirty = true; } }
  function walkToPoint(x, y, L, opts = {}) { ensure(); return go(findPath(L, x, y, opts), opts.label, opts); }
  // desired velocity for this frame, or null when not auto-walking
  function autoVel(dt) {
    const A = R.auto; if (!A) return null;
    const px = camera.position.x, py = camera.position.z, P = A.pts;
    A.t += dt;
    // closest point on the next few segments (never searching backwards: a path can pass over itself on the stair)
    let best = { d: 1e9, k: A.seg, t: 0 };
    for (let k = A.seg; k < Math.min(P.length - 1, A.seg + 4); k++) {
      const ax = P[k].x, ay = P[k].y, bx = P[k + 1].x, by = P[k + 1].y, l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-9;
      const t = clamp(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l2, 0, 1), d = Math.hypot(ax + (bx - ax) * t - px, ay + (by - ay) * t - py);
      if (d < best.d - 1e-6) best = { d, k, t };
    }
    A.seg = best.k;
    const onStair = !!(ctx.walkFloor(px, py, walk.lvl) || {}).stair;
    let look = onStair ? 1.3 : 2.2, k = best.k, t = best.t, lx = px, ly = py;
    for (;;) { // walk `look` feet ahead along the polyline
      const ax = P[k].x, ay = P[k].y, bx = P[k + 1].x, by = P[k + 1].y, sl = Math.hypot(bx - ax, by - ay), rem = sl * (1 - t);
      if (rem >= look || k + 2 >= P.length) { const tt = sl ? Math.min(1, t + look / sl) : 1; lx = ax + (bx - ax) * tt; ly = ay + (by - ay) * tt; break; }
      look -= rem; k++; t = 0;
    }
    let left = Math.hypot(P[best.k + 1].x - px, P[best.k + 1].y - py); for (let q = best.k + 1; q < P.length - 1; q++) left += Math.hypot(P[q + 1].x - P[q].x, P[q + 1].y - P[q].y);
    const end = P[P.length - 1], dEnd = Math.hypot(end.x - px, end.y - py);
    if ((dEnd < 0.45 && best.k >= P.length - 3) || left < 0.3) { arrive(); return { tx: 0, tz: 0 }; }
    let dx = lx - px, dy = ly - py; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
    const hv = Math.hypot(walk.vx, walk.vz), cosT = hv > 0.5 ? (walk.vx * dx + walk.vz * dy) / hv : 1;
    const vmax = (onStair ? STAIR_SPD : WALK_SPD) * R.speedK, spd = Math.min(vmax, Math.sqrt(2 * 7 * R.speedK * left) + 0.6) * (0.55 + 0.45 * Math.max(0, cosT));
    // progress watchdog: blocked for a while → plan again from here; give up after a few tries
    if (A.t - A.chk.t > 1.4) {
      if (Math.hypot(px - A.chk.x, py - A.chk.y) < 0.6) {
        if (++A.replans > 3) { cancel(); ctx.toast("Couldn't get through there · try the Rooms menu"); return { tx: 0, tz: 0 }; }
        const np = findPath(A.L, A.goal[0], A.goal[1], { avoid: { x: px, y: py, r: 4 } }); if (np) { if (np.pts.length < 2) np.pts.push({ ...np.pts[0], x: np.x, y: np.y }); A.pts = np.pts; A.seg = 0; } else { cancel(); return { tx: 0, tz: 0 }; }
      }
      A.chk = { t: A.t, x: px, y: py };
    }
    const r = { tx: dx * spd, tz: dy * spd };
    if (performance.now() > R.lookT) r.yaw = Math.atan2(dx, -dy);
    return r;
  }
  function arrive() {
    const A = R.auto; if (!A) return;
    R.auto = null; marker.visible = false; ctx.requestRender(); R.mapDirty = true;
    if (A.endYaw != null) R.turnTo = A.endYaw;
    if (A.label) ctx.toast(`${A.label}`);
  }

  /* ── destinations: every named room (pieces joined) plus the outdoor living areas ── */
  let DEST = [];
  const OUT = [ // plan points from the site data (patio, entry and deck rectangles in house.js / model.site); snapped to the grid
    { name: "Back porch · covered patio", p: [20.5, -12.5] },
    { name: "Patio 1 · outdoor kitchen", p: [-50, -36] },
    { name: "Pool deck", p: [-12, -44] },
    { name: "Front entry porch", p: [19.6, 43] },
    { name: "Front walk", p: [20, 55] },
    { name: "Motor court", p: [-85, 45] },
    { name: "Garage", p: [-126, 45] },
  ];
  function buildDests() {
    const rooms = H.model.rooms, groups = [];
    const touch = (a, b) => { for (const p of a) for (const q of b) if (Math.abs(p[0] - q[0]) < 1.2 && Math.abs(p[1] - q[1]) < 1.2) return true; return false; };
    rooms.forEach((r, ri) => {
      if (!r.name) return;
      let g = groups.find((q) => q.name === r.name && q.L === r.lvl && q.polys.some((p) => touch(p, r.poly)));
      if (!g) { g = { name: r.name, L: r.lvl, polys: [], ids: new Set(), area: 0 }; groups.push(g); }
      g.polys.push(r.poly); g.ids.add(ri); g.area += r.area || 0;
    });
    for (const g of groups) { let ax = 0, ay = 0, n = 0; for (const p of g.polys) for (const q of p) { ax += q[0]; ay += q[1]; n++; } g.c = [ax / n, ay / n]; }
    // the same name more than once (W.I.C., closets): add the room it belongs to
    for (const g of groups) {
      const twins = groups.filter((q) => q.name === g.name && q.L === g.L); if (twins.length < 2) { g.label = g.name; continue; }
      const host = groups.filter((q) => q.L === g.L && q.name !== g.name && q.area > 70 && !/W\.I\.C|Cl\.|Stor/i.test(q.name)).sort((a, b) => Math.hypot(a.c[0] - g.c[0], a.c[1] - g.c[1]) - Math.hypot(b.c[0] - g.c[0], b.c[1] - g.c[1]))[0];
      g.label = host ? `${g.name} · ${host.name}` : g.name;
    }
    for (const g of groups) { const tw = groups.filter((q) => q.label === g.label); if (tw.length > 1) tw.forEach((q, k) => (q.label = `${q.name} ${k + 1}${q.label.slice(q.name.length)}`)); }
    DEST = [];
    const fy = groups.find((q) => q.L === 1 && /foyer/i.test(q.name)), fi = fy ? snap(1, fy.c[0], fy.c[1], 6, 2) : -1, main = compOf(1, fi);
    for (const g of groups) {
      const gr = G[g.L]; let best = -1, bs = -1e9;
      for (let i = 0; i < N; i++) {
        if (!(gr.fl[i] & F_WALK) || !g.ids.has(gr.room[i])) continue;
        const s = Math.min(gr.clr[i], 6) - Math.hypot(cxOf(i % NX) - g.c[0], cyOf((i / NX) | 0) - g.c[1]) * 0.04;
        if (s > bs) { bs = s; best = i; }
      }
      let inside = best >= 0 && compOf(g.L, best) === main;
      if (!inside) { // a closet too small to stand in (or shut off): the nearest reachable spot, at its opening
        let bd = 1e9; const R_ = 24, cx = gxOf(g.c[0]), cy = gyOf(g.c[1]); best = -1;
        for (let dy = -R_; dy <= R_; dy++) for (let dx = -R_; dx <= R_; dx++) { const qx = cx + dx, qy = cy + dy; if (qx < 0 || qy < 0 || qx >= NX || qy >= NY) continue; const i = qy * NX + qx; if (!(gr.fl[i] & F_WALK) || compOf(g.L, i) !== main) continue; const d = Math.hypot(dx, dy) - Math.min(gr.clr[i], 2) * 0.3; if (d < bd) { bd = d; best = i; } }
      }
      DEST.push({ key: `${g.L}|${g.label}`, name: g.label, L: g.L, outdoor: /patio|porch|balcony|terrace|court/i.test(g.name), polys: g.polys, c: g.c, area: g.area, cell: best, inside, ids: g.ids });
    }
    for (const o of OUT) {
      let i = snap(1, o.p[0], o.p[1], 4, 3);
      if (i < 0 || compOf(1, i) !== main) { // the nearest spot the house's walkable area reaches
        let bd = 1e9; const cx = gxOf(o.p[0]), cy = gyOf(o.p[1]), g1 = G[1]; i = -1;
        for (let dy = -24; dy <= 24; dy++) for (let dx = -24; dx <= 24; dx++) { const qx = cx + dx, qy = cy + dy; if (qx < 0 || qy < 0 || qx >= NX || qy >= NY) continue; const j = qy * NX + qx; if (!(g1.fl[j] & F_WALK) || compOf(1, j) !== main) continue; const d = Math.hypot(dx, dy) - Math.min(g1.clr[j], 3) * 0.3; if (d < bd) { bd = d; i = j; } }
      }
      DEST.push({ key: `out|${o.name}`, name: o.name, L: 1, outdoor: true, polys: [], c: o.p, area: 0, cell: i, inside: i >= 0 && Math.hypot(cxOf(i % NX) - o.p[0], cyOf((i / NX) | 0) - o.p[1]) < 4, group: "out" });
    }
    for (const d of DEST) if (d.cell >= 0) { d.x = cxOf(d.cell % NX); d.y = cyOf((d.cell / NX) | 0); d.z = G[d.L].z[d.cell]; d.yaw = facing(d); }
    DEST.sort((a, b) => (a.group === "out") - (b.group === "out") || a.L - b.L || a.name.localeCompare(b.name));
  }
  // free distance along a heading on a level grid: through floor (furniture is looked over), stopping at walls
  function rayFree(L, x, y, a, max = 60) {
    const g = G[L], dx = Math.sin(a), dy = -Math.cos(a);
    for (let s = 0.5; s < max; s += 0.5) { const i = idxOf(x + dx * s, y + dy * s); if (i < 0 || (g.fl[i] & F_WALL) || !(g.fl[i] & F_FLOOR)) return s; }
    return max;
  }
  // most interesting direction from a spot: the biggest window in view, else the room's longest view
  function facing(d) {
    const x = d.x, y = d.y, L = d.L; let best = null;
    const xs = d.polys.flat().map((p) => p[0]), ys = d.polys.flat().map((p) => p[1]);
    const bb = d.polys.length ? [Math.min(...xs) - 1.5, Math.min(...ys) - 1.5, Math.max(...xs) + 1.5, Math.max(...ys) + 1.5] : [x - 25, y - 25, x + 25, y + 25];
    for (const o of H.model.openings) {
      if (o.lvl !== L || !(o.kind === "window" || o.kind === "storefront") || o.c[0] < bb[0] || o.c[0] > bb[2] || o.c[1] < bb[1] || o.c[1] > bb[3]) continue;
      const dist = Math.hypot(o.c[0] - x, o.c[1] - y); if (dist < 1) continue;
      const a = Math.atan2(o.c[0] - x, -(o.c[1] - y));
      if (rayFree(L, x, y, a, dist + 1) < dist - 1.6) continue;
      const s = o.w * (o.kind === "storefront" ? 1.5 : 1) / (1 + dist / 25);
      if (!best || s > best.s) best = { s, a };
    }
    if (best && !d.outdoor) return best.a;
    let ba = 0, bl = -1; for (let k = 0; k < 32; k++) { const a = (k / 32) * 2 * Math.PI - Math.PI, l = rayFree(L, x, y, a); if (l > bl + 0.01) { bl = l; ba = a; } }
    return ba;
  }
  function destOf(key) { ensure(); return DEST.find((d) => d.key === key || d.name === key); }
  function goTo(key) {
    const d = destOf(key); if (!d || d.cell < 0) { ctx.toast("That room has no open floor to stand on"); return false; }
    const ok = go(findPath(d.L, d.x, d.y, { cell: d.cell }), d.name, { endYaw: d.yaw });
    if (ok) { R.hint.learned = true; ctx.toast(`Walking to ${d.name} · any move key or the stick takes over`); }
    return ok;
  }
  function jump(key) {
    const d = destOf(key); if (!d || d.cell < 0) return false;
    cancel(); ctx.setPose([d.x, d.y, d.L, d.yaw, -0.04, 5.6]); R.posed = false; R.hint.learned = true; R.mapDirty = true;
    ctx.toast(d.name); return true;
  }

  /* ── Unstuck / auto-recover ── */
  function unstuck(opts = {}) {
    ensure(); cancel();
    const x = camera.position.x, y = camera.position.z;
    let pick = null;
    for (const L of [walk.lvl, 3 - walk.lvl]) {
      const g = G[L]; if (!g) continue;
      // nearest cells first (a growing square), each checked with the walk's own predicate
      const cx = clamp(gxOf(x), 0, NX - 1), cy = clamp(gyOf(y), 0, NY - 1);
      for (let r = 0; r < 120 && !pick; r++) {
        const cand = [];
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const qx = cx + dx, qy = cy + dy; if (qx < 0 || qy < 0 || qx >= NX || qy >= NY) continue;
          const i = qy * NX + qx; if (!(g.fl[i] & F_WALK) || g.clr[i] < 2) continue;
          cand.push([Math.hypot(cxOf(qx) - x, cyOf(qy) - y), i]);
        }
        cand.sort((a, b) => a[0] - b[0]);
        for (const [, i] of cand) { const px = cxOf(i % NX), py = cyOf((i / NX) | 0); if (ctx.spotOK(px, py, L, g.z[i])) { pick = { L, i, x: px, y: py, z: g.z[i] }; break; } }
      }
      if (pick) break;
    }
    if (!pick) { if (!opts.quiet) ctx.toast("No open floor nearby"); return false; }
    let ba = walk.yaw, bl = -1; for (let k = 0; k < 24; k++) { const a = (k / 24) * 2 * Math.PI - Math.PI, l = rayFree(pick.L, pick.x, pick.y, a, 40); if (l > bl + 0.01) { bl = l; ba = a; } }
    ctx.setPose([pick.x, pick.y, pick.L, ba, -0.04, 5.6]); R.posed = false; R.bad = 0; walk.vx = walk.vz = 0;
    if (!opts.quiet) ctx.toast("Moved to open floor");
    return pick;
  }

  /* ── door magnet: pushing into a wall near a doorway bends the push toward the doorway's throat ── */
  function magnet(tx, tz) {
    const sp = Math.hypot(tx, tz); if (sp < 0.5) return null;
    const x = camera.position.x, y = camera.position.z, dx = tx / sp, dy = tz / sp;
    if (!ctx.walkBlocked(x + dx * 1.1, y + dy * 1.1)) return null;
    let best = null;
    for (const o of ctx.passes(walk.lvl)) {
      const rx = x - o.c[0], ry = y - o.c[1], nx = -o.u[1], ny = o.u[0], pe = rx * nx + ry * ny, al = rx * o.u[0] + ry * o.u[1];
      const reach = 3 + o.w / 2; if (Math.abs(pe) > 3.2 || Math.abs(al) > reach || o.w < 2) continue;
      const s = Math.sign(pe) || 1, through = -(dx * nx + dy * ny) * s; // the push carries us across the door's wall line
      if (through < 0.3) continue;
      const d = Math.hypot(rx, ry); if (!best || d < best.d) best = { d, o, s, nx, ny, reach };
    }
    if (!best) return null;
    const { o, s, nx, ny } = best, ax = o.c[0] - nx * s * 1.0, ay = o.c[1] - ny * s * 1.0; // aim just past the doorway centre
    let ex = ax - x, ey = ay - y; const el = Math.hypot(ex, ey) || 1; ex /= el; ey /= el;
    const k = clamp(0.35 + 0.5 * (1 - best.d / best.reach), 0.35, 0.8);
    let mx = dx * (1 - k) + ex * k, my = dy * (1 - k) + ey * k; const ml = Math.hypot(mx, my) || 1;
    return [(mx / ml) * sp * 0.9, (my / ml) * sp * 0.9];
  }

  /* ── gamepad (standard mapping, dead zones; absent pads are fine) ── */
  const DZ = 0.18, dz2 = (x, y) => { const m = Math.hypot(x, y); if (m < DZ) return [0, 0]; const k = Math.min(1, (m - DZ) / (1 - DZ)) / m; return [x * k, y * k]; };
  function pad() {
    let gps = []; try { gps = navigator.getGamepads ? [...navigator.getGamepads()] : []; } catch (e) { return null; }
    return gps.find((g) => g && g.connected !== false && g.axes && g.axes.length >= 2) || null;
  }
  function input(dt) {
    const gp = pad(); if (!gp) { R.gpPrev = []; return null; }
    const ax = (k) => +gp.axes[k] || 0, [sx, sy] = dz2(ax(0), ax(1)), [lx, ly] = gp.axes.length >= 4 ? dz2(ax(2), ax(3)) : [0, 0];
    const pr = (k) => { const b = gp.buttons && gp.buttons[k]; return !!b && (b.pressed || b.value > 0.5); };
    const edge = (k) => { const p = pr(k), was = !!R.gpPrev[k]; R.gpPrev[k] = p; return p && !was; };
    const r = { sx, sy, dyaw: lx * 2.6 * dt, dpitch: -ly * 1.8 * dt };
    if (edge(0)) { if (!$("#walkRoomsP").hidden) confirmMenu(); else if (!$("#walkMapX").hidden) closeOverlays(); else openFacingDoor(); }
    if (edge(1)) toggleMenu();
    if (edge(3)) unstuck();
    if (edge(9)) { ctx.walkStop(); }
    return r;
  }
  function openFacingDoor() {
    const x = camera.position.x, y = camera.position.z, fx = Math.sin(walk.yaw), fy = -Math.cos(walk.yaw); let best = null;
    for (const d of H.doors || []) {
      if (d.lvl !== walk.lvl) continue; const dx = d.c[0] - x, dy = d.c[1] - y, dist = Math.hypot(dx, dy); if (dist > 7 || dist < 0.01) continue;
      const c = (dx * fx + dy * fy) / dist; if (c < 0.75) continue;
      if (!best || dist < best.dist) best = { d, dist };
    }
    if (!best) { ctx.toast("No door in front of you"); return false; }
    const open = (best.d._t || 0) > 0.5; best.d._pin = open ? 0 : 1; ctx.requestRender(); return true;
  }

  /* ── per-frame hooks from tickWalk ── */
  let lastPos = null;
  function after(dt, s) { // s: { manual, intended (ft/s the input asked for), moved (ft this frame) }
    const now = performance.now(), x = camera.position.x, y = camera.position.z;
    const rt = Math.min(0.25, (now - (R.lastAfter || now)) / 1000); R.lastAfter = now; // wall-clock seconds: a slow phone still gets its hint / recovery on time
    if (s.manual) R.posed = false;
    // gentle hint after ~2 s of pushing into a wall, or turning in circles without going anywhere
    const H_ = R.hint;
    if (s.manual && s.intended > 3 && s.moved < s.intended * dt * 0.2) H_.blocked += rt; else H_.blocked = Math.max(0, H_.blocked - rt * 2);
    H_.spin.push([now, walk.yaw, x, y]); while (H_.spin.length && now - H_.spin[0][0] > 6000) H_.spin.shift();
    if (H_.spin.length > 20) { let tot = 0; for (let k = 1; k < H_.spin.length; k++) tot += Math.abs(angWrap(H_.spin[k][1] - H_.spin[k - 1][1])); const f0 = H_.spin[0]; if (tot > 2 * Math.PI * 1.25 && Math.hypot(x - f0[2], y - f0[3]) < 3) { H_.spin = []; showHint(); } }
    if (H_.blocked > 2) { H_.blocked = 0; showHint(); }
    if (H_.el && !H_.el.hidden && now > H_.until) hideHint();
    // auto-recover: standing somewhere the walk itself calls invalid (inside a wall or casework, off the floor) for a moment
    if (ready && !walk.tour && !R.auto && !R.posed && !s.manual && !ctx.spotOK(x, y)) { R.bad += rt; if (R.bad > 0.8) { R.bad = 0; unstuck({ quiet: true }); ctx.toast("Moved you to open floor"); } } else R.bad = 0;
    // ease to the destination's view on arrival
    if (R.turnTo != null) { const d = angWrap(R.turnTo - walk.yaw); walk.yaw += d * Math.min(1, dt * 3.5); if (Math.abs(d) < 0.01 || s.manual) R.turnTo = null; ctx.walkApply(); }
    if (marker.visible) { const k = 1 + 0.12 * Math.sin(now / 260); marker.userData.halo.scale.set(k, k, k); marker.userData.halo.material.opacity = 0.22 + 0.12 * Math.sin(now / 260); ctx.requestRender(); }
    // minimap (≤ 15 fps, only when something changed)
    const moved = !lastPos || Math.abs(lastPos[0] - x) > 0.04 || Math.abs(lastPos[1] - y) > 0.04 || Math.abs(lastPos[2] - walk.yaw) > 0.01 || lastPos[3] !== walk.lvl;
    if ((moved || R.mapDirty) && now - R.lastMap > 66) { lastPos = [x, y, walk.yaw, walk.lvl]; R.lastMap = now; R.mapDirty = false; drawMini(); if (!$("#walkMapX").hidden) drawBig(); }
  }
  function noteLook() { R.lookT = performance.now() + 1600; } // the user looked around: auto-walk stops steering the view for a moment

  /* ── tap a floor point to walk there ── */
  const surfRay = new THREE.Raycaster();
  function tapWalk(ray, pickHit) {
    if (!ensure()) return false;
    const groups = ["site", "landscape", "exterior", "foundation", "interior"].map((k) => H.G[k]).filter(Boolean);
    const skip = new Set([H.M.leaf, H.M.trunk].filter(Boolean)), shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
    surfRay.ray.copy(ray.ray); surfRay.far = 160;
    const h = surfRay.intersectObjects(groups, true).find((q) => !skip.has(q.object.material) && shown(q.object) && !(q.object.material && q.object.material.transparent && q.object.material.opacity < 0.2));
    if (!h || !h.face) return false;
    if (pickHit && pickHit.distance < h.distance - 0.3) return false; // something else is in front: that is a tap on it
    if (h.object.material === H.M.water || /\bwater\b/i.test(h.object.userData.info || "")) return false;
    const n = h.face.normal.clone(); if (h.object.isInstancedMesh && h.instanceId != null) { const m = new THREE.Matrix4(); h.object.getMatrixAt(h.instanceId, m); n.transformDirection(m); }
    n.transformDirection(h.object.matrixWorld); if (n.y < 0.7) return false;
    const p = h.point; let best = null;
    for (const L of [walk.lvl, 3 - walk.lvl]) {
      const i = snap(L, p.x, p.z, 1.6, 1); if (i < 0) continue;
      const dz = Math.abs(G[L].z[i] - p.y); if (dz > 0.75) continue;
      if (!best || dz < best.dz) best = { L, i, dz };
    }
    if (!best) return false;
    R.hint.learned = true;
    const ok = go(findPath(best.L, p.x, p.z, { r: 2 }), "", {});
    if (ok) { marker.position.set(cxOf(best.i % NX), G[best.L].z[best.i] + 0.04, cyOf((best.i / NX) | 0)); marker.position.x = R.auto.goal[0]; marker.position.z = R.auto.goal[1]; }
    return ok;
  }

  /* ── HUD: rooms menu, minimap, hint, Unstuck ── */
  const stageEl = () => canvas.parentElement;
  function region(kind) { // free area in the walk view for a pop-up, clear of the walk bar, the stick and the minimap
    const st = stageEl().getBoundingClientRect(), hud = $("#walkHud").getBoundingClientRect(), stick = $("#walkStick").getBoundingClientRect(), mm = $("#walkMap").getBoundingClientRect();
    const narrow = st.width < 640;
    const hudTop = hud.height && hud.top < st.top + st.height / 2;
    const top = hudTop ? hud.bottom - st.top + 8 : 10;
    let bottom = st.height - 12; if (!hudTop && hud.height) bottom = Math.min(bottom, hud.top - st.top - 10);
    if (narrow || kind === "menu") { if (stick.height) bottom = Math.min(bottom, stick.top - st.top - 10); if (mm.height) bottom = Math.min(bottom, mm.top - st.top - 10); }
    let left = 10, right = 10;
    if (!narrow) {
      if (kind === "menu") { right = 12; left = Math.max(12, st.width - 12 - 360); }
      else { left = stick.width ? stick.right - st.left + 14 : 12; right = 12; }
    }
    return { top, bottom, left, right, h: bottom - top };
  }
  function place(el, kind) { const r = region(kind); Object.assign(el.style, { top: `${Math.round(r.top)}px`, left: `${Math.round(r.left)}px`, right: `${Math.round(r.right)}px`, maxHeight: `${Math.max(140, Math.round(r.h))}px`, height: kind === "map" ? `${Math.max(140, Math.round(r.h))}px` : "" }); }
  function closeOverlays() {
    let any = false;
    for (const id of ["#walkRoomsP", "#walkMapX"]) { const e = $(id); if (e && !e.hidden) { e.hidden = true; any = true; } }
    $("#walkRooms").setAttribute("aria-expanded", "false"); document.body.classList.remove("walk-mapx");
    return any;
  }
  function toggleMenu(force) {
    const P = $("#walkRoomsP"), open = force != null ? force : P.hidden;
    if (!open) { P.hidden = true; $("#walkRooms").setAttribute("aria-expanded", "false"); return; }
    ensure(); closeOverlays(); $("#info").hidden = true; renderMenu();
    P.hidden = false; place(P, "menu"); $("#walkRooms").setAttribute("aria-expanded", "true"); hideHint();
    const q = $("#walkRoomQ"); q.value = ""; filterMenu(""); if (!ctx.mobile) q.focus({ preventScroll: true });
  }
  let menuBuilt = false;
  function renderMenu() {
    if (menuBuilt) return; menuBuilt = true;
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const sec = [["1st floor", (d) => d.group !== "out" && d.L === 1], ["2nd floor", (d) => d.group !== "out" && d.L === 2], ["Outdoors", (d) => d.group === "out"]];
    $("#walkRoomList").innerHTML = sec.map(([h, f]) => `<div class="wr-g" role="group" aria-label="${h}"><div class="wr-h eyebrow">${h}</div>${DEST.filter(f).map((d) =>
      `<div class="wr-row" data-k="${esc(d.key)}" data-s="${esc((d.name + " " + h).toLowerCase())}"><button type="button" class="wr-go" data-go="${esc(d.key)}" ${d.cell < 0 ? "disabled" : ""} aria-label="Walk to ${esc(d.name)}">${esc(d.name)}</button><button type="button" class="chip sm wr-jump" data-jump="${esc(d.key)}" ${d.cell < 0 ? "disabled" : ""} aria-label="Jump to ${esc(d.name)}">Jump</button></div>`).join("")}</div>`).join("");
  }
  function filterMenu(q) {
    q = q.trim().toLowerCase(); let n = 0;
    for (const r of document.querySelectorAll("#walkRoomList .wr-row")) { const on = !q || r.dataset.s.includes(q); r.hidden = !on; n += on; }
    for (const g of document.querySelectorAll("#walkRoomList .wr-g")) g.hidden = ![...g.querySelectorAll(".wr-row")].some((r) => !r.hidden);
    $("#walkRoomEmpty").hidden = n > 0;
  }
  function confirmMenu() {
    const a = document.activeElement;
    if (a && a.closest && a.closest("#walkRoomList") && (a.dataset.go || a.dataset.jump)) { a.click(); return; }
    const first = [...document.querySelectorAll("#walkRoomList .wr-row")].find((r) => !r.hidden); if (first) first.querySelector(".wr-go").click();
  }
  function wireHud() {
    $("#walkRooms").addEventListener("click", () => toggleMenu());
    $("#walkUnstuck").addEventListener("click", () => unstuck());
    $("#walkRoomsX").addEventListener("click", () => toggleMenu(false));
    $("#walkRoomQ").addEventListener("input", (e) => filterMenu(e.target.value));
    $("#walkRoomQ").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); confirmMenu(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); toggleMenu(false); }
      else if (e.key === "ArrowDown") { e.preventDefault(); const b = [...document.querySelectorAll("#walkRoomList .wr-row:not([hidden]) .wr-go")][0]; if (b) b.focus(); }
    });
    $("#walkRoomList").addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return; e.preventDefault(); e.stopPropagation();
      const bs = [...document.querySelectorAll("#walkRoomList .wr-row:not([hidden]) .wr-go")], k = bs.indexOf(document.activeElement);
      const nb = bs[clamp(k + (e.key === "ArrowDown" ? 1 : -1), 0, bs.length - 1)]; if (nb) nb.focus(); else $("#walkRoomQ").focus();
    });
    $("#walkRoomList").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      toggleMenu(false); if (ctx.mobile) b.blur();
      if (b.dataset.go) goTo(b.dataset.go); else if (b.dataset.jump) jump(b.dataset.jump);
    });
    $("#walkMapBtn").addEventListener("click", () => openMap());
    $("#walkMapXClose").addEventListener("click", () => closeOverlays());
    for (const b of document.querySelectorAll("[data-ml]")) b.addEventListener("click", () => { R.viewLvl = +b.dataset.ml; syncMapLvl(); drawBig(); });
    let dn = null; const cv = $("#walkMapXC");
    cv.addEventListener("pointerdown", (e) => { dn = [e.clientX, e.clientY]; });
    cv.addEventListener("pointerup", (e) => {
      if (!dn || Math.hypot(e.clientX - dn[0], e.clientY - dn[1]) > 8) { dn = null; return; } dn = null;
      const r = cv.getBoundingClientRect(), T = bigT; if (!T) return;
      const px = (e.clientX - r.left - T.ox) / T.s + T.x0, py = (e.clientY - r.top - T.oy) / T.s + T.y0;
      R.hint.learned = true;
      if (walkToPoint(px, py, R.viewLvl, { r: 4 })) closeOverlays();
    });
    addEventListener("resize", () => { if (!$("#walkRoomsP").hidden) place($("#walkRoomsP"), "menu"); if (!$("#walkMapX").hidden) { place($("#walkMapX"), "map"); requestAnimationFrame(drawBig); } sizeMini(); R.mapDirty = true; });
  }
  function openMap() {
    ensure(); closeOverlays(); $("#info").hidden = true; hideHint();
    R.viewLvl = walk.lvl; syncMapLvl();
    const P = $("#walkMapX"); P.hidden = false; document.body.classList.add("walk-mapx"); place(P, "map");
    requestAnimationFrame(() => drawBig());
  }
  const syncMapLvl = () => { for (const b of document.querySelectorAll("[data-ml]")) b.setAttribute("aria-pressed", String(+b.dataset.ml === R.viewLvl)); };

  /* minimap drawing: a plan image per level (rooms, open ground, walls, glass), drawn once */
  const PS = 6, plans = {};
  function planImg(L) {
    if (plans[L]) return plans[L];
    const c = document.createElement("canvas"); c.width = NX * CELL * PS; c.height = NY * CELL * PS;
    const g = c.getContext("2d"), X = (x) => (x - X0) * PS, Y = (y) => (y - Y0) * PS;
    const poly = (pp) => { g.beginPath(); pp.forEach(([x, y], k) => (k ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath(); };
    // open ground the walk can use (patios, deck, drive, lawn) faintly, from the grid
    if (G[L]) { const im = g.createImageData(NX, NY); for (let i = 0; i < N; i++) if (G[L].fl[i] & F_WALK) { const gx = i % NX, gy = (i / NX) | 0, p = (gy * NX + gx) * 4; im.data[p] = 150; im.data[p + 1] = 168; im.data[p + 2] = 214; im.data[p + 3] = G[L].room[i] >= 0 ? 0 : 22; } const t = document.createElement("canvas"); t.width = NX; t.height = NY; t.getContext("2d").putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(t, 0, 0, c.width, c.height); }
    if (L === 1) { g.fillStyle = "rgba(43,140,230,.45)"; poly(H.model.site.pool.water); g.fill(); }
    g.fillStyle = "rgba(150,168,214,.26)"; for (const r of H.model.rooms) if (r.lvl === L) { poly(r.poly); g.fill(); }
    g.fillStyle = "rgba(233,237,247,.88)"; for (const w of H.model.walls) if (w.lvl === L || (L === 1 && w.lvl === 0)) { poly(w.poly); g.fill(); }
    if (L === 1) for (const w of (H.model.garage && H.model.garage.walls) || []) { poly(w.poly); g.fill(); }
    g.strokeStyle = "rgba(25,195,230,.9)"; g.lineWidth = 2; for (const o of H.model.openings) if (o.lvl === L && o.u && (o.kind === "window" || o.kind === "storefront")) { g.beginPath(); g.moveTo(X(o.c[0] - o.u[0] * o.w / 2), Y(o.c[1] - o.u[1] * o.w / 2)); g.lineTo(X(o.c[0] + o.u[0] * o.w / 2), Y(o.c[1] + o.u[1] * o.w / 2)); g.stroke(); }
    // stair treads
    g.strokeStyle = "rgba(233,237,247,.35)"; g.lineWidth = 1; for (let i = 0; i < N; i++) if ((G[L].fl[i] & F_STAIR) && (i % NX) % 2 === 0 && ((i / NX) | 0) % 2 === 0) { g.strokeRect(X(cxOf(i % NX)) - PS / 2, Y(cyOf((i / NX) | 0)) - PS / 2, PS, PS); }
    return (plans[L] = c);
  }
  function sizeMini() { const c = $("#walkMapC"), r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); if (r.width && (c.width !== Math.round(r.width * dpr))) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); } }
  function youAre(g, x, y, s, cone) { // dot + view cone at canvas (x, y)
    const a = Math.atan2(-Math.cos(walk.yaw), Math.sin(walk.yaw)), h = (31 * Math.PI) / 180;
    const gr = g.createRadialGradient(x, y, 0, x, y, cone); gr.addColorStop(0, "rgba(25,195,230,.55)"); gr.addColorStop(1, "rgba(25,195,230,0)");
    g.fillStyle = gr; g.beginPath(); g.moveTo(x, y); g.arc(x, y, cone, a - h, a + h); g.closePath(); g.fill();
    g.fillStyle = "#19C3E6"; g.strokeStyle = "#fff"; g.lineWidth = Math.max(1.5, s); g.beginPath(); g.arc(x, y, 4.5 * s, 0, 2 * Math.PI); g.fill(); g.stroke();
  }
  function drawRoute(g, L, T) {
    const A = R.auto; if (!A) return;
    g.strokeStyle = "rgba(227,38,143,.85)"; g.lineWidth = 2 * T.k; g.setLineDash([4 * T.k, 3 * T.k]); g.beginPath();
    let on = false; for (const p of A.pts) { if (p.L !== L) { on = false; continue; } const u = T.ox + (p.x - T.x0) * T.s, v = T.oy + (p.y - T.y0) * T.s; if (on) g.lineTo(u, v); else { g.moveTo(u, v); on = true; } }
    g.stroke(); g.setLineDash([]);
    if (A.L === L) { const u = T.ox + (A.goal[0] - T.x0) * T.s, v = T.oy + (A.goal[1] - T.y0) * T.s; g.strokeStyle = "#E3268F"; g.lineWidth = 2 * T.k; g.beginPath(); g.arc(u, v, 5 * T.k, 0, 2 * Math.PI); g.stroke(); }
  }
  function drawMini() {
    if (!ready || !walk.on) return;
    const c = $("#walkMapC"); sizeMini(); const g = c.getContext("2d"), W = c.width, Hh = c.height, k = W / 150;
    const L = walk.lvl, img = planImg(L), s = 3.4 * k, x = camera.position.x, y = camera.position.z;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, Hh);
    g.fillStyle = "rgba(8,11,20,.82)"; g.fillRect(0, 0, W, Hh);
    const sw = W / s, sh = Hh / s; // feet shown
    g.imageSmoothingEnabled = true; g.drawImage(img, (x - sw / 2 - X0) * PS, (y - sh / 2 - Y0) * PS, sw * PS, sh * PS, 0, 0, W, Hh);
    const T = { x0: x - sw / 2, y0: y - sh / 2, s, ox: 0, oy: 0, k };
    drawRoute(g, L, T); youAre(g, W / 2, Hh / 2, k, 30 * k);
    g.fillStyle = "rgba(233,237,247,.85)"; g.font = `600 ${10 * k}px Inter,system-ui,sans-serif`; g.fillText(`L${L}`, 7 * k, 14 * k);
  }
  let bigT = null;
  function drawBig() {
    if (!ready) return;
    const c = $("#walkMapXC"), r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); if (!r.width || !r.height) return;
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, r.width, r.height);
    const L = R.viewLvl; let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    for (const rm of H.model.rooms) if (rm.lvl === L) for (const p of rm.poly) { bx0 = Math.min(bx0, p[0]); by0 = Math.min(by0, p[1]); bx1 = Math.max(bx1, p[0]); by1 = Math.max(by1, p[1]); }
    if (L === 1) { bx0 = Math.min(bx0, -70); by0 = Math.min(by0, -54); by1 = Math.max(by1, 58); bx1 = Math.max(bx1, 72); }
    if (L === walk.lvl) { const x = camera.position.x, y = camera.position.z; bx0 = Math.min(bx0, x - 8); bx1 = Math.max(bx1, x + 8); by0 = Math.min(by0, y - 8); by1 = Math.max(by1, y + 8); }
    if (R.auto && R.auto.L === L) { bx0 = Math.min(bx0, R.auto.goal[0] - 6); bx1 = Math.max(bx1, R.auto.goal[0] + 6); by0 = Math.min(by0, R.auto.goal[1] - 6); by1 = Math.max(by1, R.auto.goal[1] + 6); }
    bx0 = Math.max(X0, bx0 - 4); by0 = Math.max(Y0, by0 - 4); bx1 = Math.min(X1, bx1 + 4); by1 = Math.min(Y1, by1 + 4);
    const s = Math.min(r.width / (bx1 - bx0), r.height / (by1 - by0)), ox = (r.width - (bx1 - bx0) * s) / 2, oy = (r.height - (by1 - by0) * s) / 2;
    bigT = { x0: bx0, y0: by0, s, ox, oy, k: 1 };
    g.imageSmoothingEnabled = true; g.drawImage(planImg(L), (bx0 - X0) * PS, (by0 - Y0) * PS, (bx1 - bx0) * PS, (by1 - by0) * PS, ox, oy, (bx1 - bx0) * s, (by1 - by0) * s);
    // room labels (largest piece of each named room on this level), outdoor places in their own tone
    g.font = `600 ${s > 4 ? 11 : 10}px Inter,system-ui,sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
    const taken = [];
    for (const d of DEST.filter((q) => q.L === L && (q.area > 45 || q.group === "out") && q.cell >= 0).sort((a, b) => b.area - a.area)) {
      const big = d.polys.length ? d.polys.slice().sort((a, b) => b.length - a.length)[0] : null;
      let cx = d.x, cy = d.y; if (big) { cx = big.reduce((a, p) => a + p[0], 0) / big.length; cy = big.reduce((a, p) => a + p[1], 0) / big.length; }
      const u = ox + (cx - bx0) * s, v = oy + (cy - by0) * s, t = d.name.replace(/ · .*/, ""), w = g.measureText(t).width / 2 + 3;
      if (u < 0 || v < 0 || u > r.width || v > r.height || taken.some(([a, b, ww]) => Math.abs(a - u) < ww + w && Math.abs(b - v) < 12)) continue;
      taken.push([u, v, w]);
      g.strokeStyle = "rgba(5,7,13,.85)"; g.lineWidth = 3; g.strokeText(t, u, v); g.fillStyle = d.group === "out" ? "#9fe8d4" : "#E9EDF7"; g.fillText(t, u, v);
    }
    drawRoute(g, L, bigT);
    if (L === walk.lvl) youAre(g, ox + (camera.position.x - bx0) * s, oy + (camera.position.z - by0) * s, 1, 34);
    $("#walkMapXT").textContent = L === 2 ? "2nd floor · tap to walk there" : "1st floor & grounds · tap to walk there";
  }

  /* hint */
  function showHint() {
    const H_ = R.hint, now = performance.now();
    if (H_.learned || H_.shown >= 2 || now - H_.last < 90000 || !walk.on || !$("#info").hidden || !$("#walkRoomsP").hidden || !$("#walkMapX").hidden) return;
    H_.shown++; H_.last = now; H_.until = now + 7000;
    const el = H_.el || (H_.el = $("#walkHint"));
    $("#walkHintText").textContent = ctx.mobile ? "Tap the floor to walk there · or open Rooms" : "Click the floor to walk there · or open Rooms";
    // arrow to the nearest doorway on this level
    const x = camera.position.x, y = camera.position.z; let best = null;
    for (const o of ctx.passes(walk.lvl)) { const d = Math.hypot(o.c[0] - x, o.c[1] - y); if (d > 1.6 && d < 30 && (!best || d < best.d)) best = { d, o }; }
    const ar = $("#walkHintArrow");
    if (best) { const a = angWrap(Math.atan2(best.o.c[0] - x, -(best.o.c[1] - y)) - walk.yaw); ar.style.transform = `rotate(${a}rad)`; ar.hidden = false; ar.setAttribute("title", "Nearest doorway"); } else ar.hidden = true;
    const r = region("hint"); el.style.top = `${Math.round(r.top)}px`; el.hidden = false;
  }
  function hideHint() { const el = R.hint.el || $("#walkHint"); if (el) el.hidden = true; }

  function onStart() { $("#walkMap").hidden = false; R.posed = false; R.mapDirty = true; setTimeout(() => { if (walk.on) { ensure(); R.mapDirty = true; } }, 60); }
  function onStop() { cancel(); closeOverlays(); hideHint(); }
  function noteTeleport(posed) { cancel(); R.posed = !!posed; R.mapDirty = true; R.turnTo = null; }

  wireHud();
  return {
    get ready() { return ready; }, get stats() { return stats; }, build: ensure, ensure,
    G, N, NX, NY, CELL, X0, Y0, idx: idxOf, flags: { F_FLOOR, F_WALL, F_FURN, F_EDGE, F_STAIR, F_WALK },
    isWalkable: (x, y, L) => { ensure(); return walkable(L, idxOf(x, y)); },
    path: (L, x, y, o) => findPath(L, x, y, o), distField, get speedK() { return R.speedK; }, set speedK(v) { R.speedK = v > 0 ? v : 1; },
    looking: () => performance.now() < R.lookT, walkToPoint, goTo, jump, unstuck, cancel, magnet, autoVel, after, input, noteLook, noteTeleport, tapWalk,
    toggleMenu, openMap, closeOverlays, onStart, onStop, openFacingDoor,
    get dests() { ensure(); return DEST.map((d) => ({ key: d.key, name: d.name, L: d.L, x: d.x, y: d.y, z: d.z, yaw: d.yaw, inside: d.inside, cell: d.cell, outdoor: d.outdoor, group: d.group || "", area: d.area, c: d.c, ids: d.ids ? [...d.ids] : [] })); },
    get auto() { return R.auto ? { goal: R.auto.goal, L: R.auto.L, n: R.auto.pts.length, pts: R.auto.pts.map((p) => [p.x, p.y, p.L]) } : null; },
    get hint() { return { shown: R.hint.shown, visible: !!(R.hint.el && !R.hint.el.hidden) }; },
    marker, get _R() { return R; },
  };
}
