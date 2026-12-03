// Exterior installed products, modelled to real proportions with eased edges and their small parts: wall lanterns,
// eave double floods, garage up/down sconces, frost-free sillcocks, A/C condensers, the gas meter set, K-style gutters
// and downspouts. Each builder returns parts in a LOCAL frame (feet): +z out of the wall face (z = 0 on the face),
// +y up, x along the wall. `Kit` collects placed parts per material and merges them into one mesh per material.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const IN = 1 / 12;

// box with eased (bevelled) edges, centred on (x, y, z); r = edge radius
export function bevelBox(w, h, d, r = 0.25 * IN, seg = 2) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const s = new THREE.Shape(), x0 = -w / 2 + r, y0 = -h / 2 + r, x1 = w / 2 - r, y1 = h / 2 - r;
  s.moveTo(x0, y0); s.lineTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0, y1); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: seg, curveSegments: 4 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}
const cyl = (r0, r1, h, n = 20) => new THREE.CylinderGeometry(r0, r1, h, n);
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  return g.applyMatrix4(m);
};

let MATS = null;
export function prodMats(M) {
  if (MATS) return MATS;
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, ...o });
  MATS = {
    bronze: M.lantern, // powder-coated black-bronze fixture metal
    glow: M.lanternGlass, // seeded / frosted glass, lit
    lens: std({ color: 0xf3efe4, emissive: 0xffd89a, emissiveIntensity: 0.55, roughness: 0.25 }),
    brass: std({ color: 0xb58a4a, roughness: 0.35, metalness: 0.85 }),
    chrome: std({ color: 0xc9ccd0, roughness: 0.25, metalness: 0.9 }),
    red: std({ color: 0x9a2a22, roughness: 0.5 }),
    cabinet: std({ color: 0x8f938f, roughness: 0.5, metalness: 0.3 }), // condenser: galvanised, powder-painted steel
    coil: std({ color: 0x3e4246, roughness: 0.55, metalness: 0.55 }),
    grille: std({ color: 0x1d1f21, roughness: 0.5, metalness: 0.5 }),
    meter: std({ color: 0x8e938f, roughness: 0.45, metalness: 0.5 }),
    pipeY: std({ color: 0xd9b43a, roughness: 0.5, metalness: 0.2 }), // gas riser, yellow-painted steel
    gutter: std({ color: 0x3a3129, roughness: 0.45, metalness: 0.35 }), // prefinished aluminium, DARK BRONZE (Selections p1: gutters)
    glassDark: std({ color: 0x20252a, roughness: 0.15, metalness: 0.3 }),
  };
  return MATS;
}

