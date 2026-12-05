// Procedural PBR material textures drawn on canvas (no image downloads).
// Every texture is tiled in WORLD FEET: geometry UVs are written in feet and each texture
// declares how many feet one tile covers (tex.userData.ft).
// The surface sets (stone, wood, tile, ...) return { map, normalMap, roughnessMap, aoMap }: a colour map in sRGB and a
// height-derived tangent-space normal map plus a packed AO (R) / roughness (G) map, so mortar joints, board seams,
// grout and tile butts catch the light. `macro()` adds a world-space low-frequency tone variation in the shader so a
// tiled texture does not read as a repeating pattern across a whole facade or lawn.
import * as THREE from "three";

const MOBILE = typeof matchMedia !== "undefined" && (matchMedia("(max-width: 980px)").matches || /iPhone|Android/i.test(navigator.userAgent || ""));
const RES = (n) => (MOBILE ? Math.max(128, n >> 1) : n);

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d", { willReadFrequently: true })]; }
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16); let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.max(0, Math.min(255, Math.round(r * f))); g = Math.max(0, Math.min(255, Math.round(g * f))); b = Math.max(0, Math.min(255, Math.round(b * f)));
  return `rgb(${r},${g},${b})`;
};
const hex3 = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => t * t * (3 - 2 * t);

/* ───────── tileable value-noise fields ───────── */
const FIELDS = new Map();
// fbm value noise on an N×N torus, values ~[0,1]
function field(seed, N = 256, oct = 6, base = 4) {
  const key = `${seed}:${N}:${oct}:${base}`;
  if (FIELDS.has(key)) return FIELDS.get(key);
  const r = rng(seed * 7919 + 13), F = new Float32Array(N * N);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const p = base << o; if (p > N) break;
    const L = new Float32Array(p * p); for (let i = 0; i < L.length; i++) L[i] = r();
    const cs = N / p;
    for (let y = 0; y < N; y++) {
      const fy = y / cs, j = Math.floor(fy), ty = smooth(fy - j), j0 = (j % p) * p, j1 = ((j + 1) % p) * p;
      for (let x = 0; x < N; x++) {
        const fx = x / cs, i = Math.floor(fx), tx = smooth(fx - i), i0 = i % p, i1 = (i + 1) % p;
        const a = L[j0 + i0] + (L[j0 + i1] - L[j0 + i0]) * tx, b = L[j1 + i0] + (L[j1 + i1] - L[j1 + i0]) * tx;
        F[y * N + x] += amp * (a + (b - a) * ty);
      }
    }
    tot += amp; amp *= 0.55;
  }
  let mn = 1e9, mx = -1e9; for (let i = 0; i < F.length; i++) { if (F[i] < mn) mn = F[i]; if (F[i] > mx) mx = F[i]; }
  for (let i = 0; i < F.length; i++) F[i] = (F[i] - mn) / (mx - mn || 1);
  const f = { F, N }; FIELDS.set(key, f); return f;
}
// bilinear, wrapping; u, v in field pixels
function samp(f, u, v) {
  const N = f.N, F = f.F;
  u %= N; if (u < 0) u += N; v %= N; if (v < 0) v += N;
  const i = u | 0, j = v | 0, tx = u - i, ty = v - j, i1 = (i + 1) % N, j1 = (j + 1) % N;
  const a = F[j * N + i] + (F[j * N + i1] - F[j * N + i]) * tx, b = F[j1 * N + i] + (F[j1 * N + i1] - F[j1 * N + i]) * tx;
  return a + (b - a) * ty;
}

/* ───────── texture packaging ───────── */
function tex(c, ft, srgb, aniso = 8) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.userData.ft = ft; t.repeat.set(1 / ft[0], 1 / ft[1]);
  return t;
}
// legacy single-map finish (kept for callers that only want a colour map)
function finish(c, ft, aniso = 8) { return tex(c, ft, true, aniso); }

// height (Float32, w×h, wrapping) → tangent-space normal map canvas. Canvas rows run down = −v.
function normalCanvas(H, w, h, k) {
  const [c, x] = canvas(w, h), img = x.createImageData(w, h), d = img.data;
  for (let r = 0; r < h; r++) {
    const ru = ((r - 1 + h) % h) * w, rd = ((r + 1) % h) * w, rr = r * w;
    for (let q = 0; q < w; q++) {
      const ql = (q - 1 + w) % w, qr = (q + 1) % w;
      let nx = -(H[rr + qr] - H[rr + ql]) * k, ny = (H[rd + q] - H[ru + q]) * k;
      const il = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const o = (rr + q) * 4;
      d[o] = (nx * il * 0.5 + 0.5) * 255; d[o + 1] = (ny * il * 0.5 + 0.5) * 255; d[o + 2] = (il * 0.5 + 0.5) * 255; d[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0); return c;
}
// AO (R) + roughness (G) packed, for aoMap + roughnessMap
function ormCanvas(AO, R, w, h) {
  const [c, x] = canvas(w, h), img = x.createImageData(w, h), d = img.data;
  for (let i = 0, o = 0; i < w * h; i++, o += 4) { d[o] = clamp01(AO[i]) * 255; d[o + 1] = clamp01(R[i]) * 255; d[o + 2] = 0; d[o + 3] = 255; }
  x.putImageData(img, 0, 0); return c;
}
function pack(color, Hgt, AO, R, w, h, ft, nk) {
  const map = tex(color, ft, true), normalMap = tex(normalCanvas(Hgt, w, h, nk), ft, false), orm = tex(ormCanvas(AO, R, w, h), ft, false);
  return { map, normalMap, roughnessMap: orm, aoMap: orm };
}
// read one channel of a canvas as Float32 0..1
function readF(ctx, w, h, ch = 0) { const d = ctx.getImageData(0, 0, w, h).data, F = new Float32Array(w * h); for (let i = 0; i < F.length; i++) F[i] = d[i * 4 + ch] / 255; return F; }
// draw a closed path at the 9 wrap positions so shapes crossing a tile edge continue on the other side
function wrap9(W, H, fn) { for (const dy of [-H, 0, H]) for (const dx of [-W, 0, W]) fn(dx, dy); }

/* ───────── masonry: chopped limestone (mortared) and dry-stacked wall stone ───────── */
// Random ashlar: 3½"–11" courses, 9"–34" stones, some stones running two courses tall, chopped (jittered) edges,
// pillowed faces with chopped facets, recessed mortar. One tile is `ft` feet square.
function masonry({ seed = 7, ft = 10, res = 2048, hres = 1024, courses = [3.5, 5, 5, 7, 7, 9, 11], len = [9, 34], tall = 0.12,
  tones = ["#e2d8c4", "#dcd1bb", "#d5c8ae", "#e8e0cf", "#cfc1a5", "#ddd3c0", "#c9bb9f", "#d9d2c6", "#c4b89f", "#e5dccb"],
  mortar = "#c8bea9", joint = 0.42, gapDark = 0, nk = 3.2, rough = 0.9, layout = null, flush = false, pillow = 1 } = {}) {
  const W = RES(res), HW = RES(hres), rnd = rng(seed);
  // layout in inches on an (ft*12)² torus
  const S = ft * 12, rows = [];
  let y = 0;
  if (!layout) while (y < S - 2.5) { let h = courses[Math.floor(rnd() * courses.length)]; if (S - (y + h) < 3) h = S - y; rows.push([y, h]); y += h; }
  if (!layout && y < S) rows[rows.length - 1][1] += S - y;
  const stones = layout ? layout(S, rnd, tones) : [], taken = rows.map(() => []);
  const occ = (k, a, b) => taken[k].some(([p, q]) => a < q && b > p);
  rows.forEach(([ry, rh], k) => {
    let x0 = rnd() * S, x = 0;
    while (x < S - 0.5) {
      // skip intervals already used by a two-course stone from the row above
      const blk = taken[k].find(([p, q]) => x0 + x >= p - 0.01 && x0 + x < q - 0.01);
      if (blk) { x = blk[1] - x0; continue; }
      let l = len[0] + Math.pow(rnd(), 1.3) * (len[1] - len[0]);
      const nextBlk = taken[k].filter(([p]) => p > x0 + x).sort((a, b) => a[0] - b[0])[0];
      if (nextBlk && x0 + x + l > nextBlk[0] - 4) l = nextBlk[0] - (x0 + x);
      if (x + l > S - 5) l = S - x;
      if (l < 3) { x += l; continue; }
      let h = rh;
      if (k + 1 < rows.length && rnd() < tall && l < 22 && !occ(k + 1, x0 + x, x0 + x + l)) { h = rh + rows[k + 1][1]; taken[k + 1].push([x0 + x, x0 + x + l]); }
      stones.push({ x: x0 + x, y: ry, w: l, h, tone: tones[Math.floor(rnd() * tones.length)], v: 0.9 + rnd() * 0.17, seed: Math.floor(rnd() * 1e9) });
      x += l;
    }
  });
  // stone outline: chopped edges (jitter inward), joints of `joint` inches
  const outline = (s, ppi) => {
    const r2 = rng(s.seed), j = (joint / 2) * ppi, pts = [];
    const x0 = s.x * ppi + j, y0 = s.y * ppi + j, x1 = (s.x + s.w) * ppi - j, y1 = (s.y + s.h) * ppi - j;
    const seg = (ax, ay, bx, by, nx, ny) => {
      const L = Math.hypot(bx - ax, by - ay), n = Math.max(2, Math.round(L / (2.2 * ppi)));
      for (let i = 0; i < n; i++) { const t = i / n, a = r2() * joint * 0.9 * ppi; pts.push([ax + (bx - ax) * t + nx * a, ay + (by - ay) * t + ny * a]); }
    };
    seg(x0, y0, x1, y0, 0, 1); seg(x1, y0, x1, y1, -1, 0); seg(x1, y1, x0, y1, 0, -1); seg(x0, y1, x0, y0, 1, 0);
    return pts;
  };
  const path = (x, pts, dx, dy) => { x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(px + dx, py + dy) : x.moveTo(px + dx, py + dy))); x.closePath(); };
  const facets = (x, s, ppi, dx, dy, colour) => { // chopped planes inside a stone
    const r2 = rng(s.seed ^ 0x5bd1e995), n = 2 + Math.floor(r2() * 4);
    for (let i = 0; i < n; i++) {
      const cx = (s.x + r2() * s.w) * ppi + dx, cy = (s.y + r2() * s.h) * ppi + dy, R = (2 + r2() * Math.min(s.w, s.h) * 0.7) * ppi;
      x.beginPath(); const k = 3 + Math.floor(r2() * 3), a0 = r2() * 6.28;
      for (let q = 0; q < k; q++) { const a = a0 + (q / k) * 6.28 + r2() * 0.6, rr = R * (0.6 + r2() * 0.5); q ? x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.6) : x.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.6); }
      x.closePath();
      const v = r2();
      const ka = colour && flush ? 0.45 : 1;
      x.fillStyle = colour ? (v < 0.5 ? `rgba(70,55,35,${(0.03 + r2() * 0.05) * ka})` : `rgba(255,252,240,${(0.04 + r2() * 0.07) * ka})`) : (v < 0.5 ? `rgba(0,0,0,${0.08 + r2() * 0.1})` : `rgba(255,255,255,${0.08 + r2() * 0.1})`);
      x.fill();
    }
  };
  // colour
  const ppiC = W / S, [cc, cx] = canvas(W, W);
  cx.fillStyle = mortar; cx.fillRect(0, 0, W, W);
  for (const s of stones) {
    const pts = outline(s, ppiC);
    wrap9(W, W, (dx, dy) => {
      const bx = s.x * ppiC + dx, by = s.y * ppiC + dy;
      if (bx > W || by > W || bx + s.w * ppiC < 0 || by + s.h * ppiC < 0) return;
      cx.save(); path(cx, pts, dx, dy); cx.clip();
      cx.fillStyle = shade(s.tone, s.v); cx.fillRect(bx, by, s.w * ppiC, s.h * ppiC);
      // weathering: slightly darker lower edge and a light top arris
      const g = cx.createLinearGradient(0, by, 0, by + s.h * ppiC);
      g.addColorStop(0, "rgba(255,250,238,0.10)"); g.addColorStop(0.25, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(80,62,38,0.10)");
      cx.fillStyle = g; cx.fillRect(bx, by, s.w * ppiC, s.h * ppiC);
      facets(cx, s, ppiC, dx, dy, true);
      cx.restore();
    });
  }
  // height + mask at the normal-map resolution
  const ppiH = HW / S, [hc, hx] = canvas(HW, HW), [mc, mx] = canvas(HW, HW);
  hx.fillStyle = "#000"; hx.fillRect(0, 0, HW, HW); mx.fillStyle = "#000"; mx.fillRect(0, 0, HW, HW);
  for (const s of stones) {
    const pts = outline(s, ppiH);
    wrap9(HW, HW, (dx, dy) => {
      const bx = s.x * ppiH + dx, by = s.y * ppiH + dy;
      if (bx > HW || by > HW || bx + s.w * ppiH < 0 || by + s.h * ppiH < 0) return;
      path(mx, pts, dx, dy); mx.fillStyle = "#fff"; mx.fill();
      hx.save(); path(hx, pts, dx, dy); hx.clip();
      hx.fillStyle = "#9a9a9a"; hx.fillRect(bx, by, s.w * ppiH, s.h * ppiH);
      facets(hx, s, ppiH, dx, dy, false);
      hx.restore();
    });
  }
  // pillow the faces: blur the height so the arrises roll off into the joint
  const [bc, bx2] = canvas(HW, HW); bx2.filter = `blur(${Math.max(1, ppiH * 0.45 * pillow).toFixed(1)}px)`;
  for (const dy of [-HW, 0, HW]) for (const dx of [-HW, 0, HW]) bx2.drawImage(hc, dx, dy);
  const Hb = readF(bx2, HW, HW), Hs = readF(hx, HW, HW), Mk = readF(mx, HW, HW);
  const n1 = field(seed + 1, 256, 6, 4), n2 = field(seed + 2, 256, 6, 8);
  const Hgt = new Float32Array(HW * HW), AO = new Float32Array(HW * HW), Rg = new Float32Array(HW * HW);
  const kf = 256 / HW;
  for (let r = 0; r < HW; r++) for (let q = 0; q < HW; q++) {
    const i = r * HW + q, m = Mk[i];
    const rn = samp(n2, q * kf * 4, r * kf * 4), mid = samp(n1, q * kf * 2, r * kf * 2);
    // flush joint: the mortar is struck off level with the stone faces (only the chopped arrises dip into it)
    const hh = m > 0.5 ? 0.35 + Math.min(Hb[i], Hs[i]) * 0.55 + (rn - 0.5) * 0.22 + (mid - 0.5) * 0.12 : (flush ? 0.4 : 0.08) + (rn - 0.5) * 0.06;
    Hgt[i] = hh;
    AO[i] = m > 0.5 ? (flush ? 0.88 : 0.78) + (flush ? 0.12 : 0.22) * clamp01((Hb[i] - 0.25) * 2.2) : flush ? 0.86 : 0.45 + gapDark * -0.2;
    Rg[i] = m > 0.5 ? 0.86 + (mid - 0.5) * 0.1 + (rn - 0.5) * 0.06 : 0.97;
  }
  // colour detail pass: speckle, mid-scale mottling, joint shading (scaled from the height grid)
  const img = cx.getImageData(0, 0, W, W), d = img.data, n3 = field(seed + 3, 256, 6, 16), kc = 256 / W, kh = HW / W;
  for (let r = 0; r < W; r++) {
    const rh = Math.min(HW - 1, (r * kh) | 0);
    for (let q = 0; q < W; q++) {
      const o = (r * W + q) * 4, ih = rh * HW + Math.min(HW - 1, (q * kh) | 0);
      const sp = samp(n3, q * kc * 8, r * kc * 8), mo = samp(n1, q * kc * 2, r * kc * 2);
      const stone = Mk[ih] > 0.5;
      let f = stone ? 0.9 + (sp - 0.5) * (flush ? 0.1 : 0.16) + (mo - 0.5) * (flush ? 0.08 : 0.14) : (flush ? 0.9 : 0.97) + (sp - 0.5) * 0.12;
      if (stone) f *= (flush ? 0.93 : 0.86) + (flush ? 0.07 : 0.14) * clamp01((Hb[ih] - 0.2) * 2.5); // edges roll into shadow
      else f *= flush ? 0.985 : 0.92 - gapDark;
      d[o] = d[o] * f; d[o + 1] = d[o + 1] * f; d[o + 2] = d[o + 2] * f * (stone ? 0.985 : 1);
      if (stone && sp > (flush ? 0.9 : 0.82)) { d[o] *= 0.86; d[o + 1] *= 0.86; d[o + 2] *= 0.84; } // pits
    }
  }
  cx.putImageData(img, 0, 0);
  for (let i = 0; i < Rg.length; i++) Rg[i] *= rough / 0.9;
  return pack(cc, Hgt, AO, Rg, HW, HW, [ft, ft], nk);
}

