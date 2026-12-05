// Site / landscape elements from the Strata landscape set (2026-07-31, L0.0–L6.0), built inside house.js's
// "site, pool, plinth, drive, trees" section: pool + spa + sawn-limestone deck and stairs, pancake-boulder terrace
// walls, species planting (one InstancedMesh per species), and the hardscape features drawn on the plans.
// Plan units are feet (X east, Y south); scene x = X, y = height, z = Y. FF 0 = elev. 987.5'.
import * as THREE from "three";
import { mergeVertices, mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const rng = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
const lerp = (a, b, t) => a + (b - a) * t;

/* ───────────── textures (canvas, tiled in world feet like textures.js) ───────────── */
function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; }
function finish(c, ft) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.ft = ft; t.repeat.set(1 / ft[0], 1 / ft[1]); return t; }
function grain(x, W, H, amt, rnd) { const img = x.getImageData(0, 0, W, H), d = img.data; for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; } x.putImageData(img, 0, 0); }
const TONES = ["#a99878", "#a28f6f", "#ae9d7d", "#988566", "#a69474", "#b2a283", "#9a8768"]; // sawn Texas limestone (cream-buff) at ≈0.3 albedo so midday sun does not clip to white
// sawn limestone pavers in running bond (pool deck hatch on L5.2 / L6.0): course × length in feet
function paverTex(seed, course, len, ft, joint = "#6f624f") {
  const W = 512, ppf = W / ft, rnd = rng(seed), [c, x] = canvas(W, W);
  x.fillStyle = joint; x.fillRect(0, 0, W, W);
  for (let r = 0, y = 0; y < W - 1; r++, y += course * ppf) {
    const off = (r % 2) * len * 0.5 * ppf;
    for (let xx = -off; xx < W; xx += len * ppf) {
      x.fillStyle = TONES[Math.floor(rnd() * TONES.length)]; x.fillRect(xx + 1.5, y + 1.5, len * ppf - 3, course * ppf - 3);
      for (let p = 0; p < 10; p++) { x.fillStyle = `rgba(${rnd() < 0.5 ? "120,100,70" : "245,238,220"},${0.04 + rnd() * 0.05})`; x.beginPath(); x.arc(xx + rnd() * len * ppf, y + rnd() * course * ppf, 1 + rnd() * 3, 0, 7); x.fill(); }
    }
  }
  grain(x, W, W, 16, rnd); return finish(c, [ft, ft]);
}
// limestone block (sawn ashlar courses) for block walls
function blockTex() {
  const W = 512, ft = 8, ppf = W / ft, rnd = rng(19), [c, x] = canvas(W, W);
  x.fillStyle = "#7f725c"; x.fillRect(0, 0, W, W);
  for (let y = 0; y < W - 1; y += ppf) {
    let xx = -rnd() * 2 * ppf;
    while (xx < W) { const L = (1.5 + rnd() * 1.5) * ppf; x.fillStyle = TONES[Math.floor(rnd() * TONES.length)]; x.fillRect(xx + 2, y + 2, L - 4, ppf - 4); const g = x.createLinearGradient(0, y, 0, y + ppf); g.addColorStop(0, "rgba(255,255,255,0.08)"); g.addColorStop(1, "rgba(60,45,25,0.18)"); x.fillStyle = g; x.fillRect(xx + 2, y + 2, L - 4, ppf - 4); xx += L; }
  }
  grain(x, W, W, 22, rnd); return finish(c, [ft, ft]);
}
// weathered limestone boulder surface (pitted, lichen-flecked)
function rockTex() {
  const W = 256, rnd = rng(23), [c, x] = canvas(W, W);
  x.fillStyle = "#998b70"; x.fillRect(0, 0, W, W);
  for (let i = 0; i < 900; i++) { const t = rnd(); x.fillStyle = t < 0.45 ? `rgba(95,82,62,${0.08 + rnd() * 0.12})` : t < 0.85 ? `rgba(230,222,200,${0.08 + rnd() * 0.12})` : `rgba(120,125,95,${0.1 + rnd() * 0.12})`; x.beginPath(); x.arc(rnd() * W, rnd() * W, 1 + rnd() * 6, 0, 7); x.fill(); }
  grain(x, W, W, 26, rnd); return finish(c, [4, 4]);
}
function gravelTex() { // 1½" washed river gravel
  const W = 256, rnd = rng(29), [c, x] = canvas(W, W);
  x.fillStyle = "#6b6356"; x.fillRect(0, 0, W, W);
  const tones = ["#968b78", "#857a68", "#a39985", "#6f6555", "#9a8f7c", "#7d776a"];
  for (let i = 0; i < 2600; i++) { x.fillStyle = tones[Math.floor(rnd() * tones.length)]; x.beginPath(); x.ellipse(rnd() * W, rnd() * W, 1.5 + rnd() * 3.5, 1.2 + rnd() * 2.5, rnd() * 3, 0, 7); x.fill(); }
  grain(x, W, W, 14, rnd); return finish(c, [3, 3]);
}
function meadowTex() { // Lady Bird Legacy wildflower + native grass mix: straw/green grass with flower flecks
  const W = 512, rnd = rng(31), [c, x] = canvas(W, W);
  x.fillStyle = "#7d8250"; x.fillRect(0, 0, W, W);
  for (let i = 0; i < 9000; i++) { const g = rnd(); x.strokeStyle = g < 0.5 ? `rgba(${150 + rnd() * 40},${150 + rnd() * 30},${90 + rnd() * 30},0.5)` : `rgba(${90 + rnd() * 30},${115 + rnd() * 30},${60 + rnd() * 20},0.5)`; const px = rnd() * W, py = rnd() * W; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (rnd() - 0.5) * 4, py - 3 - rnd() * 6); x.stroke(); }
  const fl = ["#55639e", "#b0503a", "#c49f38", "#bdb8a8", "#7f5a8c"];
  for (let i = 0; i < 700; i++) { x.fillStyle = fl[Math.floor(rnd() * fl.length)]; x.beginPath(); x.arc(rnd() * W, rnd() * W, 1 + rnd() * 1.6, 0, 7); x.fill(); }
  return finish(c, [10, 10]);
}
// pool / spa interior: 2" glass mosaic, blended aqua tones with light grout (4' repeat)
function mosaicTex(seed, tones, grout, ft = 4, tile = 1 / 6) {
  const W = 512, ppf = W / ft, rnd = rng(seed), [c, x] = canvas(W, W), s = tile * ppf;
  x.fillStyle = grout; x.fillRect(0, 0, W, W);
  for (let y = 0; y < W - 0.5; y += s) for (let xx = 0; xx < W - 0.5; xx += s) {
    x.fillStyle = tones[Math.floor(rnd() * tones.length)]; x.fillRect(xx + 1, y + 1, s - 2, s - 2);
    x.fillStyle = `rgba(255,255,255,${0.05 + rnd() * 0.08})`; x.fillRect(xx + 1, y + 1, s - 2, (s - 2) * 0.35);
  }
  grain(x, W, W, 8, rnd); return finish(c, [ft, ft]);
}
// spa surface: aerated water over the jets (white bubble rings, transparent elsewhere)
function foamTex(jets, w, h) {
  const W = 512, H = Math.round(W * h / w), rnd = rng(41), [c, x] = canvas(W, H);
  x.clearRect(0, 0, W, H);
  for (const [u, v, r] of jets) {
    const R0 = r * W / w;
    for (let k = 0; k < 5; k++) { // a boil of overlapping irregular patches, brightest where the jet breaks the surface
      const cx = u * W + (rnd() - 0.5) * R0 * 0.6, cy = v * H + (rnd() - 0.5) * R0 * 0.6, R = R0 * (0.45 + rnd() * 0.5);
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, R); g.addColorStop(0, "rgba(250,253,253,0.42)"); g.addColorStop(0.6, "rgba(235,246,248,0.16)"); g.addColorStop(1, "rgba(235,246,248,0)");
      x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy, R, R * (0.7 + rnd() * 0.3), rnd() * 3, 0, 7); x.fill();
    }
    for (let i = 0; i < 90; i++) { const a = rnd() * 7, d = Math.pow(rnd(), 0.7) * R0; x.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.35})`; x.beginPath(); x.arc(u * W + Math.cos(a) * d, v * H + Math.sin(a) * d, 0.8 + rnd() * 2.2, 0, 7); x.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function corrugTex() { const W = 128, [c, x] = canvas(W, 16); for (let i = 0; i < W; i++) { const v = 150 + 40 * Math.sin(i / W * Math.PI * 2 * 8); x.fillStyle = `rgb(${v},${v + 3},${v + 6})`; x.fillRect(i, 0, 1, 16); } return finish(c, [2.7, 1]); }

export function siteMaterials() {
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, ...o });
  const SM = {
    deck: std({ map: paverTex(11, 1, 2, 8), roughness: 0.93 }),          // pool deck: sawn limestone pavers 12"×24" running bond
    paving: std({ map: paverTex(13, 2, 3, 12), roughness: 0.93 }),       // entry walk / motor-court landing: sawn limestone paving
    coping: std({ map: paverTex(17, 1, 3, 6, "#8a7c63"), roughness: 0.9 }),
    tread: std({ map: paverTex(37, 1.2, 4, 8, "#7a6c56"), roughness: 0.9 }),
    block: std({ map: blockTex(), roughness: 0.95 }),
    rock: std({ map: rockTex(), color: 0xcfc4ae, roughness: 0.97, flatShading: true }),
    gravel: std({ map: gravelTex(), roughness: 1 }),
    meadow: std({ map: meadowTex(), roughness: 1 }),
    chip: std({ map: null, color: 0x2c4f25, roughness: 0.95 }),
    white: std({ color: 0xd8d8d2, roughness: 0.6 }),
    flag: std({ color: 0xc8382c, roughness: 0.7, side: THREE.DoubleSide }),
    conc: std({ color: 0x77746c, roughness: 0.95 }),
    grate: std({ color: 0x2b2c2e, roughness: 0.5, metalness: 0.6 }),
    atrium: std({ color: 0x3a5a3a, roughness: 0.6 }),
    pipe: std({ color: 0x55585c, roughness: 0.6, metalness: 0.4 }),
    riprap: std({ color: 0x5e5a52, roughness: 1, flatShading: true }),
    steel: std({ map: corrugTex(), color: 0x9a9ea2, roughness: 0.5, metalness: 0.5 }),
    pot: std({ color: 0x9c8462, roughness: 0.85 }),                      // cast-stone planters, tan (L5.x symbol colour)
    soil: std({ color: 0x3f2f23, roughness: 1 }),
    fire: std({ color: 0x2a2523, emissive: 0x8a3a10, emissiveIntensity: 0.6, roughness: 1 }),
    chair: std({ color: 0x7e6249, roughness: 0.75 }),                    // stained cedar
    hole: std({ color: 0x141412, roughness: 1 }),
    edge: std({ color: 0x2a2826, roughness: 0.55, metalness: 0.5 }),
    mass: std({ color: 0x847e72, roughness: 0.9 }),
    massRoof: std({ color: 0x4a4d52, roughness: 0.8 }),
  };
  return SM;
}

/* ───────────── small geometry helpers on house.js's Buf ───────────── */
// solid prism: plan polygon from z0 to z1 (top cap + sides; bottom omitted)
export function prism(ctx, buf, poly, z0, z1, side = buf) {
  const { P, V3 } = ctx;
  const t = THREE.ShapeUtils.triangulateShape(poly.map(([x, y]) => new THREE.Vector2(x, y)), []);
  for (const [a, b, c] of t) buf.tri(P(poly[a][0], poly[a][1], z1), P(poly[b][0], poly[b][1], z1), P(poly[c][0], poly[c][1], z1), poly[a], poly[b], poly[c], V3(0, 1, 0));
  const ccw = THREE.ShapeUtils.isClockWise(poly.map(([x, y]) => new THREE.Vector2(x, y)));
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x0, y0] = poly[j], [x1, y1] = poly[i], L = Math.hypot(x1 - x0, y1 - y0); if (L < 1e-4) continue;
    let nx = (y1 - y0) / L, ny = -(x1 - x0) / L; if (ccw) { nx = -nx; ny = -ny; }
    const za = typeof z0 === "function" ? z0(x0, y0) : z0, zb = typeof z0 === "function" ? z0(x1, y1) : z0;
    side.quad(P(x0, y0, za), P(x1, y1, zb), P(x1, y1, z1), P(x0, y0, z1), [s, za], [s + L, zb], [s + L, z1], [s, z1], V3(nx, 0, ny));
    s += L;
  }
}
const rect = (cx, cy, ang, L, W) => { const c = Math.cos(ang), s = Math.sin(ang), h = L / 2, w = W / 2; return [[-h, -w], [h, -w], [h, w], [-h, w]].map(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c]); };
// wall along a polyline: thickness T, bottom follows zb(x,y), top zt(x,y) (or number); with cap
function wallLine(ctx, buf, cap, pts, T, zb, zt, step = 2) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / step));
    const ang = Math.atan2(y1 - y0, x1 - x0);
    for (let k = 0; k < n; k++) {
      const cx = x0 + (x1 - x0) * (k + 0.5) / n, cy = y0 + (y1 - y0) * (k + 0.5) / n;
      const top = typeof zt === "function" ? zt(cx, cy) : zt, bot = Math.min(zb(cx, cy), top - 0.5) - 0.4, CT = 0.25;
      prism(ctx, buf, rect(cx, cy, ang, L / n + 0.02, T), bot, top - CT, buf);
      // sawn limestone cap: 3" thick, 1½" overhang both faces, ¼" joints between the 2' stones
      prism(ctx, cap, rect(cx, cy, ang, L / n - 0.02, T + 0.25), top - CT, top, cap);
    }
  }
}
const growRect = (poly, e) => { const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]), x0 = Math.min(...xs) - e, x1 = Math.max(...xs) + e, y0 = Math.min(...ys) - e, y1 = Math.max(...ys) + e; return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; };
function lathe(profile, seg = 18) { return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg); }

/* ───────────── pancake boulders ───────────── */
// Quarried Texas limestone: an irregular, lumpy mass (multi-octave displacement, one side broken flatter) with a flat
// bed and top (the "pancake" bedding of Hill Country ledge stone), weathered rounded arrises and faint bedding lines on
// the sides. ysc 0.5 → ~2 wide, ~0.6 tall; riprap uses a chunkier, less bedded form.
function rockGeo(seed, detail = 2, { top = 0.6, bot = 0.7, ysc = 0.5, bed = 1, soft = 0 } = {}) {
  const rnd = rng(seed), W = Array.from({ length: 7 }, (_, i) => [new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), (1.1 + i * 0.85 + rnd() * 0.6) * 2.2, rnd() * 6.283, 0.15 / (1 + i * 0.75)]);
  const cut = new THREE.Vector3(rnd() - 0.5, (rnd() - 0.5) * 0.3, rnd() - 0.5).normalize(), cutD = 0.55 + rnd() * 0.25, ph = rnd() * 6.283, sx = 0.88 + rnd() * 0.2, sz = 0.78 + rnd() * 0.2;
  let g = new THREE.IcosahedronGeometry(1, detail); g.deleteAttribute("normal"); g.deleteAttribute("uv"); g = mergeVertices(g);
  const p = g.attributes.position, v = new THREE.Vector3(), th = (u) => Math.tanh(u);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); let n = 0; for (const [d, f, phs, a] of W) n += a * Math.sin(v.dot(d) * f + phs);
    v.multiplyScalar(1 + n);
    const c = v.dot(cut); if (c > cutD) v.addScaledVector(cut, (cutD - c) * 0.85); // a broken (split) face
    let y = v.y; y = y > 0 ? top * th(y / top) : -bot * th(-y / bot);   // flat bed and top
    const side = 1 - Math.min(1, Math.abs(y) / top);
    y += bed * 0.022 * Math.sin(y * 26 + ph) * side;                     // bedding lines on the faces
    p.setXYZ(i, v.x * sx, y * ysc, v.z * sz);
  }
  let sm = null; if (soft) { g.computeVertexNormals(); sm = g.toNonIndexed().attributes.normal; } // smooth normals, per corner
  g = g.toNonIndexed(); g.computeVertexNormals();
  if (sm) { const n = g.attributes.normal, w = new THREE.Vector3(); for (let i = 0; i < n.count; i++) { w.set(n.getX(i) * (1 - soft) + sm.getX(i) * soft, n.getY(i) * (1 - soft) + sm.getY(i) * soft, n.getZ(i) * (1 - soft) + sm.getZ(i) * soft).normalize(); n.setXYZ(i, w.x, w.y, w.z); } } // soften the facets of a coarse stone
  const uv = [], q = g.attributes.position; for (let i = 0; i < q.count; i++) uv.push(q.getX(i) * 0.9 + q.getY(i) * 0.4, q.getZ(i) * 0.9 + q.getY(i) * 0.4);
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
const pancakeGeo = (seed) => rockGeo(seed, 1, { soft: 0.45 }); // 80 faces (mobile budget: ~2,250 stones in the terrace walls)
// solid boxes in a local frame (site furniture, pins): [w, h, d] centred at [x, y, z], rotated by Euler [rx, ry, rz]
function boxPart(parts, [w, h, d], [x, y, z], [rx, ry, rz] = [0, 0, 0], bevel = 0) {
  const g = bevel ? roundBox(w, h, d, bevel) : new THREE.BoxGeometry(w, h, d);
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  parts.push(g.index ? g.toNonIndexed() : g);
}
// a box with its long edges eased (an 8-sided profile extruded along z): reads as milled lumber / sawn stone, not a raw cube
function roundBox(w, h, d, e) {
  const s = new THREE.Shape(), x = w / 2, y = h / 2, k = Math.min(e, x * 0.45, y * 0.45);
  s.moveTo(-x + k, -y); s.lineTo(x - k, -y); s.lineTo(x, -y + k); s.lineTo(x, y - k); s.lineTo(x - k, y); s.lineTo(-x + k, y); s.lineTo(-x, y - k); s.lineTo(-x, -y + k); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); return g;
}
// tapered limb between two points (open cylinder)
function limbPart(parts, a, b, r0, r1, seg = 7) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length(); if (L < 1e-4) return;
  const g = new THREE.CylinderGeometry(r1, r0, L, seg, 1, true).translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z); parts.push(g.toNonIndexed());
}
// Tree framework in crown units (crown radius 1, crown centre at y = Hn, half-height sq), instanced and scaled per tree:
// a live oak forks low into 3–5 wide-spreading scaffold limbs; the ornamental trees are multi-stemmed. Branches run up
// into the leaf cards, so the crown is carried by wood, not balanced on a pole.
function skeletonGeo(seed, kind, Hn, sq) {
  const rnd = rng(seed), parts = [], V = (x, y, z) => new THREE.Vector3(x, y, z);
  const limb = (a, b, r0, r1, bend) => {
    const m = a.clone().lerp(b, 0.5).add(V((rnd() - 0.5) * bend, (rnd() - 0.2) * bend, (rnd() - 0.5) * bend)), rm = (r0 + r1) / 2;
    limbPart(parts, a, m, r0, rm, 6); limbPart(parts, m, b, rm, r1, 5);
    for (let i = 0; i < 3; i++) { const s = m.clone().lerp(b, rnd() * 0.7), ang = rnd() * 6.283, e = s.clone().add(V(Math.cos(ang) * 0.38, 0.08 + rnd() * 0.3, Math.sin(ang) * 0.38)); limbPart(parts, s, e, rm * 0.45, r1 * 0.4, 4); }
  };
  const crownBot = Math.max(0.1, Hn - sq * 0.8);
  if (kind === "oak") {
    const r0 = 0.06, f = V((rnd() - 0.5) * 0.06, crownBot * (0.75 + rnd() * 0.15), (rnd() - 0.5) * 0.06);
    limbPart(parts, V(0, -0.2, 0), V(0, 0.04, 0), r0 * 1.6, r0 * 1.25, 9);   // root flare
    limbPart(parts, V(0, 0.04, 0), f, r0 * 1.25, r0, 9);
    const n = 3 + Math.floor(rnd() * 3), a0 = rnd() * 6.283;
    for (let i = 0; i < n; i++) { const a = a0 + i / n * 6.283 + (rnd() - 0.5) * 0.7, d = 0.55 + rnd() * 0.3; limb(f, V(Math.cos(a) * d, Hn + (rnd() - 0.35) * sq * 0.7, Math.sin(a) * d), r0 * 0.72, r0 * 0.16, 0.22); }
  } else {
    const n = kind === "olive" ? 2 + Math.floor(rnd() * 2) : 3 + Math.floor(rnd() * 2), r0 = kind === "olive" ? 0.065 : 0.045, a0 = rnd() * 6.283;
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * 6.283 + (rnd() - 0.5) * 0.8, lean = 0.14 + rnd() * 0.14, b0 = V(Math.cos(a) * 0.04, -0.1, Math.sin(a) * 0.04);
      const k = V(Math.cos(a) * lean * 0.6 + (rnd() - 0.5) * 0.05, crownBot * 0.5, Math.sin(a) * lean * 0.6 + (rnd() - 0.5) * 0.05), f = V(Math.cos(a) * lean * 1.5, crownBot * (0.9 + rnd() * 0.2), Math.sin(a) * lean * 1.5);
      limbPart(parts, b0, k, r0, r0 * 0.85, 7); limbPart(parts, k, f, r0 * 0.85, r0 * 0.68, 7);
      for (let j = 0; j < 2; j++) { const b = a + (j - 0.5) * 1.3 + (rnd() - 0.5) * 0.5, d = 0.45 + rnd() * 0.35; limb(f, V(Math.cos(b) * d, Hn + (rnd() - 0.25) * sq * 0.7, Math.sin(b) * d), r0 * 0.55, r0 * 0.14, 0.18); }
    }
  }
  const g = mergeGeometries(parts); parts.forEach((x) => x.dispose()); return g;
}

// Interpolated level field for regions that span a grade change (boulder bands, planted banks): each cell takes the
// level between its highest and lowest neighbouring surface, weighted by its distance to each side.
export function slopeField(targets, others, natural, cellFt = 2) {
  const all = targets.flatMap((t) => t.rings[0]);
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), PAD = 16;
  const x0 = Math.min(...xs) - PAD, y0 = Math.min(...ys) - PAD, nx = Math.ceil((Math.max(...xs) + PAD - x0) / cellFt) + 1, ny = Math.ceil((Math.max(...ys) + PAD - y0) / cellFt) + 1;
  const N = nx * ny, own = new Int16Array(N).fill(-1), oz = new Float32Array(N).fill(NaN), F = new Float32Array(N).fill(NaN);
  const fill = (rings, cb) => {
    const ry = rings[0].map((p) => p[1]);
    const j0 = Math.max(0, Math.floor((Math.min(...ry) - y0) / cellFt)), j1 = Math.min(ny - 1, Math.ceil((Math.max(...ry) - y0) / cellFt));
    for (let j = j0; j <= j1; j++) {
      const y = y0 + j * cellFt, X = [];
      for (const rg of rings) for (let e = 0, f = rg.length - 1; e < rg.length; f = e++) { const [ax, ay] = rg[f], [bx, by] = rg[e]; if ((ay > y) !== (by > y)) X.push(ax + ((y - ay) * (bx - ax)) / (by - ay)); }
      X.sort((a, b) => a - b);
      for (let t = 0; t + 1 < X.length; t += 2) { const i0 = Math.max(0, Math.ceil((X[t] - x0) / cellFt)), i1 = Math.min(nx - 1, Math.floor((X[t + 1] - x0) / cellFt)); for (let i = i0; i <= i1; i++) cb(j * nx + i, x0 + i * cellFt, y); }
    }
  };
  for (const pd of others) fill(pd.rings, (k, x, y) => { const z = pd.z(x, y); oz[k] = isNaN(oz[k]) ? z : Math.min(oz[k], z); });
  targets.forEach((t, ti) => fill(t.rings, (k) => { own[k] = ti; }));
  const R = Math.ceil(14 / cellFt), lip = new Float32Array(N);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; if (own[k] < 0) continue;
    let zHi = -1e9, pLo = 1e9, nLo = 1e9; const cand = [];
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue; const kk = jj * nx + ii; if (own[kk] >= 0) continue;
      const d = Math.hypot(di, dj) * cellFt; if (d > R * cellFt) continue;
      const pad = !isNaN(oz[kk]), z = pad ? oz[kk] : natural(x0 + ii * cellFt, y0 + jj * cellFt);
      cand.push(d, z, pad); if (pad && z > zHi) zHi = z; if (pad) pLo = Math.min(pLo, z); else nLo = Math.min(nLo, z);
    }
    if (!cand.length) { F[k] = natural(x0 + i * cellFt, y0 + j * cellFt); continue; }
    if (zHi < -1e8) zHi = Math.max(...cand.filter((_, c) => c % 3 === 1));
    // the low side is the lower terrace / drive when there is one, open grade only where nothing is built below
    const usePad = pLo < zHi - 0.6, zLo = usePad ? pLo : Math.min(nLo, zHi);
    let dHi = 1e9, dLo = 1e9;
    for (let c = 0; c < cand.length; c += 3) { const z = cand[c + 1]; if (cand[c + 2] && z > zHi - 0.6 && cand[c] < dHi) dHi = cand[c]; if ((usePad ? cand[c + 2] : true) && z < zLo + 0.6 && cand[c] < dLo) dLo = cand[c]; }
    if (dHi > 1e8) dHi = R * cellFt;
    // distances to the cell beside each side, so the field reaches each side's level at its edge (no step down at the toe)
    const da = Math.max(0, dHi - cellFt), db = Math.max(0, dLo - cellFt), t = da + db > 1e-6 ? da / (da + db) : 0.5; F[k] = zHi + (zLo - zHi) * Math.pow(t, 1.3); lip[k] = 1 - t;
  }
  // the graded surface itself: a membrane (Laplace) solve held at the level of every surface it meets, so a bank always
  // starts at the terrace / green / bed edge above it and lands on the one below (no raw step at either edge), and a bed
  // that lies inside one terrace is simply level with it. Along open edges (nothing built beside it) the surface runs
  // out level and the site fill grades away from it (2:1 after the shoulder, house.js). The old distance blend is the
  // starting guess; the membrane spreads each drop across the whole width of the bank instead of piling it at one edge.
  const G = F.slice(), fix = new Float32Array(N).fill(NaN);
  for (let k = 0; k < N; k++) if (own[k] < 0 && !isNaN(oz[k])) { fix[k] = oz[k]; G[k] = oz[k]; }
  const nb4 = [1, -1, nx, -nx];
  for (let it = 0; it < 600; it++) {
    let dmax = 0;
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i; if (own[k] < 0) continue;
      let s = 0, n = 0; for (const o of nb4) { const kk = k + o; if (own[kk] >= 0) { s += G[kk]; n++; } else if (!isNaN(fix[kk])) { s += fix[kk]; n++; } }
      if (!n) continue; const nv = G[k] + 1.85 * (s / n - G[k]); dmax = Math.max(dmax, Math.abs(nv - G[k])); G[k] = nv;
    }
    if (dmax < 0.002) break;
  }
  const at = (arr, x, y) => {
    const fx = (x - x0) / cellFt, fy = (y - y0) / cellFt, i = Math.max(0, Math.min(nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(ny - 2, Math.floor(fy))), u = fx - i, v = fy - j;
    const ok = arr === G ? (kk) => own[kk] >= 0 || !isNaN(fix[kk]) : (kk) => own[kk] >= 0; // the field reaches its neighbours' level at the shared edge
    let s = 0, w = 0; for (const [di, dj, ww] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) { const kk = (j + dj) * nx + i + di; if (ok(kk) && !isNaN(arr[kk])) { s += arr[kk] * ww; w += ww; } }
    if (w > 0) return s / w;
    let best = null, bd = 1e9; for (let dj = -2; dj <= 3; dj++) for (let di = -2; di <= 3; di++) { const kk = (j + dj) * nx + i + di; if (kk < 0 || kk >= N || own[kk] < 0) continue; const d = (di - u) ** 2 + (dj - v) ** 2; if (d < bd) { bd = d; best = arr[kk]; } }
    return best ?? natural(x, y);
  };
  return { z: (x, y) => at(G, x, y), lip: (x, y) => at(lip, x, y) };
}

/* ───────────── pool, spa deck, stairs, feature wall, pots ───────────── */
export function buildPool(ctx) {
  const { P, V3, Buf, addMesh, G, M, Q, SM, model, ground, inPoly, polyArea } = ctx;
  const pl = model.site.pool, DECK = pl.deck, WL = DECK - 0.45, COP = DECK + 0.04;
  // deck: sawn limestone pavers, deck rectangle minus pool + spa + feature wall
  {
    const deck = model.site.deck, hole = pl.deckHole, b = new Buf();
    const t = THREE.ShapeUtils.triangulateShape(deck.map(([x, y]) => new THREE.Vector2(x, y)), [hole.map(([x, y]) => new THREE.Vector2(x, y))]);
    const all = [...deck, ...hole];
    for (const [a, bb, c] of t) b.tri(P(all[a][0], all[a][1], DECK), P(all[bb][0], all[bb][1], DECK), P(all[c][0], all[c][1], DECK), all[a], all[bb], all[c], V3(0, 1, 0));
    addMesh(G.landscape, b.geo(), SM.deck, `Pool deck · sawn limestone pavers ≈${Math.round(polyArea(deck) - polyArea(hole)).toLocaleString()} SF (Strata L5.2 / L6.0 materials key)`, { cast: false });
    Q.poolDeckSF = polyArea(deck) - polyArea(hole);
    const cb = new Buf();
    const t2 = THREE.ShapeUtils.triangulateShape(pl.coping.map(([x, y]) => new THREE.Vector2(x, y)), [pl.water.map(([x, y]) => new THREE.Vector2(x, y))]);
    const all2 = [...pl.coping, ...pl.water];
    for (const [a, bb, c] of t2) cb.tri(P(all2[a][0], all2[a][1], COP), P(all2[bb][0], all2[bb][1], COP), P(all2[c][0], all2[c][1], COP), all2[a], all2[bb], all2[c], V3(0, 1, 0));
    addMesh(G.landscape, cb.geo(), SM.coping, "Pool coping · sawn limestone, 12\" (L5.2)", { cast: false });
  }
  // interior: tanning ledge, 3 entry steps, 3'-6" floor sloping to a 6'-6" deep end, a 3' bench strip; tiled shell
  const W = pl.water, [lx0, lx1] = pl.ledge, [s1, s2, s3] = pl.steps, bn = pl.bench;
  const floorAt = (x, y) => {
    if (y > bn[1] - 1e-6 && x > bn[0] && x < bn[2]) return WL - 1.5;            // bench strip
    if (x < lx1) return WL - 1.0;                                                // tanning ledge (sun shelf)
    if (x < s2) return WL - 1.6; if (x < s3) return WL - 2.2;                    // entry steps
    if (x < 25) return WL - 3.5; if (x < 36) return lerp(WL - 3.5, WL - 6.5, (x - 25) / 11); return WL - 6.5;
  };
  const xsK = new Set(W.map((p) => p[0]).concat([lx1, s2, s3, 25, 36])), ysK = new Set(W.map((p) => p[1]));
  const densify = (arr) => { const s = [...arr].sort((a, b) => a - b), o = []; for (let i = 0; i < s.length; i++) { o.push(s[i]); if (i + 1 < s.length) { const n = Math.ceil((s[i + 1] - s[i]) / 2.5); for (let k = 1; k < n; k++) o.push(s[i] + (s[i + 1] - s[i]) * k / n); } } return o.filter((v, i) => !i || v - o[i - 1] > 1e-3); };
  const XS = densify(xsK), YS = densify(ysK), nx = XS.length - 1, ny = YS.length - 1;
  const inside = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && inPoly((XS[i] + XS[i + 1]) / 2, (YS[j] + YS[j + 1]) / 2, W);
  const cz = (i, j, x, y) => floorAt(lerp(x, (XS[i] + XS[i + 1]) / 2, 0.002), lerp(y, (YS[j] + YS[j + 1]) / 2, 0.002));
  const sh = new Buf(), band = new Buf(), RIMZ = DECK - 0.05;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!inside(i, j)) continue;
    const xa = XS[i], xb = XS[i + 1], ya = YS[j], yb = YS[j + 1];
    sh.quad(P(xa, ya, cz(i, j, xa, ya)), P(xb, ya, cz(i, j, xb, ya)), P(xb, yb, cz(i, j, xb, yb)), P(xa, yb, cz(i, j, xa, yb)), [xa, ya], [xb, ya], [xb, yb], [xa, yb], V3(0, 1, 0));
    // four sides: wall up to the coping where the neighbour is outside, a riser where the neighbour floor differs
    for (const [di, dj, ex0, ey0, ex1, ey1, nn] of [[-1, 0, xa, ya, xa, yb, [1, 0]], [1, 0, xb, ya, xb, yb, [-1, 0]], [0, -1, xa, ya, xb, ya, [0, 1]], [0, 1, xa, yb, xb, yb, [0, -1]]]) {
      const za = cz(i, j, ex0, ey0), zb = cz(i, j, ex1, ey1), ua = ex0 === ex1 ? ey0 : ex0, ub = ex0 === ex1 ? ey1 : ex1; // world-feet u so the mosaic runs on across cells
      if (!inside(i + di, j + dj)) {
        sh.quad(P(ex0, ey0, za), P(ex1, ey1, zb), P(ex1, ey1, RIMZ), P(ex0, ey0, RIMZ), [ua, za], [ub, zb], [ub, RIMZ], [ua, RIMZ], V3(nn[0], 0, nn[1]));
        const ox = nn[0] * 0.012, oy = nn[1] * 0.012, b0 = WL - 0.5; // 6" waterline tile band just proud of the shell
        band.quad(P(ex0 + ox, ey0 + oy, b0), P(ex1 + ox, ey1 + oy, b0), P(ex1 + ox, ey1 + oy, RIMZ), P(ex0 + ox, ey0 + oy, RIMZ), [ua, b0], [ub, b0], [ub, RIMZ], [ua, RIMZ], V3(nn[0], 0, nn[1]));
        continue;
      }
      const ii = i + di, jj = j + dj, na = cz(ii, jj, ex0, ey0), nb2 = cz(ii, jj, ex1, ey1);
      if (na > za + 0.01 || nb2 > zb + 0.01) sh.quad(P(ex0, ey0, za), P(ex1, ey1, zb), P(ex1, ey1, nb2), P(ex0, ey0, na), [ua, za], [ub, zb], [ub, nb2], [ua, na], V3(nn[0], 0, nn[1]));
    }
  }
  const tileM = new THREE.MeshStandardMaterial({ map: mosaicTex(43, ["#3f9fb8", "#4aa9c0", "#3592ad", "#57b3c6", "#2f8aa6", "#46a4bb"], "#cfe3e6"), roughness: 0.35 });
  const bandM = new THREE.MeshStandardMaterial({ map: mosaicTex(47, ["#1f4f63", "#25596d", "#1a4558", "#2c6478", "#18404f"], "#9fb4b8", 4, 1 / 4), roughness: 0.25 });
  addMesh(G.landscape, sh.geo(), tileM, "Pool shell · 2\" glass mosaic tile: tanning ledge, 3 entry steps, 3'-6\"→6'-6\" floor, 3' bench (Strata L0.0 / L5.2)", { cast: false });
  addMesh(G.landscape, band.geo(), bandM, "Pool waterline tile · 6\" band below the coping", { cast: false });
  const wb = new Buf(); { const t = THREE.ShapeUtils.triangulateShape(W.map(([x, y]) => new THREE.Vector2(x, y)), []); for (const [a, b, c] of t) wb.tri(P(W[a][0], W[a][1], WL), P(W[b][0], W[b][1], WL), P(W[c][0], W[c][1], WL), W[a], W[b], W[c], V3(0, 1, 0)); }
  Q.poolSF = polyArea(W);
  const pw = new THREE.MeshPhysicalMaterial({ color: 0x58afc2, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.82, depthWrite: false, clearcoat: 0.25, clearcoatRoughness: 0.1, specularIntensity: 0.45, envMapIntensity: 0.55, map: M.water.map }); // a tinted body: the tiled shell reads through it, the sky glare does not wash it out
  const wm = addMesh(G.landscape, wb.geo(), pw, `Pool · ≈${Math.round(Q.poolSF)} SF water, ≈51' × 14' + bench (Strata L0.0 / L5.2 — landscape set governs)`, { cast: false }); if (wm) wm.renderOrder = 4;
  // feature wall / spillway along the east coping (red bar on L0.0 / L5.2): limestone wall with a sheer descent into the pool
  {
    const [fx0, fy0, fx1, fy1] = pl.featureWall, TOP = DECK + 2.0, b = new Buf(), c = new Buf();
    prism(ctx, c, [[fx0, fy0], [fx1, fy0], [fx1, fy1], [fx0, fy1]], (x, y) => Math.min(WL - 3.5, ground(x, y) - 0.4), TOP - 0.17, b); // down to grade: its north end is part of the terrace edge
    prism(ctx, c, [[fx0 - 0.15, fy0], [fx1 + 0.1, fy0], [fx1 + 0.1, fy1], [fx0 - 0.15, fy1]], TOP - 0.17, TOP);
    addMesh(G.landscape, b.geo(), M.stone, "Raised feature wall · limestone, east end of pool + spa (L0.0 / L5.2)");
    addMesh(G.landscape, c.geo(), SM.coping, "Feature wall cap · sawn limestone");
    const s = new Buf(), x = fx0 - 0.17; const za = TOP - 0.3;
    s.quad(P(x, -51.0, WL), P(x, -40.1, WL), P(x - 0.05, -40.1, za), P(x - 0.05, -51.0, za), [0, 0], [1, 0], [1, 1], [0, 1], V3(-1, 0, 0));
    const sm = addMesh(G.landscape, s.geo(), M.water, "Spillway · sheet descent from the feature wall", { cast: false }); if (sm) sm.renderOrder = 5;
  }
  // outer (north) edge of the pool terrace: the pool shell and the deck strip east of the feature wall sit on the terrace
  // retaining wall (sawn limestone block, as the rest of the L5.2 terrace face), from the coping down to grade; the coping
  // returns over its face (12" sawn limestone, 1" overhang). House.js walls the deck pad itself; the pool hole has no pad edge.
  {
    const [fx0, , fx1] = pl.featureWall, YN = Math.min(...pl.coping.map((p) => p[1])) - 0.13, XW = Math.min(...pl.coping.map((p) => p[0])), XE = Math.max(...model.site.deck.map((p) => p[0]));
    const face = new Buf(), cop = new Buf(), base = (x) => Math.min(ground(x, YN - 1.5), ground(x, YN), WL - 7) - 0.4;
    const run = (x0, x1, top, T) => {
      const n = Math.max(1, Math.ceil((x1 - x0) / 2));
      for (let k = 0; k < n; k++) {
        const a = x0 + (x1 - x0) * k / n, b = x0 + (x1 - x0) * (k + 1) / n, za = base(a), zb = base(b);
        face.quad(P(a, YN, za), P(b, YN, zb), P(b, YN, top), P(a, YN, top), [a, za], [b, zb], [b, top], [a, top], V3(0, 0, -1));
      }
      for (const [x, s] of [[x0, -1], [x1, 1]]) face.quad(P(x, YN, base(x)), P(x, YN + T, base(x)), P(x, YN + T, top), P(x, YN, top), [YN, base(x)], [YN + T, base(x)], [YN + T, top], [YN, top], V3(s, 0, 0));
      face.quad(P(x0, YN, top), P(x1, YN, top), P(x1, YN + T, top), P(x0, YN + T, top), [x0, YN], [x1, YN], [x1, YN + T], [x0, YN + T], V3(0, 1, 0));
    };
    run(XW, fx0, COP - 0.17, 1.0);                 // under the pool coping (shell wall is 1'-1" further in)
    run(fx1, XE, DECK + 0.06, 0.6);                // deck strip between the feature wall and the east stairs
    prism(ctx, cop, [[XW - 0.08, YN - 0.08], [fx0, YN - 0.08], [fx0, YN + 0.1], [XW - 0.08, YN + 0.1]], COP - 0.17, COP); // coping nosing over the wall face
    cop.quad(P(XW - 0.08, YN - 0.08, COP - 0.17), P(fx0, YN - 0.08, COP - 0.17), P(fx0, YN + 0.1, COP - 0.17), P(XW - 0.08, YN + 0.1, COP - 0.17), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, -1, 0));
    addMesh(G.landscape, face.geo(), SM.block, "Pool terrace retaining wall · sawn limestone block under the north coping, down to grade (Strata L5.2)");
    addMesh(G.landscape, cop.geo(), SM.coping, "Pool coping · sawn limestone nosing over the terrace wall (L5.2)", { cast: false });
  }
  // raised spa (shell, basin and water are built in house.js at RIM = DECK + 1.6, water 4" below the rim): waterline tile
  // band inside the basin and the aerated water over the bench jets, so it reads as a hot tub rather than a second pool
  {
    const [ix0, iy0, ix1, iy1] = pl.spa.inner, RIM = DECK + 1.6, SWL = RIM - 0.35, w = ix1 - ix0, h = iy1 - iy0, sb = new Buf(), o = 0.012;
    const C4 = [[ix0 + o, iy0 + o], [ix1 - o, iy0 + o], [ix1 - o, iy1 - o], [ix0 + o, iy1 - o]], cx = (ix0 + ix1) / 2, cy = (iy0 + iy1) / 2;
    for (let i = 0, j = 3; i < 4; j = i++) {
      const [x0, y0] = C4[j], [x1, y1] = C4[i], ua = x0 === x1 ? y0 : x0, ub = x0 === x1 ? y1 : x1, nx = cx - (x0 + x1) / 2, ny = cy - (y0 + y1) / 2, L = Math.hypot(nx, ny);
      sb.quad(P(x0, y0, SWL - 0.45), P(x1, y1, SWL - 0.45), P(x1, y1, RIM - 0.17), P(x0, y0, RIM - 0.17), [ua, SWL - 0.45], [ub, SWL - 0.45], [ub, RIM - 0.17], [ua, RIM - 0.17], V3(nx / L, 0, ny / L));
    }
    addMesh(G.landscape, sb.geo(), bandM, "Spa waterline tile · 6\" band", { cast: false });
    const jets = [];
    for (const u of [0.22, 0.5, 0.78]) jets.push([u, 0.09, 1.0], [u, 0.91, 1.0]);
    for (const v of [0.33, 0.67]) jets.push([0.09, v, 1.0], [0.91, v, 1.0]);
    jets.push([0.5, 0.5, 1.3]);
    const fm = new THREE.MeshStandardMaterial({ map: foamTex(jets, w, h), transparent: true, depthWrite: false, roughness: 0.3 });
    const fb = new Buf(); fb.quad(P(ix0, iy0, SWL + 0.02), P(ix1, iy0, SWL + 0.02), P(ix1, iy1, SWL + 0.02), P(ix0, iy1, SWL + 0.02), [0, 1], [1, 1], [1, 0], [0, 0], V3(0, 1, 0));
    const fmm = addMesh(G.landscape, fb.geo(), fm, `Spa jets · ${jets.length - 1} bench jets + floor bubbler, aerated water (Strata L0.0 / L5.2)`, { cast: false }); if (fmm) fmm.renderOrder = 6;
  }
  // stairs: east (2 flights + landing, ~20 risers) down to the walking-zone terrace; NW (10 risers); house → deck steps
  const tr = new Buf(), trS = new Buf();
  // each step: a block riser body under a 2" sawn limestone tread with a ¾" nosing proud of the riser (shadow line)
  const tread = (poly, top, bot) => { prism(ctx, trS, poly, typeof bot === "function" ? (x, y) => Math.min(bot(x, y), top - 0.3) : Math.min(bot, top - 0.3), top - 0.17, trS); prism(ctx, tr, growRect(poly, 0.065), top - 0.17, top, tr); };
  { const e = pl.stairsE, xm = (e.x0 + e.x1) / 2, [f1, f2] = e.flights, zB = ctx.surfZ(xm, f2[1] - 2.5), n = f1[2] + f2[2], r = (DECK - zB) / (n + 1);
    let k = 0;
    for (const [za, zb, nn] of [f1, f2]) { const run = (zb - za) / nn; for (let t = 0; t < nn; t++, k++) { const top = DECK - (k + 1) * r; tread([[e.x0, za + run * t], [e.x1, za + run * t], [e.x1, za + run * (t + 1)], [e.x0, za + run * (t + 1)]], top, Math.min(ground(xm, za + run * t), top) - 0.6); } if (za === f1[0]) { const top = DECK - k * r; tread([[e.x0, f1[1]], [e.x1, f1[1]], [e.x1, f2[0]], [e.x0, f2[0]]], top, Math.min(ground(xm, f1[1]), top) - 0.6); } }
    Q.landStairSF = (Q.landStairSF || 0) + (e.x1 - e.x0) * Math.abs(f2[1] - f1[0]);
  }
  { const s = pl.stairsNW, xm = (s.x0 + s.x1) / 2, zB = ctx.surfZ(xm, s.z1 - 1.5), r = (DECK - zB) / (s.n + 1), run = (s.z1 - s.z0) / s.n;
    for (let t = 0; t < s.n; t++) { const top = DECK - (t + 1) * r, za = s.z0 + run * t; tread([[s.x0, za], [s.x1, za], [s.x1, za + run], [s.x0, za + run]], top, Math.min(ground(xm, za), top) - 0.6); }
    Q.landStairSF += (s.x1 - s.x0) * Math.abs(s.z1 - s.z0);
  }
  for (const [x0, x1] of pl.stepsS) [[-22.2, -23.35, -0.33], [-23.35, -24.5, -0.67]].forEach(([za, zb, top]) => tread([[x0, za], [x1, za], [x1, zb], [x0, zb]], top, DECK - 0.4));
  { const [x0, x1] = pl.stepsW, d = (x1 - x0) / 3, n = 11, ya = -52.2, yb = -24.5, bot = (x, y) => Math.min(DECK - 0.4, ground(x, y) - 0.4); // carried down to grade where the terrace edge falls away (no see-through under the deck)
    [[-0.25, 0], [-0.5, 1], [-0.75, 2]].forEach(([top, k]) => { for (let j = 0; j < n; j++) { const y0 = ya + (yb - ya) * j / n, y1 = ya + (yb - ya) * (j + 1) / n; tread([[x0 + d * k, y0], [x0 + d * (k + 1), y0], [x0 + d * (k + 1), y1], [x0 + d * k, y1]], top, bot); } }); }
  addMesh(G.landscape, tr.geo(), SM.tread, "Pool-deck stairs · sawn limestone treads (L5.2): east 2 flights ≈20 risers, north-west 10 risers, steps at the house");
  addMesh(G.landscape, trS.geo(), SM.block, "Stair risers / cheeks · limestone block");
  // pots on the deck
  potSet(ctx, pl.pots.map(([x, y, d]) => [x, y, d, DECK]), "Decorative planter · pool deck (L5.2)");
  return { DECK, WL };
}

// round cast-stone pots with soil and a mounded plant
export function potSet(ctx, list, label) {
  const { G, SM } = ctx;
  if (!list.length) return;
  // cast-stone urn: recessed foot, tapered body, a rolled lip with a drip edge, the inner wall down to the soil
  const pot = lathe([[0.001, 0], [0.33, 0], [0.34, 0.02], [0.32, 0.05], [0.33, 0.07], [0.37, 0.09], [0.47, 0.78], [0.485, 0.8], [0.5, 0.81], [0.53, 0.84], [0.54, 0.9], [0.53, 0.955], [0.505, 0.975], [0.47, 0.975], [0.455, 0.95], [0.45, 0.88]], 36);
  const soil = new THREE.CircleGeometry(0.455, 24).rotateX(-Math.PI / 2).translate(0, 0.885, 0);
  // planting: a fountain of fine, arching blades (Mexican feather grass / sotol habit), not a clipped ball
  const plant = geoOf(bladeHabit(rng(4711), "sotol", 70, 0.75, C(0x7f9466), C(0xa9b182), 0.35)).scale(0.62, 0.95, 0.62).translate(0, 0.88, 0);
  const plantM = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const im = [new THREE.InstancedMesh(pot, SM.pot, list.length), new THREE.InstancedMesh(soil, SM.soil, list.length), new THREE.InstancedMesh(plant, plantM, list.length)];
  const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  list.forEach(([x, y, d, z], i) => { const h = d * 0.9; m4.compose(v.set(x, z, y), q, s.set(d, h, d)); for (const m of im) m.setMatrixAt(i, m4); });
  im.forEach((m, k) => { m.castShadow = k !== 1; m.receiveShadow = true; G.landscape.add(ctx.pick(m, k === 0 ? `${label} · ${list.length} cast-stone pots` : k === 2 ? "Planter plantings" : "Planter soil")); });
}

/* ───────────── pancake-boulder walls ───────────── */
export function buildBands(ctx, bandPads, segs = []) {
  const { G, SM, Q, ground, inPoly } = ctx;
  if (!bandPads.length && !segs.length) return;
  const rnd = rng(4242), geos = [pancakeGeo(3), pancakeGeo(7), pancakeGeo(11)], lists = [[], [], []];
  const inBand = (pd, x, y) => { if (!inPoly(x, y, pd.rings[0])) return false; for (const h of pd.rings.slice(1)) if (inPoly(x, y, h)) return false; return true; };
  let face = 0;
  for (const pd of bandPads) {
    const r0 = pd.rings[0], xs = r0.map((p) => p[0]), ys = r0.map((p) => p[1]), S = 2.1;
    for (let y = Math.min(...ys) + S / 2; y < Math.max(...ys); y += S) for (let x = Math.min(...xs) + S / 2 + (Math.round(y / S) % 2) * S / 2; x < Math.max(...xs); x += S) {
      const jx = x + (rnd() - 0.5) * 0.7, jy = y + (rnd() - 0.5) * 0.7;
      if (!inBand(pd, jx, jy)) continue;
      const h = pd.z(jx, jy);
      let lo = h; for (const [dx, dy] of [[S, 0], [-S, 0], [0, S], [0, -S], [S, S], [-S, -S], [S, -S], [-S, S]]) { const xx = jx + dx, yy = jy + dy; lo = Math.min(lo, inBand(pd, xx, yy) ? pd.z(xx, yy) : Math.max(ground(xx, yy), h - 1.2)); } // a taller drop at the band's open edge is its battered outer face (below)
      const base = Math.max(Math.min(lo, ground(jx, jy)), h - 1.7) - 0.5; face += Math.max(0, h - lo) * S;
      let c = h; // stack from the top down: big flat stones, smaller toward the top course
      for (let n = 0; c > base && n < 30; n++) {
        const t = 0.7 + rnd() * 0.5, w = (1.25 + rnd() * 0.75) * (n === 0 ? 0.9 : 1.05);
        lists[Math.floor(rnd() * 3)].push([jx + (rnd() - 0.5) * 0.5, c - t * 0.45, jy + (rnd() - 0.5) * 0.5, w, t, w * (0.75 + rnd() * 0.3), rnd() * Math.PI * 2, (rnd() - 0.5) * 0.12]);
        c -= t * 0.82;
      }
    }
  }
  // a band's edge over open, lower ground (the last wall of a flight, L4.0 detail 3 / 4: down to existing grade) is a
  // continuous battered face along the edge, like the terrace edges below, not a row of separate stacks
  for (const pd of bandPads) for (const rg of pd.rings) for (let e = 0, f = rg.length - 1; e < rg.length; f = e++) {
    const [ax, ay] = rg[f], [bx, by] = rg[e], L = Math.hypot(bx - ax, by - ay); if (L < 0.05) continue;
    const n = Math.max(1, Math.ceil(L / 2)), ux = (bx - ax) / L, uy = (by - ay) / L;
    for (let k = 0; k < n; k++) {
      const a = [ax + (bx - ax) * k / n, ay + (by - ay) * k / n], b = [ax + (bx - ax) * (k + 1) / n, ay + (by - ay) * (k + 1) / n], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const o = inBand(pd, m[0] - uy * 0.4, m[1] + ux * 0.4) ? [uy, -ux] : [-uy, ux], out = (p) => [p[0] + o[0] * 1.2, p[1] + o[1] * 1.2];
      if (ctx.landAt && ctx.landAt(...out(m))) continue; // another surface beside it: the band only spans between the two
      const za = pd.z(...a), zb = pd.z(...b), ga = ground(...out(a)), gb = ground(...out(b)); if (za - ga < 1.2 && zb - gb < 1.2) continue;
      segs.push([a, b, za, zb, ga, gb, o]); face += (L / n) * Math.max(0, (za - ga + zb - gb) / 2 - 1.2);
    }
  }
  // retaining edges of terraces / beds that face lower grade: a battered stack, big stones at the base tapering up
  for (const [a, b, za, zb, ga, gb, o] of segs) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 1.9));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, top = za + (zb - za) * t + 0.2, base = Math.min(ga + (gb - ga) * t, top - 0.6) - 0.5;
      let c = top;
      for (let m = 0; c > base && m < 30; m++) {
        const depth = top - c, th = 0.75 + rnd() * 0.5, w = (1.15 + rnd() * 0.6) * (1 + Math.min(0.6, depth * 0.06)), off = 0.45 - (top - base - depth) * 0.16 + (rnd() - 0.5) * 0.25; // face at the edge, upper courses step back into the bank
        lists[Math.floor(rnd() * 3)].push([x + o[0] * off + (rnd() - 0.5) * 0.4, c - th * 0.45, y + o[1] * off + (rnd() - 0.5) * 0.4, w, th, w * (0.75 + rnd() * 0.3), rnd() * Math.PI * 2, (rnd() - 0.5) * 0.1]);
        c -= th * 0.85;
      }
    }
  }
  ctx.rocks = lists.flat().map(([x, y, z, sx, sy]) => [x, z, y + sy * 0.62, sx * 0.85]); // [x, plan y, top, radius]: planting keeps off them
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
  lists.forEach((L, k) => {
    if (!L.length) return;
    const im = new THREE.InstancedMesh(geos[k], SM.rock, L.length);
    const col = new THREE.Color();
    L.forEach(([x, y, z, sx, sy, sz, ry, tilt], i) => { q.setFromEuler(e.set(tilt, ry, tilt * 0.6)); m4.compose(v.set(x, y, z), q, s.set(sx, sy * 2, sz)); im.setMatrixAt(i, m4); const f = 0.72 + rnd() * 0.26; im.setColorAt(i, col.setRGB(f, f * (0.97 + rnd() * 0.04), f * (0.92 + rnd() * 0.06))); });
    im.castShadow = true; im.receiveShadow = true;
    G.landscape.add(ctx.pick(im, "Limestone pancake boulder retaining wall · dry-stacked, stepping down between terraces (Strata L4.0 details 3-5, L6.0)"));
  });
  Q.landWallSF = (Q.landWallSF || 0) + face; Q.bandWallSF = face; // breakdown (QC): pancake-boulder bands
  Q.boulders = lists.reduce((a, l) => a + l.length, 0);
}

/* ───────────── planting: one InstancedMesh per species, forms by habit ───────────── */
const C = (h) => new THREE.Color(h);
// habit, base colour, accent colour, accent share, height/spread ratio, trunk share, cards / blades
const SPECIES = {
  "Live oak": ["tree", 0x4d5f36, 0x3c4d2a, 0.3, 0.55, 0.36, 900],
  "Mission olive": ["tree", 0x8b9575, 0x737f5e, 0.4, 0.9, 0.45, 420],
  "Texas redbud": ["tree", 0x8f6f73, 0x6f7a4f, 0.35, 0.8, 0.42, 420],      // spring bloom, desaturated rose with new leaf
  "Texas mountain laurel": ["tree", 0x3f5a33, 0x7c6f9c, 0.16, 0.95, 0.3, 320],
  "Anacacho orchid": ["tree", 0x7b9658, 0xe4e0d4, 0.25, 0.8, 0.38, 360],
  "Bush germander": ["mound", 0x98a593, 0x8f93b8, 0.12, 0.65, 0, 90],
  "Beautyberry": ["mound", 0x5d7a3d, 0x7d4f8a, 0.14, 0.8, 0, 90],
  "Pride of Barbados": ["mound", 0x587a36, 0xd0632c, 0.34, 0.9, 0, 110],
  "Gregg's mistflower": ["mound", 0x5f7c44, 0x8b8ccc, 0.45, 0.6, 0, 70],
  "Trailing rosemary": ["mound", 0x52694b, 0x7d8bb5, 0.08, 0.32, 0, 80],
  "Russian sage": ["wand", 0x8f9a8c, 0x8d86b8, 0.55, 1.4, 0, 90],
  "Gulf muhly": ["grass", 0x7f8d62, 0xb98aa2, 0.55, 1.0, 0, 46],
  "Big muhly": ["grass", 0x8f9a63, 0xc2b585, 0.5, 1.25, 0, 54],
  "Blue grama": ["grass", 0x7f9273, 0xb7a57c, 0.35, 0.55, 0, 30],
  "Pale leaf yucca": ["yucca", 0x8ea39e, 0x7d948f, 0.3, 0.85, 0, 46],
  "Toothless sotol": ["sotol", 0x86996f, 0xa3ae86, 0.4, 0.95, 0, 90],
  "Whale's tongue agave": ["agave", 0x8ea4aa, 0x7b9196, 0.3, 0.5, 0, 16],
  "Red yucca": ["yucca", 0x5f7357, 0xb0443a, 0.2, 0.7, 0, 40],
};
function cardCanopy(rnd, cards, sq, base, acc, share, lobes = 1) {
  const pos = [], nrm = [], uv = [], col = [], idx = [];
  // a crown of overlapping lobes (irregular silhouette) rather than one ball
  const LB = lobes > 1 ? Array.from({ length: lobes }, (_, i) => { const a = i / lobes * Math.PI * 2 + rnd(), r = i ? 0.42 + rnd() * 0.12 : 0; return [Math.cos(a) * r, i ? (rnd() - 0.35) * 0.35 : 0.08, Math.sin(a) * r, i ? 0.5 + rnd() * 0.12 : 0.62]; }) : [[0, 0, 0, 1]];
  for (let i = 0; i < cards; i++) {
    let dx, dy, dz; do { dx = rnd() * 2 - 1; dy = rnd() * 2 - 1; dz = rnd() * 2 - 1; } while (dx * dx + dy * dy + dz * dz > 1);
    const lb = LB[Math.floor(rnd() * LB.length)], rr = (0.55 + 0.45 * Math.cbrt(rnd())) * lb[3], L = Math.hypot(dx, dy, dz) || 1, c = [lb[0] + dx / L * rr, (lb[1] + dy / L * rr) * sq, lb[2] + dz / L * rr];
    const n = new THREE.Vector3(c[0], c[1] / sq, c[2]).normalize(); n.y = n.y * 0.7 + 0.3; n.normalize();
    const sz = 0.42 + rnd() * 0.22, ang = rnd() * Math.PI, u = new THREE.Vector3(Math.cos(ang), (rnd() - 0.5) * 0.6, Math.sin(ang)).normalize(), v = new THREE.Vector3().crossVectors(n, u).normalize();
    const shade = 0.6 + 0.4 * Math.min(1, Math.max(0, (c[1] / sq + 0.8) / 1.6)) * (0.85 + rnd() * 0.15), cc = (rnd() < share ? acc : base).clone().multiplyScalar(shade * (0.92 + rnd() * 0.16));
    const b0 = pos.length / 3;
    for (const [a2, b2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(c[0] + (u.x * a2 + v.x * b2) * sz, c[1] + (u.y * a2 + v.y * b2) * sz, c[2] + (u.z * a2 + v.z * b2) * sz); nrm.push(n.x, n.y, n.z); uv.push((a2 + 1) / 2, (b2 + 1) / 2); col.push(cc.r, cc.g, cc.b); }
    idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
  }
  return [pos, nrm, uv, col, idx];
}
// leaves / blades radiating from the crown: kind = grass (arching, plume tips), yucca (stiff), sotol (fine, arching), agave (broad), wand (upright stems)
function bladeHabit(rnd, kind, n, h, base, acc, share) {
  const pos = [], nrm = [], uv = [], col = [], idx = [];
  const cfg = { grass: [0.035, 1.0, 0.9, 4], yucca: [0.06, 0.95, 0.15, 2], sotol: [0.022, 1.05, 0.75, 4], agave: [0.2, 0.75, 0.25, 3], wand: [0.035, 1.0, 0.12, 3] }[kind];
  const [wd, len, arch, seg] = cfg;
  for (let i = 0; i < n; i++) {
    const az = rnd() * Math.PI * 2, el = kind === "wand" ? 1.35 + rnd() * 0.2 : kind === "agave" ? 0.25 + rnd() * 0.9 : kind === "yucca" ? 0.2 + rnd() * 1.25 : 0.55 + rnd() * 0.9;
    const L = len * (0.7 + rnd() * 0.4), dir = [Math.cos(az), Math.sin(az)], w = wd * (0.8 + rnd() * 0.4) * (kind === "agave" ? 1 : 1);
    const acc1 = rnd() < share;
    const b0 = pos.length / 3; let px = 0, py = 0, pz = 0;
    for (let s = 0; s <= seg; s++) {
      const t = s / seg, e2 = el - arch * t * t * 1.3, rr = L * t, x = dir[0] * Math.cos(e2) * rr, z = dir[1] * Math.cos(e2) * rr, y = Math.sin(el) * rr * h - arch * t * t * L * 0.35 * h;
      px = x; py = Math.max(y, 0.02 * t); pz = z;
      const ww = w * (kind === "agave" ? Math.sin(Math.PI * Math.min(0.98, 0.15 + t * 0.85)) + 0.05 : 1 - t * 0.85);
      const cc = kind === "wand" ? (t > 0.4 ? acc : base) : kind === "grass" && acc1 && t > 0.5 ? acc : base, sh = 0.7 + 0.3 * t;
      for (const sd of [-1, 1]) { pos.push(px - dir[1] * ww * sd, py + (kind === "agave" ? ww * 0.4 : 0), pz + dir[0] * ww * sd); const ny = 0.6; nrm.push(dir[0] * 0.5, ny, dir[1] * 0.5); uv.push((sd + 1) / 2, t); col.push(cc.r * sh, cc.g * sh, cc.b * sh); }
      if (s) { const a = b0 + (s - 1) * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    }
    if (kind === "grass" && acc1) { // airy plume at the tip
      const b1 = pos.length / 3, cc = acc, sz = 0.07;
      for (const [a2, b2] of [[-1, 0], [1, 0], [1, 3], [-1, 3]]) { pos.push(px + dir[1] * sz * a2, py + b2 * sz, pz - dir[0] * sz * a2); nrm.push(0, 0.5, 1); uv.push(0, 0); col.push(cc.r, cc.g, cc.b); }
      idx.push(b1, b1 + 1, b1 + 2, b1, b1 + 2, b1 + 3);
    }
  }
  return [pos, nrm, uv, col, idx];
}
// keep an evenly spaced fraction f of a card crown's cards, each grown by k about its own centre (k ≈ 1/√f keeps the
// leaf cover): same crown shape and colouring, a fraction of the triangles (mobile budget for distant / lot trees)
function thinCards([pos, nrm, uv, col], f, k) {
  const P = [], N = [], U = [], Cc = [], I = [], n = pos.length / 12;
  for (let i = 0, m = 0; i < n; i++) {
    if (Math.floor((i + 1) * f) === Math.floor(i * f)) continue;
    const o = i * 12, c = [0, 1, 2].map((a) => (pos[o + a] + pos[o + 3 + a] + pos[o + 6 + a] + pos[o + 9 + a]) / 4);
    for (let v = 0; v < 4; v++) for (let a = 0; a < 3; a++) { P.push(c[a] + (pos[o + v * 3 + a] - c[a]) * k); N.push(nrm[o + v * 3 + a]); Cc.push(col[o + v * 3 + a]); }
    for (let v = 0; v < 8; v++) U.push(uv[i * 8 + v]);
    const b = m++ * 4; I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return [P, N, U, Cc, I];
}
function geoOf([pos, nrm, uv, col, idx]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  return g;
}
const POOLWALL_Y = -52.23;
export function buildPlanting(ctx, plants, leafTex, petalTex) {
  const { G, Q, surfZ } = ctx, rnd = rng(1234567);
  const groups = {};
  for (const p of plants) (groups[p.sp] = groups[p.sp] || []).push(p);
  const barkM = new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 1 });
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), v4 = new THREE.Vector3(), s4 = new THREE.Vector3();
  Q.trees = 0; Q.shrubs = 0; Q.plantsBySp = {};
  // Every plant must stand in soil: not on drive / paving / turf, not on the pool-equipment pad, not growing out of a
  // dry-stacked boulder wall or accent boulder. A plan spot that lands on one is moved to the nearest planting spot within
  // 4'; a plant with no soil nearby is left out (it would read as stuck in the pavement), except in a boulder band, where
  // it sits on the top course like a pocket planting.
  const rocks = ctx.rocks || [], accents = ((ctx.model.landscape || {}).features || {}).boulders || [];
  const HARD = new Set(["drive", "paving", "turf", "putting"]);
  const onHard = (x, y) => { const pd = ctx.landAt && ctx.landAt(x, y); if (pd && HARD.has(pd.land)) return true; return (ctx.blockRects || []).some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1); };
  const rockTop = (x, y, z0, R) => { let t = null; for (const [rx, ry, top, rr] of rocks) if (top > z0 + 0.35 && Math.hypot(rx - x, ry - y) < rr + R * 0.35) t = Math.max(t ?? -1e9, top); for (const [bx, by, d] of accents) { const top = surfZ(bx, by) + d * 0.4; if (top > z0 + 0.35 && Math.hypot(bx - x, by - y) < d * 0.45 + R * 0.35) t = Math.max(t ?? -1e9, top); } return t; };
  const inBand = (x, y) => { const pd = ctx.landAt && ctx.landAt(x, y); return !!pd && pd.land === "band"; }; // boulder band: rocks, no soil surface between them
  const bad = (x, y, R) => onHard(x, y) || inBand(x, y) || rockTop(x, y, surfZ(x, y), R) != null;
  const placeOk = (p, R) => {
    if (!bad(p.x, p.y, R)) return [p.x, p.y, null];
    for (const rr of [0.75, 1.5, 2.25, 3.0, 4.0]) for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, x = p.x + Math.cos(a) * rr, y = p.y + Math.sin(a) * rr; if (!bad(x, y, R)) return [x, y, null]; }
    if (onHard(p.x, p.y)) return null;
    let top = null; for (const [rx, ry, t, rr] of rocks) if (Math.hypot(rx - p.x, ry - p.y) < rr * 0.8 + R * 0.3) top = Math.max(top ?? -1e9, t);
    return [p.x, p.y, top ?? ctx.ground(p.x, p.y) + 0.1]; // pocket planting on the boulder band's top stones
  };
  const rooms = (ctx.model.rooms || []).map((r) => { const xs = r.poly.map((q) => q[0]), ys = r.poly.map((q) => q[1]), z0 = r.lvl === 1 ? 0 : 12.5; return [r.poly, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), z0 - 0.5, z0 + (r.clg || 9) + 1]; });
  const inRoomPoly = (x, y, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const cv = new THREE.Vector3();
  const canopyIndoors = (geo, mtx) => { const pa = geo.attributes.position; for (let k = 0; k < pa.count; k += 4) { cv.fromBufferAttribute(pa, k).applyMatrix4(mtx); for (const [poly, x0, y0, x1, y1, za, zb] of rooms) if (cv.x > x0 && cv.x < x1 && cv.z > y0 && cv.z < y1 && cv.y > za && cv.y < zb && inRoomPoly(cv.x, cv.z, poly)) return true; } return false; };
  Q.plantsMoved = 0; Q.plantsDropped = 0;
  for (const sp of Object.keys(groups)) groups[sp] = groups[sp].map((p) => { const R = Math.max(0.5, p.d / 2), r = placeOk(p, R); if (!r) { Q.plantsDropped++; return null; } if (r[0] !== p.x || r[1] !== p.y || r[2] != null) Q.plantsMoved++; return r[0] === p.x && r[1] === p.y && r[2] == null ? p : { ...p, x: r[0], y: r[1], zOn: r[2] }; }).filter(Boolean);
  for (const [sp, list] of Object.entries(groups)) {
    if (!list.length) continue;
    const [habit, base, acc, share, sq, trunk, n] = SPECIES[sp] || SPECIES["Bush germander"];
    const cardy = habit === "tree" || habit === "mound";
    const geo = geoOf(cardy ? cardCanopy(rnd, n, sq, C(base), C(acc), share, habit === "tree" ? 6 : 3) : bladeHabit(rnd, habit, n, sq, C(base), C(acc), share));
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, ...(cardy ? { map: sp === "Texas redbud" ? petalTex : leafTex, alphaTest: 0.45 } : {}) });
    const Rm = list.map((p) => Math.max(0.5, p.d / 2)).sort((a, b) => a - b)[list.length >> 1], Hn = trunk ? (Math.max(4, Rm * 1.6) * trunk + Rm * sq) / Rm : 0;
    const im = new THREE.InstancedMesh(geo, mat, list.length), tr = trunk ? new THREE.InstancedMesh(skeletonGeo(sp.length * 97 + list.length, sp === "Live oak" ? "oak" : sp === "Mission olive" ? "olive" : "multi", Hn, sq), barkM, list.length) : null;
    list.forEach((p, i) => {
      const R = Math.max(0.5, p.d / 2) * (0.92 + rnd() * 0.16), H = trunk ? Math.max(4, R * 1.6) * trunk + R * sq : 0;
      // shrubs in the bed under the pool terrace wall (z -52.23) are kept a canopy radius off the stone, not pressed into it
      let py = !trunk && p.x > -3 && p.x < 54 && p.y > POOLWALL_Y - R && p.y < POOLWALL_Y + 1 ? POOLWALL_Y - R : p.y;
      // ...and the bed along the detached garage's front gable: the shrubs lean on the stone, they do not grow through it into the garage
      const GBp = ctx.model.garage && ctx.model.garage.bbox, gFace = GBp ? GBp[3] + 5.5 / 12 : 0;
      if (!trunk && GBp && p.x > GBp[0] && p.x < GBp[2] && p.y > gFace && py < gFace + R * 0.8) py = gFace + R * 0.8;
      const z0 = p.zOn != null ? p.zOn - 0.1 : surfZ(p.x, py);
      q4.setFromEuler(e4.set(0, rnd() * Math.PI * 2, 0));
      m4.compose(v4.set(p.x, z0 + (trunk ? H : cardy ? R * sq * 0.72 : 0), py), q4, s4.set(R, R, R));
      // a tree's canopy may overhang the roof but not grow through the walls: narrow its spread until no leaf is indoors
      let sx = R; if (trunk) for (let k = 0; k < 12 && canopyIndoors(geo, m4); k++) { sx *= 0.92; m4.compose(v4, q4, s4.set(sx, R, sx)); }
      im.setMatrixAt(i, m4);
      if (tr) { m4.compose(v4.set(p.x, z0, py), q4, s4.set(sx, H / Hn, sx)); tr.setMatrixAt(i, m4); } // framework: trunk / stems and limbs up into the crown
    });
    im.castShadow = cardy; im.receiveShadow = true;
    if (cardy) im.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.map, alphaTest: 0.45 }); // leaf-shaped shadows, not square cards
    G.landscape.add(ctx.pick(im, `${sp} · ${list.length} (Strata L5.1 / L5.2 planting plan)`));
    if (tr) { tr.castShadow = true; G.landscape.add(ctx.pick(tr, `${sp} trunk`)); }
    if (trunk) Q.trees += list.length; else Q.shrubs += list.length;
    Q.plantsBySp[sp] = list.length;
  }
}
// circle-drive island: hydromulch mix 1 (Lady Bird Legacy wildflowers + native grasses) as low tufts and flower heads
export function buildMeadow(ctx, pads, petalTex) {
  const { G, inPoly } = ctx, rnd = rng(99);
  const tuft = geoOf(bladeHabit(rnd, "grass", 22, 0.9, C(0x9aa06a), C(0xc2b27e), 0.4));
  const fl = geoOf(cardCanopy(rnd, 14, 0.5, C(0xc8d0b0), C(0xffffff), 0.7)); // white-based so the per-instance flower colour reads true
  const pal = [0x5d6db3, 0xc4553a, 0xd9b23a, 0xe6e1d2, 0x9a6aa8];
  const T = [], F = [], acc = ((ctx.model.landscape || {}).features || {}).boulders || [];
  for (const pd of pads) {
    const r0 = pd.rings[0], xs = r0.map((p) => p[0]), ys = r0.map((p) => p[1]);
    for (let y = Math.min(...ys); y < Math.max(...ys); y += 2.3) for (let x = Math.min(...xs); x < Math.max(...xs); x += 2.3) {
      const jx = x + rnd() * 2.3, jy = y + rnd() * 2.3; if (!inPoly(jx, jy, r0)) continue;
      if (ctx.landAt && ctx.landAt(jx, jy) !== pd) continue; // the drive / walk drawn over the island edge wins
      if (acc.some(([bx, by, d]) => Math.hypot(bx - jx, by - jy) < d * 0.5 + 0.3)) continue; // not inside an accent boulder
      const z = pd.z(jx, jy) + 0.05; if (rnd() < 0.55) T.push([jx, z, jy, 0.7 + rnd() * 0.7]); else F.push([jx, z, jy, 0.35 + rnd() * 0.3, pal[Math.floor(rnd() * pal.length)]]);
    }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
  const a = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), T.length);
  T.forEach(([x, y, z, r], i) => { q.setFromEuler(e.set(0, rnd() * 6.3, 0)); m4.compose(v.set(x, y, z), q, s.set(r, r, r)); a.setMatrixAt(i, m4); });
  const b = new THREE.InstancedMesh(fl, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, map: petalTex, alphaTest: 0.45 }), F.length);
  F.forEach(([x, y, z, r, c], i) => { q.setFromEuler(e.set(0, rnd() * 6.3, 0)); m4.compose(v.set(x, y + r * 0.35, z), q, s.set(r, r, r)); b.setMatrixAt(i, m4); b.setColorAt(i, col.setHex(c).lerp(new THREE.Color(1, 1, 1), 0.1)); });
  a.receiveShadow = b.receiveShadow = true;
  G.landscape.add(ctx.pick(a, "Prairie / meadow planting · native grasses (hydromulch mix 1, L5.1)"));
  G.landscape.add(ctx.pick(b, "Prairie / meadow planting · Lady Bird Legacy wildflowers (hydromulch mix 1, L5.1)"));
}

/* ───────────── hardscape features ───────────── */
export function buildFeatures(ctx) {
  const { P, V3, Buf, addMesh, G, M, Q, SM, model, ground, surfZ, inPoly, polyArea } = ctx;
  const F = model.landscape.features; if (!F) return;
  const rnd = rng(777);
  const flatPoly = (buf, poly, zf, lift) => { // ground-following surface, subdivided
    const t = THREE.ShapeUtils.triangulateShape(poly.map(([x, y]) => new THREE.Vector2(x, y)), []);
    for (const [a, b, c] of t) { const st = [[poly[a], poly[b], poly[c]]]; while (st.length) { const [A, B, Cc] = st.pop(); const e = [[A, B, Cc], [B, Cc, A], [Cc, A, B]].map(([p, q, r]) => [Math.hypot(q[0] - p[0], q[1] - p[1]), p, q, r]).sort((m1, m2) => m2[0] - m1[0])[0]; if (e[0] > 3) { const [, p, q, r] = e, mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; st.push([p, mid, r], [mid, q, r]); continue; } buf.tri(P(A[0], A[1], zf(...A) + lift), P(B[0], B[1], zf(...B) + lift), P(Cc[0], Cc[1], zf(...Cc) + lift), A, B, Cc, V3(0, 1, 0)); } }
  };
  const circle = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(i / n * Math.PI * 2), cy + r * Math.sin(i / n * Math.PI * 2)]);
  const pave = new Buf(), paveS = new Buf(), spacer = new Buf();
  // front stepping pavers with limestone block spacers (L5.1)
  { const sp = F.steppingPavers, pts = sp.pts;
    pts.forEach(([x, y], i) => { const a = pts[Math.min(i + 1, pts.length - 1)], b = pts[Math.max(i - 1, 0)], ang = Math.atan2(a[1] - b[1], a[0] - b[0]), z = surfZ(x, y);
      prism(ctx, pave, rect(x, y, ang, sp.w, sp.d), z - 0.2, z + 0.12, paveS);
      if (i + 1 < pts.length) { const mx = (x + pts[i + 1][0]) / 2, my = (y + pts[i + 1][1]) / 2, zz = surfZ(mx, my); prism(ctx, spacer, rect(mx, my, ang, 0.55, sp.d * 0.95), zz - 0.2, zz + 0.16); } });
    Q.landPaverSF = (Q.landPaverSF || 0) + pts.length * sp.w * sp.d;
  }
  // west entry pad: pavers with block spacers on a gravel bed
  { const [x0, y0, x1, y1] = F.westPad, pw = 2.6, pd = 1.9, gap = 0.45; let n = 0;
    for (let y = y0 + 0.2; y + pd <= y1; y += pd + gap) for (let x = x0 + 0.2; x + pw <= x1; x += pw + gap) { const z = surfZ(x + pw / 2, y + pd / 2); prism(ctx, pave, [[x, y], [x + pw, y], [x + pw, y + pd], [x, y + pd]], z - 0.2, z + 0.1, paveS); n++; }
    for (let y = y0 + 0.2 + pd; y < y1 - 0.5; y += pd + gap) { const z = surfZ((x0 + x1) / 2, y + gap / 2); prism(ctx, spacer, [[x0 + 0.2, y + 0.05], [x1 - 0.2, y + 0.05], [x1 - 0.2, y + gap - 0.05], [x0 + 0.2, y + gap - 0.05]], z - 0.2, z + 0.12); }
    Q.landPaverSF += n * pw * pd;
  }
  // west side-yard path (L5.2): pavers with block spacers from the rear terraces to the drive
  { const w = F.westPath; let n = 0;
    for (let y = w.z0; y + w.paver <= w.z1; y += w.pitch) { const xm = (w.x0 + w.x1) / 2, z = surfZ(xm, y + w.paver / 2);
      prism(ctx, pave, [[w.x0, y], [w.x1, y], [w.x1, y + w.paver], [w.x0, y + w.paver]], z - 0.25, z + 0.12, paveS); n++;
      const zs = surfZ(xm, y + w.paver + (w.pitch - w.paver) / 2); prism(ctx, spacer, [[w.x0 + 0.15, y + w.paver + 0.12], [w.x1 - 0.15, y + w.paver + 0.12], [w.x1 - 0.15, y + w.pitch - 0.12], [w.x0 + 0.15, y + w.pitch - 0.12]], zs - 0.2, zs + 0.15); }
    Q.landPaverSF += n * (w.x1 - w.x0) * w.paver;
  }
  // entry walk stairs (L5.1 / L2.0: TOS 986.50 → BOS 984.50, TOS 984.25 → BOS 982.25)
  for (const s of F.entryStairs) { const run = (s.z1 - s.z0) / s.n, D = s.top - s.bot;
    for (let k = 0; k < s.n; k++) { const top = s.top - k * D / s.n, za = s.z0 + k * run; const poly = [[s.x0, za], [s.x1, za], [s.x1, za + run], [s.x0, za + run]];
      prism(ctx, paveS, poly, Math.min(ground((s.x0 + s.x1) / 2, za), s.bot) - 0.5, top - 0.17, paveS); prism(ctx, pave, growRect(poly, 0.065), top - 0.17, top, pave); } // riser + nosed tread
    Q.landStairSF = (Q.landStairSF || 0) + (s.x1 - s.x0) * (s.z1 - s.z0); }
  addMesh(G.landscape, pave.geo(), SM.paving, "Sawn limestone pavers / stair treads · entry walk stairs, stepping pavers, west pad, west side-yard path (L5.1 / L5.2)");
  addMesh(G.landscape, paveS.geo(), SM.block, "Paver / tread edges · sawn limestone");
  addMesh(G.landscape, spacer.geo(), SM.block, "Limestone block spacers (L5.x materials key)");
  // limestone block walls: garage planter (T.O.W. 990.5'), garage-pad L-wall (T.O.W. 987.5'), utility screen wall
  const bw = new Buf(), bc = new Buf(); let blockSF = 0;
  const raised = (model.landscape.regions.mulch || []).filter((r) => r.raised);
  for (const r of raised) { // wall ring just outside the bed outline
    const ring = r.ext, cxm = ring.reduce((a, p) => a + p[0], 0) / ring.length, cym = ring.reduce((a, p) => a + p[1], 0) / ring.length;
    const out = ring.map(([x, y]) => { const dx = x - cxm, dy = y - cym, L = Math.hypot(dx, dy) || 1; return [x + dx / L * 0.5, y + dy / L * 0.5]; });
    wallLine(ctx, bw, bc, [...out, out[0]], 1.0, (x, y) => Math.min(ground(x, y), surfZ(x, y) - 0.3), r.raised);
    for (let i = 0; i < out.length; i++) { const a = out[i], b = out[(i + 1) % out.length]; blockSF += Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.max(0, r.raised - ground((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)); }
  }
  { const pts = F.garagePadWall; wallLine(ctx, bw, bc, pts, 1.0, (x, y) => ground(x - 1.2, y + 1.2), (x, y) => Math.max(-1.5, Math.min(0.0, Math.ceil((ground(x - 1.5, y + 1.5) + 2.5) * 2) / 2)));
    for (let i = 0; i + 1 < pts.length; i++) blockSF += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) * Math.max(0.5, -ground(pts[i][0] - 1.2, pts[i][1] + 1.2)); }
  { const u = F.utility; wallLine(ctx, bw, bc, u.wall, 1.0, surfZ, (x, y) => surfZ(x, y) + u.h);
    for (let i = 0; i + 1 < u.wall.length; i++) blockSF += Math.hypot(u.wall[i + 1][0] - u.wall[i][0], u.wall[i + 1][1] - u.wall[i][1]) * u.h;
    if (u.pad) { const pb = new Buf(), [x0, y0, x1, y1] = u.pad, z = Math.max(surfZ(x0, y0), surfZ(x1, y1), surfZ(x0, y1), surfZ(x1, y0));
    prism(ctx, pb, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z - 3, z + 0.35);
    addMesh(G.landscape, pb.geo(), SM.conc, "Utility equipment pad · concrete (screened by the freestanding limestone block wall, L5.1 / L5.2)"); } } // equipment pads themselves: house.js site-equipment block
  addMesh(G.landscape, bw.geo(), SM.block, "Limestone block walls · raised garage planter T.O.W. 990.5', detached-garage pad L-wall T.O.W. 987.5' (steps with the drive), utility screen wall (L5.1 / L5.2)");
  addMesh(G.landscape, bc.geo(), SM.coping, "Limestone block wall caps");
  Q.blockWallSF = blockSF; Q.landWallSF = (Q.landWallSF || 0) + blockSF;
  // limestone trough water feature (L5.1 WATER FEAT., L6.0 photo)
  { const [x0, y0, x1, y1] = F.trough, z = surfZ((x0 + x1) / 2, (y0 + y1) / 2), top = z + 2.0, b = new Buf(), s = new Buf(), w = new Buf();
    prism(ctx, s, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z - 0.3, top - 0.6, b);
    const t = 0.35; for (const poly of [[[x0, y0], [x1, y0], [x1, y0 + t], [x0, y0 + t]], [[x0, y1 - t], [x1, y1 - t], [x1, y1], [x0, y1]], [[x0, y0 + t], [x0 + t, y0 + t], [x0 + t, y1 - t], [x0, y1 - t]], [[x1 - t, y0 + t], [x1, y0 + t], [x1, y1 - t], [x1 - t, y1 - t]]]) prism(ctx, s, poly, top - 0.6, top, b);
    w.quad(P(x0 + t, y0 + t, top - 0.12), P(x1 - t, y0 + t, top - 0.12), P(x1 - t, y1 - t, top - 0.12), P(x0 + t, y1 - t, top - 0.12), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, 1, 0));
    w.quad(P(x0 + 1, y1 + 0.02, top - 0.12), P(x1 - 1, y1 + 0.02, top - 0.12), P(x1 - 1, y1 + 0.02, z + 0.1), P(x0 + 1, y1 + 0.02, z + 0.1), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, 0, 1));
    addMesh(G.landscape, b.geo(), SM.block, "Limestone trough water feature · ≈8' × 2'-4\" (L5.1 WATER FEAT., L6.0)");
    addMesh(G.landscape, s.geo(), SM.coping, "Trough rim · sawn limestone");
    const wm = addMesh(G.landscape, w.geo(), M.water, "Trough water · weir spill to a basin", { cast: false }); if (wm) wm.renderOrder = 4; }
  potSet(ctx, F.pots.map(([x, y, d]) => [x, y, d, surfZ(x, y)]), "Decorative planter · front entry + garage bed (L5.1 / L5.2)");
  // gravel fire-pit area + fire pit + chairs (L5.2)
  { const fp = F.firePit, g = new Buf(); flatPoly(g, fp.gravel, (x, y) => surfZ(x, y), 0.06);
    addMesh(G.landscape, g.geo(), SM.gravel, `Gravel fire-pit area · 1½" washed river gravel ≈${Math.round(polyArea(fp.gravel))} SF (L5.2)`, { cast: false });
    Q.gravelSF = polyArea(fp.gravel);
    const [cx, cy] = fp.c, z = surfZ(cx, cy) + 0.06, r = fp.d / 2;
    // fire ring: two courses of chopped limestone (tapered stones, staggered joints, slightly irregular faces) under a
    // sawn limestone cap with a 1½" overhang; a steel burner ring on a bed of lava rock inside
    const st = new Buf(), stS = new Buf(), cap = new Buf(), RI = r - 0.45, CH = 0.42;
    const wedge = (a0, a1, ri, ro, n = 3) => { const o = []; for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; o.push([cx + ro * Math.cos(a), cy + ro * Math.sin(a)]); } for (let k = n; k >= 0; k--) { const a = a0 + (a1 - a0) * k / n; o.push([cx + ri * Math.cos(a), cy + ri * Math.sin(a)]); } return o; };
    for (let c = 0; c < 2; c++) { const N = 13, off = c * 0.5;
      for (let k = 0; k < N; k++) { const g = 0.012, a0 = (k + off) / N * Math.PI * 2 + g, a1 = (k + 1 + off) / N * Math.PI * 2 - g, ro = r + (rnd() - 0.5) * 0.05, z0 = z - 0.15 + c * CH, z1 = z + (c + 1) * CH - 0.02 + (rnd() - 0.5) * 0.03;
        prism(ctx, st, wedge(a0, a1, RI, ro), c ? z0 + 0.02 : z0, z1, stS); } }
    for (let k = 0; k < 10; k++) { const g = 0.006, a0 = k / 10 * Math.PI * 2 + g, a1 = (k + 1) / 10 * Math.PI * 2 - g; prism(ctx, cap, wedge(a0, a1, RI - 0.06, r + 0.12, 4), z + 2 * CH, z + 2 * CH + 0.22, cap); }
    addMesh(G.landscape, stS.geo(), SM.block, "Fire pit · chopped limestone ring ≈3'-6\" dia (L5.2)"); addMesh(G.landscape, st.geo(), SM.block, "Fire pit stone");
    addMesh(G.landscape, cap.geo(), SM.coping, "Fire pit cap · sawn limestone");
    const bed = new THREE.Mesh(new THREE.CircleGeometry(RI, 24).rotateX(-Math.PI / 2), SM.fire); bed.position.set(cx, z + 0.45, cy); G.landscape.add(ctx.pick(bed, "Fire pit bowl"));
    const burner = new THREE.Mesh(new THREE.TorusGeometry(RI * 0.55, 0.045, 8, 32).rotateX(Math.PI / 2), SM.grate); burner.position.set(cx, z + 0.62, cy); G.landscape.add(ctx.pick(burner, "Fire pit burner ring · steel"));
    { const lr = rockGeo(91, 1, { top: 0.8, bot: 0.8, ysc: 0.7, bed: 0 }), n = 140, im = new THREE.InstancedMesh(lr, new THREE.MeshStandardMaterial({ color: 0x4a3530, roughness: 1, flatShading: true }), n), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s3 = new THREE.Vector3(), col = new THREE.Color();
      for (let i = 0; i < n; i++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * (RI - 0.12), sz = 0.07 + rnd() * 0.07; q.setFromEuler(e.set(rnd() * 3, rnd() * 3, rnd() * 3)); m4.compose(v.set(cx + Math.cos(a) * d, z + 0.5 + rnd() * 0.08, cy + Math.sin(a) * d), q, s3.set(sz, sz, sz)); im.setMatrixAt(i, m4); const f = 0.6 + rnd() * 0.6; im.setColorAt(i, col.setRGB(f, f * 0.85, f * 0.8)); }
      im.receiveShadow = true; G.landscape.add(ctx.pick(im, "Fire pit · lava rock bed")); }
    // Adirondack chairs facing the fire: slatted seat sloping back, fanned slat back with a curved top, wide flat arms
    const parts = [];
    for (let i = 0; i < fp.chairs; i++) { const a = i / fp.chairs * Math.PI * 2 + 0.4, px = cx + Math.cos(a) * 5.6, py = cy + Math.sin(a) * 5.6, zz = surfZ(px, py) + 0.06, th = Math.atan2(Math.cos(a), Math.sin(a));
      const cp = [], sl = 0.16, B = 0.03; // local: x across, y up, -z toward the fire; seat slopes down to the back
      for (const sx of [-1, 1]) {
        boxPart(cp, [0.09, 0.42, 2.7], [sx * 1.0, 0.95, 0.15], [sl, 0, 0], B);                 // seat stringer
        boxPart(cp, [0.12, 1.85, 0.32], [sx * 1.08, 0.93, -0.95], [0, 0, 0], B);               // front leg (carries the arm)
        boxPart(cp, [0.45, 0.07, 2.35], [sx * 1.2, 1.9, -0.05], [0.02, 0, 0], B);              // arm
        boxPart(cp, [0.09, 0.32, 0.12], [sx * 1.08, 1.7, -0.9], [0, 0, 0], B);                 // arm bracket
        boxPart(cp, [0.09, 0.85, 0.3], [sx * 0.95, 0.42, 1.25], [0, 0, 0], B);                 // back leg
      }
      for (let k = 0; k < 7; k++) { const t = k / 6, zl = -1.05 + t * 1.75; boxPart(cp, [1.95, 0.06, 0.24], [0, 1.19 - (zl - 0.15) * Math.sin(sl), zl], [sl, 0, 0], B); } // seat slats
      for (let k = 0; k < 6; k++) { const u = (k - 2.5) / 2.5, len = 2.55 - Math.abs(u) * Math.abs(u) * 0.35, fan = u * 0.08;  // back slats, fanned, longest in the middle
        boxPart(cp, [0.27, len, 0.06], [u * 0.78 + Math.sin(fan) * len * 0.5, 1.0 + Math.cos(0.38) * len * 0.5, 0.82 + Math.sin(0.38) * len * 0.5], [0.38, 0, -fan], B); }
      for (const [h, w] of [[1.55, 1.9], [2.45, 2.15]]) boxPart(cp, [w, 0.22, 0.07], [0, h, 0.8 + Math.tan(0.38) * (h - 1.0) + 0.07], [0.38, 0, 0], B); // back cross rails
      const M4 = new THREE.Matrix4().compose(new THREE.Vector3(px, zz, py), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), th), new THREE.Vector3(1, 1, 1));
      for (const g of cp) { g.applyMatrix4(M4); parts.push(g); } }
    if (parts.length) { const cg = mergeGeometries(parts); parts.forEach((g) => g.dispose()); const cm = new THREE.Mesh(cg, SM.chair); cm.castShadow = cm.receiveShadow = true; G.landscape.add(ctx.pick(cm, `Fire-pit chairs (${fp.chairs}, L5.2 symbols)`)); } }
  // chipping pads: dark turf with dashed target rings (L5.2); cups + pins on the putting greens
  { const g = new Buf(), wl = new Buf(), cupB = new Buf(), pinParts = [], flagParts = [];
    for (const [cx, cy] of F.chipping) {
      flatPoly(g, circle(cx, cy, 6.5, 28).map(([x, y]) => [x, cy + (y - cy) * 0.72]), (x, y) => surfZ(x, y), 0.07);
      for (const R of [2.0, 4.0]) { const n = Math.round(R * 5); for (let i = 0; i < n; i += 1) { const a0 = i / n * Math.PI * 2, a1 = a0 + Math.PI / n; flatPoly(wl, [[cx + R * Math.cos(a0), cy + R * Math.sin(a0) * 0.72], [cx + R * Math.cos(a1), cy + R * Math.sin(a1) * 0.72], [cx + (R - 0.18) * Math.cos(a1), cy + (R - 0.18) * Math.sin(a1) * 0.72], [cx + (R - 0.18) * Math.cos(a0), cy + (R - 0.18) * Math.sin(a0) * 0.72]], (x, y) => surfZ(x, y), 0.1); } }
    }
    const greens = model.landscape.regions.putting || [];
    for (const r of greens) { const xs = r.ext.map((p) => p[0]), ys = r.ext.map((p) => p[1]); let cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2; if (!inPoly(cx, cy, r.ext)) [cx, cy] = r.ext[0];
      // regulation cup: 4¼" hole with a white liner lip just below the surface, dark inside; a ½" fibreglass pin in a
      // ferrule, 7' to the top, with a flag that hangs in soft folds
      const z = surfZ(cx, cy) + 0.08, ring = [], hole = [];
      for (let k = 0; k < 20; k++) { const a0 = k / 20 * Math.PI * 2, a1 = (k + 1) / 20 * Math.PI * 2; ring.push([[cx + 0.2 * Math.cos(a0), cy + 0.2 * Math.sin(a0)], [cx + 0.2 * Math.cos(a1), cy + 0.2 * Math.sin(a1)], [cx + 0.177 * Math.cos(a1), cy + 0.177 * Math.sin(a1)], [cx + 0.177 * Math.cos(a0), cy + 0.177 * Math.sin(a0)]]); }
      for (const q of ring) flatPoly(wl, q, () => z, 0.003);
      hole.push(circle(cx, cy, 0.178, 20)); for (const h of hole) flatPoly(cupB, h, () => z, 0.001);
      const pin = new THREE.CylinderGeometry(0.021, 0.024, 7, 10).translate(cx, z + 3.5 - 0.35, cy).toNonIndexed(), fer = new THREE.CylinderGeometry(0.035, 0.03, 0.3, 10).translate(cx, z - 0.1, cy).toNonIndexed();
      pinParts.push(pin, fer);
      const fg = new THREE.PlaneGeometry(1.45, 0.95, 10, 2), fp2 = fg.attributes.position;
      for (let k = 0; k < fp2.count; k++) { const u = (fp2.getX(k) + 0.725) / 1.45; fp2.setZ(k, Math.sin(u * 7.5 + 0.4) * 0.07 * u); fp2.setY(k, fp2.getY(k) - u * u * 0.12); }
      fg.computeVertexNormals(); fg.translate(cx + 0.745, z + 6.15, cy); flagParts.push(fg); }
    addMesh(G.landscape, g.geo(), SM.chip, `Chipping pads · 4, dark artificial turf (L5.2)`, { cast: false });
    addMesh(G.landscape, wl.geo(), SM.white, "Chipping-pad target rings + cup liners", { cast: false });
    addMesh(G.landscape, cupB.geo(), SM.hole, "Putting cups · 4¼\"", { cast: false });
    if (pinParts.length) { const pm = new THREE.Mesh(mergeGeometries(pinParts), SM.white); pm.castShadow = true; G.landscape.add(ctx.pick(pm, "Putting-green pins")); const fm = new THREE.Mesh(mergeGeometries(flagParts), SM.flag); fm.castShadow = true; G.landscape.add(ctx.pick(fm, "Putting-green flags")); } }
  // drainage: catch basin / atrium inlets, culvert with headwalls, rip-rap outlets (L2.0)
  { const gr = new Buf(), at = new Buf(), hw = new Buf();
    for (const it of F.inlets) { const z = surfZ(it.x, it.y);
      if (/atrium/.test(it.k)) { prism(ctx, at, circle(it.x, it.y, 0.6, 14), z - 0.2, z + 0.35); }
      else { prism(ctx, hw, [[it.x - 1.25, it.y - 1.25], [it.x + 1.25, it.y - 1.25], [it.x + 1.25, it.y + 1.25], [it.x - 1.25, it.y + 1.25]], z - 0.3, z + 0.08); for (let k = -3; k <= 3; k++) prism(ctx, gr, rect(it.x + k * 0.28, it.y, Math.PI / 2, 1.8, 0.1), z + 0.08, z + 0.12); } }
    const cu = F.culvert, [ax, ay] = cu.inlet, [bx, by] = cu.outlet, ang = Math.atan2(by - ay, bx - ax);
    const pipeEnd = (x, y, dirA, label) => { const z = ground(x, y); prism(ctx, hw, rect(x, y, dirA + Math.PI / 2, 6, 0.8), z - 0.6, z + cu.d + 0.6);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(cu.d / 2, cu.d / 2, 1.6, 16, 1, true), SM.pipe); p.rotation.z = Math.PI / 2; p.rotation.y = -dirA; p.position.set(x + Math.cos(dirA) * 0.5, z + cu.d / 2 + 0.1, y + Math.sin(dirA) * 0.5); G.landscape.add(ctx.pick(p, label)); };
    pipeEnd(ax, ay, ang + Math.PI, "Drainage culvert inlet · 18\" pipe under the drive (L2.0)"); pipeEnd(bx, by, ang, "Drainage culvert outlet to rip-rap (L2.0)");
    addMesh(G.landscape, hw.geo(), SM.conc, "Concrete headwalls / inlet boxes (L2.0)");
    addMesh(G.landscape, gr.geo(), SM.grate, "Catch basin inlet grates (2, L2.0)"); addMesh(G.landscape, at.geo(), SM.atrium, "Atrium drain inlet (L2.0)");
    // rip-rap aprons: loose grey limestone rocks fanning out downstream of each outlet
    const rr = [], east = F.outlets[1];
    for (const [ox, oy, dir] of [[bx, by, ang], [east[0], east[1], Math.atan2(east[1] - 85, east[0] - 27)]]) {
      if (dir !== ang) { const z = ground(ox, oy); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.4, 12, 1, true), SM.pipe); p.rotation.z = Math.PI / 2; p.rotation.y = -dir; p.position.set(ox, z + 0.5, oy); G.landscape.add(ctx.pick(p, "Drain pipe outlet to rip-rap (L2.0)")); }
      for (let i = 0; i < 90; i++) { const d = 1 + rnd() * 9, sp = (rnd() - 0.5) * (0.4 + d * 0.11), x = ox + Math.cos(dir) * d - Math.sin(dir) * sp * d, y = oy + Math.sin(dir) * d + Math.cos(dir) * sp * d; rr.push([x, ground(x, y), y, 0.35 + rnd() * 0.45]); }
    }
    const rg = rockGeo(61, 1, { top: 0.85, bot: 0.9, ysc: 0.85, bed: 0 }), im = new THREE.InstancedMesh(rg, SM.riprap, rr.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    rr.forEach(([x, y, z, r], i) => { q.setFromEuler(e.set(rnd() * 3, rnd() * 3, rnd() * 3)); m4.compose(v.set(x, y + r * 0.3, z), q, s.set(r, r * 0.7, r)); im.setMatrixAt(i, m4); });
    im.castShadow = true; im.receiveShadow = true; G.landscape.add(ctx.pick(im, "Rip-rap aprons · culvert + drain outlets (L2.0)"));
    Q.inlets = F.inlets.length; }
  // cistern (L1.0 / L2.0): ≈10' dia above-ground tank, corrugated galvanized (height assumed)
  if (F.cistern) { const c = F.cistern, [cx, cy] = c.c, z = ground(cx, cy), r = c.d / 2;
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(r, r, c.h, 40, 1, true), SM.steel); tank.position.set(cx, z + c.h / 2 - 0.3, cy); tank.castShadow = tank.receiveShadow = true;
    tank.material.map.repeat.set(Math.round(Math.PI * c.d / 2.7) / 1, 1);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(r + 0.2, 1.4, 40), new THREE.MeshStandardMaterial({ color: 0xb9bdc1, roughness: 0.4, metalness: 0.6 })); roof.position.set(cx, z + c.h - 0.3 + 0.7, cy); roof.castShadow = true;
    const base = new Buf(); prism(ctx, base, circle(cx, cy, r + 0.6, 32), z - 0.6, z - 0.1);
    G.landscape.add(ctx.pick(tank, `Rainwater cistern · ≈${c.d}' dia (L1.0 / L2.0; height ${c.h}' assumed, tank type not specified)`)); G.landscape.add(ctx.pick(roof, "Cistern roof"));
    addMesh(G.landscape, base.geo(), SM.conc, "Cistern pad"); }
  // second detached garage at the west end of the drive extension (L0.0 / L1.0 / L2.0): footprint only on the plans
  { const g = F.garage2, zs = g.map(([x, y]) => ground(x, y)), z = Math.max(...zs) + 0.3, b = new Buf(), r = new Buf();
    prism(ctx, b, g, Math.min(...zs) - 0.5, z + 10);
    const [a, bq, c, d] = g, m1 = [(a[0] + d[0]) / 2, (a[1] + d[1]) / 2], m2 = [(bq[0] + c[0]) / 2, (bq[1] + c[1]) / 2], o = 1.0;
    const ex = (p, q2) => { const dx = p[0] - q2[0], dy = p[1] - q2[1], L = Math.hypot(dx, dy); return [p[0] + dx / L * o, p[1] + dy / L * o]; };
    const cen = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], A = ex(a, cen), B = ex(bq, cen), Cc = ex(c, cen), D = ex(d, cen), R1 = [(A[0] + D[0]) / 2, (A[1] + D[1]) / 2], R2 = [(B[0] + Cc[0]) / 2, (B[1] + Cc[1]) / 2], zr = z + 10 + 5.5, ze = z + 9.8;
    r.quad(P(A[0], A[1], ze), P(B[0], B[1], ze), P(R2[0], R2[1], zr), P(R1[0], R1[1], zr), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, 1, 0));
    r.quad(P(Cc[0], Cc[1], ze), P(D[0], D[1], ze), P(R1[0], R1[1], zr), P(R2[0], R2[1], zr), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, 1, 0));
    const gab = new Buf(); gab.tri(P(a[0], a[1], z + 10), P(d[0], d[1], z + 10), P(m1[0], m1[1], zr - 0.4), a, d, m1, null); gab.tri(P(bq[0], bq[1], z + 10), P(c[0], c[1], z + 10), P(m2[0], m2[1], zr - 0.4), bq, c, m2, null);
    const mm = addMesh(G.landscape, b.geo(), SM.mass, "Second detached garage · massing only — by others / per site plan (footprint ≈26' × 22' on L0.0 / L1.0; no plans or elevations in the set)");
    const gm = addMesh(G.landscape, gab.geo(), SM.mass.clone(), "Second detached garage · gable (massing)"); if (gm) gm.material.side = THREE.DoubleSide;
    const rm = addMesh(G.landscape, r.geo(), SM.massRoof.clone(), "Second detached garage · roof (massing, by others)"); if (rm) rm.material.side = THREE.DoubleSide; }
  // concrete curb walls, 30" max incl. 6" curb (L2.0): along the drive edge at the two labels
  { const cw = new Buf(), cc = new Buf(), drive = (model.landscape.regions.drive || [])[0]; let sf = 0;
    if (drive) for (const [lx, ly] of F.curbWalls) {
      const ring = drive.ext, segs = [];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[j], b = ring[i], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (Math.hypot(mx - lx, my - ly) < 16) segs.push([a, b]); }
      for (const [a, b] of segs) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.2) continue; const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; let nx = -uy, ny = ux; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (inPoly(mx + nx * 0.6, my + ny * 0.6, drive.ext)) { nx = -nx; ny = -ny; }
        const cx = mx + nx * 0.34, cy = my + ny * 0.34, top = surfZ(mx - nx * 0.5, my - ny * 0.5) + 0.5, bot = Math.min(ground(cx + nx, cy + ny), top - 0.6) - 0.3;
        prism(ctx, cc, rect(cx, cy, Math.atan2(uy, ux), L + 0.05, 0.67), bot, top, cw); sf += L * (top - bot); }
    }
    addMesh(G.landscape, cw.geo(), SM.conc, "Concrete curb wall · 30\" max height incl. 6\" curb (L2.0, 2 locations)");
    addMesh(G.landscape, cc.geo(), SM.conc, "Concrete curb wall cap"); Q.curbWallSF = sf; }
  // steel landscape edging (3/16" × 4", black) where a planting bed meets lawn or turf: a crisp line that holds the mulch,
  // its top ½" proud of the higher surface
  if (ctx.landPads && ctx.landAt) { const ed = new Buf(), SOFT = new Set(["lawn", "turf", "putting"]); let lf = 0;
    for (const pd of ctx.landPads) { if (pd.land !== "mulch" || pd.slope) continue;
      for (const ring of pd.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[j], b = ring[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
        const n = Math.max(1, Math.ceil(L / 2)), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
        for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n, mx = a[0] + (b[0] - a[0]) * (t0 + t1) / 2, my = a[1] + (b[1] - a[1]) * (t0 + t1) / 2;
          let nb = null; for (const s of [1, -1]) { const q = ctx.landAt(mx - uy * 0.7 * s, my + ux * 0.7 * s); if (q && q !== pd && SOFT.has(q.land)) nb = q; } if (!nb) continue;
          const x0 = a[0] + (b[0] - a[0]) * t0, y0 = a[1] + (b[1] - a[1]) * t0, x1 = a[0] + (b[0] - a[0]) * t1, y1 = a[1] + (b[1] - a[1]) * t1;
          const top = Math.max(surfZ(mx - uy * 0.4, my + ux * 0.4), surfZ(mx + uy * 0.4, my - ux * 0.4)) + 0.05;
          prism(ctx, ed, [[x0 - uy * 0.008, y0 + ux * 0.008], [x1 - uy * 0.008, y1 + ux * 0.008], [x1 + uy * 0.008, y1 - ux * 0.008], [x0 + uy * 0.008, y0 - ux * 0.008]], top - 0.45, top); lf += L / n; } } }
    if (lf) { addMesh(G.landscape, ed.geo(), SM.edge, `Steel landscape edging ≈${Math.round(lf)} LF`, { cast: false }); Q.edgingLF = Math.round(lf); } }
  // limestone pancake boulder accents (L5.x symbols)
  { const geo = rockGeo(17, 3), im = new THREE.InstancedMesh(geo, SM.rock, F.boulders.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    F.boulders.forEach(([x, y, d], i) => { q.setFromEuler(e.set(0, rnd() * 6.3, 0)); m4.compose(v.set(x, surfZ(x, y) + d * 0.12, y), q, s.set(d / 2, d * 0.45, d / 2 * 0.8)); im.setMatrixAt(i, m4); });
    im.castShadow = true; im.receiveShadow = true; G.landscape.add(ctx.pick(im, `Limestone pancake boulder accents · ${F.boulders.length} (L5.x, L6.0)`)); }
}

