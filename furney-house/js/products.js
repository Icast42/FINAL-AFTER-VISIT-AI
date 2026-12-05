// Plumbing fixtures and appliances as installed products (same bar as devices.js): real proportions, eased / bevelled
// edges, the small parts a homeowner sees (trip levers, aerators, burner caps, gaskets, standoff handles, valves).
// Every builder works in a LOCAL frame in feet: +x to the product's right (facing it), +y up from the finished floor
// (or deck), +z out of the wall toward the room, origin on the wall face at floor level. It returns
// { key: [BufferGeometry, ...] } with keys por | chrome | steel | dark | white | bowl | bowlSteel | glass | copper,
// which interior.js places (yaw + plan point) and merges by material.
import * as THREE from "three";

const IN = 1 / 12;
// finish keys (interior.js maps each to a material): the selections book names the finish per room, so fittings are
// built into the key of their finish: gold = Brizo Luxe Gold, fgold = California Faucets French Gold, bgold = Signature
// Hardware Brushed Gold, nickel = brushed nickel, pnickel = polished nickel, black = matte black; red = Wolf knobs;
// gsteel = griddle plate; cinder / coal / concrete = SILGRANIT and concrete bowls (inside-out like `bowl`); panel = the
// room's cabinet finish (panel-ready appliances); lit = displays / lamps; wine / bev = cooler interiors; clear = glass.
export const KEYS = ["por", "chrome", "steel", "dark", "white", "bowl", "bowlSteel", "glass", "copper", "gold", "fgold", "bgold", "nickel", "pnickel", "black", "red", "gsteel", "cinder", "coal", "concrete", "panel", "lit", "wine", "bev", "clear", "tint"];
const out = () => Object.fromEntries(KEYS.map((k) => [k, []]));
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

// ── Wolf DF48450DG/S/P/LP (selections p20, photo p65): 48" dual-fuel range, 4 dual-stacked burners on two continuous
// cast-iron grates either side of a double-zone griddle, two ovens (18" left, 30" right) with framed dark windows and
// full-width tube handles, 8 red knobs (Wolf standard) with the Gourmet touch display between, island trim, legs ──
export function range48() {
  const o = out(), W = 3.99, D = 2.3, H = 3.0, Bx = (w, h, d, x, y, z) => T(new THREE.BoxGeometry(w, h, d), x, y + h / 2, z);
  o.steel.push(T(rbox(W, 2.7, D - 0.12, 0.012, 0.006), 0, 0.12, (D - 0.12) / 2)); // carcass (sides), 1.4" .. cooktop
  o.dark.push(Bx(W - 0.1, 0.12, D - 0.4, 0, 0, D / 2 - 0.1)); // shadow under the kick
  for (const lx of [-W / 2 + 0.17, 0, W / 2 - 0.17]) o.steel.push(Bx(0.3, 0.13, 0.22, lx, 0, D - 0.13)); // leg covers
  o.steel.push(T(rbox(W - 0.02, 0.24, 0.05, 0.01, 0.006), 0, 0.12, D - 0.06)); // kick panel
  // ovens: doors with a bevelled picture frame round the dark window, tube handle on two standoffs
  const xl0 = -W / 2 + 0.01, xs = -W / 2 + 1.475, xr1 = W / 2 - 0.01;
  for (const [a, b, m] of [[xl0, xs, 0.3], [xs + 0.025, xr1, 0.43]]) {
    const w = b - a, cx = (a + b) / 2, y0 = 0.36, y1 = 2.17;
    o.steel.push(T(rbox(w, y1 - y0, 0.08, 0.02, 0.012), cx, y0, D - 0.04));
    const gw = w - 2 * m, gy0 = 0.78, gy1 = 1.76;
    o.glass.push(Bx(gw, gy1 - gy0, 0.012, cx, gy0, D + 0.004));
    for (const e of [-1, 1]) { o.steel.push(Bx(0.05, gy1 - gy0 + 0.1, 0.02, cx + e * (gw / 2 + 0.025), gy0 - 0.05, D + 0.008)); o.steel.push(Bx(gw + 0.1, 0.05, 0.02, cx, e > 0 ? gy1 : gy0 - 0.05, D + 0.008)); }
    o.chrome.push(T(cylX(0.046, w - 0.22, 14), cx, 2.04, D + 0.2));
    for (const e of [-1, 1]) { o.chrome.push(T(cylZ(0.034, 0.18, 10), cx + e * (w / 2 - 0.16), 2.04, D)); o.chrome.push(T(lathe([[0, 0], [0.052, 0], [0.052, 0.03], [0, 0.03]], 12).rotateZ(Math.PI / 2), cx + e * (w / 2 - 0.11) + (e > 0 ? 0.03 : 0), 2.04, D + 0.2)); }
    if (m > 0.4) { o.chrome.push(Bx(0.46, 0.1, 0.012, cx, 0.5, D + 0.004)); o.dark.push(Bx(0.4, 0.06, 0.012, cx, 0.52, D + 0.008)); } // WOLF badge
  }
  // control panel: 8 red knobs on bezels, the Gourmet display in the middle
  o.steel.push(T(rbox(W - 0.01, 0.66, 0.06, 0.012, 0.008), 0, 2.19, D - 0.03));
  for (const kx of [-1.59, -1.29, -0.97, -0.43, 0.43, 0.95, 1.29, 1.62]) {
    o.chrome.push(T(lathe([[0, 0], [0.125, 0], [0.125, 0.012], [0.105, 0.02], [0, 0.02]], 16).rotateX(Math.PI / 2), kx, 2.42, D));
    o.red.push(T(lathe([[0, 0], [0.104, 0], [0.104, 0.03], [0.096, 0.1], [0.085, 0.125], [0, 0.13]], 16).rotateX(Math.PI / 2), kx, 2.42, D + 0.015));
    o.chrome.push(Bx(0.014, 0.07, 0.01, kx, 2.45, D + 0.145)); // indicator
  }
  o.steel.push(Bx(0.56, 0.3, 0.02, 0, 2.28, D + 0.005)); o.glass.push(Bx(0.48, 0.22, 0.012, 0, 2.32, D + 0.012)); o.lit.push(Bx(0.18, 0.06, 0.004, 0, 2.43, D + 0.02));
  // cooktop: deck, two burner wells with continuous grates, the double griddle between, island trim at the back
  o.steel.push(T(rbox(W, 0.1, D - 0.02, 0.02, 0.01), 0, 2.82, (D - 0.02) / 2 + 0.01));
  o.steel.push(T(rbox(W, 0.1, 0.14, 0.02, 0.01), 0, 2.92, 0.07));
  const zc = D / 2 + 0.06, gd = D - 0.45;
  for (const e of [-1, 1]) {
    const gx = e * 1.42, gw = 1.06;
    o.dark.push(Bx(gw, 0.02, gd, gx, 2.92, zc)); // well
    for (const s of [-1, 1]) { o.dark.push(Bx(gw, 0.07, 0.06, gx, 2.97, zc + s * (gd / 2 - 0.03))); o.dark.push(Bx(0.06, 0.07, gd, gx + s * (gw / 2 - 0.03), 2.97, zc)); }
    o.dark.push(Bx(gw, 0.07, 0.06, gx, 2.97, zc));
    for (const bz of [-gd / 4, gd / 4]) {
      o.dark.push(T(lathe([[0, 0], [0.2, 0], [0.18, 0.04], [0, 0.045]], 14), gx, 2.92, zc + bz));
      o.dark.push(T(lathe([[0, 0], [0.12, 0], [0.12, 0.03], [0.1, 0.05], [0, 0.05]], 14), gx, 2.95, zc + bz));
      for (let k = 0; k < 4; k++) { const g = new THREE.BoxGeometry(0.05, 0.06, 0.27); g.translate(0, 0.03, 0.26); g.rotateY((k * Math.PI) / 2 + Math.PI / 4); o.dark.push(T(g, gx, 2.97, zc + bz)); }
    }
  }
  o.steel.push(Bx(1.7, 0.08, gd + 0.06, 0, 2.92, zc)); // griddle surround
  o.gsteel.push(Bx(1.58, 0.03, gd - 0.2, 0, 2.985, zc - 0.06)); // the plate (two zones under one plate)
  o.dark.push(Bx(1.5, 0.02, 0.09, 0, 2.995, zc + gd / 2 - 0.1)); // front grease trough
  return o;
}