// Owner's final selection (Selections p1-2, mock-up approved 6/15/26): WHITE LIMESTONE, 2/4/6 coursing "with the 2s
// creating a straight line every 3 rows", mortar to match the stone, flush joint, the smallest joint possible.
// Layout: a continuous 2" course every 12"; between two of them a 10" band of 4" and 6" courses whose order flips
// from stone group to stone group (4 over 6 next to 6 over 4), so only the 2" lines run straight across the wall.
function layout246(S, rnd, tones) {
  const fill = (minL, maxL, even = false) => { // lengths summing to S
    const ls = []; let x = 0;
    while (x < S) { let l = minL + Math.pow(rnd(), 1.15) * (maxL - minL); if (S - (x + l) < minL) l = S - x; ls.push(l); x += l; }
    if (even && ls.length % 2) { const a = ls.pop(); ls[ls.length - 1] += a; }
    return ls;
  };
  const out = [], put = (x, y, w, h) => out.push({ x, y, w, h, tone: tones[Math.floor(rnd() * tones.length)], v: 0.95 + rnd() * 0.09, seed: Math.floor(rnd() * 1e9) });
  for (let y = 0; y < S - 0.01; y += 12) {
    let x = rnd() * S; for (const l of fill(14, 38)) { put(x, y, l, 2); x += l; } // the 2" line
    let sx = rnd() * S, flip = rnd() < 0.5;
    for (const sl of fill(18, 54, true)) { // groups: 4 over 6, then 6 over 4, ...
      const hs = flip ? [6, 4] : [4, 6]; flip = !flip;
      let yy = y + 2;
      for (const h of hs) { let xx = sx; const ls = []; let a = 0; while (a < sl) { let l = 9 + rnd() * 22; if (sl - (a + l) < 8) l = sl - a; ls.push(l); a += l; } for (const l of ls) { put(xx, yy, l, h); xx += l; } yy += h; }
      sx += sl;
    }
  }
  return out;
}
export function stoneSet() {
  return masonry({ seed: 7, ft: 10, layout: layout246, flush: true, joint: 0.3, pillow: 0.7, nk: 2.6, rough: 0.92,
    tones: ["#ece6da", "#e7e0d0", "#f0ebe1", "#e2dac8", "#eae3d4", "#ded5c2", "#f2eee6", "#e5ddcc", "#e9e4da", "#dcd4c4"], mortar: "#e3dccd" });
}
// Dry-stacked limestone blocks for site retaining walls: larger flat-bedded blocks, dark open joints, more tone range.
export function wallStoneSet() {
  return masonry({ seed: 23, ft: 12, res: 1024, hres: 512, courses: [6, 8, 8, 10, 12, 14], len: [16, 42], tall: 0.06, joint: 0.8, mortar: "#5d5649", gapDark: 0.25,
    tones: ["#d8ccb2", "#cbbd9f", "#c2b293", "#ddd2bc", "#b9a888", "#d1c4a8", "#c6b89d", "#a99a7f"], nk: 3.6, rough: 0.95 });
}
export function stone() { return stoneSet().map; }