/* ───────────── surroundings: native trees on the lot, the Hill Country and the Guadalupe's banks beyond ───────────── */
// Every tree here is illustrative placement (not surveyed); the land they stand on is measured (sheet 2 survey on the lot,
// USGS 3DEP lidar beyond, ctx.site). Hill Country savanna around the built area: live-oak motts with Ashe juniper, kept off
// every landscape surface, the drive, pads and utilities. Beyond the lot: juniper / live-oak masses (county land cover:
// ~88 % evergreen forest, ~10 % deciduous), denser on slopes, off the water and the roads, with the bluff's cliff faces
// partly open; bald cypress, pecan and sycamore along the river just above the lidar's water surface. The view corridor
// from the pool terrace to the river is kept open. Existing, so they sit with the site (shown at every stage).
const vhash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v); return (vhash(i, j) * (1 - su) + vhash(i + 1, j) * su) * (1 - sv) + (vhash(i, j + 1) * (1 - su) + vhash(i + 1, j + 1) * su) * sv; };
const smst = (a, b, t) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
export function buildSurroundings(ctx, leafTex) {
  const { G, Q, model } = ctx, rnd = rng(7319), Z = ctx.farZ || ctx.ground, F = (model.landscape || {}).features || {}, S = ctx.site || null;
  const boxes = (ctx.landPads || []).map((pd) => { const xs = pd.rings[0].map((p) => p[0]), ys = pd.rings[0].map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), pd]; });
  const GB = model.garage.bbox, keep = [[-170, 88, 12], [-200, 103, 16], [-12, 62, 30]]; // well, cistern, septic field
  for (const p of F.garage2 || []) keep.push([p[0], p[1], 18]);
  if (F.culvert) for (let t = 0; t <= 1; t += 0.2) keep.push([F.culvert.inlet[0] + (F.culvert.outlet[0] - F.culvert.inlet[0]) * t, F.culvert.inlet[1] + (F.culvert.outlet[1] - F.culvert.inlet[1]) * t, 10]);
  for (const o of F.outlets || []) keep.push([o[0], o[1], 12]);
  // view corridor from the pool terrace to the river: with the lidar, aimed from the water mask at the nearest reach (its
  // spread of bearings plus 6° each side and 40 ft), out past the near bank; without it, straight back as before
  const WV = S && S.waterView(15, -60), VA = WV ? WV.bearing : 0, VX = Math.sin(VA), VY = -Math.cos(VA), VT = Math.tan(Math.min(0.6, (WV ? WV.half : 0.4) + 0.1)), VL = WV ? WV.dist + 110 : 0;
  if (WV) Q.riverView = { distFt: Math.round(WV.dist), bearingDeg: Math.round((VA * 180) / Math.PI), halfDeg: Math.round((Math.atan(VT) * 180) / Math.PI) };
  const inView = WV ? (x, y) => { const dx = x - 15, dy = y + 60, t = dx * VX + dy * VY; if (t < 10 || t > VL) return false; return Math.abs(dx * VY - dy * VX) < 40 + t * VT; }
    : (x, y) => y < -70 && Math.abs(x - 15) < (-70 - y) * 0.55 + 40 && y > -760;
  // measured-site tests: dry ground (crown clear of the lidar water), off the roads and the cul-de-sac
  const dry = (x, y, r) => !S || (S.water(x, y) < 0.02 && S.water(x + r * 0.7, y) < 0.02 && S.water(x - r * 0.7, y) < 0.02 && S.water(x, y + r * 0.7) < 0.02 && S.water(x, y - r * 0.7) < 0.02);
  const offRoad = (x, y, r) => !S || S.roadD(x, y) > r * 0.8 + 12;
  const placed = [];
  const free = (x, y, r) => {
    const m = r + 10;
    if (x > -95 - m && x < 80 + m && y > -75 - m && y < 75 + m) return false; // house, pool terrace, entry court
    if (x > GB[0] - 12 - m && x < GB[2] + 12 + m && y > GB[1] - 12 - m && y < GB[3] + 12 + m) return false;
    if (inView(x, y)) return false; // view from the pool terrace to the river
    for (const [kx, ky, kr] of keep) if (Math.hypot(x - kx, y - ky) < kr + r) return false;
    for (const [x0, y0, x1, y1, pd] of boxes) {
      if (x < x0 - m || x > x1 + m || y < y0 - m || y > y1 + m) continue;
      for (let a = 0; a < 8; a++) { const px = x + Math.cos(a * 0.785) * m, py = y + Math.sin(a * 0.785) * m; if (ctx.ringsIn(pd.rings, px, py)) return false; }
      if (ctx.ringsIn(pd.rings, x, y)) return false;
    }
    if (!offRoad(x, y, r) || !dry(x, y, r)) return false;
    for (const [px, py, pr] of placed) if (Math.hypot(x - px, y - py) < (pr + r) * 0.62) return false;
    return true;
  };
  // woodland density on the measured land: denser on slopes (draws, the bluff's wooded flanks), the steepest faces partly
  // open (limestone ledges), open glades in patches
  const slopeAt = (x, y) => (S ? S.slope(x, y, 20) : 0.1);
  const density = (x, y) => {
    const s = slopeAt(x, y); let d = 0.4 + 0.55 * smst(0.06, 0.5, s);
    if (s > 0.85) d *= 0.3 + 0.7 * smst(0.45, 0.7, vnoise(x / 140 + 3.7, y / 140 + 9.1)); // cliff faces partly open
    return d * (0.35 + 0.65 * smst(0.3, 0.62, vnoise(x / 420 + 1.3, y / 420 + 5.9))); // glades
  };
  // crowns sit on the low side of their footprint, so none hangs off a slope
  const baseZ = (x, y, r) => Math.min(Z(x, y), Z(x + r * 0.5, y), Z(x - r * 0.5, y), Z(x, y + r * 0.5), Z(x, y - r * 0.5));
  // ---- on the lot: live-oak motts with juniper, and singles ----
  const oaks = [], juns = [];
  const tryPut = (list, x, y, r) => { if (!free(x, y, r)) return false; if (S && rnd() > density(x, y) * 1.6) return false; placed.push([x, y, r]); list.push([x, y, r]); return true; };
  for (let c = 0, n = 0; c < 400 && n < 46; c++) {
    const a = rnd() * Math.PI * 2, d = 120 + Math.pow(rnd(), 0.8) * 520, cx = Math.cos(a) * d, cy = Math.sin(a) * d;
    if (!free(cx, cy, 8)) continue; n++;
    const no = rnd() < 0.75 ? 1 + Math.floor(rnd() * 2) : 0, nj = 1 + Math.floor(rnd() * 6);
    for (let i = 0; i < no; i++) tryPut(oaks, cx + (rnd() - 0.5) * 30, cy + (rnd() - 0.5) * 30, 13 + rnd() * 11);
    for (let i = 0; i < nj; i++) { const b = rnd() * 6.3, rr = 14 + rnd() * 26; tryPut(juns, cx + Math.cos(b) * rr, cy + Math.sin(b) * rr, 5 + rnd() * 4.5); }
  }
  for (let c = 0; c < 260; c++) { const a = rnd() * Math.PI * 2, d = 110 + rnd() * 560; (rnd() < 0.35 ? tryPut(oaks, Math.cos(a) * d, Math.sin(a) * d, 11 + rnd() * 10) : tryPut(juns, Math.cos(a) * d, Math.sin(a) * d, 4.5 + rnd() * 4)); }
  const barkM = new THREE.MeshStandardMaterial({ color: 0x4f4336, roughness: 1 });
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), v4 = new THREE.Vector3(), s4 = new THREE.Vector3(), col = new THREE.Color();
  const cardSet = (list, geo, base, sq, trunk, label) => {
    if (!list.length) return;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, side: THREE.DoubleSide, map: leafTex, alphaTest: 0.45 });
    const Hn = trunk ? 0.5 * trunk + sq : 0, tr = trunk ? new THREE.InstancedMesh(skeletonGeo(5150, "oak", Hn, sq), barkM, list.length) : null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach(([x, y, R], i) => {
      const z0 = S ? baseZ(x, y, R) : Z(x, y), H = trunk ? Math.max(4, R * 0.5) * trunk + R * sq : R * sq * 0.82, w = 0.85 + rnd() * 0.3;
      q4.setFromEuler(e4.set(0, rnd() * 6.3, 0)); m4.compose(v4.set(x, z0 + H, y), q4, s4.set(R * w, R * (0.9 + rnd() * 0.2), R / w)); im.setMatrixAt(i, m4);
      im.setColorAt(i, col.setRGB(0.86 + rnd() * 0.2, 0.86 + rnd() * 0.2, 0.84 + rnd() * 0.16));
      if (tr) { m4.compose(v4.set(x, z0, y), q4, s4.set(R * w, H / Hn, R / w)); tr.setMatrixAt(i, m4); }
    });
    im.castShadow = true; im.receiveShadow = true; im.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.45 });
    G.site.add(ctx.pick(im, label)); if (tr) { tr.castShadow = true; G.site.add(ctx.pick(tr, "Live oak trunks · illustrative placement (not surveyed)")); }
  };
  // live oak: broad, low, spreading crown of several lobes; Ashe juniper: dense, foliage to the ground, irregular cone
  // (110 ft+ away, fewer larger cards read the same)
  cardSet(oaks, geoOf(thinCards(cardCanopy(rnd, 760, 0.5, C(0x4a5a32), C(0x3a4829), 0.35, 7), 0.42, 1.5)), null, 0.5, 0.32, `Live oaks · ${oaks.length}, illustrative placement (not surveyed)`);
  cardSet(juns, geoOf(thinCards(cardCanopy(rnd, 420, 1.35, C(0x3c4a34), C(0x56603f), 0.3, 4), 0.42, 1.5)), null, 1.35, 0, `Ashe juniper · ${juns.length}, illustrative placement (not surveyed)`);
  // ---- beyond the lot: tree masses (low-poly crowns) ----
  const far = []; // [x, y, R, pick, species]
  const RMAX = S ? 3000 : 2900;
  if (S) {
    // Hill Country juniper / live-oak masses on the lidar terrain, in motts: a seed, then a few neighbours that pass the same tests
    // rings: the plateau edge close to the house (260–1,300 ft), out to RMAX, then the wooded slopes (the bluff, the draws)
    let hc = 0;
    for (const [r0, r1, cap, s0] of [[260, 1300, 800, 0], [1300, RMAX, 2400, 0], [260, 1700, 700, 0.28]]) for (let c = 0, h0 = hc; c < 30000 && hc - h0 < cap; c++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(r0 * r0 + rnd() * (r1 * r1 - r0 * r0)), x = Math.cos(a) * d, y = Math.sin(a) * d;
      if (s0 && slopeAt(x, y) < s0) continue;
      if (rnd() > density(x, y)) continue;
      const n = 1 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) {
        const px = x + (rnd() - 0.5) * 50, py = y + (rnd() - 0.5) * 50, R = 9 + rnd() * 13, t = rnd();
        if (!free(px, py, R * 0.6)) continue;
        far.push([px, py, R, t, t < 0.3 ? "oak" : "juniper"]); hc++;
      }
    }
    // riverbank: bald cypress at the water's edge, pecan and sycamore on the terrace above it (just above the lidar water)
    const B = S.banks(rnd, RMAX + 300, 1.5), rip = [];
    for (let i = B.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [B[i], B[j]] = [B[j], B[i]]; }
    const near = new Map(), cellK = (x, y) => Math.floor(x / 40) * 100000 + Math.floor(y / 40);
    for (const [x, y, dw, up] of B) {
      if (rip.length >= 700) break;
      if (up < 0.4 || up > 28) continue; // just above the water surface, not up the bluff
      const sp = dw < 18 ? "cypress" : rnd() < 0.36 ? "sycamore" : "pecan", R = sp === "cypress" ? 10 + rnd() * 6 : sp === "pecan" ? 17 + rnd() * 11 : 15 + rnd() * 10;
      if (S.water(x, y) > 0.01 || !offRoad(x, y, R) || inView(x, y) || slopeAt(x, y) > 1.1) continue;
      let ok = true; const k0 = cellK(x, y);
      for (let b = -1; b <= 1 && ok; b++) for (let a = -1; a <= 1 && ok; a++) for (const [qx, qy, qr] of near.get(k0 + a * 100000 + b) || []) if (Math.hypot(x - qx, y - qy) < (qr + R) * 0.55) { ok = false; break; }
      if (!ok) continue;
      if (!near.has(k0)) near.set(k0, []); near.get(k0).push([x, y, R]);
      rip.push([x, y, R, rnd(), sp]);
    }
    far.push(...rip);
    Q.riverTrees = rip.length; Q.hillTrees = hc;
  } else {
    const cluster = (cx, cy, n, spread, rLo, rHi) => { for (let i = 0; i < n; i++) { const a = rnd() * 6.3, d = Math.sqrt(rnd()) * spread, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d; const D = Math.hypot(x, y); if (D < 640 || D > 2900) continue; if (!free(x, y, 6)) continue; const t = rnd(); far.push([x, y, rLo + rnd() * (rHi - rLo), t, t < 0.55 ? "oak" : "juniper"]); } };
    for (let c = 0; c < 230; c++) { const a = rnd() * Math.PI * 2, d = 700 + Math.pow(rnd(), 0.7) * 2100; cluster(Math.cos(a) * d, Math.sin(a) * d, 6 + Math.floor(rnd() * 16), 40 + rnd() * 110, 9, 22); }
  }
  if (far.length) {
    // lighter cards than the lot's trees (fewer, larger leaf clusters): the same leaf texture, so they read as foliage, not blobs
    // distance-graded (mobile budget): the crown keeps 30 % of its cards inside 1,100 ft, 20 % to 1,800 ft and 9 % beyond,
    // where the fog has already taken most of the contrast; cards grow to keep the same leaf cover
    const TIER = [[1100, 0.3], [1800, 0.2], [1e9, 0.09]], tierOf = (x, y) => { const D = Math.hypot(x, y); return TIER.findIndex(([d]) => D < d); };
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, map: leafTex, alphaTest: 0.4 });
    const tag = S ? "illustrative placement (not surveyed)" : "illustrative, not mapped";
    const KINDS = [ // species: crown, height/spread, label
      ["oak", cardCanopy(rnd, 120, 0.72, C(0x4b5c34), C(0x3a4829), 0.35, 5), 0.72, `Hill Country live oak masses · ${tag}`],
      ["juniper", cardCanopy(rnd, 100, 1.2, C(0x3c4a34), C(0x535e3e), 0.3, 3), 1.2, `Hill Country Ashe juniper masses · ${tag}`],
      ["cypress", cardCanopy(rnd, 110, 2.0, C(0x5c6a3a), C(0x77834a), 0.35, 3), 2.0, `Bald cypress along the Guadalupe · ${tag}`],
      ["pecan", cardCanopy(rnd, 120, 0.95, C(0x4e6236), C(0x647a41), 0.3, 5), 0.95, `Pecan along the Guadalupe · ${tag}`],
      ["sycamore", cardCanopy(rnd, 120, 1.05, C(0x67793f), C(0x8b9a5c), 0.4, 4), 1.05, `Sycamore along the Guadalupe · ${tag}`],
    ];
    for (const [sp, cv, sq, label] of KINDS) {
      const L = far.filter((f) => f[4] === sp); if (!L.length) continue;
      const items = L.map(([x, y, R]) => { q4.setFromEuler(e4.set(0, rnd() * 6.3, 0)); const z0 = S ? baseZ(x, y, R) : Z(x, y); const m = new THREE.Matrix4().compose(v4.set(x, z0 + R * sq * 0.85, y), q4, s4.set(R, R, R));
        const k = 0.72 + rnd() * 0.36; return [tierOf(x, y), m, new THREE.Color().setRGB(k * (0.95 + rnd() * 0.1), k, k * (0.9 + rnd() * 0.1))]; });
      TIER.forEach(([, f], ti) => {
        const T = items.filter((it) => it[0] === ti); if (!T.length) return;
        const im = new THREE.InstancedMesh(geoOf(thinCards(cv, f, 1 / Math.sqrt(f))), mat, T.length);
        T.forEach(([, m, c], i) => { im.setMatrixAt(i, m); im.setColorAt(i, c); });
        im.receiveShadow = false; im.castShadow = false; G.site.add(ctx.pick(im, label));
      });
    }
  }
  Q.existingTrees = oaks.length + juns.length;
}
