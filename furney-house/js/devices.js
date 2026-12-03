// Electrical devices as installed products: decorator (Decora) wall plates with duplex / GFCI / USB / data inserts and
// rocker or dimmer paddles, 240V single receptacles, weatherproof in-use covers, floor boxes, countertop pop-ups,
// recessed can trims set INTO the ceiling (trim ring + baffle or lens seen through a hole), smoke / CO detectors,
// exhaust-fan grilles and thermostats. One small canvas atlas carries the faces (slots, ground holes, TEST/RESET,
// USB ports, vents); every product is an instanced mesh so ~700 devices cost a few draw calls.
// Local frames: wall products face +z (back of the plate on the wall face at z = 0, +y up); ceiling products hang
// from y = 0 (the finished ceiling) toward -y; floor / counter products sit on y = 0 facing +y. Units are feet.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const IN = 1 / 12;
const S = 1024;
// atlas regions, px [x, y, w, h] on a 1024² canvas
export const R = {
  white: [2, 2, 12, 12], grey: [20, 2, 12, 12], dark: [38, 2, 12, 12],
  duplex: [16, 24, 128, 256], gfi: [160, 24, 128, 256], usb: [304, 24, 128, 256], data: [448, 24, 128, 256],
  rocker: [592, 24, 128, 256], dimmer: [736, 24, 128, 256], bell: [880, 24, 128, 256],
  n1450: [16, 300, 256, 256], floorbox: [292, 300, 256, 256], popup: [568, 300, 256, 256], baffle: [860, 300, 128, 256],
  smoke: [16, 580, 256, 256], exhaust: [292, 580, 256, 256], tstat: [568, 580, 256, 256], screw: [860, 580, 64, 64],
};