// ── Sub-Zero CL4850UFD/O (selections p20, photo p66): 48" panel-ready over-and-under — French doors over the freezer
// drawer, the top grille behind its own panel, black toe kick. Panels in the room's cabinet finish (rift white oak,
// skinny shaker per p13) with cabinet bar pulls (built into `dark`). W = opening width incl. any filler. ──
export function ref48(H = 7.0, W = 4.0) {
  const o = out(), D = 2.0, g = 0.014, t = 0.07, zf = D - t;
  o.dark.push(T(rbox(W - 0.02, H - 0.3, D - t - 0.02, 0.01, 0.004), 0, 0.3, (D - t) / 2)); // case behind the panels
  o.dark.push(T(new THREE.BoxGeometry(W - 0.04, 0.32, 0.04), 0, 0.16, D - 0.22)); // toe kick (black)
  const yD = 1.98, yT = H - 0.94; // drawer top, doors top (grille panel above)
  const pan = (w, y0, y1, x) => { for (const q of shakerPanel(w - g, y1 - y0 - g, t)) o.panel.push(T(q, x, y0 + g / 2, zf)); };
  pan(W, 0.34, yD); pan(W / 2, yD, yT, -W / 4); pan(W / 2, yD, yT, W / 4); pan(W, yT, H);
  for (const e of [-1, 1]) for (const q of barPullGeo(3.0)) { const c = q.clone(); c.rotateZ(Math.PI / 2); o.dark.push(T(c, e * 0.2, yD + 0.5 + 1.5, D)); }
  for (const q of barPullGeo(2.6)) o.dark.push(T(q.clone(), 0, yD - 0.28, D));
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

/* ════════ Final Selections products (selections book 12/2026, Ferguson picture books pp. 27–89) ════════ */
const Bx = (w, h, d, x = 0, y = 0, z = 0) => T(new THREE.BoxGeometry(w, h, d), x, y + h / 2, z); // standing on y
// box with UVs in feet (wood grain keeps its scale and runs up the stiles), corner at its own placement
export function boxFt(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(x, y, z);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)); uv.setXY(i, ax > 0.5 ? p.getZ(i) : p.getX(i), ay > 0.5 ? p.getZ(i) : p.getY(i)); }
  return g;
}
// skinny-shaker panel (Michael Edwards "Skinny Shaker", p13): 1" stiles and rails round a field recessed ¼".
// Local: centred in x, y = 0..h, back at z = 0, face at z = t.
export function shakerPanel(w, h, t = 0.06, sw = 0.085, rec = 0.03, bv = 0.025) {
  if (w < 0.35 || h < 0.35) return [boxFt(w, h, t, 0, h / 2, t / 2)]; // a narrow drawer front stays a slab
  // 45° inside profile from the frame to the field (bottom rail catches light, the top one shades the field)
  const hw = w / 2 - sw, y0 = sw, y1 = h - sw, p = [], n = [], uv = [];
  const quad = (A, B, Cc, D, N) => { for (const v of [A, B, Cc, A, Cc, D]) { p.push(...v); n.push(...N); uv.push(v[0], v[1]); } };
  const k = Math.SQRT1_2;
  quad([-hw, y0, t], [-hw + bv, y0 + bv, t - rec], [-hw + bv, y1 - bv, t - rec], [-hw, y1, t], [k, 0, k]);
  quad([hw, y1, t], [hw - bv, y1 - bv, t - rec], [hw - bv, y0 + bv, t - rec], [hw, y0, t], [-k, 0, k]);
  quad([hw, y0, t], [hw - bv, y0 + bv, t - rec], [-hw + bv, y0 + bv, t - rec], [-hw, y0, t], [0, k, k]);
  quad([-hw, y1, t], [-hw + bv, y1 - bv, t - rec], [hw - bv, y1 - bv, t - rec], [hw, y1, t], [0, -k, k]);
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return [boxFt(w - 2 * sw + 0.004, h - 2 * sw + 0.004, t - rec, 0, h / 2, (t - rec) / 2),
    boxFt(sw, h, t, -w / 2 + sw / 2, h / 2, t / 2), boxFt(sw, h, t, w / 2 - sw / 2, h / 2, t / 2),
    boxFt(w - 2 * sw, sw, t, 0, sw / 2, t / 2), boxFt(w - 2 * sw, sw, t, 0, h - sw / 2, t / 2), g];
}
// matte black round bar pull geometry (bar along x, posts back to z = 0)
export function barPullGeo(len) {
  const g = [T(cylX(0.021, len, 8), 0, 0, 0.1)];
  for (const e of [-1, 1]) { const p = new THREE.CylinderGeometry(0.016, 0.016, 0.1, 6, 1, true); p.rotateX(Math.PI / 2); g.push(T(p, e * (len / 2 - 0.06), 0, 0.05)); }
  return g;
}