export class Kit {
  constructor() { this.parts = new Map(); }
  // add a local-frame part, placed at plan point (x, y), height z, facing plan normal n
  put(mat, geo, x, y, z, n = [0, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const yaw = Math.atan2(n[0], n[1]); // local +z → plan normal (scene x = plan x, scene z = plan y)
    at(g, x, z, y, 0, yaw, 0);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
  }
  putAll(list, x, y, z, n) { for (const [mat, g] of list) this.put(mat, g, x, y, z, n); }
  meshes(pick, label, group, { cast = true } = {}) {
    const out = [];
    for (const [mat, gs] of this.parts) {
      if (!gs.length) continue;
      const mm = new THREE.Mesh(mergeGeometries(gs), mat); mm.castShadow = cast && !mat.emissive?.getHex?.(); mm.receiveShadow = true;
      group.add(label ? pick(mm, label) : mm); out.push(mm);
    }
    return out;
  }
}

/* ── wall lantern (sheets 5-6 entry / porch lanterns): square tapered-free box lantern, 9" × 22" body ──
   backplate with eased edges, a short arm, a stepped cap with drip edge, four corner posts, seeded glass panes set
   in from the posts, bottom pan with a finial. Origin: wall face at the centre of the backplate. */
export function lanternParts(MT, { W = 9 * IN, H = 22 * IN, D = 9 * IN } = {}) {
  const P = [], push = (m, g) => P.push([m, g]);
  const bpH = H * 0.62, bpW = 5 * IN, bpT = 0.75 * IN;
  push(MT.bronze, at(bevelBox(bpW, bpH, bpT, 0.25 * IN), 0, 0.5 * IN, bpT / 2)); // backplate
  push(MT.bronze, at(bevelBox(1.5 * IN, 1.5 * IN, 2.5 * IN, 0.3 * IN), 0, H * 0.18, bpT + 1.25 * IN)); // arm
  const cz = bpT + 2.5 * IN + D / 2; // lantern centre, out from the wall
  const yb = -H / 2 + 1.0 * IN, yt = H / 2 - 2.6 * IN; // glass zone
  // cap: stepped, drip edge, low pyramid roof and a cap knob
  push(MT.bronze, at(bevelBox(W + 1.4 * IN, 0.9 * IN, D + 1.4 * IN, 0.3 * IN), 0, yt + 0.45 * IN, cz));
  push(MT.bronze, at(bevelBox(W + 0.4 * IN, 0.7 * IN, D + 0.4 * IN, 0.2 * IN), 0, yt + 1.25 * IN, cz));
  { const g = new THREE.ConeGeometry((W + 0.2 * IN) * Math.SQRT1_2, 1.1 * IN, 4, 1); g.rotateY(Math.PI / 4); push(MT.bronze, at(g, 0, yt + 2.15 * IN, cz)); }
  push(MT.bronze, at(cyl(0.35 * IN, 0.45 * IN, 0.5 * IN, 12), 0, yt + 2.9 * IN, cz));
  // corner posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) push(MT.bronze, at(bevelBox(0.55 * IN, yt - yb, 0.55 * IN, 0.12 * IN), sx * (W / 2 - 0.3 * IN), (yt + yb) / 2, cz + sz * (D / 2 - 0.3 * IN)));
  // mid rail on each face (the sheets show a two-lite lantern), and the glass panes set 1/4" in from the posts
  for (const [sx, sz, rot] of [[0, 1, 0], [0, -1, 0], [1, 0, 1], [-1, 0, 1]]) {
    const ww = rot ? D : W, x = sx * (W / 2 - 0.3 * IN), z = cz + sz * (D / 2 - 0.3 * IN);
    push(MT.bronze, at(bevelBox(rot ? 0.4 * IN : ww - 0.6 * IN, 0.45 * IN, rot ? ww - 0.6 * IN : 0.4 * IN, 0.1 * IN), x, yb + (yt - yb) * 0.62, z));
    const gx = sx * (W / 2 - 0.45 * IN), gz = cz + sz * (D / 2 - 0.45 * IN);
    push(MT.glow, at(new THREE.BoxGeometry(rot ? 0.12 * IN : ww - 1.0 * IN, yt - yb - 0.2 * IN, rot ? ww - 1.0 * IN : 0.12 * IN), gx, (yt + yb) / 2, gz));
  }
  // bottom pan and finial
  push(MT.bronze, at(bevelBox(W + 0.5 * IN, 0.8 * IN, D + 0.5 * IN, 0.2 * IN), 0, yb - 0.4 * IN, cz));
  push(MT.bronze, at(cyl(0.5 * IN, 0.15 * IN, 1.1 * IN, 12), 0, yb - 1.35 * IN, cz));
  return P;
}

/* ── eave double flood: round weatherproof cover on the soffit/wall, swivel knuckles, two bullet PAR heads aimed down ── */
export function floodParts(MT) {
  const P = [], push = (m, g) => P.push([m, g]);
  push(MT.bronze, at(cyl(2.4 * IN, 2.4 * IN, 0.9 * IN, 24), 0, 0, 0.45 * IN, Math.PI / 2)); // round box cover on the wall
  push(MT.bronze, at(cyl(0.55 * IN, 0.55 * IN, 1.4 * IN, 12), 0, 0, 1.6 * IN, Math.PI / 2)); // centre hub
  for (const s of [-1, 1]) {
    const ang = s * 0.55, kx = s * 1.4 * IN;
    push(MT.bronze, at(new THREE.SphereGeometry(0.65 * IN, 12, 8), kx, -0.4 * IN, 2.2 * IN)); // swivel knuckle
    // bullet head: tapered can + lens, tilted 35° down and splayed
    const head = new THREE.Group(); // build in a local head frame then bake
    const can = cyl(2.0 * IN, 1.4 * IN, 4.2 * IN, 22); can.rotateX(Math.PI / 2); can.translate(0, 0, 2.1 * IN);
    const rim = cyl(2.15 * IN, 2.15 * IN, 0.5 * IN, 22); rim.rotateX(Math.PI / 2); rim.translate(0, 0, 4.35 * IN);
    const lens = cyl(1.9 * IN, 1.9 * IN, 0.15 * IN, 22); lens.rotateX(Math.PI / 2); lens.translate(0, 0, 4.5 * IN);
    const fins = [0, 1, 2].map((k) => { const f = new THREE.BoxGeometry(0.15 * IN, 3.2 * IN, 1.6 * IN); f.rotateZ((k * Math.PI) / 3); f.translate(0, 0, 1.0 * IN); return f; });
    const place = (g) => { g.rotateX(0.6); g.rotateY(ang); g.translate(kx, -0.6 * IN, 2.4 * IN); return g; };
    push(MT.bronze, place(can)); push(MT.bronze, place(rim)); push(MT.lens, place(lens)); for (const f of fins) push(MT.bronze, place(f));
    void head;
  }
  return P;
}

/* ── garage up/down cylinder-in-box sconce (sheet 7 elevation): 5" × 14" eased box, lit lens slots top and bottom ── */
export function sconceParts(MT, { W = 5 * IN, H = 14 * IN, D = 4.5 * IN } = {}) {
  const P = [], push = (m, g) => P.push([m, g]);
  push(MT.bronze, at(bevelBox(W - 0.6 * IN, H - 1.0 * IN, 0.6 * IN, 0.15 * IN), 0, 0, 0.3 * IN)); // wall plate
  push(MT.bronze, at(bevelBox(W, H - 2.6 * IN, D, 0.45 * IN, 3), 0, 0, 0.6 * IN + D / 2));
  for (const s of [-1, 1]) {
    push(MT.bronze, at(bevelBox(W, 0.5 * IN, D, 0.2 * IN), 0, s * (H / 2 - 0.25 * IN), 0.6 * IN + D / 2)); // end caps
    push(MT.lens, at(new THREE.BoxGeometry(W - 1.0 * IN, 0.75 * IN, D - 1.0 * IN), 0, s * (H / 2 - 0.95 * IN), 0.6 * IN + D / 2)); // lit lens band
  }
  push(MT.lens, at(new THREE.BoxGeometry(0.5 * IN, H - 4.4 * IN, 0.1 * IN), 0, 0, 0.6 * IN + D + 0.02 * IN)); // slim front light slot
  return P;
}

/* ── frost-free sillcock (hose bib): flange on the cladding, body, vacuum breaker, spout with threads, wheel handle ── */
export function sillcockParts(MT) {
  const P = [], push = (m, g) => P.push([m, g]);
  push(MT.brass, at(bevelBox(2.6 * IN, 2.6 * IN, 0.25 * IN, 0.1 * IN), 0, 0, 0.12 * IN)); // flange
  for (const [sx, sy] of [[-1, -1], [1, 1]]) push(MT.chrome, at(cyl(0.18 * IN, 0.18 * IN, 0.12 * IN, 8), sx * 0.9 * IN, sy * 0.9 * IN, 0.3 * IN, Math.PI / 2)); // screws
  push(MT.brass, at(cyl(0.55 * IN, 0.6 * IN, 2.2 * IN, 14), 0, 0, 1.3 * IN, Math.PI / 2)); // body out of the wall
  push(MT.brass, at(cyl(0.65 * IN, 0.65 * IN, 1.1 * IN, 14), 0, 0.2 * IN, 2.7 * IN)); // valve head
  push(MT.brass, at(cyl(0.45 * IN, 0.45 * IN, 1.0 * IN, 12), 0, 1.15 * IN, 2.7 * IN)); // vacuum breaker cap
  push(MT.brass, at(cyl(0.4 * IN, 0.45 * IN, 1.6 * IN, 12), 0, -0.9 * IN, 3.0 * IN, -0.35, 0, 0)); // spout, angled down
  for (let k = 0; k < 4; k++) push(MT.brass, at(new THREE.TorusGeometry(0.47 * IN, 0.05 * IN, 6, 14), 0, -1.35 * IN - k * 0.12 * IN, 3.15 * IN, Math.PI / 2 - 0.35, 0, 0)); // hose threads
  const wheel = new THREE.TorusGeometry(0.85 * IN, 0.14 * IN, 8, 20); push(MT.red, at(wheel, 0, 0, 3.55 * IN));
  for (let k = 0; k < 4; k++) push(MT.red, at(new THREE.BoxGeometry(1.6 * IN, 0.18 * IN, 0.18 * IN), 0, 0, 3.55 * IN, 0, 0, (k * Math.PI) / 4));
  push(MT.red, at(cyl(0.3 * IN, 0.3 * IN, 0.5 * IN, 10), 0, 0, 3.4 * IN, Math.PI / 2));
  return P;
}

/* ── A/C condenser (3-5 ton split heat pump, ~35" × 35" × 37"): base pan, louvered coil guards on four sides (slats),
   corner posts with eased edges, service panel with valves, top with a fan grille of concentric wires, motor cap.
   Origin: on the pad, centre of the unit (y = 0 at the pad top). */
export function condenserParts(MT, { S = 2.95, H = 3.05 } = {}) {
  const P = [], push = (m, g) => P.push([m, g]);
  push(MT.cabinet, at(bevelBox(S + 0.08, 0.28, S + 0.08, 0.04), 0, 0.14, 0)); // base pan
  push(MT.coil, at(new THREE.BoxGeometry(S - 0.12, H - 0.62, S - 0.12), 0, 0.28 + (H - 0.62) / 2, 0)); // coil core
  const post = 0.2, slatN = 26;
  for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) push(MT.cabinet, at(bevelBox(post, H - 0.3, post, 0.035), sx * (S / 2 - post / 2), 0.28 + (H - 0.3) / 2 - 0.02, sz * (S / 2 - post / 2)));
  // louvered coil guard: horizontal slats on each face, a service panel on the +z face
  for (const [ax, sg] of [["x", 1], ["x", -1], ["z", 1], ["z", -1]]) {
    const len = S - 2 * post, y0 = 0.4, y1 = H - 0.42;
    for (let k = 0; k < slatN; k++) {
      const y = y0 + ((k + 0.5) / slatN) * (y1 - y0);
      if (ax === "z" && sg === 1 && k < 9) continue; // service panel zone (lower front)
      const g = new THREE.BoxGeometry(ax === "z" ? len : 0.025, 0.045, ax === "z" ? 0.025 : len); g.rotateX(ax === "z" ? -0.5 * sg : 0); g.rotateZ(ax === "x" ? 0.5 * sg : 0);
      push(MT.cabinet, at(g, ax === "x" ? sg * (S / 2 - 0.03) : 0, y, ax === "z" ? sg * (S / 2 - 0.03) : 0));
    }
  }
  // service panel + nameplate + refrigerant valves (lineset side)
  push(MT.cabinet, at(bevelBox(S - 2 * post, 1.0, 0.05, 0.02), 0, 0.82, S / 2 - 0.02));
  push(MT.glassDark, at(new THREE.BoxGeometry(0.42, 0.26, 0.012), -0.5, 1.02, S / 2 + 0.01));
  for (const [x, r] of [[0.55, 0.05], [0.8, 0.035]]) { push(MT.brass, at(cyl(r, r, 0.22, 10), x, 0.6, S / 2 + 0.1, Math.PI / 2)); push(MT.brass, at(cyl(r * 1.5, r * 1.5, 0.08, 6), x, 0.6, S / 2 + 0.2, Math.PI / 2)); }
  // top: eased lid band and the fan grille (concentric wires over spokes), motor cap
  push(MT.cabinet, at(bevelBox(S, 0.16, S, 0.04), 0, H - 0.2, 0));
  push(MT.grille, at(cyl(S * 0.43, S * 0.43, 0.03, 40), 0, H - 0.14, 0)); // dark fan opening behind the wires
  for (let k = 1; k <= 7; k++) { const t = new THREE.TorusGeometry((S * 0.43 * k) / 7, 0.012, 4, 48); t.rotateX(Math.PI / 2); push(MT.grille, at(t, 0, H - 0.1, 0)); }
  for (let k = 0; k < 8; k++) { const sp = new THREE.BoxGeometry(S * 0.86, 0.02, 0.025); sp.rotateY((k * Math.PI) / 8); push(MT.grille, at(sp, 0, H - 0.1, 0)); }
  push(MT.grille, at(cyl(0.3, 0.34, 0.18, 20), 0, H - 0.02, 0));
  return P;
}