let ATLAS = null;
export function deviceAtlas() {
  if (ATLAS) return ATLAS;
  const c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d");
  const W = "#f4f3ef", SLOT = "#151515";
  g.fillStyle = W; g.fillRect(0, 0, S, S);
  g.fillStyle = "#c6c9cb"; g.fillRect(...R.grey);
  g.fillStyle = "#1b1b1b"; g.fillRect(...R.dark);
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  // insert face base: faint edge shading so the insert reads against the plate
  const face = ([x, y, w, h]) => { g.fillStyle = W; g.fillRect(x, y, w, h); g.strokeStyle = "rgba(0,0,0,0.16)"; g.lineWidth = 3; g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3); };
  // one NEMA 5-15/20 outlet face (99 px ≈ 1"): taller neutral slot left, hot right, D-shaped ground below
  const outlet = (cx, cy, k = 1) => {
    g.fillStyle = "#ecebe6"; rr(cx - 46 * k, cy - 42 * k, 92 * k, 84 * k, 20 * k); g.fill();
    g.strokeStyle = "rgba(0,0,0,0.2)"; g.lineWidth = 2; g.stroke();
    g.fillStyle = SLOT;
    rr(cx - 26 * k, cy - 26 * k, 8 * k, 31 * k, 2); g.fill(); // neutral
    rr(cx + 18 * k, cy - 23 * k, 8 * k, 25 * k, 2); g.fill(); // hot
    g.beginPath(); g.arc(cx, cy + 20 * k, 10 * k, Math.PI, 0, true); g.lineTo(cx + 10 * k, cy + 16 * k); g.lineTo(cx - 10 * k, cy + 16 * k); g.closePath(); g.fill(); // ground
  };
  { const [x, y, w, h] = R.duplex; face(R.duplex); outlet(x + w / 2, y + h * 0.27); outlet(x + w / 2, y + h * 0.73); }
  { const [x, y, w, h] = R.gfi; face(R.gfi); outlet(x + w / 2, y + h * 0.2, 0.92); outlet(x + w / 2, y + h * 0.8, 0.92);
    const btn = (cy, label, bg, fg) => { g.fillStyle = bg; rr(x + 22, cy - 13, w - 44, 26, 6); g.fill(); g.strokeStyle = "rgba(0,0,0,0.35)"; g.lineWidth = 2; g.stroke(); g.fillStyle = fg; g.font = "bold 15px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(label, x + w / 2, cy + 1); };
    btn(y + h * 0.43, "TEST", "#2a2a2a", "#f2f2f2"); btn(y + h * 0.565, "RESET", "#f7f7f3", "#202020");
    g.fillStyle = "#3bd16f"; g.beginPath(); g.arc(x + w - 18, y + h * 0.5, 4, 0, 7); g.fill(); }
  { const [x, y, w, h] = R.usb; face(R.usb); outlet(x + w / 2, y + h * 0.2, 0.9); outlet(x + w / 2, y + h * 0.8, 0.9);
    g.fillStyle = "#e3e2dc"; rr(x + 18, y + h * 0.39, w - 36, h * 0.22, 8); g.fill();
    g.fillStyle = SLOT; g.fillRect(x + 30, y + h * 0.43, 46, 18); g.fillStyle = "#d8d8d8"; g.fillRect(x + 34, y + h * 0.43 + 4, 38, 6); // USB-A
    g.fillStyle = SLOT; rr(x + 30, y + h * 0.52, 34, 11, 5); g.fill(); // USB-C
    g.fillStyle = "#666"; g.font = "bold 10px Arial"; g.fillText("USB", x + w - 34, y + h * 0.5); }
  { const [x, y, w, h] = R.data; face(R.data);
    for (const k of [0.2, 0.5]) { const cy = y + h * k; g.fillStyle = "#e8e7e2"; rr(x + 30, cy - 30, w - 60, 60, 4); g.fill(); g.fillStyle = SLOT; g.fillRect(x + 42, cy - 18, w - 84, 30); g.fillStyle = "#b9a46a"; for (let i = 0; i < 8; i++) g.fillRect(x + 45 + i * 5, cy - 18, 2, 6); }
    const cy = y + h * 0.8; g.fillStyle = "#b8bcc0"; g.beginPath(); g.arc(x + w / 2, cy, 21, 0, 7); g.fill(); g.fillStyle = "#8a8f94"; g.beginPath(); g.arc(x + w / 2, cy, 13, 0, 7); g.fill(); g.fillStyle = SLOT; g.beginPath(); g.arc(x + w / 2, cy, 3, 0, 7); g.fill(); }
  { const [x, y, w, h] = R.rocker; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, "#fbfaf7"); gr.addColorStop(0.5, "#f1f0eb"); gr.addColorStop(1, "#e7e6e0"); g.fillStyle = gr; g.fillRect(x, y, w, h); g.strokeStyle = "rgba(0,0,0,0.22)"; g.lineWidth = 3; g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3); }
  { const [x, y, w, h] = R.dimmer; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, "#fbfaf7"); gr.addColorStop(1, "#e7e6e0"); g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.strokeStyle = "rgba(0,0,0,0.22)"; g.lineWidth = 3; g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    g.fillStyle = "#d9d8d2"; g.fillRect(x + w - 30, y + 12, 18, h - 24); g.strokeStyle = "rgba(0,0,0,0.25)"; g.lineWidth = 2; g.strokeRect(x + w - 30, y + 12, 18, h - 24); g.beginPath(); g.moveTo(x + w - 32, y + 3); g.lineTo(x + w - 32, y + h - 3); g.stroke();
    g.fillStyle = "#f8f8f5"; g.fillRect(x + w - 33, y + h * 0.36, 24, 26); g.strokeRect(x + w - 33, y + h * 0.36, 24, 26); }
  { const [x, y, w, h] = R.bell; g.fillStyle = "#2b2622"; g.fillRect(x, y, w, h); g.fillStyle = "#e0b264"; g.beginPath(); g.arc(x + w / 2, y + h / 2, 40, 0, 7); g.fill(); g.fillStyle = "#3a332d"; g.beginPath(); g.arc(x + w / 2, y + h / 2, 33, 0, 7); g.fill(); g.fillStyle = "#f6dfb0"; g.beginPath(); g.arc(x + w / 2, y + h / 2, 22, 0, 7); g.fill(); }
  { const [x, y, w] = R.n1450, cx = x + w / 2, cy = y + w / 2; g.fillStyle = "#e9e8e3"; g.beginPath(); g.arc(cx, cy, 126, 0, 7); g.fill(); g.strokeStyle = "rgba(0,0,0,0.25)"; g.lineWidth = 4; g.stroke();
    g.fillStyle = SLOT; rr(cx - 70, cy - 40, 15, 70, 3); g.fill(); rr(cx + 55, cy - 40, 15, 70, 3); g.fill(); // X / Y
    rr(cx - 10, cy + 58, 20, 52, 3); g.fill(); // W (neutral)
    g.beginPath(); g.arc(cx, cy - 72, 17, Math.PI, 0); g.lineTo(cx + 17, cy - 52); g.lineTo(cx - 17, cy - 52); g.closePath(); g.fill(); // G
    g.fillStyle = "#777"; g.font = "bold 16px Arial"; g.textAlign = "center"; g.fillText("50A 125/250V", cx, cy + 16); }
  { const [x, y, w] = R.floorbox, cx = x + w / 2, cy = y + w / 2; const gr = g.createRadialGradient(cx - 30, cy - 30, 10, cx, cy, 128); gr.addColorStop(0, "#d8d3c4"); gr.addColorStop(1, "#a59d86"); g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 127, 0, 7); g.fill();
    g.strokeStyle = "rgba(40,35,25,0.6)"; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 112, 0, 7); g.stroke();
    for (const s of [-1, 1]) { g.beginPath(); g.arc(cx, cy + s * 4, 92, s > 0 ? 0 : Math.PI, s > 0 ? Math.PI : 2 * Math.PI); g.closePath(); g.stroke(); g.fillStyle = "rgba(40,35,25,0.5)"; g.fillRect(cx - 18, cy + s * 50 - 4, 36, 8); }
    g.fillStyle = "#7d755f"; g.beginPath(); g.arc(cx, cy, 9, 0, 7); g.fill(); }
  { const [x, y, w] = R.popup, cx = x + w / 2, cy = y + w / 2; const gr = g.createRadialGradient(cx - 40, cy - 40, 5, cx, cy, 128); gr.addColorStop(0, "#f1f2f3"); gr.addColorStop(1, "#9ea3a8"); g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 127, 0, 7); g.fill();
    g.strokeStyle = "rgba(30,30,30,0.55)"; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, 98, 0, 7); g.stroke(); g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 30, 0, 7); g.stroke(); }
  { const [x, y, w] = R.smoke, cx = x + w / 2, cy = y + w / 2; g.fillStyle = "#f6f6f3"; g.fillRect(x, y, w, w);
    g.fillStyle = "#c9c9c4"; for (let i = 0; i < 36; i++) { g.save(); g.translate(cx, cy); g.rotate((i / 36) * Math.PI * 2); g.fillRect(70, -3, 26, 6); g.restore(); }
    g.strokeStyle = "rgba(0,0,0,0.18)"; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 58, 0, 7); g.stroke(); g.beginPath(); g.arc(cx, cy, 104, 0, 7); g.stroke();
    g.fillStyle = "#ececE8"; g.beginPath(); g.arc(cx, cy, 34, 0, 7); g.fill(); g.strokeStyle = "rgba(0,0,0,0.15)"; g.stroke();
    g.fillStyle = "#d63b2a"; g.beginPath(); g.arc(cx + 44, cy + 10, 5, 0, 7); g.fill(); }
  { const [x, y, w] = R.exhaust; g.fillStyle = "#f3f2ee"; g.fillRect(x, y, w, w); g.strokeStyle = "rgba(0,0,0,0.25)"; g.lineWidth = 4; g.strokeRect(x + 2, y + 2, w - 4, w - 4);
    g.fillStyle = "#2c2c2c"; for (let i = 0; i < 15; i++) { const yy = y + 34 + i * 13; rr(x + 34, yy, w - 68, 7, 3); g.fill(); } }
  { const [x, y, w] = R.tstat; g.fillStyle = "#f2f1ed"; g.fillRect(x, y, w, w); g.fillStyle = "#16191c"; rr(x + 46, y + 48, w - 92, 110, 10); g.fill();
    g.fillStyle = "#dfe9f2"; g.font = "bold 64px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("72°", x + w / 2, y + 104);
    g.fillStyle = "#79c37d"; g.font = "bold 14px Arial"; g.fillText("COOL · AUTO", x + w / 2, y + 144);
    g.fillStyle = "#d9d8d2"; for (const k of [-1, 0, 1]) { g.beginPath(); g.arc(x + w / 2 + k * 46, y + 196, 13, 0, 7); g.fill(); } }
  { const [x, y, w, h] = R.baffle; for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? "#e7e6e1" : "#fbfaf6"; g.fillRect(x, y + (i * h) / 16, w, h / 16); } }
  { const [x, y, w] = R.screw, cx = x + w / 2, cy = y + w / 2; g.fillStyle = "#efeee9"; g.fillRect(x, y, w, w); g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(cx - 22, cy - 3, 44, 6); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  ATLAS = { tex, canvas: c };
  return ATLAS;
}