// ── Signature Hardware Carraway (SHK447385, photos p41/p49/p52): two-piece skirted elongated chair-height toilet,
// squared skirt and tank, slow-close seat, tank lever in the bath's finish (`fin`) on the front-left ──
export function carraway(fin = "chrome") {
  const o = out(), z0 = 0.05, L = 2.25;
  const skirt = rrShape(1.18, L - 0.62, 0.36); // the skirted bowl, squared front
  o.por.push(T(ext(skirt, 1.3, 0.06, 6), 0, 0, z0 + 0.62 + (L - 0.62) / 2 - 0.02));
  o.por.push(T(rbox(1.22, 1.3, 0.66, 0.1, 0.05), 0, 0, z0 + 0.33)); // rear of the bowl casting under the tank
  o.por.push(T(rbox(1.46, 1.16, 0.62, 0.1, 0.05), 0, 1.36, z0 + 0.31)); // tank, gap line above the bowl
  o.por.push(T(rbox(1.5, 0.08, 0.68, 0.1, 0.03), 0, 2.52, z0 + 0.33)); // lid
  o.white.push(T(ext(rrShape(1.16, 1.55, 0.42), 0.05, 0.02, 6), 0, 1.3, z0 + 0.62 + 0.78)); // seat
  o.white.push(T(ext(rrShape(1.14, 1.53, 0.42), 0.05, 0.02, 6), 0, 1.355, z0 + 0.62 + 0.79)); // lid (closed)
  o.white.push(T(rbox(0.9, 0.08, 0.16, 0.04, 0.02), 0, 1.3, z0 + 0.68)); // hinge block
  o[fin].push(T(lathe([[0, 0], [0.05, 0], [0.05, 0.015], [0, 0.02]], 12).rotateX(Math.PI / 2), -0.5, 2.3, z0 + 0.62)); // lever hub
  { const p = rbox(0.07, 0.22, 0.03, 0.03, 0.01); o[fin].push(T(p, -0.5, 2.1, z0 + 0.65)); }
  o.chrome.push(T(lathe([[0, 0], [0.09, 0], [0.09, 0.015], [0.04, 0.03], [0, 0.03]]).rotateX(Math.PI / 2), -0.45, 0.55, 0));
  o.chrome.push(T(cylZ(0.03, 0.2), -0.45, 0.55, 0)); o.chrome.push(T(knob(0.045, 0.08).rotateX(Math.PI / 2), -0.45, 0.55, 0.2));
  o.chrome.push(tube([[-0.45, 0.55, 0.14], [-0.47, 0.9, 0.16], [-0.45, 1.3, 0.2]], 0.018, 8, 6));
  return o;
}
// ── Kohler Veil K-5401 intelligent toilet (primary bath, photo p46): one piece, tankless, sculpted low rear body ──
export function veil() {
  const o = out(), z0 = 0.05;
  o.por.push(T(ext(elongShape(1.28, 2.3, 0.75), 1.3, 0.1), 0, 0, z0));
  o.por.push(T(rbox(1.3, 0.55, 0.85, 0.36, 0.12), 0, 1.25, z0 + 0.42)); // the rear hood (electronics, no tank)
  o.white.push(T(ext(elongShape(1.2, 1.6, 0.2), 0.05, 0.02), 0, 1.3, z0 + 0.72));
  o.white.push(T(ext(elongShape(1.18, 1.58, 0.2), 0.05, 0.02), 0, 1.355, z0 + 0.73));
  o.lit.push(Bx(0.12, 0.02, 0.01, 0.38, 1.62, z0 + 0.86)); // status light on the hood
  return o;
}

