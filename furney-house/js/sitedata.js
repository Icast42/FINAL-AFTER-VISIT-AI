// Site data beyond the lot: USGS 3DEP 1 m lidar (2018, bare earth, hydro-flattened water) resampled to plan grids
// (data/lidar.json + lidar_{near,far}.i16 + lidar_{near,far}_water.u8). Registered to the sheet 2 survey by fitting its
// contours to the lidar, rotation fixed by the survey bearings (misfit and uncertainty: lidar.json registration).
//   measured: bare-earth terrain, river surface (hydro-flattened), true north, latitude / longitude of the parcel
//   estimated: the registration itself, the riverbed below the water surface, every tree position, the horizon beyond ±8,000 ft
import * as THREE from "three";

// fetch the grids before the (synchronous) site build; on any failure the site falls back to the survey alone
export async function loadSiteData(model, base = "data/") {
  try {
    const get = async (f, json) => { const r = await fetch(base + f, { cache: "no-cache" }); if (!r.ok) throw new Error(`${f} ${r.status}`); return json ? r.json() : r.arrayBuffer(); };
    const [meta, nz, nw, fz, fw] = await Promise.all([get("lidar.json", true), get("lidar_near.i16"), get("lidar_near_water.u8"), get("lidar_far.i16"), get("lidar_far_water.u8")]);
    const G = meta.grids, chk = (g, a, b) => { if (a.length !== g.n * g.n || b.length !== g.n * g.n) throw new Error("lidar grid size"); };
    const near = { ...G.near, z: new Int16Array(nz), w: new Uint8Array(nw) }, far = { ...G.far, z: new Int16Array(fz), w: new Uint8Array(fw) };
    chk(near, near.z, near.w); chk(far, far.z, far.w);
    model.lidar = { meta, near, far };
  } catch (e) { console.warn("lidar unavailable; surroundings from the survey only:", e.message); model.lidar = null; }
  return model;
}

// Roads and the cul-de-sac east / south-east of the house, traced from the lidar hillshade (crowned strips with curb and
// ditch lines). Stored in the lidar's own frame (NAD83 / UTM 14N, metres: fixed on the ground) and projected into plan
// coordinates through the registration in lidar.json at load, so a refined registration moves them with the terrain.
// Used only to keep illustrative trees off them; not surveyed.
const ROADS_UTM = [
  [[582768.3, 3297339.1], [582771.1, 3297305.9], [582774.8, 3297264.7], [582781.0, 3297224.3], [582794.0, 3297199.8], [582806.5, 3297193.0], [582846.4, 3297165.7], [582894.4, 3297123.7], [582946.2, 3297068.1], [582982.1, 3297029.5], [583000.1, 3297017.0], [583015.2, 3297025.0], [583059.5, 3297066.4], [583108.4, 3297116.2], [583157.2, 3297165.9], [583206.0, 3297216.0], [583250.4, 3297257.1], [583295.5, 3297297.8]],
  [[582825.8, 3297187.9], [582874.6, 3297237.7], [582934.3, 3297298.0], [582994.4, 3297358.1], [583054.2, 3297418.1], [583114.2, 3297478.4], [583169.5, 3297530.1], [583202.1, 3297559.5]],
  [[583102.1, 3297495.8], [583090.2, 3297499.6], [583035.3, 3297553.9], [582980.4, 3297608.2], [582928.8, 3297663.5], [582906.8, 3297681.8]],
];
const CULDESAC_UTM = [[582768.3, 3297339.1, 42], [582906.8, 3297681.8, 40]]; // bulb centre, radius (ft) incl. shoulder
// UTM (m) -> plan (ft) from lidar.json: plan origin in UTM, and the grid azimuth of the sheet top (registration.method
// states it; a numeric registration.sheetTopGridAzimuth_deg is used first if a re-export provides one)
function utmToPlan(reg) {
  const O = reg.planOriginUTM, m = /grid azimuth\s+([\d.]+)/.exec(reg.method || "");
  const a = ((reg.sheetTopGridAzimuth_deg ?? (m ? +m[1] : 253.5)) * Math.PI) / 180, T = [Math.sin(a), Math.cos(a)], R = [Math.cos(a), -Math.sin(a)];
  return ([e, n]) => { const de = e - O[0], dn = n - O[1]; return [(de * R[0] + dn * R[1]) / 0.3048, -(de * T[0] + dn * T[1]) / 0.3048]; };
}