// ── uv helpers ──
const uvOf = (reg, s, t) => [(reg[0] + s * reg[2]) / S, 1 - (reg[1] + (1 - t) * reg[3]) / S]; // s,t in 0..1 (t up)
const WHITE = uvOf(R.white, 0.5, 0.5);
/** every vertex → one solid colour texel */
export function flatUV(geo, reg = R.white) {
  const p = uvOf(reg, 0.5, 0.5), n = geo.attributes.position.count, a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a[2 * i] = p[0]; a[2 * i + 1] = p[1]; }
  geo.setAttribute("uv", new THREE.BufferAttribute(a, 2)); return geo;
}
/** planar projection of the faces whose normal points along `axis` (±x/±y/±z) into an atlas region; others plain */
export function planarUV(geo, reg, axis = "z", base = R.white) {
  geo = geo.index ? geo.toNonIndexed() : geo; geo.computeBoundingBox();
  const P = geo.attributes.position, N = geo.attributes.normal, n = P.count, a = new Float32Array(n * 2), bb = geo.boundingBox;
  const ax = { x: [2, 1, 0], y: [0, 2, 1], z: [0, 1, 2], "-y": [0, 2, 1] }[axis], sgn = axis === "-y" ? -1 : 1;
  const lo = [bb.min.x, bb.min.y, bb.min.z], hi = [bb.max.x, bb.max.y, bb.max.z], pl = uvOf(base, 0.5, 0.5);
  for (let i = 0; i < n; i++) {
    const v = [P.getX(i), P.getY(i), P.getZ(i)], nv = [N.getX(i), N.getY(i), N.getZ(i)];
    if (nv[ax[2]] * sgn > 0.7) {
      const s = (v[ax[0]] - lo[ax[0]]) / (hi[ax[0]] - lo[ax[0]] || 1); let t = (v[ax[1]] - lo[ax[1]]) / (hi[ax[1]] - lo[ax[1]] || 1);
      if (axis === "y") t = 1 - t; // looking down on +y: plan z grows toward the viewer
      const u = uvOf(reg, s, t); a[2 * i] = u[0]; a[2 * i + 1] = u[1];
    } else { a[2 * i] = pl[0]; a[2 * i + 1] = pl[1]; }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(a, 2)); return geo;
}
const merge = (parts) => mergeGeometries(parts.map((p) => { p = p.index ? p.toNonIndexed() : p; if (!p.attributes.uv) flatUV(p); if (!p.attributes.normal) p.computeVertexNormals(); return p; }));
void WHITE;