// ── deck-mounted kitchen fittings, local: origin on the deck behind the bowl, +z toward the bowl ──
// Brizo Odin 63075LF pull-down (photos p32–35): straight round body, tight arc spout, cylindrical spray head, the
// HLK175 lever (round hub on the right, slim upright lever). `fin` = finish key.
export function odin(fin = "gold") {
  const o = out(), H = 1.0, R = 0.78;
  o[fin].push(lathe([[0, 0], [0.085, 0], [0.085, 0.02], [0.06, 0.035], [0, 0.035]], 18));
  o[fin].push(lathe([[0.058, 0.03], [0.058, H], [0.04, H + 0.03], [0, H + 0.03]], 16));
  o[fin].push(tube([[0, H, 0], [0, H + 0.22, 0.01], [0, H + 0.42, 0.18], [0, H + 0.36, R * 0.62], [0, H + 0.12, R - 0.02]], 0.036, 22, 10));
  o[fin].push(T(lathe([[0, 0], [0.044, 0], [0.047, 0.04], [0.047, 0.28], [0.038, 0.3], [0, 0.3]], 14), 0, H - 0.2, R)); // spray head
  o.dark.push(T(cylY(0.032, 0.008, 12), 0, H - 0.205, R));
  o[fin].push(T(cylX(0.06, 0.1, 16), 0.105, 0.36, 0)); // handle hub
  o[fin].push(T(lathe([[0.018, 0], [0.016, 0.36], [0, 0.37]], 10), 0.13, 0.36, 0));
  return o;
}
// Brizo deck soap dispenser RP79275 + InSinkErator air switch 69080 (photos p33/p35), in the faucet finish
export function soapAndAir(fin = "gold", dx = 0.42) {
  const o = out();
  o[fin].push(T(lathe([[0, 0], [0.07, 0], [0.07, 0.015], [0.048, 0.03], [0.048, 0.2], [0.04, 0.22], [0, 0.22]], 16), dx, 0, 0));
  o[fin].push(T(cylZ(0.016, 0.22, 8), dx, 0.19, 0));
  o[fin].push(T(lathe([[0, 0], [0.095, 0], [0.09, 0.03], [0.07, 0.05], [0, 0.055]], 18), -dx, 0, 0)); // air switch: domed button
  return o;
}
// Brizo Kintsu 62506LF widespread pull-down (utility, photo p36): tall arc spout on a round body, knob handles at 8"
export function kintsuWide(fin = "gold") {
  const o = out(), H = 0.55, R = 0.6;
  o[fin].push(lathe([[0, 0], [0.08, 0], [0.08, 0.02], [0.05, 0.035], [0, 0.035]], 16));
  o[fin].push(lathe([[0.05, 0.03], [0.045, H], [0, H]], 14));
  o[fin].push(tube([[0, H - 0.02, 0], [0, H + 0.4, 0.02], [0, H + 0.55, 0.3], [0, H + 0.3, R]], 0.032, 20, 9));
  o[fin].push(T(lathe([[0, 0], [0.04, 0], [0.042, 0.22], [0, 0.23]], 12), 0, H + 0.06, R));
  for (const e of [-1, 1]) {
    o[fin].push(T(lathe([[0, 0], [0.06, 0], [0.06, 0.02], [0.035, 0.03], [0.035, 0.13], [0, 0.13]], 14), e * 0.33, 0, 0));
    o[fin].push(T(rbox(0.2, 0.05, 0.07, 0.03, 0.012), e * 0.33 + e * 0.06, 0.12, 0.01)); // flat knob blade
  }
  return o;
}
// Brizo Kintsu 62807LF wall-mount pot filler (photo p37): flange, articulating arms folded flat to the wall, knob, spout.
// Local: wall face z = 0, origin at the supply height.
export function potFiller(fin = "gold") {
  const o = out(), y = 0;
  o[fin].push(T(lathe([[0, 0], [0.09, 0], [0.09, 0.02], [0.05, 0.04], [0, 0.045]], 16).rotateX(Math.PI / 2), 0, y, 0));
  o[fin].push(T(cylZ(0.03, 0.3, 10), 0, y, 0.02));
  o[fin].push(T(cylY(0.05, 0.16, 12), 0, y - 0.08, 0.3)); // first swivel
  o[fin].push(T(cylX(0.028, 0.85, 10), 0.42, y, 0.3)); // arm 1 (folded along the wall)
  o[fin].push(T(cylY(0.05, 0.16, 12), 0.85, y - 0.08, 0.3)); // elbow
  o[fin].push(T(cylX(0.028, 0.8, 10), 0.45, y + 0.02, 0.42)); // arm 2 folded back
  o[fin].push(T(cylY(0.045, 0.14, 12), 0.05, y - 0.06, 0.42));
  o[fin].push(T(cylY(0.026, 0.26, 10), 0.05, y - 0.3, 0.42)); // spout
  o[fin].push(T(rbox(0.06, 0.16, 0.06, 0.02, 0.01), 0.85, y + 0.08, 0.3)); // knob on the elbow (ribbed lever-knob)
  return o;
}
// Brizo Litze 61043LF bar faucet (photo p39): matte black body and high arc, knurled lever in Luxe Gold
export function litze(fin = "black", accent = "gold") {
  const o = out(), H = 0.62, R = 0.48;
  o[fin].push(lathe([[0, 0], [0.075, 0], [0.075, 0.02], [0.05, 0.035], [0, 0.035]], 16));
  o[fin].push(lathe([[0.05, 0.03], [0.048, H], [0, H]], 14));
  o[fin].push(tube([[0, H - 0.02, 0], [0, H + 0.45, 0.0], [0, H + 0.55, 0.25], [0, H + 0.32, R]], 0.03, 20, 9));
  o[fin].push(T(cylY(0.035, 0.08, 10), 0, H + 0.24, R));
  o[fin].push(T(cylX(0.045, 0.09, 12), 0.08, 0.32, 0));
  o[accent].push(T(cylX(0.022, 0.24, 10), 0.25, 0.32, 0)); // knurled lever
  return o;
}
// Signature Hardware Ridgeway pull-down (outdoor kitchen, photo p38): stainless, round body, arched spout, side lever
export function ridgeway() { const o = odin("steel"); return o; }

