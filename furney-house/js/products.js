// Plumbing fixtures and appliances as installed products (same bar as devices.js): real proportions, eased / bevelled
// edges, the small parts a homeowner sees (trip levers, aerators, burner caps, gaskets, standoff handles, valves).
// Every builder works in a LOCAL frame in feet: +x to the product's right (facing it), +y up from the finished floor
// (or deck), +z out of the wall toward the room, origin on the wall face at floor level. It returns
// { key: [BufferGeometry, ...] } with keys por | chrome | steel | dark | white | bowl | bowlSteel | glass | copper,
// which interior.js places (yaw + plan point) and merges by material.
import * as THREE from "three";

const IN = 1 / 12;
const out = () => ({ por: [], chrome: [], steel: [], dark: [], white: [], bowl: [], bowlSteel: [], glass: [], copper: [] });
const T = (g, x = 0, y = 0, z = 0) => { g.translate(x, y, z); return g; };

// rounded-rectangle plan shape centred on the origin (shape Y becomes local +z)
export function rrShape(w, d, r, cx = 0, cy = 0, hole = false) {
  r = Math.max(0.002, Math.min(r, w / 2 - 1e-4, d / 2 - 1e-4));
  const s = hole ? new THREE.Path() : new THREE.Shape(), x = w / 2, y = d / 2;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  if (cx || cy) { const pts = s.curves; for (const c of pts) for (const k of ["v0", "v1", "v2"]) if (c[k]) { c[k].x += cx; c[k].y += cy; } }
  return s;
}
// extrude a plan shape upward from y = 0 to y = h with an eased edge `bev` (shape is inset so the bevel lands on the size)
// (mobile budget: curve / bevel segments scale with the radius they round: a sub-inch eased edge is one chamfer, an
// inch-scale corner a few facets; normals stay smooth enough at walk distance and it costs ~1/8 of the triangles)
export const segFor = (r) => Math.max(2, Math.min(8, Math.round(2 + r * 12 * 1.2)));
const bevSegFor = (bev) => (bev >= 0.04 ? 3 : bev >= 0.015 ? 2 : 1);
export function ext(shape, h, bev = 0, seg = 6) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1e-3, h - 2 * bev), bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: bev > 0 ? bevSegFor(bev) : 0, curveSegments: seg });
  g.rotateX(Math.PI / 2); g.translate(0, h - bev, 0);
  return g;
}
// rounded box: plan w × d with corner radius r, height h, edge bevel bev; centred in x/z, sitting on y = 0
export const rbox = (w, h, d, r = 0.03, bev = 0.012) => ext(rrShape(w - 2 * bev, d - 2 * bev, Math.max(0.002, r - bev)), h, bev, segFor(r));
const lathe = (pts, seg = 18) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), seg);
const cylY = (r, h, seg = 14) => T(new THREE.CylinderGeometry(r, r, h, seg), 0, h / 2, 0); // standing on y = 0
const cylZ = (r, len, seg = 12) => { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateX(Math.PI / 2); return T(g, 0, 0, len / 2); }; // out of the wall along +z
const cylX = (r, len, seg = 12) => { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateZ(Math.PI / 2); return g; }; // centred, along x
const tube = (pts, r, seg = 24, rad = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, rad, false);
const knob = (r, h) => lathe([[0, 0], [r * 1.08, 0], [r * 1.08, h * 0.18], [r, h * 0.3], [r * 0.96, h * 0.92], [r * 0.8, h], [0, h]], 16); // on y = 0, along +y

// elongated bowl plan: straight-sided back of depth `back`, half-ellipse front; total length L along +z from z = 0
function elongShape(w, L, back) {
  const s = new THREE.Shape(), a = w / 2, b = L - back;
  s.moveTo(-a, 0); s.lineTo(a, 0); s.lineTo(a, back);
  for (let i = 1; i <= 16; i++) { const t = (i / 16) * Math.PI; s.lineTo(a * Math.cos(t), back + b * Math.sin(t)); }
  s.lineTo(-a, 0);
  return s;
}