// ── wall plates ──
export const GANG = 1.8125 * IN, PLATE_H = 4.5 * IN, PLATE_T = 0.24 * IN;
export const plateW = (n) => (2.75 + 1.8125 * (n - 1)) * IN;
const rrShape = (w, h, r, sh = new THREE.Shape()) => { const x = -w / 2, y = -h / 2; sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r); sh.lineTo(x + w, y + h - r); sh.quadraticCurveTo(x + w, y + h, x + w - r, y + h); sh.lineTo(x + r, y + h); sh.quadraticCurveTo(x, y + h, x, y + h - r); sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y); return sh; };
/** bevelled plate, `n` gangs, openings 'decora' | 'round' | 'none'; screws per gang */
export function plateGeo(n = 1, open = "decora", { w = plateW(n), h = PLATE_H, reg = R.white } = {}) {
  const bev = 0.07 * IN, body = PLATE_T - 2 * bev;
  const sh = rrShape(w - 2 * bev, h - 2 * bev, 0.05 * IN);
  for (let i = 0; i < n; i++) {
    const cx = (i - (n - 1) / 2) * GANG;
    if (open === "decora") { const hw = 1.32 * IN / 2, hh = 2.64 * IN / 2, p = new THREE.Path(); p.moveTo(cx - hw, -hh); p.lineTo(cx - hw, hh); p.lineTo(cx + hw, hh); p.lineTo(cx + hw, -hh); p.closePath(); sh.holes.push(p); }
    else if (open === "round") { const p = new THREE.Path(); p.absarc(cx, 0, 1.1 * IN, 0, Math.PI * 2, true); sh.holes.push(p); }
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: body, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.9, bevelSegments: 1, curveSegments: 1 }); // 0.05" corner radius: a chamfer
  g.translate(0, 0, bev - 0.004); flatUV(g, reg);
  const parts = [g];
  if (open !== "none") for (let i = 0; i < n; i++) for (const s of [-1, 1]) { // plate screws, painted to match
    const sc = new THREE.CircleGeometry(0.13 * IN, 6); // ⅛" screw head: the slot texture on a disc is all that reads
    sc.translate((i - (n - 1) / 2) * GANG, s * (open === "round" ? 1.75 : 1.68) * IN, PLATE_T - 0.004 + 0.02 * IN); parts.push(planarUV(sc, R.screw, "z", R.screw));
  }
  return merge(parts);
}
const FRONT = PLATE_T - 0.004; // z of the plate face
/** decorator insert (receptacle / data face) in gang i of n */
function insertGeo(reg, i = 0, n = 1, proud = 0.03 * IN) {
  const d = 0.3 * IN, b = new THREE.BoxGeometry(1.29 * IN, 2.6 * IN, d); b.translate((i - (n - 1) / 2) * GANG, 0, FRONT + proud - d / 2);
  return planarUV(b, reg, "z");
}
/** rocker paddle in its frame, tilted a few degrees (top out) */
function rockerGeo(reg, i = 0, n = 1) {
  const fr = new THREE.BoxGeometry(1.29 * IN, 2.6 * IN, 0.3 * IN); fr.translate(0, 0, FRONT + 0.005 * IN - 0.15 * IN); flatUV(fr, R.rocker);
  const pd = new THREE.BoxGeometry(1.16 * IN, 2.47 * IN, 0.22 * IN); pd.translate(0, 0, FRONT + 0.045 * IN - 0.11 * IN); const pdu = planarUV(pd, reg, "z");
  pdu.rotateX(0.045); // ~2.5°: the top of the paddle stands proud (switch ON)
  const g = merge([fr, pdu]); g.translate((i - (n - 1) / 2) * GANG, 0, 0); return g;
}

// ── products (all built once, shared) ──
let P = null;
export function products() {
  if (P) return P;
  const rec = (reg) => merge([plateGeo(1), insertGeo(reg)]);
  const swGang = {}; // n → plate only (rockers are their own instances)
  const swPlate = (n) => (swGang[n] = swGang[n] || plateGeo(n));
  // 240V single receptacle (NEMA 14-50R) on a 1-gang plate with a round opening
  const r240 = (() => { const c = new THREE.CylinderGeometry(1.08 * IN, 1.08 * IN, 0.4 * IN, 20); c.rotateX(Math.PI / 2); c.translate(0, 0, FRONT + 0.07 * IN - 0.2 * IN); return merge([plateGeo(1, "round", { w: 2.94 * IN, h: 4.56 * IN }), planarUV(c, R.n1450, "z")]); })();
  // weatherproof in-use cover: grey base with gasket, GFCI inside, clear-grey bubble hood (separate transparent mesh)
  const wpBase = (() => { const b = new THREE.BoxGeometry(3.7 * IN, 5.9 * IN, 0.45 * IN); b.translate(0, 0, 0.225 * IN - 0.004); flatUV(b, R.grey); const ins = insertGeo(R.gfi, 0, 1, 0.25 * IN); return merge([b, ins]); })();
  const wpHood = (() => { const sh = rrShape(3.4 * IN, 5.5 * IN, 0.6 * IN); const g = new THREE.ExtrudeGeometry(sh, { depth: 2.2 * IN, bevelEnabled: true, bevelThickness: 0.3 * IN, bevelSize: 0.3 * IN, bevelSegments: 2, curveSegments: 4 }); g.translate(0, -0.1 * IN, 0.45 * IN); return flatUV(g); })();
  // lighted doorbell button on a slim bronze plate
  const bell = (() => { const b = new THREE.BoxGeometry(1.4 * IN, 3.0 * IN, 0.35 * IN); b.translate(0, 0, 0.175 * IN - 0.004); return planarUV(b, R.bell, "z", R.dark); })();
  // countertop air switch (disposal): chrome collar + white button, on the counter (+y up)
  const airSw = (() => { const c = new THREE.CylinderGeometry(0.8 * IN, 0.85 * IN, 0.35 * IN, 16); c.translate(0, 0.175 * IN, 0); const b = new THREE.CylinderGeometry(0.55 * IN, 0.55 * IN, 0.5 * IN, 16); b.translate(0, 0.25 * IN, 0); return { collar: flatUV(c, R.grey), button: flatUV(b) }; })();
  // countertop pop-up (closed): stainless cap flush with the top; floor box: brass cover with flip lids
  const disc = (r, h, reg) => { const c = new THREE.CylinderGeometry(r, r * 1.02, h, 24); c.translate(0, h / 2 - 0.004, 0); return planarUV(c, reg, "y", R.grey); };
  const popup = disc(1.75 * IN, 0.14 * IN, R.popup), floorbox = disc(2.6 * IN, 0.09 * IN, R.floorbox);
  // smoke / smoke-CO detector: low dome hung from the ceiling (-y)
  const smoke = (() => { const pts = [[0, -1.55], [1.8, -1.55], [2.35, -1.45], [2.65, -1.05], [2.78, -0.4], [2.8, 0]].map(([r, y]) => new THREE.Vector2(r * IN, y * IN)); const g = new THREE.LatheGeometry(pts, 20); g.computeVertexNormals(); return planarUV(g, R.smoke, "-y", R.white); })();
  // smoke detector face projection: map every vertex radially (sides pick up the vent ring)
  { const pz = smoke.attributes.position, uv = smoke.attributes.uv, r = 2.8 * IN; for (let i = 0; i < pz.count; i++) { const u = uvOf(R.smoke, 0.5 + pz.getX(i) / (2 * r), 0.5 + pz.getZ(i) / (2 * r)); uv.setXY(i, u[0], u[1]); } }
  // exhaust fan: square louvered grille, flush to the ceiling
  const exhaust = (() => { const b = new THREE.BoxGeometry(0.86, 0.06, 0.86); b.translate(0, -0.03 + 0.004, 0); return planarUV(b, R.exhaust, "-y"); })();
  // thermostat: slim rounded body with a display
  const tstat = (() => { const sh = rrShape(3.6 * IN, 3.6 * IN, 0.5 * IN); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.6 * IN, bevelEnabled: true, bevelThickness: 0.12 * IN, bevelSize: 0.12 * IN, bevelSegments: 2, curveSegments: 4 }); g.translate(0, 0, 0.12 * IN - 0.004); g.computeVertexNormals(); return planarUV(g, R.tstat, "z"); })();
  P = { rec, swPlate, rocker: rockerGeo, r240, wpBase, wpHood, bell, airSw, popup, floorbox, smoke, exhaust, tstat, insert: insertGeo, plate: plateGeo };
  return P;
}