// ── bath lavatory fittings (widespread 8"), local: origin on the deck behind the bowl, +z toward the bowl ──
// spout: "angle" San Elijo / Sefina (vertical tube, square turn, short drop); "square" Allaria (flat square bar);
// "arc" Lexia / Invari (high arc). handles: "lever", "knob" (Allaria clear knobs), "block" (Invari black handles).
export function lavWide({ spout = "arc", handle = "lever", fin = "chrome", accent = null, spread = 0.67, s = 1 } = {}) {
  const o = out(), H = 0.44 * s, R = 0.44 * s, F = o[fin], A = o[accent || fin];
  F.push(lathe([[0, 0], [0.075 * s, 0], [0.075 * s, 0.02], [0.05 * s, 0.035], [0, 0.035]], 16));
  if (spout === "square") {
    F.push(T(rbox(0.07 * s, H + 0.2, 0.07 * s, 0.012, 0.006), 0, 0.03, 0));
    F.push(T(rbox(0.07 * s, 0.07 * s, R + 0.04, 0.012, 0.006), 0, H + 0.16, R / 2));
    F.push(T(rbox(0.07 * s, 0.1, 0.07 * s, 0.012, 0.006), 0, H + 0.08, R));
  } else {
    F.push(lathe([[0.045 * s, 0.03], [0.04 * s, H], [0, H]], 14));
    const pts = spout === "angle" ? [[0, H - 0.02, 0], [0, H + 0.2 * s, 0], [0, H + 0.26 * s, 0.07 * s], [0, H + 0.26 * s, R * 0.75], [0, H + 0.22 * s, R], [0, H + 0.12 * s, R + 0.02]]
      : [[0, H - 0.02, 0], [0, H + 0.24 * s, 0.03], [0, H + 0.33 * s, R * 0.45], [0, H + 0.22 * s, R * 0.9], [0, H + 0.08 * s, R]];
    F.push(tube(pts, 0.028 * s, 18, 8));
  }
  for (const e of [-1, 1]) {
    const hx = e * spread / 2;
    F.push(T(lathe([[0, 0], [0.055, 0], [0.055, 0.02], [0.035, 0.03], [0.035, 0.12], [0, 0.12]], 12), hx, 0, 0));
    if (handle === "knob") o.clear.push(T(rbox(0.13, 0.11, 0.13, 0.02, 0.01), hx, 0.12, 0));
    else if (handle === "block") { A.push(T(rbox(0.22, 0.06, 0.06, 0.02, 0.01), hx, 0.13, 0)); }
    else { const l = rbox(0.05, 0.035, 0.24, 0.015, 0.008); l.translate(0, 0, 0.1); l.rotateY(-e * 0.7); A.push(T(l, hx, 0.12, 0)); }
  }
  return o;
}
// Signature Hardware Hibiscus single-hole (Powder 2, photo p42): square column, flat blade spout and top lever, chrome
export function hibiscus(fin = "chrome") {
  const o = out();
  o[fin].push(T(rbox(0.16, 0.5, 0.16, 0.02, 0.008), 0, 0, 0));
  o[fin].push(T(rbox(0.13, 0.04, 0.42, 0.01, 0.006), 0, 0.42, 0.21));
  o[fin].push(T(rbox(0.05, 0.03, 0.22, 0.01, 0.005), 0, 0.5, -0.02));
  return o;
}
// Kohler Components wall-mount widespread (Powder 1, photo p40): ribbon spout and two wheel handles, matte black.
// Local: wall face z = 0, origin at the spout height.
export function kohlerWall(fin = "black") {
  const o = out();
  o[fin].push(T(lathe([[0, 0], [0.07, 0], [0.07, 0.015], [0, 0.02]], 14).rotateX(Math.PI / 2), 0, 0, 0));
  o[fin].push(tube([[0, 0, 0], [0, 0, 0.35], [0, -0.06, 0.6], [0, -0.16, 0.7]], 0.032, 14, 8));
  for (const e of [-1, 1]) {
    o[fin].push(T(lathe([[0, 0], [0.06, 0], [0.06, 0.015], [0, 0.02]], 14).rotateX(Math.PI / 2), e * 0.45, 0.1, 0));
    o[fin].push(T(cylZ(0.022, 0.1, 8), e * 0.45, 0.1, 0));
    const wh = new THREE.TorusGeometry(0.09, 0.022, 6, 18); o[fin].push(T(wh, e * 0.45, 0.1, 0.12)); // wheel
    o[fin].push(T(cylZ(0.04, 0.05, 10), e * 0.45, 0.1, 0.095));
  }
  return o;
}