// ── one-piece skirted elongated toilet (concealed trapway), seat and lid down, dual-flush button, stop + supply ──
export function toilet() {
  const o = out(), z0 = 0.06; // tank stands 3/4" off the wall
  o.por.push(T(ext(elongShape(1.18, 1.55, 0.25), 1.18, 0.07), 0, 0, z0 + 0.72)); // skirted bowl
  o.por.push(T(rbox(1.36, 0.72, 0.62, 0.16, 0.06), 0, 0, z0 + 0.31)); // body behind the bowl (one-piece casting)
  o.por.push(T(rbox(1.44, 1.24, 0.66, 0.14, 0.06), 0, 1.0, z0 + 0.33)); // tank, from mid-body to 27"
  o.por.push(T(rbox(1.48, 0.09, 0.7, 0.15, 0.03), 0, 2.24, z0 + 0.33)); // tank lid
  o.white.push(T(ext(elongShape(1.22, 1.62, 0.22), 0.05, 0.018), 0, 1.18, z0 + 0.7)); // seat
  o.white.push(T(ext(elongShape(1.2, 1.6, 0.22), 0.05, 0.02), 0, 1.235, z0 + 0.71)); // lid (closed)
  for (const e of [-1, 1]) o.chrome.push(T(rbox(0.12, 0.05, 0.16, 0.03, 0.01), e * 0.32, 1.22, z0 + 0.66)); // seat hinges
  o.chrome.push(T(lathe([[0, 0], [0.09, 0], [0.09, 0.015], [0.075, 0.03], [0, 0.03]]), 0, 2.33, z0 + 0.33)); // dual-flush push button
  // angle stop on the wall, braided supply up to the fill valve
  o.chrome.push(T(lathe([[0, 0], [0.09, 0], [0.09, 0.015], [0.04, 0.03], [0, 0.03]]).rotateX(Math.PI / 2), -0.45, 0.55, 0));
  o.chrome.push(T(cylZ(0.03, 0.2), -0.45, 0.55, 0));
  o.chrome.push(T(knob(0.045, 0.08).rotateX(Math.PI / 2), -0.45, 0.55, 0.2));
  o.chrome.push(tube([[-0.45, 0.55, 0.14], [-0.47, 0.75, 0.16], [-0.45, 0.95, 0.2]], 0.018, 8, 6));
  return o;
}

// ── gooseneck faucet: escutcheon, tapered body, swept spout with aerator, side lever ──
export function faucet(reach = 0.65, h = 1.05, pull = false) {
  const o = out();
  o.chrome.push(lathe([[0, 0], [0.11, 0], [0.11, 0.012], [0.085, 0.03], [0.06, 0.04], [0, 0.04]], 20));
  o.chrome.push(lathe([[0.062, 0.04], [0.052, 0.25], [0.045, h * 0.7], [0.042, h], [0, h]], 16));
  o.chrome.push(tube([[0, h - 0.04, 0], [0, h + reach * 0.32, reach * 0.12], [0, h + reach * 0.34, reach * 0.55], [0, h + reach * 0.1, reach * 0.95], [0, h - 0.18, reach]], 0.036, 24, 10));
  const sp = lathe([[0.048, 0], [0.05, 0.03], [0.05, pull ? 0.34 : 0.16], [0.043, pull ? 0.36 : 0.18], [0, pull ? 0.36 : 0.18]], 16);
  o.chrome.push(T(sp.rotateX(Math.PI), 0, h - 0.16, reach));
  o.dark.push(T(cylY(0.034, 0.01, 12), 0, h - 0.17 - (pull ? 0.36 : 0.18), reach)); // aerator
  o.chrome.push(T(knob(0.05, 0.1).rotateZ(-Math.PI / 2), 0.04, h * 0.55, 0)); // lever hub
  o.chrome.push(tube([[0.13, h * 0.55, 0], [0.26, h * 0.6, 0], [0.4, h * 0.66, -0.02]], 0.016, 6, 6)); // lever
  return o;
}

// ── undermount bowl: drawn as a closed rounded box seen from inside (back faces), set just under the counter hole ──
export function undermountBowl(w, d, depth, r, steel) {
  const o = out(), key = steel ? "bowlSteel" : "bowl";
  o[key].push(T(rbox(w, depth, d, r, Math.min(0.08, r * 0.6)), 0, -depth, 0)); // drawn BackSide: three flips the normals inward (FLIP_SIDED)
  o.chrome.push(T(lathe([[0, 0], [0.085, 0], [0.085, 0.004], [0.06, 0.008], [0.06, 0.006], [0, 0.006]], 16), 0, -depth + 0.002, steel ? d * 0.18 : 0));
  o.dark.push(T(cylY(0.055, 0.009, 12), 0, -depth + 0.003, steel ? d * 0.18 : 0));
  return o;
}