/* ── gas meter set: riser out of grade, stop valve, regulator with vent, diaphragm meter with index window ── */
export function gasMeterParts(MT) {
  const P = [], push = (m, g) => P.push([m, g]);
  const z0 = 0.55; // meter body out from the wall
  push(MT.pipeY, at(cyl(0.06, 0.06, 2.0, 12), -0.45, 1.0, 0.3)); // service riser from grade
  push(MT.pipeY, at(cyl(0.085, 0.085, 0.2, 10), -0.45, 1.6, 0.3)); // valve body
  push(MT.red, at(new THREE.BoxGeometry(0.3, 0.05, 0.06), -0.45, 1.72, 0.38)); // valve handle
  push(MT.meter, at(cyl(0.22, 0.22, 0.2, 18), -0.45, 2.15, 0.3, Math.PI / 2)); // regulator bell
  push(MT.meter, at(cyl(0.05, 0.05, 0.3, 8), -0.7, 2.22, 0.3, 0, 0, Math.PI / 2)); // regulator vent
  push(MT.pipeY, at(cyl(0.06, 0.06, 0.55, 12), -0.45, 2.55, 0.3)); // up to the meter swivel
  push(MT.pipeY, at(cyl(0.06, 0.06, 0.5, 12), -0.2, 2.82, 0.3, 0, 0, Math.PI / 2));
  push(MT.meter, at(bevelBox(0.95, 1.15, 0.62, 0.08, 3), 0.25, 2.35, z0)); // diaphragm meter case
  push(MT.meter, at(bevelBox(0.98, 0.14, 0.66, 0.04), 0.25, 2.98, z0)); // top casting
  push(MT.glassDark, at(new THREE.BoxGeometry(0.42, 0.22, 0.02), 0.25, 2.5, z0 + 0.32)); // index window
  push(MT.pipeY, at(cyl(0.06, 0.06, 0.62, 12), 0.62, 2.85, 0.3)); // outlet to the house
  push(MT.pipeY, at(cyl(0.06, 0.06, 0.4, 12), 0.62, 3.1, 0.12, Math.PI / 2));
  return P;
}