// ── showers, local: wall face z = 0, origin at the floor ──
// head: "rain" (8" round), "round6" FundamentALL 6", "essential" Brizo round, "invari" (bezel face); valve plate
// "round" or "rsq" (rounded square: Sefina / Allaria); handle "lever" or "thermo" (Brizo thermostatic: knob + lever)
export function showerTrim({ fin = "chrome", head = "round6", headY = 6.75, valveY = 3.8, plate = "round", lever = "lever", spoutY = 0, arm = 0.62 } = {}) {
  const o = out(), F = o[fin], fl = () => lathe([[0, 0], [0.11, 0], [0.11, 0.01], [0.05, 0.035], [0, 0.035]], 16).rotateX(Math.PI / 2);
  F.push(T(fl(), 0, headY, 0));
  F.push(tube([[0, headY, 0], [0, headY + 0.03, arm * 0.55], [0, headY - 0.08, arm]], 0.03, 10, 8));
  const hr = head === "rain" ? 0.33 : head === "round6" ? 0.26 : 0.29;
  F.push(T(lathe([[0, -0.07], [hr, -0.07], [hr + 0.015, -0.05], [hr * 0.9, -0.02], [0.05, 0.03], [0, 0.03]], 22), 0, headY - 0.1, arm + 0.05));
  o.dark.push(T(cylY(hr - 0.04, 0.004, 22), 0, headY - 0.175, arm + 0.05)); // nozzle face
  if (plate === "rsq") F.push(T(ext(rrShape(0.56, 0.56, 0.12), 0.04, 0.012, 4).rotateX(-Math.PI / 2), 0, valveY, 0));
  else F.push(T(lathe([[0, 0], [0.29, 0], [0.29, 0.02], [0.26, 0.04], [0, 0.04]], 22).rotateX(Math.PI / 2), 0, valveY, 0));
  F.push(T(lathe([[0, 0], [0.08, 0], [0.075, 0.12], [0, 0.13]], 14).rotateX(Math.PI / 2), 0, valveY, 0.03));
  if (lever === "thermo") { F.push(T(rbox(0.05, 0.3, 0.05, 0.015, 0.008), 0.1, valveY - 0.3, 0.15)); F.push(T(cylX(0.05, 0.06, 12), 0.08, valveY, 0.12)); }
  else F.push(T(rbox(0.05, 0.035, 0.36, 0.015, 0.008), 0, valveY - 0.02, 0.3));
  if (spoutY) { F.push(T(fl(), 0, spoutY, 0)); F.push(tube([[0, spoutY, 0], [0, spoutY, 0.38], [0, spoutY - 0.08, 0.52]], 0.045, 10, 10)); F.push(T(cylY(0.018, 0.08, 8), 0, spoutY + 0.03, 0.42)); }
  return o;
}
// primary steam shower extras (photos p44–46): California Faucets hand shower on its wall holder (French Gold),
// ThermaSol SignaTouch LCD control and SteamVection round steam head (polished nickel)
export function steamKit(fin = "fgold") {
  const o = out();
  o[fin].push(T(rbox(0.14, 0.22, 0.12, 0.04, 0.015), 0, 4.6, 0.06)); // holder / outlet elbow
  o[fin].push(T(lathe([[0, 0], [0.028, 0], [0.032, 0.62], [0.09, 0.7], [0.1, 0.78], [0, 0.8]], 14), 0, 4.1, 0.16)); // hand shower in the holder
  o[fin].push(tube([[0, 4.55, 0.08], [0.05, 3.2, 0.12], [-0.08, 2.6, 0.1], [0, 4.1, 0.16]], 0.016, 18, 6)); // hose loop
  o.pnickel.push(T(rbox(0.5, 0.36, 0.04, 0.05, 0.015), 1.3, 4.3, 0.02)); // SignaTouch bezel
  o.lit.push(Bx(0.4, 0.26, 0.01, 1.3, 4.35, 0.045));
  o.pnickel.push(T(lathe([[0, 0], [0.12, 0], [0.12, 0.02], [0.08, 0.05], [0, 0.055]], 16).rotateX(Math.PI / 2), 1.3, 0.8, 0)); // SteamVection head
  return o;
}
// California Faucets San Elijo 3808 deck roman tub filler + hand shower (photo p44), local like lavWide
export function tubFiller(fin = "fgold") {
  const o = lavWide({ spout: "angle", handle: "lever", fin, spread: 0.95, s: 1.35 });
  o[fin].push(T(lathe([[0, 0], [0.06, 0], [0.06, 0.15], [0, 0.16]], 12), 0.75, 0, 0));
  o[fin].push(T(lathe([[0, 0], [0.03, 0], [0.034, 0.5], [0.06, 0.58], [0, 0.6]], 12), 0.75, 0.15, 0)); // hand shower in its deck holder
  return o;
}

// ── sinks: undermount bowls by material key (SILGRANIT cinder / coal, concrete, china, stainless) ──
export function sinkBowl(w, d, depth, r, key = "bowl", drain = "chrome", dz = 0) {
  const o = out();
  o[key].push(T(rbox(w, depth, d, r, Math.min(0.06, r * 0.6)), 0, -depth, 0));
  o[drain].push(T(lathe([[0, 0], [0.085, 0], [0.085, 0.004], [0.06, 0.008], [0.06, 0.006], [0, 0.006]], 16), 0, -depth + 0.002, dz));
  o.dark.push(T(cylY(0.055, 0.009, 12), 0, -depth + 0.003, dz));
  return o;
}