// ── 48" professional range: rounded body, 6 burners under continuous cast-iron grates, griddle-less, knobs, 2 ovens ──
export function range48() {
  const o = out(), W = 4.0, D = 2.2, H = 3.0;
  o.steel.push(T(rbox(W, H - 0.35, D - 0.05, 0.02, 0.01), 0, 0.35, D / 2)); // body
  o.dark.push(T(rbox(W - 0.2, 0.35, D - 0.3, 0.01, 0.005), 0, 0, D / 2 - 0.15)); // recessed toe kick
  o.steel.push(T(rbox(W, 0.05, D + 0.04, 0.03, 0.012), 0, H - 0.05, D / 2)); // cooktop rim
  o.steel.push(T(rbox(W, 0.75, 0.22, 0.04, 0.02), 0, H - 0.03, 0.11)); // island-trim backguard
  // grates: 3 sections, each a frame of square cast bars with fingers over two burners
  for (const gx of [-1.33, 0, 1.33]) {
    const gw = 1.28, gd = D - 0.5, y = H + 0.03, zc = D / 2 + 0.05;
    for (const e of [-1, 1]) { o.dark.push(T(rbox(gw, 0.06, 0.06, 0.01, 0.006), gx, y, zc + e * (gd / 2 - 0.03))); o.dark.push(T(rbox(0.06, 0.06, gd, 0.01, 0.006), gx + e * (gw / 2 - 0.03), y, zc)); }
    o.dark.push(T(rbox(gw, 0.06, 0.06, 0.01, 0.006), gx, y, zc));
    for (const bz of [-gd / 4, gd / 4]) {
      o.dark.push(T(lathe([[0, 0], [0.19, 0], [0.17, 0.035], [0, 0.04]], 16), gx, H, zc + bz)); // burner base
      o.dark.push(T(lathe([[0, 0], [0.11, 0], [0.11, 0.03], [0.09, 0.045], [0, 0.045]], 16), gx, H + 0.03, zc + bz)); // cap
      for (let k = 0; k < 4; k++) { const t = (k * Math.PI) / 2 + Math.PI / 4, g = rbox(0.045, 0.05, 0.26, 0.01, 0.005); g.translate(0, 0, 0.24); g.rotateY(t); o.dark.push(T(g, gx, y, zc + bz)); } // fingers
    }
  }
  // control panel: 8 knobs with skirts on a slightly raised bezel
  o.steel.push(T(rbox(W - 0.08, 0.36, 0.05, 0.02, 0.01), 0, H - 0.42, D + 0.005));
  for (let k = 0; k < 8; k++) { const kx = -1.75 + k * 0.5; o.dark.push(T(lathe([[0, 0], [0.1, 0], [0.1, 0.012], [0, 0.012]], 16).rotateX(Math.PI / 2), kx, H - 0.24, D + 0.055)); o.steel.push(T(knob(0.07, 0.11).rotateX(Math.PI / 2), kx, H - 0.24, D + 0.06)); }
  // ovens: 30" + 18", doors with framed dark glass, tube handles on standoffs
  for (const [ox, w] of [[-0.68, 2.5], [1.28, 1.36]]) {
    const z = D + 0.03;
    o.steel.push(T(rbox(w - 0.05, 2.0, 0.08, 0.02, 0.012), ox, 0.4, D - 0.02));
    o.dark.push(T(rbox(w - 0.55, 0.9, 0.02, 0.05, 0.006), ox, 0.95, z + 0.04)); // window
    o.chrome.push(T(cylX(0.04, w - 0.3), ox, 2.15, z + 0.2));
    for (const e of [-1, 1]) o.chrome.push(T(cylZ(0.025, 0.2), ox + e * (w / 2 - 0.3), 2.15, z));
  }
  return o;
}