/* ── K-style 6" gutter run along an eave (plan points a→b at height z, outward plan normal n), with end caps ── */
export function gutterRun(kit, MT, a, b, z, n) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.5) return;
  const s = new THREE.Shape(); const w = 6 * IN, h = 4.5 * IN;
  // K profile (section in the local x = out, y = up plane): back, flat bottom, ogee face, top bead
  s.moveTo(0, 0); s.lineTo(0, -h); s.lineTo(w * 0.62, -h); s.quadraticCurveTo(w * 0.82, -h, w * 0.86, -h * 0.6); s.lineTo(w * 0.9, -h * 0.3);
  s.quadraticCurveTo(w, -h * 0.25, w, 0); s.lineTo(w - 0.6 * IN, 0); s.lineTo(w - 0.6 * IN, -0.4 * IN); s.lineTo(w * 0.86, -h * 0.35);
  s.lineTo(w * 0.8, -h * 0.75); s.lineTo(0.5 * IN, -h + 0.5 * IN); s.lineTo(0.5 * IN, 0); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: L, bevelEnabled: false, curveSegments: 4 });
  // local: x out, y up, z along the run; place with +z along a→b and +x along n
  const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(n[0], 0, n[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(u[0], 0, u[1])).setPosition(a[0], z, a[1]);
  g.applyMatrix4(m);
  kit.putRaw(MT.gutter, g);
  for (const [p, sg] of [[a, -1], [b, 1]]) { // end caps
    const c = new THREE.ShapeGeometry(s); c.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(n[0], 0, n[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(u[0] * sg, 0, u[1] * sg)).setPosition(p[0], z, p[1]));
    kit.putRaw(MT.gutter, c);
  }
}
Kit.prototype.putRaw = function (mat, g) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!this.parts.has(mat)) this.parts.set(mat, []);
  this.parts.get(mat).push(g);
};