// ── LG WKEX200HWA WashTower (primary closet, photo p69): one 27" unit, washer under dryer, Center Control panel ──
export function washTower() {
  const o = out(), w = 2.25, h = 6.2, d = 2.5;
  o.white.push(T(rbox(w, h - 0.08, d, 0.05, 0.025), 0, 0.08, d / 2));
  o.dark.push(Bx(w - 0.3, 0.08, d - 0.3, 0, 0, d / 2));
  o.glass.push(Bx(w - 0.16, 0.42, 0.012, 0, 3.0, d + 0.003)); // Center Control glass band
  o.lit.push(Bx(0.42, 0.12, 0.006, 0.55, 3.15, d + 0.01)); o.lit.push(Bx(0.06, 0.06, 0.006, -0.85, 3.18, d + 0.01));
  o.dark.push(Bx(w - 0.04, 0.012, 0.01, 0, 2.95, d + 0.002)); o.dark.push(Bx(w - 0.04, 0.012, 0.01, 0, 3.44, d + 0.002));
  for (const cy of [1.5, 4.75]) {
    const R = 0.86;
    o.white.push(T(lathe([[0, 0], [R, 0], [R, 0.04], [R - 0.06, 0.08], [R * 0.72, 0.1], [0, 0.1]], 28).rotateX(Math.PI / 2), 0, cy, d));
    o.glass.push(T(lathe([[0, 0], [R * 0.7, 0], [R * 0.6, 0.04], [0, 0.07]], 28).rotateX(Math.PI / 2), 0, cy, d + 0.09)); // tinted glass
  }
  return o;
}
// ── Miele CVA7845 built-in coffee (photo p68): CleanSteel frame round the dispenser bay, black glass, display.
// Local: centred, y = 0 at the bottom of the niche, face at z = 0 (into +z). w = 23.4", h = 17.75" ──
export function mieleCoffee() {
  const o = out(), w = 1.95, h = 1.48;
  o.glass.push(T(rbox(w, h, 0.05, 0.02, 0.008), 0, 0, -0.025));
  o.steel.push(Bx(w - 0.06, 0.8, 0.02, 0, 0.14, 0.01)); // steel band round the bay
  o.dark.push(Bx(0.62, 0.66, 0.012, 0, 0.2, 0.022)); // dispenser bay
  o.steel.push(Bx(0.2, 0.1, 0.12, 0, 0.72, 0.05)); // central spout
  o.steel.push(Bx(0.56, 0.03, 0.18, 0, 0.21, 0.09)); // drip tray grille
  o.lit.push(Bx(0.34, 0.1, 0.006, 0, 1.18, 0.003)); o.lit.push(Bx(0.9, 0.012, 0.006, 0, 1.08, 0.003));
  return o;
}
// ── Wolf MD24TE/S microwave drawer (photo p67): steel, black control strip with display, wide dark window ──
export function wolfMicro() {
  const o = out(), w = 1.98, h = 1.25;
  o.steel.push(T(rbox(w, h, 0.06, 0.015, 0.008), 0, 0, -0.03));
  o.glass.push(Bx(w - 0.06, 0.2, 0.012, 0, h - 0.24, 0.005)); o.lit.push(Bx(0.16, 0.06, 0.006, 0.05, h - 0.17, 0.014));
  o.glass.push(Bx(1.55, 0.6, 0.012, 0, 0.3, 0.005));
  o.dark.push(Bx(0.3, 0.05, 0.008, 0, 0.13, 0.006)); // badge
  return o;
}
// ── panel-ready glass-door cooler (Landmark 15" wine / 24" beverage, photos p68/p72): the room's panel frames the
// glass, lit interior behind, black kick grille, cabinet pull. Local: centred, y = 0 at the toe, face at z = 0 ──
export function glassCooler(w, h, kind = "wine", latch = 1) {
  const o = out(), sw = 0.24, kick = 0.33, t = 0.06;
  o.dark.push(Bx(w - 0.02, kick - 0.02, 0.04, 0, 0, -0.1));
  for (let k = 0; k < 6; k++) o.dark.push(Bx(w - 0.2, 0.02, 0.02, 0, 0.06 + k * 0.04, -0.07)); // louvres
  const y0 = kick + 0.01, y1 = h - 0.01, ph = y1 - y0;
  o.panel.push(boxFt(sw, ph, t, -w / 2 + sw / 2 + 0.006, y0 + ph / 2, -t / 2), boxFt(sw, ph, t, w / 2 - sw / 2 - 0.006, y0 + ph / 2, -t / 2));
  o.panel.push(boxFt(w - 2 * sw, sw, t, 0, y0 + sw / 2, -t / 2), boxFt(w - 2 * sw, sw, t, 0, y1 - sw / 2, -t / 2));
  const gi = new THREE.PlaneGeometry(w - 2 * sw + 0.02, ph - 2 * sw + 0.02); o[kind].push(T(gi, 0, y0 + ph / 2, -0.05)); // just behind the frame, in front of the cabinet box
  o.tint.push(T(new THREE.PlaneGeometry(w - 2 * sw + 0.02, ph - 2 * sw + 0.02), 0, y0 + ph / 2, -0.015));
  for (const q of barPullGeo(Math.min(1.4, ph - 0.5))) { const c = q.clone(); c.rotateZ(Math.PI / 2); o.dark.push(T(c, -latch * (w / 2 - 0.12), y0 + ph * 0.55, 0)); }
  return o;
}
// ── Wolf PL461912 46" liner (inside the custom hood): steel shell, three baffle filters, lights, control lip.
// Local: centred, y = 0 at the liner's underside, back at z = 0 ──
export function hoodLiner(L = 3.83, D = 1.58) {
  const o = out();
  o.steel.push(Bx(L, 0.06, D, 0, 0, D / 2));
  o.steel.push(Bx(L, 0.16, 0.05, 0, -0.1, D - 0.025)); // front lip with the controls
  o.glass.push(Bx(0.5, 0.08, 0.01, L / 2 - 0.5, -0.07, D + 0.002));
  for (let i = 0; i < 3; i++) { const fx = (i - 1) * (L - 0.5) / 3; for (let k = 0; k < 7; k++) o.gsteel.push(Bx((L - 0.7) / 3, 0.03, 0.06, fx, -0.035, 0.25 + k * 0.12)); }
  for (const e of [-1, 1]) for (const zz of [D - 0.25]) o.lit.push(T(cylY(0.07, 0.01, 14), e * (L / 2 - 0.35), -0.012, zz));
  return o;
}
// ── Coyote C3SL36LP built-in grill (photo p70): drop-in on the counter; local: origin at the island face, y = 0 at
// the counter top, +z out of the island ──
export function coyoteGrill() {
  const o = out(), W = 3.0, D = 1.75;
  o.steel.push(Bx(W, 0.62, 0.06, 0, -0.62, 0.03)); // control fascia, set in the island face
  for (const kx of [-1.07, -0.4, -0.04, 0.27, 0.91]) { o.steel.push(T(knob(0.085, 0.12).rotateX(Math.PI / 2), kx, -0.3, 0.06)); o.dark.push(T(cylZ(0.11, 0.01, 16), kx, -0.3, 0.055)); }
  o.dark.push(Bx(0.32, 0.08, 0.01, 1.2, -0.16, 0.065)); // logo plate
  o.steel.push(Bx(W, 0.1, D, 0, 0, -D / 2)); // firebox rim on the counter
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(D - 0.1, 0); sh.quadraticCurveTo(D - 0.08, 0.45, D - 0.3, 0.72); sh.quadraticCurveTo(D * 0.5, 0.86, 0.05, 0.78); sh.lineTo(0, 0);
  const hood = new THREE.ExtrudeGeometry(sh, { depth: W - 0.06, bevelEnabled: false, curveSegments: 6 }); hood.rotateY(-Math.PI / 2); hood.translate(W / 2 - 0.03, 0.1, -D + 0.02);
  o.steel.push(hood);
  o.chrome.push(T(cylX(0.04, W - 0.5, 12), 0, 0.62, 0.02)); for (const e of [-1, 1]) o.chrome.push(T(cylZ(0.028, 0.16, 8), e * (W / 2 - 0.35), 0.62, -0.12));
  o.glass.push(T(lathe([[0, 0], [0.09, 0], [0.09, 0.02], [0, 0.03]], 16).rotateX(Math.PI / 2), 0, 0.55, -0.12)); // thermometer
  return o;
}
// Coyote access doors (double, beveled trim) and the 3-drawer cabinet; local: centred, y = 0 at the bottom, face z = 0
export function coyoteDoors(w, h) {
  const o = out(), b = 0.1;
  o.steel.push(Bx(w, h, 0.04, 0, 0, 0.02)); // trim frame
  for (const e of [-1, 1]) { o.steel.push(Bx(w / 2 - b - 0.01, h - 2 * b, 0.05, e * (w / 4 - b / 4), b, 0.05)); o.chrome.push(T(cylY(0.025, h * 0.45, 10), e * 0.15, h * 0.3, 0.17)); for (const yy of [h * 0.32, h * 0.72]) o.chrome.push(T(cylZ(0.018, 0.1, 6), e * 0.15, yy, 0.07)); }
  return o;
}
export function coyoteDrawers(w, h) {
  const o = out(), b = 0.1, dh = (h - 2 * b) / 3;
  o.steel.push(Bx(w, h, 0.04, 0, 0, 0.02));
  for (let k = 0; k < 3; k++) { o.steel.push(Bx(w - 2 * b, dh - 0.03, 0.05, 0, b + k * dh, 0.05)); o.chrome.push(T(cylX(0.025, w * 0.6, 10), 0, b + k * dh + dh * 0.62, 0.17)); for (const e of [-1, 1]) o.chrome.push(T(cylZ(0.018, 0.1, 6), e * w * 0.26, b + k * dh + dh * 0.62, 0.07)); }
  return o;
}
// Avallon AFR242SSODRH 24" outdoor refrigerator (photo p71): solid stainless door, right hinge, bar handle, kick grille
export function avallon(h = 2.83) {
  const o = out(), w = 1.98;
  o.steel.push(T(rbox(w, h - 0.3, 0.08, 0.02, 0.01), 0, 0.3, -0.04));
  o.dark.push(Bx(w - 0.04, 0.26, 0.02, 0, 0.02, -0.06)); for (let k = 0; k < 4; k++) o.steel.push(Bx(w - 0.3, 0.02, 0.02, 0, 0.06 + k * 0.05, -0.04));
  o.chrome.push(T(cylY(0.03, h - 0.8, 10), -w / 2 + 0.15, 0.6, 0.12)); for (const yy of [0.68, h - 0.3]) o.chrome.push(T(cylZ(0.02, 0.12, 6), -w / 2 + 0.15, yy, 0));
  return o;
}