// ── 48" built-in refrigerator: french doors over a freezer drawer, flush stainless, tube handles, top grille ──
export function ref48(H = 7.0) {
  const o = out(), W = 3.98, D = 2.0, g = 0.012;
  o.steel.push(T(rbox(W, H, D - 0.12, 0.01, 0.006), 0, 0, (D - 0.12) / 2)); // case
  o.dark.push(T(rbox(W - 0.06, 0.8, 0.04, 0.01, 0.004), 0, H - 0.85, D - 0.1)); // top grille
  for (let k = 0; k < 14; k++) o.steel.push(T(new THREE.BoxGeometry(W - 0.2, 0.02, 0.02), 0, H - 0.8 + k * 0.05 + 0.01, D - 0.07)); // grille louvres
  const zD = H - 0.9, zB = 2.3, door = (x, w, y0, y1) => o.steel.push(T(rbox(w - g, y1 - y0 - g, 0.12, 0.025, 0.015), x, y0 + g / 2, D - 0.06));
  door(-W / 4, W / 2, zB, zD); door(W / 4, W / 2, zB, zD); door(0, W, 0.35, zB); // doors + drawer
  o.dark.push(T(rbox(W - 0.1, 0.35, 0.04, 0.01, 0.004), 0, 0, D - 0.2)); // toe grille
  const zf = D + 0.06;
  for (const e of [-1, 1]) {
    o.chrome.push(T(cylY(0.04, 3.2), e * 0.2, zB + 0.6, zf + 0.2)); // vertical handles
    for (const yy of [zB + 0.75, zB + 3.65]) o.chrome.push(T(cylZ(0.028, 0.2), e * 0.2, yy, zf));
  }
  o.chrome.push(T(cylX(0.04, 3.0), 0, zB - 0.3, zf + 0.2));
  for (const e of [-1, 1]) o.chrome.push(T(cylZ(0.028, 0.2), e * 1.35, zB - 0.3, zf));
  return o;
}

// ── front-load washer or dryer (27" class): rounded white case, console with display + dial, door ring and glass ──
export function laundry(kind = "washer", w = 2.3, h = 3.1, d = 2.3) {
  const o = out();
  o.white.push(T(rbox(w, h - 0.12, d, 0.06, 0.03), 0, 0.12, d / 2));
  o.dark.push(T(rbox(w - 0.2, 0.12, d - 0.2, 0.02, 0.01), 0, 0, d / 2)); // feet / kick shadow
  o.dark.push(T(rbox(w * 0.36, 0.2, 0.02, 0.03, 0.006), w * 0.1, h - 0.42, d)); // display
  o.chrome.push(T(knob(0.12, 0.08).rotateX(Math.PI / 2), -w * 0.25, h - 0.32, d));
  if (kind === "washer") o.white.push(T(rbox(0.65, 0.3, 0.03, 0.04, 0.01), -w * 0.3 + 0.05, h - 0.45, d)); // detergent drawer
  o.dark.push(T(rbox(w - 0.04, 0.012, 0.02, 0.005, 0.003), 0, h - 0.62, d)); // console seam
  const cy = (h - 0.65) / 2 + 0.2, R = Math.min(w, h) * 0.3;
  o.chrome.push(T(new THREE.TorusGeometry(R, 0.07, 8, 32), 0, cy, d + 0.07));
  o.white.push(T(lathe([[0, 0], [R + 0.1, 0], [R + 0.1, 0.05], [R, 0.07], [0, 0.07]], 32).rotateX(Math.PI / 2), 0, cy, d));
  const dome = kind === "washer" ? new THREE.SphereGeometry(R * 1.25, 32, 5, 0, Math.PI * 2, 0, 0.62) : new THREE.CylinderGeometry(R - 0.02, R - 0.02, 0.02, 32);
  dome.rotateX(Math.PI / 2);
  o.glass.push(T(dome, 0, cy, kind === "washer" ? d + 0.07 - R * 1.25 * Math.cos(0.62) : d + 0.09));
  o.chrome.push(T(rbox(0.08, 0.35, 0.06, 0.03, 0.01), R * 0.95, cy - 0.17, d + 0.07)); // door handle
  return o;
}