/* ───────── wood ───────── */
// Planks: each board has its own tone, figure (rift / flat-sawn cathedral) and grain phase; ends staggered at least 8"
// between neighbouring rows; eased edges in the normal map. Boards run along u (plan x / along the wall).
// board, len in inches/feet; tile = rows*board inches across by `run` feet along.
function plankSet({ base = "#c8a77c", board = 7.5, rows = 12, run = 16, len = [2, 8], seed = 9, res = 2048, nk = 2.4,
  vary = 0.08, grain = 0.22, rift = 0.45, knots = 0.02, gloss = 0.42, bevel = 1, warm = 0, vertical = false } = {}) {
  const across = (rows * board) / 12; // ft
  const ppf = RES(res) / run, W = Math.round(run * ppf), H = Math.round(across * ppf), bw = H / rows, rnd = rng(seed);
  const [cr, cg, cb] = hex3(base);
  // layout
  const B = []; let prevEnds = [];
  for (let r = 0; r < rows; r++) {
    let tries = 0, ends;
    do {
      ends = []; let x = 0; const off = rnd() * run;
      const ls = []; while (x < run) { let l = len[0] + rnd() * (len[1] - len[0]); if (run - (x + l) < len[0] * 0.6) l = run - x; ls.push(l); x += l; }
      x = off; for (const l of ls) { ends.push(x % run); x += l; }
      tries++;
    } while (tries < 30 && ends.some((e) => prevEnds.some((p) => { const dd = Math.abs(e - p); return Math.min(dd, run - dd) < 0.67; })));
    let x = ends[0]; const ls2 = [];
    const sorted = ends.slice(); // ends[0] is the row offset; walk the lengths again from it
    for (let k = 0; k < sorted.length; k++) { const nx = k + 1 < sorted.length ? sorted[k + 1] : sorted[0] + run; let l = nx - sorted[k]; if (l <= 0) l += run; ls2.push([sorted[k], l]); }
    for (const [x0, l] of ls2) {
      const rf = rnd() < rift, side = rnd() < 0.5 ? -1 : 1;
      B.push({ r, x0, l, tone: 1 + (rnd() - 0.5) * 2 * vary, hue: (rnd() - 0.5) * 0.05 + warm, rift: rf, ph: rnd() * 100, knot: rnd() < knots ? [rnd(), rnd()] : null,
        tp: rf ? bw * (0.5 + side * (2.5 + rnd() * 4)) : bw * (0.2 + rnd() * 0.6), dep: rf ? bw * rnd() * 0.5 : bw * (0.15 + rnd() * 0.6),
        inc: (rnd() - 0.5) * (rf ? 0.01 : 0.05), s0: rnd() * l * ppf, sp: bw * (rf ? 0.045 + rnd() * 0.03 : 0.06 + rnd() * 0.05) });
    }
    void x;
    prevEnds = ends;
  }
  // per-row lookup of the board covering x
  const rowsB = Array.from({ length: rows }, (_, r) => B.filter((b) => b.r === r));
  const boardAt = (r, xft) => { for (const b of rowsB[r]) { let dx = xft - b.x0; dx = ((dx % run) + run) % run; if (dx < b.l) return [b, dx]; } return [rowsB[r][0], 0]; };
  const n1 = field(seed + 11, 256, 6, 4), n2 = field(seed + 12, 256, 5, 8), n3 = field(seed + 13, 256, 4, 32);
  const [c, x] = canvas(W, H), img = x.createImageData(W, H), d = img.data;
  const Hgt = new Float32Array(W * H), AO = new Float32Array(W * H), Rg = new Float32Array(W * H);
  const ku = 256 / W, kv = 256 / H, edge = Math.max(1.2, ppf * 0.06) * bevel; // ~3/4" eased edge falloff
  for (let r = 0; r < H; r++) {
    const row = Math.min(rows - 1, Math.floor(r / bw)), t = r - row * bw; // across-board px
    const eAcross = Math.min(t, bw - 1 - t);
    for (let q = 0; q < W; q++) {
      const xft = q / ppf, [b, dx] = boardAt(row, xft), s = dx * ppf; // along-board px
      const eEnd = Math.min(s, b.l * ppf - s);
      // growth rings: concentric about the log's pith, which runs (slightly inclined) beside or under the board.
      // Rift boards: pith far to one side -> near-parallel lines; flat-sawn: pith under the board -> cathedral arches.
      const wob = (samp(n1, q * ku * 0.35 + b.ph * 7, r * kv * 0.15 + b.ph) - 0.5) * 2.2 + (samp(n2, q * ku * 1.2 + b.ph, r * kv * 0.5) - 0.5) * 0.5;
      const dep = b.dep + (s - b.s0) * b.inc, dt = t - b.tp;
      const phase = Math.sqrt(dt * dt + dep * dep) / b.sp + wob + b.ph;
      const fr = phase - Math.floor(phase);
      const late = smooth(clamp01((fr - 0.5) / 0.28)) * (1 - smooth(clamp01((fr - 0.86) / 0.14))); // latewood band
      const pore = samp(n3, q * ku * 0.25 + b.ph * 3, r * kv * 22 + b.ph * 5); // open pores streak along the board
      const fine = samp(n3, q * ku * 2 + b.ph * 3, r * kv * 8);
      const mott = samp(n1, q * ku * 0.7 + b.ph * 13, r * kv * 0.7);
      let f = b.tone * (1 - grain * late) * (0.95 + (mott - 0.5) * 0.1) * (1 - Math.max(0, pore - 0.62) * 0.35) * (0.985 + (fine - 0.5) * 0.04);
      if (b.rift && pore < 0.25 && late < 0.3) f *= 1.03; // medullary ray fleck
      let k = b.knot ? Math.hypot((s / (b.l * ppf) - b.knot[0]) * b.l * ppf * 0.6, (t / bw - b.knot[1]) * bw * 2.2) : 1e9;
      const kn = k < bw * 0.35 ? (1 - k / (bw * 0.35)) : 0;
      f *= 1 - kn * 0.45;
      const ea = Math.min(eAcross, eEnd);
      const bev = ea < edge ? ea / edge : 1;
      f *= 0.8 + 0.2 * Math.sqrt(bev);
      const o = (r * W + q) * 4;
      d[o] = Math.min(255, cr * f * (1 + b.hue)); d[o + 1] = Math.min(255, cg * f); d[o + 2] = Math.min(255, cb * f * (1 - b.hue * 1.5)); d[o + 3] = 255;
      const i = r * W + q;
      Hgt[i] = 0.6 * Math.sqrt(bev) - late * 0.05 + (fine - 0.5) * 0.04 - kn * 0.05;
      AO[i] = 0.72 + 0.28 * bev;
      Rg[i] = gloss + late * 0.07 + (1 - bev) * 0.25 + (mott - 0.5) * 0.06;
    }
  }
  x.putImageData(img, 0, 0);
  let set = pack(c, Hgt, AO, Rg, W, H, [run, across], nk);
  if (vertical) set = rotateSet(set);
  return set;
}
// rotate a set's canvases 90° (boards running along v instead of u)
function rotateSet(set) {
  const out = {};
  const done = new Map();
  for (const [k, t] of Object.entries(set)) {
    if (done.has(t)) { out[k] = done.get(t); continue; }
    const src = t.image, [c, x] = canvas(src.height, src.width);
    x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(src, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0); // leave the context unrotated for later drawing (sidingSet grooves)
    let img = c;
    if (k === "normalMap") { // rotate the vectors too: (nx, ny) → (−ny, nx)... in canvas terms swap channels
      const id = x.getImageData(0, 0, c.width, c.height), d = id.data;
      for (let i = 0; i < d.length; i += 4) { const nx = d[i], ny = d[i + 1]; d[i] = 255 - ny; d[i + 1] = 255 - nx; }
      x.setTransform(1, 0, 0, 1, 0, 0); x.putImageData(id, 0, 0); img = c;
    }
    const ft = t.userData.ft, nt = tex(img, [ft[1], ft[0]], t.colorSpace === THREE.SRGBColorSpace);
    done.set(t, nt); out[k] = nt;
  }
  return out;
}

// Wide-plank white oak floor: 7½" boards, 2'–8' random lengths, natural matte-satin finish.
export function oakFloorSet() { return plankSet({ base: "#bf9e77", board: 7.5, rows: 12, run: 16, len: [2.5, 8], seed: 9, vary: 0.075, grain: 0.2, rift: 0.4, knots: 0.03, gloss: 0.4 }); }
// Tongue & groove ceiling boards (warm, 5½" face) and wood soffits.
export function tgCeilSet(seed = 6, base = "#b88a5c") { return plankSet({ base, board: 5.5, rows: 16, run: 12, len: [6, 12], seed, vary: 0.09, grain: 0.25, rift: 0.25, knots: 0.06, gloss: 0.55, res: 1536, nk: 2.6 }); }
// Hand-hewn / wire-brushed timber for exposed beams.
export function timberSet() { return plankSet({ base: "#8a6442", board: 12, rows: 6, run: 16, len: [16, 16], seed: 13, vary: 0.06, grain: 0.32, rift: 0.0, knots: 0.15, gloss: 0.7, res: 1024, nk: 4, bevel: 0.5 }); }
// Rift-sawn white oak veneer for cabinetry: tight straight vertical grain, veneer leaves 5"–7" (grain along v).
export function riftOakSet(base = "#c7a77f", seed = 41) { return plankSet({ base, board: 8, rows: 6, run: 4, len: [4, 4], seed, vary: 0.012, grain: 0.08, rift: 1, knots: 0, gloss: 0.5, res: 1024, nk: 0.6, bevel: 0.0, vertical: true }); }
// Exterior wood door: vertical planks.
export function doorWoodSet() { return plankSet({ base: "#9c7049", board: 6, rows: 8, run: 8, len: [8, 8], seed: 17, vary: 0.06, grain: 0.25, rift: 0.6, knots: 0.02, gloss: 0.5, res: 1024, nk: 1.6, vertical: true }); }
// Vertical wood siding, CMG CRESTMOOR (owner's final selection, mock-up approved 6/15/26): factory-finished
// tongue-and-groove boards, ~5¼" face with a tight V reveal, long lengths (few butt joints), an even mid-brown stain
// where the grain reads but the boards do not jump in tone.
export function sidingSet() {
  const N = 12, s = plankSet({ base: "#8f705a", board: 5.5, rows: N, run: 12, len: [8, 12], seed: 11, vary: 0.045, grain: 0.18, rift: 0.6, knots: 0.015, gloss: 0.6, res: 1536, nk: 2.8, bevel: 0.7, vertical: true });
  // the V reveal between boards: a narrow dark line in the colour map
  const img = s.map.image, x = img.getContext("2d"), bw = img.width / N;
  for (let k = 0; k < N; k++) { x.fillStyle = "rgba(28,18,10,0.7)"; x.fillRect(Math.round(k * bw) - 1.5, 0, 3, img.height); }
  s.map.needsUpdate = true;
  return s;
}

// legacy API (single colour map)
export function planks({ base = "#c6a77f", board = 7, len = 6, seed = 9, ft = [6, 6] } = {}) {
  return plankSet({ base, board, rows: Math.max(4, Math.round((ft[1] * 12) / board)), run: ft[0], len: [len * 0.5, len * 1.5], seed, res: 1024 }).map;
}
export function siding() { return sidingSet().map; }