// ── recessed can (6" aperture at scale 1): a hole through the ceiling with a slim trim ring ──
// The ceiling is not cut: an invisible mask disc in the aperture is drawn FIRST and writes depth just below the ceiling,
// so the ceiling (drawn later) is rejected inside the aperture; the baffle and lens are drawn next with depthFunc
// Always / no depth write (back faces of a convex frustum: one fragment per pixel), and anything opaque drawn after
// them (the ceiling around the hole, walls in front) covers them as usual. Result: a real recess with a trim ring.
export function canParts() {
  const a = 3.0 * IN, R0 = 3.85 * IN;
  const ring = new THREE.LatheGeometry([[a - 0.01 * IN, 0.02 * IN], [a, -0.15 * IN], [R0 - 0.12 * IN, -0.13 * IN], [R0, 0.02 * IN]].map(([r, y]) => new THREE.Vector2(r, y)), 16); // 16 sides: mask / baffle / lens below use the same count so their facets line up
  ring.computeVertexNormals(); flatUV(ring);
  const mask = new THREE.CircleGeometry(a + 0.004, 16); mask.rotateX(Math.PI / 2); mask.translate(0, -0.1 * IN, 0);
  // inner walls (rendered BackSide) and lens (front face down), per trim style
  const wall = (h, rt, reg) => { const c = new THREE.CylinderGeometry(rt, a - 0.003, h, 16, 1, true); c.translate(0, h / 2 - 0.12 * IN, 0); const uv = c.attributes.uv; for (let i = 0; i < uv.count; i++) { const u = uvOf(reg, uv.getX(i), uv.getY(i)); uv.setXY(i, u[0], u[1]); } return c; };
  const lens = (r, y) => { const c = new THREE.CircleGeometry(r, 16); c.rotateX(Math.PI / 2); c.translate(0, y, 0); return c; };
  const housing = new THREE.CylinderGeometry(3.6 * IN, 3.6 * IN, 6 * IN, 12, 1, true); housing.translate(0, 3.3 * IN, 0); // IC housing above the drywall (x-ray)
  return {
    a, R0, ring, mask, housing,
    baffle: { wall: wall(2.4 * IN, 2.05 * IN, R.baffle), lens: lens(2.05 * IN, 2.4 * IN - 0.12 * IN) }, // white ribbed baffle, lens set back 2-1/4"
    wet: { wall: wall(0.5 * IN, a - 0.05 * IN, R.white), lens: lens(a - 0.05 * IN, 0.38 * IN) }, // wet-location: frosted lens near flush
    accent: { wall: wall(2.0 * IN, 1.3 * IN, R.dark), lens: lens(1.3 * IN, 2.0 * IN - 0.12 * IN) }, // black gimbal baffle, small lens
  };
}

/** the shared device material: M.devicePlate wearing the atlas (also used by the thermostats in interior.js) */
export function deviceMaterial(M) {
  const m = M.devicePlate;
  if (!m.userData.atlas) { m.map = deviceAtlas().tex; m.color.set(0xffffff); m.roughness = 0.34; m.userData.atlas = true; m.needsUpdate = true; }
  return m;
}

const SWITCHES = new Set(["switch", "switch3", "switch4", "switch5"]);
const polyA = (p) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return Math.abs(a / 2); };

/**
 * Finished products for every placed device. byType[t] = [[x, h, y, rot, d, ex], ...] (scene x, height, plan y, yaw);
 * wall entries are adjusted in place (proud finishes, switch gangs, casing clearance) so the x-ray symbols follow.
 * Returns a log of the adjustments (G.electrical.userData.devFix).
 */