// ── wall-hung condensing tankless water heater with its piping, isolation valves and condensate line ──
export function tankless() {
  const o = out(), w = 1.45, h = 2.2, d = 0.8;
  o.white.push(T(rbox(w, h, d, 0.08, 0.03), 0, 0, d / 2));
  o.dark.push(T(rbox(0.45, 0.28, 0.02, 0.04, 0.008), 0, h * 0.55, d)); // control display
  o.white.push(T(cylY(0.17, 0.6), 0.25, h, 0.35)); o.white.push(T(cylY(0.13, 0.6), -0.2, h, 0.35)); // concentric vent / intake
  for (const [x, k] of [[-0.4, "copper"], [0, "copper"], [0.35, "copper"], [0.55, "white"]]) {
    o[k].push(T(cylY(0.04, 1.2), x, -1.2, 0.3));
    if (k === "copper") { o.chrome.push(T(rbox(0.12, 0.12, 0.12, 0.02, 0.01), x, -0.6, 0.3)); o.dark.push(T(rbox(0.22, 0.03, 0.05, 0.01, 0.005), x + 0.05, -0.5, 0.36)); } // ball valve + handle
  }
  return o;
}

// ── 60" alcove soaking tub, integral apron, wall spout + diverter trim and round shower set (built by the caller) ──
export function alcoveTub(L = 5.0, W = 2.5, H = 1.75) {
  const o = out();
  const sh = rrShape(L - 0.04, W - 0.04, 0.03); sh.holes.push(rrShape(L - 0.45, W - 0.5, 0.4)); // rim ring: the hole walls are the basin sides
  o.por.push(T(ext(sh, H, 0.02, 8), 0, 0, W / 2));
  o.por.push(T(ext(rrShape(L - 0.4, W - 0.45, 0.42), 0.04, 0.015, 8), 0, 0.28, W / 2)); // basin floor
  o.chrome.push(T(lathe([[0, 0], [0.11, 0], [0.11, 0.006], [0.08, 0.012], [0, 0.012]], 16), -L / 2 + 0.55, 0.32, W / 2)); // drain
  return o;
}

// ── round shower set: rain head on an arm with flange, pressure-balance valve trim with lever, tub spout optional ──
export function showerSet(headY = 6.9, valveY = 3.8, spoutY = 0) {
  const o = out(), flange = () => lathe([[0, 0], [0.12, 0], [0.12, 0.01], [0.05, 0.035], [0, 0.035]], 18).rotateX(Math.PI / 2);
  o.chrome.push(T(flange(), 0, headY + 0.05, 0));
  o.chrome.push(tube([[0, headY + 0.05, 0], [0, headY + 0.08, 0.35], [0, headY + 0.02, 0.62]], 0.03, 10));
  o.chrome.push(T(lathe([[0, -0.08], [0.3, -0.08], [0.32, -0.06], [0.3, -0.03], [0.04, 0], [0, 0]], 24), 0, headY + 0.02, 0.7)); // 8" rain head
  o.dark.push(T(cylY(0.27, 0.004, 24), 0, headY - 0.065, 0.7)); // nozzle face
  o.chrome.push(T(lathe([[0, 0], [0.3, 0], [0.3, 0.02], [0.27, 0.04], [0, 0.04]], 24).rotateX(Math.PI / 2), 0, valveY, 0)); // valve trim plate
  o.chrome.push(T(knob(0.07, 0.12).rotateX(Math.PI / 2), 0, valveY, 0.04));
  o.chrome.push(T(rbox(0.06, 0.04, 0.45, 0.02, 0.01), 0, valveY - 0.02, 0.32)); // lever
  if (spoutY) { o.chrome.push(T(flange(), 0, spoutY, 0)); o.chrome.push(T(rbox(0.16, 0.12, 0.55, 0.06, 0.03), 0, spoutY - 0.06, 0.28)); }
  return o;
}

// ── cabinet bar pull: round bar on two posts (local: centred, along x, projecting +z from z = 0) ──
export function barPull(len) {
  const o = out(), r = 0.021; // ½" bar: 8 sides with smooth normals reads round at arm's length; posts are open tubes
  o.dark.push(T(cylX(r, len, 8), 0, 0, 0.1));
  for (const e of [-1, 1]) { const p = new THREE.CylinderGeometry(0.016, 0.016, 0.1, 6, 1, true); p.rotateX(Math.PI / 2); o.dark.push(T(p, e * (len / 2 - 0.06), 0, 0.05)); }
  return o;
}
export { IN };

