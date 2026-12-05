// Builds the Furney Residence from data/model.json (geometry extracted from the MSA plan set, sheets 1–12).
// Plan units are feet: X east, Y south. Scene: x = X, y = height, z = Y.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import * as TX from "./textures.js?v=31";
import * as LSX from "./landscape.js?v=31";
import { finishDeviceProducts } from "./devices.js?v=31";
import * as XP from "./extprod.js?v=31";
import * as PR from "./products.js?v=31";
import { loadSiteData, makeSite } from "./sitedata.js?v=31";
export { loadSiteData }; // the app fetches the lidar grids with the model, before buildHouse
import { makeQueries, buildCasework, buildFixtures, buildBaseboards, trimOpening, swingLeaf, slideLeaf, chooseSwing, buildDevices, buildCeilingFixtures, buildStair, buildGuards, buildClosets, hvacZone } from "./interior.js?v=31";

/* ───────────────────────── helpers ───────────────────────── */
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
// Exterior cladding thickness outside the framing line. Sheet 3: 138'-0" framing vs 138'-11" overall → 5½" per side
// (4" stone + 1" air space + ½" sheathing, sheet 10 details 04/05). Siding ≈ 1" on furring.
export const VEN_STONE = 5.5 / 12, VEN_SIDING = 1.25 / 12;
// gable-end cladding: L2 main gable ends are stone on both elevations (sheets 5-6); other upper gables siding, lower ones stone
const GCLAD = { "L2 main": "stone", "Primary bath": "siding", "Bed 3 gable": "stone", "Great room": "stone" };
const P = (X, Y, Z) => V3(X, Z, Y); // plan → scene
// Exposed ceiling beams [cx, cy, axis, length, width, z0, z1]: great room (along X) and kitchen (along Y).
// Shared by the beam builder and the HVAC layer (registers / grilles keep off the beam soffits).
const CEIL_BEAMS = [
  [19.0, 4.3, [1, 0], 29, 0.67, 13.0, 14.0], [19.0, 13.3, [1, 0], 29, 0.67, 13.0, 14.0],
  [-6.2, 8.2, [0, 1], 9, 0.67, 11.3, 12.0], [-0.5, 8.2, [0, 1], 9, 0.67, 11.3, 12.0],
];
const offBeams = (x, y, d) => CEIL_BEAMS.every(([cx, cy, u, L, w]) => {
  const along = u[0] ? x - cx : y - cy, perp = u[0] ? y - cy : x - cx;
  return Math.abs(along) > L / 2 + d || Math.abs(perp) > w / 2 + d;
});
export function inPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function polyArea(poly) { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]); return Math.abs(a / 2); }
function scanX(polys, x) { // y-intervals of polygons along the vertical line X = x
  const ys = [];
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((xi > x) !== (xj > x)) ys.push(yi + ((x - xi) * (yj - yi)) / (xj - xi));
  }
  ys.sort((a, b) => a - b); const out = [];
  for (let i = 0; i + 1 < ys.length; i += 2) out.push([ys[i], ys[i + 1]]);
  return out;
}
function scanY(polys, y) {
  const xs = [];
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
  }
  xs.sort((a, b) => a - b); const out = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}

// Triangle/quad buffer with explicit normals + world-feet UVs.
class Buf {
  constructor() { this.p = []; this.n = []; this.uv = []; this.area = 0; }
  tri(a, b, c, ua, ub, uc, nrm) {
    const e1 = b.clone().sub(a), e2 = c.clone().sub(a), cr = e1.clone().cross(e2);
    const len = cr.length(); if (len < 1e-9) return;
    let n = cr.clone().divideScalar(len);
    if (nrm && n.dot(nrm) < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; n.negate(); }
    for (const v of [a, b, c]) { this.p.push(v.x, v.y, v.z); this.n.push(n.x, n.y, n.z); }
    this.uv.push(...ua, ...ub, ...uc); this.area += len / 2;
  }
  quad(a, b, c, d, ua, ub, uc, ud, nrm) { this.tri(a, b, c, ua, ub, uc, nrm); this.tri(a, c, d, ua, uc, ud, nrm); }
  geo() {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}
// Axis-free box between plan points along u, from z0 to z1, thickness T centered on the line.
function boxFaces(buf, sideBufOut, sideBufIn, capBuf, cx, cy, u, L, T, z0, z1, outN, ends = !!buf, endBuf = capBuf) {
  const n = [-u[1], u[0]];
  const s = outN ? Math.sign(n[0] * outN[0] + n[1] * outN[1]) || 1 : 1;
  const no = [n[0] * s, n[1] * s];
  const a0 = [cx - (u[0] * L) / 2, cy - (u[1] * L) / 2], a1 = [cx + (u[0] * L) / 2, cy + (u[1] * L) / 2];
  const o = (p, k) => [p[0] + (no[0] * T) / 2 * k, p[1] + (no[1] * T) / 2 * k];
  const sA = a0[0] * u[0] + a0[1] * u[1], sB = sA + L;
  const face = (bf, p0, p1, sgn) => {
    if (!bf) return;
    bf.quad(P(p0[0], p0[1], z0), P(p1[0], p1[1], z0), P(p1[0], p1[1], z1), P(p0[0], p0[1], z1), [sA, z0], [sB, z0], [sB, z1], [sA, z1], V3(no[0] * sgn, 0, no[1] * sgn));
  };
  face(sideBufOut, o(a0, 1), o(a1, 1), 1);
  face(sideBufIn, o(a0, -1), o(a1, -1), -1);
  if (capBuf) {
    const c0 = o(a0, 1), c1 = o(a1, 1), c2 = o(a1, -1), c3 = o(a0, -1);
    capBuf.quad(P(...c0, z1), P(...c1, z1), P(...c2, z1), P(...c3, z1), [c0[0], c0[1]], [c1[0], c1[1]], [c2[0], c2[1]], [c3[0], c3[1]], V3(0, 1, 0));
    capBuf.quad(P(...c0, z0), P(...c1, z0), P(...c2, z0), P(...c3, z0), [c0[0], c0[1]], [c1[0], c1[1]], [c2[0], c2[1]], [c3[0], c3[1]], V3(0, -1, 0));
    if (ends) {
      endBuf.quad(P(...c3, z0), P(...c0, z0), P(...c0, z1), P(...c3, z1), [0, z0], [T, z0], [T, z1], [0, z1], V3(-u[0], 0, -u[1]));
      endBuf.quad(P(...c1, z0), P(...c2, z0), P(...c2, z1), P(...c1, z1), [0, z0], [T, z0], [T, z1], [0, z1], V3(u[0], 0, u[1]));
    }
  }
}

/* ───────────────────────── materials ───────────────────────── */
function makeMaterials() {
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  // PBR surface from a texture set: colour + normal + packed AO/roughness (the roughness map carries the value)
  const pbr = (set, o = {}, ns = 1) => std({ map: set.map, normalMap: set.normalMap, normalScale: new THREE.Vector2(ns, ns), roughnessMap: set.roughnessMap, aoMap: set.aoMap, aoMapIntensity: 0.85, roughness: 1, ...o });
  const stoneS = TX.stoneSet(), oak = TX.oakFloorSet(), rift = TX.riftOakSet(), sid = TX.sidingSet(), ceilT = TX.tgCeilSet(6, "#b88a5c");
  const conc = TX.concreteSet({ base: "#c7c4bd", ft: 10, seed: 31, joints: true, broom: true }), slabS = TX.concreteSet({ base: "#b9b6ae", ft: 12, seed: 33, joints: false });
  const grassS = TX.grassSet(), quartz = TX.quartziteSet();
  const M = {
    stone: TX.macro(pbr(stoneS, {}, 1.15), { scale: 22, amt: 0.07, scale2: 5, amt2: 0.04 }),
    siding: TX.macro(pbr(sid, {}, 1.0), { scale: 16, amt: 0.08 }),
    tile: TX.macro(pbr(TX.roofTileSet(), {}, 1.2), { scale: 26, amt: 0.08 }),
    metal: TX.macro(pbr(TX.metalSet(), { color: 0xd2ccc6, metalness: 0.3 }), { scale: 30, amt: 0.04 }), // United standing seam, DARK BRONZE Kynar (Selections p1-2): a satin sheen, not a mirror
    underlay: std({ color: 0x24262a, roughness: 1 }),
    wrap: std({ color: 0xe9eef2, roughness: 0.9 }),
    drywall: TX.macro(std({ color: 0xefebe3, roughness: 0.93 }), { scale: 14, amt: 0.018, scale2: 3, amt2: 0.008 }),
    trim: std({ color: 0xf3f0ea, roughness: 0.55 }),
    fascia: std({ color: 0x434341, roughness: 0.6 }), // Sherwin-Williams IRON ORE SW 7069 (Selections p1-2: fascia & soffit)
    soffit: std({ color: 0x434341, roughness: 0.75, side: THREE.DoubleSide }), // painted soffit, Iron Ore SW 7069
    soffitWood: pbr(TX.tgCeilSet(7, "#80705f"), {}, 0.8), // porch / patio ceilings: stained T&G, ALMOND CHARCOAL (Selections p1)
    ceilWood: pbr(ceilT, { side: THREE.DoubleSide }, 0.8),
    ceil: std({ color: 0xf6f4ef, roughness: 1, side: THREE.DoubleSide }),
    wood: TX.macro(pbr(oak, {}, 0.7), { scale: 20, amt: 0.05 }),
    tileFloor: TX.macro(pbr(TX.floorTileSet(), {}, 0.9), { scale: 18, amt: 0.03 }),
    conc: TX.macro(pbr(conc, {}, 0.8), { scale: 24, amt: 0.07, scale2: 6, amt2: 0.04 }),
    slab: TX.macro(pbr(slabS, {}, 0.8), { scale: 24, amt: 0.06 }),
    // recycled-rubber gym flooring: dark charcoal with a fine speckle and faint 4' seams, matte (not a flat black void)
    rubber: TX.macro(pbr(TX.concreteSet({ base: "#8e8a85", ft: 4, seed: 57, joints: true }), { color: 0xe6e1da }, 0.6), { scale: 12, amt: 0.05 }),
    epoxy: pbr(TX.flakeFloorSet(), { roughness: 1 }, 0.4), // garage floor WHITE GRANITE (Selections p1): flake coating, satin clear coat (interpretation)
    drive: std({ map: TX.concrete("#d3d0c8", [10, 10], 35, true), roughness: 0.9 }),
    grass: TX.groundShader(std({ map: grassS.map, roughness: 1 }), 0),            // native field (terrain): world-space patchwork, no tiling
    terrain: TX.groundShader(std({ map: grassS.map, roughness: 1 }), 4),          // lidar terrain: the field near the house, then woodland / limestone / river shelf by land type
    lawn: TX.groundShader(std({ map: grassS.map, roughness: 0.95 }), 1, { stripe: 0.35 }), // mown zoysia lawn with mowing stripes
    water: new THREE.MeshPhysicalMaterial({ map: TX.water(), roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.9, clearcoat: 1 }),
    poolTile: std({ color: 0x2a8fb3, roughness: 0.3 }),
    beam: pbr(TX.timberSet(), {}, 1.0),
    frame: std({ color: 0x17181a, roughness: 0.38, metalness: 0.7 }),
    metalPanel: std({ color: 0x3b3229, roughness: 0.5, metalness: 0.45 }), // front metal panel & awnings: DARK BRONZE to match the roof (Selections p1)
    garAlu: std({ color: 0x3a3129, roughness: 0.42, metalness: 0.55 }), // CHI 3297 aluminium sections, DARK BRONZE anodised/painted finish
    garJoint: std({ color: 0x15120f, roughness: 0.7 }), // section joints, EPDM, perimeter weather seal (PWS) black
    fgBlack: std({ color: 0x29292a, roughness: 0.5 }), // painted fiberglass slab, black (garage man door)
    galv: std({ color: 0xa8acaf, roughness: 0.45, metalness: 0.6 }), // galvanised track, struts, torsion tube
    doorTan: std({ color: 0xd6c9b3, roughness: 0.5 }), // smooth flush fiberglass, painted SW 7567 NATURAL TAN (Selections p1, p26)
    turf: TX.groundShader(std({ map: grassS.map, roughness: 0.8 }), 2, { stripe: 0.2 }),
    putting: TX.groundShader(std({ map: grassS.map, roughness: 0.7 }), 3),
    meadow: std({ map: grassS.map, color: 0xc8c08a, roughness: 1 }),
    mulch: TX.macro(pbr(TX.mulchSet(), {}, 1.2), { scale: 9, amt: 0.1, scale2: 2.5, amt2: 0.06 }), // shredded hardwood mulch
    paver: std({ map: TX.concrete("#d9cdb4", [6, 6], 21, false), roughness: 0.85 }),
    boulder: std({ map: TX.concrete("#cbbd9c", [3, 3], 41, false), roughness: 0.95, side: THREE.DoubleSide }),
    lantern: std({ color: 0x1a1b1d, roughness: 0.5, metalness: 0.6 }),
    lanternGlass: std({ color: 0xfff1d0, emissive: 0xffc870, emissiveIntensity: 0.9, roughness: 0.3 }),
    // clear low-iron glass: nearly transparent head-on, reflective (sky, trees, house) at grazing angles
    glass: TX.glassify(new THREE.MeshPhysicalMaterial({ color: 0x3a4a50, roughness: 0.02, metalness: 0.0, reflectivity: 0.5, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }), { boost: 1.0, k: 0.7, cap: 0.55 }),
    frost: pbr(TX.frostSet(), { roughness: 1, envMapIntensity: 0.55, side: THREE.DoubleSide }, 0.3), // ½" frosted tempered glass (CHI): milky light gray, diffusing (opaque to view), not a lit white panel
    door: pbr(TX.doorWoodSet(), {}, 0.7),
    doorPaint: std({ color: 0xf1eee8, roughness: 0.5 }),
    lumber: std({ color: 0xd9b98a, roughness: 0.85 }),
    lumberEdge: std({ color: 0xc79c62, roughness: 0.85 }),
    joist: std({ color: 0xe6c895, roughness: 0.85 }),
    osb: std({ color: 0xc8a66e, roughness: 0.95 }),
    rebar: std({ color: 0xff8a3d, roughness: 0.6 }),
    beamConc: std({ color: 0x9c9a94, roughness: 0.95 }),
    foam: std({ color: 0xf3e3a2, roughness: 1 }),
    batt: std({ color: 0xf2a7b4, roughness: 1 }),
    porcelain: std({ color: 0xfafaf7, roughness: 0.12 }),
    vanity: pbr(rift, { color: 0xf0e6da }, 0.5), // rift white oak vanities (sheet 8 bath elevations)
    counter: pbr(quartz, {}, 0.25),
    steel: std({ color: 0x80868c, roughness: 0.38, metalness: 0.9 }),
    plaster: TX.macro(std({ color: 0xe4ddd1, roughness: 0.92 }), { scale: 3, amt: 0.035, scale2: 0.8, amt2: 0.02 }),
    cab: pbr(rift, {}, 0.5), // rift white oak slab fronts (sheet 2 kitchen perspective)
    leaf: std({ color: 0x4f6b35, roughness: 1, flatShading: true }),
    trunk: std({ color: 0x5b4632, roughness: 1 }),
    chimCap: std({ color: 0x3a3129, roughness: 0.45, metalness: 0.6 }), // chimney shroud in the metal roof colour, DARK BRONZE (Selections p1)
    // installed-product details (interior.js)
    hw: std({ color: 0x1b1a19, roughness: 0.42, metalness: 0.75 }), // matte black hardware, steel surrounds
    chrome: std({ color: 0xaeb3b8, roughness: 0.14, metalness: 1.0 }),
    basin: std({ color: 0xe7e7e3, roughness: 0.2 }),
    devicePlate: std({ color: 0xf6f5f1, roughness: 0.38 }),
    trimWhite: std({ color: 0xf7f6f3, roughness: 0.45 }),
    canLens: std({ color: 0xfff6e6, emissive: 0xfff0d6, emissiveIntensity: 1.3, roughness: 0.4 }),
    grille: std({ map: TX.grilleTex(9), roughness: 0.55 }),
    fire: std({ color: 0x000000, emissive: 0xffffff, emissiveMap: TX.flameTex(), emissiveIntensity: 1.6, roughness: 0.1, metalness: 0.4 }),
    mirror: std({ color: 0xc4cacd, roughness: 0.04, metalness: 1.0, envMapIntensity: 0.55 }), // the sky environment is far brighter than the room a mirror really shows: toned down so it reads as silvered glass, not a light panel
    showerGlass: TX.glassify(new THREE.MeshPhysicalMaterial({ color: 0xeef4f3, roughness: 0.03, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }), { boost: 2.0, k: 1.2 }),
    // systems
    cold: std({ color: 0x2f7bff, emissive: 0x0b2a66, emissiveIntensity: 0.6, roughness: 0.35 }),
    hot: std({ color: 0xff3b3b, emissive: 0x661010, emissiveIntensity: 0.6, roughness: 0.35 }),
    dwv: std({ color: 0xdfe3e8, emissive: 0x2a2f36, emissiveIntensity: 0.4, roughness: 0.5 }),
    vent: std({ color: 0x9aa3ad, roughness: 0.5 }),
    gas: std({ color: 0xffc21a, emissive: 0x5a4300, emissiveIntensity: 0.6, roughness: 0.35 }),
    duct: std({ color: 0xb8c2cc, roughness: 0.35, metalness: 0.75 }),
    flex: std({ color: 0xd7dde3, roughness: 0.8 }),
    register: std({ color: 0xffffff, roughness: 0.5 }),
    unit: std({ color: 0xd8dde2, roughness: 0.4, metalness: 0.3 }),
    lineset: std({ color: 0xc87533, roughness: 0.4, metalness: 0.8 }),
    can: std({ color: 0xffffff, emissive: 0xffe2a8, emissiveIntensity: 1.2 }),
    device: std({ color: 0xfafafa, emissive: 0x3a3f46, emissiveIntensity: 0.25, roughness: 0.4 }),
    switch: std({ color: 0x19c3e6, emissive: 0x0d5f70, emissiveIntensity: 0.9 }),
    fan: std({ color: 0x3b3027, roughness: 0.6 }),
    panel: std({ color: 0x8e979f, roughness: 0.4, metalness: 0.6 }),
  };
  M.lumber.userData.label = "Framing lumber · 2x studs @ 16\" o.c. (sheet 10 / 11 details)";
  return M;
}

/* ───────────────────────── roof model ───────────────────────── */
function roofZ(r, x, y) {
  if (x < r.x0 - 1e-6 || x > r.x1 + 1e-6 || y < r.y0 - 1e-6 || y > r.y1 + 1e-6) return null;
  const k = r.pitch / 12;
  if (r.type === "gable") return r.axis === "x" ? r.zr - 0.17 - k * Math.abs(y - r.ridge) : r.zr - 0.17 - k * Math.abs(x - r.ridge);
  if (r.type === "shed") {
    if (r.low === "n") return r.zlow + k * (y - r.y0);
    if (r.low === "s") return r.zlow + k * (r.y1 - y);
    if (r.low === "w") return r.zlow + k * (x - r.x0);
    return r.zlow + k * (r.x1 - x);
  }
  return r.z;
}

/* ───────────────────────── build ───────────────────────── */
export function buildHouse(model, opts = {}) {
  const prof = {}, now = () => (typeof performance !== "undefined" ? performance.now() : Date.now()); let tMark = now();
  const mark = (k) => { const t = now(); prof[k] = Math.round(t - tMark); tMark = t; }; // build-time profile (H.prof)
  const M = makeMaterials(); mark("materials");
  const FFL2 = model.meta.l2ffl;
  // Second floor is split-level: kid's loft + front tower are 2 risers (1'-0") above the rest (elevations, sheet 4).
  const RZ = (model.meta.l2raised && model.meta.l2raised.zones) || [], RF = model.meta.l2raised ? model.meta.l2raised.ffl : FFL2;
  const ffl2At = (x, y) => (RZ.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1) ? RF : FFL2);
  const baseAt = (lvl, x, y) => (lvl === 1 ? 0 : ffl2At(x, y));
  // a wall on the step line starts at the lower floor of its two sides
  const wbMemo = new WeakMap();
  const wallBase = (w) => {
    if (w.lvl === 1) return 0;
    if (wbMemo.has(w)) return wbMemo.get(w);
    const b0 = wallBase0(w), [cx, cy, , , , T] = w.r;
    // an L2 wall standing over a first-floor room taller than the L2 floor (great room 14') starts at that ceiling,
    // or it hangs down into the room (the faux-chimney chase over the kitchen / great-room step)
    let zc = b0;
    const pts = [[cx, cy]]; if (w.ext && w.n) { const d = T / 2 + (w.mat === "siding" ? VEN_SIDING : VEN_STONE) + 0.05; pts.push([cx + w.n[0] * d, cy + w.n[1] * d]); }
    for (const [x, y] of pts) { const r = rooms.find((q) => q.lvl === 1 && inPoly(x, y, q.poly)); if (r && !r.vaulted) zc = Math.max(zc, Math.min(r.clg, 14)); }
    wbMemo.set(w, zc); return zc;
  };
  const wallBase0 = (w) => {
    const [cx, cy, ux, uy] = w.r;
    if (w.ext && w.n) return ffl2At(cx - w.n[0] * 1.2, cy - w.n[1] * 1.2); // exterior: the room inside sets the floor
    return Math.min(ffl2At(cx - uy, cy + ux), ffl2At(cx + uy, cy - ux), ffl2At(cx, cy));
  };
  const roofs = model.roofs;
  const l2fp = model.l2footprint;
  const rooms = model.rooms;
  const G = {}; // groups by layer
  const root = new THREE.Group(); root.name = "house";
  for (const k of ["site", "foundation", "framing", "sheathing", "openings", "plumbing", "electrical", "hvac", "insulation", "drywall", "exterior", "roof", "interior", "doors", "fixtures", "landscape"]) {
    G[k] = new THREE.Group(); G[k].name = k; root.add(G[k]);
  }
  const Q = { // quantities for the estimate
    stoneSF: 0, sidingSF: 0, tileSF: 0, metalSF: 0, roofPlanSF: 0, extWallLF: 0, intWallLF: 0, studs: 0, plateLF: 0, headers: 0, rafters: 0, joists: 0,
    drywallSF: 0, ceilingSF: 0, woodCeilSF: 0, woodFloorSF: 0, tileFloorSF: 0, concFloorSF: 0, slabSF: 0, beamLF: 0, tendonLF: 0, driveSF: 0, flatworkSF: 0,
    windows: 0, windowUnits: 0, windowSF: 0, storefronts: 0, storefrontSF: 0, storefrontLF: 0, extDoors: 0, intDoors: 0, garageDoors: 0, cased: 0,
    plumbingFixtures: 0, pipeLF: { cold: 0, hot: 0, dwv: 0, vent: 0, gas: 0 }, ductLF: 0, flexLF: 0, registers: 0, tons: 0,
    elec: {}, wireLF: 0, foamSF: 0, atticSF: 0, battSF: 0, plinthSF: 0, chimneys: 0, poolSF: 0, trees: 0, cabinetsLF: 0, counterSF: 0,
  };
  const picks = []; // pickable meshes
  const pick = (m, info) => { m.userData.info = info; picks.push(m); return m; };
  const addMesh = (group, geo, mat, info, opts2 = {}) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat); m.castShadow = opts2.cast !== false; m.receiveShadow = true;
    if (info) pick(m, info);
    group.add(m); return m;
  };

  /* ---- roof helpers ---- */
  const roofAt = (x, y, minZ) => {
    let best = null;
    for (const r of roofs) {
      if (r.id === "Garage" || r.type === "flat") continue; // awnings hang off the wall; they don't cap it
      const z = roofZ(r, x, y);
      if (z == null || z < minZ) continue;
      if (best == null || z < best) best = z;
    }
    return best;
  };
  const roofPick = (x, y, minZ) => { // the roof piece roofAt() reads
    let best = null, br = null;
    for (const r of roofs) {
      if (r.id === "Garage" || r.type === "flat") continue;
      const z = roofZ(r, x, y);
      if (z == null || z < minZ) continue;
      if (best == null || z < best) { best = z; br = r; }
    }
    return br;
  };
  // a roof piece is buried where another roof's enclosed part (footprint less its 1' overhang) is well above it:
  // the lower piece runs into a valley and stops there, so it is neither drawn nor a ceiling limit
  const buried = (r, x, y, tol = 0.5) => {
    const z = roofZ(r, x, y); if (z == null) return false;
    for (const q of roofs) {
      if (q === r || q.id === "Garage" || q.type === "flat") continue;
      const m = q.oh ?? 1.0; // the higher roof's eave overhang: open air under it, so it buries nothing there
      if (x < q.x0 + m || x > q.x1 - m || y < q.y0 + m || y > q.y1 - m) continue;
      const zq = roofZ(q, x, y); if (zq != null && zq > z + tol) return true;
    }
    return false;
  };
  const roofAtVis = (x, y, minZ) => { let best = null; for (const r of roofs) { if (r.id === "Garage" || r.type === "flat") continue; const z = roofZ(r, x, y); if (z == null || z < minZ || buried(r, x, y)) continue; if (best == null || z < best) best = z; } return best; };
  // vaults and the roof pieces drawn over them use a tight burial test: a piece lying under another roof's enclosed
  // part by more than ~½" is in the attic (not drawn, not a vault limit). With the 0.5' tolerance the vault followed
  // the great-room eave where it ran just under the primary gable, then jumped 6" up where it stopped counting:
  // the chords of the vault mesh across that step left saw-tooth slivers of the eave's soffit hanging in the room.
  const BURY_TOL = 0.05;
  const roofVault = (x, y, minZ) => { let best = null; for (const r of roofs) { if (r.id === "Garage" || r.type === "flat") continue; const z = roofZ(r, x, y); if (z == null || z < minZ || buried(r, x, y, BURY_TOL)) continue; if (best == null || z < best) best = z; } return best; };
  const underL2 = (x, y) => l2fp.some((p) => inPoly(x, y, p));
  const roomAt = (x, y, lvl) => rooms.find((r) => r.lvl === lvl && inPoly(x, y, r.poly));
  const clgAt = (x, y, lvl) => { const r = roomAt(x, y, lvl); return r ? Math.min(r.clg, 14) : lvl === 1 ? 11 : 10; };
  // highest finished ceiling over a plan point (L1 and L2 rooms; a vaulted room reaches its roof): attic infill,
  // chimney shafts and the like must stay above it, or they show inside the room
  const ceilTopAt = (x, y) => {
    let z = null;
    for (const lv of [1, 2]) {
      const r = roomAt(x, y, lv); if (!r) continue;
      const b = baseAt(lv, x, y), rv = r.vaulted ? roofVault(x, y, b + 7) : null, c = r.vaulted ? (rv != null ? rv - 0.62 : b + 14) : b + Math.min(r.clg, 14); // a vault's ceiling is 0.62' under its roof
      z = z == null ? c : Math.max(z, c);
    }
    return z;
  };
  // outer roof surface where roof pieces overlap (valleys): the higher plane is the real roof, the lower one is buried in its attic
  const roofTop = (x, y, minZ) => { let b = null; for (const r of roofs) { if (r.id === "Garage" || r.type === "flat") continue; const z = roofZ(r, x, y); if (z == null || z < minZ) continue; if (b == null || z > b) b = z; } return b; };
  // Where an overhead run can actually go on the first floor: in the 2nd-floor joist bay where the 2nd floor is above,
  // otherwise just above a flat ceiling (attic), or up in the rafter bays over a vaulted ceiling. Never inside a room.
  const cavity1 = (x, y) => {
    const rz = roofTop(x, y, 8);
    if (underL2(x, y)) return ffl2At(x, y) - 0.7;
    const r = roomAt(x, y, 1);
    let z = r && !r.vaulted ? Math.min(r.clg, 14) + 0.45 : r ? (rz != null ? rz - 1.0 : 11.5) : 11.45; // covered patios have 11' T&G ceilings
    if (rz != null) z = Math.min(z, rz - 0.85);
    return Math.max(z, 8.5);
  };
  const cavity2 = (x, y) => ffl2At(x, y) - 0.55; // second-floor joist bay
  // is there real space for an overhead run here? (no: vaulted rooms, shallow attic at low eaves, open sky)
  const cavOK = (x, y) => {
    if (underL2(x, y)) return true;
    const r = roomAt(x, y, 1), rz = roofTop(x, y, 8);
    if (r && r.vaulted) return false;
    if (r) return rz == null || rz - 0.85 >= Math.min(r.clg, 14) + 0.3;
    return rz != null && rz - 0.85 > 9.5;
  };
  const routeOK = (A, B) => { const L = Math.hypot(B[0] - A[0], B[1] - A[1]), n = Math.max(1, Math.ceil(L / 0.75)); for (let i = 0; i <= n; i++) if (!cavOK(A[0] + (B[0] - A[0]) * i / n, A[1] + (B[1] - A[1]) * i / n)) return false; return true; };
  // second-floor attic: above that floor's ceilings, under the roof
  const attic2 = (x, y) => {
    const r = roomAt(x, y, 2), base = ffl2At(x, y), rz = roofTop(x, y, base + 7);
    let z = (r && !r.vaulted ? base + Math.min(r.clg, 14) : base + 10) + 0.45;
    if (rz != null) z = Math.min(z, rz - 0.85);
    return z;
  };
  // horizontal run A→B that follows the cavity: level pieces joined by vertical jogs at room boundaries
  const routeH = (A, B, cav) => {
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]), n = Math.max(1, Math.ceil(L / 0.5));
    const P2 = [], zs = [];
    for (let i = 0; i <= n; i++) { const t = i / n, x = A[0] + (B[0] - A[0]) * t, y = A[1] + (B[1] - A[1]) * t; P2.push([x, y]); zs.push(Math.round(cav(x, y) * 20) / 20); }
    // each 6" piece runs at the higher of its two ends, so a run never dips into a room before it jogs up
    const zseg = []; for (let i = 0; i < n; i++) zseg.push(Math.max(zs[i], zs[i + 1]));
    const pts = [[P2[0][0], P2[0][1], zseg[0]]];
    for (let i = 1; i < n; i++) if (Math.abs(zseg[i] - zseg[i - 1]) > 0.05) { pts.push([P2[i][0], P2[i][1], zseg[i - 1]]); pts.push([P2[i][0], P2[i][1], zseg[i]]); }
    pts.push([B[0], B[1], zseg[n - 1]]);
    return pts;
  };
  // nearest point (along the axes) that is not under the second floor — where a 1st-floor vent can go up
  const outOfL2 = (x, y) => {
    if (!underL2(x, y)) return [x, y];
    let best = null;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let d = 1; d < 70; d++) {
      const px = x + dx * d, py = y + dy * d;
      if (!underL2(px, py)) { if (!best || d < best[0]) best = [d, px + dx * 2.8, py + dy * 2.8]; break; } // clear of the 2nd-floor eave
    }
    return best ? [best[1], best[2]] : [x, y];
  };
  const vaultAt = (x, y, base) => { const z = roofVault(x, y, base + 7); return z == null ? null : z - 0.62; };
  const ROUTE = { cavity1, cavity2, attic2, cavOK, routeOK, routeH, outOfL2, vaultAt, underL2, roofTop };
  // context for the installed-product details (interior.js)
  const C = { model, M, G, Q, pick, addMesh, roomAt, ffl2At, baseAt, wallBase, VEN_SIDING, VEN_STONE };
  const Qy = makeQueries(C); C.Qy = Qy; C.FFL2 = FFL2;
  // the finished floor as BUILT at a plan point (trim sits on it): each room's floor is laid at its centroid's level
  // (a raised L2 zone that only clips a room's edge does not raise that edge), the media-room step-up adds 6", and the
  // stairwell / open-to-below has no floor at all (null). C.l2Holes is filled in by the floors pass below.
  { const fl = new Map(); const rmBase = (r) => { if (!fl.has(r)) { const n = r.poly.length; fl.set(r, baseAt(r.lvl, r.poly.reduce((a, p) => a + p[0], 0) / n, r.poly.reduce((a, p) => a + p[1], 0) / n)); } return fl.get(r); };
    C.floorAt = (lvl, x, y) => {
      if (lvl === 1) return 0;
      if ((C.l2Holes || []).some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1)) return null;
      const r = roomAt(x, y, lvl), b = r ? rmBase(r) : ffl2At(x, y);
      return b + (x > -44.72 && x < -30.08 && y > 8.5 && y < 15.45 ? 0.5 : 0); // media room 6" step-up (sheet 4)
    }; }
  const doors = []; // H.doors: swing / slide leaves pivoted at the hinge (main.js animates set(t))
  const trimB = { trim: new Buf(), ret: new Buf(), stool: new Buf() };

  mark("roofHelpers");
  /* ---- walls ---- */
  const B = { stone: new Buf(), siding: new Buf(), dry: new Buf(), wrap: new Buf(), batt: new Buf(), cap: new Buf(), castS: new Buf() };
  const B2 = { stone: new Buf(), siding: new Buf() };
  const walls = model.walls;
  const wallTop = (w, x, y) => {
    const base = wallBase(w);
    const plate = (w.lvl === 1 ? 0 : ffl2At(w.r[0], w.r[1])) + w.h;
    if (!w.ext) { const rr = roofAtVis(x, y, base + 6); return rr != null ? Math.min(plate, rr - 0.62) : plate; } // interior walls stop under the roof deck (roofs buried in a valley don't count)
    if (w.lvl === 1) {
      const nx = w.n ? w.n[0] : 0, ny = w.n ? w.n[1] : 0;
      if (underL2(x - nx * 0.7, y - ny * 0.7)) return ffl2At(x - nx * 0.7, y - ny * 0.7) + 0.05;
    }
    const rp = roofPick(x, y, base + 7);
    if (rp == null) return plate;
    let r = roofZ(rp, x, y);
    // the stone/siding face stands proud of the framing and the roof keeps falling past it: keep the cladding top
    // (and its cap) under the roof there too, on the same roof piece
    if (w.n) {
      const ven = (w.mat === "siding" ? VEN_SIDING : VEN_STONE) + 0.03;
      const zo = roofZ(rp, x + w.n[0] * ven, y + w.n[1] * ven);
      if (zo != null) r = Math.min(r, zo);
    }
    return Math.min(Math.max(r - 0.12, base + 7.5), base + 32);
  };
  const studInst = []; const plateInst = []; const headerInst = [];
  const openingsByHost = new Map();
  for (const o of model.openings) { if (o.host >= 0) { if (!openingsByHost.has(o.host)) openingsByHost.set(o.host, []); openingsByHost.get(o.host).push(o); } }
  const isInOpening = (lvl, x, y) => model.openings.some((o) => o.lvl === lvl && Math.abs((x - o.c[0]) * o.u[0] + (y - o.c[1]) * o.u[1]) < o.w / 2 && Math.abs(-(x - o.c[0]) * o.u[1] + (y - o.c[1]) * o.u[0]) < 0.6);

  const extWalls = walls.filter((w) => w.ext && !w.post);
  // an exterior wall end meets a perpendicular exterior wall at an OUTSIDE corner only when that wall faces the way the
  // end points (its outward normal along d); at inside corners and T-junctions the end is not extended, so the
  // cladding never runs past the corner into a room
  const touchesPerp = (w, ex, ey, d) => extWalls.some((v) => {
    if (v === w || v.lvl !== w.lvl) return false;
    if (d && v.n && v.n[0] * d[0] + v.n[1] * d[1] < 0.5) return false;
    const [vx, vy, vux, vuy, vL, vT] = v.r;
    if (Math.abs(vux * w.r[2] + vuy * w.r[3]) > 0.3) return false;
    const al = Math.abs((ex - vx) * vux + (ey - vy) * vuy) - vL / 2, ac = Math.abs(-(ex - vx) * vuy + (ey - vy) * vux) - vT / 2;
    return Math.hypot(Math.max(al, 0), Math.max(ac, 0)) < w.r[5] / 2 + 0.2;
  });
  const abutsWall = (w, x, y) => walls.some((v) => {
    if (v === w || v.lvl !== w.lvl) return false;
    const [vx, vy, vux, vuy, vL, vT] = v.r;
    return Math.abs((x - vx) * vux + (y - vy) * vuy) <= vL / 2 + 0.02 && Math.abs(-(x - vx) * vuy + (y - vy) * vux) <= vT / 2 + 0.02;
  });
  const OUTDOOR = /patio|porch|carport|balcony|terrace|deck/i;
  for (const w of walls) { // exterior walls with no room on their inside (patio piers): w._outIn
    if (!w.ext || w.post || !w.n || w.stoneInner) continue;
    const [cx, cy, ux, uy, L, T] = w.r; let out = true;
    for (const f of [0.25, 0.5, 0.75]) for (const dd of [0.8, 1.6, 2.4]) {
      const qx = cx + ux * (f - 0.5) * L - w.n[0] * (T / 2 + dd), qy = cy + uy * (f - 0.5) * L - w.n[1] * (T / 2 + dd), r = roomAt(qx, qy, w.lvl);
      if ((r && !OUTDOOR.test(r.name || "")) || (w.lvl === 1 && underL2(qx, qy))) out = false;
    }
    w._outIn = out;
  }
  for (const w of walls) {
    const [cx, cy, ux, uy, L, T] = w.r;
    const base = wallBase(w);
    if (w.post) { // patio posts / columns
      // up to the lowest roof over any corner of the column (a sloped roof falls across a 17" wrap)
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => roofAt(cx + (a * L / 2) * ux - (b * T / 2) * uy, cy + (a * L / 2) * uy + (b * T / 2) * ux, base + 7)).filter((z) => z != null);
      let top = Math.max(base + 11, (corners.length ? Math.min(...corners) : base + 11.3) - 0.35);
      if (w.lvl === 1 && (underL2(cx, cy) || roomAt(cx, cy, 2))) top = Math.min(top, ffl2At(cx, cy) - 0.05); // a column under the second floor stops at its floor, never up through an L2 room
      // each face: stone outdoors (patio columns) or where it continues a stone-faced wall; a jamb stub whose face looks
      // into a room is finished in drywall like the wall it belongs to (sheet 3: STONE only where called out)
      const faceBuf = (nx, ny, d) => {
        const fx = cx + nx * d, fy = cy + ny * d;
        const stoneNext = walls.some((v) => v !== w && !v.post && v.lvl === w.lvl && (v.stoneFace || v.stoneInner) && Math.hypot(Math.max(0, Math.abs((fx - v.r[0]) * v.r[2] + (fy - v.r[1]) * v.r[3]) - v.r[4] / 2), Math.max(0, Math.abs(-(fx - v.r[0]) * v.r[3] + (fy - v.r[1]) * v.r[2]) - v.r[5] / 2)) < 0.6 && (v.stoneFace ? v.stoneFace[0] * nx + v.stoneFace[1] * ny > 0.5 : v.n && -(v.n[0] * nx + v.n[1] * ny) > 0.5));
        if (stoneNext) return B.stone;
        const rr = roomAt(fx + nx * 0.45, fy + ny * 0.45, w.lvl);
        return rr && !OUTDOOR.test(rr.name || "") && !(w.lvl === 1 && Math.max(L, T) > 0.9) ? B.dry : B.stone;
      };
      const fb = [faceBuf(-uy, ux, T / 2), faceBuf(uy, -ux, T / 2), faceBuf(-ux, -uy, L / 2), faceBuf(ux, uy, L / 2)];
      boxFaces(null, fb[0], fb[1], B.cap, cx, cy, [ux, uy], L, T, base, top, [-uy, ux], false);
      boxFaces(null, fb[2], fb[3], null, cx, cy, [-uy, ux], T, L, base, top, [-ux, -uy]);
      if (fb.every((b) => b === B.stone)) { // free-standing stone column (patio): plinth and cap; jamb stubs that meet drywall get none
        // cast-stone plinth at the foot (water table, 1" proud, eased top) and a cast-stone cap under the beam
        for (const [z0, z1, pr] of [[base, base + 0.75, 1 / 12], [base + 0.75, base + 0.83, 0.5 / 12], [top - 0.42, top - 0.06, 1 / 12], [top - 0.5, top - 0.42, 0.5 / 12]])
          boxFaces(B.castS, B.castS, B.castS, B.castS, cx, cy, [ux, uy], L + 2 * pr, T + 2 * pr, z0, z1, null, true, B.castS);
      }
      Q.stoneSF += 2 * (L + T) * (top - base);
      continue;
    }
    if (w.ext) Q.extWallLF += L; else Q.intWallLF += L / (w.lvl === 2 ? 1 : 1);
    // sample the top profile along the wall
    const n = [-uy, ux]; let s = w.n ? Math.sign(n[0] * w.n[0] + n[1] * w.n[1]) || 1 : 1;
    const no = [n[0] * s, n[1] * s];
    const steps = Math.max(1, Math.ceil(L / 1.0));
    const a0 = [cx - (ux * L) / 2, cy - (uy * L) / 2];
    const ts = [];
    for (let i = 0; i <= steps; i++) ts.push((i / steps) * L);
    for (const rf of roofs) {
      if (rf.id === "Garage" || rf.type === "flat") continue;
      const xs = [rf.x0, rf.x1], ys = [rf.y0, rf.y1];
      if (rf.type === "gable") (rf.axis === "x" ? ys : xs).push(rf.ridge);
      for (const c of xs) if (Math.abs(ux) > 1e-6) { const t = (c - a0[0]) / ux; if (t > 0.05 && t < L - 0.05) ts.push(t - 0.02, t + 0.02); }
      for (const c of ys) if (Math.abs(uy) > 1e-6) { const t = (c - a0[1]) / uy; if (t > 0.05 && t < L - 0.05) ts.push(t - 0.02, t + 0.02); }
    }
    ts.sort((p, q) => p - q);
    const prof = [];
    for (const t of ts) {
      if (prof.length && t - prof[prof.length - 1][0] < 0.01) continue;
      const x = a0[0] + ux * t, y = a0[1] + uy * t;
      prof.push([t, wallTop(w, x + no[0] * T / 2, y + no[1] * T / 2)]);
    }
    const topAt = (t) => { // wall top at distance t along the wall (linear between samples)
      let i = 0; while (i < prof.length - 2 && prof[i + 1][0] < t) i++;
      const [t0, z0] = prof[i], [t1, z1] = prof[i + 1] || prof[i];
      return t1 > t0 ? z0 + ((z1 - z0) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)))) : z0;
    };
    const sA = a0[0] * ux + a0[1] * uy;
    const facePts = (k) => prof.map(([t, z]) => [a0[0] + ux * t + (no[0] * T) / 2 * k, a0[1] + uy * t + (no[1] * T) / 2 * k, z]);
    const outer0 = facePts(1);
    let inner = facePts(-1);
    if (!w.ext && w.lvl === 1) {
      const faceTop = (px, py, nx, ny, z) => {
        const r = roofAt(px, py, base + 6), qx = px + nx * 0.45, qy = py + ny * 0.45;
        return r != null && !underL2(qx, qy) && roomAt(qx, qy, 1)?.vaulted ? Math.max(z, r - 0.62) : z;
      };
      for (const p of outer0) p[2] = faceTop(p[0], p[1], no[0], no[1], p[2]);
      inner = inner.map(([px, py]) => { const z0 = wallTop(w, px, py); return [px, py, faceTop(px, py, -no[0], -no[1], z0)]; });
    }
    // cladding face: offset outward by the veneer, and run past the end at outside corners to close them
    let outer = outer0;
    if (w.ext) {
      const ven = w.mat === "siding" ? VEN_SIDING : VEN_STONE;
      const e0 = touchesPerp(w, a0[0], a0[1], [-ux, -uy]) ? ven : 0, e1 = touchesPerp(w, a0[0] + ux * L, a0[1] + uy * L, [ux, uy]) ? ven : 0;
      outer = outer0.map((p, i) => [p[0] + no[0] * ven - (i === 0 ? ux * e0 : 0) + (i === outer0.length - 1 ? ux * e1 : 0), p[1] + no[1] * ven - (i === 0 ? uy * e0 : 0) + (i === outer0.length - 1 ? uy * e1 : 0), p[2]]);
      const fx = no[0] * T / 2, fy = no[1] * T / 2, last = outer.length - 1;
      if (e0) outer[0][2] = Math.min(outer[0][2], wallTop(w, a0[0] - ux * e0 + fx, a0[1] - uy * e0 + fy));
      if (e1) outer[last][2] = Math.min(outer[last][2], wallTop(w, a0[0] + ux * (L + e1) + fx, a0[1] + uy * (L + e1) + fy));
    }
    const strip = (buf, pts, nrm, zb = base, off = [0, 0]) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i], p1 = pts[i + 1];
        const t0 = sA + prof[i][0], t1 = sA + prof[i + 1][0];
        buf.quad(P(p0[0] + off[0], p0[1] + off[1], zb), P(p1[0] + off[0], p1[1] + off[1], zb), P(p1[0] + off[0], p1[1] + off[1], p1[2]), P(p0[0] + off[0], p0[1] + off[1], p0[2]), [t0, zb], [t1, zb], [t1, p1[2]], [t0, p0[2]], nrm);
      }
    };
    const nOut = V3(no[0], 0, no[1]), nIn = V3(-no[0], 0, -no[1]);
    if (w.ext) {
      const buf = w.mat === "siding" ? B.siding : B.stone;
      const before = buf.area; strip(buf, outer, nOut); const sf = buf.area - before;
      if (w.lvl === 2) { // an upper wall standing on a lower roof: run its cladding down behind that roof (no open slot
        // under the floor framing where the roof meets the wall); never where a first-floor wall carries it
        for (let i = 0; i < outer.length - 1; i++) {
          const p0 = outer[i], p1 = outer[i + 1], mx = (p0[0] + p1[0]) / 2 + no[0] * 0.35, my = (p0[1] + p1[1]) / 2 + no[1] * 0.35;
          const rz = [p0, p1].map((p) => roofAt(p[0] + no[0] * 0.35, p[1] + no[1] * 0.35, base - 6));
          if (rz.some((z) => z == null || z > base + 0.3) || abutsWall({ lvl: 1 }, mx - no[0] * 0.6, my - no[1] * 0.6)) continue;
          const zb = Math.max(base - 3, Math.min(...rz) - 0.5); if (zb >= base - 0.02) continue;
          const t0 = sA + prof[i][0], t1 = sA + prof[i + 1][0];
          buf.quad(P(p0[0], p0[1], zb), P(p1[0], p1[1], zb), P(p1[0], p1[1], base), P(p0[0], p0[1], base), [t0, zb], [t1, zb], [t1, base], [t0, base], nOut);
        }
      }
      if (w.mat === "siding") Q.sidingSF += sf; else Q.stoneSF += sf;
      strip(B.wrap, outer0, nOut, base, [no[0] * 0.02, no[1] * 0.02]);
      strip(B.batt, inner, nOut, base, [no[0] * 0.25, no[1] * 0.25]);
      Q.battSF += sf;
      // inner face only up to the room ceiling
      const rmIn = roomAt(cx - no[0], cy - no[1], w.lvl);
      const ih = rmIn && rmIn.vaulted ? 99 : clgAt(cx - no[0], cy - no[1], w.lvl); // under a vault the inside face runs up to the roof
      // accent stone on the inside face (sheet 3 'STONE WALL'); a wall whose inside is open air (covered patio, its
      // piers and header) is clad on both faces, never drywall
      const ib = w._outIn ? buf : w.stoneInner ? B.stone : B.dry, b0 = B.stone.area;
      strip(ib, inner.map((p) => [p[0], p[1], Math.min(p[2], base + ih)]), nIn);
      if (w.stoneInner) Q.intStoneSF = (Q.intStoneSF || 0) + (B.stone.area - b0);
      Q.drywallSF += L * ih;
    } else if (w.stoneFace) { // interior stone wall called out on sheet 3
      const outerIsStone = w.stoneBoth || w.stoneFace[0] * no[0] + w.stoneFace[1] * no[1] > 0;
      const before = B.stone.area;
      strip(outerIsStone ? B.stone : B.dry, outer, nOut); strip(outerIsStone && !w.stoneBoth ? B.dry : B.stone, inner, nIn);
      Q.intStoneSF = (Q.intStoneSF || 0) + (B.stone.area - before);
      Q.drywallSF += L * w.h;
    } else {
      strip(B.dry, outer, nOut); strip(B.dry, inner, nIn);
      Q.drywallSF += 2 * L * (w.h);
    }
    // an interior wall that rises above a lower roof on one side is exterior wall up there: clad that face in stone
    if (!w.ext && w.lvl === 1) {
      const n = [-uy, ux], off = T / 2 + 0.45;
      for (let i = 0; i < prof.length - 1; i++) {
        const t0 = prof[i][0], t1 = prof[i + 1][0], tm = (t0 + t1) / 2, mx = a0[0] + ux * tm, my = a0[1] + uy * tm;
        const rA = roofAt(mx + n[0] * off, my + n[1] * off, base + 6), rB = roofAt(mx - n[0] * off, my - n[1] * off, base + 6);
        if (rA == null || rB == null || Math.abs(rA - rB) < 1.0 || underL2(mx + n[0] * off, my + n[1] * off) || underL2(mx - n[0] * off, my - n[1] * off)) continue;
        if (roomAt(mx + n[0] * off, my + n[1] * off, 2) || roomAt(mx - n[0] * off, my - n[1] * off, 2)) continue; // second floor above: its own walls are the exterior there
        const sg = rA < rB ? 1 : -1, lo = Math.min(rA, rB), d = T / 2 + VEN_STONE;
        if (roomAt(mx + n[0] * sg * off, my + n[1] * sg * off, 1)?.vaulted) continue; // that side is a vaulted room open to its roof: the face is inside
        const z0 = lo - 0.35, za = prof[i][1], zb = prof[i + 1][1]; if (Math.min(za, zb) <= z0) continue;
        const p0 = [a0[0] + ux * t0 + n[0] * sg * d, a0[1] + uy * t0 + n[1] * sg * d], p1 = [a0[0] + ux * t1 + n[0] * sg * d, a0[1] + uy * t1 + n[1] * sg * d];
        B.stone.quad(P(p0[0], p0[1], z0), P(p1[0], p1[1], z0), P(p1[0], p1[1], zb), P(p0[0], p0[1], za), [sA + t0, z0], [sA + t1, z0], [sA + t1, zb], [sA + t0, za], V3(n[0] * sg, 0, n[1] * sg));
        Q.stoneSF += (t1 - t0) * ((za + zb) / 2 - z0);
      }
    }
    // caps
    // where the wall top drops sharply (an exterior wall passing out from under a gable end to a lower roof) the "cap"
    // is a vertical face standing in the gable plane: clad it like that gable end (sheet 6), not white trim
    const stepClad = (x, y) => {
      for (const rf of roofs) if (rf.type === "gable" && !rf.ends) {
        const ax = rf.axis === "x", c = ax ? x : y, lo = ax ? rf.x0 : rf.y0, hi = ax ? rf.x1 : rf.y1, s = ax ? y : x, s0 = ax ? rf.y0 : rf.x0, s1 = ax ? rf.y1 : rf.x1;
        if ((Math.abs(c - lo) < 0.7 || Math.abs(c - hi) < 0.7) && s > s0 && s < s1) return ((GCLAD[rf.id] || (rf.zr > 24 ? "siding" : "stone")) === "siding" ? B.siding : B.stone);
      }
      return w.mat === "siding" ? B.siding : B.stone;
    };
    for (let i = 0; i < outer.length - 1; i++) {
      const p0 = outer[i], p1 = outer[i + 1], q1 = inner[i + 1], q0 = inner[i];
      if (w.ext && Math.abs(p1[2] - p0[2]) > 1.0 && Math.abs(p1[2] - p0[2]) > 4 * Math.hypot(p1[0] - p0[0], p1[1] - p0[1])) {
        stepClad((p0[0] + q1[0]) / 2, (p0[1] + q1[1]) / 2).quad(P(p0[0], p0[1], p0[2]), P(p1[0], p1[1], p1[2]), P(q1[0], q1[1], q1[2]), P(q0[0], q0[1], q0[2]), [0, p0[2]], [0, p1[2]], [T, q1[2]], [T, q0[2]], V3(ux, 0, uy).multiplyScalar(p1[2] < p0[2] ? 1 : -1));
        continue;
      }
      (w.ext ? (w.mat === "siding" ? B.siding : B.stone) : B.cap).quad( // an exterior wall top that shows (a ledge proud of the wall above) is its cladding, not white trim
        P(p0[0], p0[1], p0[2]), P(p1[0], p1[1], p1[2]), P(q1[0], q1[1], q1[2]), P(q0[0], q0[1], q0[2]), [p0[0], p0[1]], [p1[0], p1[1]], [q1[0], q1[1]], [q0[0], q0[1]], V3(0, 1, 0));
    }
    const endBuf = w.ext ? (w.mat === "siding" ? B.siding : B.stone) : B.cap; // an exposed exterior wall end is a cladding return, not trim
    for (const [pt, qt] of [[outer[0], inner[0]], [outer[outer.length - 1], inner[inner.length - 1]]]) {
      // an end that butts into another wall is buried (or flush with that wall's face): no return there, or it shows
      // as a strip of exterior cladding inside the room next door
      const sgE = pt === outer[0] ? -1 : 1;
      if (abutsWall(w, cx + ux * sgE * (L / 2 + 0.06), cy + uy * sgE * (L / 2 + 0.06))) continue;
      // an exterior wall that stops inside a room (its end faces that room) is finished there in drywall, not cladding
      const rEnd = w.ext ? roomAt(cx + ux * sgE * (L / 2 + 0.3), cy + uy * sgE * (L / 2 + 0.3), w.lvl) : null;
      const eb = rEnd && !OUTDOOR.test(rEnd.name || "") ? B.dry : endBuf;
      // an exterior wall end at a window / door / open bay is that opening's jamb: drywall return from the inside face to
      // the frame (or the wall centre at an unframed bay), cladding only outside it, so no stone or siding shows indoors
      if (w.ext && eb !== B.dry && !w._outIn) {
        const ex = cx + ux * sgE * (L / 2 + 0.3), ey = cy + uy * sgE * (L / 2 + 0.3);
        const op = model.openings.find((o) => o.lvl === w.lvl && Math.abs(o.u[0] * ux + o.u[1] * uy) > 0.9 && Math.abs((ex - o.c[0]) * o.u[0] + (ey - o.c[1]) * o.u[1]) < o.w / 2 + 0.05 && Math.abs(-(ex - o.c[0]) * o.u[1] + (ey - o.c[1]) * o.u[0]) < 1.0);
        if (op) {
          const off = (op.c[0] - cx) * no[0] + (op.c[1] - cy) * no[1]; // frame centre, outward from the wall centre
          const framed = !(op.kind === "open" || op.kind === "cased" || op.kind === "hidden");
          const ven = w.mat === "siding" ? VEN_SIDING : VEN_STONE, dIn = -T / 2, dOut = T / 2 + ven;
          const sp = Math.min(dOut - 0.02, Math.max(dIn, framed ? off - 0.11 : 0)), k = (sp - dIn) / (dOut - dIn);
          const mid = [qt[0] + (pt[0] - qt[0]) * k, qt[1] + (pt[1] - qt[1]) * k, qt[2] + (pt[2] - qt[2]) * k];
          const nE = V3(ux, 0, uy).multiplyScalar(pt === outer[0] ? -1 : 1);
          if (k > 0.01) B.dry.quad(P(mid[0], mid[1], base), P(qt[0], qt[1], base), P(qt[0], qt[1], qt[2]), P(mid[0], mid[1], mid[2]), [T * k, base], [0, base], [0, qt[2]], [T * k, mid[2]], nE);
          endBuf.quad(P(pt[0], pt[1], base), P(mid[0], mid[1], base), P(mid[0], mid[1], mid[2]), P(pt[0], pt[1], pt[2]), [0, base], [T * (1 - k), base], [T * (1 - k), mid[2]], [0, pt[2]], nE);
          continue;
        }
      }
      eb.quad(P(pt[0], pt[1], base), P(qt[0], qt[1], base), P(qt[0], qt[1], qt[2]), P(pt[0], pt[1], pt[2]), [0, base], [T, base], [T, qt[2]], [0, pt[2]], V3(ux, 0, uy).multiplyScalar(pt === outer[0] ? -1 : 1));
    }
    // framing: studs @ 16" o.c., plates
    const stT = w.ext ? 0.46 : 0.29;
    for (let t = 0.06; t <= L - 0.06 + 1e-6; t += 4 / 3) {
      const x = a0[0] + ux * t, y = a0[1] + uy * t;
      if (isInOpening(w.lvl, x, y)) continue;
      const top = Math.min(topAt(t - 0.07), topAt(t), topAt(t + 0.07)); // a stud stays under the lowest roof across its width
      studInst.push([x, y, base + 0.13, top - 0.38, ux, uy, stT]);
    }
    { const xs = a0[0] + ux * (L - 0.06), ys = a0[1] + uy * (L - 0.06); const top = prof[prof.length - 1][1]; studInst.push([xs, ys, base + 0.13, top - 0.38, ux, uy, stT]); }
    plateInst.push([cx, cy, base + 0.065, L, ux, uy, stT, 0.125]);
    const avgTop = prof.reduce((a, p) => a + p[1], 0) / prof.length;
    plateInst.push([cx, cy, Math.min(...prof.map((p) => p[1])) - 0.19, L, ux, uy, stT, 0.25]);
    Q.plateLF += 3 * L;
    void avgTop;
  }

  mark("walls");
  /* ---- openings: headers, sills, windows, doors ---- */
  const winGroup = new THREE.Group(); G.openings.add(winGroup);
  const frameBuf = new Buf(), glassBuf = new Buf(), frostBuf = new Buf(), garAluBuf = new Buf(), garJointBuf = new Buf(), galvBuf = new Buf(), openerBuf = new Buf(), fgBuf = new Buf(), hingeBuf = new Buf();
  const doorBufs = { wood: new Buf(), paint: new Buf() };
  const opInfo = [];
  const frameBox = (buf, x, y, z0, z1, u, len, depth) => boxFaces(buf, buf, buf, buf, x, y, u, len, depth, z0, z1, null);
  for (const [oi, o] of model.openings.entries()) {
    const w = o.host >= 0 ? walls[o.host] : null;
    const lvl = o.lvl, base = o.host >= 0 ? wallBase(walls[o.host]) : baseAt(lvl, o.c[0], o.c[1]);
    const ext = o.ext;
    // no host wall: borrow geometry from the opening and cladding/facing from the nearest wall in line with it
    const inLine = w ? null : walls.filter((q) => q.lvl === lvl && q.ext && !q.post && Math.abs(q.r[2] * o.u[0] + q.r[3] * o.u[1]) > 0.9 && Math.abs(-(o.c[0] - q.r[0]) * q.r[3] + (o.c[1] - q.r[1]) * q.r[2]) < 0.6 && Math.abs((o.c[0] - q.r[0]) * q.r[2] + (o.c[1] - q.r[1]) * q.r[3]) < q.r[4] / 2 + o.w / 2 + 2) // in line AND next to it (a wall far along the same line faces some other room)
      .sort((a, b) => Math.abs((o.c[0] - a.r[0]) * a.r[2] + (o.c[1] - a.r[1]) * a.r[3]) - Math.abs((o.c[0] - b.r[0]) * b.r[2] + (o.c[1] - b.r[1]) * b.r[3]))[0];
    const host0 = w || { lvl, ext, h: inLine ? inLine.h : lvl === 1 ? 12 : 10, mat: inLine ? inLine.mat : "stone", n: inLine ? inLine.n : null, r: [o.c[0], o.c[1], o.u[0], o.u[1], o.w, o.t || 0.5] };
    let host = ext && !host0.ext ? { ...host0, ext: true, mat: "stone" } : host0;
    if (ext && !host.n) {
      const nr = [-o.u[1], o.u[0]], side = (sg) => [o.c[0] + nr[0] * sg * 1.5, o.c[1] + nr[1] * sg * 1.5];
      const inside = (sg) => { const r = roomAt(...side(sg), lvl); return !!(r && r.name && !/patio|porch|carport|balcony|terrace|deck/i.test(r.name)); };
      const iA = inside(1), iB = inside(-1);
      let sg = iA !== iB ? (iA ? -1 : 1) : 0;
      if (!sg) { const zA = roofTop(...side(1.4), base + 7) ?? 1e9, zB = roofTop(...side(-1.4), base + 7) ?? 1e9; sg = zA <= zB ? 1 : -1; }
      host = { ...host, n: [nr[0] * sg, nr[1] * sg] };
    }
    const u = o.u, T = Math.max(o.t, ext ? 0.5 : 0.38);
    const head0 = base + (o.head || 8), sill = base + (o.sill || 0), head = head0;
    // header infill: sample along the opening
    const steps = Math.max(1, Math.ceil(o.w / 1.0));
    const nrm = [-u[1], u[0]];
    let s = host.n ? Math.sign(nrm[0] * host.n[0] + nrm[1] * host.n[1]) || 1 : 1;
    const no = [nrm[0] * s, nrm[1] * s];
    const gableGlass = o.kind === "storefront" && ext && o.w > 10 && o.c[1] > 35 && Math.abs(o.c[0] - 19.6) < 2; // SF09 entry
    const sA0 = o.c[0] * u[0] + o.c[1] * u[1]; // along-wall texture origin
    for (let i = 0; i < steps; i++) {
      const t0 = -o.w / 2 + (i / steps) * o.w, t1 = -o.w / 2 + ((i + 1) / steps) * o.w, tm = (t0 + t1) / 2;
      const x = o.c[0] + u[0] * tm, y = o.c[1] + u[1] * tm;
      if (gableGlass) {
        const topG = wallTop(host, x + no[0] * T / 2, y + no[1] * T / 2) - 0.9;
        if (topG > head + 0.3) {
          const p0 = [o.c[0] + u[0] * t0, o.c[1] + u[1] * t0], p1 = [o.c[0] + u[0] * t1, o.c[1] + u[1] * t1];
          const z0a = wallTop(host, p0[0] + no[0] * T / 2, p0[1] + no[1] * T / 2) - 0.9, z1a = wallTop(host, p1[0] + no[0] * T / 2, p1[1] + no[1] * T / 2) - 0.9;
          glassBuf.quad(P(...p0, head), P(...p1, head), P(...p1, z1a), P(...p0, z0a), [0, 0], [1, 0], [1, 1], [0, 1], V3(no[0], 0, no[1]));
          // sloped stone band between the glass and the roof (outer face at the veneer line, inner face drywall)
          const ven = host.mat === "siding" ? VEN_SIDING : VEN_STONE;
          const vo = [no[0] * (T / 2 + ven), no[1] * (T / 2 + ven)], vi = [-no[0] * T / 2, -no[1] * T / 2];
          const q = (off, buf, nn) => buf.quad(P(p0[0] + off[0], p0[1] + off[1], z0a), P(p1[0] + off[0], p1[1] + off[1], z1a), P(p1[0] + off[0], p1[1] + off[1], z1a + 0.9), P(p0[0] + off[0], p0[1] + off[1], z0a + 0.9), [t0, z0a], [t1, z1a], [t1, z1a + 0.9], [t0, z0a + 0.9], nn);
          q(vo, B.stone, V3(no[0], 0, no[1])); q(vi, B.dry, V3(-no[0], 0, -no[1]));
          B.cap.quad(P(p0[0] + vo[0], p0[1] + vo[1], z0a), P(p1[0] + vo[0], p1[1] + vo[1], z1a), P(p1[0] + vi[0], p1[1] + vi[1], z1a), P(p0[0] + vi[0], p0[1] + vi[1], z0a), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, -1, 0));
          Q.windowSF += (t1 - t0) * (topG - head);
        }
        continue;
      }
      const rIn = ext ? null : roofAt(x, y, base + 6);
      const top = ext ? wallTop(host, x + no[0] * T / 2, y + no[1] * T / 2) : Math.min(base + Math.min(host.h || 11, 14), rIn != null ? rIn - 0.62 : 1e9);
      const ven = ext ? (host.mat === "siding" ? VEN_SIDING : VEN_STONE) : 0, vx = x + no[0] * ven / 2, vy = y + no[1] * ven / 2;
      const trB = o.transom ? base + o.transom.head - o.transom.h : null; // wall band between the window head and its transom
      if (trB != null && trB > head0 + 0.05) boxFaces(null, ext ? (host.mat === "siding" ? B.siding : B.stone) : B.dry, host._outIn ? (host.mat === "siding" ? B.siding : B.stone) : host.stoneInner ? B.stone : B.dry, B.cap, vx, vy, u, t1 - t0, T + ven, head0, trB, host.n || [no[0], no[1]]);
      const hd = o.transom ? Math.max(head0, base + o.transom.head) : head0; // the infill starts above the transom
      if (top > hd + 0.05 && !(o.kind === "cased" && o.w > 9)) {
        const extBuf = ext ? (host.mat === "siding" ? B.siding : B.stone) : B.dry; const hostMat = host.mat === "siding" ? "siding" : "stone";
        if (ext) { // infill above the head follows the wall/roof line exactly (sloped under a gable), no stair steps
          const p0 = [o.c[0] + u[0] * t0, o.c[1] + u[1] * t0], p1 = [o.c[0] + u[0] * t1, o.c[1] + u[1] * t1];
          const za = Math.max(hd, wallTop(host, p0[0] + no[0] * T / 2, p0[1] + no[1] * T / 2)), zb = Math.max(hd, wallTop(host, p1[0] + no[0] * T / 2, p1[1] + no[1] * T / 2));
          const vo = [no[0] * (T / 2 + ven), no[1] * (T / 2 + ven)], vi = [-no[0] * T / 2, -no[1] * T / 2];
          const face = (off, buf, nn) => buf.quad(P(p0[0] + off[0], p0[1] + off[1], hd), P(p1[0] + off[0], p1[1] + off[1], hd), P(p1[0] + off[0], p1[1] + off[1], zb), P(p0[0] + off[0], p0[1] + off[1], za), [sA0 + t0, hd], [sA0 + t1, hd], [sA0 + t1, zb], [sA0 + t0, za], nn);
          face(vo, extBuf, V3(no[0], 0, no[1])); face(vi, host._outIn ? extBuf : host.stoneInner ? B.stone : B.dry, V3(-no[0], 0, -no[1]));
          B.cap.quad(P(p0[0] + vo[0], p0[1] + vo[1], hd), P(p1[0] + vo[0], p1[1] + vo[1], hd), P(p1[0] + vi[0], p1[1] + vi[1], hd), P(p0[0] + vi[0], p0[1] + vi[1], hd), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, -1, 0));
          B.cap.quad(P(p0[0] + vo[0], p0[1] + vo[1], za), P(p1[0] + vo[0], p1[1] + vo[1], zb), P(p1[0] + vi[0], p1[1] + vi[1], zb), P(p0[0] + vi[0], p0[1] + vi[1], za), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, 1, 0));
          if (hostMat === "siding") Q.sidingSF += (t1 - t0) * ((za + zb) / 2 - hd); else Q.stoneSF += (t1 - t0) * ((za + zb) / 2 - hd);
        } else { // interior: the infill top follows the roof/vault line across the piece too (no saw-tooth under a slope)
          const p0 = [o.c[0] + u[0] * t0, o.c[1] + u[1] * t0], p1 = [o.c[0] + u[0] * t1, o.c[1] + u[1] * t1];
          const topI = (q) => { const rr = roofAt(q[0], q[1], base + 6); return Math.max(hd, Math.min(base + Math.min(host.h || 11, 14), rr != null ? rr - 0.62 : 1e9)); };
          const za = topI(p0), zb = topI(p1), h2 = T / 2;
          const face = (sg, nn) => B.dry.quad(P(p0[0] + no[0] * h2 * sg, p0[1] + no[1] * h2 * sg, hd), P(p1[0] + no[0] * h2 * sg, p1[1] + no[1] * h2 * sg, hd), P(p1[0] + no[0] * h2 * sg, p1[1] + no[1] * h2 * sg, zb), P(p0[0] + no[0] * h2 * sg, p0[1] + no[1] * h2 * sg, za), [sA0 + t0, hd], [sA0 + t1, hd], [sA0 + t1, zb], [sA0 + t0, za], nn);
          face(1, V3(no[0], 0, no[1])); face(-1, V3(-no[0], 0, -no[1]));
          B.cap.quad(P(p0[0] + no[0] * h2, p0[1] + no[1] * h2, hd), P(p1[0] + no[0] * h2, p1[1] + no[1] * h2, hd), P(p1[0] - no[0] * h2, p1[1] - no[1] * h2, hd), P(p0[0] - no[0] * h2, p0[1] - no[1] * h2, hd), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, -1, 0));
          B.cap.quad(P(p0[0] + no[0] * h2, p0[1] + no[1] * h2, za), P(p1[0] + no[0] * h2, p1[1] + no[1] * h2, zb), P(p1[0] - no[0] * h2, p1[1] - no[1] * h2, zb), P(p0[0] - no[0] * h2, p0[1] - no[1] * h2, za), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, 1, 0));
        }
      }
      if (sill > base + 0.05) {
        const extBuf = ext ? (host.mat === "siding" ? B.siding : B.stone) : B.dry; const hostMat = host.mat === "siding" ? "siding" : "stone";
        boxFaces(null, extBuf, B.dry, B.cap, vx, vy, u, t1 - t0, T + ven, base, sill, host.n || [no[0], no[1]]);
        if (ext) { if (hostMat === "siding") Q.sidingSF += (t1 - t0) * (sill - base); else Q.stoneSF += (t1 - t0) * (sill - base); }
      }
    }
    // framing header
    const framed = !(o.kind === "open" || (o.kind === "cased" && o.w > 9));
    if (framed) {
      const sd = ext ? 0.46 : 0.29;
      headerInst.push([o.c[0], o.c[1], (o.transom ? Math.max(head, base + o.transom.head) : head) + 0.45, o.w + 0.5, u[0], u[1], sd, 0.9]);
      Q.headers++;
      for (const sg of [-1, 1]) {
        const jx = o.c[0] + u[0] * sg * (o.w / 2 + 0.0625), jy = o.c[1] + u[1] * sg * (o.w / 2 + 0.0625);
        const kx = o.c[0] + u[0] * sg * (o.w / 2 + 0.1875), ky = o.c[1] + u[1] * sg * (o.w / 2 + 0.1875);
        studInst.push([jx, jy, base + 0.13, head, u[0], u[1], sd]); // jack (trimmer) under the header
        studInst.push([kx, ky, base + 0.13, wallTop(host, kx + no[0] * T / 2, ky + no[1] * T / 2) - 0.38, u[0], u[1], sd]); // king
      }
      for (let t = -o.w / 2 + 0.67; t < o.w / 2 - 0.3; t += 4 / 3) { // cripples above the header, and below a window sill
        const x = o.c[0] + u[0] * t, y = o.c[1] + u[1] * t, top = wallTop(host, x + no[0] * T / 2, y + no[1] * T / 2) - 0.38;
        if (top - (head + 0.9) > 0.25) studInst.push([x, y, head + 0.9, top, u[0], u[1], sd]);
        if (sill > base + 0.5) studInst.push([x, y, base + 0.13, sill - 0.125, u[0], u[1], sd]);
      }
      if (sill > base + 0.5) plateInst.push([o.c[0], o.c[1], sill - 0.0625, o.w, u[0], u[1], sd, 0.125]); // rough sill
    }
    // fill
    const cx = o.c[0], cy = o.c[1];
      const glassAt = (gx, gy, gu, glen, gz0, gz1, buf) => { const p0 = [gx - gu[0] * glen / 2, gy - gu[1] * glen / 2], p1 = [gx + gu[0] * glen / 2, gy + gu[1] * glen / 2]; buf.quad(P(...p0, gz0), P(...p1, gz0), P(...p1, gz1), P(...p0, gz1), [0, 0], [1, 0], [1, 1], [0, 1], V3(no[0], 0, no[1])); };
    if (o.kind === "window" || o.kind === "storefront") {
      const panes = Math.max(1, o.panes || 1);
      const fw = 0.17, d = 0.22; // 2" frame
      const z0 = sill, z1 = head;
      // perimeter frame
      frameBox(frameBuf, cx, cy, z0, z0 + fw, u, o.w, d); frameBox(frameBuf, cx, cy, z1 - fw, z1, u, o.w, d);
      // mullion lines: equal bays, or the bay widths as dimensioned (SF09: 2'-6" / 3'-0" / 3'-0" / 2'-6", sheet 5)
      const bw = o.bays && o.bays.length === panes ? o.bays : null, bsum = bw ? bw.reduce((a, b) => a + b, 0) : 1;
      const edgeT = (k) => { if (!bw) return -o.w / 2 + (k / panes) * o.w; let a = 0; for (let j = 0; j < k; j++) a += bw[j]; return -o.w / 2 + (a / bsum) * o.w; };
      for (let k = 0; k <= panes; k++) { if (o.doorPair != null && k === o.doorPair + 1) continue; const t = edgeT(k); frameBox(frameBuf, cx + u[0] * t, cy + u[1] * t, z0, z1, u, k === 0 || k === panes ? fw : fw * 0.9, d); }
      // divided lites / transom bars
      const H = z1 - z0;
      // divided-lite windows on the elevations (sheets 5-6) are stacked lites, horizontal muntins only: two rows on the
      // 4' units, three rows on the 6'-7' units and taller
      const sdlRows = H > 5 ? 3 : 2;
      const bars = o.kind === "storefront" ? (o.lites ? Array.from({ length: o.lites - 1 }, (_, k) => (k + 1) / o.lites) : H > 9 ? [0.36, 0.7] : [0.42]) : (o.sdl ? Array.from({ length: sdlRows - 1 }, (_, k) => (k + 1) / sdlRows) : []);
      for (const b of bars) frameBox(frameBuf, cx, cy, z0 + H * b - 0.06, z0 + H * b + 0.06, u, o.w, d * 0.8);
      // operable casement sashes read as a second, slimmer frame inside the unit with a crank on the sill (sheet 1 window schedule)
      if (o.kind === "window") for (let k = 0; k < panes; k++) {
        if ((o.ops ? o.ops[k] : o.op) !== "csmt") continue;
        const pw = o.w / panes, t = -o.w / 2 + (k + 0.5) * pw, sx = cx + u[0] * t, sy = cy + u[1] * t, sf = 0.1, dd = d * 1.15, iw = pw - 2 * fw;
        frameBox(frameBuf, sx, sy, z0 + fw, z0 + fw + sf, u, iw, dd); frameBox(frameBuf, sx, sy, z1 - fw - sf, z1 - fw, u, iw, dd);
        for (const e of [-1, 1]) frameBox(frameBuf, sx + u[0] * e * (iw / 2 - sf / 2), sy + u[1] * e * (iw / 2 - sf / 2), z0 + fw, z1 - fw, u, sf, dd);
        frameBox(frameBuf, sx - no[0] * 0.2, sy - no[1] * 0.2, z0 + fw, z0 + fw + 0.12, u, 0.3, 0.12); // crank operator, room side
      }
      if (o.kind === "storefront" && o.doorBay != null) { // one operable swing door in the storefront: pulls both faces
        const t = edgeT(o.doorBay + 1) - 0.45;
        for (const sg of [1, -1]) {
          frameBox(frameBuf, cx + u[0] * t + no[0] * sg * 0.2, cy + u[1] * t + no[1] * sg * 0.2, z0 + 2.6, z0 + 5.4, u, 0.08, 0.08);
          for (const zz of [z0 + 2.9, z0 + 5.1]) frameBox(frameBuf, cx + u[0] * t + no[0] * sg * 0.11, cy + u[1] * t + no[1] * sg * 0.11, zz - 0.04, zz + 0.04, u, 0.05, 0.22); // standoffs to the glass
        }
      }
      if (o.kind === "storefront" && o.doorPair != null) { // centred pair of swing doors (SF09: DOUBLE DOOR PANELS IN MIDDLE, sheets 3/5)
        const k0 = o.doorPair, tm = edgeT(k0 + 1), sf = 0.13, dd = d * 1.25;
        for (const k of [k0, k0 + 1]) { // each leaf: its own stile-and-rail frame inside the bay, set slightly proud of the storefront
          const ta = k === k0 ? edgeT(k) + fw / 2 : tm + 0.01, tb = k === k0 ? tm - 0.01 : edgeT(k + 1) - fw / 2, lw = tb - ta, tc = (ta + tb) / 2;
          const sx = cx + u[0] * tc, sy = cy + u[1] * tc;
          frameBox(frameBuf, sx, sy, z0 + fw, z0 + fw + 0.32, u, lw, dd); // bottom rail
          frameBox(frameBuf, sx, sy, z1 - fw - sf, z1 - fw, u, lw, dd); // top rail
          for (const e of [-1, 1]) frameBox(frameBuf, sx + u[0] * e * (lw / 2 - sf / 2), sy + u[1] * e * (lw / 2 - sf / 2), z0 + fw, z1 - fw, u, sf, dd);
        }
        frameBox(frameBuf, cx + u[0] * tm, cy + u[1] * tm, z0 + fw, z1 - fw, u, 0.05, dd * 1.1); // astragal at the meeting stiles
        for (const e of [-1, 1]) { // 4' ladder pulls on both faces, one per leaf next to the meeting stiles, with standoffs
          const t = tm + e * 0.42, px = cx + u[0] * t, py = cy + u[1] * t;
          for (const sg of [1, -1]) {
            frameBox(frameBuf, px + no[0] * sg * 0.24, py + no[1] * sg * 0.24, z0 + 2.4, z0 + 6.4, u, 0.07, 0.07);
            for (const zz of [z0 + 2.7, z0 + 6.1]) frameBox(frameBuf, px + no[0] * sg * 0.18, py + no[1] * sg * 0.18, zz - 0.04, zz + 0.04, u, 0.05, 0.13);
          }
        }
      }
      glassAt(cx, cy, u, o.w, z0, z1, glassBuf);
      if (o.transom) {
        const th = base + o.transom.head, tb = th - o.transom.h;
        frameBox(frameBuf, cx, cy, tb, tb + fw, u, o.w, d); frameBox(frameBuf, cx, cy, th - fw, th, u, o.w, d);
        for (let k = 0; k <= (o.transom.n || panes); k++) { const t = -o.w / 2 + (k / (o.transom.n || panes)) * o.w; frameBox(frameBuf, cx + u[0] * t, cy + u[1] * t, tb, th, u, fw, d); }
        glassAt(cx, cy, u, o.w, tb, th, glassBuf);
        Q.windowUnits += o.transom.n || panes; Q.windowSF += o.w * o.transom.h;
      }
      if (gableGlass) {
        for (let k = 0; k <= 4; k++) {
          const t = panes === 4 ? edgeT(k) : -o.w / 2 + (k / 4) * o.w, mx = cx + u[0] * t, my = cy + u[1] * t;
          const zt = wallTop(host, mx + no[0] * T / 2, my + no[1] * T / 2) - 0.9;
          if (zt > z1 + 0.2) frameBox(frameBuf, mx, my, z1, zt, u, 0.15, d);
        }
        frameBox(frameBuf, cx, cy, base + 12.9, base + 13.1, u, o.w, d);
        const g0 = -o.w / 2, g1 = o.w / 2, steps2 = 24;
        for (let k = 0; k < steps2; k++) { // sloped head bar following the gable (front + back faces)
          const ta = g0 + (k / steps2) * (g1 - g0), tb = g0 + ((k + 1) / steps2) * (g1 - g0);
          const xa = cx + u[0] * ta, ya = cy + u[1] * ta, xb = cx + u[0] * tb, yb = cy + u[1] * tb;
          const za = wallTop(host, xa + no[0] * T / 2, ya + no[1] * T / 2) - 0.9, zb = wallTop(host, xb + no[0] * T / 2, yb + no[1] * T / 2) - 0.9;
          for (const sg of [1, -1]) {
            const ox = no[0] * sg * d / 2, oy = no[1] * sg * d / 2;
            frameBuf.quad(P(xa + ox, ya + oy, za - 0.09), P(xb + ox, yb + oy, zb - 0.09), P(xb + ox, yb + oy, zb + 0.09), P(xa + ox, ya + oy, za + 0.09), [0, 0], [1, 0], [1, 1], [0, 1], V3(no[0] * sg, 0, no[1] * sg));
          }
        }
      }
      if (o.kind === "storefront") { Q.storefronts++; Q.storefrontSF += o.w * H; Q.storefrontLF += o.w; }
      else { Q.windows++; Q.windowUnits += panes; Q.windowSF += o.w * H; }
      opInfo.push({ c: o.c, lvl, z: (z0 + z1) / 2, info: o.kind === "storefront" ? `${o.tag ? o.tag + " · " : ""}Storefront${o.doorPair != null ? " with centred pair of swing doors" : o.doorBay != null ? " with swing door" : " / multi-slide"} · ${o.w.toFixed(1)}' × ${(o.head - (o.sill || 0)).toFixed(1)}' · black aluminum` : `${panes > 1 ? panes + "-unit mulled " : ""}${o.ops ? o.ops.map((q) => (q === "csmt" ? "CSMT" : "FG")).join(" / ") : o.op === "csmt" ? "casement" : "fixed"} window · ${(o.w / panes).toFixed(1)}' × ${(o.head - o.sill).toFixed(1)}' · head ${o.head.toFixed(1)}'${o.sdl ? " · divided lites" : ""}${o.transom ? " + transoms" : ""}` });
    } else if (o.kind === "door" || o.kind === "door2" || o.kind === "pivot2") {
      // each leaf is its own Object3D pivoted at its hinge (H.doors), closed at t = 0
      const leaves = o.kind === "door" ? 1 : 2, lw = o.w / leaves;
      const hinges = [];
      for (let k = 0; k < leaves; k++) {
        const hingeT = k === 0 ? -o.w / 2 : o.w / 2, dirU = k === 0 ? [u[0], u[1]] : [-u[0], -u[1]];
        hinges.push([[cx + u[0] * hingeT, cy + u[1] * hingeT], dirU, lw]);
      }
      let swing = ext ? [-no[0], -no[1]] : chooseSwing(C, Qy, o, hinges); // exterior doors swing in
      if (leaves === 1) { // hinge on the end whose open leaf clears the walls
        const blocked = (hp, sw) => [0.5, 0.9].some((f2) => Qy.inWall(hp[0] + sw[0] * lw * f2, hp[1] + sw[1] * lw * f2, lvl, 0.02));
        if (blocked(hinges[0][0], swing)) {
          const alt = [[cx + u[0] * o.w / 2, cy + u[1] * o.w / 2], [-u[0], -u[1]], lw];
          const sw2 = ext ? swing : chooseSwing(C, Qy, o, [alt]);
          if (!blocked(alt[0], sw2)) { hinges[0] = alt; swing = sw2; }
          else if (ext && !blocked(hinges[0][0], [no[0], no[1]])) swing = [no[0], no[1]]; // too tight inside: out-swing
        }
      }
      const glassLeaf = ext && o.glass !== false, wood = ext || o.kind === "pivot2";
      const info = `${o.tag ? o.tag + " · " : ""}${ext ? (glassLeaf ? "Exterior door · Weather Shield, black, clear glass (Selections p1, p25)" : "Storage closet / water heater door · 1¾\" flush smooth fiberglass, painted SW 7567 Natural Tan (Selections p1, p26)") : o.kind === "pivot2" ? "Double pivot door · wood" : "Interior door · 8'-0\" solid core, paint grade"}`;
      for (const [hp, dirU] of hinges) {
        doors.push(swingLeaf(C, { i: oi, o, hinge: hp, dirU, lw, base, T, swing, mat: ext && !glassLeaf ? M.doorTan : wood ? M.door : M.doorPaint, glass: glassLeaf, info, group: ext ? G.openings : G.doors, h: Math.min(head - base, 10) }));
      }
      if (ext) Q.extDoors += leaves; else Q.intDoors += 1;
      opInfo.push({ c: o.c, lvl, z: base + 4, info: `${o.tag ? o.tag + " · " : ""}${ext ? "Exterior" : "Interior"} ${o.kind === "pivot2" ? "double pivot " : leaves === 2 ? "double " : ""}door · ${o.w.toFixed(1)}' × 8'-0"` });
    } else if (o.kind === "pocket") { // slab parked inside the wall pocket, a sliver showing
      doors.push(slideLeaf(C, { i: oi, o, base, mat: M.doorPaint, info: `${o.tag || "D08"} · Pocket door · ${o.w.toFixed(1)}' × 8'-0"`, group: G.doors, h: Math.min(head - base, 10) }));
      Q.intDoors += 1;
      opInfo.push({ c: o.c, lvl, z: base + 4, info: `${o.tag || "D08"} · Pocket door · ${o.w.toFixed(1)}' × 8'-0"` });
    } else if (o.kind === "hidden") { // D18: door faced in vertical wood planks to read as wall
      const db = doorBufs.wood;
      boxFaces(db, db, db, db, cx, cy, u, o.w, 0.2, base, base + 8, null);
      Q.intDoors += 1;
      opInfo.push({ c: o.c, lvl, z: base + 4, info: `${o.tag || "D18"} · Hidden door in vertical wood plank wall (den → game room)` });
    } else if (o.kind === "cased") { Q.cased++; }
    if (o.kind !== "open" && o.host !== -2) trimOpening(C, o, { base, head, sill, no, T, ext }, trimB);
  }
  for (const w of model.garage.walls) void w;

  let garageTop = null, garageBay = null;
  mark("openings");
  /* ---- metal panel between stacked windows (front tower: METAL PANEL between the 1st- and 2nd-floor units, sheet 5) ---- */
  {
    const mp = new Buf();
    for (const o2 of model.openings) {
      if (o2.lvl !== 2 || !o2.ext || o2.kind !== "window") continue;
      const o1 = model.openings.find((q) => q.lvl === 1 && q.ext && q.kind === "window" && Math.hypot(q.c[0] - o2.c[0], q.c[1] - o2.c[1]) < 0.4 && Math.abs(q.w - o2.w) < 0.3);
      if (!o1 || o1.host < 0) continue;
      const w1 = walls[o1.host]; if (!w1.n) continue;
      const ven = w1.mat === "siding" ? VEN_SIDING : VEN_STONE, d = w1.r[5] / 2 + ven + 0.03;
      const z0 = o1.head, z1 = ffl2At(o2.c[0], o2.c[1]) + (o2.sill || 0);
      if (z1 - z0 < 0.5) continue;
      const u = o1.u, fx = o1.c[0] + w1.n[0] * d, fy = o1.c[1] + w1.n[1] * d;
      const a = [fx - u[0] * o1.w / 2, fy - u[1] * o1.w / 2], b = [fx + u[0] * o1.w / 2, fy + u[1] * o1.w / 2];
      mp.quad(P(a[0], a[1], z0), P(b[0], b[1], z0), P(b[0], b[1], z1), P(a[0], a[1], z1), [0, z0], [o1.w, z0], [o1.w, z1], [0, z1], V3(w1.n[0], 0, w1.n[1]));
    }
    addMesh(G.exterior, mp.geo(), M.metalPanel, "Metal panel between tower windows (sheet 5)");
  }

  /* ---- exterior light fixtures that show on the elevations: entry lanterns, eave floods, garage sconces ---- */
  const lanternDevs = G.exterior.userData.lanternDevs = new Set(); // devices drawn here as the finished fixture (buildElectrical keeps them x-ray only)
  {
    const kit = new XP.Kit();
    const nearestExt = (x, y, lvl) => {
      let best = null;
      for (const w of walls) {
        if (!w.ext || w.post || w.lvl !== lvl || !w.n) continue;
        const [cx, cy, ux, uy, L, T] = w.r;
        const al = (x - cx) * ux + (y - cy) * uy, ac = -(x - cx) * uy + (y - cy) * ux;
        if (Math.abs(al) > L / 2 + 1.5) continue;
        const ac2 = Math.max(-L / 2 + 0.45, Math.min(L / 2 - 0.45, al)); // a fixture just past a wall end (a corner) mounts at that end
        const d = Math.hypot(Math.abs(ac), al - ac2); if (!best || d < best.d) best = { d, w, px: cx + ux * ac2, py: cy + uy * ac2 };
      }
      return best;
    };
    // installed products (js/extprod.js): entry / porch wall lanterns, eave double floods, garage up/down sconces
    const MT = XP.prodMats(M), PARTS = { ext_light: XP.lanternParts(MT), flood: XP.floodParts(MT), sconce: XP.sconceParts(MT) };
    const lantern = (x, y, z, n, kind) => kit.putAll(PARTS[kind], x, y, z, n);
    for (const L of model.electrical) for (const d of L.devices || []) {
      if (L.garage || (d.t !== "ext_light" && d.t !== "flood")) continue;
      let hit = nearestExt(d.x, d.y, L.lvl);
      if ((!hit || hit.d > (d.t === "flood" ? 4 : 2.5)) && d.t === "flood") { // a flood on a patio column: mount on its face toward the light
        const po = walls.filter((w) => w.post && w.lvl === L.lvl).map((w) => [Math.hypot(d.x - w.r[0], d.y - w.r[1]), w]).sort((p, q) => p[0] - q[0])[0];
        if (po && po[0] < 3) {
          const w = po[1], [cx, cy, ux, uy, PL, PT] = w.r, al = (d.x - cx) * ux + (d.y - cy) * uy, ac = -(d.x - cx) * uy + (d.y - cy) * ux;
          const n = Math.abs(al) / PL > Math.abs(ac) / PT ? [ux * Math.sign(al), uy * Math.sign(al)] : [-uy * Math.sign(ac), ux * Math.sign(ac)], h = (Math.abs(al) / PL > Math.abs(ac) / PT ? PL : PT) / 2;
          hit = { d: 0, w: { ...w, n, mat: "stone", r: [cx, cy, ux, uy, PL, -2 * VEN_STONE] }, px: cx + n[0] * h, py: cy + n[1] * h }; // the post face itself (no veneer offset)
        }
      }
      if (!hit || hit.d > (d.t === "flood" ? 4 : 2.5)) continue;
      const ven = hit.w.mat === "siding" ? VEN_SIDING : VEN_STONE, off = hit.w.r[5] / 2 + ven;
      const z = (L.lvl === 1 ? 0 : ffl2At(d.x, d.y)) + (d.aff || 7);
      lantern(hit.px + hit.w.n[0] * off, hit.py + hit.w.n[1] * off, d.t === "flood" ? Math.min(z, (roofAt(hit.px, hit.py, 7) ?? z + 1) - 0.9) : z, hit.w.n, d.t);
      lanternDevs.add(d);
    }
    // detached garage fixtures from its electrical plan (sheet 7): walls are axis-aligned, outward normal by side
    { const GB = model.garage.bbox;
      for (const L of model.electrical) if (L.garage) for (const d of L.devices) {
        if (d.t !== "ext_light" && d.t !== "flood") continue;
        const n = d.y > GB[3] - 0.1 ? [0, 1] : d.y < GB[1] + 0.1 ? [0, -1] : d.x > GB[2] - 0.1 ? [1, 0] : [-1, 0];
        const fx = n[0] ? (n[0] > 0 ? GB[2] : GB[0]) + n[0] * VEN_STONE : d.x, fy = n[1] ? (n[1] > 0 ? GB[3] : GB[1]) + n[1] * VEN_STONE : d.y;
        lantern(fx + n[0] * 0.02, fy + n[1] * 0.02, d.z, n, d.t === "flood" ? "flood" : "sconce"); lanternDevs.add(d);
      } }
    kit.meshes(pick, "Exterior light fixture (sheets 5-7)", G.exterior);
    // hose bibs (plumbing plan 'hb'): frost-free sillcocks on the cladding, 18" above the floor / garage slab
    const bibs = new XP.Kit(), SC = XP.sillcockParts(MT), GB = model.garage.bbox;
    for (const f of model.plumbing.fixtures) {
      if (f.t !== "hb") continue;
      if (f.garage) {
        const n = f.y > GB[3] - 1 ? [0, 1] : f.y < GB[1] + 1 ? [0, -1] : f.x > GB[2] - 1 ? [1, 0] : [-1, 0];
        const fx = n[0] ? (n[0] > 0 ? GB[2] : GB[0]) + n[0] * VEN_STONE : f.x, fy = n[1] ? (n[1] > 0 ? GB[3] : GB[1]) + n[1] * VEN_STONE : f.y;
        bibs.putAll(SC, fx, fy, (model.garage.z ?? 0) + 1.5, n); continue;
      }
      const hit = nearestExt(f.x, f.y, f.lvl || 1); if (!hit || hit.d > 2.5) continue;
      const off = hit.w.r[5] / 2 + (hit.w.mat === "siding" ? VEN_SIDING : VEN_STONE);
      bibs.putAll(SC, hit.px + hit.w.n[0] * off, hit.py + hit.w.n[1] * off, wallBase(hit.w) + 1.5, hit.w.n);
    }
    bibs.meshes(pick, "Hose bib · frost-free sillcock", G.exterior);
  }

  /* ---- detached garage (sheet 4 plan: wall pieces already split around every opening) ---- */
  {
    const GB = model.garage.bbox, gz = 0.0, PLATE = gz + 10.0, gcx = (GB[0] + GB[2]) / 2, gcy = (GB[1] + GB[3]) / 2;
    const hwKit = new XP.Kit(), HWM = XP.prodMats(M);
    const gSouthWin = model.garage.openings.filter((o) => o.kind === "window").sort((a, b) => b.c[1] - a.c[1])[0];
    const BAY = gSouthWin ? [gSouthWin.c[0] - gSouthWin.w / 2 - 1.5, gSouthWin.c[0] + gSouthWin.w / 2 + 1.5] : null;
    garageBay = BAY;
    const southFace = (x0, x1, yF, z0, z1) => { // outer face of the south wall, split into stone | siding bay | stone
      const cuts = [x0, x1]; if (BAY) for (const b of BAY) if (b > x0 && b < x1) cuts.push(b);
      cuts.sort((p, q) => p - q);
      for (let i = 0; i < cuts.length - 1; i++) {
        const a = cuts[i], b = cuts[i + 1], mid = (a + b) / 2, buf = BAY && mid > BAY[0] && mid < BAY[1] ? B.siding : B.stone;
        buf.quad(P(a, yF, z0), P(b, yF, z0), P(b, yF, z1), P(a, yF, z1), [a, z0], [b, z0], [b, z1], [a, z1], V3(0, 0, 1));
        if (buf === B.siding) Q.sidingSF += (b - a) * (z1 - z0);
      }
    };
    const GR = roofs.find((r) => r.id === "Garage");
    const GT = GR ? Math.min(PLATE, Math.min(roofZ(GR, GB[0] - VEN_STONE, gcy) ?? PLATE, roofZ(GR, GB[2] + VEN_STONE, gcy) ?? PLATE) - 0.12) : PLATE; // cladding top
    garageTop = GT; // the gable-end triangles start where the walls stop
    const outOf = (horiz, cx, cy) => (horiz ? [0, cy < gcy ? -1 : 1] : [cx < gcx ? -1 : 1, 0]);
    for (const w of model.garage.walls) {
      const xs = w.poly.map((p) => p[0]), ys = w.poly.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const horiz = x1 - x0 > y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, L = horiz ? x1 - x0 : y1 - y0, T = horiz ? y1 - y0 : x1 - x0;
      const u = horiz ? [1, 0] : [0, 1], outN = outOf(horiz, cx, cy);
      // run the stone past the framing at the outside corners so they close
      const a0 = horiz ? x0 : y0, a1 = horiz ? x1 : y1, lo = horiz ? GB[0] : GB[1], hi = horiz ? GB[2] : GB[3];
      const s0 = Math.abs(a0 - lo) < 0.05 ? -L / 2 - VEN_STONE : -L / 2, s1 = Math.abs(a1 - hi) < 0.05 ? L / 2 + VEN_STONE : L / 2;
      const t = (s0 + s1) / 2, len = s1 - s0;
      const southW = horiz && outN[1] > 0;
      boxFaces(null, southW ? null : B.stone, B.dry, B.cap, cx + u[0] * t + outN[0] * VEN_STONE / 2, cy + u[1] * t + outN[1] * VEN_STONE / 2, u, len, T + VEN_STONE, gz, GT, outN, true, B.stone); // stone returns at corners and jambs
      if (southW) southFace(cx + t - len / 2, cx + t + len / 2, cy + T / 2 + VEN_STONE, gz, GT);
      Q.stoneSF += len * 10.0; Q.extWallLF += L;
      for (let s = -L / 2 + 0.06; s <= L / 2 - 0.05; s += 4 / 3) studInst.push([cx + u[0] * s, cy + u[1] * s, gz + 0.13, PLATE - 0.38, u[0], u[1], 0.46]);
      studInst.push([cx + u[0] * (L / 2 - 0.06), cy + u[1] * (L / 2 - 0.06), gz + 0.13, PLATE - 0.38, u[0], u[1], 0.46]);
      plateInst.push([cx, cy, gz + 0.065, L, u[0], u[1], 0.46, 0.125]); plateInst.push([cx, cy, PLATE - 0.19, L, u[0], u[1], 0.46, 0.25]);
    }
    for (const o of model.garage.openings) {
      const u = o.u, horiz = Math.abs(u[0]) > 0.9, outN = outOf(horiz, o.c[0], o.c[1]), T = o.t || 0.33; // the wall thickness on sheet 4
      const cx = o.c[0], cy = o.c[1], head = gz + o.head, sill = gz + (o.sill || 0);
      const vx = cx + outN[0] * VEN_STONE / 2, vy = cy + outN[1] * VEN_STONE / 2;
      const southO = horiz && outN[1] > 0, yO = cy + T / 2 + VEN_STONE;
      if (GT > head + 0.05) { boxFaces(null, southO ? null : B.stone, B.dry, B.cap, vx, vy, u, o.w, T + VEN_STONE, head, GT, outN); if (southO) southFace(cx - o.w / 2, cx + o.w / 2, yO, head, GT); }
      if (sill > gz + 0.05) { boxFaces(null, southO ? null : B.stone, B.dry, B.cap, vx, vy, u, o.w, T + VEN_STONE, gz, sill, outN); if (southO) southFace(cx - o.w / 2, cx + o.w / 2, yO, gz, sill); }
      Q.stoneSF += o.w * (GT - head + (sill - gz));
      // framing around the opening: header, king + jack studs, rough sill
      headerInst.push([cx, cy, head + 0.45, o.w + 0.5, u[0], u[1], 0.46, 0.9]); Q.headers++;
      for (const sg of [-1, 1]) {
        studInst.push([cx + u[0] * sg * (o.w / 2 + 0.0625), cy + u[1] * sg * (o.w / 2 + 0.0625), gz + 0.13, head, u[0], u[1], 0.46]);
        studInst.push([cx + u[0] * sg * (o.w / 2 + 0.1875), cy + u[1] * sg * (o.w / 2 + 0.1875), gz + 0.13, PLATE - 0.38, u[0], u[1], 0.46]);
      }
      if (sill > gz + 0.5) plateInst.push([cx, cy, sill - 0.0625, o.w, u[0], u[1], 0.46, 0.125]);
      const ox = cx + outN[0] * 0.05, oy = cy + outN[1] * 0.05;
      const pane = (px, py, w, z0, z1) => { const p0 = [px - u[0] * w / 2, py - u[1] * w / 2], p1 = [px + u[0] * w / 2, py + u[1] * w / 2]; glassBuf.quad(P(...p0, z0), P(...p1, z0), P(...p1, z1), P(...p0, z1), [0, 0], [1, 0], [1, 1], [0, 1], V3(outN[0], 0, outN[1])); };
      if (o.kind === "garage") {
        // D01 · CHI 3297 full-view aluminum sectional, 18'-0" × 8'-0" (TexDoor order, Selections p26): DARK BRONZE,
        // ½" FROSTED tempered glass, four 24" sections (1 top, 2 intermediate, 1 bottom), 6 lites across on an 18' door,
        // double end stiles, wide bottom rail, 1¾" sections; inside: 4 × 3" struts, 3" track on wood jambs, torsion
        // spring, LiftMaster 98022 wall-mount (jackshaft) opener at the G.D.O. receptacle; black perimeter weather seal.
        const IN = 1 / 12, W = o.w, D = 1.75 * IN, pc = 0.02; // panel thickness, panel plane just outboard of the wall centre
        const px = cx + outN[0] * pc, py = cy + outN[1] * pc, at2 = (t, n) => [px + u[0] * t + outN[0] * n, py + u[1] * t + outN[1] * n];
        const endS = 4.5 * IN, midS = 2.5 * IN, lites = 6, liteW = (W - 2 * endS - (lites - 1) * midS) / lites;
        for (const sg of [-1, 1]) frameBox(garAluBuf, ...at2(sg * (W / 2 - endS / 2), 0), gz, head, u, endS, D); // double end stiles
        for (let k = 1; k < lites; k++) { const t = -W / 2 + endS + k * liteW + (k - 0.5) * midS; frameBox(garAluBuf, ...at2(t, 0), gz, head, u, midS, D); }
        for (let k = 0; k < 4; k++) { // rails: each section has its own top and bottom rail; the joint between sections is a dark line
          const z0 = gz + 2 * k, z1 = z0 + 2, rb = k === 0 ? 5.5 * IN : 2.25 * IN, rt = k === 3 ? 2.75 * IN : 2.25 * IN;
          frameBox(garAluBuf, px, py, z0, z0 + rb, u, W - 2 * endS, D); frameBox(garAluBuf, px, py, z1 - rt, z1, u, W - 2 * endS, D);
          if (k) frameBox(garJointBuf, ...at2(0, 0.004), z0 - 0.012, z0 + 0.012, u, W - 0.02, D); // section joint (tongue & groove meeting rails)
          // inside: one 3" aluminum strut per section (4-3" struts)
          frameBox(galvBuf, ...at2(0, -D / 2 - 0.06), z1 - rt - 0.32, z1 - rt - 0.07, u, W - 0.7, 0.12);
        }
        { const t0 = -W / 2 + endS, t1 = W / 2 - endS, q0 = at2(t0, 0), q1 = at2(t1, 0); // frosted glass, UVs in feet along the door
          frostBuf.quad(P(...q0, gz), P(...q1, gz), P(...q1, head), P(...q0, head), [t0, gz], [t1, gz], [t1, head], [t0, head], V3(outN[0], 0, outN[1])); }
        // perimeter weather seal (PWS, black) on the jambs and head, outside the door face
        for (const sg of [-1, 1]) frameBox(garJointBuf, ...at2(sg * (W / 2 - 0.03), D / 2 + 0.03), gz, head, u, 0.07, 0.06);
        frameBox(garJointBuf, ...at2(0, D / 2 + 0.03), head - 0.07, head, u, W, 0.06);
        hwKit.putAll(XP.garageDoorHW(HWM, W), ...at2(0, D / 2), gz, outN);
        // inside: 3" vertical tracks with flag brackets, horizontal tracks to the ceiling hangers (punched angle), torsion tube + springs
        const inN = [-outN[0], -outN[1]], tz = head + 0.55, trackOff = D / 2 + 0.12, run = 9.6;
        for (const sg of [-1, 1]) {
          const t = sg * (W / 2 - 0.12);
          frameBox(galvBuf, ...at2(t, -trackOff), gz + 0.05, tz, u, 0.06, 0.25);
          frameBox(galvBuf, ...at2(sg * (W / 2 + 0.08), -trackOff), gz + 0.3, tz, u, 0.22, 0.04); // jamb bracket angle
          const h0 = at2(t, -trackOff - run / 2);
          boxFaces(galvBuf, galvBuf, galvBuf, galvBuf, h0[0], h0[1], inN, run, 0.06, tz - 0.25, tz, null);
          const hA = at2(t, -trackOff - run + 0.1);
          boxFaces(garJointBuf, garJointBuf, garJointBuf, garJointBuf, hA[0], hA[1], u, 0.12, 0.12, tz, Math.min(GT, PLATE) - 0.05, null); // punched angle hanger
          frameBox(garJointBuf, ...at2(t, -trackOff), gz + 0.4, gz + 0.62, u, 0.18, 0.2); // safety-reversing photo-eye
        }
        const ts = at2(0, -0.34);
        frameBox(galvBuf, ts[0], ts[1], tz + 0.32, tz + 0.42, u, W + 0.4, 0.1); // 1" torsion tube
        for (const sg of [-1, 1]) frameBox(garJointBuf, ...at2(sg * 1.6, -0.34), tz + 0.25, tz + 0.49, u, 2.6, 0.24); // torsion springs
        for (const sg of [-1, 0, 1]) frameBox(galvBuf, ...at2(sg * (W / 2 + 0.05) || 0, -0.2), tz + 0.15, tz + 0.6, u, 0.4, 0.04); // bearing plates
        // LiftMaster 98022: wall-mount opener on the torsion tube at the high-Y end of each door (G.D.O. receptacle, sheet 7)
        { const tO = W / 2 + 0.58, b0 = at2(tO, -T / 2 - 0.3);
          frameBox(openerBuf, b0[0], b0[1], tz - 0.45, tz + 0.62, u, 0.74, 0.55); // body (black housing)
          frameBox(garAluBuf, ...at2(tO, -T / 2 - 0.58), tz - 0.32, tz + 0.5, u, 0.6, 0.02); // front cover panel
          frameBox(garJointBuf, ...at2(tO, -T / 2 - 0.6), tz - 0.24, tz - 0.16, u, 0.08, 0.03); // camera / LED window
          frameBox(galvBuf, ...at2(W / 2 + 0.2, -0.34), tz + 0.32, tz + 0.42, u, 0.45, 0.1); } // tube into the opener
        Q.garageDoors++;
        opInfo.push({ c: o.c, lvl: 1, z: gz + 4, info: "D01 · CHI 3297 Full View Aluminum sectional door · 18'-0\" × 8'-0\" · Dark Bronze, ½\" frosted tempered glass, 4 × 24\" sections, 6 lites across · LiftMaster 98022 wall-mount opener (Selections p26; sheets 4, 7)" });
      } else if (o.kind === "door") {
        // D02 · garage man door, 3080 LHOO (Selections p26): 1¾" fiberglass, ½ LITE OVER 2-PANEL, painted black, clear
        // glass, 4⅝" FrameSaver jambs with brickmould, double bore (lever + deadbolt), bronze weatherstrip + threshold,
        // Emtek flat black square-corner hinges (out-swing: the hinges show outside; hinge on the low-Y end, sheet 7).
        const IN = 1 / 12, dw = Math.min(o.w, 3.0), th = 1.75 * IN, at = (d, n = 0) => [ox + u[0] * d + outN[0] * n, oy + u[1] * d + outN[1] * n];
        for (const sg of [-1, 1]) frameBox(fgBuf, ...at(sg * (o.w / 2 - 0.09)), gz, head, u, 0.18, 0.38); // jambs
        frameBox(fgBuf, ox, oy, head - 0.18, head, u, o.w, 0.38); // head jamb
        for (const sg of [-1, 1]) frameBox(fgBuf, ...at(sg * (o.w / 2 + 0.06), 0.16), gz, head + 0.2, u, 0.2, 0.1); // brickmould
        frameBox(fgBuf, ...at(0, 0.16), head, head + 0.2, u, o.w + 0.52, 0.1);
        frameBox(garAluBuf, ...at(0, 0.02), gz, gz + 0.06, u, o.w, 0.42); // bronze threshold
        const top = head - 0.18, sw = dw - 0.12, st = 4.75 * IN, ltB = gz + 4.0, ltT = top - 5 * IN, lr = gz + 3.25, br = gz + 0.85;
        const slab = (t, w, z0, z1, dd = th) => frameBox(fgBuf, ...at(t, 0.12), z0, z1, u, w, dd);
        for (const sg of [-1, 1]) slab(sg * (sw / 2 - st / 2), st, gz + 0.06, top); // stiles
        slab(0, sw - 2 * st, ltT, top); slab(0, sw - 2 * st, lr, ltB); slab(0, sw - 2 * st, gz + 0.06, br); // top, lock, bottom rails
        slab(0, st, br, lr); // centre mullion between the two panels
        const pw = (sw - 3 * st) / 2;
        for (const sg of [-1, 1]) { const t = sg * (st / 2 + pw / 2); slab(t, pw, br, lr, th * 0.6); slab(t, pw - 3 * IN, br + 1.5 * IN, lr - 1.5 * IN, th * 0.85); } // raised panels
        // the ½ lite: clear tempered insulated glass in a black lite frame
        frameBox(fgBuf, ...at(0, 0.12), ltB, ltB + 0.08, u, sw - 2 * st, th * 1.15); frameBox(fgBuf, ...at(0, 0.12), ltT - 0.08, ltT, u, sw - 2 * st, th * 1.15);
        for (const sg of [-1, 1]) frameBox(fgBuf, ...at(sg * ((sw - 2 * st) / 2 - 0.04), 0.12), ltB, ltT, u, 0.08, th * 1.15);
        { const g0 = at(-(sw - 2 * st) / 2 + 0.05, 0.12), g1 = at((sw - 2 * st) / 2 - 0.05, 0.12); glassBuf.quad(P(...g0, ltB + 0.05), P(...g1, ltB + 0.05), P(...g1, ltT - 0.05), P(...g0, ltT - 0.05), [0, 0], [1, 0], [1, 1], [0, 1], V3(outN[0], 0, outN[1])); }
        for (const zh of [gz + 0.8, gz + 3.9, top - 0.95]) { const hp = at(-sw / 2 - 0.02, 0.2); frameBox(hingeBuf, hp[0], hp[1], zh - 0.17, zh + 0.17, u, 0.12, 0.05); frameBox(hingeBuf, ...at(-sw / 2 - 0.03, 0.235), zh - 0.17, zh + 0.17, u, 0.05, 0.05); } // Emtek hinges + knuckle
        { const hx = ox + u[0] * (dw / 2 - 0.3) + outN[0] * 0.21, hy = oy + u[1] * (dw / 2 - 0.3) + outN[1] * 0.21; hwKit.putAll(XP.leverSetParts(HWM, -1), hx, hy, gz + 3.0, outN); } // lever + deadbolt, latch side
        Q.extDoors++;
        opInfo.push({ c: o.c, lvl: 1, z: gz + 4, info: "D02 · Garage man door · 3'-0\" × 8'-0\" LH out-swing · ½-lite over 2-panel fiberglass, black, clear glass · Emtek flat black hinges (Selections p26; sheet 4)" });
      } else {
        // Weather Shield Signature Series casement STATIONARY units, black anodized outside, pine inside (Selections p24):
        // west wall 3 × 35½" × 47½"; front gable 106⅝" × 59½" stationary / stationary / stationary (three units mulled).
        // Each unit: 2" frame + 2¼" sash set back ½". Sheet 7 draws a mid-height bar in each lite: kept as a slim SDL
        // (the selection is silent on grilles; drop `sdl` in model.json if the order has none).
        const n = o.panes || 1, H = head - sill, uw = o.w / n, fr = 2 / 12, sa = 2.25 / 12;
        for (let k = 0; k < n; k++) {
          const t = -o.w / 2 + (k + 0.5) * uw, x = ox + u[0] * t, y = oy + u[1] * t;
          frameBox(frameBuf, x, y, sill, sill + fr, u, uw, 0.22); frameBox(frameBuf, x, y, head - fr, head, u, uw, 0.22);
          for (const sg of [-1, 1]) frameBox(frameBuf, x + u[0] * sg * (uw / 2 - fr / 2), y + u[1] * sg * (uw / 2 - fr / 2), sill, head, u, fr, 0.22);
          const sx = x - outN[0] * 0.04, sy = y - outN[1] * 0.04, iw = uw - 2 * fr; // sash, set back
          frameBox(frameBuf, sx, sy, sill + fr, sill + fr + sa, u, iw, 0.18); frameBox(frameBuf, sx, sy, head - fr - sa, head - fr, u, iw, 0.18);
          for (const sg of [-1, 1]) frameBox(frameBuf, sx + u[0] * sg * (iw / 2 - sa / 2), sy + u[1] * sg * (iw / 2 - sa / 2), sill + fr, head - fr, u, sa, 0.18);
          if (o.sdl) frameBox(frameBuf, sx, sy, sill + H * 0.5 - 0.04, sill + H * 0.5 + 0.04, u, iw, 0.2);
        }
        pane(ox - outN[0] * 0.04, oy - outN[1] * 0.04, o.w - 0.2, sill + 0.15, head - 0.15);
        { // sill under the unit: cast stone in the stone walls, a black sill nosing in the siding bay (sheet 7)
          const sid = horiz && outN[1] > 0, ven = sid ? VEN_SIDING : VEN_STONE, d = T / 2 + ven + 0.16, sc = [cx + outN[0] * (d / 2), cy + outN[1] * (d / 2)];
          boxFaces(sid ? frameBuf : B.castS, sid ? frameBuf : B.castS, null, sid ? frameBuf : B.castS, sc[0], sc[1], u, o.w + (sid ? 0.1 : 0.5), d, sill - (sid ? 0.1 : 0.25), sill, outN, true, sid ? frameBuf : B.castS); }
        Q.windows++; Q.windowUnits += n; Q.windowSF += o.w * H;
        opInfo.push({ c: o.c, lvl: 1, z: (sill + head) / 2, info: `Garage window · Weather Shield Signature Series casement ${n > 1 ? "stationary / stationary / stationary, 106⅝\" × 59½\"" : "stationary, 35½\" × 47½\""} · black anodized ext., pine int. · head ${(o.head).toFixed(2).replace(/\.?0+$/, "")}' (Selections p24; sheets 4, 7)` });
      }
    }
    // LiftMaster 878MAX wireless keypad on the stone pier between the two doors (Selections p26), 5'-0" a.f.f.
    { const gd = model.garage.openings.filter((o) => o.kind === "garage").sort((a, b) => a.c[1] - b.c[1]);
      if (gd.length === 2) { const ky = (gd[0].c[1] + gd[0].w / 2 + gd[1].c[1] - gd[1].w / 2) / 2, kx = GB[2] + VEN_STONE + 0.05;
        boxFaces(fgBuf, fgBuf, fgBuf, fgBuf, kx, ky, [0, 1], 0.27, 0.1, gz + 4.6, gz + 5.05, null);
        boxFaces(garJointBuf, garJointBuf, garJointBuf, garJointBuf, kx + 0.055, ky, [0, 1], 0.2, 0.02, gz + 4.68, gz + 4.98, null); } }
    hwKit.meshes(pick, "Door hardware · satin black", G.openings);
    // garage slab
    const gs = new Buf();
    gs.quad(P(GB[0], GB[1], gz), P(GB[2], GB[1], gz), P(GB[2], GB[3], gz), P(GB[0], GB[3], gz), [GB[0], GB[1]], [GB[2], GB[1]], [GB[2], GB[3]], [GB[0], GB[3]], V3(0, 1, 0));
    addMesh(G.foundation, gs.geo(), M.slab, "Garage slab-on-grade · 1,148 SF");
    const ge = new Buf(); { const x0 = GB[0] + 0.17, y0 = GB[1] + 0.17, x1 = GB[2] - 0.17, y1 = GB[3] - 0.17; // wall to wall (inside faces)
      ge.quad(P(x0, y0, gz + 0.02), P(x1, y0, gz + 0.02), P(x1, y1, gz + 0.02), P(x0, y1, gz + 0.02), [x0, y0], [x1, y0], [x1, y1], [x0, y1], V3(0, 1, 0)); }
    addMesh(G.interior, ge.geo(), M.epoxy, "Garage floor · \"White Granite\" (Selections p1) · shown as a white-granite flake coating with satin clear coat (system not specified) · 10'-0\" clg");
    const gc = new Buf(), cz = Math.min(GT, gz + 10.0) - 0.05; // 10'-0" flat gypsum ceiling at the plate (sheets 4, 7)
    gc.quad(P(GB[0] + 0.25, GB[1] + 0.25, cz), P(GB[2] - 0.25, GB[1] + 0.25, cz), P(GB[2] - 0.25, GB[3] - 0.25, cz), P(GB[0] + 0.25, GB[3] - 0.25, cz), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, -1, 0));
    addMesh(G.drywall, gc.geo(), M.ceil, "Garage ceiling · gypsum board, 10'-0\" (sheets 4, 7)", { cast: false });
    Q.ceilingSF += (GB[2] - GB[0]) * (GB[3] - GB[1]);
    Q.slabSF += (GB[2] - GB[0]) * (GB[3] - GB[1]);
  }

  addMesh(G.exterior, B.stone.geo(), M.stone, "Stone veneer · White Limestone, 2/4/6 coursing (2s in a straight line every 3rd row), flush mortar to match (Selections p1-2)");
  addMesh(G.exterior, B.siding.geo(), M.siding, "Vertical wood siding · CMG Crestmoor (Selections p1)");
  addMesh(G.sheathing, B.wrap.geo(), M.wrap, "Sheathing + weather barrier (WRB) · sheet 10 details 05/06");
  addMesh(G.insulation, B.batt.geo(), M.batt, "Wall insulation · glass fiber batts per IECC Table R402.1.3 (sheet 10 wall sections)", { cast: false });
  const dry = addMesh(G.drywall, B.dry.geo(), M.drywall, "Gypsum board · ½\" (level 4/5 finish)");
  addMesh(G.drywall, B.cap.geo(), M.trim, null);
  { const cs = M.conc.clone(); cs.color = new THREE.Color(0xe6dccb); addMesh(G.exterior, B.castS.geo(), cs, "Column plinth & cap · cast stone"); }
  void dry;
  addMesh(G.openings, frameBuf.geo(), M.frame, "Black aluminum frames · steel-look windows & storefront (sheet 1 schedules)");
  const gl = addMesh(G.openings, glassBuf.geo(), M.glass, null, { cast: false }); if (gl) gl.renderOrder = 5;
  addMesh(G.openings, frostBuf.geo(), M.frost, "CHI 3297 full-view garage doors · ½\" frosted tempered glass · 18'-0\" × 8'-0\" (D01 × 2, Selections p26)");
  addMesh(G.openings, garAluBuf.geo(), M.garAlu, "CHI 3297 full-view aluminum sections · Dark Bronze (D01, Selections p26)");
  addMesh(G.openings, garJointBuf.geo(), M.garJoint, "Garage door section joints, perimeter weather seal, track hangers (black)");
  addMesh(G.openings, galvBuf.geo(), M.galv, "Garage door hardware · 3\" track, 3\" aluminum struts, torsion tube");
  addMesh(G.openings, openerBuf.geo(), M.fgBlack, "LiftMaster 98022 wall-mount garage door opener (Selections p26)");
  addMesh(G.openings, fgBuf.geo(), M.fgBlack, "D02 · ½-lite over 2-panel fiberglass door, black, FrameSaver jambs + brickmould (Selections p26)");
  addMesh(G.openings, hingeBuf.geo(), M.lantern, "Emtek flat black square-corner hinges");
  addMesh(G.doors, doorBufs.paint.geo(), M.doorPaint, "Interior doors · 8'-0\" solid core (door schedule, sheet 1)");
  addMesh(G.drywall, trimB.trim.geo(), M.trim, "Door casing · 3½\" flat stock, jamb liners (paint grade)", { cast: false });
  addMesh(G.drywall, trimB.ret.geo(), M.drywall, "Drywall return at window / door jambs", { cast: false });
  addMesh(G.drywall, trimB.stool.geo(), M.counter, "Window stool · stone, eased edge", { cast: false });
  addMesh(G.openings, doorBufs.wood.geo(), M.door, "Exterior wood door");

  mark("garageEtc");
  /* ---- framing instanced ---- */
  {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const mk = (arr, mat, label, fn) => {
      if (!arr.length) return null;
      const im = new THREE.InstancedMesh(box, mat, arr.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
      arr.forEach((a, i) => { fn(a, pos, q, sc); m4.compose(pos, q, sc); im.setMatrixAt(i, m4); });
      im.castShadow = true; im.receiveShadow = true; pick(im, label); G.framing.add(im); return im;
    };
    const Yax = new THREE.Vector3(0, 1, 0);
    mk(studInst, M.lumber, "Stud · 2x6 exterior / 2x4 interior @ 16\" o.c.", (a, pos, q, sc) => {
      const [x, y, z0, z1, ux, uy, d] = a; pos.set(x, (z0 + z1) / 2, y); q.setFromAxisAngle(Yax, -Math.atan2(uy, ux)); sc.set(0.125, Math.max(0.1, z1 - z0), d);
    });
    mk(plateInst, M.lumberEdge, "Plates · treated sill plate + double top plate", (a, pos, q, sc) => {
      const [x, y, z, L, ux, uy, d, h] = a; pos.set(x, z, y); q.setFromAxisAngle(Yax, -Math.atan2(uy, ux)); sc.set(L, h, d);
    });
    mk(headerInst, M.lumberEdge, "Header · built-up LVL/2x12 over opening", (a, pos, q, sc) => {
      const [x, y, z, L, ux, uy, d, h] = a; pos.set(x, z, y); q.setFromAxisAngle(Yax, -Math.atan2(uy, ux)); sc.set(L, h, d);
    });
    Q.studs = studInst.length;
    Q.cut = Q.cut || {}; Q.cut.studs = studInst.map((a) => [Math.round((a[3] - a[2]) * 1000) / 1000, a[6] > 0.4 ? 6 : 4, Math.round(a[0] * 100) / 100, Math.round(a[1] * 100) / 100, Math.round(a[2] * 100) / 100, Math.round(a[3] * 100) / 100]); Q.cut.headers = headerInst.map((a) => Math.round(a[3] * 100) / 100);
  }

  mark("framing");
  /* ---- roofs ---- */
  {
    const tile = new Buf(), metal = new Buf(), soffit = new Buf(), soffitW = new Buf(), fascia = new Buf(), foam = new Buf(), ridge = new Buf(), gableTile = new Buf();
    const eaves = []; // level eave edges (open air) for gutters
    const rafters = [];
    const TH = 0.55;
    const plane = (r, corners, slopeDir, label) => {
      // corners: 4 plan pts with z (a planar quad); slopeDir: unit plan vector pointing downhill.
      // Split into ~2' cells; cells buried under another roof's enclosed area (a valley overlap) are left out.
      const fin = r.mat === "metal" ? metal : tile;
      const ax = [-slopeDir[1], slopeDir[0]];
      const uvOf = (p) => [p[0] * ax[0] + p[1] * ax[1], -(p[0] * slopeDir[0] + p[1] * slopeDir[1]) * Math.hypot(1, r.pitch / 12)];
      const [a, b, c, d] = corners;
      const nUp = (() => { const e1 = P(...b).sub(P(...a)), e2 = P(...d).sub(P(...a)); const n = e1.cross(e2).normalize(); return n.y < 0 ? n.negate() : n; })();
      const src = r.src || r;
      const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      const at = (s_, t) => lerp(lerp(a, b, s_), lerp(d, c, s_), t);
      const nS = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)), nT = Math.max(1, Math.ceil(Math.hypot(d[0] - a[0], d[1] - a[1]) / 2));
      // a roof never runs through an enclosed room (it would hang below that room's ceiling): those parts go too
      const OPEN_RM = /patio|porch|carport|balcony|cov'?d|terrace|deck/i;
      const inRoom = (p) => { // ...and only where another roof covers that spot from above (no hole from outside)
        let covered = false;
        for (const q of roofs) { if (q === src || q.id === "Garage" || q.type === "flat") continue; const zq = roofZ(q, p[0], p[1]); if (zq != null && zq > p[2] + 0.5) { covered = true; break; } }
        if (!covered) return false;
        for (const rm of rooms) {
          // unnamed rooms count (the 12' entry gallery, halls); (also a point over the wall between rooms: room outlines stop at the wall faces, and an eave right over an
          // interior wall line — the study eave at x 32.5 — hung its fascia below the 11' ceilings on both sides)
          if (OPEN_RM.test(rm.name || "") || ![[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]].some(([ox, oy]) => inPoly(p[0] + ox, p[1] + oy, rm.poly))) continue;
          const b0 = rm.lvl === 1 ? 0 : ffl2At(p[0], p[1]);
          if (b0 + Math.min(rm.clg, 14) > p[2] - TH - 0.75 + 0.05 && b0 < p[2]) return true;
        }
        return false;
      };
      const isB = (p) => buried(src, p[0], p[1], BURY_TOL) || inRoom(p);
      const under0 = r.under === "wood" || /Patio|Carport/.test(r.id) ? soffitW : soffit;
      const dn = (p) => [p[0], p[1], p[2] - TH], fz = (p) => [p[0], p[1], p[2] - TH - 0.75];
      // test the whole plane on a ≤1.5' grid (edges included): a buried / in-room strip along one eave of a long plane
      // (the great-room eave inside the primary bedroom vault, the L2 eave through bedroom 5, the study eave over the
      // foyer) slips between a handful of sample points and the plane was drawn whole, hanging below the ceiling
      let area = 0; const anyBuried = (() => {
        const gS = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5)), gT = Math.max(2, Math.ceil(Math.hypot(d[0] - a[0], d[1] - a[1]) / 1.5));
        for (let i = 0; i <= gS; i++) for (let j = 0; j <= gT; j++) if (isB(at(i / gS, j / gT))) return true;
        return false;
      })();
      const cells = anyBuried ? [] : [[a, b, c, d]];
      const sub = (s0, s1, t0, t1, depth) => { // keep good cells, drop bad ones, split mixed ones down to ~3"
        const q = [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)], bad = q.map(isB), mid = isB(at((s0 + s1) / 2, (t0 + t1) / 2));
        if (bad.every(Boolean) && mid) return;
        const big = Math.max(Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]));
        if ((bad.some(Boolean) || mid) && big > 0.3 && depth < 5) { const sm = (s0 + s1) / 2, tm = (t0 + t1) / 2; sub(s0, sm, t0, tm, depth + 1); sub(sm, s1, t0, tm, depth + 1); sub(s0, sm, tm, t1, depth + 1); sub(sm, s1, tm, t1, depth + 1); return; }
        if (bad.filter(Boolean).length >= 3 && mid) return;
        if (bad.some(Boolean) || mid) return; // a ~¾" sliver at the edge of a buried / in-room part: drop it (it is under the other roof); kept, its soffit specks showed through vault creases
        cells.push(q);
      };
      if (anyBuried) for (let i = 0; i < nS; i++) for (let j = 0; j < nT; j++) sub(i / nS, (i + 1) / nS, j / nT, (j + 1) / nT, 0);
      const NE_PORCH = [34.0, -22.3, 53.5, -11.5]; // covered porch behind the primary bedroom: vaulted WOOD T&G (sheet 9)
      for (const [p0, p1, p2, p3] of cells) {
        const cx4 = (p0[0] + p2[0]) / 2, cy4 = (p0[1] + p2[1]) / 2, under = cx4 > NE_PORCH[0] && cx4 < NE_PORCH[2] && cy4 > NE_PORCH[1] && cy4 < NE_PORCH[3] ? soffitW : under0;
        fin.quad(P(...p0), P(...p1), P(...p2), P(...p3), uvOf(p0), uvOf(p1), uvOf(p2), uvOf(p3), nUp);
        under.quad(P(...dn(p0)), P(...dn(p1)), P(...dn(p2)), P(...dn(p3)), [p0[0], p0[1]], [p1[0], p1[1]], [p2[0], p2[1]], [p3[0], p3[1]], nUp.clone().negate());
        foam.quad(P(...fz(p0)), P(...fz(p1)), P(...fz(p2)), P(...fz(p3)), [0, 0], [1, 0], [1, 1], [0, 1], nUp.clone().negate());
        const e1 = P(...p1).sub(P(...p0)), e2 = P(...p3).sub(P(...p0)); area += e1.cross(e2).length();
      }
      const pts = [a, b, c, d];
      for (let i = 0; i < 4; i++) { // fascia / rake board, only along the part of the edge that is open air
        const p = pts[i], q2 = pts[(i + 1) % 4];
        const out = V3((p[0] + q2[0]) / 2 - (a[0] + b[0] + c[0] + d[0]) / 4, 0, (p[1] + q2[1]) / 2 - (a[1] + b[1] + c[1] + d[1]) / 4);
        const L = Math.hypot(q2[0] - p[0], q2[1] - p[1]), n = anyBuried ? Math.max(1, Math.ceil(L / 0.5)) : 1;
        for (let k = 0; k < n; k++) {
          const e0 = lerp(p, q2, k / n), e1 = lerp(p, q2, (k + 1) / n);
          if (anyBuried && isB(lerp(e0, e1, 0.5))) continue;
          fascia.quad(P(...e0), P(...e1), P(...dn(e1)), P(...dn(e0)), [0, 0], [1, 0], [1, 1], [0, 1], out);
          // eave (level edge at the low side of the plane): a K-style gutter hangs on this fascia
          if (Math.abs(p[2] - q2[2]) < 0.02 && p[2] <= Math.min(a[2], b[2], c[2], d[2]) + 0.02 && Math.max(a[2], b[2], c[2], d[2]) - p[2] > 0.3) {
            const ol = Math.hypot(out.x, out.z) || 1, on = [out.x / ol, out.z / ol], last = eaves[eaves.length - 1];
            if (last && last.r === r && Math.hypot(last.b[0] - e0[0], last.b[1] - e0[1]) < 0.01) last.b = e1; else eaves.push({ r, a: e0, b: e1, n: on, z: p[2] });
          }
        }
      }
      Q[fin === tile ? "tileSF" : "metalSF"] += area; void label;
    };
    for (const r0 of roofs) {
      // elevations dimension a ridge to the top of the ridge cap: run the roof planes 2" lower so the cap tops out at zr
      const r = r0.type === "gable" ? { ...r0, zr: r0.zr - 0.17, src: r0 } : r0;
      const k = r.pitch / 12;
      if (r.type === "gable") {
        if (r.axis === "x") {
          // a roof piece can carry only one slope of a longer gable (ridge outside its footprint): clip to the footprint
          const yR = Math.min(Math.max(r.ridge, r.y0), r.y1), zR = r.zr - k * Math.abs(yR - r.ridge);
          const zN = r.zr - k * Math.abs(r.ridge - r.y0), zS = r.zr - k * Math.abs(r.y1 - r.ridge);
          if (yR > r.y0 + 0.01) plane(r, [[r.x0, r.y0, zN], [r.x1, r.y0, zN], [r.x1, yR, zR], [r.x0, yR, zR]], [0, -1]);
          if (yR < r.y1 - 0.01) plane(r, [[r.x0, yR, zR], [r.x1, yR, zR], [r.x1, r.y1, zS], [r.x0, r.y1, zS]], [0, 1]);
          if (yR === r.ridge) boxFaces(ridge, ridge, ridge, ridge, (r.x0 + r.x1) / 2, r.ridge, [1, 0], r.x1 - r.x0, 0.5, r.zr - 0.02, r.zr + 0.17, null);
          for (let x = r.x0 + 1; x < r.x1 - 0.5; x += 2) { if (yR > r.y0 + 0.01) rafters.push([x, r.y0, zN - TH, x, yR, zR - TH]); if (yR < r.y1 - 0.01) rafters.push([x, r.y1, zS - TH, x, yR, zR - TH]); }
          Q.roofPlanSF += (r.x1 - r.x0) * (r.y1 - r.y0);
        } else {
          const xR = Math.min(Math.max(r.ridge, r.x0), r.x1), zR = r.zr - k * Math.abs(xR - r.ridge);
          const zW = r.zr - k * Math.abs(r.ridge - r.x0), zE = r.zr - k * Math.abs(r.x1 - r.ridge);
          if (xR > r.x0 + 0.01) plane(r, [[r.x0, r.y0, zW], [xR, r.y0, zR], [xR, r.y1, zR], [r.x0, r.y1, zW]], [-1, 0]);
          if (xR < r.x1 - 0.01) plane(r, [[xR, r.y0, zR], [r.x1, r.y0, zE], [r.x1, r.y1, zE], [xR, r.y1, zR]], [1, 0]);
          if (xR === r.ridge) boxFaces(ridge, ridge, ridge, ridge, r.ridge, (r.y0 + r.y1) / 2, [0, 1], r.y1 - r.y0, 0.5, r.zr - 0.02, r.zr + 0.17, null);
          for (let y = r.y0 + 1; y < r.y1 - 0.5; y += 2) { if (xR > r.x0 + 0.01) rafters.push([r.x0, y, zW - TH, xR, y, zR - TH]); if (xR < r.x1 - 0.01) rafters.push([r.x1, y, zE - TH, xR, y, zR - TH]); }
          Q.roofPlanSF += (r.x1 - r.x0) * (r.y1 - r.y0);
          for (const e of r.ends || []) { // garage gable ends: sit on the 10'-0" plate, in the cladding face, up under the roof
            const ven = e.mat === "siding" ? VEN_SIDING : VEN_STONE;
            const GBe = r.id === "Garage" ? model.garage.bbox : null; // the garage gable sits on its framing line, whatever the rake overhang
            const yy = e.side === "s" ? (GBe ? GBe[3] : r.y1 - 1.2) + ven : (GBe ? GBe[1] : r.y0 + 1.2) - ven, zb = r.id === "Garage" ? garageTop ?? 10.0 : zW + k * 1.2;
            const d = Math.max(0.5, (r.zr - 0.12 - zb) / k), zt = r.zr - 0.12;
            const nz = V3(0, 0, e.side === "s" ? 1 : -1);
            const bay = r.id === "Garage" && e.side === "s" ? garageBay : null;
            const zAt = (x) => zb + (zt - zb) * Math.max(0, 1 - Math.abs(x - r.ridge) / d);
            const xs = [r.ridge - d, r.ridge, r.ridge + d]; if (bay) for (const b of bay) if (b > r.ridge - d && b < r.ridge + d) xs.push(b);
            xs.sort((p, q) => p - q);
            for (let i = 0; i < xs.length - 1; i++) {
              const a = xs[i], b = xs[i + 1], mid = (a + b) / 2;
              const bf = bay ? (mid > bay[0] && mid < bay[1] ? B2.siding : B2.stone) : e.mat === "siding" ? B2.siding : B2.stone;
              for (const n2 of [nz, nz.clone().negate()]) bf.quad(P(a, yy, zb), P(b, yy, zb), P(b, yy, zAt(b)), P(a, yy, zAt(a)), [a, zb], [b, zb], [b, zAt(b)], [a, zAt(a)], n2);
            }
            if (e.mat === "siding") Q.sidingSF += d * (zt - zb); else Q.stoneSF += d * (zt - zb);
          }
        }
      } else if (r.type === "shed") {
        const z = (x, y) => roofZ(r, x, y);
        const c = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].map(([x, y]) => [x, y, z(x, y)]);
        const dir = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[r.low];
        plane(r, c, dir);
        if (r.endFill) { // close the triangular ends of mid-roof sheds with stone, held back to the wall line (no fill in the overhang)
          const zl = r.zlow - 0.6, OH = 1.0, RK = 0.8;
          // cladding per the elevations: the carport and media-room shed ends are VERTICAL WOOD SIDING (sheets 5-6), the rest stone
          const EB = r.endMat === "siding" ? B2.siding : B2.stone;
          // the triangle (roof underside down to zl) is drawn in strips whose bottom never drops below a room ceiling
          // under it: where a shed end crosses a room (exercise room, bedroom 2) it stays in the attic
          const fillEnd = (pa0, pb0, nrm) => {
            // set 1" behind the end line: where a wall's cladding already stands in that plane (media-room L2 walls) the
            // wall face wins instead of the two faces fighting; the texture runs along the same axis as the wall strips
            const pa = [pa0[0] - nrm.x * 0.08, pa0[1] - nrm.z * 0.08], pb = [pb0[0] - nrm.x * 0.08, pb0[1] - nrm.z * 0.08];
            const along = (q) => (Math.abs(nrm.z) > 0.5 ? q[0] : q[1]);
            const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), N = Math.max(1, Math.ceil(L / 0.5));
            const at = (t) => { const x = pa[0] + (pb[0] - pa[0]) * t, y = pa[1] + (pb[1] - pa[1]) * t, ct = ceilTopAt(x, y) ?? [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].reduce((m, [ox, oy]) => { const c = ceilTopAt(x + ox, y + oy); return c != null && (m == null || c > m) ? c : m; }, null); const top = z(x, y) - 0.6, lin = (z(pa[0], pa[1]) - 0.6) + ((zl) - (z(pa[0], pa[1]) - 0.6)) * t; return [x, y, Math.max(lin, ct != null ? ct + 0.05 : -1e9), top]; };
            for (let i = 0; i < N; i++) {
              const A = at(i / N), Bq = at((i + 1) / N);
              if (A[3] - A[2] < 0.01 && Bq[3] - Bq[2] < 0.01) continue;
              const a2 = Math.min(A[2], A[3]), b2 = Math.min(Bq[2], Bq[3]);
              EB.quad(P(A[0], A[1], a2), P(Bq[0], Bq[1], b2), P(Bq[0], Bq[1], Bq[3]), P(A[0], A[1], A[3]), [along(A), a2], [along(Bq), b2], [along(Bq), Bq[3]], [along(A), A[3]], nrm);
            }
          };
          if (r.low === "n" || r.low === "s") {
            const yl = r.low === "n" ? r.y0 + OH : r.y1 - OH, yh = r.low === "n" ? r.y1 : r.y0;
            // fillEnds limits the infill to the open end(s): an end that dies into a taller wall (the L2 tower) needs none
            for (const x of [r.x0 + RK, r.x1 - RK]) if (!r.fillEnds || r.fillEnds.includes(x < (r.x0 + r.x1) / 2 ? "w" : "e")) fillEnd([x, yl], [x, yh], V3(x < (r.x0 + r.x1) / 2 ? -1 : 1, 0, 0));
          } else {
            const xl = r.low === "w" ? r.x0 + OH : r.x1 - OH, xh = r.low === "w" ? r.x1 : r.x0;
            for (const y of [r.y0 + RK, r.y1 - RK]) fillEnd([xl, y], [xh, y], V3(0, 0, y < (r.y0 + r.y1) / 2 ? -1 : 1));
          }
        }
        if (r.low === "n" || r.low === "s") for (let x = r.x0 + 1; x < r.x1 - 0.5; x += 2) rafters.push([x, r.y0, z(x, r.y0) - TH, x, r.y1, z(x, r.y1) - TH]);
        else for (let y = r.y0 + 1; y < r.y1 - 0.5; y += 2) rafters.push([r.x0, y, z(r.x0, y) - TH, r.x1, y, z(r.x1, y) - TH]);
        Q.roofPlanSF += (r.x1 - r.x0) * (r.y1 - r.y0);
      } else if (r.type === "flat") {
        // an awning hangs off the wall: run its back edge in to the wall face it bears on (no gap over the storefront head)
        let { x0, x1, y0, y1 } = r;
        for (const w of walls) {
          if (!w.ext || (w.lvl || 1) !== 1) continue; const [cx, cy, ux, uy, L, T] = w.r;
          if (Math.abs(uy) < 0.05 && cx + L / 2 > r.x0 && cx - L / 2 < r.x1) { // wall runs along x
            if (cy < r.y0 && r.y0 - (cy + T / 2) < 1.0) y0 = Math.min(y0, cy + T / 2);
            if (cy > r.y1 && (cy - T / 2) - r.y1 < 1.0) y1 = Math.max(y1, cy - T / 2);
          } else if (Math.abs(ux) < 0.05 && cy + L / 2 > r.y0 && cy - L / 2 < r.y1) { // wall runs along y
            if (cx < r.x0 && r.x0 - (cx + T / 2) < 1.0) x0 = Math.min(x0, cx + T / 2);
            if (cx > r.x1 && (cx - T / 2) - r.x1 < 1.0) x1 = Math.max(x1, cx - T / 2);
          }
        }
        boxFaces(metal, metal, metal, metal, (x0 + x1) / 2, (y0 + y1) / 2, [1, 0], x1 - x0, y1 - y0, r.z - (r.th || 0.35), r.z, null);
        Q.metalSF += (r.x1 - r.x0) * (r.y1 - r.y0);
      }
    }
    // Gable ends that stand above a lower roof (no exterior wall under them): fill the triangle between the lower
    // roof and this roof's underside with cladding, set in from the edge by the overhang. Upper roofs get siding,
    // first-floor roofs stone (sheets 5–6).
    for (const r0 of roofs) {
      if (r0.type !== "gable" || r0.ends) continue;
      const r = { ...r0, zr: r0.zr - 0.17 }, k = r.pitch / 12, OH = 1.0;
      const clad = (GCLAD[r0.id] || (r0.zr > 24 ? "siding" : "stone")) === "siding" ? B2.siding : B2.stone;
      const pu = r.axis === "x" ? [0, 1] : [1, 0];
      const wallCloses = (x, y, top) => { // an exterior wall right there already rises to this roof: no infill
        for (const w of walls) {
          if (!w.ext || w.post) continue;
          const [cx, cy, ux, uy, L] = w.r;
          if (Math.abs(ux * pu[0] + uy * pu[1]) < 0.9) continue;
          const al = Math.abs((x - cx) * ux + (y - cy) * uy), ac = Math.abs(-(x - cx) * uy + (y - cy) * ux);
          if (al > L / 2 + 0.3 || ac > 1.7) continue;
          if (wallTop(w, cx + (x - cx) * Math.abs(ux), cy + (y - cy) * Math.abs(uy)) >= top - 1.2) return true;
        }
        for (const o of model.openings) { // a window/door in that wall line closes it too (its header fill runs to the roof)
          if (!o.ext || Math.abs(o.u[0] * pu[0] + o.u[1] * pu[1]) < 0.9) continue;
          const al = Math.abs((x - o.c[0]) * o.u[0] + (y - o.c[1]) * o.u[1]), ac = Math.abs(-(x - o.c[0]) * o.u[1] + (y - o.c[1]) * o.u[0]);
          if (al <= o.w / 2 + 0.3 && ac <= 1.7 && (o.lvl === 2 || top < 20)) return true;
        }
        return false;
      };
      const ends = r.axis === "x" ? [[r.x0 + OH, -1], [r.x1 - OH, 1]] : [[r.y0 + OH, -1], [r.y1 - OH, 1]];
      const lo = r.axis === "x" ? r.y0 : r.x0, hi = r.axis === "x" ? r.y1 : r.x1;
      for (const [e, sg] of ends) {
        const N = Math.max(2, Math.ceil((hi - lo) / 0.5));
        const pt = (t) => (r.axis === "x" ? [e, t] : [t, e]);
        let prev = null;
        for (let i = 0; i <= N; i++) {
          const t = lo + ((hi - lo) * i) / N, [x, y] = pt(t);
          const top = r.zr - k * Math.abs(t - r.ridge) - TH - 0.05;
          const ox = r.axis === "x" ? x + sg * 1.6 : x, oy = r.axis === "x" ? y : y + sg * 1.6;
          let below = roofTop(ox, oy, 7);
          // a different lower roof right under the gable plane (not the one past it) must be met too, or a slot shows
          let bp = null;
          for (const q of roofs) { if (q === r0 || q.id === "Garage" || q.type === "flat") continue; const z = roofZ(q, x, y); if (z != null && z < top - 0.3 && (bp == null || z > bp)) bp = z; }
          if (bp != null && below != null && bp < below && below - bp < 1.5) below = bp;
          const ix = r.axis === "x" ? x - sg * 1.0 : x, iy = r.axis === "x" ? y : y - sg * 1.0, openUnder = /balcony/i.test(roomAt(ix, iy, 2)?.name || ""); // a covered balcony stays open at its gable end (42" rail, sheet 4)
          const ct = ceilTopAt(x, y), bot = Math.max(below != null ? below - 0.35 : 0, ct != null ? ct + 0.05 : -1e9); // never down through a room ceiling
          const cur = below != null && top - below > 0.3 && top - bot > 0.1 && !openUnder && !wallCloses(x, y, top) ? [x, y, bot, top, t] : null;
          if (prev && cur) {
            const nrm = r.axis === "x" ? V3(sg, 0, 0) : V3(0, 0, sg);
            clad.quad(P(prev[0], prev[1], prev[2]), P(cur[0], cur[1], cur[2]), P(cur[0], cur[1], cur[3]), P(prev[0], prev[1], prev[3]), [prev[4], prev[2]], [cur[4], cur[2]], [cur[4], cur[3]], [prev[4], prev[3]], nrm);
            clad.quad(P(prev[0], prev[1], prev[2]), P(cur[0], cur[1], cur[2]), P(cur[0], cur[1], cur[3]), P(prev[0], prev[1], prev[3]), [prev[4], prev[2]], [cur[4], cur[2]], [cur[4], cur[3]], [prev[4], prev[3]], nrm.clone().negate());
            const sf = Math.abs(cur[4] - prev[4]) * ((cur[3] - cur[2] + prev[3] - prev[2]) / 2);
            if (clad === B2.siding) Q.sidingSF += sf; else Q.stoneSF += sf;
            (Q.infill = Q.infill || {})[`${r0.id} ${sg < 0 ? "start" : "end"}`] = ((Q.infill || {})[`${r0.id} ${sg < 0 ? "start" : "end"}`] || 0) + sf;
          }
          prev = cur;
        }
      }
    }
    const roofMeshTile = addMesh(G.roof, tile.geo(), M.tile, "Roof · Eagle Roofing Bel Air flat concrete tile, 4591 Dark Gray Range (Selections p1-2; sheets 5–7)");
    const roofMeshMetal = addMesh(G.roof, metal.geo(), M.metal, "Roof · United standing-seam metal, Dark Bronze, on low-slope sheds & awning (Selections p1-2)");
    G.roof.userData.finishMeshes = [roofMeshTile, roofMeshMetal].filter(Boolean);
    addMesh(G.roof, ridge.geo(), M.fascia, "Ridge cap");
    addMesh(G.roof, fascia.geo(), M.fascia, "Fascia · painted Sherwin-Williams Iron Ore SW 7069 (Selections p1-2)");
    { // 6" K-style gutters on every open eave, 3"x4" downspouts back to the wall and down to grade (or the roof below)
      const MT = XP.prodMats(M), gk = new XP.Kit(), extW = walls.filter((w) => w.ext && !w.post && w.n);
      for (const e of eaves) {
        const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]); if (L < 1.5) continue;
        const ga = [e.a[0] + e.n[0] * 0.01, e.a[1] + e.n[1] * 0.01], gb = [e.b[0] + e.n[0] * 0.01, e.b[1] + e.n[1] * 0.01];
        XP.gutterRun(gk, MT, ga, gb, e.z - 0.04, e.n);

        if (L < 6) continue;
        // a downspout at an end where a wall face stands within the overhang and its run down is clear of openings
        const u = [(e.b[0] - e.a[0]) / L, (e.b[1] - e.a[1]) / L], tries = [[ga, 1], [gb, -1]], used = [];
        for (const [g0, sg] of tries) {
          if (used.length && L < 40) break;
          const g = [g0[0] + u[0] * sg * 0.6 + e.n[0] * 0.25, g0[1] + u[1] * sg * 0.6 + e.n[1] * 0.25];
          let best = null;
          for (const w of extW) {
            if (w.n[0] * e.n[0] + w.n[1] * e.n[1] < 0.9) continue; // the wall under this eave, facing the same way
            const [cx, cy, ux, uy, WL, T] = w.r, al = (g[0] - cx) * ux + (g[1] - cy) * uy; if (Math.abs(al) > WL / 2 - 0.4) continue;
            const off = T / 2 + (w.mat === "siding" ? VEN_SIDING : VEN_STONE), fx = cx + ux * al + w.n[0] * off, fy = cy + uy * al + w.n[1] * off;
            const dd = (g[0] - fx) * w.n[0] + (g[1] - fy) * w.n[1]; if (dd < 0 || dd > 3.2) continue;
            const zb0 = wallBase(w); if (e.z - zb0 < 6) continue;
            if (!best || dd < best.dd) best = { dd, fx, fy, w, zb0 };
          }
          if (!best) continue;
          const lvl = best.w.lvl, below = roofAtVis(best.fx + e.n[0] * 0.3, best.fy + e.n[1] * 0.3, best.zb0 - 0.5);
          const zBot = below != null && below < e.z - 1 ? below + 0.15 : best.zb0;
          if (lvl === 1 && isInOpening(1, best.fx - best.w.n[0] * 0.8, best.fy - best.w.n[1] * 0.8)) continue;
          if (model.openings.some((o) => Math.abs((best.fx - o.c[0]) * o.u[0] + (best.fy - o.c[1]) * o.u[1]) < o.w / 2 + 0.4 && Math.abs(-(best.fx - o.c[0]) * o.u[1] + (best.fy - o.c[1]) * o.u[0]) < 1.2)) continue; // never down across a window or door
          XP.downspout(gk, MT, g, [best.fx, best.fy], best.w.n, e.z - 0.3, zBot);
          used.push(g);
        }
      }
      gk.meshes(pick, "Gutter & downspout · aluminum", G.roof);
    }
    addMesh(G.roof, soffit.geo(), M.soffit, "Soffit · painted Sherwin-Williams Iron Ore SW 7069 (Selections p1-2)", { cast: false });
    addMesh(G.roof, soffitW.geo(), M.soffitWood, "Wood T&G ceiling at covered porch / patio / carport · Almond Charcoal stain (Selections p1)");
    void foam; // the plans call for a vented attic (cover note 7): no roof-deck insulation is drawn
    // rafters: a rafter of a roof piece stops at the valley where that piece runs under another roof
    {
      const keep = [];
      for (const rf of rafters) {
        const [x0, y0, z0, x1, y1, z1] = rf, src = roofs.find((q) => q.type !== "flat" && q.id !== "Garage" && x0 >= q.x0 - 0.01 && x0 <= q.x1 + 0.01 && y0 >= q.y0 - 0.01 && y0 <= q.y1 + 0.01 && x1 >= q.x0 - 0.01 && x1 <= q.x1 + 0.01 && y1 >= q.y0 - 0.01 && y1 <= q.y1 + 0.01 && Math.abs((roofZ(q, x0, y0) ?? 1e9) - 0.17 * (q.type === "gable" ? 0 : 1) - z0 - TH) < 0.4);
        if (!src) { keep.push(rf); continue; }
        const N = 12; let first = -1, last = -1;
        for (let k = 0; k <= N; k++) { const t = k / N; if (!buried(src, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) { if (first < 0) first = k; last = k; } }
        if (first < 0) continue;
        const t0 = first / N, t1 = last / N;
        if (t1 - t0 < 0.05) continue;
        keep.push([x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, z0 + (z1 - z0) * t0, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1, z0 + (z1 - z0) * t1]);
      }
      rafters.length = 0; rafters.push(...keep);
    }
    // rafters as instanced boxes
    const box = new THREE.BoxGeometry(1, 1, 1);
    const im = new THREE.InstancedMesh(box, M.lumber, rafters.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), dir = new THREE.Vector3();
    rafters.forEach((a, i) => {
      const A = P(a[0], a[1], a[2]), Bv = P(a[3], a[4], a[5]);
      pos.copy(A).add(Bv).multiplyScalar(0.5).y -= 0.4;
      dir.copy(Bv).sub(A); const len = dir.length(); dir.normalize();
      q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir); sc.set(len, 0.77, 0.125);
      m4.compose(pos, q, sc); im.setMatrixAt(i, m4);
    });
    im.castShadow = true; pick(im, "Rafter · 2x10 @ 24\" o.c. (detail 17, sheet 11)"); G.framing.add(im);
    Q.rafters = rafters.length;
    Q.cut = Q.cut || {}; Q.cut.rafters = rafters.map((r) => Math.round(Math.hypot(r[3] - r[0], r[4] - r[1], r[5] - r[2]) * 100) / 100);
  }

  mark("roofs");
  /* ---- chimneys ---- */
  for (const c of model.chimneys) {
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, w = c.x1 - c.x0, d = c.y1 - c.y0;
    const zb = c.label.startsWith("Patio") ? 0 : 10;
    const zs = c.top - 1.85; // stone shaft, then a cast-stone crown and a 1'-6" louvered metal shroud (METAL CHIMNEY CAP, sheets 5-8)
    if (c.label.startsWith("Patio")) { // outdoor fireplace: firebox opening in the patio (east) face, y -44.2..-40.08, 4'-0" high (sheet 3 / grill elevation); firebox itself in interior.js
      const fo0 = -44.2, fo1 = -40.08, fh = zb + 4.0, dep = 0.58;
      boxFaces(B2.stone, B2.stone, B2.stone, null, cx, cy, [1, 0], w, d, zb, zs, null); // north / south faces
      boxFaces(B2.stone, null, null, null, c.x0 + 0.0, cy, [0, 1], d, 0, zb, zs, [-1, 0]); // west face
      boxFaces(null, B2.stone, null, null, c.x1, (c.y0 + fo0) / 2, [0, 1], fo0 - c.y0, 0, zb, zs, [1, 0]);
      boxFaces(null, B2.stone, null, null, c.x1, (fo1 + c.y1) / 2, [0, 1], c.y1 - fo1, 0, zb, zs, [1, 0]);
      boxFaces(null, B2.stone, null, null, c.x1, (fo0 + fo1) / 2, [0, 1], fo1 - fo0, 0, fh, zs, [1, 0]);
      // opening returns (jambs + lintel soffit) back to the firebox face
      for (const yy of [fo0, fo1]) boxFaces(null, B2.stone, B2.stone, null, c.x1 - dep / 2, yy, [1, 0], dep, 0, zb, fh, [0, yy === fo0 ? 1 : -1]);
      B2.stone.quad(P(c.x1, fo0, fh), P(c.x1, fo1, fh), P(c.x1 - dep, fo1, fh), P(c.x1 - dep, fo0, fh), [fo0, 0], [fo1, 0], [fo1, dep], [fo0, dep], V3(0, -1, 0));
    } else {
      // roof-only shaft (faux chimney, sheets 5/8; the great-room flue above its interior fireplace wall): the stone starts
      // where it comes out of the roof, never inside a room (the GR flue sits 5" into the primary bedroom). Built as a
      // grid of columns, each starting just under the roof over it and above every ceiling under it (L1 and L2).
      const nx = Math.max(2, Math.ceil(w / 0.5)), ny = Math.max(2, Math.ceil(d / 0.5)), cw = w / nx, ch = d / ny;
      const clgTop = (x, y) => ceilTopAt(x, y) ?? 0;
      const zAt = [];
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const xa = c.x0 + i * cw, ya = c.y0 + j * ch, pts = [[xa, ya], [xa + cw, ya], [xa, ya + ch], [xa + cw, ya + ch], [xa + cw / 2, ya + ch / 2]];
        const rz = Math.min(...pts.map(([x, y]) => roofAt(x, y, 8) ?? zs));
        zAt.push(Math.min(zs - 1, Math.max(rz - 0.4, ...pts.map(([x, y]) => clgTop(x, y) + 0.3))));
      }
      const zc = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? null : zAt[i * ny + j]);
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const z0 = zc(i, j), xa = c.x0 + i * cw, ya = c.y0 + j * ch;
        // a side face shows only on the shaft perimeter, or below a neighbouring column that starts higher
        const side = (nb, x0, y0, x1, y1, nn) => { const zt = nb == null ? zs : Math.min(zs, nb); if (zt - z0 > 0.01) B2.stone.quad(P(x0, y0, z0), P(x1, y1, z0), P(x1, y1, zt), P(x0, y0, zt), [x0 + y0, z0], [x1 + y1, z0], [x1 + y1, zt], [x0 + y0, zt], nn); };
        side(zc(i, j - 1), xa, ya, xa + cw, ya, V3(0, 0, -1)); side(zc(i, j + 1), xa, ya + ch, xa + cw, ya + ch, V3(0, 0, 1));
        side(zc(i - 1, j), xa, ya, xa, ya + ch, V3(-1, 0, 0)); side(zc(i + 1, j), xa + cw, ya, xa + cw, ya + ch, V3(1, 0, 0));
        B2.stone.quad(P(xa, ya, z0), P(xa + cw, ya, z0), P(xa + cw, ya + ch, z0), P(xa, ya + ch, z0), [xa, ya], [xa + cw, ya], [xa + cw, ya + ch], [xa, ya + ch], V3(0, -1, 0));
      }
    }
    const capLab = `${c.label} · louvered metal chimney cap on cast-stone crown (sheets 5-8)`;
    const cm = (gw, gh, gd, x, z, y, mat) => { const mm = new THREE.Mesh(new THREE.BoxGeometry(gw, gh, gd), mat); mm.position.set(x, z, y); mm.castShadow = true; G.exterior.add(pick(mm, capLab)); return mm; };
    cm(w + 0.35, 0.25, d + 0.35, cx, zs + 0.125, cy, M.conc);
    const sw = w - 0.5, sd = d - 0.5, z0 = zs + 0.25, z1 = c.top - 0.25;
    for (const [ex, ey] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) cm(0.2, z1 - z0, 0.2, cx + ex * sw / 2, (z0 + z1) / 2, cy + ey * sd / 2, M.chimCap);
    for (let k = 0; k < 5; k++) { // louver blades, tilted to shed rain
      const zz = z0 + 0.15 + k * ((z1 - z0 - 0.2) / 5);
      for (const [gw, gd, ox, oy, ax] of [[sw, 0.32, 0, sd / 2, "x"], [sw, 0.32, 0, -sd / 2, "x"], [0.32, sd, sw / 2, 0, "z"], [0.32, sd, -sw / 2, 0, "z"]]) {
        const bl = cm(gw, 0.05, gd, cx + ox, zz, cy + oy, M.chimCap);
        if (ax === "x") bl.rotation.x = 0.5 * Math.sign(oy); else bl.rotation.z = -0.5 * Math.sign(ox);
      }
    }
    cm(w + 0.5, 0.18, d + 0.5, cx, c.top - 0.16, cy, M.chimCap); // hood
    cm(w - 0.2, 0.1, d - 0.2, cx, c.top - 0.02, cy, M.chimCap);
    // cricket (saddle) on the upslope face where a chimney stands in a roof plane (sheet 7 CRICKET at the Patio 1 chimney)
    if (c.label.startsWith("Patio")) {
      const ya = c.y1, L = 1.8, zr = (x, y) => roofTop(x, y, 6) ?? zb;
      const zA = zr(c.x0, ya + 0.05), zB = zr(c.x1, ya + 0.05), zT = zr(cx, ya + L);
      const peak = Math.max(zA, zB) + 1.1, cb = new Buf();
      const A = P(c.x0, ya, zA + 0.05), Bp = P(c.x1, ya, zB + 0.05), Cp = P(cx, ya, peak), Dp = P(cx, ya + L, zT + 0.05);
      cb.tri(A, Cp, Dp, [c.x0, ya], [cx, ya], [cx, ya + L], null); cb.tri(Bp, Dp, Cp, [c.x1, ya], [cx, ya + L], [cx, ya], null);
      cb.tri(A, Dp, Cp, [c.x0, ya], [cx, ya + L], [cx, ya], null); cb.tri(Bp, Cp, Dp, [c.x1, ya], [cx, ya], [cx, ya + L], null);
      addMesh(G.roof, cb.geo(), M.tile, "Chimney cricket · tile over saddle (sheet 7)");
    }
    Q.stoneSF += 2 * (w + d) * (c.top - zb); Q.chimneys++;
  }
  // garage gable ends were pushed into B2 above via closure (declared before use at runtime)
  addMesh(G.exterior, B2.stone.geo(), M.stone, "Stone chimney / gable veneer");
  addMesh(G.exterior, B2.siding.geo(), M.siding, "Vertical wood siding · CMG Crestmoor · garage gable (Selections p1; sheet 7)");

  /* ---- foundation ---- */
  const slabPolys = (model.site.slab || []).filter((p) => polyArea(p) > 100);
  {
    const side = new Buf();
    const shape = (poly) => { const s = new THREE.Shape(); poly.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return s; };
    for (const poly of slabPolys) {
      const g = new THREE.ShapeGeometry(shape(poly)); g.rotateX(Math.PI / 2); // (x, y) → (x, 0, y)
      const pos = g.attributes.position; for (let i = 0; i < pos.count; i++) pos.setY(i, 0.0);
      g.computeVertexNormals();
      const nrm = g.attributes.normal; for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i));
      // flip winding so it faces up
      const idx = g.index; if (idx) for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a); }
      const m = addMesh(G.foundation, g, M.slab, "Post-tensioned slab-on-grade");
      if (m) m.castShadow = false; // top at 0'-0" (L1 slab top): the patio finish (same plane, polygon-offset back) never fights it
      // perimeter grade beams: built with the site (below), where they follow the finished grade down as a stem wall
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const L = Math.hypot(poly[i][0] - poly[j][0], poly[i][1] - poly[j][1]); if (L >= 0.3) Q.beamLF += L; }
      Q.slabSF += polyArea(poly);
    }
    // interior beams on a ~15' grid + PT tendons @ 4'
    const allX = slabPolys.flat().map((p) => p[0]), allY = slabPolys.flat().map((p) => p[1]);
    const minX = Math.min(...allX), maxX = Math.max(...allX), minY = Math.min(...allY), maxY = Math.max(...allY);
    const tendons = [];
    for (let x = minX + 15; x < maxX; x += 15) for (const [a, b] of scanX(slabPolys, x)) { boxFaces(side, side, side, side, x, (a + b) / 2, [0, 1], b - a, 1.0, -2.2, -0.38, null); Q.beamLF += b - a; }
    for (let y = minY + 15; y < maxY; y += 15) for (const [a, b] of scanY(slabPolys, y)) { boxFaces(side, side, side, side, (a + b) / 2, y, [1, 0], b - a, 1.0, -2.2, -0.38, null); Q.beamLF += b - a; }
    for (let x = minX + 2; x < maxX; x += 4) for (const [a, b] of scanX(slabPolys, x)) { tendons.push(x, -0.2, a, x, -0.2, b); Q.tendonLF += b - a; }
    for (let y = minY + 2; y < maxY; y += 4) for (const [a, b] of scanY(slabPolys, y)) { tendons.push(a, -0.2, y, b, -0.2, y); Q.tendonLF += b - a; }
    addMesh(G.foundation, side.geo(), M.beamConc, "Interior grade beams · 12\" wide");
    const tg = new THREE.BufferGeometry(); tg.setAttribute("position", new THREE.Float32BufferAttribute(tendons, 3));
    const tl = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: 0xff8a3d, transparent: true, opacity: 0.85 }));
    G.foundation.add(tl); G.foundation.userData.tendons = tl;
    // covered patios, entry patio and carport are finished CONC. at floor level (sheet 3 room tags). The structural slab
    // lives in the Foundation layer (off in the finished view), so the open parts of the slab get a visible concrete
    // finish here — otherwise you see down to grade 9–15 ft below. Inside rooms this sits under the finish floors.
    const pc = new Buf(); let patioSF = 0;
    for (const poly of slabPolys) for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(poly.map(([x, y]) => new THREE.Vector2(x, y)), [])) {
      const A = poly[a], Bp = poly[b], C = poly[c];
      pc.tri(P(A[0], A[1], 0.0), P(Bp[0], Bp[1], 0.0), P(C[0], C[1], 0.0), A, Bp, C, V3(0, 1, 0));
    }
    // (the exposed slab edge / stone skirt down to grade is built with the site, below)
    for (const poly of slabPolys) { const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]); for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x += 1) for (let y = Math.min(...ys) + 0.5; y < Math.max(...ys); y += 1) if (inPoly(x, y, poly) && !roomAt(x, y, 1)) patioSF++; }
    const pm = addMesh(G.exterior, pc.geo(), M.conc, "Covered patio / entry patio / carport · CONC. at finished floor (sheet 3)", { cast: false });
    if (pm) { pm.material = M.conc.clone(); pm.material.polygonOffset = true; pm.material.polygonOffsetFactor = 2; pm.material.polygonOffsetUnits = 2; pm.material.side = THREE.DoubleSide; pm.receiveShadow = true; }
    Q.patioConcSF = patioSF;
  }

  /* ---- floors (finishes) + L2 floor system + ceilings ---- */
  {
    const bufs = { wood: new Buf(), tile: new Buf(), conc: new Buf(), rubber: new Buf(), epoxy: new Buf() };
    const ceil = new Buf(), ceilW = new Buf(), attic = new Buf(); let atticSF = 0;
    const underL2 = (x, y) => l2fp.some((ring) => inPoly(x, y, ring));
    const tri = (poly) => { const s = new THREE.Shape(); poly.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return THREE.ShapeUtils.triangulateShape(poly.map(([x, y]) => new THREE.Vector2(x, y)), []); };
    // Stairwell + OPEN TO BELOW (sheet 4: stair 4'-2" wide x −29.4..−25.2 from the top riser at y≈2.8; open-to-below
    // x −25.2..−19.2, y 4.2..21.4 with 34"/42" rails; sheet 3: that zone is the 22'-6" WOOD ceiling, i.e. the L2 ceiling).
    // The L2 floor and the L1 ceiling are cut out there.
    const HOLES = [[-29.4, 3.0, -25.2, 21.4], [-25.2, 4.2, -19.2, 21.4]]; C.l2Holes = HOLES;
    const splitBy = (poly, ax, v) => { // convex poly split by the line coord[ax] = v → [below, above]
      const lo = [], hi = [];
      for (let i = 0; i < poly.length; i++) {
        const P0 = poly[i], P1 = poly[(i + 1) % poly.length], d0 = P0[ax] - v, d1 = P1[ax] - v;
        if (d0 <= 0) lo.push(P0); if (d0 >= 0) hi.push(P0); // a vertex on the line belongs to both sides
        if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) { const t = d0 / (d0 - d1), X = [P0[0] + (P1[0] - P0[0]) * t, P0[1] + (P1[1] - P0[1]) * t]; lo.push(X); hi.push(X); }
      }
      return [lo.length >= 3 ? lo : null, hi.length >= 3 ? hi : null];
    };
    const outsideHoles = (A, Bp, C, rects = HOLES) => { // triangle minus the rectangles → list of triangles
      let pieces = [[A, Bp, C]];
      for (const [x0, y0, x1, y1] of rects) {
        const next = [];
        for (const pc of pieces) {
          const xs = pc.map((q) => q[0]), ys = pc.map((q) => q[1]);
          if (Math.max(...xs) <= x0 || Math.min(...xs) >= x1 || Math.max(...ys) <= y0 || Math.min(...ys) >= y1) { next.push(pc); continue; }
          let rest = pc;
          for (const [ax, v, keepLo] of [[0, x0, true], [0, x1, false], [1, y0, true], [1, y1, false]]) {
            if (!rest) break; const [lo, hi] = splitBy(rest, ax, v);
            if (keepLo) { if (lo) next.push(lo); rest = hi; } else { if (hi) next.push(hi); rest = lo; }
          }
          // whatever is left of `rest` lies inside the hole: dropped
        }
        pieces = next;
      }
      const out = []; for (const pc of pieces) for (let i = 1; i < pc.length - 1; i++) if (Math.abs((pc[i][0] - pc[0][0]) * (pc[i + 1][1] - pc[0][1]) - (pc[i + 1][0] - pc[0][0]) * (pc[i][1] - pc[0][1])) > 1e-6) out.push([pc[0], pc[i], pc[i + 1]]);
      return out;
    };
    // Ceiling heights as labelled on sheets 9–10 (audit 12/03): the field height of a room, and recessed trays / lowered
    // bands drawn inside it ([x0, y0, x1, y1, z above the floor]).
    const CLG_FIELD = { "Game Room + Golf Sim": 10 + 8 / 12, Den: 10 + 8 / 12, "Kid's Loft": 9.0 };
    const CLG_ZONES = [
      ...[[-66.1, -59.9], [-57.4, -51.1], [-48.7, -42.4], [-39.9, -34.4]].map(([a, b2]) => [a, -24.8, b2, -5.6, 11.0]), // game room: four 11'-0" T&G trays
      [-25.4, -18.3, -11.4, -3.3, 11.0], // den: 11'-0" T&G tray inside a 10'-8" band
      [55.0, 6.8, 63.0, 7.8, 11.0], [55.0, 14.5, 63.0, 15.5, 11.0], // primary bath: 11'-0" bands between the 11'-4" trays
    ];
    const zoneRects = CLG_ZONES.map((z) => z.slice(0, 4));
    const fieldOf = (r) => (r.lvl === 1 && !r.name && inPoly(0, 23, r.poly) ? 11.0 : CLG_FIELD[r.name] ?? r.clg); // hall S of the kitchen: 11'-0" (sheet 9)
    // ceiling height above the floor at a point (fixtures/devices mount on it)
    ROUTE.clgAbove = (x, y, r) => { if (r.lvl === 1) for (const [x0, y0, x1, y1, zz] of CLG_ZONES) if (x > x0 && x < x1 && y > y0 && y < y1) return zz; return fieldOf(r); };
    for (const r of rooms) {
      if (polyArea(r.poly) < 4) continue;
      const rcx = r.poly.reduce((a, p) => a + p[0], 0) / r.poly.length, rcy = r.poly.reduce((a, p) => a + p[1], 0) / r.poly.length;
      const base = baseAt(r.lvl, rcx, rcy);
      const t = tri(r.poly);
      const buf = bufs[r.finish] || bufs.wood;
      const cz = base + fieldOf(r), cb = r.woodClg && !["Game Room + Golf Sim", "Den"].includes(r.name) ? ceilW : ceil; // game room / den: 10'-8" gypsum border, wood only in the raised 11'-0" panels (sheet 9)
      const czAt = (x, y) => { const rr = roofAtVis(x, y, base + 6); return rr != null ? Math.min(cz, rr - 0.62) : cz; };
      for (const [a, b, c] of t) {
        const A = r.poly[a], Bp = r.poly[b], C = r.poly[c];
        for (const [A2, B2_, C2] of r.lvl === 2 ? outsideHoles(A, Bp, C) : [[A, Bp, C]]) buf.tri(P(A2[0], A2[1], base + 0.03), P(B2_[0], B2_[1], base + 0.03), P(C2[0], C2[1], base + 0.03), A2, B2_, C2, V3(0, 1, 0));
        if (!r.vaulted) {
          // split into ≤1.5 ft pieces only where some part of this triangle sits under a roof lower than the ceiling
          const parts = [[A, Bp, C]], out = [];
          let low = false;
          while (parts.length) {
            const [p, q, w3] = parts.pop();
            const e = [[p, q, w3], [q, w3, p], [w3, p, q]].map(([u1, u2, u3]) => [Math.hypot(u2[0] - u1[0], u2[1] - u1[1]), u1, u2, u3]).sort((m, n) => n[0] - m[0])[0];
            if (e[0] > 1.5 && out.length + parts.length < 4000) { const [, u1, u2, u3] = e; const mid = [(u1[0] + u2[0]) / 2, (u1[1] + u2[1]) / 2]; parts.push([u1, mid, u3], [mid, u2, u3]); continue; }
            out.push([p, q, w3]); if (!low && [p, q, w3].some((v) => czAt(v[0], v[1]) < cz - 0.01)) low = true;
          }
          for (const [p, q, w3] of (low ? out : [[A, Bp, C]]).flatMap(([p0, q0, w0]) => (r.lvl === 1 ? outsideHoles(p0, q0, w0) : [[p0, q0, w0]])).flatMap(([p0, q0, w0]) => (r.lvl === 1 ? outsideHoles(p0, q0, w0, zoneRects) : [[p0, q0, w0]]))) {
            const zp = low ? czAt(p[0], p[1]) : cz, zq = low ? czAt(q[0], q[1]) : cz, zw = low ? czAt(w3[0], w3[1]) : cz;
            cb.tri(P(p[0], p[1], zp), P(q[0], q[1], zq), P(w3[0], w3[1], zw), p, q, w3, V3(0, -1, 0));
            if (r.lvl === 2 || !underL2((p[0] + q[0] + w3[0]) / 3, (p[1] + q[1] + w3[1]) / 3)) { // vented attic above: insulation lies on the ceiling
              attic.tri(P(p[0], p[1], zp + 0.55), P(q[0], q[1], zq + 0.55), P(w3[0], w3[1], zw + 0.55), p, q, w3, V3(0, 1, 0));
              atticSF += Math.abs((q[0] - p[0]) * (w3[1] - p[1]) - (w3[0] - p[0]) * (q[1] - p[1])) / 2;
            }
          }
        }
      }
      // skirt: the floor runs ~7" on under the walls, so gaps between the extracted room outline and the wall line
      // never show the slab (a 0.005' drop keeps the room's own floor on top where skirts overlap a neighbour)
      for (const sk of r.skirt || []) {
        const tt = THREE.ShapeUtils.triangulateShape(sk.ext.map(([x, y]) => new THREE.Vector2(x, y)), sk.holes.map((h) => h.map(([x, y]) => new THREE.Vector2(x, y))));
        const pts = [...sk.ext, ...sk.holes.flat()];
        // (a raised room's skirt never spills onto the lower floor next door)
        for (const [i0, i1, i2] of tt) for (const [A2, B2_, C2] of r.lvl === 2 ? outsideHoles(pts[i0], pts[i1], pts[i2]) : [[pts[i0], pts[i1], pts[i2]]]) if (r.lvl === 1 || Math.abs(ffl2At((A2[0] + B2_[0] + C2[0]) / 3, (A2[1] + B2_[1] + C2[1]) / 3) - base) < 0.01) buf.tri(P(A2[0], A2[1], base + 0.025), P(B2_[0], B2_[1], base + 0.025), P(C2[0], C2[1], base + 0.025), A2, B2_, C2, V3(0, 1, 0));
      }
      const a = polyArea(r.poly);
      if (r.finish === "wood") Q.woodFloorSF += a; else if (r.finish === "tile") Q.tileFloorSF += a; else Q.concFloorSF += a;
      if (!r.vaulted) { Q.ceilingSF += a; if (r.woodClg) Q.woodCeilSF += a; }
    }
    { // ceiling steps between rooms with no wall between them (e.g. kitchen 12' / great room 14'): a drywall bulkhead
      // face from the lower ceiling up to the higher one, so nothing above the lower ceiling (attic, L2 cladding) shows
      const clgZ = (rr, x, y) => {
        const b = baseAt(rr.lvl, x, y);
        if (rr.vaulted) { const v = roofVault(x, y, b + 7); return v != null ? v - 0.62 : null; }
        const rv = roofAtVis(x, y, b + 6), f = b + Math.min(fieldOf(rr), 14);
        return rv != null ? Math.min(f, rv - 0.62) : f;
      };
      for (const r of rooms) {
        if (r.vaulted || polyArea(r.poly) < 4) continue;
        const pl = r.poly;
        for (let i = 0; i < pl.length; i++) {
          const A = pl[i], Bq = pl[(i + 1) % pl.length], L = Math.hypot(Bq[0] - A[0], Bq[1] - A[1]); if (L < 1e-3) continue; // short edges too (curved shower / tub outlines are drawn in 0.01-0.03' steps; skipping them left the step open)
          const ux = (Bq[0] - A[0]) / L, uy = (Bq[1] - A[1]) / L, nS = Math.max(1, Math.ceil(L / 1.0));
          for (let k = 0; k < nS; k++) {
            const ta = (k / nS) * L, tb = ((k + 1) / nS) * L, tm = (ta + tb) / 2, mx = A[0] + ux * tm, my = A[1] + uy * tm;
            let nx = -uy, ny = ux; if (inPoly(mx + nx * 0.3, my + ny * 0.3, pl)) { nx = -nx; ny = -ny; } // n points out of r
            const qx = mx + nx * 0.3, qy = my + ny * 0.3, r2 = roomAt(qx, qy, r.lvl);
            if (!r2 || r2 === r || r2.vaulted || Qy.inWall(mx, my, r.lvl, 0.12) || Qy.inWall(qx, qy, r.lvl, 0.05) || model.openings.some((o) => o.lvl === r.lvl && !(o.kind === "cased" && o.w > 9) && Math.abs((mx - o.c[0]) * o.u[0] + (my - o.c[1]) * o.u[1]) < o.w / 2 && Math.abs(-(mx - o.c[0]) * o.u[1] + (my - o.c[1]) * o.u[0]) < 0.6)) continue; // openings with a header infill close it already
            const pa = [A[0] + ux * ta, A[1] + uy * ta], pb = [A[0] + ux * tb, A[1] + uy * tb];
            const za = clgZ(r, mx - nx * 0.05, my - ny * 0.05), z2a = clgZ(r2, pa[0] + nx * 0.05, pa[1] + ny * 0.05), z2b = clgZ(r2, pb[0] + nx * 0.05, pb[1] + ny * 0.05);
            if (za == null || z2a == null || z2b == null || Math.max(z2a, z2b) < za + 0.08) continue;
            ceil.quad(P(pa[0], pa[1], za), P(pb[0], pb[1], za), P(pb[0], pb[1], Math.max(za, z2b)), P(pa[0], pa[1], Math.max(za, z2a)), [tm - 0.5, za], [tm + 0.5, za], [tm + 0.5, z2b], [tm - 0.5, z2a], V3(nx, 0, ny));
          }
        }
      }
    }
    for (const [x0, y0, x1, y1, zz] of CLG_ZONES) { // trays / bands: the panel plus the step faces down/up to the room's field
      const r = roomAt((x0 + x1) / 2, (y0 + y1) / 2, 1); if (!r) continue;
      const cb = r.woodClg ? ceilW : ceil, f = fieldOf(r);
      cb.quad(P(x0, y0, zz), P(x1, y0, zz), P(x1, y1, zz), P(x0, y1, zz), [x0, y0], [x1, y0], [x1, y1], [x0, y1], V3(0, -1, 0));
      if (Math.abs(zz - f) > 0.02) for (const [ax, ay, bx2, by, nx, ny] of [[x0, y0, x1, y0, 0, 1], [x1, y0, x1, y1, -1, 0], [x1, y1, x0, y1, 0, -1], [x0, y1, x0, y0, 1, 0]]) {
        const lo = Math.min(zz, f), hi = Math.max(zz, f), L = Math.hypot(bx2 - ax, by - ay), sg = zz > f ? 1 : -1; // faces look into the room
        cb.quad(P(ax, ay, lo), P(bx2, by, lo), P(bx2, by, hi), P(ax, ay, hi), [0, lo], [L, lo], [L, hi], [0, hi], V3(nx * sg, 0, ny * sg));
        cb.quad(P(ax, ay, hi), P(bx2, by, hi), P(bx2, by, lo), P(ax, ay, lo), [0, hi], [L, hi], [L, lo], [0, lo], V3(-nx * sg, 0, -ny * sg));
      }
    }
    { // drywall-wrapped floor edge at the open-to-below (east and north edges; the stair side gets the rail)
      const fz0 = 11.0, fz1 = FFL2 + 0.03;
      for (const [x0, y0, x1, y1] of [[-19.2, 4.2, -19.2, 21.4], [-25.2, 4.2, -19.2, 4.2]]) for (const sg of [1, -1]) {
        const n = x0 === x1 ? V3(sg, 0, 0) : V3(0, 0, sg);
        ceil.quad(P(x0, y0, fz0), P(x1, y1, fz0), P(x1, y1, fz1), P(x0, y0, fz1), [y0 + x0, fz0], [y1 + x1, fz0], [y1 + x1, fz1], [y0 + x0, fz1], n);
      }
      Q.openToBelowSF = Math.round((HOLES[1][2] - HOLES[1][0]) * (HOLES[1][3] - HOLES[1][1]));
      // the cut-outs are not floor (L2) or flat ceiling (L1): take them out of the takeoff
      const holeSF = HOLES.reduce((t, [x0, y0, x1, y1]) => t + (x1 - x0) * (y1 - y0), 0);
      const l2r = rooms.find((r) => r.lvl === 2 && inPoly(-22, 12, r.poly)); if (l2r) { const k = l2r.finish === "tile" ? "tileFloorSF" : l2r.finish === "wood" ? "woodFloorSF" : "concFloorSF"; Q[k] -= holeSF; }
      Q.ceilingSF -= holeSF;
    }
    { // covered outdoor ceilings drawn flat on the plans (sheet 9 labels, Section A): wood T&G at 12'-0", a band closing up to
      // the roof at the open edges, and the beam on the Patio 2 post line
      const oc = new Buf(), ob = new Buf(), osd = new Buf();
      const OUTC = [[6.4, -22.6, 34.0, -1.3, 12.0, 99], [-8.4, -21.7, 6.4, -14.3, 12.0, FFL2 + 0.15], // under the balcony the band is only the floor fascia
        // Patio 1: flat 11'-0" wood ceiling (Section C) around the storage closet / chimney, beam on the outer edge
        [-60.3, -51.6, -21.6, -28.6, 11.0, 99, [[-60.3, -51.6, -21.6, -51.6], [-21.6, -51.6, -21.6, -28.6]]],
        [-68.9, -36.3, -60.3, -28.6, 11.0, 99, [[-68.9, -36.3, -64.1, -36.3], [-68.9, -36.3, -68.9, -28.6]]]];
      for (const [x0, y0, x1, y1, z, cap, edges] of OUTC) {
        oc.quad(P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z), [x0, y0], [x1, y0], [x1, y1], [x0, y1], V3(0, -1, 0));
        oc.quad(P(x0, y1, z + 0.02), P(x1, y1, z + 0.02), P(x1, y0, z + 0.02), P(x0, y0, z + 0.02), [x0, y1], [x1, y1], [x1, y0], [x0, y0], V3(0, 1, 0));
        for (const [ax, ay, bx2, by] of edges || [[x0, y0, x1, y0], [x0, y0, x0, y1], [x1, y0, x1, y1]]) { // open edges (the house side is a wall)
          const L = Math.hypot(bx2 - ax, by - ay), n = Math.max(1, Math.ceil(L));
          for (let k = 0; k < n; k++) {
            const t0 = k / n, t1 = (k + 1) / n, pa = [ax + (bx2 - ax) * t0, ay + (by - ay) * t0], pb = [ax + (bx2 - ax) * t1, ay + (by - ay) * t1];
            const za = roofAtVis(pa[0], pa[1], z) , zb = roofAtVis(pb[0], pb[1], z); if (za == null || zb == null) continue;
            const ta = Math.min(cap, Math.max(z, za - 0.62)), tb = Math.min(cap, Math.max(z, zb - 0.62)); if (ta <= z + 0.05 && tb <= z + 0.05) continue;
            // Patio 1's open ends are VERTICAL WOOD SIDING over the opening (sheets 5-6); the Patio 2 band stays the timber fascia
            const bb = edges ? osd : ob, ua = ay === by ? pa[0] : pa[1], ub = ay === by ? pb[0] : pb[1];
            for (const sg of [1, -1]) bb.quad(P(pa[0], pa[1], z), P(pb[0], pb[1], z), P(pb[0], pb[1], tb), P(pa[0], pa[1], ta), [ua, z], [ub, z], [ub, tb], [ua, ta], ay === by ? V3(0, 0, sg) : V3(sg, 0, 0));
          }
        }
        Q.woodCeilSF += (x1 - x0) * (y1 - y0);
      }
      boxFaces(ob, ob, ob, ob, 29.0, -21.0, [1, 0], 47.4, 0.67, 12.0 - 1.33, 12.0, null); // 6×16 wood beam on the post line (Section A)
      boxFaces(ob, ob, ob, ob, -40.95, -52.3, [1, 0], 38.7, 0.67, 11.0 - 1.33, 11.0, null); // Patio 1 edge beam (Section C)
      { // rear primary-bedroom porch gable: timber king post from the tie beam up to the ridge, set proud of the stone (sheet 6)
        const pg = roofs.find((r) => r.id === "Primary gable");
        if (pg) boxFaces(ob, ob, ob, ob, pg.ridge, pg.y0 + 1.0 - 0.3, [1, 0], 0.55, 0.5, 12.0, pg.zr - 0.17 - 0.55 - 0.05, null);
      }
      const om = addMesh(G.exterior, oc.geo(), M.soffitWood, "Covered patio · wood T&G ceiling, Almond Charcoal stain (Selections p1), 12'-0\" Patio 2 / 11'-0\" Patio 1 (sheet 9, Sections A, C)", { cast: false });
      addMesh(G.exterior, ob.geo(), M.beam, "Covered patio · wood beam + fascia band to the roof (Section A)");
      addMesh(G.exterior, osd.geo(), M.siding, "Patio 1 gable ends · vertical wood siding");
      void om;
    }
    // vaulted rooms: ceiling follows the roof underside (subdivided so it bends at ridges)
    const vaultW = new Buf(), vaultP = new Buf();
    for (const r of rooms) {
      if (!r.vaulted || polyArea(r.poly) < 20) continue;
      const base = r.lvl === 1 ? 0 : FFL2, cb = r.woodClg ? vaultW : vaultP;
      const zAt = (x, y) => { const z = roofVault(x, y, base + 7); return (z == null ? base + r.clg + 0.6 : z) - 0.62; };
      const split = (A, Bv, C, depth) => {
        const L = Math.max(Math.hypot(A[0] - Bv[0], A[1] - Bv[1]), Math.hypot(Bv[0] - C[0], Bv[1] - C[1]), Math.hypot(C[0] - A[0], C[1] - A[1]));
        const ab = [(A[0] + Bv[0]) / 2, (A[1] + Bv[1]) / 2], bc = [(Bv[0] + C[0]) / 2, (Bv[1] + C[1]) / 2], ca = [(C[0] + A[0]) / 2, (C[1] + A[1]) / 2];
        // where two roofs meet over the vault (a valley crease, or the step where one roof's walls start) the
        // surface is not one plane: keep splitting there, so the chord never rides up past a soffit above the vault
        const bent = () => { const a = zAt(...A), b = zAt(...Bv), c = zAt(...C), t = 0.03;
          return Math.abs(zAt(...ab) - (a + b) / 2) > t || Math.abs(zAt(...bc) - (b + c) / 2) > t || Math.abs(zAt(...ca) - (c + a) / 2) > t || Math.abs(zAt((A[0] + Bv[0] + C[0]) / 3, (A[1] + Bv[1] + C[1]) / 3) - (a + b + c) / 3) > t; };
        if ((L > 2.2 && depth < 7) || (L > 0.15 && depth < 13 && bent())) {
          split(A, ab, ca, depth + 1); split(ab, Bv, bc, depth + 1); split(ca, bc, C, depth + 1); split(ab, bc, ca, depth + 1); return;
        }
        cb.tri(P(A[0], A[1], zAt(...A)), P(Bv[0], Bv[1], zAt(...Bv)), P(C[0], C[1], zAt(...C)), A, Bv, C, V3(0, -1, 0));
        attic.tri(P(A[0], A[1], zAt(...A) + 0.4), P(Bv[0], Bv[1], zAt(...Bv) + 0.4), P(C[0], C[1], zAt(...C) + 0.4), A, Bv, C, V3(0, 1, 0)); // vault: batts between the rafters
        atticSF += Math.abs((Bv[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (Bv[1] - A[1])) / 2;
      };
      for (const [a, b, c] of tri(r.poly)) split(r.poly[a], r.poly[b], r.poly[c], 0);
      Q.woodCeilSF += r.woodClg ? polyArea(r.poly) : 0;
    }
    // where a vault opens onto a lower flat ceiling with no wall between them, close the end with a drywall header
    // (otherwise you look past the vault into the attic)
    {
      const hdr = new Buf();
      for (const r of rooms) {
        if (!r.vaulted || polyArea(r.poly) < 20 || r.lvl !== 1) continue;
        const poly = r.poly;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [x0, y0] = poly[j], [x1, y1] = poly[i], L = Math.hypot(x1 - x0, y1 - y0); if (L < 0.8) continue;
          const ux = (x1 - x0) / L, uy = (y1 - y0) / L, n = Math.max(1, Math.ceil(L / 1.0));
          let o = [uy, -ux]; if (inPoly((x0 + x1) / 2 + o[0] * 0.5, (y0 + y1) / 2 + o[1] * 0.5, poly)) o = [-o[0], -o[1]]; // outward
          for (let k = 0; k < n; k++) {
            const ta = (k / n) * L, tb = ((k + 1) / n) * L, tm = (ta + tb) / 2, mx = x0 + ux * tm, my = y0 + uy * tm;
            const nb = roomAt(mx + o[0] * 1.2, my + o[1] * 1.2, 1); if (!nb || nb.vaulted || nb === r) continue;
            const hasWall = walls.some((w) => w.lvl === 1 && !w.post && Math.abs(w.r[2] * ux + w.r[3] * uy) > 0.9 && Math.abs((mx - w.r[0]) * w.r[2] + (my - w.r[1]) * w.r[3]) < w.r[4] / 2 + 0.1 && Math.abs(-(mx - w.r[0]) * w.r[3] + (my - w.r[1]) * w.r[2]) < w.r[5] / 2 + 0.6);
            if (hasWall) continue;
            const zb = Math.min(nb.clg, 14), pa = [x0 + ux * ta, y0 + uy * ta], pb = [x0 + ux * tb, y0 + uy * tb];
            const za = (roofVault(...pa, 7) ?? zb + 0.62) - 0.62, zc = (roofVault(...pb, 7) ?? zb + 0.62) - 0.62;
            if (Math.max(za, zc) <= zb + 0.05) continue;
            for (const s2 of [1, -1]) hdr.quad(P(pa[0], pa[1], zb), P(pb[0], pb[1], zb), P(pb[0], pb[1], Math.max(zc, zb)), P(pa[0], pa[1], Math.max(za, zb)), [ta, zb], [tb, zb], [tb, zc], [ta, za], V3(o[0] * s2, 0, o[1] * s2)); // top follows the vault (no saw-tooth)
          }
        }
      }
      addMesh(G.drywall, hdr.geo(), M.drywall, "Gypsum board · header wall closing the vault", { cast: false });
    }
    addMesh(G.insulation, attic.geo(), M.foam, "Attic insulation · glass fiber over the ceilings, between rafters at vaults (vented attic, cover note 7; R-value per IECC Table R402.1.3, sheets 10–11)", { cast: false });
    Q.atticSF = Math.round(atticSF);
    // floor through every door / cased opening (the slab showed at thresholds)
    for (const o of model.openings) {
      if (o.ext && o.kind !== "door" && o.kind !== "door2" && o.kind !== "storefront") continue;
      const nrm = [-o.u[1], o.u[0]], base = o.lvl === 1 ? 0 : ffl2At(o.c[0], o.c[1]);
      const rm = roomAt(o.c[0] + nrm[0] * 1.2, o.c[1] + nrm[1] * 1.2, o.lvl) || roomAt(o.c[0] - nrm[0] * 1.2, o.c[1] - nrm[1] * 1.2, o.lvl);
      const fb = rm ? bufs[rm.finish] || bufs.wood : bufs.wood, half = (o.t || 0.5) / 2 + 0.15;
      const p = (a, b) => [o.c[0] + o.u[0] * a + nrm[0] * b, o.c[1] + o.u[1] * a + nrm[1] * b];
      const A = p(-o.w / 2, -half), Bq = p(o.w / 2, -half), C = p(o.w / 2, half), D2 = p(-o.w / 2, half);
      fb.quad(P(A[0], A[1], base + 0.03), P(Bq[0], Bq[1], base + 0.03), P(C[0], C[1], base + 0.03), P(D2[0], D2[1], base + 0.03), A, Bq, C, D2, V3(0, 1, 0));
    }
    const vw = addMesh(G.interior, vaultW.geo(), M.ceilWood, "Vaulted wood tongue & groove ceiling (sheet 3)", { cast: false });
    const vp = addMesh(G.drywall, vaultP.geo(), M.ceil, "Vaulted ceiling · gypsum board", { cast: false });
    G.interior.userData.vaults = [vw, vp].filter(Boolean);
    addMesh(G.interior, bufs.wood.geo(), M.wood, "Wide-plank white oak flooring (finish schedule: WOOD)", { cast: false });
    addMesh(G.interior, bufs.tile.geo(), M.tileFloor, "Porcelain / stone tile (finish schedule: TILE)", { cast: false });
    addMesh(G.interior, bufs.conc.geo(), M.conc, "Sealed concrete", { cast: false });
    addMesh(G.interior, bufs.rubber.geo(), M.rubber, "Rubber gym mat (Exercise room)", { cast: false });
    G.interior.userData.ceilings = [addMesh(G.drywall, ceil.geo(), M.ceil, "Ceiling · gypsum board", { cast: false }), addMesh(G.interior, ceilW.geo(), M.ceilWood, "Wood tongue & groove ceiling (sheet 3 notes)", { cast: false })].filter(Boolean);

    // L2 floor deck pieces at their own finish levels (open-to-below at the stair already cut out in model.l2deck)
    const deck = new Buf(), under = new Buf(), joists = [];
    for (const piece of model.l2deck || []) {
      const z = piece.z;
      for (const pg of piece.polys) {
        const t = THREE.ShapeUtils.triangulateShape(pg.ext.map(([x, y]) => new THREE.Vector2(x, y)), pg.holes.map((h) => h.map(([x, y]) => new THREE.Vector2(x, y))));
        const pts = [pg.ext, ...pg.holes].flat();
        for (const [ia, ib, ic] of t) {
          const A = pts[ia], Bp = pts[ib], C = pts[ic];
          deck.tri(P(A[0], A[1], z - 0.02), P(Bp[0], Bp[1], z - 0.02), P(C[0], C[1], z - 0.02), A, Bp, C, V3(0, 1, 0));
          under.tri(P(A[0], A[1], z - 1.25), P(Bp[0], Bp[1], z - 1.25), P(C[0], C[1], z - 1.25), A, Bp, C, V3(0, -1, 0));
        }
        const rings = [pg.ext, ...pg.holes], xs = pg.ext.map((p) => p[0]);
        for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x += 4 / 3) for (const [ya, yb] of scanX(rings, x)) if (yb - ya > 0.5) joists.push([x, ya, yb, z]);
      }
    }
    addMesh(G.framing, deck.geo(), M.osb, "Second-floor subfloor · ¾\" T&G OSB over 11⅞\" I-joists @ 16\" o.c. (loft + tower 1'-0\" higher)", { cast: false });
    addMesh(G.drywall, under.geo(), M.ceil, null, { cast: false });
    const box = new THREE.BoxGeometry(1, 1, 1);
    const im = new THREE.InstancedMesh(box, M.joist, joists.length);
    const m4 = new THREE.Matrix4();
    joists.forEach(([x, a, b, z], i) => { m4.makeScale(0.2, 0.99, b - a); m4.setPosition(x, z - 0.6, (a + b) / 2); im.setMatrixAt(i, m4); });
    im.castShadow = true; pick(im, "Floor I-joist · 11⅞\" TJI @ 16\" o.c. (second floor)"); G.framing.add(im);
    Q.joists = joists.length;
    Q.cut = Q.cut || {}; Q.cut.joists = joists.map(([, a, b]) => Math.round((b - a) * 100) / 100);

    // stair: 20 risers @ 7.5" (sheet 3)
    buildStair(C, Qy, { x0: -29.4, x1: -25.2, rise: FFL2 / 20, n: 20, yL0: 17.1, yL1: 21.4, yTopR: 2.8, xBot: -23.6 }); // sheets 3/4 plan geometry
    // exposed beams: great room 8x12 beams, ridge beams at vaulted rooms
    const bm = new Buf();
    for (const [cx, cy, u, L, w, z0, z1] of CEIL_BEAMS) boxFaces(bm, bm, bm, bm, cx, cy, u, L, w, z0, z1, null);
    // ridge beams (6x16, 1.3' deep) sit up in the apex of their vault, as built from the roof over them, and run on to the
    // end walls that carry them: never hung under the ceiling or stopped short in the air
    const ridgeBeam = (x, y, L, z0) => {
      const v = vaultAt(x, y, 0), top = v != null ? v + 0.02 : z0 + 1.3;
      let a = -L / 2, b = L / 2;
      for (const sg of [-1, 1]) { for (let t = L / 2; t < L / 2 + 6; t += 0.1) { if (Qy.inWall(x, y + sg * t, 1, 0)) { if (sg < 0) a = -t; else b = t; break; } } }
      boxFaces(bm, bm, bm, bm, x, y + (a + b) / 2, [0, 1], b - a, 0.5, top - 1.3, top, null);
    };
    ridgeBeam(43.7, -9.0, 24, 17.3); // primary bedroom ridge beam 6x16
    ridgeBeam(41.8, 41.0, 16, 15.6); // study
    ridgeBeam(19.6, 32.5, 9, 16.2); // foyer
    addMesh(G.interior, bm.geo(), M.beam, "Exposed wood beams · 8\"×12\" great room, 6\"×16\" ridge beams (sheet 3)");
  }

  // media room 6" step-up (sheet 4 / Sec B: '6" STEP UP' at plan y 8.5, rear of the room raised) and the L2 hall
  // pull-down attic stair (sheet 10 'P.D. STAIR', x -17.8..-15.8, y 12.9..17.4)
  {
    const st = new Buf(), x0 = -44.72, x1 = -30.08, y0 = 8.5, y1 = 15.45, zt = FFL2 + 0.5 + 0.03;
    st.quad(P(x0, y0, zt), P(x1, y0, zt), P(x1, y1, zt), P(x0, y1, zt), [x0, y0], [x1, y0], [x1, y1], [x0, y1], V3(0, 1, 0));
    st.quad(P(x0, y0, FFL2), P(x1, y0, FFL2), P(x1, y0, zt), P(x0, y0, zt), [x0, FFL2], [x1, FFL2], [x1, zt], [x0, zt], V3(0, 0, -1));
    addMesh(G.interior, st.geo(), M.wood, "Media room · 6\" step-up platform, wood (sheet 4, Section B)", { cast: false });
    Q.woodFloorSF += 0; // same room area, already counted
    const hx = -16.8, hy = 15.15;
    let zc = ffl2At(-16.8, 15.1) + 10.0 - 0.02; // hall ceiling 10'-0" above the L2 floor (sheet 10) … or wherever the hall ceiling was built
    { const rc = new THREE.Raycaster(new THREE.Vector3(hx, ffl2At(hx, hy) + 4, hy), new THREE.Vector3(0, 1, 0), 0, 12), h = rc.intersectObjects(G.interior.userData.ceilings || [], false)[0]; if (h) zc = h.point.y - 0.02; }
    const hm = (w, h, d, x, z, y, mat) => { const mm = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); mm.position.set(x, z, y); G.interior.add(pick(mm, "Pull-down attic stair · 22\"×54\" hatch in hall ceiling (sheet 10 P.D. STAIR)")); return mm; };
    hm(2.0, 0.04, 4.5, hx, zc - 0.03, hy, M.drywall);
    for (const [w, d, ox, oy] of [[2.2, 0.12, 0, -2.3], [2.2, 0.12, 0, 2.3], [0.12, 4.7, -1.06, 0], [0.12, 4.7, 1.06, 0]]) hm(w, 0.06, d, hx + ox, zc - 0.05, hy + oy, M.trimWhite || M.cap || M.drywall);
    hm(0.03, 1.2, 0.03, hx, zc - 0.65, hy + 2.0, M.door || M.drywall);
  }

  mark("floors");
  /* ---- fixtures: casework, plumbing fixtures, appliances, fireplaces, trim, devices (interior.js) ---- */
  {
    const frames = buildCasework(C, Qy);
    buildFixtures(C, Qy, frames);
    // M.rubber is the exercise-room floor (textured charcoal); firebox linings keep their near-black refractory look
    M.fireLining = M.fireLining || new THREE.MeshStandardMaterial({ color: 0x2c2e31, roughness: 0.95, metalness: 0 });
    G.fixtures.traverse((o) => { if (o.isMesh && o.material === M.rubber) o.material = M.fireLining; });
    buildBaseboards(C, Qy);
    buildDevices(C, Qy);
    buildGuards(C, Qy);
    buildClosets(C, Qy);
  }

  mark("interior");
  /* ---- site, pool, plinth, drive, trees ---- */
  // Existing grade from the sheet 2 contours (model.site.terrain, z relative to FF). The house, patios, pool deck,
  // garage and motor court sit on pads: where natural grade is higher the pad is cut in with a graded slope (the
  // "lot cut" at the garage, sheet 7), where it falls away stone / concrete retaining walls run down to it (sheets 5-6).
  const TER = model.site.terrain;
  // the contour-derived grid has terraced plateaus with 3–6' jumps across one 4' cell (jagged creases in the field):
  // one binomial smoothing pass rounds them into natural slopes (linear grades are unchanged)
  const TZ = TER ? (() => { const w = TER.nx, h = TER.ny, A = TER.z, B = new Float32Array(A.length), k = [1, 2, 1];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let s = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue; const q = k[a + 1] * k[b + 1]; s += A[jj * w + ii] * q; n += q; } B[j * w + i] = s / n; }
    return B; })() : null;
  const survey = (x, y) => {
    if (!TER) return -0.7;
    const fx = Math.min(Math.max((x - TER.x0) / TER.step, 0), TER.nx - 1.0001), fy = Math.min(Math.max((y - TER.y0) / TER.step, 0), TER.ny - 1.0001);
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, Z = TZ, w = TER.nx;
    return (Z[j * w + i] * (1 - u) + Z[j * w + i + 1] * u) * (1 - v) + (Z[(j + 1) * w + i] * (1 - u) + Z[(j + 1) * w + i + 1] * u) * v;
  };
  // natural grade: the sheet 2 survey where it is informative (survey of record for the building area), USGS 3DEP lidar
  // everywhere else (near grid 4 ft, far grid 32 ft to ±8,000 ft), blended across the edge of the survey (sitedata.js)
  const tSite0 = performance.now();
  const SITE = model.lidar ? makeSite(model.lidar, TER, TZ) : null;
  Q.tSite = Math.round(performance.now() - tSite0);
  // "Site data" note (terrain tap card, legend): what is measured and what is estimated
  // registration accuracy as lidar.json states it (re-exported with the lot-corner refinement): "about 10-15 (…)" -> "±10–15 m"
  const REG = SITE ? SITE.meta.registration || {} : {}, HU = String(REG.horizUncertainty_m ?? "").replace(/\(.*$/, "").replace(/^\s*about\s*/i, "").replace("-", "–").trim(), REGTXT = HU ? `±${HU} m` : "uncertain";
  Q.siteData = SITE ? {
    measured: ["Bluff, river and surroundings: USGS 3DEP 1 m lidar, 2018 (bare earth)", "Lot: sheet 2 survey contours (by others)", "Guadalupe River surface: lidar, hydro-flattened", "True north: survey bearings (106.07°)", `Latitude ${(SITE.meta.registration.planOriginLatLon || [29.8042])[0].toFixed(4)}, longitude ${(SITE.meta.registration.planOriginLatLon || [0, -98.1442])[1].toFixed(4)} (parcel)`],
    estimated: ["Terrain near the house adjusted to meet the design grading (pads, walls, cut / fill slopes)", `Lidar-to-survey registration ${REGTXT}`, "Riverbed under the water surface", "Every tree: illustrative placement (not surveyed)", "Horizon beyond ±8,000 ft"],
  } : null;
  const SITE_NOTE = Q.siteData ? `Site data — measured: ${Q.siteData.measured.join("; ")} — estimated: ${Q.siteData.estimated.join("; ")}` : "";
  const natural = SITE ? (x, y) => { const w = SITE.wSurvey(x, y); return w >= 1 ? survey(x, y) : w <= 0 ? SITE.lidarZ(x, y) : survey(x, y) * w + SITE.lidarZ(x, y) * (1 - w); } : survey;
  const GBx = model.garage.bbox;
  const houseBox = [-70, -53, 70, 53];
  const driveZ = (x, y) => { // motor court level near the house, following the land (cut) out toward the street
    const dx = Math.max(houseBox[0] - x, 0, x - houseBox[2]), dy = Math.max(houseBox[1] - y, 0, y - houseBox[3]), d = Math.hypot(dx, dy);
    const w = Math.min(1, Math.max(0, (d - 45) / 90)), k = w * w * (3 - 2 * w);
    return -0.6 + Math.max(0, natural(x, y) + 0.6) * k;
  };
  // ---- Strata landscape set (model.landscape): surfaces, grading at FFE 987.5, terrace and entry walls ----
  const LS = model.landscape;
  const EL = LS ? LS.elev : [];
  const idw = (x, y, kinds, R) => { let sw = 0, sz = 0; for (const e of EL) { if (!kinds.includes(e.k)) continue; const d2 = (e.x - x) ** 2 + (e.y - y) ** 2; if (d2 > R * R) continue; if (d2 < 0.01) return e.z; const w = 1 / d2; sw += w; sz += w * e.z; } return sw ? sz / sw : null; };
  const ringsIn = (rings, x, y) => { let c = false; for (const r of rings) if (inPoly(x, y, r)) c = !c; return c; };
  const landPads = [];
  if (LS) {
    const R = LS.regions, reg = (k) => (R[k] || []).map((p) => [p.ext, ...(p.holes || [])]);
    const DRV = ["SPOT EL", "contour", "TOS", "BOS"], WALLS = ["TOW", "BOW", "TOS", "BOS", "SPOT EL"];
    const idwS = (x, y) => { let n = 0, t = 0; for (const [dx, dy] of [[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]]) { const v = idw(x + dx, y + dy, DRV, 45); if (v != null) { n++; t += v; } } return n ? t / n : null; }; // spot elevations are point values: low-pass them so the slab doesn't dimple around each spot
    const driveL = (x, y) => { const z = idwS(x, y); if (z == null) return driveZ(x, y); const d = Math.hypot(Math.max(-70 - x, 0, x - 70), Math.max(-53 - y, 0, y - 53)); const k = Math.min(1, Math.max(0, (d - 120) / 60)); return Math.min(0, z) * (1 - k) + driveZ(x, y) * k; };
    const terrace = (rings) => { // rear terraces: flat at the level its boulder walls hold (fill), stepping down to the river
      const pts = rings[0]; const zs = pts.map(([x, y]) => natural(x, y)).sort((a, b) => a - b); const p70 = zs[Math.floor(zs.length * 0.7)] ?? -10;
      const lv = Math.min(-1.0, Math.ceil((p70 + 1.0) * 2) / 2); return () => lv; };
    for (const rings of reg("drive")) landPads.push({ rings, z: driveL, wall: "conc", land: "drive" });
    for (const rings of reg("meadow")) landPads.push({ rings, z: (x, y) => driveL(x, y) + 0.35, wall: "boulder", land: "meadow" });
    // entry walk follows its TOS/BOS profile (L2.0); other paving sits at its labelled wall / spot levels
    const WP = (LS.features && LS.features.walkProfile) || null;
    const walkZ = (y) => { for (let i = 0; i + 1 < WP.length; i++) if (y <= WP[i + 1][0]) return lerpZ(WP[i], WP[i + 1], y); return WP[WP.length - 1][1]; };
    const lerpZ = ([y0, z0], [y1, z1], y) => z0 + (z1 - z0) * Math.min(1, Math.max(0, (y - y0) / (y1 - y0 || 1)));
    for (const rings of reg("paving")) landPads.push({ rings, z: (x, y) => (WP && x > 13 && x < 27 && y > 42 && y < 78.6 ? walkZ(y) : y >= 78.6 && x > 2 && x < 34 ? driveL(x, y) + 0.08 : Math.min(-0.1, idw(x, y, WALLS, 12) ?? -0.25)), wall: "boulder", land: "paving" });
    const POOL = model.site.pool || {};
    (R.mulch || []).forEach((r, ri) => { // planting strip at the house edge of the pool deck sits at patio level; raised garage planter T.O.W. +3.0
      const cx = r.ext.reduce((a, p) => a + p[0], 0) / r.ext.length, cy = r.ext.reduce((a, p) => a + p[1], 0) / r.ext.length;
      if (POOL.deck != null && cx > -25 && cx < 55 && cy > -30 && cy < -20) r.fixedZ = -0.55;
      const ys0 = r.ext.map((p) => p[1]);
      if (POOL.deck != null && Math.max(...ys0) > -52.6 && Math.max(...ys0) < -51.8 && cx > -5 && cx < 55) r.poolBed = true; // raised bed at the foot of the pool's north wall (L5.2)
      else if (cy < -51 && cx > -145 && cx < 75 && !r.raised) r.slope = true; // planted banks: deck / west wing down to the walking zone, and the beds between the rear terraces
    });
    for (const k of ["turf", "putting", "mulch"]) (R[k] || []).forEach((r) => {
      const rings = [r.ext, ...(r.holes || [])];
      const cy = rings[0].reduce((a, p) => a + p[1], 0) / rings[0].length;
      const flatAt = () => { const zs = rings[0].map(([x, y]) => idw(x, y, WALLS, 25) ?? natural(x, y) + 0.3).sort((a, b) => a - b); const lv = Math.min(-0.2, Math.round(zs[Math.floor(zs.length / 2)] * 4) / 4); return () => lv; };
      if (r.slope) { landPads.push({ rings, z: null, wall: "none", land: k, slope: true }); return; }
      if (k === "putting") { const host = landPads.find((q) => q.land === "turf" && ringsIn(q.rings.slice(0, 1), rings[0][0][0], rings[0][0][1])); if (host) { landPads.push({ rings, z: host.z, wall: "none", land: k }); return; } } // greens sit in their walking-zone terrace
      if (r.poolBed) { // flat mulch bed 18" above the walking zone in front of it, in a sawn-limestone block curb down to grade
        let lo = null;
        const ext = rings[0];
        for (let e = 0; e < ext.length; e++) {
          const a = ext[e], b = ext[(e + 1) % ext.length];
          for (const t of [0.25, 0.5, 0.75]) {
            const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t - 1.5;
            const host = landPads.find((q) => q.land === "turf" && ringsIn(q.rings, x, y)); if (host) { const zz = host.z(x, y); lo = lo == null ? zz : Math.max(lo, zz); }
          }
        }
        const lv = Math.round(((lo ?? natural(...ext[0])) + 1.5) * 4) / 4;
        landPads.push({ rings, z: () => lv, wall: "block", land: k, bed: true });
        return;
      }
      const z = r.raised ? () => r.raised - 0.3 : r.fixedZ != null ? () => r.fixedZ : cy < -52 ? terrace(rings) : flatAt(); // beds sit flat between their walls
      landPads.push({ rings, z, wall: r.raised ? "none" : "boulder", land: k });
    });
    for (const rings of reg("gravel")) landPads.push({ rings, z: (x, y) => Math.min(-0.1, idw(x, y, WALLS, 12) ?? -0.25), wall: "none", land: "gravel" });
    for (const rings of reg("band")) landPads.push({ rings, z: null, wall: "none", land: "band", slope: true });
    // lawn: at the plan's spot / contour levels near them, easing into the existing grade 15–45' away (a hard 40' cut-off
    // between the two left 4–6' lawn cliffs beside the west wing)
    const LP = EL.filter((e) => e.k === "SPOT EL" || e.k === "contour");
    const lawnZ = (x, y) => {
      const nat = Math.min(-0.3, natural(x, y)); let d = 1e9; for (const e of LP) d = Math.min(d, Math.hypot(e.x - x, e.y - y));
      const z = idw(x, y, ["SPOT EL", "contour"], 60); if (z == null || d > 45) return nat;
      const t = Math.min(1, Math.max(0, (d - 15) / 30)), k = t * t * (3 - 2 * t); return Math.min(-0.05, z * (1 - k) + nat * k);
    };
    const wp = LS && LS.features && LS.features.westPath; // west side-yard path (L5.2): its lawn strip ramps down the bank, the pavers step with it
    const lawnPathZ = (x, y) => { if (wp && x > wp.x0 - 1.5 && x < wp.x1 + 1.5 && y < -28 && y > -48) { const t = (-28 - y) / 20; return lawnZ(x, -28) * (1 - t) + lawnZ(x, -48) * t; } return lawnZ(x, y); };
    for (const rings of reg("lawn")) landPads.push({ rings, z: lawnPathZ, wall: "boulder", land: "lawn" });
  }
  // landscape edges get a boulder / block wall only where the plan draws one (tan wall band) or gives TOW/BOW; elsewhere fill grades out
  const WB = LS ? (LS.regions.wall || []).flatMap((p) => { const r = p.ext, segs = []; for (let i = 0, j = r.length - 1; i < r.length; j = i++) segs.push([r[j], r[i]]); return segs; }) : [];
  const segDist = (px, py, [a, b]) => { const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy; let t = L2 ? ((px - a[0]) * vx + (py - a[1]) * vy) / L2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - a[0] - vx * t, py - a[1] - vy * t); };
  const wallEdge = (x, y) => WB.some((sg) => segDist(x, y, sg) < 3.5) || EL.some((e) => (e.k === "TOW" || e.k === "BOW") && Math.hypot(e.x - x, e.y - y) < 10);
  // artificial-turf terraces end at a boulder edge (L6.0 "artificial turf walking zones and boulder edge condition"): where a
  // turf edge with no surface beside it stands > 8" over the graded ground 1.2' out (a narrow graded gap down to the next
  // terrace), boulders are set along it rather than leaving a bare soil bevel
  const bandPads = landPads.filter((p) => p.land === "band");
  const bandBeyond = (pd, ax, ay, bx, by) => { const mx = (ax + bx) / 2, my = (ay + by) / 2, L = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L, ny = (bx - ax) / L;
    for (const sg of [1, -1]) { const px = mx + nx * sg * 1.2, py = my + ny * sg * 1.2; if (!ringsIn(pd.rings, px, py) && bandPads.some((q) => ringsIn(q.rings, px, py))) return true; } return false; };
  const turfDrop = (pd, a, b, o) => { if (pd.land !== "turf") return false; for (const p of [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]) if (pd.z(...p) - ground(p[0] + o[0] * 1.2, p[1] + o[1] * 1.2) > 0.7) return true; return false; };
  // the same test the wall pass below makes for a turf edge: does it get a pancake-boulder edge? (its skirt is then left out)
  const turfBoulders = (pd, a, b, o) => {
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], out = (p) => [p[0] + o[0] * 1.2, p[1] + o[1] * 1.2], nb = pads.find((q) => q !== pd && ringsIn(q.rings, ...out(m)));
    if (nb) return pd.z(...a) - nb.z(...out(a)) >= (nb.slope ? 0.7 : 0.6) || pd.z(...b) - nb.z(...out(b)) >= (nb.slope ? 0.7 : 0.6);
    return (wallEdge(...m) || turfDrop(pd, a, b, o)) && (pd.z(...a) - ground(...out(a)) >= 0.7 || pd.z(...b) - ground(...out(b)) >= 0.7); };
  const pads = [
    ...slabPolys.map((p) => ({ poly: p, z: () => -0.15, wall: "stone", slab: true })),
    { poly: model.site.deck, z: () => (model.site.pool.deck ?? -0.15), wall: "stone" },
    { poly: [[GBx[0] - 0.6, GBx[1] - 0.6], [GBx[2] + 0.6, GBx[1] - 0.6], [GBx[2] + 0.6, GBx[3] + 0.6], [GBx[0] - 0.6, GBx[3] + 0.6]], z: () => -0.05, wall: "conc" },
    ...(LS ? [] : model.site.drive.map((p) => ({ poly: p, z: driveZ, wall: "conc" }))),
    ...landPads,
  ];
  for (const pd of pads) pd.rings = pd.rings || [pd.poly];
  // regions that span a grade change (pancake-boulder wall bands, planted banks) take a level field between their
  // high and low neighbours; boulder bands finish a course above the upper terrace (the boulder edge / curb, L4.0)
  { const tg = landPads.filter((p) => p.slope);
    if (tg.length) { const fld = LSX.slopeField(tg, pads.filter((p) => !p.slope), natural); for (const p of tg) { p.zg = (x, y) => fld.z(x, y); p.z = p.land === "band" ? (x, y) => fld.z(x, y) + 0.5 * fld.lip(x, y) : p.zg; } } }
  // fine ground grid around the house (2 ft): pad levels, cut slopes, natural grade
  const tG0 = performance.now();
  const FG = { x0: -290, y0: -215, s: 2, nx: 266, ny: SITE ? 241 : 216 }, CUT = 56; // with the lidar: out to y 265, past the drive's street end (y ≈ 247), so it gets fill / cut slopes to real grade
  const GZ = new Float32Array(FG.nx * FG.ny);
  let PADM = null; // pad level per fine node (NaN off pads): the terrain mesh stays at 2 ft wherever a pad is near
  {
    const N = FG.nx * FG.ny, padZ = (PADM = new Float32Array(N).fill(NaN)), padL = new Uint8Array(N), padB = new Float32Array(N).fill(NaN), oLand = new Uint8Array(N), dOut = new Float32Array(N).fill(1e9), zOut = new Float32Array(N), dIn = new Float32Array(N).fill(1e9);
    const FILL = 2.0, dFill = new Float32Array(N).fill(1e9), zFill = new Float32Array(N).fill(-1e9); // 2:1 fill slopes off landscape pads
    const cx = (i) => FG.x0 + i * FG.s, cy = (j) => FG.y0 + j * FG.s;
    const segD = (px, py, ax, ay, bx, by) => { const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy; let t = L2 ? ((px - ax) * vx + (py - ay) * vy) / L2 : 0; t = Math.max(0, Math.min(1, t)); return [Math.hypot(px - ax - vx * t, py - ay - vy * t), ax + vx * t, ay + vy * t]; };
    const inside = new Uint8Array(N);
    for (const pd of pads) {
      const poly = pd.rings[0]; inside.fill(0);
      const ys = poly.map((p) => p[1]);
      const j0 = Math.max(0, Math.floor((Math.min(...ys) - FG.y0) / FG.s)), j1 = Math.min(FG.ny - 1, Math.ceil((Math.max(...ys) - FG.y0) / FG.s));
      for (let j = j0; j <= j1; j++) { // scanline fill: cells whose centre is inside this pad
        const y = cy(j), X = [];
        for (const rg of pd.rings) for (let e = 0, f = rg.length - 1; e < rg.length; f = e++) { const [ax, ay] = rg[f], [bx, by] = rg[e]; if ((ay > y) !== (by > y)) X.push(ax + ((y - ay) * (bx - ax)) / (by - ay)); }
        X.sort((p, q) => p - q);
        for (let t = 0; t + 1 < X.length; t += 2) {
          const i0 = Math.max(0, Math.ceil((X[t] - FG.x0) / FG.s)), i1 = Math.min(FG.nx - 1, Math.floor((X[t + 1] - FG.x0) / FG.s));
          for (let i = i0; i <= i1; i++) { const k = j * FG.nx + i; inside[k] = 1; const z = pd.z(cx(i), y); if (isNaN(padZ[k]) || z < padZ[k]) { padZ[k] = z; padL[k] = pd.land ? 1 : 0; padB[k] = pd.land === "band" ? pd.zg(cx(i), y) : pd.slope ? -1e9 : NaN; } }
        }
      }
      for (const rg of pd.rings) for (let e = 0, f = rg.length - 1; e < rg.length; f = e++) { // edge-centric distances within CUT
        const [ax, ay] = rg[f], [bx, by] = rg[e];
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - CUT - FG.x0) / FG.s)), i1 = Math.min(FG.nx - 1, Math.ceil((Math.max(ax, bx) + CUT - FG.x0) / FG.s));
        const j0b = Math.max(0, Math.floor((Math.min(ay, by) - CUT - FG.y0) / FG.s)), j1b = Math.min(FG.ny - 1, Math.ceil((Math.max(ay, by) + CUT - FG.y0) / FG.s));
        let zEdge = null;
        // no 2:1 fill off a boulder band or across one: the band is the retaining wall, and the grade beyond it stays at
        // the existing ground its bottom-of-wall callouts give (L4.0 detail 3: the last wall steps down to existing grade)
        const slopeEdge = pd.land && pd.wall !== "block" && pd.land !== "band" && !wallEdge((ax + bx) / 2, (ay + by) / 2) && !bandBeyond(pd, ax, ay, bx, by);
        for (let j = j0b; j <= j1b; j++) for (let i = i0; i <= i1; i++) {
          const k = j * FG.nx + i, [d, qx, qy] = segD(cx(i), cy(j), ax, ay, bx, by);
          if (d > CUT) continue;
          if (inside[k]) { if (d < dIn[k]) dIn[k] = d; }
          else {
            if (d < dOut[k]) { dOut[k] = d; oLand[k] = pd.land ? 1 : 0; zOut[k] = pd.z.length ? pd.z(qx, qy) : (zEdge ??= pd.z(qx, qy)); }
            if (slopeEdge) { const zz = (pd.z.length ? pd.z(qx, qy) : (zEdge ??= pd.z(qx, qy))) - 0.05 - Math.max(0, d - 1.2) / FILL; /* 1' shoulder, then 2:1 */ if (zz > zFill[k]) { zFill[k] = zz; dFill[k] = d; } }
          }
        }
      }
    }
    for (let j = 0; j < FG.ny; j++) for (let i = 0; i < FG.nx; i++) {
      const k = j * FG.nx + i, nat = natural(cx(i), cy(j));
      // landscape pads are graded to their level (fill brought up / cut down under the finish), so the rough grade is clean
      // on its own (Foundation stage, landscape hidden); under a slab / deck the fill drops inside the edge (stem walls)
      if (!isNaN(padZ[k])) { const pz = padZ[k] - 0.3; if (padB[k] > -1e8) { GZ[k] = padB[k] - 0.1; continue; } /* boulder band: the graded bank its stones sit in is the ground you see */ GZ[k] = padL[k] ? pz : nat < pz && dIn[k] < 3.0 ? nat : Math.min(nat, pz); continue; }
      const cOff = oLand[k] ? 0.06 : 0.25; // a landscape surface meets its cut slope at its own level (no ditch along the edge)
      if (dOut[k] < 16 && nat > zOut[k] - cOff) { const t = dOut[k] / 16, sm = t * t * (3 - 2 * t); GZ[k] = zOut[k] - cOff + (nat - zOut[k] + cOff) * sm; continue; }
      GZ[k] = Math.max(nat, zFill[k]);
    }
    // earthwork: fill to bring pads to grade, cut where they are below it (2 ft cells)
    { let fill = 0, cut = 0; for (let j = 0; j < FG.ny; j++) for (let i = 0; i < FG.nx; i++) { const k = j * FG.nx + i, nat = natural(cx(i), cy(j)), z = isNaN(padZ[k]) ? GZ[k] : padZ[k] - 0.5; if (z > nat) fill += (z - nat) * 4; else cut += (nat - z) * 4; } Q.fillCY = fill / 27; Q.cutCY = cut / 27;
      // cross-check: the same pads against bare-earth lidar alone (USGS 3DEP 1 m) instead of the survey contours. Only pad cells
      // are compared: off-pad grading is shaped to whichever ground is used, so it would just echo the difference back.
      if (SITE) { let fs = 0, cs = 0, fl = 0, cl = 0, n = 0; for (let j = 0; j < FG.ny; j++) for (let i = 0; i < FG.nx; i++) { const k = j * FG.nx + i; if (isNaN(padZ[k])) continue; const z = padZ[k] - 0.5, s = natural(cx(i), cy(j)), l = SITE.lidarZ(cx(i), cy(j)); if (!Number.isFinite(l)) continue; n++; if (z > s) fs += (z - s) * 4; else cs += (s - z) * 4; if (z > l) fl += (z - l) * 4; else cl += (l - z) * 4; }
        Q.padCheck = { cells: n, fillSurveyCY: fs / 27, cutSurveyCY: cs / 27, fillLidarCY: fl / 27, cutLidarCY: cl / 27 }; } }
    // a strip up to 8' wide between two pads (drive edge to house wall, utility yards, joints) is filled to the lower of the
    // two levels, as it is graded on site — not left at natural grade as a trench with a retaining face down into it
    { const G2 = GZ.slice();
      for (let j = 4; j < FG.ny - 4; j++) for (let i = 4; i < FG.nx - 4; i++) {
        const k = j * FG.nx + i; if (!isNaN(padZ[k])) continue;
        let best = -Infinity;
        for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
          let za = NaN, zb = NaN;
          for (let s = 1; s <= 4 && isNaN(za); s++) za = padZ[k + (dj * FG.nx + di) * s];
          for (let s = 1; s <= 4 && isNaN(zb); s++) zb = padZ[k - (dj * FG.nx + di) * s];
          if (!isNaN(za) && !isNaN(zb)) best = Math.max(best, Math.min(za, zb) - 0.3);
        }
        if (best > G2[k]) GZ[k] = best;
      } }
    // ground in the narrow gaps between pads (wall bands, joints) sits below the lowest pad beside it
    { const G1 = GZ.slice();
      for (let j = 2; j < FG.ny - 2; j++) for (let i = 2; i < FG.nx - 2; i++) {
        const k = j * FG.nx + i; if (!isNaN(padZ[k])) continue;
        let mn = Infinity; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const z2 = padZ[k + dj * FG.nx + di]; if (!isNaN(z2) && z2 < mn) mn = z2; }
        // only a true gap (pads on opposite sides); beside a single pad's open edge the graded shoulder stays at its level
        const hit = (di, dj) => !isNaN(padZ[k + dj * FG.nx + di]) || !isNaN(padZ[k + 2 * (dj * FG.nx + di)]);
        if (!(hit(1, 0) && hit(-1, 0)) && !(hit(0, 1) && hit(0, -1)) && !(hit(1, 1) && hit(-1, -1)) && !(hit(1, -1) && hit(-1, 1))) continue;
        // a gap between two landscape surfaces at different levels (terrace to terrace / bed) is graded as a bank from
        // one edge to the other along its shortest crossing, not dug down to the lower one (no raw soil face at the upper edge)
        let bank = null, span = 1e9;
        for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
          let sa = 0, sb = 0, ka = -1, kb = -1;
          for (let s = 1; s <= 4 && ka < 0; s++) { const kk = k + (dj * FG.nx + di) * s; if (!isNaN(padZ[kk])) { ka = kk; sa = s; } }
          for (let s = 1; s <= 4 && kb < 0; s++) { const kk = k - (dj * FG.nx + di) * s; if (!isNaN(padZ[kk])) { kb = kk; sb = s; } }
          if (ka < 0 || kb < 0 || !padL[ka] || !padL[kb]) continue;
          const L = (sa + sb) * Math.hypot(di, dj); if (L >= span) continue;
          span = L; bank = padZ[kb] + (padZ[ka] - padZ[kb]) * (sb / (sa + sb));
        }
        if (bank != null && Math.abs(bank - mn) > 0.3) { GZ[k] = bank - 0.12; continue; }
        if (mn < Infinity) GZ[k] = Math.min(G1[k], mn - 0.3);
      } }
    // under a pad the ground tucks below the lowest neighbouring level, so it never pokes up at a step between pads
    const G0 = GZ.slice();
    for (let j = 1; j < FG.ny - 1; j++) for (let i = 1; i < FG.nx - 1; i++) {
      const k = j * FG.nx + i; if (isNaN(padZ[k])) continue;
      if (!isNaN(padB[k])) { // graded banks / boulder bands already meet the surfaces beside them; a band's face still runs down to open ground below it
        if (padB[k] > -1e8) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const kk = k + dj * FG.nx + di; if (isNaN(padZ[kk]) && G0[kk] < GZ[k]) GZ[k] = G0[kk]; }
        continue; }
      let mn = G0[k]; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) mn = Math.min(mn, G0[k + dj * FG.nx + di]);
      GZ[k] = mn;
    }
    // pool-terrace stairs (L5.2): the grade beside and under each flight sits below its treads (cut in, as built),
    // so no mound buries a landing and no ground pokes up through a step
    { const pl = model.site.pool, DECK = pl.deck, at = (x, y) => { const i = Math.round((x - FG.x0) / FG.s), j = Math.round((y - FG.y0) / FG.s); return GZ[j * FG.nx + i]; };
      const runs = [];
      if (pl && pl.stairsE) { const e = pl.stairsE, [f1, f2] = e.flights, n = f1[2] + f2[2], r = (DECK - at((e.x0 + e.x1) / 2, f2[1] - 2.5)) / (n + 1);
        runs.push([e.x0, e.x1, f1[0], f2[1], (y) => { if (y >= f1[0]) return DECK; const t1 = (y - f1[0]) / (f1[1] - f1[0]); if (t1 <= 1) return DECK - (Math.floor(t1 * f1[2]) + 1) * r;
          if (y >= f2[0]) return DECK - f1[2] * r; const t2 = (y - f2[0]) / (f2[1] - f2[0]); return DECK - (f1[2] + Math.min(f2[2] - 1, Math.floor(t2 * f2[2])) + 1) * r; }]); }
      if (pl && pl.stairsNW) { const s2 = pl.stairsNW, r = (DECK - at((s2.x0 + s2.x1) / 2, s2.z1 - 1.5)) / (s2.n + 1);
        runs.push([s2.x0, s2.x1, s2.z0, s2.z1, (y) => DECK - (Math.min(s2.n - 1, Math.max(0, Math.floor((y - s2.z0) / (s2.z1 - s2.z0) * s2.n))) + 1) * r]); }
      for (const [x0, x1, ya, yb, top] of runs) {
        const M3 = 3, ylo = Math.min(ya, yb), yhi = Math.max(ya, yb);
        for (let j = Math.floor((ylo - FG.y0) / FG.s); j <= Math.ceil((yhi - FG.y0) / FG.s); j++) for (let i = Math.floor((x0 - M3 - FG.x0) / FG.s); i <= Math.ceil((x1 + M3 - FG.x0) / FG.s); i++) {
          const k = j * FG.nx + i, x = FG.x0 + i * FG.s, y = FG.y0 + j * FG.s; if (k < 0 || k >= GZ.length || (!isNaN(padZ[k]) && !padL[k])) continue;
          const dx = Math.max(0, x0 - x, x - x1), cap = top(Math.min(yhi, Math.max(ylo, y))) - 0.35 + dx * 0.8;
          if (GZ[k] > cap) GZ[k] = cap;
        } } }
  }
  Q.tGrid = Math.round(performance.now() - tG0);
  const ground = (x, y) => {
    const fx = (x - FG.x0) / FG.s, fy = (y - FG.y0) / FG.s;
    if (fx < 0 || fy < 0 || fx > FG.nx - 1.001 || fy > FG.ny - 1.001) return natural(x, y);
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, w = FG.nx;
    return (GZ[j * w + i] * (1 - u) + GZ[j * w + i + 1] * u) * (1 - v) + (GZ[(j + 1) * w + i] * (1 - u) + GZ[(j + 1) * w + i + 1] * u) * v;
  };
  {
    // terrain mesh, distance-graded (mobile budget): a quadtree of square cells, 2 ft up to 128 ft. On the fine grid a
    // cell stays 2 ft wherever a pad is near it or wherever a coarser cell would miss the graded surface by more than
    // ~1"; beyond it the cell size (and the tolerance) grow with distance to the horizon.
    // beyond the surveyed contours the land keeps rolling (no flat plane to a hard horizon): the edge level eases to the
    // valley's mean, gentle swales and rises grow with distance, and the far slopes climb to the Hill Country ridgelines
    const vh = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v); return (vh(i, j) * (1 - su) + vh(i + 1, j) * su) * (1 - sv) + (vh(i, j + 1) * (1 - su) + vh(i + 1, j + 1) * su) * sv; };
    const TX1 = TER ? TER.x0 + (TER.nx - 1) * TER.step : 330, TY1 = TER ? TER.y0 + (TER.ny - 1) * TER.step : 230, TX0 = TER ? TER.x0 : -330, TY0 = TER ? TER.y0 : -220;
    // with the lidar loaded, natural() already carries the real land to ±8,000 ft (ground() falls back to it off the fine
    // grid); the rolling illustrative land below is only the fallback when the lidar grids are unavailable
    const farZ = SITE ? ground : (x, y) => {
      const d = Math.hypot(Math.max(TX0 - x, 0, x - TX1), Math.max(TY0 - y, 0, y - TY1)), g = ground(x, y); if (d <= 0) return g;
      const sm = (a, b, t) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
      const w = sm(0, 700, d), roll = (vn(x / 650, y / 650) - 0.5) * 2 + (vn(x / 260 + 7.3, y / 260 + 3.1) - 0.5) * 0.6;
      return g * (1 - w) - 14 * w + roll * 26 * sm(0, 1400, d) + 70 * sm(1500, 3400, d);
    };
    G.site.userData.farZ = farZ;
    const tT0 = performance.now();
    const QX0 = SITE ? -8192 : -4096, QS = -2 * QX0, LIM = SITE ? 6000 : 3100, MAXC = SITE ? 512 : 128, FX1 = FG.x0 + (FG.nx - 1) * FG.s, FY1 = FG.y0 + (FG.ny - 1) * FG.s, leaves = [];
    const padNear = (x0, y0, sz) => {
      const i0 = Math.max(0, Math.floor((x0 - FG.x0) / FG.s) - 1), i1 = Math.min(FG.nx - 1, Math.ceil((x0 + sz - FG.x0) / FG.s) + 1);
      const j0 = Math.max(0, Math.floor((y0 - FG.y0) / FG.s) - 1), j1 = Math.min(FG.ny - 1, Math.ceil((y0 + sz - FG.y0) / FG.s) + 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!isNaN(PADM[j * FG.nx + i])) return true;
      return false;
    };
    const coarseMiss = (x0, y0, sz, tol) => { // does bilinear over the cell's corners miss the surface anywhere (2 ft samples, at most 9 x 9)?
      const z00 = farZ(x0, y0), z10 = farZ(x0 + sz, y0), z01 = farZ(x0, y0 + sz), z11 = farZ(x0 + sz, y0 + sz), n = Math.min(8, sz / 2);
      for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) {
        const u = a / n, v = b / n, zi = (z00 * (1 - u) + z10 * u) * (1 - v) + (z01 * (1 - u) + z11 * u) * v;
        if (Math.abs(farZ(x0 + u * sz, y0 + v * sz) - zi) > tol) return true;
      }
      return false;
    };
    const visit = (x0, y0, sz) => {
      if (x0 >= LIM || y0 >= LIM || x0 + sz <= -LIM || y0 + sz <= -LIM) return;
      const d = Math.hypot(Math.max(FG.x0 - (x0 + sz), 0, x0 - FX1), Math.max(FG.y0 - (y0 + sz), 0, y0 - FY1));
      const maxS = d <= 0 ? 16 : Math.min(MAXC, 2 ** Math.floor(Math.log2(Math.max(4, d / 4))));
      if (sz > 2 && (sz > maxS || (d <= 0 && padNear(x0, y0, sz)) || coarseMiss(x0, y0, sz, TOL(d)))) { const h = sz / 2; visit(x0, y0, h); visit(x0 + h, y0, h); visit(x0, y0 + h, h); visit(x0 + h, y0 + h, h); }
      else leaves.push([x0, y0, sz]);
    };
    // tolerance grows with distance (≈0.2° of view): sharp at the house, the bluff and river banks still read at 300–1,500 ft
    const TOL = SITE ? (d) => (d <= 0 ? 0.15 : 0.3 + d * 0.005) : (d) => 0.08 + d * 0.004;
    visit(QX0, QX0, QS);
    // vertices shared by key; a cell with a finer neighbour is fanned from its centre through every vertex on its edges,
    // so neighbouring cells share their edges exactly (no T-junction cracks)
    const KEY = (x, y) => (x + 8192) * 32768 + (y + 8192), vid = new Map(), P3 = [], UV = [], idx = [];
    const V = (x, y) => { const k = KEY(x, y); let i = vid.get(k); if (i === undefined) { i = P3.length / 3; vid.set(k, i); P3.push(x, farZ(x, y) - 0.04, y); UV.push(x, y); } return i; };
    const corner = new Set(); for (const [x0, y0, sz] of leaves) for (const [x, y] of [[x0, y0], [x0 + sz, y0], [x0, y0 + sz], [x0 + sz, y0 + sz]]) corner.add(KEY(x, y));
    for (const [x0, y0, sz] of leaves) {
      const ring = []; let extra = false;
      const edge = (xa, ya, dx, dy) => { ring.push([xa, ya]); for (let t = 2; t < sz; t += 2) { const x = xa + dx * t, y = ya + dy * t; if (corner.has(KEY(x, y))) { ring.push([x, y]); extra = true; } } };
      edge(x0, y0, 0, 1); edge(x0, y0 + sz, 1, 0); edge(x0 + sz, y0 + sz, 0, -1); edge(x0 + sz, y0, -1, 0);
      if (!extra) { const a = V(x0, y0), b2 = V(x0 + sz, y0), c = V(x0, y0 + sz), d = V(x0 + sz, y0 + sz); idx.push(a, c, b2, b2, c, d); continue; }
      const c0 = V(x0 + sz / 2, y0 + sz / 2), r = ring.map(([x, y]) => V(x, y));
      for (let i = 0; i < r.length; i++) idx.push(c0, r[i], r[(i + 1) % r.length]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P3, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(idx); g.computeVertexNormals();
    if (SITE) { // land type per vertex for the terrain shader: ft from the built area (box of the designed pads), level of the
      // nearest river water and ft to it (from the water mask; far from water: 1,000 ft under the vertex, so no shelf)
      let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
      for (let j = 0; j < FG.ny; j++) for (let i = 0; i < FG.nx; i++) if (!isNaN(PADM[j * FG.nx + i])) { const x = FG.x0 + i * FG.s, y = FG.y0 + j * FG.s; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
      const AL = new Float32Array(P3.length);
      for (let v = 0; v < P3.length; v += 3) { const x = P3[v], y = P3[v + 2], [dw, lv] = SITE.toWater(x, y);
        AL[v] = Math.hypot(Math.max(bx0 - x, 0, x - bx1), Math.max(by0 - y, 0, y - by1)); AL[v + 1] = lv === lv ? lv : P3[v + 1] - 1000; AL[v + 2] = Math.min(dw, 5000); }
      g.setAttribute("aLand", new THREE.Float32BufferAttribute(AL, 3)); Q.builtBox = [bx0, by0, bx1, by1];
    }
    const m = new THREE.Mesh(g, SITE ? M.terrain : M.grass); m.receiveShadow = true; m.name = "terrain";
    G.site.add(pick(m, SITE ? `Terrain · terrain near the house adjusted to meet the design grading; bluff, river and surroundings from USGS lidar · lot grade from the sheet 2 survey contours (survey by others); surroundings USGS 3DEP 1 m lidar, 2018 (bare earth), registered to the survey ${REGTXT} (RMS misfit ${REG.rms_ft ?? (SITE.misfit ? SITE.misfit.rms.toFixed(1) : "?")} ft) · ${SITE_NOTE}`
      : "Lot 232R · grade on the lot from the sheet 2 survey contours (survey by others); land beyond the survey is illustrative, not elevation data"));
    G.site.userData.terrain = m;
    Q.tTerrain = Math.round(performance.now() - tT0); Q.terrainCells = leaves.length;
    if (SITE) { // the Guadalupe: water surface at the lidar's hydro-flattened level, smoothed along the channel
      const rg = SITE.riverGeometry(LIM), rm = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.86, depthWrite: false, clearcoat: 0.12, clearcoatRoughness: 0.15, specularIntensity: 0.35, envMapIntensity: 0.2 });
      rm.userData.envK = 0.2; rm.userData.river = true; // clear jade green, deep in the channel, lighter over the limestone shelf at the banks (vertex colour); the sky held back
      const rv = new THREE.Mesh(rg, rm); rv.name = "river"; rv.renderOrder = 3; rv.receiveShadow = true;
      G.site.add(pick(rv, "Guadalupe River · surface from USGS 3DEP lidar (2018), hydro-flattened"));
      G.site.userData.river = rv;
    }
    G.site.userData.site = SITE;
    // driveway, island, pool deck
    const flat = (polys, mat, z, label, grp = G.landscape, q = null) => {
      const b = new Buf();
      for (const poly of polys) {
        const t = THREE.ShapeUtils.triangulateShape(poly.map(([x, y]) => new THREE.Vector2(x, y)), []);
        for (const [a, bb, c] of t) { // split long triangles so a curved surface (drive levels) follows z(p) closely
          const stack = [[poly[a], poly[bb], poly[c]]];
          while (stack.length) {
            const [A, Bp, C] = stack.pop();
            const e = [[A, Bp, C], [Bp, C, A], [C, A, Bp]].map(([p, q, r]) => [Math.hypot(q[0] - p[0], q[1] - p[1]), p, q, r]).sort((m1, m2) => m2[0] - m1[0])[0];
            if (e[0] > 6) { const [, p, q, r] = e, mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; stack.push([p, mid, r], [mid, q, r]); continue; }
            b.tri(P(A[0], A[1], z(A)), P(Bp[0], Bp[1], z(Bp)), P(C[0], C[1], z(C)), A, Bp, C, V3(0, 1, 0));
          }
        }
        if (q) Q[q] += polyArea(poly);
      }
      const mm = addMesh(grp, b.geo(), mat, label, { cast: false }); return mm;
    };
    const flatR = (pd, mat, label, lift = 0.03) => { // a landscape surface with holes, following its pad's z
      const b = new Buf(), [ext, ...holes] = pd.rings, all = [ext, ...holes].flat();
      const t = THREE.ShapeUtils.triangulateShape(ext.map(([x, y]) => new THREE.Vector2(x, y)), holes.map((h) => h.map(([x, y]) => new THREE.Vector2(x, y))));
      for (const [a, bb, c] of t) {
        const stack = [[all[a], all[bb], all[c]]];
        while (stack.length) {
          const [A, Bp, C] = stack.pop();
          const e = [[A, Bp, C], [Bp, C, A], [C, A, Bp]].map(([p, q, r]) => [Math.hypot(q[0] - p[0], q[1] - p[1]), p, q, r]).sort((m1, m2) => m2[0] - m1[0])[0];
          if (e[0] > 5) { const [, p, q, r] = e, mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; stack.push([p, mid, r], [mid, q, r]); continue; }
          b.tri(P(A[0], A[1], pd.z(...A) + lift), P(Bp[0], Bp[1], pd.z(...Bp) + lift), P(C[0], C[1], pd.z(...C) + lift), A, Bp, C, V3(0, 1, 0));
        }
      }
      return b;
    };
    const SM = LSX.siteMaterials();
    const lctx = { P, V3, Buf, boxFaces, addMesh, pick, G, M, Q, SM, model, ground, natural, inPoly, polyArea, ringsIn, surfZ: (x, y) => { for (const pd of landPads) if (ringsIn(pd.rings, x, y)) return pd.z(x, y) + 0.05; return ground(x, y); },
      landAt: (x, y) => landPads.find((pd) => ringsIn(pd.rings, x, y)) || null,
      landPads, farZ: G.site.userData.farZ, site: SITE,
      blockRects: [[-77.2, -51.7, -69.3, -36.8], [-69.3, -51.7, -67.9, -50.9], [-69.3, -37.6, -67.9, -36.8]] }; // pool-equipment pad + its 5' screen walls (site equipment below)
    G.landscape.userData.q = { landAt: lctx.landAt, surfZ: lctx.surfZ, ground, natural, landPads }; // site queries (QC tools)
    if (LS) {
      const MAT = { drive: [M.drive, "Concrete driveway + motor court (Strata L1.0 layout)", "driveSF"], meadow: [SM.meadow, "Prairie / meadow planting · circle-drive island, hydromulch mix 1 (L5.1)", "landMeadowSF"], paving: [SM.paving, "Sawn limestone paving · entry walk + motor-court landing (L5.1, L6.0)", "landPaveSF"],
        turf: [M.turf, "Artificial turf walking zones · rear terraces (L5.2)", "landTurfSF"], putting: [M.putting, "Putting green (L5.2)", "landPuttSF"], mulch: [M.mulch, "Planting bed · Texas native hardwood mulch with shrubs/perennials (L5.x)", "landBedSF"], lawn: [M.lawn, "Zoysia lawn (L5.2)", "landLawnSF"],
        gravel: [SM.gravel, "Washed river gravel bed under the west entry pavers (L5.1)", "landGravelSF"] };
      const bufs2 = {};
      for (const pd of landPads) { const k = pd.land; if (!MAT[k]) continue; (bufs2[k] = bufs2[k] || []).push(flatR(pd, null, null, k === "drive" ? 0.02 : 0.05)); const a = polyArea(pd.rings[0]) - pd.rings.slice(1).reduce((s2, h) => s2 + polyArea(h), 0); if (MAT[k][2]) Q[MAT[k][2]] = (Q[MAT[k][2]] || 0) + a; }
      // edge of every landscape surface down into the grade beside it, so no surface floats on a dark slit where the graded
      // ground meets it a few inches lower: hard surfaces get their vertical slab edge (set 1" in, behind any wall face at
      // the edge); beds, turf and lawn roll down to grade over a short bevel; raised-bed curbs need neither
      // (a turf terrace edge over a drop into open grade gets the plan's boulder edge instead, built with the walls below)
      for (const pd of landPads) {
        const k = pd.land; if (!MAT[k] || pd.wall === "block") continue; const lift = k === "drive" ? 0.02 : 0.05, sk = new Buf(), hard = k === "drive" || k === "paving" || k === "gravel";
        for (const rg of pd.rings) for (let e = 0, f = rg.length - 1; e < rg.length; f = e++) {
          const [ax, ay] = rg[f], [bx, by] = rg[e], L = Math.hypot(bx - ax, by - ay); if (L < 0.02) continue;
          const n = Math.max(1, Math.ceil(L / 2)), ux = (bx - ax) / L, uy = (by - ay) / L, mx = (ax + bx) / 2, my = (ay + by) / 2;
          const o = ringsIn(pd.rings, mx - uy * 0.3, my + ux * 0.3) ? [uy, -ux] : [-uy, ux];
          for (let s = 0; s < n; s++) {
            const p0 = [ax + (bx - ax) * s / n, ay + (by - ay) * s / n], p1 = [ax + (bx - ax) * (s + 1) / n, ay + (by - ay) * (s + 1) / n], pm = [(p0[0] + p1[0]) / 2 + o[0] * 0.6, (p0[1] + p1[1]) / 2 + o[1] * 0.6];
            const nb = landPads.find((q) => q !== pd && ringsIn(q.rings, pm[0], pm[1]));
            const t0 = pd.z(...p0) + lift, t1 = pd.z(...p1) + lift;
            if (nb && nb.z(...pm) + 0.04 >= Math.min(t0, t1) - 0.02) continue; // abuts a surface at the same level or higher
            if (k === "turf" && turfBoulders(pd, p0, p1, o)) continue; // boulder edge here (built with the walls below)
            const s0 = p0[0] * ux + p0[1] * uy, s1 = p1[0] * ux + p1[1] * uy;
            if (hard) {
              const b0 = Math.min(ground(p0[0] + o[0] * 0.5, p0[1] + o[1] * 0.5), ground(...p0)) - 0.15, b1 = Math.min(ground(p1[0] + o[0] * 0.5, p1[1] + o[1] * 0.5), ground(...p1)) - 0.15;
              if (t0 - b0 < 0.06 && t1 - b1 < 0.06) continue;
              const q0 = [p0[0] - o[0] * 0.08, p0[1] - o[1] * 0.08], q1 = [p1[0] - o[0] * 0.08, p1[1] - o[1] * 0.08];
              sk.quad(P(...q0, b0), P(...q1, b1), P(...q1, t1), P(...q0, t0), [s0, b0], [s1, b1], [s1, t1], [s0, t0], V3(o[0], 0, o[1]));
            } else {
              const g0 = ground(...p0), g1 = ground(...p1); if (t0 - g0 < 0.06 && t1 - g1 < 0.06) continue;
              const w0 = Math.min(2.4, 0.45 + (t0 - g0) * 2), w1 = Math.min(2.4, 0.45 + (t1 - g1) * 2), /* a 2:1 roll-off, not a raw face */ e0 = [p0[0] + o[0] * w0, p0[1] + o[1] * w0], e1 = [p1[0] + o[0] * w1, p1[1] + o[1] * w1];
              const b0 = ground(...e0) - 0.15, b1 = ground(...e1) - 0.15; // toe tucked under the grade: a clean line where they meet
              sk.quad(P(...e0, b0), P(...e1, b1), P(...p1, t1), P(...p0, t0), e0, e1, p1, p0, V3(o[0] * 0.5, 0.85, o[1] * 0.5));
            }
          }
        }
        // artificial turf / putting greens stop at their edge restraint; the bank below them is planting soil, not a green wall
        const kk = k === "turf" || k === "putting" ? "mulch" : k;
        if (sk.p.length) (bufs2[kk] = bufs2[kk] || []).push(sk);
      }
      for (const [k, list] of Object.entries(bufs2)) { const all = new Buf(); for (const b of list) { all.p.push(...b.p); all.n.push(...b.n); all.uv.push(...b.uv); } addMesh(G.landscape, all.geo(), MAT[k][0], MAT[k][1], { cast: false }); }
    } else {
      flat(model.site.drive, M.drive, (p) => driveZ(p[0], p[1]) + 0.02, "Concrete driveway + motor court · ≈8,600 SF (sheet 2 IC plan)", G.landscape, "driveSF");
      flat(model.site.island, M.grass, (p) => driveZ(p[0], p[1]) + 0.1, "Circle-drive island");
    }
    const pl = model.site.pool;
    // pool (Strata L0.0 / L5.2 governs): stepped interior, sawn-limestone deck + coping, feature wall / spillway, deck stairs, pots
    const { DECK } = LSX.buildPool(lctx);
    const [sx0, sy0, sx1, sy1] = pl.spa.outer, [ix0, iy0, ix1, iy1] = pl.spa.inner;
    // raised spa (sheet 3): a hollow stone shell with coping, a tiled basin, a perimeter bench and water near the rim
    const spa = new Buf(), cop = new Buf(), basin = new Buf(), RIM = DECK + 1.6, WL = RIM - 0.35, FLOOR = RIM - 4.0, BENCH = RIM - 2.2;
    const wallBox = (x0, y0, x1, y1) => boxFaces(spa, spa, spa, spa, (x0 + x1) / 2, (y0 + y1) / 2, [1, 0], x1 - x0, y1 - y0, DECK - 0.45, RIM - 0.17, null);
    wallBox(sx0, sy0, sx1, iy0); wallBox(sx0, iy1, sx1, sy1); wallBox(sx0, iy0, ix0, iy1); wallBox(ix1, iy0, sx1, iy1);
    addMesh(G.landscape, spa.geo(), M.stone, "Raised spa · stone veneer shell, SE corner of the pool (Strata L0.0 / L5.2)");
    const ov = 0.12; // coping overhangs the stone by 1½"
    const copBox = (x0, y0, x1, y1) => boxFaces(cop, cop, cop, cop, (x0 + x1) / 2, (y0 + y1) / 2, [1, 0], x1 - x0, y1 - y0, RIM - 0.17, RIM, null);
    copBox(sx0 - ov, sy0 - ov, sx1 + ov, iy0); copBox(sx0 - ov, iy1, sx1 + ov, sy1 + ov); copBox(sx0 - ov, iy0, ix0, iy1); copBox(ix1, iy0, sx1 + ov, iy1);
    addMesh(G.landscape, cop.geo(), SM.coping, "Spa coping · sawn limestone");
    // basin: tiled inner walls and floor, a 1'-6" bench step around the inside
    const B4 = [[ix0, iy0], [ix1, iy0], [ix1, iy1], [ix0, iy1]];
    for (let i = 0, j = 3; i < 4; j = i++) { const [x0, y0] = B4[j], [x1, y1] = B4[i]; basin.quad(P(x0, y0, FLOOR), P(x1, y1, FLOOR), P(x1, y1, RIM - 0.17), P(x0, y0, RIM - 0.17), [0, 0], [1, 0], [1, 1], [0, 1], null); }
    basin.quad(P(ix0, iy0, FLOOR), P(ix1, iy0, FLOOR), P(ix1, iy1, FLOOR), P(ix0, iy1, FLOOR), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, 1, 0));
    const bw2 = 1.5; for (const [x0, y0, x1, y1] of [[ix0, iy0, ix1, iy0 + bw2], [ix0, iy1 - bw2, ix1, iy1], [ix0, iy0 + bw2, ix0 + bw2, iy1 - bw2], [ix1 - bw2, iy0 + bw2, ix1, iy1 - bw2]]) boxFaces(basin, basin, basin, basin, (x0 + x1) / 2, (y0 + y1) / 2, [1, 0], x1 - x0, y1 - y0, FLOOR, BENCH, null);
    addMesh(G.landscape, basin.geo(), M.poolTile, "Spa basin · tile, perimeter bench", { cast: false });
    const sw = new Buf(); sw.quad(P(ix0, iy0, WL), P(ix1, iy0, WL), P(ix1, iy1, WL), P(ix0, iy1, WL), [ix0, iy0], [ix1, iy0], [ix1, iy1], [ix0, iy1], V3(0, 1, 0));
    // spillover: a sheet of water from the spa rim into the pool along the shared (north) wall
    sw.quad(P(ix0 + 1, sy0 - 0.06, WL - 0.1), P(ix1 - 1, sy0 - 0.06, WL - 0.1), P(ix1 - 1, sy0 - 0.06, DECK - 0.45), P(ix0 + 1, sy0 - 0.06, DECK - 0.45), [0, 0], [1, 0], [1, 1], [0, 1], V3(0, 0, -1));
    const spw = addMesh(G.landscape, sw.geo(), M.water, `Spa · ≈${Math.round((ix1 - ix0) * (iy1 - iy0))} SF water, raised 1'-7" above the deck, spills into the pool (Strata L0.0 / L5.2)`, { cast: false }); if (spw) spw.renderOrder = 4;
    // ---- slab-on-grade perimeter (house + porches/patios, detached garage) ----
    // The perimeter grade beam is 12" wide and runs down to at least 1'-0" below the lowest finished grade beside it at
    // every point (sampled every foot), so where the lot falls away it becomes a stem wall. It is a closed solid with the
    // slab (top, underside), so the fill under the slab is never seen. Finished stages face it (flush with the wall
    // cladding above, or ¾" proud of the bare slab edge at porches / patios):
    // stone under stone walls and where the grade falls away > 8" (as the retaining logic below), else the exposed
    // concrete slab edge. Retaining / curb faces below also run ≥ 1' into the lowest grade beside them (footA).
    const finC = new Map(), finZ = (x, y) => { // lowest finished surface at a point (terrain mesh or landscape surface), on a 3" lattice
      const i = Math.round(x * 4), j = Math.round(y * 4), k = i * 65536 + j; let z = finC.get(k);
      if (z === undefined) { const qx = i / 4, qy = j / 4; z = Math.min(ground(qx, qy) - 0.04, lctx.surfZ(qx, qy) - 0.05); finC.set(k, z); }
      return z; };
    const lowNear = (x, y, o) => { let g = finZ(x, y); for (const d of [0.1, 0.4, 0.8, 1.5, 2.5, 4]) for (const t of [-0.5, 0, 0.5]) g = Math.min(g, finZ(x + o[0] * d - o[1] * t, y + o[1] * d + o[0] * t)); return g; }; // also ½' either way along the edge
    const footA = (p, o, g) => Math.min(g - 0.3, lowNear(p[0], p[1], o) - 1.0); // bottom of a retaining / curb face (≥ 1' into grade)
    const visZ = (x, y) => { const nb = pads.find((q) => !q.slab && q.z && ringsIn(q.rings, x, y)); return nb ? nb.z(x, y) : ground(x, y); }; // the grade you see
    {
      const stem = new Buf(), skS = new Buf(), skC = new Buf(), under = new Buf();
      const BW = 1.0, SKO = 0.06;
      // under a clad wall the facing runs flush with the cladding above (stone veneer continues down to grade)
      const extW = [...model.walls.filter((w) => w.ext && w.lvl === 1), ...model.garage.walls.map((w) => ({ ...w, mat: "stone" }))];
      const venAt = (x, y, o) => { for (const w of extW) if (inPoly(x - o[0] * 0.12, y - o[1] * 0.12, w.poly)) return w.mat === "siding" ? VEN_SIDING : VEN_STONE; return SKO; };
      const ring = (poly, top, soffit, inside) => {
        const N = poly.length, E = [];
        for (let i = 0; i < N; i++) { // edges i → i+1 with their outward normal
          const a = poly[i], b = poly[(i + 1) % N], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-4) continue;
          const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k = Math.min(0.2, L / 3);
          const o = inside(m[0] - u[1] * k, m[1] + u[0] * k) ? [u[1], -u[0]] : [-u[1], u[0]];
          E.push({ a, b, L, u, o });
        }
        const M2 = E.length;
        for (let e = 0; e < M2; e++) { // each vertex: mitred skirt offset and a bottom low enough for both edges that meet there
          const p = E[(e + M2 - 1) % M2], q = E[e], d = 1 + p.o[0] * q.o[0] + p.o[1] * q.o[1];
          const mo = d > 0.3 ? [(p.o[0] + q.o[0]) / d, (p.o[1] + q.o[1]) / d] : [q.o[0], q.o[1]];
          q.mA = mo; q.zA = Math.min(lowNear(q.a[0], q.a[1], p.o), lowNear(q.a[0], q.a[1], q.o), lowNear(q.a[0], q.a[1], [mo[0] / Math.hypot(...mo), mo[1] / Math.hypot(...mo)]));
          p.mB = mo; p.zB = q.zA; q.vA = p.vB = Math.max(venAt(q.a[0], q.a[1], p.o), venAt(q.a[0], q.a[1], q.o));
        }
        for (const ed of E) {
          const { a, L, u, o } = ed, n = Math.max(1, Math.ceil(L)), pts = [];
          for (let k = 0; k <= n; k++) {
            const t = (k / n) * L, x = a[0] + u[0] * t, y = a[1] + u[1] * t;
            const g = k === 0 ? ed.zA : k === n ? ed.zB : lowNear(x, y, o), off = k === 0 ? ed.mA : k === n ? ed.mB : o, v = k === 0 ? ed.vA : k === n ? ed.vB : venAt(x, y, o);
            pts.push({ x, y, s: x * u[0] + y * u[1], zb: Math.min(top - 2.5, g - 1.1), v, sx: x + off[0] * v, sy: y + off[1] * v, drop: -0.15 - visZ(x + o[0] * 1.2, y + o[1] * 1.2) });
          }
          const ns = pts.filter((q) => q.v === VEN_STONE).length, drop = pts.reduce((t, q) => t + q.drop, 0) / pts.length;
          const sk = ns * 2 > pts.length || drop > 0.7 ? skS : skC, zt = top; // one facing per edge: stone under stone walls and where the lot falls away (> 8"), else the exposed slab edge
          for (let k = 0; k < n; k++) {
            const A = pts[k], Bq = pts[k + 1], ai = [A.x - o[0] * BW, A.y - o[1] * BW], bi = [Bq.x - o[0] * BW, Bq.y - o[1] * BW], on = V3(o[0], 0, o[1]);
            stem.quad(P(A.x, A.y, A.zb), P(Bq.x, Bq.y, Bq.zb), P(Bq.x, Bq.y, top), P(A.x, A.y, top), [A.s, A.zb], [Bq.s, Bq.zb], [Bq.s, top], [A.s, top], on); // outer face, flush with the slab edge
            stem.quad(P(...ai, A.zb), P(...bi, Bq.zb), P(...bi, soffit), P(...ai, soffit), [A.s, A.zb], [Bq.s, Bq.zb], [Bq.s, soffit], [A.s, soffit], V3(-o[0], 0, -o[1])); // inner face
            stem.quad(P(A.x, A.y, A.zb), P(Bq.x, Bq.y, Bq.zb), P(...bi, Bq.zb), P(...ai, A.zb), [A.x, A.y], [Bq.x, Bq.y], [bi[0], bi[1]], [ai[0], ai[1]], V3(0, -1, 0)); // footing
            sk.quad(P(A.sx, A.sy, A.zb + 0.3), P(Bq.sx, Bq.sy, Bq.zb + 0.3), P(Bq.sx, Bq.sy, zt), P(A.sx, A.sy, zt), [A.s, A.zb], [Bq.s, Bq.zb], [Bq.s, zt], [A.s, zt], on);
            sk.quad(P(A.x, A.y, zt), P(Bq.x, Bq.y, zt), P(Bq.sx, Bq.sy, zt), P(A.sx, A.sy, zt), [A.x, A.y], [Bq.x, Bq.y], [Bq.sx, Bq.sy], [A.sx, A.sy], V3(0, 1, 0));
          }
        }
      };
      for (const poly of slabPolys) {
        ring(poly, 0.0, -0.38, (x, y) => inPoly(x, y, poly));
        for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(poly.map(([x, y]) => new THREE.Vector2(x, y)), [])) // slab soffit: closes the solid
          under.tri(P(poly[a][0], poly[a][1], -0.38), P(poly[b][0], poly[b][1], -0.38), P(poly[c][0], poly[c][1], -0.38), poly[a], poly[b], poly[c], V3(0, -1, 0));
      }
      { const GBr = [[GBx[0], GBx[1]], [GBx[2], GBx[1]], [GBx[2], GBx[3]], [GBx[0], GBx[3]]];
        ring(GBr, 0.0, -0.33, (x, y) => inPoly(x, y, GBr));
        under.quad(P(GBx[0], GBx[1], -0.33), P(GBx[2], GBx[1], -0.33), P(GBx[2], GBx[3], -0.33), P(GBx[0], GBx[3], -0.33), [GBx[0], GBx[1]], [GBx[2], GBx[1]], [GBx[2], GBx[3]], [GBx[0], GBx[3]], V3(0, -1, 0)); }
      addMesh(G.foundation, stem.geo(), M.beamConc, "Perimeter grade beam / stem wall");
      addMesh(G.foundation, under.geo(), M.beamConc, "Slab underside on compacted fill", { cast: false });
      const sm = addMesh(G.exterior, skS.geo(), M.stone, "Stone-faced foundation");
      const cm = addMesh(G.exterior, skC.geo(), M.slab, "Exposed slab edge");
      for (const m of [sm, cm]) if (m) { m.material = m.material.clone(); m.material.side = THREE.DoubleSide; }
    }
    // stone foundation (house, pool terrace) and concrete retaining walls (garage pad, built-up motor court) down to grade
    const pl2 = new Buf(), rw = new Buf(), bw = new Buf();
    const blk = new Buf(), dkw = new Buf(), bedw = new Buf(), bSegs = [];
    for (const pd of pads) for (const poly of pd.rings) {
      if (pd.wall === "none") continue;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [x0, y0] = poly[j], [x1, y1] = poly[i], L = Math.hypot(x1 - x0, y1 - y0); if (L < 0.05) continue;
        const n = Math.max(1, Math.ceil(L / 2)), ux = (x1 - x0) / L, uy = (y1 - y0) / L;
        for (let k = 0; k < n; k++) {
          const a = [x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n], b = [x0 + ((x1 - x0) * (k + 1)) / n, y0 + ((y1 - y0) * (k + 1)) / n];
          const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          // the outside of this edge: the side that is not in the pad
          const o = ringsIn(pd.rings, m[0] - uy * 0.4, m[1] + ux * 0.4) ? [uy, -ux] : [-uy, ux];
          const outside = (p) => [p[0] + o[0] * 1.2, p[1] + o[1] * 1.2];
          const nb = pads.find((q) => q !== pd && ringsIn(q.rings, ...outside(m)));
          const za = pd.z(...a), zb = pd.z(...b);
          let ga, gb;
          const curb = pd.wall === "block"; // a raised-bed curb runs all round, even where the next pad is only a little lower
          if (nb && nb.slope && !curb && !(pd.land === "turf" && turfBoulders(pd, a, b, o))) continue; // boulder bands / planted banks take up the grade change themselves (unless a turf edge still stands over them)
          if (nb && nb.slope && !curb) { ga = nb.z(...outside(a)); gb = nb.z(...outside(b)); } else
          if (nb && !(nb.slope && curb)) { ga = nb.z(...outside(a)); gb = nb.z(...outside(b)); if (curb ? ga > za + 0.3 || gb > zb + 0.3 : za - ga < 0.6 && zb - gb < 0.6) continue; } // a lower pad next door: wall down to it
          else {
            if (pd.land && pd.wall !== "block" && !wallEdge(...m) && !turfDrop(pd, a, b, o)) continue; // graded slope here, no wall on the plan
            ga = pd.land ? ground(...outside(a)) : Math.min(natural(...outside(a)), ground(...outside(a))); gb = pd.land ? ground(...outside(b)) : Math.min(natural(...outside(b)), ground(...outside(b)));
            if (za - ga < (pd.wall === "block" ? -0.2 : 0.7) && zb - gb < (pd.wall === "block" ? -0.2 : 0.7)) continue;
          }
          if (pd.wall === "block") { // raised-bed curb: outer face down into grade, an 8" cap 3" above the mulch, inner lip
            const ti = 0.67, za2 = za + 0.25, zb2 = zb + 0.25, ia = [a[0] - o[0] * ti, a[1] - o[1] * ti], ib = [b[0] - o[0] * ti, b[1] - o[1] * ti], s0 = a[0] * ux + a[1] * uy, s1 = s0 + L / n;
            bedw.quad(P(a[0], a[1], footA(a, o, Math.min(ga, za))), P(b[0], b[1], footA(b, o, Math.min(gb, zb))), P(b[0], b[1], zb2), P(a[0], a[1], za2), [s0, ga], [s1, gb], [s1, zb2], [s0, za2], V3(o[0], 0, o[1]));
            bedw.quad(P(a[0], a[1], za2), P(b[0], b[1], zb2), P(ib[0], ib[1], zb2), P(ia[0], ia[1], za2), [a[0], a[1]], [b[0], b[1]], [ib[0], ib[1]], [ia[0], ia[1]], V3(0, 1, 0));
            bedw.quad(P(ia[0], ia[1], za - 0.1), P(ib[0], ib[1], zb - 0.1), P(ib[0], ib[1], zb2), P(ia[0], ia[1], za2), [s0, za], [s1, zb], [s1, zb2], [s0, za2], V3(-o[0], 0, -o[1]));
            Q.landWallSF = (Q.landWallSF || 0) + (L / n) * Math.max(0, (za - ga + zb - gb) / 2 + 0.25); Q.bedCurbSF = (Q.bedCurbSF || 0) + (L / n) * Math.max(0, (za - ga + zb - gb) / 2 + 0.25);
            continue;
          }
          const inDeck = m[0] > -24 && m[0] < 58.5 && m[1] > -53.5 && m[1] < -23; // pool-terrace retaining face: sawn limestone block (L5.2)
          const buf = pd.wall === "stone" ? (inDeck ? dkw : pl2) : pd.wall === "boulder" ? bw : m[0] < -108 && m[1] > 10 && m[1] < 85 ? blk : rw, s0 = a[0] * ux + a[1] * uy, s1 = s0 + L / n; // detached-garage pad: limestone block (L5.1)
          if (pd.wall === "boulder") { const f = (L / n) * Math.max(0, (za - ga + zb - gb) / 2); Q.landWallSF = (Q.landWallSF || 0) + f; Q.edgeWallSF = (Q.edgeWallSF || 0) + f; }
          if (pd.wall === "boulder") { bSegs.push([a, b, za, zb, ga, gb, o]); continue; } // dry-stacked pancake boulders, built in landscape.js
          if (pd.wall === "stone") Q.plinthSF += (L / n) * Math.max(0, (za - ga + zb - gb) / 2);
          if (pd.slab) continue; // house slab: its stem wall + stone skirt follow the grade all round (built above)
          if (buf === rw) { // cast-in-place concrete wall, 8" thick, its top a 6" curb above the drive it holds up
            const ti = 0.67, ta = za + 0.5, tb = zb + 0.5, ia = [a[0] - o[0] * ti, a[1] - o[1] * ti], ib = [b[0] - o[0] * ti, b[1] - o[1] * ti], fa = footA(a, o, Math.min(ga, za)), fb = footA(b, o, Math.min(gb, zb));
            rw.quad(P(a[0], a[1], fa), P(b[0], b[1], fb), P(b[0], b[1], tb), P(a[0], a[1], ta), [s0, fa], [s1, fb], [s1, tb], [s0, ta], V3(o[0], 0, o[1]));
            rw.quad(P(a[0], a[1], ta), P(b[0], b[1], tb), P(ib[0], ib[1], tb), P(ia[0], ia[1], ta), [a[0], a[1]], [b[0], b[1]], [ib[0], ib[1]], [ia[0], ia[1]], V3(0, 1, 0));
            rw.quad(P(ia[0], ia[1], za - 0.1), P(ib[0], ib[1], zb - 0.1), P(ib[0], ib[1], tb), P(ia[0], ia[1], ta), [s0, za], [s1, zb], [s1, tb], [s0, ta], V3(-o[0], 0, -o[1]));
            continue;
          }
          buf.quad(P(a[0], a[1], footA(a, o, Math.min(ga, za))), P(b[0], b[1], footA(b, o, Math.min(gb, zb))), P(b[0], b[1], zb + 0.08), P(a[0], a[1], za + 0.08), [s0, ga], [s1, gb], [s1, zb], [s0, za], null);
        }
      }
    }
    if (pl2.p.length) { const mm = new THREE.Mesh(pl2.geo(), M.stone.clone()); mm.material.side = THREE.DoubleSide; mm.castShadow = true; mm.receiveShadow = true; G.site.add(pick(mm, "Stone-faced foundation where the lot falls away toward the river (sheets 5-6)")); }
    if (bw.p.length) { const mm = new THREE.Mesh(bw.geo(), M.boulder); mm.castShadow = true; mm.receiveShadow = true; G.landscape.add(pick(mm, "Limestone boulder / block retaining wall (Strata L4.0 details 3-5)")); }
    if (rw.p.length) { const mm = new THREE.Mesh(rw.geo(), M.conc.clone()); mm.material.side = THREE.DoubleSide; mm.material.color.setHex(0xc9c6bf); /* cast-in-place grey, a shade off the broom-finished drive */ mm.castShadow = true; mm.receiveShadow = true; G.site.add(pick(mm, "Retaining wall · built-up motor court (sheets 5-7)")); }
    if (dkw.p.length) { const mm = new THREE.Mesh(dkw.geo(), SM.block.clone()); mm.material.side = THREE.DoubleSide; mm.castShadow = true; mm.receiveShadow = true; G.site.add(pick(mm, "Pool terrace retaining face · sawn limestone block (Strata L5.2)")); }
    if (bedw.p.length) { const mm = new THREE.Mesh(bedw.geo(), SM.block.clone()); mm.material.side = THREE.DoubleSide; mm.castShadow = true; mm.receiveShadow = true; G.landscape.add(pick(mm, "Raised planting bed curb · sawn limestone block, 18\" above the walking zone (Strata L5.2)")); }
    if (blk.p.length) { const mm = new THREE.Mesh(blk.geo(), SM.block.clone()); mm.material.side = THREE.DoubleSide; mm.castShadow = true; mm.receiveShadow = true; G.landscape.add(pick(mm, "Limestone block retaining wall · detached-garage pad, T.O.W. 987.5' (L5.1)")); }
    Q.trees = 0;
    // ---- landscape plan (L5.1 / L5.2 / L2.0 / L6.0): boulder walls, planting by species, meadow, hardscape features ----
    if (LS) {
      const tL0 = performance.now();
      LSX.buildBands(lctx, landPads.filter((p) => p.land === "band"), bSegs);
      LSX.buildPlanting(lctx, (LS.plants || []).filter((q) => !model.hvac.condensers.some(([cx, cy]) => Math.abs(q.x - cx) < 2.4 && Math.abs(q.y - cy) < 2.4)), TX.leaves(77), TX.leaves(91, true)); // nothing planted on an A/C pad
      LSX.buildMeadow(lctx, landPads.filter((p) => p.land === "meadow"), TX.leaves(91, true));
      LSX.buildFeatures(lctx);
      LSX.buildSurroundings(lctx, TX.leaves(77));
      Q.tLand = Math.round(performance.now() - tL0);
    }
    // site/landscape materials made here (clones, site palette) get a measured sky share (a little above the 0.13 main.js gives H.M: the site palette is tuned for it); its
    // scene pass runs before the house is added to the scene, so these would otherwise keep envMapIntensity 1 and wash out
    const own = new Set(Object.values(M));
    for (const g of [G.site, G.landscape]) g.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m && m.isMeshStandardMaterial && !own.has(m) && !m.userData.river) { m.envMapIntensity = m.metalness > 0.3 ? 0.5 : m.transparent ? 0.45 : 0.35; m.userData.envK = m.envMapIntensity; } });
  }

  mark("site");
  const condPadTops = []; // condenser pad tops: the HVAC linesets start at the units on them
  /* ---- site equipment (sheets 2-4): A/C condensers on pads behind 4' stone screen walls, pool equipment pad behind
     5' screen walls, generator pad at the garage, water well and cistern (sheet 2) ---- */
  {
    const eqZ = (x, y) => { for (const pd of landPads) if (ringsIn(pd.rings, x, y)) return pd.z(x, y) + 0.02; return ground(x, y); };
    const scr = new Buf(), padB = new Buf();
    const screenWall = (x0, y0, x1, y1, h, label, baseZ = null) => { // height above the equipment pad it screens (or average grade)
      const L = Math.hypot(x1 - x0, y1 - y0), u = [(x1 - x0) / L, (y1 - y0) / L], cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      let zlo = 1e9, zsum = 0; for (let k = 0; k <= 4; k++) { const z = eqZ(x0 + (x1 - x0) * k / 4, y0 + (y1 - y0) * k / 4); zlo = Math.min(zlo, z); zsum += z / 5; }
      boxFaces(scr, scr, scr, scr, cx, cy, u, L, 0.67, zlo - 0.4, (baseZ ?? zsum) + h, null, true, scr);
      Q.screenWallLF = (Q.screenWallLF || 0) + L;
    };
    const pad = (x, y, w, d, t = 0.33) => { let z = -1e9, lo = 1e9; for (const [i, j] of [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1]]) { const g = eqZ(x + i * w / 2, y + j * d / 2); z = Math.max(z, g); lo = Math.min(lo, g); } boxFaces(padB, padB, padB, padB, x, y, [1, 0], w, d, lo - 0.4, z + t, null, true, padB); return z + t; }; // a pad on a slope stands on a formed concrete base down to grade
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2e31, roughness: 0.7, metalness: 0.4 });
    const add = (geo, mat, x, z, y, label, ry = 0) => { const mm = new THREE.Mesh(geo, mat); mm.position.set(x, z, y); mm.rotation.y = ry; mm.castShadow = true; mm.receiveShadow = true; G.exterior.add(pick(mm, label)); return mm; };
    // condensers: louvered coil box, corner posts, top with fan guard
    const padTops = [];
    model.hvac.condensers.forEach(([x, y], i) => {
      const z = pad(x, y, 3.6, 3.6); padTops[i] = z; condPadTops[i] = z; const lab = `A/C condenser ${i + 1} · heat pump on 4" concrete pad (sheet 3; unit size assumed)`;
      // installed product (js/extprod.js): louvered coil guard, eased corner posts, service panel + valves, fan grille
      const ck = new XP.Kit(); ck.putAll(XP.condenserParts(XP.prodMats(M)), x, y, z, [0, 1]); for (const mm of ck.meshes(pick, lab, G.exterior)) mm.castShadow = true;
    });
    // west A/C: the freestanding limestone utility screen wall is built with the landscape (L5.1), not here
    screenWall(64.4, 27.6, 70.8, 27.6, 4, "east A/C", padTops[3]);
    // pool equipment pad (sheet 3: x -76.6..-69.5) between two 5' stone screen walls; equipment by the pool contractor
    {
      const z = pad(-73.1, -44.1, 7.2, 12.6), lab = "Pool equipment · pumps, filter, heater, automation (selection by pool contractor; sizes assumed)";
      add(new THREE.BoxGeometry(2.4, 3.0, 2.0), M.unit, -73.6, z + 1.5, -40.2, lab); // heater
      add(new THREE.BoxGeometry(2.5, 0.12, 2.1), dark, -73.6, z + 3.06, -40.2, lab);
      add(new THREE.CylinderGeometry(0.85, 0.85, 3.4, 24), new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.5 }), -73.6, z + 1.7, -44.2, lab); // cartridge filter
      add(new THREE.SphereGeometry(0.85, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.5 }), -73.6, z + 3.4, -44.2, lab);
      for (const py of [-47.0, -48.6]) { // two variable-speed pumps
        add(new THREE.BoxGeometry(1.9, 1.0, 1.0), dark, -73.6, z + 0.6, py, lab);
        const mo = add(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 18), M.unit, -72.3, z + 0.75, py, lab); mo.rotation.z = Math.PI / 2;
      }
      add(new THREE.BoxGeometry(0.25, 2.2, 1.6), M.unit, -76.2, z + 3.2, -44.2, lab); // automation / timer panel on a post
      add(new THREE.BoxGeometry(0.2, 4.0, 0.2), dark, -76.2, z + 2.0, -44.2, lab);
      const pvc = new THREE.MeshStandardMaterial({ color: 0xf0f0ec, roughness: 0.6 });
      for (const [y0, y1] of [[-48.6, -44.2], [-44.2, -40.2]]) { const pp = add(new THREE.CylinderGeometry(0.11, 0.11, y1 - y0, 10), pvc, -74.9, z + 0.9, (y0 + y1) / 2, lab); pp.rotation.x = Math.PI / 2; }
      const pp = add(new THREE.CylinderGeometry(0.11, 0.11, 7.0, 10), pvc, -70.8, z + 0.9, -44.6, lab); pp.rotation.x = Math.PI / 2;
      for (const py of [-48.1, -41.1]) add(new THREE.CylinderGeometry(0.11, 0.11, 1.01, 10), pvc, -70.8, z + 0.5, py, lab); // header risers out of the pad (suction / return lines)
      for (const py of [-40.2, -48.6]) add(new THREE.CylinderGeometry(0.11, 0.11, 1.01, 10), pvc, -74.9, z + 0.5, py, lab); // equipment-side manifold risers
      screenWall(-77.2, -51.3, -67.9, -51.3, 5, "pool equipment", z); screenWall(-77.2, -37.2, -67.9, -37.2, 5, "pool equipment", z);
    }
    // generator pad on the north side of the garage (sheet 4 GENERATOR AREA; WP/GFI + disconnect at -125, 19.6)
    {
      const z = pad(-129.0, 17.2, 5.5, 3.2), lab = "Standby generator on concrete pad · GENERATOR AREA (sheet 4; unit by owner/electrician)";
      add(new THREE.BoxGeometry(4.0, 2.4, 2.1), new THREE.MeshStandardMaterial({ color: 0xbfc3bd, roughness: 0.45, metalness: 0.3 }), -129.0, z + 1.2, 17.2, lab);
      add(new THREE.BoxGeometry(4.1, 0.16, 2.2), dark, -129.0, z + 2.45, 17.2, lab);
    }
    // water well (wellhead + pitless cap) and rainwater cistern (≈11' dia.), sheet 2
    {
      const gw = eqZ(-170.1, 88.3);
      add(new THREE.BoxGeometry(2.2, 0.33, 2.2), M.conc, -170.1, gw + 0.1, 88.3, "Water well · wellhead on pad (sheet 2)");
      add(new THREE.CylinderGeometry(0.28, 0.28, 1.6, 16), M.unit, -170.1, gw + 1.0, 88.3, "Water well · wellhead on pad (sheet 2)");
      add(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 16), dark, -170.1, gw + 1.85, 88.3, "Water well · wellhead on pad (sheet 2)");
      const gc = eqZ(-200.0, 103.0), cl = "Rainwater cistern · ≈11' dia. (sheet 2; located per landscape L1.0/L2.0; capacity not given)";
      add(new THREE.CylinderGeometry(5.4, 5.4, 9.0, 40, 1, false), new THREE.MeshStandardMaterial({ color: 0x9aa09c, roughness: 0.35, metalness: 0.6 }), -200.0, gc + 4.5, 103.0, cl);
      add(new THREE.ConeGeometry(5.6, 1.4, 40), new THREE.MeshStandardMaterial({ color: 0x8e9490, roughness: 0.35, metalness: 0.6 }), -200.0, gc + 9.7, 103.0, cl);
      add(new THREE.CylinderGeometry(6.0, 6.0, 0.4, 40), M.conc, -200.0, gc + 0.1, 103.0, cl);
    }
    addMesh(G.exterior, scr.geo(), M.stone, "Stone screen wall · 4' at A/C, 5' at pool equipment (sheet 3)");
    addMesh(G.exterior, padB.geo(), M.conc, "Concrete equipment pad · 4\" (sheet 3)");
  }

  /* ---- MEP systems ---- */
  buildElectrical(model, G, M, Q, pick, roomAt, ffl2At, ROUTE, Qy);
  buildPlumbing(model, G, M, Q, pick, roofAt, ffl2At, ROUTE);
  const hv = buildHVAC(model, G, M, Q, pick, ffl2At, ROUTE, roomAt, condPadTops);
  buildCeilingFixtures(C, hv.regs, hv.sideRegs); // finished supply / sidewall register grilles (shown with fixtures)

  mark("mep");
  // shadows: only big things cast
  root.traverse((o) => { if (o.isMesh && o.material === M.glass) o.castShadow = false; });
  return { root, G, M, Q, picks, opInfo, ground, ROUTE, roofAt, ffl2At, roomAt, doors, prof, Qy };
}

/* ───────────────────────── electrical ───────────────────────── */
function buildElectrical(model, G, M, Q, pick, roomAt, ffl2At, RT, Qy) {
  // Every device is placed from sheets 9–10 (typed transcription in model.electrical[].devices) at its mounting height:
  // `aff` above that floor when given (plan note or standard height), on the ceiling when null.
  const E = model.electrical;
  const segs = [];
  const counts = { cans: 0, recs: 0, switches: 0, fans: 0, pendants: 0, smoke: 0, exhaust: 0, gfi: 0, wpgfi: 0, ucl: 0, toekick: 0, lights: 0, lowv: 0, other: 0 };
  const byType = {}; // t → [[x, z, y, rotY]]
  const LABEL = {
    can: "Recessed LED can", accent: "Accent / directional light", flush: "Surface ceiling light", exhaust: "Exhaust fan (EXH.)", smoke: "Smoke detector · 110V (SD)", smoke_co: "Smoke / CO detector · 110V (SD/CMD)", heater: "Ceiling heater (patio)",
    rec: "Duplex receptacle · 16\" A.F.F.", rec_gfi: "GFI receptacle", rec_wp: "Weatherproof GFI receptacle · exterior", rec_appl: "Appliance receptacle", rec_high: "Receptacle · HIGH (65\" A.F.F., TV)", rec_usb: "USB receptacle",
    rec_220: "220V receptacle", rec_floor: "Floor receptacle box", rec_ct: "Countertop pop-up receptacle", rec_drawer: "In-drawer receptacle (GFI)", av_box: "AV box · 65\" A.F.F.", tv_data: "TV / data jack · 65\" A.F.F.",
    switch: "Switch / dimmer · 48\" A.F.F.", switch3: "3-way switch", switch4: "4-way switch", switch5: "Switch ($5 as drawn)", pb: "Push button", sconce: "Wall sconce · 6'-6\"", ext_light: "Exterior wall light · 7'-0\"", flood: "Double flood light at eave",
  };
  // wall-mounted devices: plates are modelled from the wall face out (devices.js), so they sit on the face itself
  const PL = 0, WALL_DEV = { switch: PL, switch3: PL, switch4: PL, switch5: PL, pb: PL, rec: PL, rec_gfi: PL, rec_wp: PL, rec_appl: PL, rec_usb: PL, rec_high: PL, rec_220: PL, av_box: PL, tv_data: PL, rec_ev: PL, sconce: 0.17, ext_light: 0.17 };
  const KIND = (t) => (t === "can" || t === "accent" || t === "flush" ? "cans" : t.startsWith("rec") || t === "av_box" ? "recs" : t.startsWith("switch") || t === "pb" ? "switches" : null);
  // ceiling devices go on the ceiling that was actually built over them (room, tray, vault, patio / carport T&G, stairwell),
  // not on a nominal height: a ray straight up from 4' above the floor to the first finished ceiling surface
  const PRODUCT_CEIL = new Set(["can", "accent", "flush", "exhaust", "smoke", "smoke_co"]); // modelled from the ceiling plane down (devices.js)
  const CEIL_DEV = new Set(["can", "accent", "flush", "exhaust", "smoke", "smoke_co", "heater", "panel24", "fan", "pendant", "chandelier", "linear"]);
  const ceilMeshes = [];
  for (const g of [G.drywall, G.interior, G.roof, G.exterior]) for (const o of g.children) { const lb = String((o.userData.info && (o.userData.info.label || o.userData.info)) || ""); if (o.isMesh && /ceiling/i.test(lb) && !/header|cricket/i.test(lb)) ceilMeshes.push(o); }
  // exposed beams: a fan / pendant whose plan symbol lands on a beam (the primary bedroom fan sits on the ridge line)
  // hangs from the beam's flat underside, not from the ceiling above it (it hung inside the ridge beam, blades buried)
  const beamMeshes = G.interior.children.filter((o) => o.isMesh && /Exposed wood beams/i.test(String((o.userData.info && (o.userData.info.label || o.userData.info)) || "")));
  const rcUp = new THREE.Raycaster(); rcUp.far = 30;
  let ceilN = null; // face normal of the last ceiling hit (cans and detectors follow a sloped ceiling)
  const ceilHit = (x, y, base) => { rcUp.set(new THREE.Vector3(x, base + 4, y), new THREE.Vector3(0, 1, 0)); const h = rcUp.intersectObjects(ceilMeshes, false)[0]; ceilN = null; if (!(h && h.point.y > base + 6.5)) return null; if (h.face) { ceilN = h.face.normal.clone().transformDirection(h.object.matrixWorld); if (ceilN.y > 0) ceilN.negate(); if (ceilN.y > -0.3) ceilN = null; } return h.point.y; };
  // finished surfaces a device can sit on when no wall is near (casework sides, fireplace niches, countertops)
  const surfMeshes = []; for (const g of [G.fixtures, G.drywall, G.interior, G.exterior]) for (const o of g.children) if (o.isMesh && !o.isInstancedMesh && o.material && !o.material.isLineMaterial && o.material.visible !== false && !o.material.transparent) surfMeshes.push(o);
  const rcS = new THREE.Raycaster();
  const sideHit = (x, z, y) => { // nearest vertical face within 1.3' along ±x / ±z
    let best = null;
    for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { rcS.set(new THREE.Vector3(x, z, y), new THREE.Vector3(ax, 0, ay)); rcS.far = 1.3; const h = rcS.intersectObjects(surfMeshes, false)[0]; if (h && (!best || h.distance < best.d)) best = { d: h.distance, x: h.point.x, y: h.point.z, n: [-ax, -ay] }; }
    return best;
  };
  const topHit = (x, z, y) => { rcS.set(new THREE.Vector3(x, z, y), new THREE.Vector3(0, -1, 0)); rcS.far = 3; const h = rcS.intersectObjects(surfMeshes, false)[0]; return h ? h.point.y : null; };
  const GB = model.garage && model.garage.bbox, GT = 0.33;
  const garageFace = (x, y) => { // nearest face of the detached garage's box walls: inside face when the device is inside, else the stone face
    if (!GB) return null;
    const inside = x > GB[0] && x < GB[2] && y > GB[1] && y < GB[3], off = inside ? -GT : VEN_STONE;
    const c = [[Math.abs(x - GB[0]), [-1, 0]], [Math.abs(x - GB[2]), [1, 0]], [Math.abs(y - GB[1]), [0, -1]], [Math.abs(y - GB[3]), [0, 1]]].sort((p, q) => p[0] - q[0])[0];
    const o = c[1], n = inside ? [-o[0], -o[1]] : o;
    const fx = o[0] ? (o[0] < 0 ? GB[0] : GB[2]) + o[0] * off : x, fy = o[1] ? (o[1] < 0 ? GB[1] : GB[3]) + o[1] * off : y;
    return { x: fx, y: fy, n };
  };
  for (const L of E) {
    const bAt = (x, y) => (L.lvl === 1 ? 0 : ffl2At(x, y));
    const clg = (x, y) => {
      const r = roomAt(x, y, L.lvl), base = bAt(x, y);
      if (r && r.vaulted) { const v = RT.vaultAt(x, y, base); if (v != null) return v - 0.08; }
      if (!r && L.lvl === 1 && !L.garage) { // covered outdoor areas: ceiling heights as labelled on sheets 3/9
        const inR = ([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1;
        if (inR([34.0, -22.3, 53.5, -11.5])) { const v = RT.vaultAt(x, y, 0); if (v != null) return v - 0.08; } // NE porch vault
        if (inR([6.4, -22.6, 34.0, -1.3]) || inR([-8.4, -21.7, 6.4, -14.3]) || inR([12.6, 38.9, 26.6, 46.0])) return 12.0 - 0.08; // Patio 2, under balcony, entry: 12'-0"
        if (inR([-60.3, -51.6, -21.6, -28.6]) || inR([-68.9, -36.3, -60.3, -28.6])) return 11.0 - 0.08; // Patio 1: 11'-0" flat (Section C)
      }
      return base + (r ? Math.min(RT.clgAbove ? RT.clgAbove(x, y, r) : r.clg, 14) : L.lvl === 1 ? 11 : 10) - 0.08;
    };
    for (const [x0, y0, x1, y1] of L.wires) { // circuits as drawn, just above the ceiling
      const z = clg((x0 + x1) / 2, (y0 + y1) / 2) + 0.25;
      segs.push(x0, z, y0, x1, z, y1); Q.wireLF += Math.hypot(x1 - x0, y1 - y0);
    }
    for (const d of L.devices || []) {
      let z = d.z != null ? d.z : d.aff == null ? clg(d.x, d.y) : bAt(d.x, d.y) + d.aff;
      let rot = d.o === "h" ? 0 : d.o === "v" ? Math.PI / 2 : 0, dx = d.x, dy = d.y;
      const ex = { lvl: L.lvl, garage: !!L.garage, base: bAt(d.x, d.y) }; // placement facts for the finished product (devices.js)
      // wall devices: the plan symbol sits off the wall line; mount the plate on the nearest wall face, facing the room
      const air = d.t === "pb" && /counter/i.test(d.note || ""); // disposal air switch: a button on the countertop, not a wall plate
      const hd = air ? null : WALL_DEV[d.t];
      if (hd != null && L.garage) { // detached garage: axis-aligned walls (sheet 7); inside face, or the outside face for a device drawn outside
        const nf = garageFace(d.x, d.y); if (nf) { dx = nf.x + nf.n[0] * hd; dy = nf.y + nf.n[1] * hd; rot = Math.atan2(nf.n[0], nf.n[1]); ex.n = nf.n; ex.outward = !(d.x > GB[0] && d.x < GB[2] && d.y > GB[1] && d.y < GB[3]); }
      } else if (hd != null && Qy) {
        // the nearest built face, counting the wall under a sill / over a head, kept clear of the wall ends
        const a = z - bAt(d.x, d.y), nf = Qy.mountFace(d.x, d.y, L.lvl, a - 0.4, a + 0.4, 1.6);
        const sh = nf ? null : sideHit(d.x, z, d.y); // no wall: on the casework side / fireplace niche face actually built there
        if (nf) { dx = nf.x + nf.n[0] * hd; dy = nf.y + nf.n[1] * hd; rot = Math.atan2(nf.n[0], nf.n[1]); ex.n = nf.n; ex.outward = nf.outward; }
        else if (sh) { dx = sh.x + sh.n[0] * hd; dy = sh.y + sh.n[1] * hd; rot = Math.atan2(sh.n[0], sh.n[1]); ex.n = sh.n; }
        else { const nf2 = Qy.nearestFace(d.x, d.y, L.lvl, 4.0, -0.5); if (nf2) rot = Math.atan2(nf2.n[0], nf2.n[1]); }
      } else if (air) { const t2 = topHit(d.x, z + 0.6, d.y); if (t2 != null) { z = t2; ex.top = true; }
      } else if (d.t === "rec_ct") { const t2 = topHit(d.x, z + 0.6, d.y); if (t2 != null) z = t2; ex.top = t2 != null; // pop-up: flush on the countertop
      } else if (d.t === "rec_floor") { const t2 = topHit(d.x, bAt(d.x, d.y) + 1, d.y); if (t2 != null && Math.abs(t2 - z) < 0.4) z = t2; // floor box: flush in the finished floor
      } else if (d.aff == null && CEIL_DEV.has(d.t)) { let c2 = ceilHit(dx, dy, bAt(d.x, d.y));
        if (c2 != null && (d.t === "fan" || d.t === "pendant" || d.t === "chandelier") && beamMeshes.length) { // under a beam: hang from its soffit
          rcUp.set(new THREE.Vector3(dx, bAt(d.x, d.y) + 4, dy), new THREE.Vector3(0, 1, 0)); const hb = rcUp.intersectObjects(beamMeshes, false)[0];
          if (hb && hb.point.y < c2 - 0.02) { c2 = hb.point.y; ceilN = null; }
        }
        if (c2 != null) { z = c2 - (d.t === "fan" || d.t === "pendant" || d.t === "chandelier" || PRODUCT_CEIL.has(d.t) ? 0 : 0.08); ex.up = ceilN ? ceilN.clone().negate() : null; } else if (PRODUCT_CEIL.has(d.t)) z += 0.08; } // on the ceiling as built
      const lt = G.exterior.userData.lanternDevs && G.exterior.userData.lanternDevs.has(d) ? "lantern_box" : d.t; // a lantern is already drawn on the facade
      (byType[lt] = byType[lt] || []).push([dx, z, dy, rot, d, ex]);
      const k = KIND(d.t); if (k) counts[k]++;
      if (d.t === "rec_gfi" || d.t === "rec_drawer") counts.gfi++;
      if (d.t === "rec_wp") counts.wpgfi++;
      if (d.t === "fan") counts.fans++; else if (d.t === "smoke" || d.t === "smoke_co") counts.smoke++; else if (d.t === "exhaust") counts.exhaust++;
      else if (d.t === "ucl") counts.ucl++; else if (d.t === "toekick") counts.toekick++;
      else if (["pendant", "chandelier", "linear"].includes(d.t)) counts.pendants++;
      else if (["sconce", "ext_light", "flood", "panel24"].includes(d.t)) counts.lights++;
      else if (d.t === "tv_data") counts.lowv++;
      // switch legs: a riser from wall switches up to the circuits above the ceiling
      if (KIND(d.t) === "switches") segs.push(dx, z, dy, dx, L.garage ? 9.15 : clg(d.x, d.y) + 0.25, dy);
    }
  }
  const mat = new LineMaterial({ color: 0xff5a3c, linewidth: 2.4, transparent: true, opacity: 0.95, dashed: false });
  const lg = new LineSegmentsGeometry(); lg.setPositions(segs);
  const wires = new LineSegments2(lg, mat); wires.computeLineDistances(); G.electrical.add(wires); G.electrical.userData.lineMats = [mat];
  pick(wires, "Lighting circuits / switch legs as drawn on sheets 9–10");
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3(), Yax = new THREE.Vector3(0, 1, 0);
  const inst = (types, geo, mat2, label, scaleFn) => {
    const arr = types.flatMap((t) => byType[t] || []); if (!arr.length) return null;
    const im = new THREE.InstancedMesh(geo, mat2, arr.length);
    arr.forEach(([x, z, y, rot, d], i) => { q.setFromAxisAngle(Yax, rot); if (scaleFn) scaleFn(d, sc); else sc.set(1, 1, 1); m4.compose(pos.set(x, z, y), q, sc); im.setMatrixAt(i, m4); });
    pick(im, label); G.electrical.add(im); return im;
  };
  const lamp = new THREE.MeshStandardMaterial({ color: 0xf4efe6, emissive: 0xffd27a, emissiveIntensity: 0.08, roughness: 0.35 }); M.lamp = lamp; // lit by the lights control
  const shadeMat = new THREE.MeshStandardMaterial({ color: 0x23211f, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide });
  // ── finished products (devices.js): what a homeowner sees; the coloured boxes below them are the x-ray symbols ──
  const devFix = finishDeviceProducts(model, G, M, Q, pick, byType, roomAt, Qy);
  G.electrical.userData.devFix = devFix;
  // x-ray symbols (colour-coded, drawn over the products only when the electrical x-ray is on)
  const hx = (w, h, d, z = d / 2 + 0.004) => new THREE.BoxGeometry(w, h, d).translate(0, 0, z);
  const hc = (r, h) => new THREE.CylinderGeometry(r, r, h, 14).translate(0, -h / 2 + 0.01, 0);
  inst(["exhaust"], new THREE.BoxGeometry(0.92, 0.08, 0.92).translate(0, -0.03, 0), M.device, "Exhaust fan (x-ray)");
  inst(["smoke", "smoke_co"], hc(0.26, 0.16), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff2a2a, emissiveIntensity: 0.6 }), "Smoke · smoke/CO (x-ray)");
  inst(["heater"], new THREE.BoxGeometry(3, 0.25, 0.6), M.panel, LABEL.heater);
  inst(["rec", "rec_appl", "rec_usb", "rec_high", "rec_220", "av_box"], hx(0.25, 0.395, 0.034), M.device, "Receptacle (x-ray)");
  inst(["rec_ct"], hc(0.17, 0.03), M.device, "Countertop pop-up (x-ray)");
  inst(["rec_drawer"], new THREE.BoxGeometry(0.235, 0.38, 0.03), M.device, "In-drawer receptacle (x-ray)"); // inside the drawer box: not seen in the finished room
  inst(["rec_gfi", "rec_wp"], hx(0.26, 0.4, 0.05), new THREE.MeshStandardMaterial({ color: 0x9fd7ff, emissive: 0x1b5f8a, emissiveIntensity: 0.6 }), "GFI / WP GFI (x-ray)");
  inst(["rec_floor"], new THREE.BoxGeometry(0.45, 0.06, 0.45), M.device, "Floor box (x-ray)");
  inst(["tv_data"], hx(0.25, 0.395, 0.034), new THREE.MeshStandardMaterial({ color: 0xb79bff, emissive: 0x3a2466, emissiveIntensity: 0.6 }), "TV / data (x-ray)");
  inst(["switch", "switch3", "switch4", "switch5", "pb"], hx(0.15, 0.395, 0.036), M.switch, "Switch · 3-way · 4-way (x-ray)");
  { const sg = PR.sconceGeo(); inst(["sconce", "ext_light"], sg.metal, shadeMat, "Wall sconce · black, frosted cylinder"); inst(["sconce", "ext_light"], sg.glass, lamp, "Wall sconce / exterior wall light (sheets 9–10)"); }
  inst(["flood"], new THREE.BoxGeometry(0.9, 0.5, 0.6), lamp, LABEL.flood);
  inst(["lantern_box"], new THREE.BoxGeometry(0.42, 0.42, 0.12), M.panel, "Exterior light box (x-ray)");
  inst(["ucl", "toekick"], new THREE.BoxGeometry(1, 0.06, 0.12), lamp, "Under-cabinet / toe-kick LED strip (sheets 9–10)", (d, v) => { const len = d.len || 1; if (d.dir === "v") v.set(0.12, 1, len / 0.12); else v.set(len, 1, 1); });
  inst(["panel24"], new THREE.BoxGeometry(1, 0.12, 1), lamp, "2'x4' LED panel (garage, sheet 7)", (d, v) => (d.dir === "v" ? v.set(2, 1, 4) : v.set(4, 1, 2)));
  inst(["rec_ev"], new THREE.BoxGeometry(0.3, 0.42, 0.1).translate(0, 0, 0.05), M.panel, "EV charger 240V (x-ray)");
  inst(["linear"], new THREE.BoxGeometry(1, 0.3, 0.4), lamp, "Linear fixture (great room)", (d, v) => v.set(d.dir === "v" ? 0.4 : d.len || 4, 1, d.dir === "v" ? (d.len || 4) / 0.4 : 1));
  // ceiling fans and hanging fixtures
  { const fg = PR.fanGeo(0.9), fans = byType.fan || []; // one instanced mesh per part: every fan is the same product
    if (fans.length) for (const geo of [fg.metal, fg.blade]) {
      const im = new THREE.InstancedMesh(geo, M.fan, fans.length);
      fans.forEach(([x, z, y], i) => im.setMatrixAt(i, m4.makeTranslation(x, z, y)));
      im.computeBoundingSphere(); G.electrical.add(pick(im, "Ceiling fan w/ light (CLG. FAN, sheets 9–10)"));
    } }
  // pendants: canopy + cord + dome shade with a lit diffuser; foyer hanging fixture: ring chandelier on a rod
  // (fixture models are selections, not specified on the plans: shown as allowance-grade placeholders of the right size/height)
  for (const [x, z, y, , d] of [...(byType.pendant || []), ...(byType.chandelier || [])]) {
    const ch = d.t === "chandelier", drop = ch ? 4.0 : 3.2, g = new THREE.Group(), label = ch ? "Hanging fixture (HANG. FIX., foyer) · selection by owner" : "Pendant (PEND. FIX., kitchen island) · selection by owner";
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 16), shadeMat); can.position.y = -0.04; g.add(can);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(ch ? 0.03 : 0.012, ch ? 0.03 : 0.012, drop - 0.3, 6), shadeMat); cord.position.y = -(drop - 0.3) / 2; g.add(cord);
    if (ch) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.05, 8, 48), shadeMat); ring.rotation.x = Math.PI / 2; ring.position.y = -drop; g.add(ring);
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.35, 10), lamp); b2.position.set(Math.cos(a) * 1.25, -drop + 0.2, Math.sin(a) * 1.25); g.add(b2); }
      for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2, arm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.25, 4), shadeMat); arm.rotation.z = Math.PI / 2; arm.rotation.y = a; arm.position.set(Math.cos(a) * 0.62, -drop, -Math.sin(a) * 0.62); g.add(arm); }
    } else {
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.75, 0.75, 24, 1, true), shadeMat); sh.position.y = -drop + 0.37; g.add(sh);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 24), shadeMat); top.position.y = -drop + 0.75; g.add(top);
      const dif = new THREE.Mesh(new THREE.CircleGeometry(0.72, 24), lamp); dif.rotation.x = Math.PI / 2; dif.position.y = -drop + 0.02; g.add(dif);
    }
    g.position.set(x, z, y); g.traverse((o) => { if (o.isMesh) { o.castShadow = false; pick(o, label); } }); G.electrical.add(g);
  }
  // panel (assumed location: mud room / carport wall near utilities — not shown on sheets 9–10)
  const panel = new THREE.Mesh(new THREE.BoxGeometry(1.4, 4.0, 0.5), M.panel); panel.position.set(-44.5, 4.5, 30.5); G.electrical.add(pick(panel, "Main panel · 400A service + subpanels (location assumed; not on plans)"));
  // what you see in the finished house: every fixture and device (not the wiring); main.js shows these with the fixtures layer
  // x-ray colour-coded devices (GFI, data, smoke) and the panel stay with the x-ray layer
  const XRAY_ONLY = /x-ray|Main panel|heater/i;
  G.electrical.userData.finishDevices = G.electrical.children.filter((c) => c !== wires && !XRAY_ONLY.test(String((c.userData.info && (c.userData.info.label || c.userData.info)) || "")));
  Q.elec = counts;
  Q.elecDevices = Object.values(byType).reduce((a, v) => a + v.length, 0);
}

/* ───────────────────────── plumbing (designed rough-in) ───────────────────────── */
function buildPlumbing(model, G, M, Q, pick, roofAt, ffl2At, RT) {
  const F = model.plumbing.fixtures;
  const pipes = { cold: [], hot: [], dwv: [], vent: [], gas: [] };
  const R = { cold: 0.16, hot: 0.16, dwv: 0.26, vent: 0.16, gas: 0.15 };
  const seg = (sys, a, b) => { if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 0.05) { pipes[sys].push([a, b]); Q.pipeLF[sys] += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); } };
  const path = (sys, pts) => { for (let i = 0; i < pts.length - 1; i++) seg(sys, pts[i], pts[i + 1]); };
  const man = [-37.0, 30.5]; // PEX manifold in mud room wall (assumed)
  const wh = F.find((f) => f.t === "wh"), ws = F.find((f) => f.t === "ws");
  const svc = model.plumbing.service;
  // service → softener → manifold; WH → hot manifold
  // service → softener → manifold, all below the slab, rising only into the equipment
  path("cold", [[svc.water[0], svc.water[1], -1.5], [ws.x, svc.water[1], -1.5], [ws.x, ws.y, -1.5], [ws.x, ws.y, 1.0]]);
  path("cold", [[ws.x + 0.4, ws.y, 1.0], [ws.x + 0.4, ws.y, -1.5], [man[0], ws.y, -1.5], [man[0], man[1], -1.5], [man[0], man[1], 1.0]]);
  // manifold → tankless WH (cold in)
  if (RT.routeOK([man[0] - 0.3, man[1]], [wh.x, wh.y])) path("cold", [[man[0] - 0.3, man[1], 1.0], ...RT.routeH([man[0] - 0.3, man[1]], [wh.x, wh.y], RT.cavity1), [wh.x, wh.y, 4.0]]);
  else path("cold", [[man[0] - 0.3, man[1], 1.0], [man[0] - 0.3, man[1], -1.2], [wh.x, man[1], -1.2], [wh.x, wh.y, -1.2], [wh.x, wh.y, 4.0]]);
  if (RT.routeOK([wh.x + 0.3, wh.y], [man[0] + 0.3, man[1]])) path("hot", [[wh.x + 0.3, wh.y, 4.0], ...RT.routeH([wh.x + 0.3, wh.y], [man[0] + 0.3, man[1]], RT.cavity1), [man[0] + 0.3, man[1], 1.3]]);
  else path("hot", [[wh.x + 0.3, wh.y, 4.0], [wh.x + 0.3, wh.y, -1.0], [wh.x + 0.3, man[1], -1.0], [man[0] + 0.3, man[1], -1.0], [man[0] + 0.3, man[1], 1.3]]);
  path("cold", [[man[0], man[1], 1.0], [man[0], man[1], RT.cavity1(man[0], man[1])]]);
  // supply trunk runs along the central gallery; each fixture branches off it (PEX home-runs share the same path)
  const TY = 22.6, RISER = [-18.0, TY]; // riser to the 2nd floor east of the stair opening
  const need = { wc: ["cold"], lav: ["cold", "hot"], tub: ["cold", "hot"], shower: ["cold", "hot"], steam: ["cold", "hot"], ksink: ["cold", "hot"], sink: ["cold", "hot"], usink: ["cold", "hot"], dw: ["hot"], ref: ["cold"], ice: ["cold"], wd: ["cold", "hot"], dogwash: ["cold"], hb: ["cold"], pool: ["cold"] };
  const drains = new Set(["wc", "lav", "tub", "shower", "steam", "ksink", "sink", "usink", "dw", "wd", "dogwash"]);
  const fixZ = { wc: 0.7, lav: 1.8, tub: 1.0, shower: 1.0, steam: 1.0, ksink: 1.8, sink: 1.8, usink: 1.8, dw: 1.2, ref: 0.6, ice: 0.6, wd: 3.5, dogwash: 1.5, hb: 2.0, pool: 1.0 };
  const mainY = 22.6; // building drain under the central gallery (assumed)
  const outlet = model.plumbing.service.septic;
  for (const f of F) {
    const FFL2 = f.lvl === 1 ? 12.5 : ffl2At(f.x, f.y);
    const base = f.lvl === 1 ? 0 : FFL2;
    const sysList = f.garage ? [] : need[f.t] || []; // garage bibs: own buried line below
    for (const sys of sysList) {
      const o = sys === "hot" ? 0.3 : 0;
      const zf = base + (fixZ[f.t] || 1.5);
      const m0 = [man[0] + o, man[1]], t0 = [man[0] + o, TY + o];
      const legs1 = f.lvl === 1 ? [[m0, t0], [t0, [f.x + o, TY + o]], [[f.x + o, TY + o], [f.x + o, f.y + o]]] : [[m0, t0], [t0, [RISER[0] + o, TY + o]]];
      const over = legs1.every(([A, B]) => RT.routeOK(A, B));
      let pts;
      if (over) pts = legs1.flatMap(([A, B]) => RT.routeH(A, B, RT.cavity1));
      else { const zs = -1.2 - o * 0.5; pts = [[m0[0], m0[1], 1.0], ...legs1.map(([, B]) => [B[0], B[1], zs])]; pts.splice(1, 0, [m0[0], m0[1], zs]); }
      if (f.lvl === 2) {
        const r0 = [RISER[0] + o, TY + o];
        pts.push(...RT.routeH(r0, [r0[0], f.y + o], RT.cavity2), ...RT.routeH([r0[0], f.y + o], [f.x + o, f.y + o], RT.cavity2));
      }
      if (!over && f.lvl === 1) Q.pipeUnderSlab = (Q.pipeUnderSlab || 0) + 1;
      path(sys, [...pts, [f.x + o, f.y + o, zf]]);
    }
    if (drains.has(f.t)) {
      const zf = base + (f.t === "wc" ? 0.1 : 1.2);
      if (f.lvl === 1) path("dwv", [[f.x, f.y, zf], [f.x, f.y, -1.4], [f.x, mainY, -1.6]]);
      else path("dwv", [[f.x, f.y, zf], [f.x, f.y, FFL2 - 0.7], [f.x + 0.8, f.y, FFL2 - 0.7], [f.x + 0.8, f.y, -1.4], [f.x + 0.8, mainY, -1.6]]);
      // vent through roof
      if (["wc", "lav", "tub", "shower", "ksink", "usink", "wd"].includes(f.t)) {
        const vx = f.x + 0.6, vy = f.y + 0.6;
        if (f.lvl === 1 && RT.underL2(vx, vy)) { // 2nd floor above: run over in the joist bay, then up where there is roof
          const [ox, oy] = RT.outOfL2(vx, vy), rz = RT.roofTop(ox, oy, 8) ?? 13;
          const run = [...RT.routeH([vx, vy], [ox, vy], RT.cavity1), ...RT.routeH([ox, vy], [ox, oy], RT.cavity1)];
          path("vent", [[vx, vy, base + 2.5], ...run, [ox, oy, rz + 1.2]]);
        } else {
          const rz = RT.roofTop(vx, vy, base + 8) ?? base + 12;
          path("vent", [[vx, vy, base + 2.5], [vx, vy, rz + 1.2]]);
        }
      }
    }
  }
  path("dwv", [[-60, mainY, -1.6], [68, mainY, -1.6]]);
  path("dwv", [[outlet[0], mainY, -1.6], [outlet[0], outlet[1], -2.6]]);
  // gas: meter on west wall by carport (assumed) → appliances
  const gm = model.plumbing.service.gasMeter;
  for (const f of F.filter((f) => ["range", "fp", "grill", "wh", "pool"].includes(f.t))) {
    const zf = (f.lvl === 1 ? 0 : ffl2At(f.x, f.y)) + (f.t === "fp" ? 1.0 : f.t === "wh" ? 4.2 : 1.0);
    const g0 = [gm[0] + 0.6, gm[1]], gt = [gm[0] + 0.6, TY - 0.6];
    const legs = [[g0, gt], [gt, [f.x - 0.6, TY - 0.6]], [[f.x - 0.6, TY - 0.6], [f.x - 0.6, f.y]]];
    if (legs.every(([A, B]) => RT.routeOK(A, B))) path("gas", [[g0[0], g0[1], 3.0], ...legs.flatMap(([A, B]) => RT.routeH(A, B, RT.cavity1)), [f.x - 0.6, f.y, zf]]);
    else path("gas", [[g0[0], g0[1], 3.0], [g0[0], g0[1], -1.0], ...legs.map(([, B]) => [B[0], B[1], -1.0]), [f.x - 0.6, f.y, zf]]); // sleeved under slab / buried
  }
  path("gas", [[gm[0], gm[1], 3.0], [gm[0], gm[1], -1.5], [-112, gm[1], -1.5], [-112, 18, -1.5], [-112, 18, 0.5]]); // generator pad by garage
  // cold water to the detached garage: buried line in the generator trench, then around the garage to its three bibs
  { const gb = F.filter((f) => f.garage); if (gb.length) {
    const wb = F.find((f) => f.t === "hb" && !f.garage && f.x < -60), sx = wb ? wb.x : -69.5, sy = wb ? wb.y : 0, zb = -1.8;
    path("cold", [[sx, sy, 2.0], [sx, sy, zb], [-112.6, sy, zb], [-112.6, 17.5, zb]]);
    for (const f of gb) {
      const run = f.y < 30 ? [[f.x, 17.5, zb]] : f.x < -130 ? [[-139.2, 17.5, zb], [-139.2, f.y, zb], [f.x - 0.3, f.y, zb]] : [[-112.6, f.y + 1.2, zb], [f.x, f.y + 1.2, zb]];
      path("cold", [[-112.6, 17.5, zb], ...run, [f.x, f.y, 1.5]]);
    } } }
  { // gas meter set on the west wall (installed product, js/extprod.js): riser, stop valve, regulator, meter, outlet
    // mounted on the face of the nearest first-floor exterior wall to the assumed service point, clear of its ends
    let best = null;
    for (const w of model.walls) {
      if (!w.ext || w.post || w.lvl !== 1 || !w.n || w.r[4] < 3) continue;
      const [cx, cy, ux, uy, L, T] = w.r, al = Math.max(-L / 2 + 1.2, Math.min(L / 2 - 1.2, (gm[0] - cx) * ux + (gm[1] - cy) * uy));
      const off = T / 2 + (w.mat === "siding" ? VEN_SIDING : VEN_STONE), px = cx + ux * al + w.n[0] * off, py = cy + uy * al + w.n[1] * off, d = Math.hypot(px - gm[0], py - gm[1]);
      if (!best || d < best.d) best = { d, px, py, n: w.n, z: 0 };
    }
    if (best) { const gk = new XP.Kit(); gk.putAll(XP.gasMeterParts(XP.prodMats(M)), best.px, best.py, best.z, best.n); gk.meshes(pick, "Gas meter set (location assumed)", G.exterior); } }
  // instanced cylinders per system
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const labels = { cold: "Cold water · PEX-A home-run from manifold (designed — no plumbing sheet in set)", hot: "Hot water · PEX-A from tankless WH (designed)", dwv: "Drain / waste · Sch 40 PVC under slab → aerobic septic (designed)", vent: "Vent through roof (designed)", gas: "Gas · CSST / black iron (designed)" };
  for (const [sys, list] of Object.entries(pipes)) {
    const geo = new THREE.CylinderGeometry(R[sys], R[sys], 1, 8);
    const im = new THREE.InstancedMesh(geo, M[sys], list.length);
    list.forEach(([a, b], i) => {
      const A = new THREE.Vector3(a[0], a[2], a[1]), Bv = new THREE.Vector3(b[0], b[2], b[1]);
      dir.copy(Bv).sub(A); const len = dir.length(); dir.normalize();
      q.setFromUnitVectors(up, dir); pos.copy(A).add(Bv).multiplyScalar(0.5); sc.set(1, len, 1);
      m4.compose(pos, q, sc); im.setMatrixAt(i, m4);
    });
    pick(im, labels[sys]); G.plumbing.add(im);
  }
}

/* ───────────────────────── HVAC (designed) ─────────────────────────
   A designed rough-in a mechanical contractor would recognise (there are no MEP sheets). Each air handler stands on something
   real: the second-floor A/C closets of sheet 4 (downflow on a subbase over a floor plenum where it serves the first floor,
   upflow on a return-air platform where it serves the second floor), or a plywood platform on the ceiling joists of the attic
   (with a catwalk to an access hatch) where the plan has no closet. Each has a supply plenum feeding a capped trunk, a return
   grille, a condensate drain and its lineset from the condenser pad. Every flex runout leaves a trunk takeoff and ends in a
   boot and register flush in the ceiling of a room, or a high sidewall register where the room is vaulted. Runs that cannot
   reach a room through attic / joist-bay space (vaults, low eaves, exterior walls) are dropped rather than left hanging. */
function buildHVAC(model, G, M, Q, pick, ffl2At, RT, roomAt, padTops = []) {
  const H = model.hvac, zoneOf = hvacZone(model);
  const add = (m, label) => { m.castShadow = true; G.hvac.add(pick(m, label)); return m; };
  const boxAB = (x0, x1, y0, y1, z0, z1, mat, label) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.02, Math.abs(x1 - x0)), Math.max(0.02, Math.abs(z1 - z0)), Math.max(0.02, Math.abs(y1 - y0))), mat);
    m.position.set((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2); return add(m, label);
  };
  const boxC = (x, y, z, w, h, d, mat, label) => boxAB(x - w / 2, x + w / 2, y - d / 2, y + d / 2, z - h / 2, z + h / 2, mat, label);
  const retGrille = (x0, x1, y0, y1, z0, z1) => { // return grille: rough-in in the HVAC layer, the finished grille with the fixtures
    boxAB(x0, x1, y0, y1, z0, z1, M.register, "Return grille");
    const g = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 0.01, z1 - z0 + 0.01, y1 - y0 + 0.01), M.grille || M.register);
    g.position.set((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2); G.fixtures.add(pick(g, "Return air grille · filter (designed)"));
  };
  const UP = new THREE.Vector3(0, 1, 0);
  const pipe = (A, B, r, mat, label) => {
    const a = new THREE.Vector3(A[0], A[2], A[1]), b = new THREE.Vector3(B[0], B[2], B[1]), d = b.clone().sub(a), L = d.length(); if (L < 0.02) return 0;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 8), mat); m.quaternion.setFromUnitVectors(UP, d.normalize()); m.position.copy(a).add(b).multiplyScalar(0.5); add(m, label); return L;
  };
  const run = (pts, r, mat, label) => { let L = 0; for (let i = 0; i < pts.length - 1; i++) L += pipe(pts[i], pts[i + 1], r, mat, label); return L; };
  const avg = (r, k) => r.poly.reduce((s, p) => s + p[k], 0) / r.poly.length;

  /* ---- where ducts may run: attic over flat ceilings (enough height under the roof) or the 2nd-floor joist bay ---- */
  const lvlBase = (lvl, x, y) => (lvl === 1 ? 0 : ffl2At(x, y));
  const clgOf = (r, x, y) => lvlBase(r.lvl, x, y) + Math.min(r.clg, 14);
  const wet = /w\.i\.c|bath|pwdr|powder|toilet|kitchen|pantry|utility|laundry|safe|stor|sotr|garage|craft|mud|closet|cl\./i;
  const outdoor = /balcony|patio|porch|deck|carport|terrace/i;
  const chim = model.chimneys || [];
  const walls = model.walls.map((w, i) => { const [cx, cy, ux, uy, L, t] = w.r, e = L / 2 + t / 2; return { w, i, lvl: w.lvl, ext: w.ext, cx, cy, ux, uy, L, t, a: [cx - ux * e, cy - uy * e], b: [cx + ux * e, cy + uy * e] }; });
  const extW = { 1: walls.filter((s) => s.lvl === 1 && s.ext), 2: walls.filter((s) => s.lvl === 2 && s.ext) };
  const cross2 = (p, q, a) => (q[0] - p[0]) * (a[1] - p[1]) - (q[1] - p[1]) * (a[0] - p[0]);
  const segX = (p, q, a, b) => cross2(p, q, a) * cross2(p, q, b) < 0 && cross2(a, b, p) * cross2(a, b, q) < 0;
  const crossesExt = (A, B, K) => extW[K].some((s) => segX(A, B, s.a, s.b));
  const openings = model.openings || [];
  const allow = []; // [x0, x1, y0, y1, K]: equipment closets / platforms count as open space for their own connections
  const blocks = []; // [x0, x1, y0, y1, K, all]: keep-out for trunks (and for flex too when all) — the air handler, its return duct
  const blocked = (x, y, K, need) => { const m = need >= NEED_T ? 0.85 : 0.4; return blocks.some((b) => b[4] === K && (b[5] || need >= NEED_T) && x > b[0] - m && x < b[1] + m && y > b[2] - m && y < b[3] + m); }; // m: half-width of what is being routed
  const cache = new Map();
  // clearance over the ceiling (roof − ceiling, 99 in a joist bay), −1 where nothing may run, null between rooms (in a wall)
  const clr = (x, y, K) => {
    const key = K + ":" + Math.round(x * 4) + ":" + Math.round(y * 4);
    let v = cache.get(key); if (v !== undefined) return v;
    v = (() => {
      if (chim.some((c) => x > c.x0 - 0.7 && x < c.x1 + 0.7 && y > c.y0 - 0.7 && y < c.y1 + 0.7)) return -1;
      for (const a of allow) if (a[4] === K && x >= a[0] && x <= a[1] && y >= a[2] && y <= a[3]) return 99;
      const r = roomAt(x, y, K); if (!r) return null;
      if (r.vaulted || outdoor.test(r.name || "")) return -1;
      if (K === 1 && RT.underL2(x, y)) return 99;
      const c = clgOf(r, x, y), rz = RT.roofTop(x, y, c - 1); return rz == null ? -1 : rz - c;
    })();
    cache.set(key, v); return v;
  };
  const pathOK = (A, B, K, need) => {
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]), n = Math.max(1, Math.ceil(L / 0.5)); let gap = 0;
    for (let i = 0; i <= n; i++) {
      const x = A[0] + (B[0] - A[0]) * i / n, y = A[1] + (B[1] - A[1]) * i / n, c = clr(x, y, K);
      if (need >= NEED_F && blocked(x, y, K, need)) return false;
      if (c === null) { if ((gap += L / n) > 1.6) return false; continue; }
      gap = 0; if (c < need) return false;
    }
    return !crossesExt(A, B, K);
  };
  const NEED_T = 2.0, NEED_F = 1.3, NEED_L = 1.0; // trunk, flex, lineset / drain clearance over the ceiling
  const cav = (K) => (K === 1 ? RT.cavity1 : RT.attic2);          // centre of a run lying on the ceiling joists / in the joist bay
  const zT = (K) => (x, y) => cav(K)(x, y) + 0.05, zF = (K) => (x, y) => cav(K)(x, y) - 0.05, zL = (K, i = 0) => (x, y) => cav(K)(x, y) - 0.28 + 0.2 * (i % 3); // linesets crossing each other pass at different heights
  // a 3-D run through the cavity along a plan polyline (level pieces + jogs where the ceiling steps)
  const route3 = (plan, zf) => { const out = []; for (let i = 0; i < plan.length - 1; i++) { const p = RT.routeH(plan[i], plan[i + 1], zf); if (out.length) p.shift(); out.push(...p); } return out; };
  const rayWall = (x, y, dx, dy, lvl, maxD = 16) => {
    let best = null;
    for (const s of walls) {
      if (s.lvl !== lvl) continue;
      const nx = -s.uy, ny = s.ux, den = dx * nx + dy * ny; if (Math.abs(den) < 1e-6) continue;
      const dist = ((s.cx - x) * nx + (s.cy - y) * ny) / den; if (dist <= 0 || dist > maxD) continue;
      const al = (x + dx * dist - s.cx) * s.ux + (y + dy * dist - s.cy) * s.uy; if (Math.abs(al) > s.L / 2 + s.t / 2) continue;
      const face = dist - s.t / 2 / Math.abs(den); if (!best || face < best.face) best = { face, s };
    }
    return best;
  };
  const roomsAll = model.rooms.filter((r) => (r.name ? Math.abs(r.area) > 30 : Math.abs(r.area) >= 80) && !outdoor.test(r.name || ""));
  const inRoomM = (r, x, y, m) => inPoly(x, y, r.poly) && [[m, 0], [-m, 0], [0, m], [0, -m], [m * 0.7, m * 0.7], [-m * 0.7, m * 0.7], [m * 0.7, -m * 0.7], [-m * 0.7, -m * 0.7]].every(([dx, dy]) => inPoly(x + dx, y + dy, r.poly));

  /* ---- collected geometry ---- */
  const flex = [], regs = [], sideRegs = [], boots = [], drops = [];
  const trunkBox = []; // [x0,x1,y0,y1,z0,z1]
  Q.returnLF = 0; Q.linesetLF = 0; Q.condensateLF = 0;

  // linesets leave each condenser at its pad, climb the nearest exterior wall in a cover and enter the attic above the plate
  const lineIn = H.condensers.map(([x, y], i) => {
    let b = null;
    for (const s of extW[1]) { const al = Math.max(-s.L / 2 + 0.6, Math.min(s.L / 2 - 0.6, (x - s.cx) * s.ux + (y - s.cy) * s.uy)), px = s.cx + s.ux * al, py = s.cy + s.uy * al, d = Math.hypot(x - px, y - py); if (!b || d < b.d) b = { d, s, px, py }; }
    const s = b.s, sg = Math.sign((x - b.px) * -s.uy + (y - b.py) * s.ux) || 1, n = [-s.uy * sg, s.ux * sg]; // outward normal
    const out = s.t / 2 + (s.w.mat === "stone" ? VEN_STONE : VEN_SIDING) + 0.16, inn = s.t / 2 + 0.7;
    const P0 = [b.px - n[0] * inn, b.py - n[1] * inn], zIn = zL(1, i)(P0[0], P0[1]);
    const pad = (padTops[i] ?? 0.5), zc = pad + 0.9, F = [b.px + n[0] * out, b.py + n[1] * out];
    const pts = [[x - n[0] * 1.42, y - n[1] * 1.42, zc], [F[0], F[1], zc], [F[0], F[1], zIn], [P0[0], P0[1], zIn]];
    Q.linesetLF += run(pts, 0.075, M.lineset, "Refrigerant lineset");
    boxC(F[0], F[1], (zc + zIn) / 2 + 0.15, Math.abs(n[1]) > 0.5 ? 0.42 : 0.3, zIn - zc + 0.6, Math.abs(n[1]) > 0.5 ? 0.3 : 0.42, M.unit, "Lineset cover");
    return { P0, z: zIn };
  });
  // a lineset / drain line routed along the joists: two axis legs (either order) or three with a free middle leg
  const axisRoute = (A, B, K, need) => {
    const opts = [[A, [B[0], A[1]], B], [A, [A[0], B[1]], B]];
    for (let m = -30; m <= 30; m += 1.5) { opts.push([A, [A[0] + m, A[1]], [A[0] + m, B[1]], B]); opts.push([A, [A[0], A[1] + m], [B[0], A[1] + m], B]); }
    let best = null;
    for (const o of opts) { let L = 0, ok = true; for (let i = 0; i < o.length - 1 && ok; i++) { L += Math.abs(o[i + 1][0] - o[i][0]) + Math.abs(o[i + 1][1] - o[i][1]); ok = pathOK(o[i], o[i + 1], K, need); } if (ok && (!best || L < best.L)) best = { L, o }; }
    return best ? best.o : opts[0];
  };

  for (const [ai, a] of H.ahu.entries()) {
    Q.tons += a.tons;
    const zr = roomsAll.filter((r) => zoneOf(r) === a.id);
    if (!zr.length) continue;
    const K = zr.filter((r) => r.lvl === 2).length > zr.length / 2 ? 2 : 1;
    const rooms = zr.filter((r) => r.lvl === K);
    const W = 1.0 + 0.1 * a.tons, hT = 0.8; // trunk width / height
    const label = `Air handler ${a.id} · ${a.tons} ton`;
    let S, ret = null, unitBox, conn, drainFrom, mount;
    const home = roomAt(a.x, a.y, a.lvl);
    const closet = a.lvl === 2 || !home || Math.abs(home.area) < 40 || /mech|a\/c|hvac/i.test(home.name || "");
    if (closet) {
      /* ---- A/C closet: walls around the unit ---- */
      const lv = a.lvl, fl = lvlBase(lv, a.x, a.y);
      const R = { E: rayWall(a.x, a.y, 1, 0, lv), Wd: rayWall(a.x, a.y, -1, 0, lv), N: rayWall(a.x, a.y, 0, 1, lv), S: rayWall(a.x, a.y, 0, -1, lv) };
      const cx0 = a.x - (R.Wd ? R.Wd.face : 1.5), cx1 = a.x + (R.E ? R.E.face : 1.5), cy0 = a.y - (R.S ? R.S.face : 1.5), cy1 = a.y + (R.N ? R.N.face : 1.5);
      const longX = cx1 - cx0 >= cy1 - cy0, lenL = longX ? cx1 - cx0 : cy1 - cy0, lenS = longX ? cy1 - cy0 : cx1 - cx0;
      const uw = Math.min(2.1, lenL - 0.2), ud = Math.min(1.8, lenS - 0.08), uh = 4.4;
      const ux = Math.max(cx0 + (longX ? uw : ud) / 2 + 0.04, Math.min(cx1 - (longX ? uw : ud) / 2 - 0.04, a.x)), uy = Math.max(cy0 + (longX ? ud : uw) / 2 + 0.04, Math.min(cy1 - (longX ? ud : uw) / 2 - 0.04, a.y));
      const hx = (longX ? uw : ud) / 2, hy = (longX ? ud : uw) / 2;
      allow.push([cx0 - 0.4, cx1 + 0.4, cy0 - 0.4, cy1 + 0.4, lv]); cache.clear();
      // return grille: in the closet wall toward a living space (not a bath / closet), nearest the unit
      const sides = [["E", [1, 0], cx1, ux + hx], ["Wd", [-1, 0], cx0, ux - hx], ["N", [0, 1], cy1, uy + hy], ["S", [0, -1], cy0, uy - hy]];
      let gs = null;
      for (const [k, n, face, edge] of sides) {
        const w = R[k]; if (!w) continue;
        const along = n[0] ? [face + n[0] * (w.s.t + 0.6), uy] : [ux, face + n[1] * (w.s.t + 0.6)], room = roomAt(along[0], along[1], lv);
        let sc = Math.abs(face - edge) + (w.s.ext || !room ? 1000 : 0) + (room && wet.test(room.name || "") ? 50 : 0) - (room && /hall|landing|loft|gallery/i.test(room.name || "") ? 1 : 0);
        if (!gs || sc < gs.sc) gs = { sc, k, n, face, t: w.s.t, room };
      }
      const down = lv === 2 && K === 1, up = !down;
      const z0 = fl + (up ? 1.9 : 0.2), z1 = z0 + uh; // unit bottom / top
      mount = down ? "down" : "up";
      if (up) { // return-air platform under the unit, open to the grille
        const px0 = gs.n[0] > 0 ? ux - hx - 0.05 : gs.n[0] < 0 ? cx0 : cx0, px1 = gs.n[0] > 0 ? cx1 : gs.n[0] < 0 ? ux + hx + 0.05 : cx1;
        const py0 = gs.n[1] > 0 ? uy - hy - 0.05 : gs.n[1] < 0 ? cy0 : cy0, py1 = gs.n[1] > 0 ? cy1 : gs.n[1] < 0 ? uy + hy + 0.05 : cy1;
        boxAB(px0, px1, py0, py1, fl, z0, M.lumber, "Return-air platform");
      } else boxAB(ux - hx, ux + hx, uy - hy, uy + hy, fl, z0, M.unit, "Downflow base");
      unitBox = boxAB(ux - hx, ux + hx, uy - hy, uy + hy, z0, z1, M.unit, label);
      // return grille through the closet wall (low into the platform for an upflow unit, high into a return plenum for a downflow one)
      const gz0 = up ? fl + 0.55 : z1, gz1 = up ? z0 - 0.15 : z1 + 1.5;
      const gOut = gs.face + (gs.n[0] || gs.n[1]) * (gs.t + 0.02);
      if (down) { // return plenum on top of the unit, open through the wall
        const [rx0, rx1] = gs.n[0] ? [Math.min(ux - hx, gs.face + gs.n[0] * gs.t), Math.max(ux + hx, gs.face + gs.n[0] * gs.t)] : [ux - hx, ux + hx];
        const [ry0, ry1] = gs.n[1] ? [Math.min(uy - hy, gs.face + gs.n[1] * gs.t), Math.max(uy + hy, gs.face + gs.n[1] * gs.t)] : [uy - hy, uy + hy];
        boxAB(rx0, rx1, ry0, ry1, gz0, gz1, M.duct, "Return plenum");
      } else { // sleeve through the wall into the platform
        if (gs.n[0]) boxAB(Math.min(gs.face, gs.face + gs.n[0] * gs.t), Math.max(gs.face, gs.face + gs.n[0] * gs.t), uy - hy, uy + hy, gz0, gz1, M.duct, "Return plenum");
        else boxAB(ux - hx, ux + hx, Math.min(gs.face, gs.face + gs.n[1] * gs.t), Math.max(gs.face, gs.face + gs.n[1] * gs.t), gz0, gz1, M.duct, "Return plenum");
      }
      if (gs.n[0]) retGrille(gOut - 0.03, gOut + 0.03, uy - 1.1, uy + 1.1, gz0 - 0.08, gz1 + 0.08);
      else retGrille(ux - 1.1, ux + 1.1, gOut - 0.03, gOut + 0.03, gz0 - 0.08, gz1 + 0.08);
      ret = { x: ux, y: uy };
      // supply plenum: down through the floor into the joist bay (downflow) or up through the closet ceiling into the attic
      S = [ux, uy];
      const zs = zT(K)(ux, uy);
      if (down) boxAB(ux - hx + 0.05, ux + hx - 0.05, uy - hy + 0.05, uy + hy - 0.05, zs - hT / 2, fl, M.duct, "Supply plenum");
      else boxAB(ux - hx + 0.05, ux + hx - 0.05, uy - hy + 0.05, uy + hy - 0.05, z1, zs + hT / 2, M.duct, "Supply plenum");
      // refrigerant connection on the unit's end away from the grille; the lineset comes up through the floor beside it
      const ax = longX ? [1, 0] : [0, 1];
      let sgn = (gs.n[0] * ax[0] + gs.n[1] * ax[1]) !== 0 ? -(gs.n[0] * ax[0] + gs.n[1] * ax[1]) : (longX ? (cx1 - ux > ux - cx0 ? 1 : -1) : (cy1 - uy > uy - cy0 ? 1 : -1));
      const ext = longX ? hx : hy, room = longX ? (sgn > 0 ? cx1 - ux : ux - cx0) - ext : (sgn > 0 ? cy1 - uy : uy - cy0) - ext;
      if (room < 0.3) sgn = -sgn;
      const rp = [ux + ax[0] * sgn * (ext + 0.22), uy + ax[1] * sgn * (ext + 0.22)];
      conn = { foot: rp, z: z0 + 1.1, unitPt: [ux + ax[0] * sgn * ext, uy + ax[1] * sgn * ext], K: 1, fromBelow: lv === 2 };
      // condensate: trap at the unit, to an in-wall drain box on the nearest closet wall (not the grille wall)
      let dw = null; for (const [k, n, face, edge] of sides) { if (!R[k] || k === gs.k) continue; const d = Math.abs(face - edge); if (!dw || d < dw.d) dw = { d, n, face }; }
      if (dw) {
        const zd = z0 + 0.45, sp = dw.n[0] ? [ux + dw.n[0] * hx, uy - hy * 0.5] : [ux - hx * 0.5, uy + dw.n[1] * hy], ep = dw.n[0] ? [dw.face - dw.n[0] * 0.1, sp[1]] : [sp[0], dw.face - dw.n[1] * 0.1];
        Q.condensateLF += run([[sp[0], sp[1], zd], [ep[0], ep[1], zd], [ep[0], ep[1], fl + 1.2]], 0.06, M.dwv, "Condensate drain");
        boxC(ep[0] - dw.n[0] * 0.02, ep[1] - dw.n[1] * 0.02, fl + 1.05, dw.n[0] ? 0.2 : 0.55, 0.6, dw.n[0] ? 0.55 : 0.2, M.dwv, "Condensate drain box");
      }
    } else {
      /* ---- attic: horizontal unit on a plywood platform on the ceiling joists ---- */
      mount = "attic";
      const zc = [avg(rooms[0], 0), avg(rooms[0], 1)]; { let sx = 0, sy = 0, sw = 0; for (const r of rooms) { const w = Math.abs(r.area); sx += avg(r, 0) * w; sy += avg(r, 1) * w; sw += w; } zc[0] = sx / sw; zc[1] = sy / sw; }
      const PL = 5.2, PW = 4.6; // platform along / across
      let best = null;
      for (let rr = 0; rr <= 16 && !best; rr += 1) for (let dx = -rr; dx <= rr; dx++) for (let dy = -rr; dy <= rr; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== rr) continue;
        for (const o of [0, 1]) {
          const cx = a.x + dx, cy = a.y + dy, u = o === 0 ? [1, 0] : [0, 1], v = [u[1], u[0]];
          let ok = true, cz = null;
          for (let i = -1; i <= 1 && ok; i += 0.25) for (let j = -1; j <= 1 && ok; j += 0.5) {
            const px = cx + u[0] * i * (PL / 2 + 1.4) + v[0] * j * PW / 2, py = cy + u[1] * i * (PL / 2 + 1.4) + v[1] * j * PW / 2;
            const r = roomAt(px, py, 1); if (!r || RT.underL2(px, py)) { ok = false; break; }
            const c = clr(px, py, 1); if (c == null || c < 3.4) ok = false; else { const z = clgOf(r, px, py); if (cz == null) cz = z; else if (Math.abs(z - cz) > 0.01) ok = false; }
          }
          if (!ok) continue;
          const sg = Math.sign((zc[o] - (o === 0 ? cx : cy))) || 1, d = Math.hypot(dx, dy);
          if (!best || d < best.d) best = { d, cx, cy, u, v, sg, clg: cz };
        }
      }
      if (!best) best = { cx: a.x, cy: a.y, u: [1, 0], v: [0, 1], sg: 1, clg: 11 };
      const { cx, cy, u, v, sg, clg } = best, P = (al, ac) => [cx + u[0] * al * sg + v[0] * ac, cy + u[1] * al * sg + v[1] * ac];
      const zP = clg + 0.62, zJ = clg + 0.1, uL = 4.8, uW = 2.1, uH = 1.75, acU = -(PW / 2 - uW / 2 - 0.1);
      const rect = (al0, al1, ac0, ac1) => { const p = P(al0, ac0), q = P(al1, ac1); return [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1])]; };
      const pr = rect(-PL / 2, PL / 2, -PW / 2, PW / 2);
      const platB = [pr[0], pr[1], pr[2], pr[3], 1, true]; blocks.push(platB); // nothing runs through the platform / unit
      boxAB(pr[0], pr[1], pr[2], pr[3], zP - 0.06, zP, M.osb, "Equipment platform · plywood on joists");
      for (const ac of [-PW / 2 + 0.3, 0, PW / 2 - 0.3]) { const q = rect(-PL / 2, PL / 2, ac - 0.06, ac + 0.06); boxAB(q[0], q[1], q[2], q[3], clg + 0.02, zP - 0.06, M.lumber, "Platform sleeper · 2x6 on joists"); }
      const pan = rect(-uL / 2 - 0.1, uL / 2 + 0.1, acU - uW / 2 - 0.1, acU + uW / 2 + 0.1); boxAB(pan[0], pan[1], pan[2], pan[3], zP, zP + 0.12, M.steel, "Secondary drain pan");
      const ub = rect(-uL / 2, uL / 2, acU - uW / 2, acU + uW / 2); unitBox = boxAB(ub[0], ub[1], ub[2], ub[3], zP + 0.12, zP + 0.12 + uH, M.unit, label);
      const uTop = zP + 0.12 + uH;
      // supply plenum off the supply end, down onto the joists where the trunk starts
      const sp = rect(uL / 2, uL / 2 + 1.4, acU - uW / 2 + 0.05, acU + uW / 2 - 0.05); boxAB(sp[0], sp[1], sp[2], sp[3], zJ, uTop, M.duct, "Supply plenum");
      S = P(uL / 2 + 1.2, acU); // (clear of the platform keep-out, still inside the plenum)
      // filter / return plenum off the return end
      const rp = rect(-uL / 2 - 1.3, -uL / 2, acU - uW / 2 + 0.05, acU + uW / 2 - 0.05); boxAB(rp[0], rp[1], rp[2], rp[3], zJ, uTop, M.duct, "Return plenum · filter rack");
      const R0 = P(-uL / 2 - 1.2, acU);
      const spB = [sp[0] - 0.1, sp[1] + 0.1, sp[2] - 0.1, sp[3] + 0.1, 1, true]; blocks.push(spB); // (only while the return is routed)
      // return grille: nearest ceiling of a living space (not a bath / closet / kitchen) the return duct can reach
      const segD = (p, a2, b2) => { const dx = b2[0] - a2[0], dy = b2[1] - a2[1], L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((p[0] - a2[0]) * dx + (p[1] - a2[1]) * dy) / L2)) : 0; return Math.hypot(a2[0] + dx * t - p[0], a2[1] + dy * t - p[1]); };
      let rg = null; const gc0 = [];
      for (const r of roomsAll) {
        if (r.lvl !== 1 || r.vaulted || wet.test(r.name || "")) continue;
        const xs = r.poly.map((p) => p[0]), ys = r.poly.map((p) => p[1]);
        for (let x = Math.min(...xs) + 1.6; x <= Math.max(...xs) - 1.6; x += 1) for (let y = Math.min(...ys) + 1.6; y <= Math.max(...ys) - 1.6; y += 1) {
          const d0 = Math.abs(x - R0[0]) + Math.abs(y - R0[1]); if (d0 <= 40 && d0 > 4) gc0.push([d0, x, y, r]);
        }
      }
      gc0.sort((p, q2) => p[0] - q2[0]);
      for (const [, x, y, r] of gc0) {
        if (!inRoomM(r, x, y, 1.6) || (clr(x, y, 1) ?? -1) < NEED_T) continue;
        // the grille face keeps off exposed beams: slide it (not the drop above the ceiling) clear by up to 0.9'
        const gp = [[0, 0], ...[0.25, 0.5, 0.75, 0.9].flatMap((d) => [[0, d], [0, -d], [d, 0], [-d, 0]])].map(([dx, dy]) => [x + dx, y + dy]).find(([gx, gy]) => offBeams(gx, gy, 0.95) && inRoomM(r, gx, gy, 1.2));
        if (!gp) continue;
        for (const o of [[R0, [x, R0[1]], [x, y]], [R0, [R0[0], y], [x, y]]]) if (pathOK(o[0], o[1], 1, NEED_T) && pathOK(o[1], o[2], 1, NEED_T) && segD(S, o[0], o[1]) >= 2.5 && segD(S, o[1], o[2]) >= 2.5) { rg = { x, y, o, r, gx: gp[0], gy: gp[1] }; break; } // (leave the trunk a way out of the supply plenum)
        if (rg) break;
      }
      blocks.splice(blocks.indexOf(spB), 1);
      if (rg) {
        const zr0 = (x, y) => RT.cavity1(x, y) + 0.12, pts = route3(rg.o, zr0);
        for (let i = 0; i < pts.length - 1; i++) {
          const p = pts[i], q = pts[i + 1];
          if (Math.abs(p[2] - q[2]) < 0.01) { boxAB(Math.min(p[0], q[0]) - (Math.abs(q[0] - p[0]) < 0.05 ? 0.8 : 0), Math.max(p[0], q[0]) + (Math.abs(q[0] - p[0]) < 0.05 ? 0.8 : 0), Math.min(p[1], q[1]) - (Math.abs(q[1] - p[1]) < 0.05 ? 0.8 : 0), Math.max(p[1], q[1]) + (Math.abs(q[1] - p[1]) < 0.05 ? 0.8 : 0), p[2] - 0.5, p[2] + 0.5, M.duct, "Return duct"); Q.returnLF += Math.hypot(q[0] - p[0], q[1] - p[1]); }
          else boxAB(p[0] - 0.8, p[0] + 0.8, p[1] - 0.8, p[1] + 0.8, Math.min(p[2], q[2]) - 0.5, Math.max(p[2], q[2]) + 0.5, M.duct, "Return duct");
        }
        // corners: a box at every bend so the legs meet
        for (const p of pts) boxAB(p[0] - 0.8, p[0] + 0.8, p[1] - 0.8, p[1] + 0.8, p[2] - 0.5, p[2] + 0.5, M.duct, "Return duct");
        const gc = clgOf(rg.r, rg.x, rg.y), zl = pts[pts.length - 1][2];
        const gx0 = rg.gx - 1.05, gx1 = rg.gx + 1.05, gy0 = rg.gy - 0.9, gy1 = rg.gy + 0.9; // drop: over the duct end, within the grille
        boxAB(Math.max(rg.x - 0.9, gx0), Math.min(rg.x + 0.9, gx1), Math.max(rg.y - 0.75, gy0), Math.min(rg.y + 0.75, gy1), gc, zl, M.duct, "Return drop");
        retGrille(gx0, gx1, gy0, gy1, gc - 0.07, gc - 0.01);
        ret = { x: rg.gx, y: rg.gy };
        for (let i = 0; i < rg.o.length - 1; i++) { const p = rg.o[i], q2 = rg.o[i + 1]; blocks.push([Math.min(p[0], q2[0]) - 0.85, Math.max(p[0], q2[0]) + 0.85, Math.min(p[1], q2[1]) - 0.85, Math.max(p[1], q2[1]) + 0.85, 1, true]); }
      }
      // attic access: a 25" x 54" pull-down stair in a ceiling beside the platform (30" headroom over it), plank catwalk between
      const hOpts = []; // [along centre, across centre, along half, across half, catwalk along0, along1, across0, across1]
      for (const g of [0.25, 0.6, 2, 4, 6]) for (const sd of [1, -1]) for (const al of [0, -1.2, 1.2, -2.2, -4.5]) { const ac = sd * (PW / 2 + g + 1.1); hOpts.push([al, ac, 2.3, 1.1, al - 1, al + 1, sd * PW / 2, ac - sd * 1.1]); }
      for (const g of [0.3, 1.5, 3]) for (const ac of [1.25]) { // off an end, on the service side (clear of the plenums)
        const a1 = PL / 2 + 1.5 + g + 1.5; hOpts.push([a1, ac, 1.1, 2.3, PL / 2, a1 - 1.1, ac - 1, ac + 1]); // (supply end: leave the trunk room to leave the plenum)
        const a2 = -(PL / 2 + 1.5 + g + 1.1); hOpts.splice(hOpts.length - 1, 0, [a2, ac, 1.1, 2.3, a2 + 1.1, -PL / 2, ac - 1, ac + 1]); // return end first
      }
      const solid = [sp, rp, ...blocks];
      for (const [al, ac, ha, hc2, c0, c1, c2, c3] of hOpts) {
        const hc = P(al, ac), r = roomAt(hc[0], hc[1], 1), h = rect(al - ha, al + ha, ac - hc2, ac + hc2), cw = rect(Math.min(c0, c1), Math.max(c0, c1), Math.min(c2, c3), Math.max(c2, c3));
        if (!r || r.vaulted || RT.underL2(hc[0], hc[1]) || Math.abs(clgOf(r, hc[0], hc[1]) - clg) > 0.01 || (clr(hc[0], hc[1], 1) ?? -1) < 2.5) continue;
        if (![[h[0] - 0.15, h[2] - 0.15], [h[1] + 0.15, h[2] - 0.15], [h[0] - 0.15, h[3] + 0.15], [h[1] + 0.15, h[3] + 0.15]].every(([x, y]) => roomAt(x, y, 1) === r)) continue;
        if (solid.some((b) => b !== platB && [h, cw].some((k) => k[0] < b[1] && k[1] > b[0] && k[2] < b[3] && k[3] > b[2]))) continue;
        const fr = 0.13;
        boxAB(h[0], h[1], h[2], h[2] + fr, clg, clg + 0.55, M.lumber, "Attic access hatch"); boxAB(h[0], h[1], h[3] - fr, h[3], clg, clg + 0.55, M.lumber, "Attic access hatch");
        boxAB(h[0], h[0] + fr, h[2], h[3], clg, clg + 0.55, M.lumber, "Attic access hatch"); boxAB(h[1] - fr, h[1], h[2], h[3], clg, clg + 0.55, M.lumber, "Attic access hatch");
        boxAB(h[0] + fr, h[1] - fr, h[2] + fr, h[3] - fr, clg - 0.04, clg, M.trimWhite || M.register, "Attic access hatch");
        if (cw[1] - cw[0] > 0.05 && cw[3] - cw[2] > 0.05) {
          boxAB(cw[0], cw[1], cw[2], cw[3], zP - 0.06, zP, M.osb, "Attic catwalk");
          const alongX = Math.abs(u[0]) > 0.5, runsAlong = Math.abs(c1 - c0) > Math.abs(c3 - c2); // sleepers under the planks, along the walk
          for (const s2 of [0.2, 0.8]) {
            if (runsAlong === alongX) boxAB(cw[0], cw[1], cw[2] + s2 * (cw[3] - cw[2]) - 0.06, cw[2] + s2 * (cw[3] - cw[2]) + 0.06, clg + 0.02, zP - 0.06, M.lumber, "Platform sleeper · 2x6 on joists");
            else boxAB(cw[0] + s2 * (cw[1] - cw[0]) - 0.06, cw[0] + s2 * (cw[1] - cw[0]) + 0.06, cw[2], cw[3], clg + 0.02, zP - 0.06, M.lumber, "Platform sleeper · 2x6 on joists");
          }
        }
        blocks.push([h[0], h[1], h[2], h[3], 1, true], [cw[0], cw[1], cw[2], cw[3], 1, true]); // keep the way to the unit clear
        break;
      }
      // refrigerant connection on the service side near the coil (supply) end; the lineset rises from the joists beside the platform
      const cp = P(uL / 2 - 0.6, acU + uW / 2), foot = P(uL / 2 - 0.6, acU + uW / 2 + 0.3);
      conn = { foot, z: zP + 0.12 + 0.55, unitPt: cp, K: 1, fromBelow: false };
      // condensate: primary drain from the coil end, down off the platform to the joists, to the nearest interior wall
      const d0 = P(uL / 2 - 1.2, acU + uW / 2), d1 = P(uL / 2 - 1.2, PW / 2 + 0.25);
      drainFrom = { a: d0, b: d1, zu: zP + 0.12 + 0.3, zf: clg + 0.2 };
    }

    /* ---- registers: candidate spots per room (ceiling) or per vaulted room (high sidewall on a wall shared with an attic room) ---- */
    const targets = [];
    for (const r of rooms) {
      const n = Math.max(1, Math.round(Math.abs(r.area) / 220));
      const xs = r.poly.map((p) => p[0]), ys = r.poly.map((p) => p[1]), bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
      if (!r.vaulted) {
        const grid = [];
        for (let x = bx0 + 1.3; x <= bx1 - 1.3; x += 1.25) for (let y = by0 + 1.3; y <= by1 - 1.3; y += 1.25) if (inRoomM(r, x, y, 1.3) && offBeams(x, y, 0.8) && (!ret || Math.hypot(x - ret.x, y - ret.y) > 4)) grid.push([x, y]);
        if (!grid.length) continue;
        const lx = bx1 - bx0 >= by1 - by0, cxr = grid.reduce((s, p) => s + p[0], 0) / grid.length, cyr = grid.reduce((s, p) => s + p[1], 0) / grid.length;
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n, pref = lx ? [bx0 + (bx1 - bx0) * f, cyr] : [cxr, by0 + (by1 - by0) * f];
          const cands = grid.map((p) => ({ x: p[0], y: p[1], pen: Math.hypot(p[0] - pref[0], p[1] - pref[1]) * 0.6 })).sort((p, q) => p.pen - q.pen).slice(0, 18);
          targets.push({ r, cands });
        }
      } else {
        const cands = [];
        for (const s of walls) {
          if (s.lvl !== r.lvl || s.ext || s.L < 1.5) continue;
          const nx = -s.uy, ny = s.ux;
          for (let d = Math.min(0, -s.L / 2 + 0.7); d <= Math.max(0, s.L / 2 - 0.7); d += 1.0) {
            const px = s.cx + s.ux * d, py = s.cy + s.uy * d;
            for (const sg of [1, -1]) {
              const off = s.t / 2 + 0.45, A = [px + nx * sg * off, py + ny * sg * off], B = [px - nx * sg * off, py - ny * sg * off];
              if (roomAt(A[0], A[1], r.lvl) !== r) continue;
              const r2 = roomAt(B[0], B[1], r.lvl); if (!r2 || r2 === r || r2.vaulted || outdoor.test(r2.name || "")) continue;
              if ((clr(B[0], B[1], K) ?? -1) < NEED_F) continue;
              const zc2 = clgOf(r2, B[0], B[1]), zReg = zc2 - 0.85, vz = RT.vaultAt(A[0], A[1], lvlBase(r.lvl, A[0], A[1]));
              if (zReg < 7.6 || vz == null || vz < zReg + 1.0) continue;
              // clear of doors / windows in that wall (a register above a door head, over its header, is fine)
              if (openings.some((o) => o.lvl === r.lvl && Math.abs((o.c[0] - px) * s.ux + (o.c[1] - py) * s.uy) < (o.w || 3) / 2 + 0.8 && Math.abs((o.c[0] - px) * nx + (o.c[1] - py) * ny) < s.t + 0.5 && lvlBase(r.lvl, px, py) + (o.head || 8) + 0.7 > zReg - 0.3)) continue;
              cands.push({ x: B[0], y: B[1], side: { wx: px, wy: py, fx: px + nx * sg * (s.t / 2 + 0.04), fy: py + ny * sg * (s.t / 2 + 0.04), z: zReg, zTop: zc2 + 0.3, ry: Math.atan2(-s.uy, s.ux), u: [s.ux, s.uy], t: s.t }, pen: 0 });
            }
          }
        }
        if (!cands.length) continue;
        const nS = Math.min(Math.max(1, Math.round(Math.abs(r.area) / 250)), cands.length);
        for (let k = 0; k < nS; k++) targets.push({ r, cands });
      }
    }

    /* ---- trunk: a straight spine (with a connector from the plenum), branches where rooms are left over ---- */
    const axisPt = (o, al, c) => (o === 0 ? [al, c] : [c, al]);
    const spineRange = (o, c, a0, need = NEED_T) => {
      const walk = (sg) => { let al = a0, good = a0, gap = 0; for (let i = 0; i < 220; i++) { const na = al + sg * 0.5, p = axisPt(o, na, c); if (crossesExt(axisPt(o, al, c), p, K) || blocked(p[0], p[1], K, need)) break; const v = clr(p[0], p[1], K); if (v === null) { if ((gap += 0.5) > 1.6) break; } else { if (v < need) break; gap = 0; good = na; } al = na; } return good; };
      return [walk(-1), walk(1)];
    };
    const chosen = [];
    const clash = (t, cd) => chosen.some((c) => Math.hypot(c.cd.x - cd.x, c.cd.y - cd.y) < (c.t.r === t.r ? 4 : 2.2));
    const reach = (leg, t, avoid, allowL) => {
      let best = null;
      for (const cd of t.cands) {
        if (avoid && clash(t, cd)) continue;
        const al = leg.o === 0 ? cd.x : cd.y, pp = leg.o === 0 ? cd.y : cd.x, len = Math.abs(pp - leg.c);
        if (al >= leg.lo + 0.4 && al <= leg.hi - 0.4 && len <= 34) {
          const T0 = axisPt(leg.o, al, leg.c);
          if (len < 0.05 || pathOK(T0, [cd.x, cd.y], K, NEED_F)) { const cost = len + cd.pen + (len < 1.5 ? 3 : 0); if (!best || cost < best.cost) best = { cost, cd, leg, al, plan: [T0, [cd.x, cd.y]] }; }
        }
        if (allowL && (!best || best.cost > 8)) for (let s = leg.lo + 0.5; s <= leg.hi - 0.5; s += 1) {
          const T0 = axisPt(leg.o, s, leg.c), mid = axisPt(leg.o, s, pp), L = len + Math.abs(al - s); if (L > 34 || len < 1.5) continue;
          const cost = L + cd.pen + 2; if (best && cost >= best.cost) continue;
          if (pathOK(T0, mid, K, NEED_F) && pathOK(mid, [cd.x, cd.y], K, NEED_F)) best = { cost, cd, leg, al: s, plan: [T0, mid, [cd.x, cd.y]] };
        }
      }
      return best;
    };
    let main = null;
    for (const o of [0, 1]) for (let d = -26; d <= 26; d += 1) {
      const c = (o === 0 ? S[1] : S[0]) + d, J = axisPt(o, o === 0 ? S[0] : S[1], c);
      if (d !== 0 && !pathOK(S, J, K, NEED_T)) continue;
      const [lo, hi] = spineRange(o, c, J[o]), leg = { o, c, lo, hi };
      let score = Math.abs(d) * 0.6, amin = J[o], amax = J[o], miss = 0;
      for (const t of targets) { const r = reach(leg, t); if (!r) { miss++; continue; } score += r.cost; amin = Math.min(amin, r.al); amax = Math.max(amax, r.al); }
      score += miss * 45 + (amax - amin) * 0.35;
      if (!main || score < main.score) main = { score, o, c, J, lo, hi, d };
    }
    const legs = [{ o: main.o, c: main.c, lo: main.lo, hi: main.hi, J: main.J[main.o], kind: "spine" }];
    if (main.d !== 0) { const o = 1 - main.o, al0 = o === 0 ? S[0] : S[1], al1 = o === 0 ? main.J[0] : main.J[1]; legs.push({ o, c: o === 0 ? S[1] : S[0], lo: Math.min(al0, al1), hi: Math.max(al0, al1), kind: "conn", fixed: true }); }
    const assign = new Map();
    const assignAll = () => {
      const open = targets.filter((t) => !assign.has(t));
      // cheapest first so the best spots go to the shortest runs
      const scored = open.map((t) => { let b = null; for (const lg of legs) { const r = reach(lg, t, false, false); if (r && (!b || r.cost < b.cost)) b = r; } return [t, b ? b.cost : 999]; }).sort((p, q) => p[1] - q[1]);
      for (const [t] of scored) {
        let b = null;
        for (const lg of legs) { const r = reach(lg, t, true, false); if (r && (!b || r.cost < b.cost)) b = r; }
        if (!b) for (const lg of legs) { const r = reach(lg, t, true, true); if (r && (!b || r.cost < b.cost)) b = r; }
        if (b) { assign.set(t, b); chosen.push({ t, cd: b.cd }); }
      }
    };
    assignAll();
    for (let it = 0; it < 4 && targets.some((t) => !assign.has(t)); it++) {
      const open = targets.filter((t) => !assign.has(t));
      let bb = null;
      for (const lg of legs) {
        if (lg.fixed) continue;
        for (let s = lg.lo + 0.5; s <= lg.hi - 0.5; s += 1) {
          const o = 1 - lg.o, [lo, hi] = spineRange(o, s, lg.c);
          if (hi - lo < 3) continue;
          const leg = { o, c: s, lo, hi };
          let sc = 0, amin = lg.c, amax = lg.c; for (const t of open) { const r = reach(leg, t, true, false); if (r) { sc += 60 - r.cost; amin = Math.min(amin, r.al); amax = Math.max(amax, r.al); } }
          sc -= (amax - amin) * 0.5;
          if (sc > 0 && (!bb || sc > bb.sc)) bb = { sc, leg: { ...leg, J: lg.c, kind: "branch", parent: lg } };
        }
      }
      if (!bb) break;
      legs.push(bb.leg); assignAll();
    }
    // extents of each leg: its junction, its takeoffs and its branches' junctions, + an end cap
    const zt = zT(K), zf = zF(K);
    for (const lg of legs) {
      let lo, hi;
      if (lg.fixed) { lo = lg.lo; hi = lg.hi; } else {
        const al = [lg.J]; for (const r of assign.values()) if (r.leg === lg) al.push(r.al); for (const b of legs) if (b.parent === lg) al.push(b.c);
        lo = Math.max(lg.lo, Math.min(...al) - 0.9); hi = Math.min(lg.hi, Math.max(...al) + 0.9);
      }
      lg.ext = [lo, hi];
      const pts = RT.routeH(axisPt(lg.o, lo, lg.c), axisPt(lg.o, hi, lg.c), zt);
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        if (Math.abs(p[2] - q[2]) < 0.01) {
          const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 0.02) continue;
          const bx = lg.o === 0 ? [Math.min(p[0], q[0]), Math.max(p[0], q[0]), p[1] - W / 2, p[1] + W / 2] : [p[0] - W / 2, p[0] + W / 2, Math.min(p[1], q[1]), Math.max(p[1], q[1])];
          boxAB(bx[0], bx[1], bx[2], bx[3], p[2] - hT / 2, p[2] + hT / 2, M.duct, "Supply trunk"); trunkBox.push([...bx, p[2] - hT / 2, p[2] + hT / 2]);
          Q.ductLF += L;
        } else {
          boxAB(p[0] - W / 2, p[0] + W / 2, p[1] - W / 2, p[1] + W / 2, Math.min(p[2], q[2]) - hT / 2, Math.max(p[2], q[2]) + hT / 2, M.duct, "Supply trunk");
          Q.ductLF += Math.abs(q[2] - p[2]);
        }
      }
      if (!lg.fixed) for (const [end, sg] of [[lo, -1], [hi, 1]]) {
        if (lg.kind === "branch" && Math.abs(end - lg.J) < 1.0) continue; // this end sits in the parent trunk
        const p = axisPt(lg.o, end, lg.c), z = zt(p[0] - (lg.o === 0 ? sg * 0.3 : 0), p[1] - (lg.o === 1 ? sg * 0.3 : 0));
        if (lg.o === 0) boxAB(end - (sg < 0 ? 0 : 0.06), end + (sg < 0 ? 0.06 : 0), p[1] - W / 2 - 0.04, p[1] + W / 2 + 0.04, z - hT / 2 - 0.04, z + hT / 2 + 0.04, M.steel, "Trunk end cap");
        else boxAB(p[0] - W / 2 - 0.04, p[0] + W / 2 + 0.04, end - (sg < 0 ? 0 : 0.06), end + (sg < 0 ? 0.06 : 0), z - hT / 2 - 0.04, z + hT / 2 + 0.04, M.steel, "Trunk end cap");
      }
    }
    // runouts: takeoff on the trunk → flex through the cavity → boot + register
    for (const [t, rr] of assign) {
      const pts = route3(rr.plan, zf);
      pts[0] = [pts[0][0], pts[0][1], zt(pts[0][0], pts[0][1]) - 0.08]; // starts at the trunk's side collar
      for (let i = 0; i < pts.length - 1; i++) flex.push([...pts[i], ...pts[i + 1]]);
      const last = pts[pts.length - 1], cd = rr.cd;
      if (!cd.side) {
        const zc = clgOf(t.r, cd.x, cd.y);
        if (last[2] > zc + 0.6) flex.push([cd.x, cd.y, last[2], cd.x, cd.y, zc + 0.42]);
        boots.push([cd.x, zc + 0.24, cd.y, 0]); regs.push([cd.x, zc - 0.05, cd.y]);
      } else { // over the shared wall, then down inside it to a wall boot behind the high sidewall register
        const sd = cd.side;
        flex.push([last[0], last[1], last[2], sd.wx, sd.wy, last[2]]);
        flex.push([sd.wx, sd.wy, last[2], sd.wx, sd.wy, sd.zTop]);
        drops.push([sd.wx, (sd.z - 0.4 + sd.zTop) / 2, sd.wy, sd.ry, sd.zTop - sd.z + 0.4, sd.t]);
        sideRegs.push([sd.fx, sd.z, sd.fy, sd.ry]);
      }
    }
    const dropped = targets.filter((t) => !assign.has(t)).length;
    if (dropped) console.info(`[hvac] ${a.id}: ${dropped} of ${targets.length} runouts dropped (no attic / joist-bay path to the room):`, targets.filter((t) => !assign.has(t)).map((t) => t.r.name || "?").join(", "));

    /* ---- lineset: from the wall penetration along the joists to the unit (up through the floor for a 2nd-floor closet) ---- */
    const li = lineIn[ai] || lineIn[Math.min(ai, lineIn.length - 1)];
    if (li && ai < H.condensers.length) {
      const o = axisRoute(li.P0, conn.foot, 1, NEED_L), zl = zL(1, ai), pts = route3(o, zl);
      pts.unshift([li.P0[0], li.P0[1], li.z]);
      const lastP = pts[pts.length - 1];
      pts.push([conn.foot[0], conn.foot[1], conn.z], [conn.unitPt[0], conn.unitPt[1], conn.z]);
      Q.linesetLF += run(pts, 0.075, M.lineset, "Refrigerant lineset");
    }
    /* ---- attic unit condensate: off the platform, along the joists to the nearest interior wall, down inside it ---- */
    if (drainFrom) {
      const { a: d0, b: d1, zu, zf: zj } = drainFrom;
      let bw = null;
      for (const s of walls) {
        if (s.lvl !== 1 || s.ext || s.L < 2) continue;
        const al = Math.max(-s.L / 2 + 0.5, Math.min(s.L / 2 - 0.5, (d1[0] - s.cx) * s.ux + (d1[1] - s.cy) * s.uy)), px = s.cx + s.ux * al, py = s.cy + s.uy * al, d = Math.abs(px - d1[0]) + Math.abs(py - d1[1]);
        if (d < 1.2 || (bw && d >= bw.d)) continue;
        const o = axisRoute(d1, [px, py], 1, NEED_L); let ok = true; for (let i = 0; i < o.length - 1; i++) ok = ok && pathOK(o[i], o[i + 1], 1, NEED_L);
        if (ok) bw = { d, px, py, o };
      }
      const pts = [[d0[0], d0[1], zu], [d1[0], d1[1], zu], [d1[0], d1[1], zj]];
      if (bw) { for (const p of bw.o.slice(1)) pts.push([p[0], p[1], zj]); const r = roomAt(bw.px + 0.6, bw.py + 0.6, 1) || roomAt(bw.px - 0.6, bw.py - 0.6, 1); const zw = r ? clgOf(r, bw.px, bw.py) : zj - 0.2; pts.push([bw.px, bw.py, zw - 0.3]); boxC(bw.px, bw.py, zw - 0.05, 0.3, 0.5, 0.3, M.dwv, "Condensate drain box"); }
      Q.condensateLF += run(pts, 0.06, M.dwv, "Condensate drain");
    }
  }

  /* ---- instanced: flex, boots, wall boots, registers ---- */
  const dir = new THREE.Vector3(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.33, 0.33, 1, 10), M.flex, Math.max(1, flex.length));
  flex.forEach(([ax, ay, az, bx, by, bz], i) => {
    const A = new THREE.Vector3(ax, az, ay), Bv = new THREE.Vector3(bx, bz, by); dir.copy(Bv).sub(A); const len = dir.length() || 0.01; dir.normalize();
    q.setFromUnitVectors(UP, dir); pos.copy(A).add(Bv).multiplyScalar(0.5); sc.set(1, len, 1); m4.compose(pos, q, sc); im.setMatrixAt(i, m4); Q.flexLF += len;
  });
  im.count = flex.length; G.hvac.add(pick(im, "Flex runout · R-8 insulated"));
  const one = new THREE.Vector3(1, 1, 1);
  const bt = new THREE.InstancedMesh(new THREE.BoxGeometry(1.0, 0.48, 0.5), M.duct, Math.max(1, boots.length));
  boots.forEach(([x, z, y], i) => { m4.makeTranslation(x, z, y); bt.setMatrixAt(i, m4); }); bt.count = boots.length; G.hvac.add(pick(bt, "Register boot"));
  const wb = new THREE.InstancedMesh(new THREE.BoxGeometry(1.0, 1, 1), M.duct, Math.max(1, drops.length));
  drops.forEach(([x, z, y, ry, h, t], i) => { q.setFromAxisAngle(UP, ry); m4.compose(pos.set(x, z, y), q, sc.set(1.0, h, Math.max(0.2, t - 0.08))); wb.setMatrixAt(i, m4); }); wb.count = drops.length; G.hvac.add(pick(wb, "Wall stack boot"));
  const rg = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 0.08, 0.6), M.register, Math.max(1, regs.length));
  regs.forEach(([x, y, z], i) => { m4.makeTranslation(x, y, z); rg.setMatrixAt(i, m4); }); rg.count = regs.length; G.hvac.add(pick(rg, "Supply register"));
  const sr = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 0.6, 0.08), M.register, Math.max(1, sideRegs.length));
  sideRegs.forEach(([x, y, z, ry], i) => { q.setFromAxisAngle(UP, ry); m4.compose(pos.set(x, y, z), q, one); sr.setMatrixAt(i, m4); }); sr.count = sideRegs.length;
  G.hvac.add(pick(sr, "Sidewall supply register"));
  Q.registers = regs.length + sideRegs.length;
  return { regs, sideRegs };
}