export function finishDeviceProducts(model, G, M, Q, pick, byType, roomAt) {
  const PR = products(), C = canParts(), dev = deviceMaterial(M), A = deviceAtlas();
  // satin stainless (pop-ups, air switch) and brass (floor box): low env so they read as metal, not as sky
  const metal = new THREE.MeshStandardMaterial({ map: A.tex, color: 0xe4e6e8, metalness: 0.55, roughness: 0.42, envMapIntensity: 0.35 }); metal.userData.envK = 0.35;
  const brass = new THREE.MeshStandardMaterial({ map: A.tex, color: 0xffe2a6, metalness: 0.6, roughness: 0.4, envMapIntensity: 0.35 }); brass.userData.envK = 0.35;
  const hood = new THREE.MeshPhysicalMaterial({ color: 0xc4cbd0, roughness: 0.08, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.3, depthWrite: false });
  const fix = { proud: [], concealed: [], nudged: [], gangs: [0, 0, 0, 0, 0, 0, 0], dimmers: 0, products: 0 };
  const all = (types) => types.flatMap((t) => byType[t] || []);
  const WALL = ["rec", "rec_appl", "rec_high", "rec_gfi", "rec_usb", "rec_wp", "rec_220", "rec_ev", "tv_data", "av_box", "pb", ...SWITCHES];
  const wallE = all(WALL).filter((e) => e[5] && !(e[4].t === "pb" && e[5].top));
  // no wall at the symbol (drawn on a raised hearth / fireplace mass): mount on the built face in front of it, and on the
  // hearth face rather than the firebox front when it lands on the fireplace itself
  const fixM = G.fixtures.children.filter((o) => o.isMesh && !o.isInstancedMesh && o.material && !o.material.transparent);
  const rf = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  for (const e of wallE) if (!e[5].n) {
    const n = (e[5].n = [Math.sin(e[3]), Math.cos(e[3])]);
    const hitAt = (h) => { rf.set(new THREE.Vector3(e[0] + n[0] * 2, h, e[2] + n[1] * 2), new THREE.Vector3(-n[0], 0, -n[1])); rf.far = 4; return rf.intersectObjects(fixM, false)[0]; };
    let h = hitAt(e[1]);
    if (h && /firebox|steel frame|fireplace \(gas\)$|lining/i.test(String((h.object.userData.info && (h.object.userData.info.label || h.object.userData.info)) || ""))) {
      rf.set(new THREE.Vector3(e[0], e[1], e[2]), down); rf.far = 3; const t = rf.intersectObjects(fixM, false)[0];
      if (t && t.point.y - e[5].base > 0.5) { e[1] = e[5].base + (t.point.y - e[5].base) / 2; h = hitAt(e[1]); } // centred on the hearth face
    }
    if (h) { // the plate must fit on that face: a hearth lower than the plate top takes it centred on its face
      rf.set(new THREE.Vector3(h.point.x - n[0] * 0.08, e[1] + 1, h.point.z - n[1] * 0.08), down); rf.far = 3; const t = rf.intersectObjects(fixM, false)[0];
      if (t && t.point.y < e[1] + PLATE_H / 2 + 0.04 && t.point.y - e[5].base > 0.5) { e[1] = e[5].base + (t.point.y - e[5].base) / 2; h = hitAt(e[1]) || h; }
      e[0] = h.point.x; e[2] = h.point.z;
    }
    fix.noFace = (fix.noFace || []).concat([[e[4].t, +e[0].toFixed(2), +e[2].toFixed(2), +e[1].toFixed(2), !!h]]);
  }

  // 1 · sit on the finish actually built there: backsplash slab, shower tile, fireplace plaster/stone, cabinet sides
  const PROUD = /Backsplash|Shower walls|fireplace.*(wall|surround|veneer)|Range hood|cabinetry|Cabinet doors|Vanity cabinet|Vanity doors|Appliance ·|Stone veneer|Vertical wood siding/i;
  const proudM = [];
  for (const g of [G.fixtures, G.exterior]) for (const o of g.children) if (o.isMesh && !o.isInstancedMesh && PROUD.test(String((o.userData.info && (o.userData.info.label || o.userData.info)) || ""))) proudM.push(o);
  const rc = new THREE.Raycaster(); rc.far = 0.85;
  const lbOf = (o) => String((o.userData.info && (o.userData.info.label || o.userData.info)) || "");
  // proud finish found straight out from the wall at `off` along the wall (null: bare wall there)
  const probe = (e, off) => {
    const n = e[5].n, t = [Math.cos(e[3]), -Math.sin(e[3])];
    rc.set(new THREE.Vector3(e[0] + n[0] * 0.6 + t[0] * off, e[1], e[2] + n[1] * 0.6 + t[1] * off), new THREE.Vector3(-n[0], 0, -n[1]));
    const h = rc.intersectObjects(proudM, false)[0]; return h && 0.6 - h.distance > -0.1 ? h : null;
  };
  const HW = 0.13;
  for (const e of wallE) {
    const n = e[5].n, t = [Math.cos(e[3]), -Math.sin(e[3])];
    let h = probe(e, 0);
    const side = [probe(e, -HW), probe(e, HW)], prOf = (x) => (x ? 0.6 - x.distance : 0);
    // the plate straddles the edge of a pier / backsplash end / cabinet: slide along the wall until it is on one surface
    if ([h, ...side].some((x) => Math.abs(prOf(x) - prOf(h)) > 0.02)) {
      const dir = prOf(side[0]) > prOf(side[1]) + 0.02 ? 1 : -1; let moved = 0;
      for (let k = 1; k <= 24; k++) {
        const o = dir * k * 0.04, a = [probe(e, o - HW), probe(e, o), probe(e, o + HW)];
        if (a.every((x) => Math.abs(prOf(x) - prOf(a[1])) <= 0.02)) { moved = o; break; }
      }
      if (moved) { e[0] += t[0] * moved; e[2] += t[1] * moved; fix.nudged.push([e[4].t, "edge", +moved.toFixed(2)]); h = probe(e, 0); }
    }
    if (!h) continue;
    const pr = 0.6 - h.distance, lb = lbOf(h.object);
    const finish = /Backsplash|Shower walls|plaster|surround|veneer|Range hood|siding/i.test(lb); // a wall finish: the box is extended to its face
    if (pr > 0.16 && !finish) { fix.concealed.push([e[4].t, +e[0].toFixed(2), +e[2].toFixed(2), +e[1].toFixed(2), +pr.toFixed(2), String(h.object.userData.info && (h.object.userData.info.label || h.object.userData.info)).slice(0, 30)]); e[5].concealed = true; continue; } // behind casework / an appliance
    if (pr > 0.002 || (pr < -0.002 && pr > -0.1)) { e[0] += n[0] * pr; e[2] += n[1] * pr; fix.proud.push([e[4].t, +pr.toFixed(3)]); }
  }

  // 2 · switches drawn side by side become one multi-gang plate (1-13/16" centres), centred on the group
  const tan = (rot) => [Math.cos(rot), -Math.sin(rot)];
  const units = [], used = new Set();
  const sw = wallE.filter((e) => SWITCHES.has(e[4].t));
  for (const e of sw) {
    if (used.has(e)) continue;
    const grp = [e]; used.add(e);
    for (let grew = true; grew;) {
      grew = false;
      for (const f of sw) {
        if (used.has(f) || f[5].lvl !== e[5].lvl || Math.abs(Math.atan2(Math.sin(f[3] - e[3]), Math.cos(f[3] - e[3]))) > 0.05 || Math.abs(f[1] - e[1]) > 0.2) continue;
        const [tx, ty] = tan(e[3]);
        if (grp.some((g) => Math.abs((f[0] - g[0]) * -ty + (f[2] - g[2]) * tx) < 0.08 && Math.abs((f[0] - g[0]) * tx + (f[2] - g[2]) * ty) < 0.75)) { grp.push(f); used.add(f); grew = true; }
      }
    }
    const [tx, ty] = tan(e[3]), al = (g) => g[0] * tx + g[2] * ty;
    grp.sort((p, q) => al(p) - al(q));
    const n = grp.length, cx = grp.reduce((s, g) => s + g[0], 0) / n, cy = grp.reduce((s, g) => s + g[2], 0) / n, h = grp.reduce((s, g) => s + g[1], 0) / n;
    grp.forEach((g, i) => { const o = (i - (n - 1) / 2) * GANG; g[0] = cx + tx * o; g[2] = cy + ty * o; g[1] = h; });
    units.push({ m: grp, hw: plateW(n) / 2, sw: true });
    fix.gangs[Math.min(n, 6)]++;
  }
  for (const e of wallE) if (!SWITCHES.has(e[4].t)) units.push({ m: [e], hw: (e[5].outward || e[4].t === "rec_wp" ? 3.7 : 2.9) * IN / 2 });

  // 3 · never on a door casing: slide along the wall clear of the casing (3-1/2" + reveal) beside any opening
  for (const u of units) {
    const e0 = u.m[0], ex = e0[5]; if (ex.garage) continue;
    const cx = u.m.reduce((s, g) => s + g[0], 0) / u.m.length, cy = u.m.reduce((s, g) => s + g[2], 0) / u.m.length, a = e0[1] - ex.base;
    for (const o of model.openings) {
      if (o.lvl !== ex.lvl || !o.u || !(o.w > 0)) continue;
      if (Math.abs(ex.n[0] * o.u[0] + ex.n[1] * o.u[1]) > 0.2) continue; // not on this opening's wall
      const vx = cx - o.c[0], vy = cy - o.c[1], along = vx * o.u[0] + vy * o.u[1], perp = Math.abs(-vx * o.u[1] + vy * o.u[0]);
      if (perp > (o.t || 0.33) / 2 + (o.ext ? 0.8 : 0.2)) continue;
      const sill = o.sill || 0, head = o.head ?? 8;
      if (a + PLATE_H / 2 < sill - 0.02 || a - PLATE_H / 2 > head + 0.35) continue;
      const cased = !o.ext && !(o.kind === "open" || o.kind === "hidden" || (o.kind === "cased" && o.w > 9));
      const need = o.w / 2 + (cased ? 0.27 + 0.04 : 0.06) + u.hw;
      if (Math.abs(along) >= need || Math.abs(along) < o.w / 2) continue; // clear of it, or inside its span (niche back / wall under a sill)
      const d = (Math.sign(along) || 1) * (need - Math.abs(along));
      for (const g of u.m) { g[0] += o.u[0] * d; g[2] += o.u[1] * d; }
      fix.nudged.push([e0[4].t, +cx.toFixed(2), +cy.toFixed(2), +d.toFixed(2), o.kind, o.w]);
      break;
    }
  }

  // 4 · instances
  const Y = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const sets = new Map();
  const put = (key, geo, mat, label, x, y, z, quat, s = 1) => {
    let k = sets.get(key); if (!k) sets.set(key, (k = { geo, mat, label, items: [] }));
    k.items.push([x, y, z, quat.clone(), s]);
  };
  const geoCache = new Map(), cg = (k, f) => { if (!geoCache.has(k)) geoCache.set(k, f()); return geoCache.get(k); };
  const wallQ = (rot) => q.setFromAxisAngle(Y, rot);
  const ceilQ = (ex) => (ex && ex.up ? q.setFromUnitVectors(Y, ex.up) : q.identity());
  const DIM_ROOM = /great|kitchen|primary bed|bedroom|den|study|media|breakfast|game|loft|dining|foyer|craft/i;
  for (const u of units) {
    const e0 = u.m[0], ex = e0[5];
    if (u.sw) {
      const n = u.m.length, cx = u.m.reduce((s, g) => s + g[0], 0) / n, cy = u.m.reduce((s, g) => s + g[2], 0) / n;
      put("swp" + n, PR.swPlate(n), dev, `Decorator switch plate · ${n}-gang`, cx, e0[1], cy, wallQ(e0[3]));
      const room = roomAt(cx + ex.n[0] * 0.8, cy + ex.n[1] * 0.8, ex.lvl);
      u.m.forEach((g, i) => {
        const dim = i === 0 && !!room && DIM_ROOM.test(room.name || "") && g[4].t !== "switch5";
        if (dim) fix.dimmers++;
        put(dim ? "dimmer" : "rocker", cg(dim ? "dim" : "rock", () => PR.rocker(dim ? R.dimmer : R.rocker)), dev, dim ? "Paddle dimmer · slide preset" : "Rocker switch · decorator", g[0], g[1], g[2], wallQ(g[3]));
      });
      continue;
    }
    const [x, h, y, rot, d] = e0, t = d.t, wq = wallQ(rot);
    const wp = t === "rec_wp" || (ex.outward && t !== "pb");
    if (t === "pb") { put("bell", PR.bell, dev, "Doorbell button · lighted", x, h, y, wq); continue; }
    if (wp) {
      if (t === "rec_220" || t === "rec_ev") put("r240", PR.r240, dev, "240V receptacle · NEMA 14-50", x, h, y, wq);
      else put("wpBase", PR.wpBase, dev, "Weatherproof GFCI · in-use cover", x, h, y, wq);
      put("wpHood", PR.wpHood, hood, "In-use cover · clear bubble", x, h, y, wq);
      continue;
    }
    if (t === "rec_220" || t === "rec_ev") { put("r240", PR.r240, dev, "240V receptacle · NEMA 14-50", x, h, y, wq); continue; }
    const reg = t === "rec_gfi" ? "gfi" : t === "rec_usb" ? "usb" : t === "tv_data" || t === "av_box" ? "data" : "duplex";
    const LB = { gfi: "GFCI receptacle · TEST/RESET", usb: "USB-A/C charging receptacle", data: "Data / TV jack plate", duplex: "Duplex receptacle · decorator, TR" };
    put("rec_" + reg, cg(reg, () => PR.rec(R[reg])), dev, LB[reg], x, h, y, wq);
  }
  // counter / floor products
  for (const [x, h, y, , , ex] of all(["pb"])) if (ex && ex.top) {
    put("airC", PR.airSw.collar, M.chrome || metal, "Disposal air switch · countertop", x, h, y, q.identity());
    put("airB", PR.airSw.button, dev, "Disposal air switch · countertop", x, h, y, q.identity());
  }
  for (const [x, h, y] of all(["rec_ct"])) put("popup", PR.popup, metal, "Countertop pop-up receptacle", x, h, y, q.identity());
  for (const [x, h, y] of all(["rec_floor"])) put("floorbox", PR.floorbox, brass, "Floor box · brass flip lids", x, h, y, q.identity());
  // ceiling products
  for (const [x, h, y, , d, ex] of all(["smoke", "smoke_co"])) put("smoke", PR.smoke, dev, d.t === "smoke_co" ? "Smoke / CO alarm · 120V" : "Smoke alarm · 120V", x, h, y, ceilQ(ex));
  for (const [x, h, y, , , ex] of all(["exhaust"])) put("exhaust", PR.exhaust, dev, "Exhaust fan · ceiling grille", x, h, y, ceilQ(ex));
  const flushG = new THREE.CylinderGeometry(0.36, 0.4, 0.1, 24).translate(0, -0.05 + 0.004, 0);
  for (const [x, h, y, , , ex] of all(["flush"])) put("flush", flushG, M.lamp || dev, "Surface LED ceiling light", x, h, y, ceilQ(ex));
  // recessed cans: 6" trims in rooms, 4-1/2" in closets / baths / small rooms; lensed wet-location trims at showers
  const SMALL = /w\.i\.c|pantry|closet|cl\.|pwdr|bath|utility|laundry|mud|stor|safe/i;
  for (const [x, h, y, , d, ex] of [...all(["can"]), ...all(["accent"])]) {
    const r = roomAt(x, y, ex.lvl), acc = d.t === "accent";
    const style = acc ? "accent" : /WP|wet/i.test(d.note || "") ? "wet" : "baffle";
    const s = acc ? 0.8 : r && (SMALL.test(r.name || "") || polyA(r.poly) < 90) ? 0.75 : 1;
    const cq = ceilQ(ex);
    put("canMask", C.mask, null, "Recessed LED can", x, h, y, cq, s);
    put("canRing", C.ring, null, "Recessed LED can · trim ring", x, h, y, cq, s);
    put("canWall_" + style, C[style].wall, null, acc ? "Accent light · black baffle" : style === "wet" ? "Wet-location can · lensed trim" : "Recessed LED can · white baffle", x, h, y, cq, s);
    put("canLens_" + style, C[style].lens, null, "Recessed LED can · LED lens", x, h, y, cq, s);
    put("canHousing", C.housing, null, "Recessed can housing (x-ray)", x, h, y, cq, s);
  }
  // can materials: the mask writes depth first; baffle and lens draw "through" the ceiling (see canParts)
  const trim = new THREE.MeshStandardMaterial({ color: 0xf8f7f3, roughness: 0.42, side: THREE.DoubleSide });
  const mask = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  const baffle = new THREE.MeshStandardMaterial({ map: A.tex, roughness: 0.6, side: THREE.BackSide, depthFunc: THREE.AlwaysDepth, depthWrite: false });
  const lens = M.can; Object.assign(lens, { depthFunc: THREE.AlwaysDepth, depthWrite: false, roughness: 0.5 }); lens.color.set(0xfbf9f4); lens.emissive.set(0xfff0d6); lens.emissiveIntensity = 0.1; lens.userData.eiOn = 2.4; lens.needsUpdate = true;
  M.canTrim = trim; M.canBaffle = baffle;
  for (const [key, k] of sets) {
    const mat = key === "canMask" ? mask : key === "canRing" ? trim : key.startsWith("canWall") ? baffle : key.startsWith("canLens") ? lens : key === "canHousing" ? M.panel : k.mat;
    const im = new THREE.InstancedMesh(k.geo, mat, k.items.length);
    k.items.forEach(([x, y, z, qq, s], i) => { m4.compose(pos.set(x, y, z), qq, sc.set(s, s, s)); im.setMatrixAt(i, m4); });
    im.castShadow = false; im.receiveShadow = !key.startsWith("can") && key !== "wpHood";
    if (key === "canMask") im.renderOrder = -10; else if (key.startsWith("canWall") || key.startsWith("canLens")) im.renderOrder = -9; else if (key === "wpHood") im.renderOrder = 6;
    im.computeBoundingSphere(); pick(im, k.label); G.electrical.add(im);
    fix.products += key.startsWith("can") ? 0 : k.items.length;
  }
  Q.deviceGangs = fix.gangs.slice(1); Q.dimmers = fix.dimmers;
  return fix;
}