// ── supply register, 10×4 class: stamped frame, angled louvres and the damper lever. Face-down, hung from the ceiling
// plane (y = 0 → −0.05); `wall` gives the same grille centred on its plane, facing ±z ──
export function registerGeo(w = 1.05, d = 0.5, wall = false) {
  const parts = [], fr = rrShape(w, d, 0.03); fr.holes.push(rrShape(w - 0.16, d - 0.14, 0.015, 0, 0, true));
  parts.push(T(ext(fr, 0.035, 0.01, 2), 0, -0.035, 0));
  const n = 9, sp = (d - 0.16) / n; // louvres: thin stamped blades (plain slabs; the bevel was sub-millimetre)
  for (let i = 0; i < n; i++) { const g = new THREE.BoxGeometry(w - 0.17, 0.006, sp * 1.25); g.rotateX(0.55); parts.push(T(g, 0, -0.027, -(d - 0.16) / 2 + (i + 0.5) * sp)); }
  parts.push(T(new THREE.BoxGeometry(0.05, 0.012, 0.09), w / 2 - 0.2, -0.044, 0)); // damper lever
  const g = mergeAll(parts);
  if (wall) { g.translate(0, 0.025, 0); g.rotateX(Math.PI / 2); }
  return g;
}
// ── wall sconce (vanity / hall / exterior): round backplate, short arm, frosted cylinder shade between black caps.
// Local: wall face at z = 0, +z out of the wall, centred on the outlet box height. Returns { metal, glass } geometries ──
export function sconceGeo() {
  const metal = [], glass = [], zc = 0.34;
  metal.push(lathe([[0, 0], [0.16, 0], [0.16, 0.02], [0.13, 0.05], [0, 0.05]], 20).rotateX(Math.PI / 2)); // backplate
  metal.push(T(cylZ(0.028, zc - 0.05, 8), 0, 0, 0.05)); // arm
  metal.push(T(cylY(0.03, 0.09, 8), 0, -0.045, zc)); // socket collar
  for (const [y, s] of [[0.26, 1], [-0.27, -1]]) metal.push(T(lathe(((q) => (s > 0 ? q : q.reverse()))([[0, 0], [0.165, 0], [0.165, 0.025 * s], [0, 0.03 * s]]), 20), 0, y, zc)); // caps (profile bottom → top: faces out)
  glass.push(T(new THREE.CylinderGeometry(0.15, 0.15, 0.52, 20, 1, true), 0, 0, zc));
  return { metal: mergeAll(metal), glass: mergeAll(glass) };
}
// ── ceiling fan: turned motor housing, blade irons and rounded paddle blades; hangs from y = 0 at the canopy ──
export function fanGeo(drop = 0.9) {
  const metal = [], blade = [];
  // lathe profiles run bottom → top so the faces point out (top → bottom turned them inside out: from the floor you
  // saw the canopy's inner cap, a disc lying exactly in the ceiling plane, which z-fought the ceiling). The canopy's
  // top is sunk 0.04' up into the ceiling, so no face of it is coplanar with the finished ceiling.
  metal.push(lathe([[0, -0.12], [0.22, -0.1], [0.26, 0], [0.265, 0.04], [0, 0.04]], 18)); // canopy
  metal.push(T(cylY(0.045, drop - 0.1, 8), 0, -drop, 0)); // downrod
  metal.push(T(lathe([[0, -0.18], [0.16, -0.18], [0.3, -0.14], [0.38, -0.05], [0.36, 0.05], [0.2, 0.14], [0, 0.14]], 20), 0, -drop - 0.12, 0)); // motor
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2, b = ext(rrShape(2.2, 0.48, 0.22), 0.035, 0, 3), ir = rbox(0.55, 0.04, 0.12, 0.04, 0); // square edges: the ease on a 3/8" blade is not seen from the floor
    b.translate(1.55, -drop - 0.17, 0); b.rotateY(a); blade.push(b);
    ir.translate(0.55, -drop - 0.14, 0); ir.rotateY(a); metal.push(ir);
  }
  return { metal: mergeAll(metal), blade: mergeAll(blade) };
}
export function mergeAll(list) {
  const geos = list.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (!["position", "normal", "uv"].includes(k)) q.deleteAttribute(k); return q; });
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2); let o = 0;
  for (const g of geos) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) U.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; }
  const r = new THREE.BufferGeometry(); r.setAttribute("position", new THREE.BufferAttribute(P, 3)); r.setAttribute("normal", new THREE.BufferAttribute(N, 3)); r.setAttribute("uv", new THREE.BufferAttribute(U, 2));
  return r;
}