/* ── exterior door hardware: lever on a rose + keyed deadbolt above (satin black), origin at the door face ── */
export function leverSetParts(MT, hand = 1) {
  const P = [], push = (m, g) => P.push([m, g]);
  push(MT.bronze, at(cyl(1.3 * IN, 1.3 * IN, 0.35 * IN, 24), 0, 0, 0.18 * IN, Math.PI / 2)); // rose
  push(MT.bronze, at(cyl(0.4 * IN, 0.45 * IN, 1.6 * IN, 14), 0, 0, 1.0 * IN, Math.PI / 2)); // neck
  push(MT.bronze, at(bevelBox(4.6 * IN, 0.7 * IN, 0.5 * IN, 0.2 * IN), hand * 2.0 * IN, 0, 1.8 * IN)); // lever
  push(MT.bronze, at(cyl(1.2 * IN, 1.2 * IN, 0.4 * IN, 24), 0, 5.5 * IN, 0.2 * IN, Math.PI / 2)); // deadbolt rose
  push(MT.bronze, at(cyl(0.6 * IN, 0.6 * IN, 0.7 * IN, 16), 0, 5.5 * IN, 0.7 * IN, Math.PI / 2)); // cylinder
  push(MT.glassDark, at(new THREE.BoxGeometry(0.12 * IN, 0.55 * IN, 0.05 * IN), 0, 5.5 * IN, 1.07 * IN)); // keyway
  return P;
}
/* ── sectional door: bottom weather seal, lift handles and a slide lock on the bottom section (origin: face, centre, bottom) ── */
export function garageDoorHW(MT, W) {
  const P = [], push = (m, g) => P.push([m, g]);
  push(MT.glassDark, at(bevelBox(W - 0.1, 1.2 * IN, 1.0 * IN, 0.3 * IN), 0, 0.5 * IN, 0.5 * IN)); // EPDM bottom seal
  for (const s of [-1, 1]) { // lift handles either side of centre
    const x = s * 1.6;
    for (const e of [-1, 1]) push(MT.bronze, at(bevelBox(1.2 * IN, 1.2 * IN, 0.6 * IN, 0.2 * IN), x + e * 2.6 * IN, 1.25, 0.3 * IN));
    push(MT.bronze, at(bevelBox(6.4 * IN, 0.7 * IN, 0.6 * IN, 0.25 * IN), x, 1.25, 1.2 * IN));
  }
  push(MT.chrome, at(bevelBox(2.2 * IN, 3.2 * IN, 0.5 * IN, 0.2 * IN), W / 2 - 1.2, 1.7, 0.25 * IN)); // side slide lock
  push(MT.chrome, at(cyl(0.35 * IN, 0.35 * IN, 0.8 * IN, 10), W / 2 - 1.2, 1.7, 0.6 * IN, Math.PI / 2));
  return P;
}