const sm = (a, b, t) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

// expand a hydro-flattening mask over the flat, at-water-level cells that join two reaches (the lidar's water polygons
// leave short gaps where the surface steps from one reach to the next)
function fillWater(Z, W, n, R) {
  const N = n * n, lvl = new Float32Array(N), dist = new Int16Array(N).fill(-1); let q = [];
  for (let k = 0; k < N; k++) if (W[k]) { lvl[k] = Z[k]; dist[k] = 0; q.push(k); }
  for (let d = 0; d < R && q.length; d++) {
    const nq = [];
    for (const k of q) { const i = k % n, j = (k / n) | 0;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; const kk = jj * n + ii; if (dist[kk] >= 0) continue; dist[kk] = d + 1; lvl[kk] = lvl[k]; nq.push(kk); } }
    q = nq;
  }
  const flat = (k) => { const i = k % n, j = (k / n) | 0; if (i < 1 || j < 1 || i >= n - 1 || j >= n - 1) return false; const z = Z[k]; for (const q of [1, -1, n, -n, n + 1, n - 1, 1 - n, -1 - n]) if (Math.abs(Z[k + q] - z) > 0.11) return false; return true; }; // hydro-flattened: steps of one 0.1 ft quantum at most
  const out = W.slice(); q = []; for (let k = 0; k < N; k++) if (W[k]) q.push(k);
  while (q.length) { const k = q.pop(), i = k % n, j = (k / n) | 0;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; const kk = jj * n + ii;
      if (out[kk] || dist[kk] < 0 || Math.abs(Z[kk] - lvl[kk]) > 1.6 || !flat(kk)) continue; out[kk] = 1; q.push(kk); } }
  return { W: out, dist, lvl };
}