// ── bath accessories (p22, photos pp. 85–89): toilet tissue holder, towel ring, towel bar; local: wall z = 0 ──
export function tissueHolder(fin = "black", two = false) {
  const o = out(), F = o[fin], ros = () => lathe([[0, 0], [0.09, 0], [0.09, 0.02], [0.08, 0.035], [0, 0.035]], 14).rotateX(Math.PI / 2);
  F.push(T(ros(), 0, 0, 0)); F.push(T(cylZ(0.022, 0.24, 8), 0, 0, 0.03)); F.push(T(cylX(0.02, 0.42, 8), 0.19, 0, 0.26));
  if (two) { F.push(T(ros(), 0.42, 0, 0)); F.push(T(cylZ(0.022, 0.24, 8), 0.42, 0, 0.03)); }
  return o;
}
export function towelRing(fin = "black") {
  const o = out(), F = o[fin];
  for (const e of [-1, 1]) { F.push(T(lathe([[0, 0], [0.07, 0], [0.07, 0.02], [0, 0.03]], 12).rotateX(Math.PI / 2), e * 0.24, 0, 0)); F.push(T(cylZ(0.02, 0.14, 8), e * 0.24, 0, 0.02)); }
  const r = new THREE.TorusGeometry(0.24, 0.018, 6, 14, Math.PI); r.rotateZ(Math.PI); F.push(T(r, 0, 0, 0.15)); // Priya double-post U ring
  return o;
}
export function towelBar(len = 2.0, fin = "black") {
  const o = out(), F = o[fin];
  for (const e of [-1, 1]) { F.push(T(lathe([[0, 0], [0.08, 0], [0.08, 0.02], [0, 0.03]], 12).rotateX(Math.PI / 2), e * len / 2, 0, 0)); F.push(T(cylZ(0.022, 0.2, 8), e * len / 2, 0, 0.02)); }
  F.push(T(cylX(0.022, len + 0.08, 8), 0, 0, 0.2));
  return o;
}