/* ── 3" × 4" rectangular downspout: outlet at the gutter, two 45° elbows back to the wall, straps, a kick-out shoe ──
   g = gutter outlet plan point, w = point on the wall face, n = wall outward normal, zTop / zBot heights */
export function downspout(kit, MT, g, w, n, zTop, zBot) {
  const A = 3 * IN, B = 4 * IN, off = A / 2 + 0.4 * IN; // standoff from the cladding
  const wx = w[0] + n[0] * off, wy = w[1] + n[1] * off;
  const seg = (p, q) => { // a straight rectangular piece between two 3D points (scene coords)
    const d = new THREE.Vector3().subVectors(q, p), L = d.length(); if (L < 0.02) return;
    const geo = new THREE.BoxGeometry(B, L, A); const up = new THREE.Vector3(0, 1, 0);
    const qn = new THREE.Quaternion().setFromUnitVectors(up, d.clone().normalize());
    const side = new THREE.Vector3(-n[1], 0, n[0]); // keep the wide face along the wall
    const yawFix = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(side.x, side.z) - Math.PI / 2);
    geo.applyQuaternion(yawFix); geo.applyQuaternion(qn); geo.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
    kit.putRaw(MT.gutter, geo);
  };
  const V = (x, y, z) => new THREE.Vector3(x, z, y);
  const outlet = V(g[0], g[1], zTop), e1 = V(g[0], g[1], zTop - 0.45), e2 = V(wx, wy, zTop - 0.45 - Math.max(0.4, Math.hypot(g[0] - wx, g[1] - wy))), bot = V(wx, wy, zBot + 0.55);
  seg(outlet, e1); seg(e1, e2); seg(e2, bot);
  seg(bot, V(wx + n[0] * 0.55, wy + n[1] * 0.55, zBot + 0.12)); // kick-out shoe away from the wall
  for (let z = e2.y - 1.0; z > zBot + 1.2; z -= 6) { // straps every 6'
    const sg = new THREE.BoxGeometry(B + 0.5 * IN, 1.0 * IN, A + 0.5 * IN); sg.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(n[0], n[1])));
    sg.translate(wx, z, wy); kit.putRaw(MT.gutter, sg);
  }
  const cup = new THREE.BoxGeometry(B + 0.6 * IN, 1.2 * IN, A + 0.6 * IN); cup.translate(g[0], zTop - 0.05, g[1]); kit.putRaw(MT.gutter, cup); // drop outlet
}