// L = model.lidar, TER = model.site.terrain (sheet 2 survey grid), TZ = its smoothed heights
export function makeSite(L, TER, TZ) {
  const BED = 6; // the lidar gives the water surface; the riverbed under it is not measured — modelled 6 ft down at mid-channel
  const prep = (g, smooth) => {
    const n = g.n, N = n * n, raw = new Float32Array(N); for (let k = 0; k < N; k++) raw[k] = g.z[k] * g.scale;
    const fw = fillWater(raw, g.w, n, smooth ? 80 : 10), W = fw.W;
    let Z = raw;
    if (smooth) { // one binomial pass on land (4 ft grid: rounds sub-8 ft lidar noise, keeps every landform); water stays flat
      Z = raw.slice(); const kk = [1, 2, 1];
      for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i; if (W[k]) continue; let s = 0, c = 0;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = k + b * n + a; if (W[q]) continue; const w = kk[a + 1] * kk[b + 1]; s += raw[q] * w; c += w; } Z[k] = s / c; }
    }
    const T = new Float32Array(N); for (let k = 0; k < N; k++) T[k] = Z[k] - (W[k] ? BED : 0);
    return { ...g, x1: g.x0 + (n - 1) * g.step, y1: g.y0 + (n - 1) * g.step, raw, T, W, dist: fw.dist, lvl: fw.lvl };
  };
  const NG = prep(L.near, true), FG = prep(L.far, false);
  const bil = (g, A, x, y) => {
    const fx = Math.min(Math.max((x - g.x0) / g.step, 0), g.n - 1.0001), fy = Math.min(Math.max((y - g.y0) / g.step, 0), g.n - 1.0001);
    const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, n = g.n, k = j * n + i;
    return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + n] * (1 - u) + A[k + n + 1] * u) * v;
  };
  const inset = (g, x, y) => Math.min(x - g.x0, g.x1 - x, y - g.y0, g.y1 - y);
  let hz = 0, hc = 0; for (let i = 0; i < FG.n; i++) for (const k of [i, (FG.n - 1) * FG.n + i, i * FG.n, i * FG.n + FG.n - 1]) { hz += FG.T[k]; hc++; }
  const HZ = hz / hc; // beyond the far grid the land eases to the mean of its edge (no data there: illustrative)
  const field = (key) => (x, y) => {
    const e = inset(NG, x, y); let v;
    if (e >= 160) v = bil(NG, NG[key], x, y);
    else { const k = sm(4, 160, e); v = k > 0 ? bil(NG, NG[key], x, y) * k + bil(FG, FG[key], x, y) * (1 - k) : bil(FG, FG[key], x, y); }
    if (key === "T") { const ef = inset(FG, x, y); if (ef < 800) { const k = sm(-3200, 800, ef); v = v * k + HZ * (1 - k); } }
    return v;
  };
  const lidarZ = field("T"), rawZ = field("raw");
  const Wf = { near: Float32Array.from(NG.W), far: Float32Array.from(FG.W) };
  const water = (x, y) => { const e = inset(NG, x, y); if (e >= 8) return bil(NG, Wf.near, x, y); if (inset(FG, x, y) < 0) return 0; return bil(FG, Wf.far, x, y); };
  const node = (g, x, y) => { const i = Math.round((x - g.x0) / g.step), j = Math.round((y - g.y0) / g.step); return i < 0 || j < 0 || i >= g.n || j >= g.n ? -1 : j * g.n + i; };
  // distance to the water's edge (ft) and the level of the nearest water, from the fill's breadth-first pass (near ≤ 320 ft)
  const toWater = (x, y) => { let g = NG, k = node(NG, x, y); if (k < 0 || inset(NG, x, y) < 8) { g = FG; k = node(FG, x, y); } if (k < 0 || g.dist[k] < 0) return [1e9, NaN]; return [g.dist[k] * g.step, g.lvl[k]]; };
  const slope = (x, y, h = 16) => Math.hypot(lidarZ(x + h, y) - lidarZ(x - h, y), lidarZ(x, y + h) - lidarZ(x, y - h)) / (2 * h);
  const segD = (px, py, a, b) => { const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy; const t = Math.max(0, Math.min(1, ((px - a[0]) * vx + (py - a[1]) * vy) / L2)); return Math.hypot(px - a[0] - vx * t, py - a[1] - vy * t); };
  const toPlan = utmToPlan(L.meta.registration), ROADS = ROADS_UTM.map((r) => r.map(toPlan)), CULDESAC = CULDESAC_UTM.map(([e, n, r]) => [...toPlan([e, n]), r]);
  const roadD = (x, y) => { let d = 1e9; for (const r of ROADS) for (let i = 0; i + 1 < r.length; i++) d = Math.min(d, segD(x, y, r[i], r[i + 1])); for (const [cx, cy, cr] of CULDESAC) d = Math.min(d, Math.hypot(x - cx, y - cy) - cr + 14); return d; };

  // survey weight: the sheet 2 grid is the survey of record where it is informative (−26.5 < z < 7; beyond that it was
  // clamped flat); it hands over to the lidar across a band at least 40 ft wide, widened where the two disagree (≈6 ft of
  // band per foot of misfit, up to 140 ft) so the hand-over never steepens the land by more than ~1 in 4
  let wSurvey = () => 0, misfit = null;
  if (TER) {
    const w = TER.nx, h = TER.ny, N = w * h, raw0 = (k) => TER.z[k] > -26.5 && TER.z[k] < 7, fr = [];
    // opened mask (eroded 20 ft, dilated back): tongues of "informative" grid narrower than ~40 ft reaching into the clamped
    // areas are contour-gridding artefacts; they would leave ridges in the hand-over
    const OP = 5, er = new Uint8Array(N), op = new Uint8Array(N);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let ok = 1; for (let b = -OP; b <= OP && ok; b++) for (let a = -OP; a <= OP && ok; a++) { if (a * a + b * b > OP * OP) continue; const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < w && jj < h && !raw0(jj * w + ii)) ok = 0; } er[j * w + i] = ok; }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { if (!raw0(j * w + i)) continue; let ok = 0; for (let b = -OP; b <= OP && !ok; b++) for (let a = -OP; a <= OP && !ok; a++) { if (a * a + b * b > OP * OP) continue; const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < w && jj < h && er[jj * w + ii]) ok = 1; } op[j * w + i] = ok; }
    const inf = (k) => op[k] === 1;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; if (inf(k)) continue;
      if ((i > 0 && inf(k - 1)) || (i < w - 1 && inf(k + 1)) || (j > 0 && inf(k - w)) || (j < h - 1 && inf(k + w))) fr.push([i, j]); }
    const D = new Float32Array(N), dl = new Float32Array(N).fill(NaN);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; if (!inf(k)) continue;
      let d = Math.min(i, w - 1 - i, j, h - 1 - j); for (const [a, b] of fr) { const q = (a - i) ** 2 + (b - j) ** 2; if (q < d * d) d = Math.sqrt(q); }
      D[k] = d * TER.step; dl[k] = Math.abs(TZ[k] - lidarZ(TER.x0 + i * TER.step, TER.y0 + j * TER.step)); }
    // band width from the local misfit: its maximum over ±40 ft, then averaged over ±40 ft (so the width itself varies
    // smoothly and still covers the largest nearby misfit: the hand-over adds no crease sharper than ~1 in 6 per 8 ft)
    const R = 10, Mx = new Float32Array(N).fill(NaN), Wt = new Float32Array(N); let s2 = 0, c2 = 0, mx = 0;
    const win = (A, i, j, f, init) => { let v = init, c = 0; for (let b = Math.max(0, j - R); b <= Math.min(h - 1, j + R); b++) for (let a = Math.max(0, i - R); a <= Math.min(w - 1, i + R); a++) { const q = A[b * w + a]; if (q === q) { v = f(v, q); c++; } } return [v, c]; };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; if (!inf(k)) continue; s2 += dl[k] * dl[k]; c2++; mx = Math.max(mx, dl[k]); Mx[k] = win(dl, i, j, Math.max, 0)[0]; }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; if (!inf(k)) continue;
      const [s, c] = win(Mx, i, j, (p, q) => p + q, 0), B = Math.min(160, Math.max(40, 6 * (c ? s / c : 0))); Wt[k] = sm(0, B, D[k]); }
    // two ±20 ft box passes round the distance field's ridges (strips of survey between a clamped area and the grid edge)
    for (let pass = 0; pass < 2; pass++) { const A = Wt.slice(), r = 5;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let s = 0, c = 0; for (let b = j - r; b <= j + r; b++) for (let a = i - r; a <= i + r; a++) { c++; if (a >= 0 && b >= 0 && a < w && b < h) s += A[b * w + a]; } Wt[j * w + i] = inf(j * w + i) ? s / c : 0; } }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) Wt[j * w + i] *= sm(0, 40, Math.min(i, w - 1 - i, j, h - 1 - j) * TER.step); // zero at the grid's edge
    misfit = { rms: Math.sqrt(s2 / Math.max(1, c2)), max: mx };
    wSurvey = (x, y) => { const fx = (x - TER.x0) / TER.step, fy = (y - TER.y0) / TER.step; if (fx < 0 || fy < 0 || fx > w - 1 || fy > h - 1) return 0;
      const i = Math.min(w - 2, fx | 0), j = Math.min(h - 2, fy | 0), u = fx - i, v = fy - j, k = j * w + i;
      return (Wt[k] * (1 - u) + Wt[k + 1] * u) * (1 - v) + (Wt[k + w] * (1 - u) + Wt[k + w + 1] * u) * v; };
  }

  // river surface: the lidar's hydro-flattened level per cell, smoothed along the channel (Gaussian, σ 110 ft) so the
  // steps between reaches become gentle slopes rather than ledges in the water
  const pts = [], B = 128, hash = new Map();
  const addPt = (x, y, z) => { const key = Math.floor(x / B) * 4096 + Math.floor(y / B); let a = hash.get(key); if (!a) hash.set(key, (a = [])); a.push(x, y, z); pts.push(1); };
  for (let j = 0; j < NG.n; j += 4) for (let i = 0; i < NG.n; i += 4) { let s = 0, c = 0; for (let b = 0; b < 4 && j + b < NG.n; b++) for (let a = 0; a < 4 && i + a < NG.n; a++) { const k = (j + b) * NG.n + i + a; if (NG.W[k]) { s += NG.raw[k]; c++; } } if (c) addPt(NG.x0 + (i + 1.5) * NG.step, NG.y0 + (j + 1.5) * NG.step, s / c); }
  for (let j = 0; j < FG.n; j++) for (let i = 0; i < FG.n; i++) { const k = j * FG.n + i; if (!FG.W[k]) continue; const x = FG.x0 + i * FG.step, y = FG.y0 + j * FG.step; if (inset(NG, x, y) > 0) continue; addPt(x, y, FG.raw[k]); }
  const level = (x, y, R = 330) => {
    let s = 0, c = 0, best = 1e18, bz = NaN; const s2 = 2 * 110 * 110, r = Math.ceil(R / B);
    const bx = Math.floor(x / B), by = Math.floor(y / B);
    for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const A = hash.get((bx + a) * 4096 + by + b); if (!A) continue;
      for (let t = 0; t < A.length; t += 3) { const d2 = (A[t] - x) ** 2 + (A[t + 1] - y) ** 2; if (d2 < best) { best = d2; bz = A[t + 2]; } if (d2 > R * R) continue; const wt = Math.exp(-d2 / s2); s += wt * A[t + 2]; c += wt; } }
    return c > 1e-6 ? s / c : bz;
  };
  // water surface mesh: 16 ft cells inside the near grid, 32 ft beyond (out to lim), one cell of overlap under each bank —
  // the lidar terrain rising out of the water draws the true shoreline
  const riverGeometry = (lim = 6000) => {
    const vid = new Map(), P = [], UV = [], idx = [];
    // colour by distance to the bank (ft to the nearest dry node): jade over the shallow shelf, deep green mid-channel (linear)
    const CE = [0.27, 0.39, 0.30], CD = [0.07, 0.18, 0.12], CL = [], lin = (c) => Math.pow(c, 2.2);
    const toBank = (x, y) => { const g = inset(NG, x, y) > 0 ? NG : FG, i0 = Math.round((x - g.x0) / g.step), j0 = Math.round((y - g.y0) / g.step), R = g === NG ? 14 : 3; let best = R + 1;
      for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const i = i0 + a, j = j0 + b; if (i < 0 || j < 0 || i >= g.n || j >= g.n) continue; if (!g.W[j * g.n + i]) { const d = Math.hypot(a, b); if (d < best) best = d; } } return best * g.step; };
    const V = (x, y) => { const key = (x + 20000) * 65536 + (y + 20000); let i = vid.get(key); if (i === undefined) { i = P.length / 3; vid.set(key, i); P.push(x, level(x, y) + 0.12, y); UV.push(x, y);
      const t = sm(2, 36, toBank(x, y)); for (let c = 0; c < 3; c++) CL.push(lin(CE[c] + (CD[c] - CE[c]) * t)); } return i; };
    const quad = (x0, y0, s) => { const a = V(x0, y0), b = V(x0 + s, y0), c = V(x0, y0 + s), d = V(x0 + s, y0 + s); idx.push(a, c, b, b, c, d); };
    const grid = (x0, y0, s, nx, ny, wet, keep) => { // wet cells, dilated by one
      const m = new Uint8Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (wet(i, j)) m[j * nx + i] = 1;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let on = m[j * nx + i]; for (let b = -1; b <= 1 && !on; b++) for (let a = -1; a <= 1 && !on; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < nx && jj < ny && m[jj * nx + ii]) on = 1; }
        if (on && keep(x0 + i * s, y0 + j * s)) quad(x0 + i * s, y0 + j * s, s); } };
    const nS = 16, nC = (NG.x1 - NG.x0) / nS, r = nS / NG.step;
    grid(NG.x0, NG.y0, nS, nC, nC, (i, j) => { for (let b = 0; b <= r; b++) for (let a = 0; a <= r; a++) { const k = (j * r + b) * NG.n + i * r + a; if (k < NG.W.length && NG.W[k]) return true; } return false; }, () => true);
    const fS = FG.step, fC = FG.n - 1;
    grid(FG.x0, FG.y0, fS, fC, fC, (i, j) => FG.W[j * FG.n + i] || FG.W[j * FG.n + i + 1] || FG.W[(j + 1) * FG.n + i] || FG.W[(j + 1) * FG.n + i + 1],
      (x, y) => (x >= NG.x1 || x + fS <= NG.x0 || y >= NG.y1 || y + fS <= NG.y0) && Math.max(Math.abs(x), Math.abs(y)) < lim);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(CL, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  };
  // land just above the water (riparian band): [x, y, ft to the water's edge, ft above the water] — near grid 8–44 ft from
  // the edge, far grid (beyond the near square, within lim) one or two cells out; every `every`-th node, jittered by rnd
  const banks = (rnd, lim = 3200, every = 3) => {
    const out = [], jit = (s) => (rnd() - 0.5) * s;
    for (let k = 0; k < NG.W.length; k++) { const d = NG.dist[k]; if (d < 2 || d > 11 || rnd() * every > 1) continue;
      const x = NG.x0 + (k % NG.n) * NG.step + jit(4), y = NG.y0 + ((k / NG.n) | 0) * NG.step + jit(4); out.push([x, y, d * NG.step, NG.raw[k] - NG.lvl[k]]); }
    for (let k = 0; k < FG.W.length; k++) { const d = FG.dist[k]; if (d < 1 || d > 2 || rnd() * every > 2.5) continue;
      const x = FG.x0 + (k % FG.n) * FG.step + jit(24), y = FG.y0 + ((k / FG.n) | 0) * FG.step + jit(24); if (inset(NG, x, y) > 0 || Math.hypot(x, y) > lim) continue; out.push([x, y, d * FG.step - 8, FG.raw[k] - FG.lvl[k]]); }
    return out;
  };
  // where the river lies from a point (the view corridor from the pool terrace), from the water mask: the nearest water and
  // the spread of plan bearings (0 = straight back / −y, + toward +x) of the water within 250 ft beyond it
  const waterView = (ox, oy) => {
    let dmin = 1e9; const W = [];
    for (let k = 0; k < NG.W.length; k++) { if (!NG.W[k]) continue; const x = NG.x0 + (k % NG.n) * NG.step, y = NG.y0 + ((k / NG.n) | 0) * NG.step, d = Math.hypot(x - ox, y - oy); W.push([x, y, d]); if (d < dmin) dmin = d; }
    if (!W.length) return null;
    const bs = W.filter((w) => w[2] < dmin + 250).map(([x, y]) => Math.atan2(x - ox, -(y - oy))); bs.sort((p, q) => p - q);
    const lo = bs[Math.floor(bs.length * 0.05)], hi = bs[Math.floor(bs.length * 0.95)];
    return { dist: dmin, bearing: (lo + hi) / 2, half: (hi - lo) / 2 };
  };
  let nw = 0; for (const v of NG.W) nw += v;
  return { lidarZ, rawZ, wSurvey, water, toWater, slope, roadD, level, riverGeometry, banks, waterView, misfit, meta: L.meta, waterCells: nw, BED,
    nearBox: [NG.x0, NG.y0, NG.x1, NG.y1], farBox: [FG.x0, FG.y0, FG.x1, FG.y1] };
}