/* ───────── stone & tile surfaces ───────── */
// Quartzite-look slab: warm white with soft grey veining (fbm-warped vein lines) and faint crystalline sparkle.
export function quartziteSet(seed = 61, ft = 8) {
  const W = RES(1024), rnd = rng(seed), n1 = field(seed, 256, 6, 4), n2 = field(seed + 1, 256, 6, 8), k = 256 / W;
  const [c, x] = canvas(W, W), img = x.createImageData(W, W), d = img.data;
  const Hgt = new Float32Array(W * W), AO = new Float32Array(W * W).fill(1), Rg = new Float32Array(W * W);
  const a1 = rnd() * 3, a2 = rnd() * 3;
  for (let r = 0; r < W; r++) for (let q = 0; q < W; q++) {
    const w1 = samp(n1, q * k, r * k), w2 = samp(n2, q * k * 2, r * k * 2);
    // two vein families running diagonally, warped by the fbm (periodic in the tile: integer cycles)
    const p1 = (q / W) * 3 + (r / W) * 2 + w1 * 2.6 + a1, p2 = (q / W) * -2 + (r / W) * 5 + w2 * 1.8 + a2;
    const v1 = Math.pow(1 - Math.abs(Math.sin(p1 * Math.PI)), 26), v2 = Math.pow(1 - Math.abs(Math.sin(p2 * Math.PI)), 60);
    const cloud = samp(n2, q * k * 0.5 + 40, r * k * 0.5);
    const g = 238 - cloud * 14 - v1 * 70 - v2 * 38, warm = 3 - v1 * 4;
    const o = (r * W + q) * 4; d[o] = g + warm; d[o + 1] = g + warm * 0.4; d[o + 2] = g - 2; d[o + 3] = 255;
    const i = r * W + q; Hgt[i] = w2 * 0.02; Rg[i] = 0.16 + v1 * 0.06 + cloud * 0.05;
  }
  x.putImageData(img, 0, 0);
  return pack(c, Hgt, AO, Rg, W, W, [ft, ft], 1);
}
// Porcelain / limestone-look floor tile: 24"×24" with 3/16" grout, per-tile tone and soft cloud.
export function floorTileSet({ size = 24, ft = 8, base = "#ddd6c9", grout = "#a9a193", seed = 21, gloss = 0.42 } = {}) {
  const W = RES(1024), ppi = W / (ft * 12), n = Math.round((ft * 12) / size), sz = W / n, rnd = rng(seed);
  const n1 = field(seed, 256, 6, 4), n2 = field(seed + 1, 256, 5, 16), k = 256 / W, gw = Math.max(1.5, ppi * 0.19);
  const tones = Array.from({ length: n * n }, () => [0.95 + rnd() * 0.08, rnd() * 100, rnd() * 100]);
  const [br, bg, bb] = hex3(base), [gr, gg, gb] = hex3(grout);
  const [c, x] = canvas(W, W), img = x.createImageData(W, W), d = img.data;
  const Hgt = new Float32Array(W * W), AO = new Float32Array(W * W), Rg = new Float32Array(W * W);
  for (let r = 0; r < W; r++) for (let q = 0; q < W; q++) {
    const ti = Math.floor(q / sz), tj = Math.floor(r / sz), lq = q - ti * sz, lr = r - tj * sz;
    const e = Math.min(lq, lr, sz - 1 - lq, sz - 1 - lr), [tf, ox, oy] = tones[tj * n + ti];
    const o = (r * W + q) * 4, i = r * W + q;
    if (e < gw / 2) { const g = 0.92 + samp(n2, q * k * 4, r * k * 4) * 0.12; d[o] = gr * g; d[o + 1] = gg * g; d[o + 2] = gb * g; Hgt[i] = 0; AO[i] = 0.6; Rg[i] = 0.9; }
    else {
      const cl = samp(n1, q * k + ox, r * k + oy), sp = samp(n2, q * k * 2 + ox, r * k * 2 + oy);
      const f = tf * (0.95 + (cl - 0.5) * 0.12 + (sp - 0.5) * 0.05), ee = clamp01((e - gw / 2) / (ppi * 0.12));
      d[o] = br * f; d[o + 1] = bg * f; d[o + 2] = bb * f; Hgt[i] = 0.5 * Math.sqrt(ee); AO[i] = 0.85 + 0.15 * ee; Rg[i] = gloss + (cl - 0.5) * 0.08;
    }
    d[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return pack(c, Hgt, AO, Rg, W, W, [ft, ft], 3);
}
export function floorTile() { return floorTileSet().map; }

// Sawn limestone paving: random rectangular (12/18/24/36" modules) with ⅜" sand joints.
export function paverSet(seed = 71) {
  const ft = 12, W = RES(1024), ppi = W / (ft * 12), rnd = rng(seed), cells = 12 * ft / 6; // 6" grid
  const id = new Int32Array(cells * cells).fill(-1), units = [];
  const sizes = [[4, 2], [4, 4], [6, 4], [3, 2], [2, 2], [6, 3], [3, 3], [4, 3]];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    if (id[j * cells + i] >= 0) continue;
    let placed = false;
    for (let t = 0; t < 12 && !placed; t++) {
      let [a, b] = sizes[Math.floor(rnd() * sizes.length)]; if (rnd() < 0.5) [a, b] = [b, a];
      let ok = true; for (let y = 0; y < b && ok; y++) for (let xx = 0; xx < a && ok; xx++) if (id[((j + y) % cells) * cells + ((i + xx) % cells)] >= 0) ok = false;
      if (!ok) continue;
      for (let y = 0; y < b; y++) for (let xx = 0; xx < a; xx++) id[((j + y) % cells) * cells + ((i + xx) % cells)] = units.length;
      units.push({ i, j, a, b, f: 0.9 + rnd() * 0.16, ox: rnd() * 100 }); placed = true;
    }
    if (!placed) { id[j * cells + i] = units.length; units.push({ i, j, a: 1, b: 1, f: 0.9 + rnd() * 0.16, ox: rnd() * 100 }); }
  }
  const n1 = field(seed, 256, 6, 4), n2 = field(seed + 1, 256, 5, 16), k = 256 / W, cpx = W / cells, gw = Math.max(1.5, ppi * 0.38);
  const [c, x] = canvas(W, W), img = x.createImageData(W, W), d = img.data;
  const Hgt = new Float32Array(W * W), AO = new Float32Array(W * W), Rg = new Float32Array(W * W);
  const base = hex3("#d8ccb3");
  for (let r = 0; r < W; r++) for (let q = 0; q < W; q++) {
    const ci = Math.floor(q / cpx), cj = Math.floor(r / cpx), u = units[id[cj * cells + ci]];
    // distance to the unit's edge (wrapping)
    const lx = ((q - u.i * cpx) % W + W) % W, ly = ((r - u.j * cpx) % W + W) % W;
    const e = Math.min(lx, ly, u.a * cpx - 1 - lx, u.b * cpx - 1 - ly);
    const o = (r * W + q) * 4, i = r * W + q;
    if (e < gw / 2) { const g = 0.62 + samp(n2, q * k * 4, r * k * 4) * 0.1; d[o] = base[0] * g; d[o + 1] = base[1] * g; d[o + 2] = base[2] * g * 0.95; Hgt[i] = 0; AO[i] = 0.55; Rg[i] = 0.95; }
    else {
      const cl = samp(n1, q * k + u.ox, r * k), sp = samp(n2, q * k * 3 + u.ox, r * k * 3), f = u.f * (0.94 + (cl - 0.5) * 0.14 + (sp - 0.5) * 0.08);
      d[o] = base[0] * f; d[o + 1] = base[1] * f; d[o + 2] = base[2] * f; const ee = clamp01((e - gw / 2) / (ppi * 0.3)); Hgt[i] = 0.5 * Math.sqrt(ee) + (sp - 0.5) * 0.05; AO[i] = 0.8 + 0.2 * ee; Rg[i] = 0.82 + (sp - 0.5) * 0.1;
    }
    d[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return pack(c, Hgt, AO, Rg, W, W, [ft, ft], 2.5);
}

// Concrete: trowelled / broom finish, cloudy tone, saw-cut control joints.
export function concreteSet({ base = "#c4c1ba", ft = 10, seed = 31, joints = true, broom = false } = {}) {
  const W = RES(1024), n1 = field(seed, 256, 6, 4), n2 = field(seed + 1, 256, 6, 16), n3 = field(seed + 2, 256, 4, 64), k = 256 / W;
  const [br, bg, bb] = hex3(base), [c, x] = canvas(W, W), img = x.createImageData(W, W), d = img.data;
  const Hgt = new Float32Array(W * W), AO = new Float32Array(W * W), Rg = new Float32Array(W * W), jw = Math.max(1.5, W / (ft * 12) * 0.25);
  for (let r = 0; r < W; r++) for (let q = 0; q < W; q++) {
    const cl = samp(n1, q * k, r * k), sp = samp(n2, q * k * 2, r * k * 2), gr = samp(n3, q * k * 4, r * k * (broom ? 0.6 : 4));
    let f = 0.93 + (cl - 0.5) * 0.16 + (sp - 0.5) * 0.06 + (gr - 0.5) * 0.05;
    const jt = joints && (q < jw || r < jw);
    if (jt) f *= 0.55;
    const o = (r * W + q) * 4, i = r * W + q;
    d[o] = br * f; d[o + 1] = bg * f; d[o + 2] = bb * f; d[o + 3] = 255;
    Hgt[i] = jt ? 0 : 0.5 + (gr - 0.5) * (broom ? 0.12 : 0.04) + (sp - 0.5) * 0.03; AO[i] = jt ? 0.6 : 1; Rg[i] = 0.78 + (cl - 0.5) * 0.2;
  }
  x.putImageData(img, 0, 0);
  return pack(c, Hgt, AO, Rg, W, W, [ft, ft], 2);
}
export function concrete(base = "#c4c1ba", ft = [10, 10], seed = 31, joints = true) { return concreteSet({ base, ft: ft[0], seed, joints }).map; }

/* ───────── garage ───────── */
// Satin-etched ("frosted") tempered glass for the CHI 3297 full-view door: a milky, even light gray with a very fine
// etch grain and faint cloudiness; it diffuses, so nothing behind it reads.
export function frostSet() {
  const W = RES(256), n1 = field(91, 256, 5, 4), n2 = field(92, 256, 4, 64), k = 256 / W;
  const [c, x] = canvas(W, W), img = x.createImageData(W, W), d = img.data;
  const Hgt = new Float32Array(W * W), AO = new Float32Array(W * W), Rg = new Float32Array(W * W);
  for (let r = 0; r < W; r++) for (let q = 0; q < W; q++) {
    const a = samp(n1, q * k, r * k), g = samp(n2, q * k, r * k), o = (r * W + q) * 4, i = r * W + q, f = 0.96 + (a - 0.5) * 0.06 + (g - 0.5) * 0.05;
    d[o] = 196 * f; d[o + 1] = 202 * f; d[o + 2] = 204 * f; d[o + 3] = 255;
    Hgt[i] = g * 0.25; AO[i] = 1; Rg[i] = 0.32 + (g - 0.5) * 0.08;
  }
  x.putImageData(img, 0, 0);
  return pack(c, Hgt, AO, Rg, W, W, [3, 3], 0.6);
}
// Garage floor "WHITE GRANITE" (Selections p1). Read as a broadcast-flake epoxy / polyaspartic system in a white-granite
// blend (white, light gray, charcoal and black chips over a white base coat) under a satin clear coat; the selection
// names only the colour, so the system is an interpretation.
export function flakeFloorSet() {
  const ft = 3, W = RES(1024), ppi = W / (ft * 12), rnd = rng(77);
  const [c, x] = canvas(W, W);
  x.fillStyle = "#e9e8e4"; x.fillRect(0, 0, W, W);
  const cols = ["#f6f6f3", "#f6f6f3", "#ecebe7", "#d9d8d4", "#c4c3bf", "#a9a8a4", "#8a8986", "#5c5b59", "#2e2e2d", "#1c1c1c", "#d8d2c6"];
  const wt = [9, 9, 9, 8, 7, 5, 4, 3, 3, 2, 2], tot = wt.reduce((a, b) => a + b, 0);
  const pickC = () => { let t = rnd() * tot; for (let i = 0; i < cols.length; i++) { t -= wt[i]; if (t <= 0) return cols[i]; } return cols[0]; };
  const n = Math.round(W * W / (ppi * ppi) * 9); // ~9 chips per square inch (full broadcast)
  for (let i = 0; i < n; i++) {
    const cx = rnd() * W, cy = rnd() * W, R = (0.06 + Math.pow(rnd(), 2) * 0.16) * ppi, k = 4 + Math.floor(rnd() * 3), a0 = rnd() * 6.28;
    x.fillStyle = pickC();
    wrap9(W, W, (dx, dy) => {
      if (cx + dx < -R || cx + dx > W + R || cy + dy < -R || cy + dy > W + R) return;
      x.beginPath(); for (let j = 0; j < k; j++) { const a = a0 + (j / k) * 6.28 + rnd() * 0.5, rr = R * (0.55 + rnd() * 0.6); j ? x.lineTo(cx + dx + Math.cos(a) * rr, cy + dy + Math.sin(a) * rr) : x.moveTo(cx + dx + Math.cos(a) * rr, cy + dy + Math.sin(a) * rr); } x.closePath(); x.fill();
    });
  }
  const HW = RES(256), n1 = field(93, 256, 5, 4), Hgt = new Float32Array(HW * HW), AO = new Float32Array(HW * HW), Rg = new Float32Array(HW * HW);
  for (let i = 0; i < Hgt.length; i++) { const v = samp(n1, (i % HW) * 256 / HW, Math.floor(i / HW) * 256 / HW); Hgt[i] = v * 0.08; AO[i] = 1; Rg[i] = 0.3 + (v - 0.5) * 0.1; }
  return pack(c, Hgt, AO, Rg, HW, HW, [ft, ft], 0.5);
}

/* ───────── roofing ───────── */
// Eagle Roofing BEL AIR (flat concrete tile), colour 4591 DARK GRAY RANGE (owner's final selection, Selections p1-2):
// ~16½" × 13" tiles laid at ~13" exposure, ~12⅓" cover width, broken bond (half-lap stagger, as drawn on sheet 7).
// "Range" = a factory blend: every tile its own charcoal / slate / mid-gray tone, a fine sand-cast surface, a ¾"-1"
// thick square butt that throws a crisp shadow line on the course below, and hairline side laps.
export function roofTileSet() {
  const ftX = 12.33 * 6 / 12, ftY = 13 * 6 / 12; // 6 tiles across × 6 courses per texture tile
  const W = RES(1024), H = Math.round(W * ftY / ftX), ppi = W / (ftX * 12), ch = H / 6, tw = W / 6, rnd = rng(5);
  const n1 = field(5, 256, 6, 4), n2 = field(6, 256, 5, 32), n3 = field(8, 256, 4, 64), ku = 256 / W, kv = 256 / H;
  // blend of the range: charcoal, dark slate, mid gray, a few lighter "flash" pieces
  const blend = [[62, 64, 67], [57, 59, 62], [70, 72, 74], [66, 67, 69], [54, 56, 59], [76, 77, 79], [60, 61, 63], [68, 68, 69]];
  const tl = Array.from({ length: 6 * 7 }, () => { const c = blend[Math.floor(rnd() * blend.length)], f = 0.96 + rnd() * 0.08, w = (rnd() - 0.5) * 3; return [c[0] * f + w, c[1] * f + w * 0.5, c[2] * f]; });
  const [c, x] = canvas(W, H), img = x.createImageData(W, H), d = img.data;
  const Hgt = new Float32Array(W * H), AO = new Float32Array(W * H), Rg = new Float32Array(W * H);
  const butt = 0.9 * ppi, shadow = 1.3 * ppi, lap = Math.max(1, 0.12 * ppi);
  for (let r = 0; r < H; r++) {
    const row = Math.floor(r / ch), lr = r - row * ch; // canvas top = up-slope (v grows uphill): lr = 0 just under the butt of the course above
    for (let q = 0; q < W; q++) {
      const off = (row % 2) * tw / 2, qq = (q + off) % W, tq = Math.floor(qq / tw), lq = qq - tq * tw, col = tl[row * 7 + tq];
      const sand = samp(n3, q * ku, r * kv), cl = samp(n1, q * ku, r * kv), sp = samp(n2, q * ku, r * kv);
      const sideLap = Math.min(lq, tw - lq) < lap; // hairline joint between tiles in a course
      const inButt = lr > ch - butt; // the thick leading edge at the down-slope end: a lighter face
      const inShadow = lr < shadow; // shadow the course above throws on this one
      let f = 0.93 + (sand - 0.5) * 0.16 + (cl - 0.5) * 0.08 + (sp > 0.8 ? -0.05 : 0);
      if (inButt) f *= 1.1; else if (inShadow) f *= 0.42 + 0.58 * Math.pow(lr / shadow, 0.7);
      if (sideLap) f *= 0.45;
      const o = (r * W + q) * 4, i = r * W + q;
      d[o] = col[0] * f; d[o + 1] = col[1] * f; d[o + 2] = col[2] * f; d[o + 3] = 255;
      const slope = lr / ch;
      Hgt[i] = 0.15 + 0.7 * slope + (sideLap ? -0.12 : 0) + (sand - 0.5) * 0.02; // each tile rides up onto the head of the one below: thickest at its butt
      AO[i] = inShadow ? 0.6 + 0.4 * (lr / shadow) : sideLap ? 0.6 : 1;
      Rg[i] = 0.78 + (sand - 0.5) * 0.14;
    }
  }
  x.putImageData(img, 0, 0);
  return pack(c, Hgt, AO, Rg, W, H, [ftX, ftY], 3);
}
export function tile() { return roofTileSet().map; }
// Standing-seam metal, United DARK BRONZE, 16" pans with 1" seams and faint oil-canning.
export function metalSet() {
  const ft = 8, W = RES(512), ppi = W / (ft * 12), pw = 16 * ppi, n1 = field(3, 256, 6, 4), k = 256 / W;
  const [c, x] = canvas(W, W), img = x.createImageData(W, W), d = img.data;
  const Hgt = new Float32Array(W * W), AO = new Float32Array(W * W), Rg = new Float32Array(W * W);
  for (let r = 0; r < W; r++) for (let q = 0; q < W; q++) {
    const lq = q % pw, ds = Math.min(lq, pw - lq), seam = ds < ppi * 0.6, cl = samp(n1, q * k * 0.5, r * k * 2);
    const f = (seam ? 1.25 : 1) * (0.94 + (cl - 0.5) * 0.12), o = (r * W + q) * 4, i = r * W + q;
    d[o] = 64 * f; d[o + 1] = 54 * f; d[o + 2] = 44 * f; d[o + 3] = 255; // United Metal DARK BRONZE (Selections p1-2)
    Hgt[i] = seam ? 1 - ds / (ppi * 0.6) * 0.5 : 0.2 + (cl - 0.5) * 0.04; AO[i] = seam ? 1 : 0.92 + 0.08 * Math.min(1, ds / (ppi * 2)); Rg[i] = 0.42 + (cl - 0.5) * 0.12;
  }
  x.putImageData(img, 0, 0);
  return pack(c, Hgt, AO, Rg, W, W, [ft, ft], 5);
}
export function metal() { return metalSet().map; }

/* ───────── site ───────── */
// Grass: a fine, structure-free blade tile (no patches at tile scale, so its 16' repeat never shows); the patchwork,
// mowing stripes and colour of field / lawn / turf come from groundShader() in world space.
export function grassSet({ seed = 41, base = "#5f7a3d", ft = 16 } = {}) {
  const W = RES(1024), n2 = field(seed + 1, 256, 3, 64), n3 = field(seed + 2, 256, 2, 128), k = 256 / W, rnd = rng(seed + 9);
  const [br, bg, bb] = hex3(base), [c, x] = canvas(W, W), img = x.createImageData(W, W), d = img.data;
  const Hgt = new Float32Array(W * W), AO = new Float32Array(W * W), Rg = new Float32Array(W * W);
  for (let r = 0; r < W; r++) for (let q = 0; q < W; q++) {
    const m = samp(n2, q * k * 2, r * k * 2), b = samp(n3, q * k * 4, r * k * 4), b2 = samp(n3, q * k * 4 + 61, r * k * 4 + 17), sp = rnd();
    const f = 0.9 + (m - 0.5) * 0.12 + (b - 0.5) * 0.3 + (sp - 0.5) * 0.12;
    const o = (r * W + q) * 4, i = r * W + q, y = (b2 - 0.5) * 0.18; // some blades yellower, some bluer
    d[o] = br * f * (1 + y); d[o + 1] = bg * f; d[o + 2] = bb * f * (1 - y); d[o + 3] = 255;
    Hgt[i] = b * 0.6 + m * 0.2; AO[i] = 0.75 + 0.25 * b; Rg[i] = 0.92;
  }
  x.putImageData(img, 0, 0);
  return pack(c, Hgt, AO, Rg, W, W, [ft, ft], 1.8);
}
// World-space ground shading for grass surfaces. The tile only carries blade detail (sampled twice, rotated and scaled,
// blended by noise, faded out with distance); colour comes from multi-scale noise in feet:
//   mode 0 native field (Hill Country pasture: olive / straw / lush patches, sparse caliche), 1 mown zoysia lawn with
//   mowing stripes, 2 artificial turf (even, faint roll seams), 3 putting green (even, fine),
//   4 the lidar terrain: the field near the house, then by land type (per-vertex aLand = ft from the built area, level of
//   the nearest river water, ft to it): juniper / live-oak canopy on gentle ground, stair-step limestone ledges with
//   scrub on steep faces, a gravel / limestone shelf at the water.
const GROUND_NOISE = `
float gHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y); }
float gFbm(vec2 p) { float a = 0.5, s = 0.0; mat2 R = mat2(0.8, -0.6, 0.6, 0.8); for (int i = 0; i < 4; i++) { s += a * gNoise(p); p = R * p * 2.03 + 17.1; a *= 0.5; } return s / 0.9375; }
vec3 gLin(vec3 c) { return pow(c, vec3(2.2)); }
`;
// land types on the lidar terrain (mode 4), in linear colour. Fine detail fades with distance (no shimmer, no visible
// repeat: every pattern is hashed noise in feet, no texture tile); the fog takes over beyond ~2,000 ft.
const LAND_GLSL = `
  { float dB = vLand.x, hW = vGW.y - vLand.y, dW = vLand.z;
    float fF = smoothstep(900.0, 3000.0, dist), fR = smoothstep(700.0, 3000.0, dist);
    // native pasture between the yard and the woods: straw / olive bunch grass with scattered agarita / juniper scrub
    float past = smoothstep(0.0, 60.0, dB);
    col = mix(col, gLin(vec3(0.47, 0.45, 0.30)) * (0.85 + 0.3 * n2), past * 0.45);
    vec2 pr = mat2(0.8, -0.6, 0.6, 0.8) * p; // rotated: thresholded value noise would leave axis-aligned blobs
    float shrub = smoothstep(0.63, 0.72, gFbm(pr / 7.0 + 4.0)) * past * (1.0 - fade * 0.5);
    col = mix(col, gLin(vec3(0.17, 0.21, 0.14)) * (0.8 + 0.4 * n4), shrub * 0.65);
    // Ashe juniper / live-oak canopy (county land cover ~88 % evergreen forest): blue-grey and olive crowns, dark gaps,
    // mottled at three scales; small grassy glades
    float c1 = gFbm(p / 210.0 + 3.0), c2 = gFbm(p / 60.0 + 11.0), c3 = gNoise(p / 17.0 + 5.0), c5 = gNoise(p / 38.0 + 2.0), c4 = gNoise(p / 6.5 + 9.0);
    vec3 can = mix(gLin(vec3(0.20, 0.25, 0.23)), gLin(vec3(0.29, 0.33, 0.19)), smoothstep(0.3, 0.75, c1 * 0.55 + c2 * 0.45));
    float crown = mix(smoothstep(0.15, 0.85, c3 * 0.55 + c5 * 0.25 + c4 * 0.2), 0.5, fF);
    can *= 0.5 + 1.05 * crown;
    can = mix(can, gLin(vec3(0.045, 0.06, 0.045)), mix(smoothstep(0.38, 0.18, c3 * 0.6 + c5 * 0.4), 0.28, fF) * 0.85); // far: the gaps' average shade stays
    float glade = smoothstep(0.68, 0.76, gFbm(p / 430.0 + 21.0));
    float wood = smoothstep(120.0, 290.0, dB) * (1.0 - 0.75 * glade);
    // steep faces (bluff, ravines; ~20–35°): Glen Rose limestone in stair-step ledges (4–8 ft, warped, broken along their
    // length), pale buff / grey, shadow under the lips, scrub on the benches; patchy, so parts of each face stay wooded
    float steep = smoothstep(0.95, 0.84, vGNy) * smoothstep(90.0, 200.0, dB);
    float rockW = steep * (0.5 + 0.5 * smoothstep(0.3, 0.6, gFbm(p / 80.0 + 9.0)));
    float lv = (vGW.y + (gNoise(p / 45.0) - 0.5) * 6.0 + (gNoise(p / 12.0 + 3.0) - 0.5) * 1.6) / 6.0, fl = fract(lv), id = floor(lv);
    float exposed = smoothstep(0.3, 0.55, gNoise(vec2(p.x + p.y, p.x - p.y) / 90.0 + id * 7.31));
    vec3 lime = mix(gLin(vec3(0.62, 0.60, 0.53)), gLin(vec3(0.78, 0.74, 0.64)), gNoise(p / 9.0 + id * 3.1));
    float lip = smoothstep(0.88, 0.99, fl) * exposed * (1.0 - fR) * (0.6 + 0.4 * gNoise(p / 5.0));
    lime = mix(lime, gLin(vec3(0.36, 0.35, 0.31)), lip * 0.55);
    float bench = smoothstep(0.15, 0.3, fl) * (1.0 - smoothstep(0.6, 0.75, fl));
    float scrub = mix(smoothstep(0.55, 0.68, gFbm(mat2(0.6, 0.8, -0.8, 0.6) * p / 10.0 + 2.0) + 0.12 * bench), 0.3, fR);
    lime = mix(lime, gLin(vec3(0.14, 0.18, 0.12)) * (0.8 + 0.4 * c4), scrub * 0.9);
    lime *= 0.88 + 0.24 * mix(n3, 0.5, fF);
    col = mix(col, can, wood * (1.0 - rockW));
    col = mix(col, lime, rockW);
    // at the river: a pale gravel / limestone shelf from just under the water to ~8 ft above it
    float shelf = smoothstep(9.0, 2.5, hW) * smoothstep(160.0, 60.0, dW);
    vec3 grav = gLin(vec3(0.62, 0.60, 0.52)) * (0.82 + 0.3 * mix(gNoise(p / 2.3), 0.5, fF)) * (0.9 + 0.2 * n2);
    col = mix(col, grav, shelf * 0.9);
    lum = mix(lum, 1.0, max(max(wood, past * 0.6), max(rockW, shelf))); }
`;
export function groundShader(mat, mode = 0, { stripe = 0.5 } = {}) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGMode = { value: mode }; sh.uniforms.uStripe = { value: new THREE.Vector2(Math.cos(stripe), Math.sin(stripe)) };
    const LAND = mode === 4;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vGW;\nvarying float vGNy;" + (LAND ? "\nattribute vec3 aLand;\nvarying vec3 vLand;" : ""))
      .replace("#include <project_vertex>", "#include <project_vertex>\n" + (LAND ? "vLand = aLand;\n" : "") + "{ vec4 gw = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n gw = instanceMatrix * gw;\n#endif\n vGW = (modelMatrix * gw).xyz; vGNy = normalize(mat3(modelMatrix) * objectNormal).y; }");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vGW;\nvarying float vGNy;\nuniform int uGMode;\nuniform vec2 uStripe;\n${LAND ? "varying vec3 vLand;\n" : ""}${GROUND_NOISE}`)
      .replace("#include <map_fragment>", `
#ifdef USE_MAP
{ vec2 p = vGW.xz; float dist = length(vGW - cameraPosition);
  vec2 uvB = mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.73 + vec2(0.37, 0.61);
  vec3 tA = texture2D(map, vMapUv).rgb, tB = texture2D(map, uvB).rgb;
  vec3 tx = mix(tA, tB, smoothstep(0.3, 0.7, gNoise(p / 29.0 + 5.0)));
  float lum = dot(tx, vec3(0.299, 0.587, 0.114)) / 0.135;            // blade detail around 1.0
  float fade = smoothstep(90.0, 600.0, dist); lum = mix(lum, 1.0, fade * 0.85);
  float n1 = gFbm(p / 260.0), n2 = gFbm(p / 64.0 + 13.0), n3 = gFbm(p / 17.0 + 7.0), n4 = gNoise(p / 4.3 + 3.0);
  vec3 col;
  if (uGMode == 0 || uGMode == 4) {
    vec3 green = gLin(vec3(0.34, 0.41, 0.23)), olive = gLin(vec3(0.44, 0.44, 0.29)), straw = gLin(vec3(0.55, 0.51, 0.37)), lush = gLin(vec3(0.27, 0.35, 0.18));
    col = mix(green, olive, smoothstep(0.30, 0.70, n1 * 0.65 + n2 * 0.35));
    col = mix(col, straw, smoothstep(0.58, 0.82, n2 * 0.55 + n3 * 0.45) * 0.7);
    col = mix(col, lush, smoothstep(0.55, 0.80, gFbm(p / 31.0 + 41.0)) * 0.55);
    col = mix(col, gLin(vec3(0.58, 0.54, 0.45)), smoothstep(0.80, 0.92, gFbm(p / 11.0 + 31.0)) * 0.45 * (1.0 - fade)); // caliche / bare spots
    col *= 0.88 + 0.24 * mix(n4, 0.5, fade);
${LAND ? LAND_GLSL : ""}
  } else if (uGMode == 1) {
    col = mix(gLin(vec3(0.31, 0.41, 0.19)), gLin(vec3(0.37, 0.45, 0.22)), smoothstep(0.3, 0.7, n2)) * (0.94 + 0.12 * n3);
    float s = sin(dot(p, uStripe) * 3.14159 / 4.5); col *= 1.0 + 0.075 * smoothstep(-0.25, 0.25, s) - 0.0375;   // 4'-6" mowing passes
    col *= 0.96 + 0.08 * n4;
  } else if (uGMode == 2) {
    col = gLin(vec3(0.31, 0.44, 0.21)) * (0.97 + 0.06 * n2) * (1.0 + 0.025 * sign(sin(dot(p, uStripe) * 3.14159 / 15.0)));
  } else if (uGMode == 3) {
    col = gLin(vec3(0.29, 0.46, 0.20)) * (0.97 + 0.05 * n2);
    lum = mix(lum, 1.0, 0.6);
  }
  diffuseColor.rgb *= col * lum; }
#endif`);
  };
  mat.customProgramCacheKey = () => "ground" + mode + "v2";
  return mat;
}
export function grass() { return grassSet().map; }
// Hardwood mulch: shredded bark chips.
export function mulchSet() {
  const ft = 6, W = RES(512), rnd = rng(81), n1 = field(81, 256, 6, 8), k = 256 / W;
  const [c, x] = canvas(W, W); x.fillStyle = "#58402c"; x.fillRect(0, 0, W, W);
  for (let i = 0; i < 2600; i++) {
    const l = 4 + rnd() * 14, a = rnd() * Math.PI, px = rnd() * W, py = rnd() * W, v = 0.6 + rnd() * 0.7;
    x.strokeStyle = shade(rnd() < 0.25 ? "#8a6a4c" : "#6e4f37", v); x.lineWidth = 1.5 + rnd() * 2.5;
    wrap9(W, W, (dx, dy) => { if (Math.abs(px + dx - W / 2) > W / 2 + 20 || Math.abs(py + dy - W / 2) > W / 2 + 20) return; x.beginPath(); x.moveTo(px + dx, py + dy); x.lineTo(px + dx + Math.cos(a) * l, py + dy + Math.sin(a) * l); x.stroke(); });
  }
  const L = readF(x, W, W, 0), Hgt = new Float32Array(W * W), AO = new Float32Array(W * W), Rg = new Float32Array(W * W).fill(0.95);
  for (let i = 0; i < L.length; i++) { const q = i % W, r = (i / W) | 0; Hgt[i] = L[i] * 2 + samp(n1, q * k, r * k) * 0.2; AO[i] = 0.6 + L[i] * 1.2; }
  return pack(c, Hgt, AO, Rg, W, W, [ft, ft], 2.5);
}

export function water() {
  const W = 256, H = 256, ft = [12, 12], rnd = rng(51);
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#3fa9c6"); g.addColorStop(1, "#1f7fa5");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) { x.strokeStyle = `rgba(255,255,255,${0.06 + rnd() * 0.1})`; x.lineWidth = 1 + rnd() * 2; x.beginPath(); const yy = rnd() * H; x.moveTo(0, yy); x.bezierCurveTo(W / 3, yy + 8, (2 * W) / 3, yy - 8, W, yy); x.stroke(); }
  return finish(c, ft);
}

// Sky gradient used as scene background in daylight mode.
export function sky() {
  const [c, x] = canvas(16, 512);
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, "#5f8fc4"); g.addColorStop(0.55, "#a9c6e3"); g.addColorStop(0.78, "#dfe8ef"); g.addColorStop(1, "#e9e4d8");
  x.fillStyle = g; x.fillRect(0, 0, 16, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Leaf cluster card (alpha): a sprig of small leaves in light/dark greys, tinted per species by vertex colour.
// kind: "oak" (small oval live-oak leaves), "elm" (serrated ovate), "olive" (narrow), "petal" (round)
export function leaves(seed = 77, petals = false, kind = petals ? "petal" : "oak") {
  const W = 256, rnd = rng(seed);
  const [c, x] = canvas(W, W);
  x.clearRect(0, 0, W, W);
  // twigs
  x.strokeStyle = "rgb(70,60,50)"; x.lineWidth = 2;
  const tw = [];
  for (let i = 0; i < 7; i++) { const a = rnd() * Math.PI * 2, r = W * (0.25 + rnd() * 0.2); tw.push([W / 2 + Math.cos(a) * r, W / 2 + Math.sin(a) * r]); x.beginPath(); x.moveTo(W / 2, W / 2); x.lineTo(W / 2 + Math.cos(a) * r, W / 2 + Math.sin(a) * r); x.stroke(); }
  const n = kind === "olive" ? 360 : kind === "petal" ? 380 : 520;
  for (let i = 0; i < n; i++) {
    const [tx, ty] = tw[i % tw.length], t = rnd();
    const px = W / 2 + (tx - W / 2) * t + (rnd() - 0.5) * 70 * (1 - t * 0.3), py = W / 2 + (ty - W / 2) * t + (rnd() - 0.5) * 70 * (1 - t * 0.3);
    if (Math.hypot(px - W / 2, py - W / 2) > W * 0.48) continue;
    const l = 110 + Math.floor(rnd() * 145); x.fillStyle = `rgb(${l},${l},${l})`;
    x.save(); x.translate(px, py); x.rotate(rnd() * Math.PI); x.beginPath();
    if (kind === "petal") x.arc(0, 0, 2.5 + rnd() * 2.5, 0, Math.PI * 2);
    else if (kind === "olive") x.ellipse(0, 0, 8 + rnd() * 5, 1.6 + rnd() * 0.8, 0, 0, Math.PI * 2);
    else if (kind === "elm") { const a = 6 + rnd() * 4; x.moveTo(-a, 0); x.quadraticCurveTo(0, -a * 0.55, a, 0); x.quadraticCurveTo(0, a * 0.55, -a, 0); }
    else x.ellipse(0, 0, 4.5 + rnd() * 3, 2.4 + rnd() * 1.4, 0, 0, Math.PI * 2);
    x.fill(); x.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// Fine blade texture for ornamental grasses.
export function blades(seed = 5) {
  const W = 128, H = 256, rnd = rng(seed);
  const [c, x] = canvas(W, H); x.clearRect(0, 0, W, H);
  for (let i = 0; i < 140; i++) {
    const bx = W / 2 + (rnd() - 0.5) * W * 0.5, tx = W / 2 + (rnd() - 0.5) * W * 1.0, l = 170 + Math.floor(rnd() * 85);
    x.strokeStyle = `rgb(${l},${l},${l})`; x.lineWidth = 1 + rnd() * 1.5; x.beginPath(); x.moveTo(bx, H); x.quadraticCurveTo((bx + tx) / 2, H * 0.4, tx, H * (0.02 + rnd() * 0.3)); x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Louvered register / return-air grille face (alpha-free, grey-scale; tinted by material colour)
export function grilleTex(bars = 10) {
  const W = 128, [c, x] = canvas(W, W);
  x.fillStyle = "#f4f4f2"; x.fillRect(0, 0, W, W);
  const m = 10; x.fillStyle = "#3a3c3f"; x.fillRect(m, m, W - 2 * m, W - 2 * m);
  const s = (W - 2 * m) / bars;
  for (let i = 0; i < bars; i++) { const g = x.createLinearGradient(0, m + i * s, 0, m + (i + 1) * s); g.addColorStop(0, "#fafaf8"); g.addColorStop(0.55, "#d8d8d4"); g.addColorStop(1, "#6d6f72"); x.fillStyle = g; x.fillRect(m, m + i * s + s * 0.18, W - 2 * m, s * 0.62); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// Flame glow for the linear gas fireplaces (behind dark glass)
export function flameTex() {
  const W = 256, H = 64, rnd = rng(99), [c, x] = canvas(W, H);
  x.fillStyle = "#0b0908"; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    const px = rnd() * W, h = H * (0.25 + rnd() * 0.55), w = 6 + rnd() * 14;
    const g = x.createRadialGradient(px, H, 1, px, H - h * 0.4, h);
    g.addColorStop(0, "rgba(255,210,120,0.55)"); g.addColorStop(0.4, "rgba(255,120,30,0.35)"); g.addColorStop(1, "rgba(120,30,0,0)");
    x.fillStyle = g; x.beginPath(); x.ellipse(px, H - h * 0.45, w, h * 0.55, 0, 0, Math.PI * 2); x.fill();
  }
  x.fillStyle = "#2a2522"; x.fillRect(0, H - 6, W, 6); // ember bed / media
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ───────── shader helpers ───────── */
// World-space macro variation: multiplies the albedo by a smooth 3-D value noise (two octaves, `scale` in feet) so a
// tiled texture reads as natural variation across a facade, a floor or a lawn instead of a repeating pattern.
const MACRO_NOISE = `
float mvHash(vec3 p){ p = fract(p * 0.3183099 + vec3(0.1, 0.17, 0.13)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float mvNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mvHash(i), mvHash(i + vec3(1,0,0)), f.x), mix(mvHash(i + vec3(0,1,0)), mvHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(mvHash(i + vec3(0,0,1)), mvHash(i + vec3(1,0,1)), f.x), mix(mvHash(i + vec3(0,1,1)), mvHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
export function macro(mat, { scale = 18, amt = 0.12, tint = [0, 0, 0], scale2 = 4.5, amt2 = 0.05 } = {}) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uMacro = { value: new THREE.Vector4(1 / scale, amt, 1 / scale2, amt2) };
    sh.uniforms.uMacroTint = { value: new THREE.Vector3(...tint) };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vMacroW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n{ vec4 mw = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n mw = instanceMatrix * mw;\n#endif\n vMacroW = (modelMatrix * mw).xyz; }");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vMacroW;\nuniform vec4 uMacro;\nuniform vec3 uMacroTint;\n${MACRO_NOISE}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
{ float m1 = mvNoise(vMacroW * uMacro.x) * 0.65 + mvNoise(vMacroW * uMacro.x * 2.7 + 11.0) * 0.35;
  float m2 = mvNoise(vMacroW * uMacro.z + 37.0);
  float k = (m1 - 0.5) * 2.0 * uMacro.y + (m2 - 0.5) * 2.0 * uMacro.w;
  diffuseColor.rgb *= 1.0 + k; diffuseColor.rgb += uMacroTint * (m1 - 0.5); }`);
  };
  const key = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => "";
  mat.customProgramCacheKey = () => key() + "|macro";
  return mat;
}
// Glass: reflections add opacity (a reflection on glass is not see-through), so the sky and surroundings show on the
// panes at grazing angles while the glass stays clear looking straight through. `boost` scales the reflected light.
export function glassify(mat, { boost = 2.4, k = 1.4, cap = 1.0 } = {}) {
  const uB = { value: boost }, uA = { value: k };
  mat.userData.refl = { uB, uA, boost, k }; // X-ray fades the reflections with the glass
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uReflBoost = uB; sh.uniforms.uReflAlpha = uA;
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uReflBoost;\nuniform float uReflAlpha;")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.indirectSpecular = min(reflectedLight.indirectSpecular * uReflBoost, vec3(" + cap.toFixed(3) + "));")
      .replace("#include <opaque_fragment>", "diffuseColor.a = clamp(diffuseColor.a + dot(reflectedLight.indirectSpecular + reflectedLight.directSpecular, vec3(0.299, 0.587, 0.114)) * uReflAlpha, 0.0, 0.97);\n#include <opaque_fragment>");
  };
  mat.customProgramCacheKey = () => "glassify" + cap;
  return mat;
}

/* ───────── interior selections (Final Selections book, 12/2026): stone slabs, wall / backsplash tile, herringbone
   refractory, the lit interiors of glass-door coolers. Interior-only block, kept separate from the exterior sets. ───────── */
const SEL = new Map(); // cache: several rooms share a slab or tile
const selKey = (n, o) => n + JSON.stringify(o);
// Natural stone slab (quartzite / marble / granite): a base tone with soft cloud, a main vein family and a fine one,
// optional mineral flecks (granite), all periodic in the tile. Colours are hex strings.
export function slabStoneSet(o = {}) {
  const k0 = selKey("slab", o); if (SEL.has(k0)) return SEL.get(k0);
  const { seed = 61, ft = 8, base = "#e9e7e2", vein = "#8d8f92", vein2 = null, veinK = 1, fineK = 0.55, cloudK = 0.07, cloud2 = null,
    flecks = 0, fleckCol = "#f2f2f0", rough = 0.18, res = 1024, d1 = [3, 2], d2 = [-2, 5], s1 = 26, s2 = 60, warp = 1.5, leather = 0 } = o;
  const W = RES(res), rnd = rng(seed), n1 = field(seed, 256, 6, 4), n2 = field(seed + 1, 256, 6, 8), n3 = field(seed + 2, 256, 4, 32), k = 256 / W;
  const [c, x] = canvas(W, W), img = x.createImageData(W, W), d = img.data;
  const Hgt = new Float32Array(W * W), AO = new Float32Array(W * W).fill(1), Rg = new Float32Array(W * W);
  const B = hex3(base), V = hex3(vein), V2 = hex3(vein2 || vein), C2 = hex3(cloud2 || base), F = hex3(fleckCol), a1 = rnd() * 3, a2 = rnd() * 3;
  for (let r = 0; r < W; r++) for (let q = 0; q < W; q++) {
    const w1 = samp(n1, q * k, r * k), w2 = samp(n2, q * k * 2, r * k * 2), cl = samp(n2, q * k * 0.5 + 40, r * k * 0.5);
    const p1 = (q / W) * d1[0] + (r / W) * d1[1] + w1 * warp + a1, p2 = (q / W) * d2[0] + (r / W) * d2[1] + w2 * warp * 0.7 + a2;
    const v1 = Math.pow(1 - Math.abs(Math.sin(p1 * Math.PI)), s1) * veinK, v2 = Math.pow(1 - Math.abs(Math.sin(p2 * Math.PI)), s2) * fineK;
    const cm = cloud2 ? clamp01((cl - 0.35) * 1.6) : 0;
    let rr = B[0] + (C2[0] - B[0]) * cm, gg = B[1] + (C2[1] - B[1]) * cm, bb = B[2] + (C2[2] - B[2]) * cm;
    const sh = 1 - (cl - 0.5) * cloudK * 2; rr *= sh; gg *= sh; bb *= sh;
    const t1 = clamp01(v1), t2 = clamp01(v2) * (1 - t1);
    rr += (V[0] - rr) * t1 + (V2[0] - rr) * t2; gg += (V[1] - gg) * t1 + (V2[1] - gg) * t2; bb += (V[2] - bb) * t1 + (V2[2] - bb) * t2;
    let fl = 0;
    if (flecks) {
      const s = samp(n3, q * k * 6, r * k * 6), sb = samp(n3, q * k * 6 + 91, r * k * 6 + 37);
      if (s > 1 - flecks) fl = clamp01((s - (1 - flecks)) / (flecks * 0.5));
      if (sb < flecks * 0.6) { const m = 0.55 + sb; rr *= m; gg *= m; bb *= m; }
    }
    rr += (F[0] - rr) * fl; gg += (F[1] - gg) * fl; bb += (F[2] - bb) * fl;
    const o4 = (r * W + q) * 4; d[o4] = rr; d[o4 + 1] = gg; d[o4 + 2] = bb; d[o4 + 3] = 255;
    const i = r * W + q, lt = leather ? samp(n3, q * k * 3, r * k * 3) : 0;
    Hgt[i] = w2 * 0.02 + lt * leather; Rg[i] = rough + t1 * 0.05 + cl * 0.04 + lt * leather * 2;
  }
  x.putImageData(img, 0, 0);
  const s = pack(c, Hgt, AO, Rg, W, W, [ft, ft], leather ? 3 : 1); SEL.set(k0, s); return s;
}
// Rectangular wall / backsplash tile (field tile, subway, zellige): w × h inches, running bond `bond` (0 stacked,
// 0.5 half offset), grout width gw in inches. Zellige: strong per-tile tone and a wavy glazed face. `vein` adds marble
// veining (honed marble tile).
export function wallTileSet(o = {}) {
  const k0 = selKey("wt", o); if (SEL.has(k0)) return SEL.get(k0);
  const { w = 12, h = 3, ft = 4, base = "#ece9e2", grout = "#e4e1da", bond = 0.5, gw = 0.0625, seed = 5, tone = 0.05, gloss = 0.3, zellige = 0, vein = null, veinK = 0.6, res = 1024 } = o;
  const W = RES(res), ppi = W / (ft * 12), rnd = rng(seed), n1 = field(seed, 256, 6, 4), n2 = field(seed + 3, 256, 5, 16), k = 256 / W, G = Math.max(1, gw * ppi);
  const nx = Math.round((ft * 12) / w), ny = Math.round((ft * 12) / h), tw = W / nx, th = W / ny;
  const tones = Array.from({ length: nx * ny + nx }, () => [1 + (rnd() - 0.5) * 2 * tone, rnd() * 200, rnd() * 200]);
  const [br, bg, bb] = hex3(base), [gr, gg, gb] = hex3(grout), V = vein ? hex3(vein) : null;
  const [c, x] = canvas(W, W), img = x.createImageData(W, W), d = img.data;
  const Hgt = new Float32Array(W * W), AO = new Float32Array(W * W), Rg = new Float32Array(W * W);
  for (let r = 0; r < W; r++) {
    const tj = Math.floor(r / th), lr = r - tj * th, off = ((tj * bond) % 1) * tw;
    for (let q = 0; q < W; q++) {
      const qq = (q + off) % W, ti = Math.floor(qq / tw), lq = qq - ti * tw, e = Math.min(lq, lr, tw - 1 - lq, th - 1 - lr), [tf, ox, oy] = tones[tj * nx + ti];
      const o4 = (r * W + q) * 4, i = r * W + q;
      if (e < G / 2) { const g = 0.95 + samp(n2, q * k * 4, r * k * 4) * 0.08; d[o4] = gr * g; d[o4 + 1] = gg * g; d[o4 + 2] = gb * g; Hgt[i] = 0; AO[i] = 0.7; Rg[i] = 0.9; }
      else {
        const cl = samp(n1, q * k + ox, r * k + oy), ee = clamp01((e - G / 2) / (ppi * (zellige ? 0.5 : 0.1)));
        let f = tf * (0.97 + (cl - 0.5) * (0.06 + zellige * 0.25));
        if (zellige) f *= 1 - 0.12 * zellige * (1 - ee); // glaze pools darker at the hand-cut edge
        let rr = br * f, g2 = bg * f, b2 = bb * f;
        if (V) { const p = (q / W) * 3 + (r / W) * 2 + samp(n1, q * k * 1.5 + ox, r * k * 1.5) * 3.2, v = Math.pow(1 - Math.abs(Math.sin(p * Math.PI)), 30) * veinK; rr += (V[0] - rr) * v; g2 += (V[1] - g2) * v; b2 += (V[2] - b2) * v; }
        d[o4] = rr; d[o4 + 1] = g2; d[o4 + 2] = b2;
        Hgt[i] = 0.5 * Math.sqrt(ee) + (zellige ? (samp(n2, q * k * 2 + ox, r * k * 2) - 0.5) * 0.25 * zellige : 0); AO[i] = 0.88 + 0.12 * ee; Rg[i] = gloss + (cl - 0.5) * 0.06;
      }
      d[o4 + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  const s = pack(c, Hgt, AO, Rg, W, W, [ft, ft], zellige ? 4 : 2.5); SEL.set(k0, s); return s;
}
// 1" round (penny) mosaic: shower floors
export function roundsSet(o = {}) {
  const k0 = selKey("rd", o); if (SEL.has(k0)) return SEL.get(k0);
  const { ft = 1, base = "#8e9294", grout = "#b9bbbb", seed = 8, tone = 0.12, res = 512 } = o;
  const W = RES(res), n = Math.round(ft * 12), cell = W / n, rnd = rng(seed);
  const [c, x] = canvas(W, W), [, hx] = canvas(W, W);
  x.fillStyle = grout; x.fillRect(0, 0, W, W); hx.fillStyle = "#000"; hx.fillRect(0, 0, W, W);
  const [br, bg, bb] = hex3(base);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const t = 1 + (rnd() - 0.5) * 2 * tone, cx = (i + 0.5 + (j % 2) * 0.5) * cell, cy = (j + 0.5) * cell;
    for (const dx of [-W, 0, W]) {
      x.fillStyle = `rgb(${(br * t) | 0},${(bg * t) | 0},${(bb * t) | 0})`; x.beginPath(); x.arc(cx + dx, cy, cell * 0.44, 0, 7); x.fill();
      hx.fillStyle = "#fff"; hx.beginPath(); hx.arc(cx + dx, cy, cell * 0.42, 0, 7); hx.fill();
    }
  }
  const Hgt = readF(hx, W, W), AO = Hgt.map((v) => 0.75 + 0.25 * v), Rg = Hgt.map((v) => 0.85 - v * 0.7);
  const s = pack(c, Hgt, AO, Rg, W, W, [ft, ft], 2); SEL.set(k0, s); return s;
}
// Herringbone refractory (fireplace lining): bricks L = kk·W laid in herringbone with the strips running vertically.
// Periodic: one cell is √2·W wide and kk·√2·W tall (W = brick width), m × n cells per tile.
export function herringboneSet(o = {}) {
  const k0 = selKey("hb", o); if (SEL.has(k0)) return SEL.get(k0);
  const { Win = 2.25, kk = 4, base = "#b98e66", mortar = "#6d5848", seed = 12, tone = 0.12, m = 6, n = 2, soot = 0, px = 40 } = o;
  const s2 = Math.SQRT2, Wc = Math.round(m * s2 * px), Hc = Math.round(n * kk * s2 * px), rnd = rng(seed), [br, bg, bb] = hex3(base);
  const [c, x] = canvas(Wc, Hc), [, hx] = canvas(Wc, Hc);
  x.fillStyle = mortar; x.fillRect(0, 0, Wc, Hc); hx.fillStyle = "#000"; hx.fillRect(0, 0, Wc, Hc);
  // brick space (u, v) in brick widths → canvas: rotated 45° so the lattice vector (1, 1) runs along +x
  const toC = (u, v) => [((u + v) / s2) * px, ((v - u) / s2) * px];
  const quad = (u0, v0, u1, v1) => [toC(u0, v0), toC(u1, v0), toC(u1, v1), toC(u0, v1)];
  const R = Math.ceil((Wc + Hc) / px) + kk * 2;
  for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
    const u = a + b * kk, v = a - b * kk;
    for (const [q, kind] of [[quad(u, v, u + kk, v + 1), 0], [quad(u, v + 1, u + 1, v + 1 + kk), 1]]) {
      const cx = (q[0][0] + q[2][0]) / 2, cy = (q[0][1] + q[2][1]) / 2;
      if (cx < -px * kk || cx > Wc + px * kk || cy < -px * kk || cy > Hc + px * kk) continue;
      const t = 1 + (rnd() - 0.5) * 2 * tone + (kind ? 0.02 : -0.02);
      const ins = 0.07 * px, pts = q.map(([X, Y]) => { const dx = cx - X, dy = cy - Y, L = Math.hypot(dx, dy) || 1; return [X + (dx / L) * ins, Y + (dy / L) * ins]; });
      for (const dx of [-Wc, 0, Wc]) for (const dy of [-Hc, 0, Hc]) {
        x.fillStyle = `rgb(${Math.min(255, br * t) | 0},${Math.min(255, bg * t) | 0},${Math.min(255, bb * t) | 0})`;
        x.beginPath(); pts.forEach(([X, Y], i) => (i ? x.lineTo(X + dx, Y + dy) : x.moveTo(X + dx, Y + dy))); x.closePath(); x.fill();
        hx.fillStyle = "#fff"; hx.beginPath(); pts.forEach(([X, Y], i) => (i ? hx.lineTo(X + dx, Y + dy) : hx.moveTo(X + dx, Y + dy))); hx.closePath(); hx.fill();
      }
    }
  }
  if (soot) { const g = x.createLinearGradient(0, 0, 0, Hc); g.addColorStop(0, `rgba(20,14,10,${soot})`); g.addColorStop(1, "rgba(20,14,10,0)"); x.fillStyle = g; x.fillRect(0, 0, Wc, Hc); }
  const ftW = (m * s2 * Win) / 12, ftH = (n * kk * s2 * Win) / 12;
  const Hgt = readF(hx, Wc, Hc), AO = Hgt.map((v) => 0.7 + 0.3 * v), Rg = Hgt.map(() => 0.95);
  const s = pack(c, Hgt, AO, Rg, Wc, Hc, [ftW, ftH], 2); SEL.set(k0, s); return s;
}
// What shows through a glass-door cooler: lit cavity, racks and bottle ends (wine) or rows of cans (beverage).
export function coolerTex(kind = "wine") {
  const k0 = "cool" + kind; if (SEL.has(k0)) return SEL.get(k0);
  const W = 128, H = 384, rnd = rng(kind === "wine" ? 3 : 4), [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, W, 0); g.addColorStop(0, "#1b1e22"); g.addColorStop(0.5, "#2c3238"); g.addColorStop(1, "#1b1e22"); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const rows = kind === "wine" ? 9 : 5, rh = H / rows;
  for (let j = 0; j < rows; j++) {
    const y0 = j * rh;
    x.fillStyle = kind === "wine" ? "#9a7a55" : "#b9bec4"; x.fillRect(4, y0 + rh - 5, W - 8, 4); // shelf front
    if (kind === "wine") for (let i = 0; i < 4; i++) {
      const cx = 18 + i * 30, cy = y0 + rh * 0.5, cr = ["#2a3a24", "#3b1c22", "#2b2f23", "#4a2a1c"][(i + j + ((rnd() * 4) | 0)) % 4];
      x.fillStyle = cr; x.beginPath(); x.arc(cx, cy, 12, 0, 7); x.fill(); x.fillStyle = "rgba(255,255,255,0.35)"; x.beginPath(); x.arc(cx - 4, cy - 4, 4, 0, 7); x.fill();
      x.fillStyle = "#d9c9a3"; x.beginPath(); x.arc(cx, cy, 4, 0, 7); x.fill();
    }
    else for (let i = 0; i < 5; i++) {
      const cx = 8 + i * 24, col = ["#a8463f", "#4a74a0", "#d6d6d2", "#5b8a6c", "#c09a4c"][(j + (i > 2 ? 1 : 0)) % 5];
      x.fillStyle = col; x.fillRect(cx, y0 + rh * 0.25, 20, rh * 0.62); x.fillStyle = "rgba(255,255,255,0.3)"; x.fillRect(cx + 3, y0 + rh * 0.25, 4, rh * 0.62); x.fillStyle = "#c9ccd0"; x.fillRect(cx, y0 + rh * 0.22, 20, 4);
    }
  }
  const lg = x.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, "rgba(210,230,255,0.25)"); lg.addColorStop(0.3, "rgba(210,230,255,0)"); x.fillStyle = lg; x.fillRect(0, 0, W, H); // LED strip at the top
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; SEL.set(k0, t); return t;
}
