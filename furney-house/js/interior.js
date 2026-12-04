// Installed-product detail for the Furney twin: casework (doors, drawers, toe kicks, pulls, eased-edge tops,
// backsplashes), plumbing fixtures and fittings, trim (baseboards, casings, jamb returns, stools), door leaves with
// hinges and levers (pivoted for opening), switch / receptacle plates, thermostats, return grilles and ceiling
// fixtures. Everything is placed from model.json (casework, plumbing.fixtures, electrical devices, hvac, openings).
// No furniture (owner's rule).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Buf, box, boxFaces, slab, P, V3, inPoly, polyArea, placed, yawOf } from "./geom.js?v=27";
import { products, deviceMaterial } from "./devices.js?v=27";
import * as PR from "./products.js?v=27";
import * as TX from "./textures.js?v=27";

// products.js output collected by (material, label) and merged into one mesh each at the end
function prodSink(C) {
  const { M } = C, PM = prodMats(M), SM = selMats(M), groups = new Map();
  const base = { por: M.porcelain, chrome: M.chrome, steel: M.steel, dark: M.hw, white: PM.white, bowl: PM.bowl, bowlSteel: PM.bowlSteel, glass: PM.glass, copper: PM.copper, clear: M.glass };
  const matOf = (k, zone) => (k === "panel" ? SM.cab[(ZONE_FIN[zone] || {}).cab || "oak"] : base[k] || SM[k]);
  return {
    matOf,
    put(o, x, y, z, yaw, zone, label) {
      for (const k in o) {
        if (!o[k] || !o[k].length) continue; const m = matOf(k, zone); if (!m || !m.isMaterial) continue;
        const key = m.uuid + "|" + (label || ""); let g = groups.get(key); if (!g) groups.set(key, (g = { m, label, list: [] }));
        for (const q of o[k]) g.list.push(placed(q, x, y, z, yaw));
      }
    },
    flush(grp) {
      for (const { m, label, list } of groups.values()) {
        const g = mergeGeometries(list, false); if (!g) continue;
        const me = new THREE.Mesh(g, m); me.castShadow = !m.transparent && !m.emissiveMap; me.receiveShadow = true; if (m.transparent) me.renderOrder = 5;
        grp.add(label ? C.pick(me, label) : me);
      }
      groups.clear();
    },
  };
}

/* ───────── shared spatial queries ───────── */
export function makeQueries(C) {
  const { model } = C;
  const walls = model.walls.filter((w) => !w.post);
  const posts = model.walls.filter((w) => w.post);
  // distance from a point to a wall rectangle (0 inside)
  const rectD = (w, x, y) => { const [cx, cy, ux, uy, L, T] = w.r; const al = Math.abs((x - cx) * ux + (y - cy) * uy) - L / 2, ac = Math.abs(-(x - cx) * uy + (y - cy) * ux) - T / 2; return Math.hypot(Math.max(al, 0), Math.max(ac, 0)); };
  const wallClear = (x, y, lvl, incPosts = true) => { let d = 1e9; for (const w of incPosts ? model.walls : walls) if (w.lvl === lvl) d = Math.min(d, rectD(w, x, y)); return d; };
  const inWall = (x, y, lvl, pad = 0) => walls.some((w) => w.lvl === lvl && rectD(w, x, y) <= pad);
  // nearest wall face to a point: { x, y (point on the face), n (face normal, into the room), u, w, d }
  const nearestFace = (x, y, lvl, maxD = 1.2, endPad = 0.12) => {
    let best = null;
    for (const w of walls) {
      if (w.lvl !== lvl) continue;
      const [cx, cy, ux, uy, L, T] = w.r;
      const al = (x - cx) * ux + (y - cy) * uy; if (Math.abs(al) > L / 2 - endPad) continue;
      const ac = -(x - cx) * uy + (y - cy) * ux; if (Math.abs(ac) > T / 2 + maxD) continue;
      const d = Math.abs(Math.abs(ac) - T / 2);
      if (!best || d < best.d) best = { d, w, al, ac };
    }
    if (!best) return null;
    const { w, al, ac } = best, [cx, cy, ux, uy, , T] = w.r;
    let s = Math.sign(ac) || 1;
    const px = cx + ux * al, py = cy + uy * al;
    if (Math.abs(ac) <= T / 2 + 0.02) { // drawn on the wall line: put it on the side with a room (inside for exterior walls)
      if (w.ext && w.n) s = -Math.sign(-uy * w.n[0] + ux * w.n[1]) || 1;
      else { const rA = C.roomAt(px - uy * (T / 2 + 0.7), py + ux * (T / 2 + 0.7), lvl), rB = C.roomAt(px + uy * (T / 2 + 0.7), py - ux * (T / 2 + 0.7), lvl); if (rA && !rB) s = 1; else if (rB && !rA) s = -1; }
    }
    const n = [-uy * s, ux * s];
    const outward = w.ext && w.n && n[0] * w.n[0] + n[1] * w.n[1] > 0;
    const off = T / 2 + (outward ? (w.mat === "siding" ? C.VEN_SIDING : C.VEN_STONE) : 0);
    return { x: px + n[0] * off, y: py + n[1] * off, n, u: [ux, uy], w, d: best.d, outward };
  };
  const cwAt = (x, y, lvl, types, pad = 0) => (model.casework || []).find((c) => c.lvl === lvl && (!types || types.includes(c.t)) && x >= c.r[0] - pad && x <= c.r[2] + pad && y >= c.r[1] - pad && y <= c.r[3] + pad);
  // Where a wall-mounted device (plate, sconce, grille) actually lands: the nearest built wall face, counting the wall left
  // under a window sill / over a head (model.walls are split around openings), kept `endPad` in from the wall's ends so it
  // never hangs past a jamb or into a corner. a0..a1 = device height range above its floor. → nearestFace-style record.
  const opWalls = new Map();
  const wallsAt = (lvl, a0, a1) => {
    const k = `${lvl}|${a0.toFixed(2)}|${a1.toFixed(2)}`; if (opWalls.has(k)) return opWalls.get(k);
    const list = walls.filter((w) => w.lvl === lvl);
    for (const o of model.openings) {
      if (o.lvl !== lvl || !o.u || !(o.w > 0)) continue;
      const sill = o.sill || 0, head = o.head ?? 8;
      if (!(a1 < sill - 0.02)) continue; // only the wall under a sill is certain (over a head the room may run on up to a vault)
      void head;
      const host = model.walls[o.host] || {};
      list.push({ lvl, r: [o.c[0], o.c[1], o.u[0], o.u[1], o.w, o.t || host.r?.[5] || 0.33], ext: o.ext, n: host.n, mat: host.mat, op: o });
    }
    opWalls.set(k, list); return list;
  };
  const mountFace = (x, y, lvl, a0, a1, maxD = 1.6, endPad = 0.3) => {
    let best = null;
    for (const w of wallsAt(lvl, a0, a1)) {
      const [cx, cy, ux, uy, L, T] = w.r, lim = Math.max(0, L / 2 - endPad);
      const al = (x - cx) * ux + (y - cy) * uy, ac = -(x - cx) * uy + (y - cy) * ux, alc = Math.max(-lim, Math.min(lim, al));
      const d = Math.hypot(al - alc, Math.max(0, Math.abs(ac) - T / 2));
      if (d > maxD) continue;
      if (!best || d < best.d - 1e-6) best = { d, w, al: alc, ac };
    }
    if (!best) return null;
    const { w, al, ac } = best, [cx, cy, ux, uy, , T] = w.r;
    let s = Math.sign(ac) || 1;
    const px = cx + ux * al, py = cy + uy * al;
    if (Math.abs(ac) <= T / 2 + 0.02) {
      if (w.ext && w.n) s = -Math.sign(-uy * w.n[0] + ux * w.n[1]) || 1;
      else { const rA = C.roomAt(px - uy * (T / 2 + 0.7), py + ux * (T / 2 + 0.7), lvl), rB = C.roomAt(px + uy * (T / 2 + 0.7), py - ux * (T / 2 + 0.7), lvl); if (rA && !rB) s = 1; else if (rB && !rA) s = -1; }
    }
    const n = [-uy * s, ux * s];
    const outward = w.ext && w.n && n[0] * w.n[0] + n[1] * w.n[1] > 0;
    const off = T / 2 + (outward ? (w.mat === "siding" ? C.VEN_SIDING : C.VEN_STONE) : 0);
    return { x: px + n[0] * off, y: py + n[1] * off, n, u: [ux, uy], w, d: best.d, outward };
  };
  return { walls, posts, rectD, wallClear, inWall, nearestFace, mountFace, cwAt };
}

// materials the product builders (products.js) need beyond the shared set: inside-out bowls, appliance white, copper, door glass
function prodMats(M) {
  if (M._pr) return M._pr;
  const bowl = M.basin.clone(); bowl.side = THREE.BackSide; bowl.color = new THREE.Color(0xf4f4f1); // glazed china catches the room light; the counter shadow would read it as a dark hole
  const bowlSteel = M.steel.clone(); bowlSteel.side = THREE.BackSide; bowlSteel.roughness = 0.42; bowlSteel.metalness = 0.55; bowlSteel.color = new THREE.Color(0xa9aeb2); // brushed 16 ga, not a mirror
  M._pr = { bowl, bowlSteel,
    white: new THREE.MeshStandardMaterial({ color: 0xf3f3f1, roughness: 0.3, metalness: 0.0, envMapIntensity: 0.8 }),
    copper: new THREE.MeshStandardMaterial({ color: 0xb8734a, roughness: 0.35, metalness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1c2328, roughness: 0.06, metalness: 0.4, envMapIntensity: 1.2 }) };
  return M._pr;
}

/* ───────── Final Selections (selections book 12/2026): finishes per room ───────── */
// Cabinet finish (p13 / p6), countertop (p3–4), splash and edge per room. Zones come from the casework / fixture label,
// else from the room the point is in.
const ZONE_FIN = {
  kitchen: { cab: "oak", ctr: "negresco", shaker: true, splash: "kitTile" },
  island: { cab: "oak", ctr: "ijen", shaker: true, edge: 2.75 / 12 }, // 2-3/4" mitered edge
  great: { cab: "oak", ctr: "negresco" },
  pantry: { cab: "cheat", ctr: "montblanc" },
  utility: { cab: "cheat", ctr: "beverly", splashH: 4 / 12 }, craft: { cab: "cheat", ctr: "beverly", splashH: 4 / 12 }, mud: { cab: "cheat", ctr: "beverly" },
  game: { cab: "russet", ctr: "cloud" }, den: { cab: "russet", ctr: "negresco" }, study: { cab: "russet", ctr: "negresco" },
  outdoor: { cab: "stoneExt", ctr: "blackpearl" },
  pwdr1: { cab: "russet", ctr: "cosmic", splashH: 0.75 }, pwdr2: { cab: "balboa", ctr: "macaubus" },
  primary: { cab: "oak", ctr: "rhino" }, wic: { cab: "balboa", ctr: "rhino" },
  bath2: { cab: "russet", ctr: "infinity" }, bath3: { cab: "balboa", ctr: "montblanc" }, bath4: { cab: "balboa", ctr: "montblanc" },
  bath5: { cab: "cheat", ctr: "beverly" }, bath6: { cab: "russet", ctr: "mustang", edge: 2.75 / 12 },
};
// plumbing finish per room (pp. 14–19): lav / shower trim finish key and toilet lever
const ZONE_PLUMB = {
  kitchen: "gold", pantry: "gold", utility: "gold", game: "black", outdoor: "steel",
  primary: "fgold", bath2: "gold", bath3: "bgold", bath4: "bgold", bath5: "nickel", bath6: "gold", pwdr1: "black", pwdr2: "chrome",
};
const LEVER = { pwdr1: "black", pwdr2: "chrome", bath2: "bgold", bath3: "bgold", bath4: "bgold", bath5: "nickel", bath6: "bgold" };
const GLASS_HW = { primary: "fgold", bath2: "bgold", bath3: "bgold", bath4: "bgold", bath5: "nickel", bath6: "bgold" }; // p12 shower door hardware
function zoneOfText(s) {
  s = s || "";
  if (/outdoor|grill/i.test(s)) return "outdoor";
  if (/island/i.test(s)) return "island";
  if (/pantry|wet bar|FRZ|REF col|coffee|over 24/i.test(s)) return "pantry";
  if (/game/i.test(s)) return "game";
  if (/utility|washer|dog/i.test(s)) return "utility";
  if (/craft/i.test(s)) return "craft";
  if (/mud/i.test(s)) return "mud";
  if (/powder 1|pwdr 1/i.test(s)) return "pwdr1";
  if (/powder 2|pwdr 2/i.test(s)) return "pwdr2";
  const m = /bath\s*(\d)/i.exec(s); if (m) return "bath" + m[1];
  if (/primary w\.?i\.?c/i.test(s)) return "wic";
  if (/primary|tub deck|steam|UM tub/i.test(s)) return "primary";
  if (/great/i.test(s)) return "great";
  if (/study/i.test(s)) return "study";
  if (/\bden\b/i.test(s)) return "den";
  if (/kitchen|ref|dishwasher|48" range/i.test(s)) return "kitchen";
  return null;
}
function zoneAt(C, x, y, lvl, label) {
  const z = zoneOfText(label); if (z) return z;
  const r = C.roomAt(x, y, lvl); return (r && zoneOfText(r.name)) || "kitchen";
}
// materials for the selections: finishes (metal), cabinet paints / stains, slabs, tile, refractory
function selMats(M) {
  if (M._sel) return M._sel;
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0, ...o });
  const pbr = (s, o = {}, ns = 1) => std({ map: s.map, normalMap: s.normalMap, normalScale: new THREE.Vector2(ns, ns), roughnessMap: s.roughnessMap, aoMap: s.aoMap, aoMapIntensity: 0.8, roughness: 1, ...o });
  const metal = (c, r) => std({ color: c, roughness: r, metalness: 1 });
  const back = (c, r) => std({ color: c, roughness: r, side: THREE.BackSide });
  const tint = (m, c) => { const q = m.clone(); q.color = new THREE.Color(c); return q; };
  const S = {
    gold: metal(0xd2b07a, 0.3), // Brizo Luxe Gold: champagne brass
    fgold: metal(0xdcb468, 0.2), // California Faucets French Gold: warmer, brighter, polished
    bgold: metal(0xc79e62, 0.4), // Signature Hardware Brushed Gold / satin brass
    nickel: metal(0xbdb7ad, 0.34), pnickel: metal(0xd3cdc2, 0.1),
    black: std({ color: 0x1c1c1c, roughness: 0.62, metalness: 0.25 }),
    red: std({ color: 0x9a1418, roughness: 0.28, metalness: 0.2 }), // Wolf red knobs
    gsteel: std({ color: 0x6f7275, roughness: 0.32, metalness: 0.85 }),
    lit: std({ color: 0x0c0d0f, emissive: 0xbfd6ff, emissiveIntensity: 0.55, roughness: 0.2 }),
    tint: std({ color: 0x1a1d20, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false }), // cooler door glass: low-E, lightly tinted
    cinder: back(0x5a5753, 0.62), coal: back(0x262626, 0.6), concrete: back(0x2c2c2b, 0.85), // SILGRANIT Cinder / Coal Black, Linkasink black concrete
    wine: std({ map: TX.coolerTex("wine"), emissive: 0xffffff, emissiveMap: TX.coolerTex("wine"), emissiveIntensity: 0.35, roughness: 0.6 }),
    bev: std({ map: TX.coolerTex("bev"), emissive: 0xffffff, emissiveMap: TX.coolerTex("bev"), emissiveIntensity: 0.2, roughness: 0.6 }),
  };
  // cabinets (p13): rift white oak natural (kitchen, great room, primary bath), Russet on clear alder (game, den, study,
  // powder 1, baths 2 & 6), Benjamin Moore Cheating Heart 1618 paint (pantry, utility, mud, craft, bath 5), Balboa Mist
  // OC-27 paint (baths 3 & 4, powder 2, primary WIC)
  S.cab = { oak: M.cab, russet: tint(M.door, 0xc0927c), cheat: std({ color: 0x4b4946, roughness: 0.42 }), balboa: std({ color: 0xd8d3ca, roughness: 0.42 }), stoneExt: M.stone };
  // slabs (p3–4)
  const slab = (o, rough = 1) => pbr(TX.slabStoneSet(o), {}, rough);
  S.ctr = {
    negresco: slab({ seed: 81, base: "#2b2b2d", vein: "#a4a39f", vein2: "#6d6c69", veinK: 0.75, fineK: 0.5, s1: 40, s2: 70, cloudK: 0.1, flecks: 0.04, fleckCol: "#5c5b58", rough: 0.34, res: 1024 }), // Negresco: black with white veining (honed)
    ijen: slab({ seed: 83, base: "#74838e", cloud2: "#93a1aa", vein: "#dde2e4", vein2: "#3f4c58", veinK: 0.8, fineK: 0.6, s1: 22, s2: 50, cloudK: 0.14, warp: 1.5, rough: 0.14, res: 1024 }), // Ijen Blue quartzite
    montblanc: slab({ seed: 85, base: "#e7e5e1", vein: "#9b9c9d", vein2: "#c2c2c0", veinK: 0.55, fineK: 0.5, d1: [1, 4], s1: 34, cloudK: 0.06, rough: 0.16, res: 512 }),
    beverly: slab({ seed: 87, base: "#8d9aa4", cloud2: "#a9b3b9", vein: "#dfe3e4", vein2: "#5c6a75", veinK: 0.6, fineK: 0.4, cloudK: 0.1, rough: 0.18, res: 512 }),
    cloud: slab({ seed: 89, base: "#e9e8e5", cloud2: "#d3d3d1", vein: "#b9b9b7", veinK: 0.35, fineK: 0.3, cloudK: 0.1, rough: 0.16, res: 512 }),
    blackpearl: slab({ seed: 91, base: "#1f2022", vein: "#3a3b3e", veinK: 0.2, fineK: 0.2, flecks: 0.1, fleckCol: "#8a8f96", rough: 0.55, leather: 0.06, res: 512 }), // leathered
    cosmic: slab({ seed: 93, base: "#ecebe7", vein: "#7d7972", vein2: "#a8a39a", veinK: 0.8, fineK: 0.5, s1: 22, rough: 0.4, leather: 0.04, res: 512 }),
    macaubus: slab({ seed: 95, base: "#e8e8e4", vein: "#8f948f", vein2: "#b7bab4", veinK: 0.7, fineK: 0.6, d1: [1, 3], s1: 30, rough: 0.16, res: 512 }),
    rhino: slab({ seed: 97, base: "#eeede9", vein: "#7f8184", vein2: "#a9aaac", veinK: 1, fineK: 0.6, s1: 20, s2: 44, warp: 1.7, rough: 0.14, res: 1024 }), // Bianco Rhino marble
    infinity: slab({ seed: 99, base: "#efeeeb", vein: "#bdbcb8", veinK: 0.45, fineK: 0.35, rough: 0.15, res: 512 }),
    mustang: slab({ seed: 101, base: "#ecebe7", vein: "#8a8580", vein2: "#b9b4ac", veinK: 0.7, fineK: 0.5, s1: 24, rough: 0.15, res: 512 }),
    limestone: slab({ seed: 103, base: "#e4dccb", vein: "#d2c8b4", veinK: 0.25, fineK: 0.2, cloudK: 0.08, flecks: 0.03, fleckCol: "#cbbfa8", rough: 0.75, res: 512 }), // smooth-cut white limestone
  };
  S.kitTile = pbr(TX.wallTileSet({ w: 12, h: 3, ft: 4, base: "#ebe8e2", grout: "#f1efea", bond: 0.5, vein: "#a8a49c", veinK: 0.5, gloss: 0.38, seed: 7 }), {}, 0.9); // Calacatta Renaissance honed 3x12, Arctic White grout
  S.hood = TX.macro(std({ color: 0x2f2d2b, roughness: 0.85 }), { scale: 2.2, amt: 0.08, scale2: 0.6, amt2: 0.05 }); // Roman Clay "Fade to Black"
  S.shower = {
    primary: [pbr(TX.wallTileSet({ w: 24, h: 12, ft: 4, base: "#a3a4a3", grout: "#9c9d9c", bond: 0.5, gw: 0.0625, tone: 0.04, gloss: 0.5, seed: 11 }), {}, 0.8), pbr(TX.roundsSet({ base: "#8b9093", grout: "#9fa2a3" }), {}, 1)],
    bath2: [pbr(TX.wallTileSet({ w: 3, h: 12, ft: 3, base: "#ece9e1", grout: "#f2f1ec", bond: 0.5, tone: 0.07, gloss: 0.12, zellige: 1, seed: 13 }), {}, 1), pbr(TX.wallTileSet({ w: 2, h: 2, ft: 1, base: "#dad8d2", grout: "#eeedea", bond: 0, gloss: 0.4, seed: 15, res: 512 }), {}, 1)],
    bath6: [pbr(TX.wallTileSet({ w: 3, h: 8, ft: 2, base: "#e3dccb", grout: "#b8b2a6", bond: 0.5, tone: 0.05, gloss: 0.12, zellige: 0.5, seed: 17 }), {}, 1), pbr(TX.wallTileSet({ w: 2, h: 2, ft: 1, base: "#eeece8", grout: "#f4f3f0", bond: 0, vein: "#c2a878", veinK: 0.5, gloss: 0.3, seed: 19, res: 512 }), {}, 1)],
  };
  S.herring = pbr(TX.herringboneSet({ base: "#b48a64", mortar: "#5a4a3d", soot: 0.35 }), {}, 1); // Biltmore herringbone refractory
  S.herringW = pbr(TX.herringboneSet({ base: "#e9e5dc", mortar: "#b9b3a8", seed: 14, tone: 0.06 }), {}, 1); // white herringbone panels (patio)
  M._sel = S; return S;
}

// append any three geometry (scene coordinates) to a Buf, uv from plan x / height
function bufGeo(buf, g) {
  const q = g.index ? g.toNonIndexed() : g, ps = q.attributes.position, ns = q.attributes.normal;
  for (let i = 0; i < ps.count; i++) { buf.p.push(ps.getX(i), ps.getY(i), ps.getZ(i)); buf.n.push(ns.getX(i), ns.getY(i), ns.getZ(i)); buf.uv.push(ps.getZ(i), ps.getY(i)); }
}

/* ───────── casework ───────── */
// Frame of a run: along axis a, front direction f (away from the wall it stands against), length L, depth D.
function runFrame(C, Qy, c) {
  const [x0, y0, x1, y1] = c.r, w = x1 - x0, d = y1 - y0, x = (x0 + x1) / 2, y = (y0 + y1) / 2;
  if (c.f) { // front direction given in the data (a run whose clearances are ambiguous, or a unit deeper than it is wide)
    const a = [Math.abs(c.f[1]), Math.abs(c.f[0])];
    return { x, y, a, f: c.f, L: a[0] ? w : d, D: a[0] ? d : w, against: true };
  }
  const alongX = w >= d, a = alongX ? [1, 0] : [0, 1], L = Math.max(w, d), D = Math.min(w, d);
  const cands = alongX ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]];
  const clr = cands.map((f) => Qy.wallClear(x + f[0] * (D / 2 + 0.45), y + f[1] * (D / 2 + 0.45), c.lvl));
  let f;
  // an island whose top overhangs one side (seating) works from the other side, whatever the open floor beyond the overhang
  const ovTop = (C.model.casework || []).find((q) => q !== c && q.t === "top" && q.lvl === c.lvl && q.r[0] < x1 && q.r[2] > x0 && q.r[1] < y1 && q.r[3] > y0);
  const ov = ovTop && (alongX ? [ovTop.r[3] - y1, y0 - ovTop.r[1]] : [ovTop.r[2] - x1, x0 - ovTop.r[0]]);
  if (ov && Math.abs(ov[0] - ov[1]) > 0.6) f = ov[0] > ov[1] ? cands[1] : cands[0];
  else if (Math.abs(clr[0] - clr[1]) > 0.25) f = clr[0] > clr[1] ? cands[0] : cands[1];
  else { // free-standing: face away from the counter overhang (island seating), else toward the room's middle
    const top = (C.model.casework || []).find((q) => q !== c && q.t === "top" && q.lvl === c.lvl && q.r[0] < x1 && q.r[2] > x0 && q.r[1] < y1 && q.r[3] > y0);
    if (top) { const tx = (top.r[0] + top.r[2]) / 2 - x, ty = (top.r[1] + top.r[3]) / 2 - y; f = cands[0][0] * tx + cands[0][1] * ty > 0 ? cands[1] : cands[0]; }
    else f = cands[0];
  }
  const back = Math.min(...clr) < 0.6 || clr[cands.indexOf(f) ^ 1] < 0.6;
  return { x, y, a, f, L, D, against: back && Math.max(...clr) - Math.min(...clr) > 0.25 };
}

// Under-cabinet LED strips (sheet 9 "ucl" symbols) are only real where an upper cabinet hangs above the counter. Each one is
// re-hosted on the underside of the upper it sits under: one strip per upper, running its length 2½" behind the door faces.
// Symbols with no upper above (craft room west wall, utility east/south walls, the hall bench) are dropped, so no strip is
// left stuck to a bare wall. Runs before house.js's buildElectrical, which places the strips from these device records.
function hostUnderCabinetLights(C, Qy) {
  const { model, Q } = C;
  const uppers = (model.casework || []).filter((c) => c.t === "upper" && (c.z0 ?? 4.5) < 6); // not the boxes over the refrigerators
  let kept = 0, dropped = 0;
  for (const E of model.electrical || []) {
    if (!E.devices || E.garage) continue;
    const used = new Set();
    E.devices = E.devices.filter((d) => {
      if (d.t !== "ucl") return true;
      const pad = 0.45, c = uppers.find((u) => u.lvl === E.lvl && d.x >= u.r[0] - pad && d.x <= u.r[2] + pad && d.y >= u.r[1] - pad && d.y <= u.r[3] + pad);
      if (!c || used.has(c)) { dropped++; return false; }
      used.add(c);
      const { x, y, a, f, L, D } = runFrame(C, Qy, c), b = c.lvl === 1 ? 0 : C.ffl2At(x, y), t = D / 2 - 0.2;
      d.x = +(x + f[0] * t).toFixed(3); d.y = +(y + f[1] * t).toFixed(3); d.z = b + (c.z0 ?? 4.5) - 0.032; // top of the strip just under the cabinet bottom
      d.len = +Math.max(0.5, L - 0.35).toFixed(2); d.dir = Math.abs(a[0]) >= Math.abs(a[1]) ? "h" : "v"; d.host = c.label;
      kept++; return true;
    });
  }
  Q.uclStrips = kept; Q.uclDropped = dropped;
}

export function buildCasework(C, Qy) {
  const { model, M, G, Q, addMesh } = C;
  const SM = selMats(M), PS = prodSink(C);
  // buffers per finish zone (cabinet finish, slab and splash differ room by room: selections pp. 3–4, 13)
  const pools = new Map();
  const poolOf = (z) => { if (!pools.has(z)) pools.set(z, { cab: new Buf(), fr: new Buf(), van: new Buf(), vanF: new Buf(), ctr: new Buf(), splash: new Buf(), shelf: new Buf() }); return pools.get(z); };
  let zone = "kitchen", ZF = ZONE_FIN.kitchen, cab, fr, van, vanF, ctr, splash, shelfB;
  const setZone = (z) => { zone = z; ZF = ZONE_FIN[z] || ZONE_FIN.kitchen; ({ cab, fr, van, vanF, ctr, splash, shelf: shelfB } = poolOf(z)); };
  setZone("kitchen");
  const pull = new Buf(), dryB = new Buf(), stn = new Buf(), hw = new Buf(), lime = new Buf(), neg = new Buf();
  const appS = new Buf(), appG = new Buf();
  const frames = new Map(), mirB = new Buf(), mirF = new Buf(), mirE = new Buf(), porB = new Buf(), basB = new Buf();
  const ctrAdd = (g) => { const q = g.index ? g.toNonIndexed() : g, ps = q.attributes.position, ns = q.attributes.normal; for (let i = 0; i < ps.count; i++) { ctr.p.push(ps.getX(i), ps.getY(i), ps.getZ(i)); ctr.n.push(ns.getX(i), ns.getY(i), ns.getZ(i)); ctr.uv.push(ps.getX(i), ps.getZ(i)); } };
  // the selected sink for each bowl (selections pp. 14–19): cut-out (inside of the bowl), depth, corner radius, material
  const sinkSpec = (q, zn) => {
    if (q.t === "lav") return zn === "pwdr1" ? { w: 1.5, d: 1.02, dep: 0.45, r: 0.03, key: "concrete", drain: "black", name: "Linkasink AC01UM 21\" rectangular concrete undermount · black, grid drain (selections p15)" }
      : { w: 1.52, d: 1.02, dep: 0.52, r: 0.1, key: "bowl", drain: ZONE_PLUMB[zn] || "chrome", name: "Signature Hardware Myers 21\" rectangular porcelain undermount · white (selections pp. 15–19)" };
    if (q.t === "ksink") return { w: 2.5, d: 1.33, dep: 0.78, r: 0.07, key: "cinder", drain: "gsteel", name: "Blanco Precis 441478 32\" SILGRANIT undermount single bowl · Cinder (selections p14)" };
    if (q.t === "usink") return { w: 1.83, d: 1.5, dep: 1.0, r: 0.07, key: "cinder", drain: "gsteel", name: "Blanco Liven 401923 25\" SILGRANIT laundry sink · Cinder (selections p14)" };
    if (zn === "game") return { w: 1.0, d: 1.33, dep: 0.62, r: 0.06, key: "coal", drain: "black", name: "Blanco Precis 442932 13-3/4\" SILGRANIT bar sink · Coal Black (selections p15)" };
    if (zn === "outdoor") return { w: 1.83, d: 1.33, dep: 0.83, r: 0.04, key: "bowlSteel", drain: "chrome", name: "Signature Hardware Ortega 24\" stainless undermount (selections p14)" };
    return { w: 1.79, d: 1.33, dep: 0.75, r: 0.07, key: "cinder", drain: "gsteel", name: "Blanco Precis 522412 23-1/2\" SILGRANIT undermount · Cinder (selections p14)" };
  };
  // a counter slab with real openings for its undermount sinks (sheet 8): extruded top with eased edges, the bowl below
  const counter = (c, cx, cy, a, f, Lc, Dc, z0, th, b) => {
    const sinks = model.plumbing.fixtures.filter((q) => q.lvl === c.lvl && /^(lav|ksink|sink|usink)$/.test(q.t) && Math.abs((q.x - cx) * a[0] + (q.y - cy) * a[1]) < Lc / 2 && Math.abs((q.x - cx) * f[0] + (q.y - cy) * f[1]) < Dc / 2 + 0.3);
    if (!sinks.length) { slab(ctr, cx, cy, a, Lc, Dc, z0, z0 + th, 0.02); return; }
    const det = a[0] * f[1] - a[1] * f[0], fz = det < 0 ? [-f[0], -f[1]] : f, sg = det < 0 ? -1 : 1;
    const shp = PR.rrShape(Lc, Dc, 0.02);
    for (const q of sinks) {
      const zq = zoneAt(C, q.x, q.y, q.lvl, q.label), sp = sinkSpec(q, zq), { w, d, r } = sp;
      const s0 = Math.max(-Lc / 2 + w / 2 + 0.15, Math.min(Lc / 2 - w / 2 - 0.15, (q.x - cx) * a[0] + (q.y - cy) * a[1]));
      const t0 = Math.max(-Dc / 2 + d / 2 + 0.2, Math.min(Dc / 2 - d / 2 - 0.25, (q.x - cx) * f[0] + (q.y - cy) * f[1]));
      shp.holes.push(PR.rrShape(w, d, r, s0, t0 * sg, true));
      const o = PR.sinkBowl(w + 0.06, d + 0.06, sp.dep, r + 0.03, sp.key, sp.drain, 0), yaw = Math.atan2(f[0], f[1]);
      const hx = cx + a[0] * s0 + f[0] * t0, hy = cy + a[1] * s0 + f[1] * t0;
      PS.put(o, hx, hy, z0, yaw, zq, sp.name);
      q._cut = { x: hx, y: hy, z: z0 + th, w, d, zone: zq }; // the fixture builder sets the faucet behind this opening
    }
    const g = PR.ext(shp, th, 0.012, 8);
    g.applyMatrix4(new THREE.Matrix4().set(a[0], 0, fz[0], cx, 0, 1, 0, z0, a[1], 0, fz[1], cy, 0, 0, 0, 1));
    ctrAdd(g); Q.counterSF += 0;
  };
  const R = 0.012, FT = 0.06; // reveal, front thickness (ft)
  hostUnderCabinetLights(C, Qy);
  for (const c of model.casework || []) {
    const F = runFrame(C, Qy, c); frames.set(c, F);
    if (F.against) { // a run drawn into (or through) its back wall: trim it to the finished face, or its back z-fights the drywall on the far side of the wall
      const bz = (c.lvl === 1 ? 0 : C.ffl2At(F.x, F.y)) + (c.t === "upper" ? ((c.z0 ?? 4.5) + (c.z1 ?? 8)) / 2 : 1.5);
      const rc = new THREE.Raycaster(new THREE.Vector3(F.x, bz, F.y), new THREE.Vector3(-F.f[0], 0, -F.f[1]), 0, F.D / 2);
      const h = rc.intersectObjects(G.drywall.children, false).find((q) => q.face && q.face.normal.x * F.f[0] + q.face.normal.z * F.f[1] > 0.9);
      if (h && h.distance < F.D / 2 - 0.02 && F.D / 2 - h.distance < 0.6) { const cut = F.D / 2 - h.distance; F.D -= cut; F.x += F.f[0] * cut / 2; F.y += F.f[1] * cut / 2; }
    }
    const { x, y, a, f, L, D } = F, b = c.lvl === 1 ? 0 : C.ffl2At(x, y);
    setZone(zoneAt(C, x, y, c.lvl, c.label));
    const lb = (buf, s, t, ls, lt, z0, z1) => box(buf, x + a[0] * s + f[0] * t, y + a[1] * s + f[1] * t, a, ls, lt, z0, z1);
    const yawF = Math.atan2(f[0], f[1]), faceAt = (s, t = D / 2) => [x + a[0] * s + f[0] * t, y + a[1] * s + f[1] * t];
    // one door / drawer front: a slab, or (kitchen, p13 "Skinny Shaker") 1" stiles and rails round a field set back 1/4"
    const front = (bufF, s, t, wv, z0, z1) => {
      const px = (ds, dt) => [x + a[0] * (s + ds) + f[0] * (t + dt), y + a[1] * (s + ds) + f[1] * (t + dt)];
      if (!ZF.shaker || wv < 0.4 || z1 - z0 < 0.4) { box(bufF, ...px(0, 0), a, wv, FT, z0, z1); return; }
      const sw = 0.085, rec = 0.03, bv = 0.025, sg = t >= 0 ? 1 : -1;
      box(bufF, ...px(0, -sg * rec / 2), a, wv - 2 * sw + 0.004, FT - rec, z0 + sw - 0.002, z1 - sw + 0.002);
      for (const e of [-1, 1]) box(bufF, ...px(e * (wv / 2 - sw / 2), 0), a, sw, FT, z0, z1);
      for (const zz of [z0, z1 - sw]) box(bufF, ...px(0, 0), a, wv - 2 * sw, FT, zz, zz + sw);
      // 45° inside profile from the frame down to the field: catches light on the bottom rail, shades under the top one
      const tf = sg * FT / 2, tr = sg * (FT / 2 - rec), hw = wv / 2 - sw, za = z0 + sw, zb = z1 - sw, fn = [f[0] * sg, f[1] * sg];
      const Q3 = (ds, dt, z) => { const q = px(ds, dt); return P(q[0], q[1], z); }, U = (ds, z) => [s + ds, z];
      for (const e of [-1, 1]) bufF.quad(Q3(e * hw, tf, za), Q3(e * hw, tf, zb), Q3(e * (hw - bv), tr, zb - bv), Q3(e * (hw - bv), tr, za + bv), U(e * hw, za), U(e * hw, zb), U(e * (hw - bv), zb - bv), U(e * (hw - bv), za + bv), V3(fn[0] - a[0] * e, 0, fn[1] - a[1] * e).normalize());
      for (const [zf, zr, up] of [[za, za + bv, 1], [zb, zb - bv, -1]]) bufF.quad(Q3(-hw, tf, zf), Q3(hw, tf, zf), Q3(hw - bv, tr, zr), Q3(-hw + bv, tr, zr), U(-hw, zf), U(hw, zf), U(hw - bv, zr), U(-hw + bv, zr), V3(fn[0], up, fn[1]).normalize());
    };
    // matte black round bar pulls on two posts (products.js), standing off the front face at t
    const pullG = (s, t, z, len, vert) => { const sg = t >= 0 ? 1 : -1, fd = [f[0] * sg, f[1] * sg], px = x + a[0] * s + f[0] * t, py = y + a[1] * s + f[1] * t;
      for (const g of PR.barPull(len).dark) { const q = placed(g, px, py, z, Math.atan2(fd[0], fd[1]), 0, vert ? Math.PI / 2 : 0), ps = q.attributes.position, ns = q.attributes.normal; for (let i = 0; i < ps.count; i++) { pull.p.push(ps.getX(i), ps.getY(i), ps.getZ(i)); pull.n.push(ns.getX(i), ns.getY(i), ns.getZ(i)); pull.uv.push(0, 0); } } };
    const pullH = (s, t, z, len) => pullG(s, t, z, len, false);
    const pullV = (s, t, z, len) => pullG(s, t, z, len, true);
    // a row of fronts across the run, `kind(k, nb)` → "drawers" | "door" | "door+drawer"
    const fronts = (bufF, zf0, zf1, kind, upper = false, side = 1, segs = [[-L / 2, L / 2]]) => {
      for (const [sa, sb] of segs) fronts1(bufF, zf0, zf1, kind, upper, side, sa, sb);
    };
    const fronts1 = (bufF, zf0, zf1, kind, upper, side, sa, sb) => {
      const Ls = sb - sa; if (Ls < 0.3) return;
      if (Ls < 0.75 && apps.length) { box(bufF, x + a[0] * (sa + sb) / 2 + f[0] * side * (D / 2 - FT / 2), y + a[1] * (sa + sb) / 2 + f[1] * side * (D / 2 - FT / 2), a, Ls - 2 * R, FT, zf0 + R, zf1 - R); return; } // filler beside an appliance
      const nb = Math.max(1, Math.round(Ls / (upper ? 1.6 : 1.85))), bw = Ls / nb, tF = side * (D / 2 - FT / 2);
      for (let k = 0; k < nb; k++) {
        const sc = sa + (k + 0.5) * bw, wv = bw - 2 * R, kd = kind(k, nb);
        const piece = (za, zb, isDrawer, latch) => {
          front(bufF, sc, tF, wv, za + R, zb - R);
          const tp = side * (D / 2);
          if (isDrawer) pullH(sc, tp * side > 0 ? D / 2 : -D / 2, zb - Math.min(0.22, (zb - za) / 2), Math.min(0.55, wv * 0.45));
          else pullV(sc + latch * (wv / 2 - 0.16), side > 0 ? D / 2 : -D / 2, upper ? za + 0.4 : zb - 0.42, 0.55);
        };
        if (kd === "drawers") { const h = zf1 - zf0, h1 = Math.min(0.55, h * 0.24), h2 = (h - h1) / 2; piece(zf1 - h1, zf1, true); piece(zf1 - h1 - h2, zf1 - h1, true); piece(zf0, zf1 - h1 - h2, true); }
        else if (kd === "door+drawer") { const h1 = 0.55; piece(zf1 - h1, zf1, true); piece(zf0, zf1 - h1, false, k % 2 ? -1 : 1); }
        else if (kd === "stack") { const zm = zf0 + Math.min(zf1 - zf0 - 1.2, 5.0); piece(zf0, zm, false, k % 2 ? -1 : 1); piece(zm, zf1, false, k % 2 ? -1 : 1); }
        else piece(zf0, zf1, false, k % 2 ? -1 : 1);
      }
    };
    // appliances named in the run's label (sheet 3/8 tags): panels set into the run in place of cabinet bays
    const apps = [];
    if (c.t === "base") {
      const lab = c.label || "", want = [];
      if (/FRZ/i.test(lab)) want.push(["frz", 2]);
      if (/24" REF/i.test(lab)) want.push(["ref24", 2]);
      if (/U\.?C\.? ref/i.test(lab)) want.push(["ucr", zone === "pantry" ? 1.25 : 2]); // pantry: Landmark 15" wine cooler (p20)
      if (zone === "game") want.push(["bev", 2]); // Landmark L3124 24" beverage cooler (p20)
      if (/DW drawer/i.test(lab)) want.push(["dwd", 2]);
      else if (/\bDW\b/.test(lab)) want.push(["dw", 2]);
      if (/\bice\b/i.test(lab)) want.push(["ice", 1.25]);
      if (/trash/i.test(lab)) want.push(["trash", 1.5]);
      const fx = model.plumbing.fixtures.filter((q) => q.lvl === c.lvl && q.x > c.r[0] - 0.4 && q.x < c.r[2] + 0.4 && q.y > c.r[1] - 0.4 && q.y < c.r[3] + 0.4);
      const sOf = (q) => (q.x - x) * a[0] + (q.y - y) * a[1];
      const sinks = fx.filter((q) => /sink/.test(q.t)).map(sOf);
      const free = (s0, w) => s0 - w / 2 >= -L / 2 - 1e-6 && s0 + w / 2 <= L / 2 + 1e-6 && !apps.some((p) => Math.abs(p.s - s0) < (p.w + w) / 2 - 1e-6) && !sinks.some((ss) => Math.abs(ss - s0) < w / 2 + 0.9);
      if (zone === "outdoor") { // Coyote grill over a 36" access door, 31" access door under the sink, 3-drawer cabinet (p20)
        const gr = fx.find((q) => q.t === "grill"); if (gr) { gr._inRun = true; apps.push({ k: "grill", w: 3.0, s: Math.min(Math.max(sOf(gr), -L / 2 + 1.6), L / 2 - 1.6) }); want.push(["odraw", 1.5]); }
        const sk = fx.find((q) => /sink/.test(q.t)); if (sk) { apps.push({ k: "odoor", w: 2.58, s: sOf(sk) }); sinks.length = 0; }
      }
      for (const [k, w] of want) {
        const hit = fx.find((q) => q.t === (k === "dwd" ? "dw" : k));
        let s0 = hit ? Math.min(Math.max(sOf(hit), -L / 2 + w / 2), L / 2 - w / 2) : null;
        if (s0 == null || !free(s0, w)) { s0 = null; for (let t = -L / 2 + w / 2; t <= L / 2 - w / 2 + 1e-6; t += 0.25) if (free(t, w)) { s0 = t; break; } }
        if (s0 != null && apps.reduce((q, p) => q + p.w, 0) + w < L - 0.8) apps.push({ k, w, s: s0 });
      }
      // front-load washer + dryer side by side under the counter (sheet 3 'WASHER & DRYER'): open bays, units drawn
      // with the plumbing fixtures facing the run's front
      const wd = /washer/i.test(lab) && fx.find((q) => q.t === "wd" && !q.stack);
      if (wd) { const s0 = Math.min(Math.max(sOf(wd), -L / 2 + 2.5), L / 2 - 2.5); for (const e of [-1, 1]) apps.push({ k: "wd", w: 2.5, s: s0 + e * 1.25 }); }
    }
    F.wd = apps.filter((p) => p.k === "wd");
    const appSegs = () => {
      const iv = apps.map((p) => [p.s - p.w / 2, p.s + p.w / 2]).sort((p, q) => p[0] - q[0]), out = []; let s0 = -L / 2;
      for (const [p0, p1] of iv) { if (p0 > s0) out.push([s0, p0]); s0 = Math.max(s0, p1); }
      if (s0 < L / 2) out.push([s0, L / 2]); return out;
    };
    const appliance = (p, zf0, zf1) => {
      const tF = D / 2 - FT / 2, wv = p.w - 2 * R, at = (ds, dt) => [x + a[0] * (p.s + ds) + f[0] * (tF + dt), y + a[1] * (p.s + ds) + f[1] * (tF + dt)];
      const zt = zf1, zb = zf0;
      if (p.k === "trash") { front(fr, p.s, tF, wv, zb + R, zt - R); pullH(p.s, D / 2, zt - 0.22, 0.5); return; }
      const fp = faceAt(p.s), hgt = zt - b;
      if (p.k === "ucr" && zone === "outdoor") { PS.put(PR.avallon(Math.min(2.83, hgt)), fp[0], fp[1], b, yawF, zone, "Avallon AFR242SSODRH 24\" outdoor refrigerator · stainless, right hinge (selections p20)"); return; }
      if (p.k === "ucr" || p.k === "bev") { PS.put(PR.glassCooler(p.w - 0.02, hgt, p.k === "bev" ? "bev" : "wine", p.k === "bev" ? -1 : 1), fp[0], fp[1], b, yawF, zone, p.k === "bev" ? "Landmark L3124UI1BPRGRH 24\" beverage cooler · panel ready, glass door, LED (selections p20)" : "Landmark L3015UI1WPR-LH 15\" wine cooler · panel ready, glass door, LED (selections p20)"); return; }
      if (p.k === "grill") {
        PS.put(PR.coyoteGrill(), fp[0], fp[1], zt + 0.16, yawF, zone, "Coyote C3SL36LP 36\" SL built-in grill · LP, 90,000 BTU (selections p20)");
        PS.put(PR.coyoteDoors(3.0, zt - 0.5 - zb), fp[0], fp[1], zb, yawF, zone, "Coyote C3-DA2436 36\" double access door · beveled trim (selections p20)"); return;
      }
      if (p.k === "odoor") { PS.put(PR.coyoteDoors(p.w, zt - 0.1 - zb), fp[0], fp[1], zb, yawF, zone, "Coyote C3-DA2431 31\" double access door · beveled trim (selections p20)"); return; }
      if (p.k === "odraw") { PS.put(PR.coyoteDrawers(p.w, zt - 0.1 - zb), fp[0], fp[1], zb, yawF, zone, "Coyote C3-3DC 18\" three-drawer cabinet · beveled trim (selections p20)"); return; }
      if (p.k === "frz" || p.k === "ref24") { // stainless frame, dark glass door (ref) or solid (freezer), bar handle
        box(appS, ...at(0, 0), a, wv, FT, zb + R, zt - R);
        if (p.k !== "frz") box(appG, ...at(0, 0.035), a, wv - 0.25, 0.01, zb + 0.25, zt - 0.3);
        box(appS, ...at(0, 0.1), a, wv - 0.3, 0.04, zt - 0.2, zt - 0.14); for (const e of [-1, 1]) box(appS, ...at(e * (wv / 2 - 0.2), 0.06), a, 0.04, 0.08, zt - 0.2, zt - 0.14);
        box(appG, ...at(0, 0), a, wv, FT + 0.01, zb - 0.0, zb + 0.2); // vent grille
        return;
      }
      if (p.k === "dw" || p.k === "dwd") { // fully integrated panel(s) in the oak, pocket handle line at top
        const zs = p.k === "dwd" ? [zb, (zb + zt) / 2, zt] : [zb, zt];
        for (let i = 0; i + 1 < zs.length; i++) { front(fr, p.s, tF, wv, zs[i] + R, zs[i + 1] - R); pullH(p.s, D / 2, zs[i + 1] - 0.2, 0.9); }
        return;
      }
      if (p.k === "ice") { // panel-ready ice maker (pantry nugget ice / game room JennAir JUIFX15HX, p20): room panel, black louvred kick
        front(fr, p.s, tF, wv, zb + R, zt - R); pullH(p.s, D / 2, zt - 0.22, Math.min(0.5, wv * 0.45));
        box(appG, ...at(0, -0.02), a, wv, 0.02, zb - 0.3, zb - 0.02); for (let k = 0; k < 4; k++) box(appG, ...at(0, 0.0), a, wv - 0.12, 0.02, zb - 0.26 + k * 0.06, zb - 0.24 + k * 0.06);
      }
    };
    const overUpper = (model.casework || []).find((q) => q.t === "upper" && q.lvl === c.lvl && q.r[0] < c.r[2] && q.r[2] > c.r[0] && q.r[1] < c.r[3] && q.r[3] > c.r[1]);
    const underTop = (model.casework || []).some((q) => q.t === "top" && q.lvl === c.lvl && q.r[0] < c.r[2] - 0.05 && q.r[2] > c.r[0] + 0.05 && q.r[1] < c.r[3] - 0.05 && q.r[3] > c.r[1] + 0.05);
    const baseRun = (bufC, bufF, zt, kind, two = false) => {
      if (F.wd.length) { // open bays for the washer / dryer: carcass only on the remaining segments, finished end panels
        for (const [sa, sb] of appSegs()) if (sb - sa > 0.05) { lb(bufC, (sa + sb) / 2, -0.125, sb - sa, D - 0.25, b, b + 0.33); lb(bufC, (sa + sb) / 2, -FT / 2, sb - sa, D - FT, b + 0.33, zt); }
        for (const e of [-1, 1]) lb(bufC, e * (L / 2 - 0.03), -FT / 2, 0.06, D - FT, b, zt);
      } else {
        lb(bufC, 0, two ? 0 : -0.125, L - 0.02, two ? D - 0.5 : D - 0.25, b, b + 0.33); // toe kick, recessed
        const tC = two ? 0 : -FT / 2, dC = two ? D - 2 * FT : D - FT;
        const wet = model.plumbing.fixtures.some((q) => q.lvl === c.lvl && /^(lav|ksink|sink|usink)$/.test(q.t) && q.x > c.r[0] - 0.3 && q.x < c.r[2] + 0.3 && q.y > c.r[1] - 0.3 && q.y < c.r[3] + 0.3);
        if (!wet) lb(bufC, 0, tC, L, dC, b + 0.33, zt); // carcass, finished ends
        else { // sink base: open above bowl depth so the undermount bowl shows through the counter cut-out
          const zo = zt - 0.95; lb(bufC, 0, tC, L, dC, b + 0.33, zo);
          for (const e of [-1, 1]) lb(bufC, e * (L / 2 - 0.03), tC, 0.06, dC, zo, zt);
          for (const e of [-1, 1]) lb(bufC, 0, tC + e * (dC / 2 - 0.03), L - 0.12, 0.06, zo, zt);
        }
      }
      if (zone !== "outdoor") fronts(bufF, b + 0.33, zt, kind, false, 1, appSegs());
      for (const p of apps) appliance(p, b + 0.33, zt);
      if (two) fronts(bufF, b + 0.33, zt, kind, false, -1);
    };
    const top = (zt, th = 0.16, oh = 0.06) => { counter(c, x + f[0] * (F.against ? oh / 2 : 0), y + f[1] * (F.against ? oh / 2 : 0), a, f, L + 0.08, D + (F.against ? oh : 2 * oh), zt, th, b); Q.counterSF += L * D; };
    const backsplash = (z0, z1) => {
      if (!F.against) return;
      const bx = x - f[0] * (D / 2), by = y - f[1] * (D / 2); // stop under a window sill behind the run
      for (const o of model.openings) if (o.lvl === c.lvl && o.kind === "window" && o.sill != null && Math.abs(o.u[0] * a[0] + o.u[1] * a[1]) > 0.9 && Math.abs((o.c[0] - bx) * a[0] + (o.c[1] - by) * a[1]) < (o.w + L) / 2 && Math.abs((o.c[0] - bx) * f[0] + (o.c[1] - by) * f[1]) < 1.0) z1 = Math.min(z1, b + o.sill - 0.02);
      if (ZF.splashH) z1 = Math.min(z1, z0 + ZF.splashH);
      if (z1 <= z0 + 0.05) return; lb(splash, 0, -D / 2 + 0.03, L + 0.08, 0.06, z0, z1); Q.backsplashSF = (Q.backsplashSF || 0) + L * (z1 - z0); };
    const sinkRun = /sink|DW|wash|vanity/i.test(c.label || "");
    if (c.t === "base" || c.t === "island") {
      const zt = b + 2.92;
      baseRun(cab, fr, zt, (k, nb) => (c.t === "island" ? "drawers" : (nb > 2 && (k === 0 || k === nb - 1)) || (!sinkRun && k % 3 === 1) ? "drawers" : "door+drawer"), c.t === "island");
      if (!underTop) top(zt); else Q.counterSF += L * D;
      backsplash(zt + 0.16, overUpper ? b + (overUpper.z0 ?? 4.5) : b + 4.5);
      Q.cabinetsLF += L;
    } else if (c.t === "vanity") {
      const zt = b + 2.8;
      baseRun(van, vanF, zt, (k, nb) => (L < 3.2 ? "door+drawer" : nb > 2 && k === Math.floor(nb / 2) && /knee/i.test(c.label || "") ? "drawers" : k % 2 ? "drawers" : "door+drawer"));
      top(zt, ZF.edge || 0.15, 0.04); backsplash(zt + (ZF.edge || 0.15), zt + (ZF.edge || 0.15) + 0.35);
      const bx0 = x - f[0] * (D / 2), by0 = y - f[1] * (D / 2); // a window right behind the run counts as its back wall
      const winBack = model.openings.some((o) => o.lvl === c.lvl && (o.kind === "window" || o.kind === "storefront") && Math.abs(o.u[0] * a[0] + o.u[1] * a[1]) > 0.9 && Math.abs((o.c[0] - bx0) * a[0] + (o.c[1] - by0) * a[1]) < (o.w + L) / 2 && Math.abs((o.c[0] - bx0) * f[0] + (o.c[1] - by0) * f[1]) < 1.0);
      if (F.against || winBack || Qy.wallClear(x - f[0] * (D / 2 + 0.25), y - f[1] * (D / 2 + 0.25), c.lvl, false) < 0.4) {
        const lavs = model.plumbing.fixtures.filter((q) => q.t === "lav" && q.lvl === c.lvl && q.x > c.r[0] - 0.3 && q.x < c.r[2] + 0.3 && q.y > c.r[1] - 0.3 && q.y < c.r[3] + 0.3);
        const spots = lavs.length ? lavs.map((q) => [(q.x - x) * a[0] + (q.y - y) * a[1], Math.min(2.6, L / lavs.length - 0.4)]) : [[0, Math.min(L - 0.4, 4)]];
        for (const [s0, mw] of spots) {
          const mx = x + a[0] * s0 - f[0] * (D / 2), my = y + a[1] * s0 - f[1] * (D / 2), z0 = zt + (zone === "pwdr1" ? 1.15 : 0.75); // powder 1: the wall-mount faucet (spout + wheel handles) sits on the wall under the mirror
          let z1 = Math.min(zt + 4.1, b + 7.6);
          for (const E of model.electrical || []) if (E.lvl === c.lvl && E.devices) for (const d of E.devices) // a sconce over the lav: the mirror stops below it
            if (d.t === "sconce" && Math.abs((d.x - mx) * a[0] + (d.y - my) * a[1]) < mw / 2 + 0.6 && Math.abs((d.x - mx) * f[0] + (d.y - my) * f[1]) < 1.0) z1 = Math.min(z1, b + (d.aff ?? 6.5) - 0.42);
          if (z1 < z0 + 1.5) z1 = z0 + 1.5;
          const win = model.openings.some((o) => o.lvl === c.lvl && (o.kind === "window" || o.kind === "storefront") && Math.abs((o.c[0] - mx) * f[1] - (o.c[1] - my) * f[0]) < o.w / 2 + mw / 2 && Math.abs((o.c[0] - mx) * f[0] + (o.c[1] - my) * f[1]) < 1.0 && b + (o.sill || 0) < z1);
          if (win) { // window behind the vanity (primary bath, sheet 8): FRAMELESS HUNG MIRROR on two rods from the ceiling, in front of the glass
            const hw0 = Math.min(mw, 2.4), hz0 = zt + 1.05, hz1 = Math.min(b + 7.1, hz0 + 3.3), ht = -D / 2 + 0.42;
            let zc = b + 11;
            { const rc = new THREE.Raycaster(new THREE.Vector3(mx + f[0] * 0.42, hz1 + 0.1, my + f[1] * 0.42), new THREE.Vector3(0, 1, 0), 0, 12), cl = [...(C.G.interior.userData.ceilings || []), ...(C.G.interior.userData.vaults || [])], h = rc.intersectObjects(cl, false)[0]; if (h) zc = h.point.y; }
            lb(mirB, s0, ht, hw0, 0.035, hz0, hz1);
            lb(mirE, s0, ht - 0.025, hw0 + 0.025, 0.012, hz0 - 0.012, hz1 + 0.012); // polished edge / backer
            for (const e of [-1, 1]) lb(hw, s0 + e * (hw0 / 2 - 0.25), ht, 0.025, 0.025, hz1, zc); // hanging rods
            for (const e of [-1, 1]) lb(hw, s0 + e * (hw0 / 2 - 0.25), ht, 0.12, 0.12, zc - 0.03, zc); // ceiling escutcheons
            Q.mirrors = (Q.mirrors || 0) + 1;
            continue;
          }
          // hang it on the finished wall face, not the cabinet back: where the box was drawn into the board the mirror sat coplanar with the drywall and vanished
          let wf = -D / 2;
          { const zm = (z0 + z1) / 2, rc = new THREE.Raycaster(new THREE.Vector3(x + a[0] * s0, zm, y + a[1] * s0), new THREE.Vector3(-f[0], 0, -f[1]), 0, D / 2 + 1.2), h = rc.intersectObjects(C.G.drywall.children, false)[0]; if (h) wf = -h.distance; }
          lb(mirF, s0, wf + 0.025, mw + 0.1, 0.04, z0 - 0.05, z1 + 0.05);
          lb(mirB, s0, wf + 0.05, mw, 0.02, z0, z1);
          Q.mirrors = (Q.mirrors || 0) + 1;
        }
      }
      Q.cabinetsLF += L;
    } else if (c.t === "upper") {
      const z0 = b + (c.z0 ?? 4.5), z1 = b + (c.z1 ?? 8.0);
      lb(cab, 0, -FT / 2, L, D - FT, z0, z1);
      fronts(fr, z0, z1, () => (z1 - z0 > 4.2 ? "stack" : "door"), true);
      Q.cabinetsLF += L;
    } else if ((c.t === "tall" && !/coffee/i.test(c.label || "")) || c.t === "closet") {
      const z1 = b + (c.z1 ?? 8.0);
      if (c.t === "closet") { // open closet system: panels, shelves, double hang rods
        const nb = Math.max(1, Math.round(L / 2.5)), bw = L / nb;
        lb(shelfB, 0, 0, L, D, b, b + 0.33); lb(shelfB, 0, 0, L, D, z1 - 0.08, z1);
        for (let k = 0; k <= nb; k++) lb(shelfB, -L / 2 + k * bw + (k === 0 ? 0.04 : k === nb ? -0.04 : 0), 0, 0.07, D, b, z1);
        lb(shelfB, 0, -D / 2 + 0.03, L, 0.04, b + 0.33, z1); // back panel
        for (let k = 0; k < nb; k++) {
          const sc = -L / 2 + (k + 0.5) * bw;
          if (k % 3 === 2) for (let z = b + 1.2; z < z1 - 0.5; z += 1.15) lb(shelfB, sc, 0, bw - 0.08, D - 0.04, z, z + 0.06);
          else for (const zr of [b + 3.4, b + 6.9]) { lb(shelfB, sc, 0, bw - 0.08, D - 0.04, zr + 0.35, zr + 0.41); lb(hw, sc, 0.0, bw - 0.08, 0.08, zr - 0.04, zr + 0.04); }
        }
      } else {
        lb(cab, 0, -0.125, L - 0.02, D - 0.25, b, b + 0.33);
        lb(cab, 0, -FT / 2, L, D - FT, b + 0.33, z1);
        fronts(fr, b + 0.33, z1, () => (z1 - b > 6 ? "stack" : "door"));
      }
      Q.cabinetsLF += L;
    } else if (c.t === "tall" && /coffee/i.test(c.label || "")) {
      // B.I. coffee & micro drawer tower (sheets 3/8): Wolf MD24TE/S microwave drawer at counter height, Miele CVA7845
      // coffee system at eye level (selections p20), drawers below, door above, fillers each side of the 24" units
      const z1 = b + (c.z1 ?? 8.0), tF = D / 2 - FT / 2, zM = b + 1.95, zK = b + 4.15, fw = (L - 2.0) / 2;
      lb(cab, 0, -0.125, L - 0.02, D - 0.25, b, b + 0.33); lb(cab, 0, -FT / 2, L, D - FT, b + 0.33, z1);
      const fp = faceAt(0);
      for (const [z0, z2, kd] of [[b + 0.33, b + 1.14, "d"], [b + 1.14, zM, "d"], [zM + 1.27, zK - 0.02, "d"], [zK + 1.5, z1, "door"]]) { front(fr, 0, tF, L - 2 * R, z0 + R, z2 - R); if (kd === "d") pullH(0, D / 2, z2 - 0.22, 0.9); else pullV(L / 2 - 0.2, D / 2, z0 + 0.4, 0.55); }
      for (const e of [-1, 1]) for (const [z0, z2] of [[zM, zM + 1.27], [zK - 0.02, zK + 1.5]]) front(fr, e * (L / 2 - fw / 2), tF, fw - 2 * R, z0 + R, z2 - R);
      PS.put(PR.wolfMicro(), fp[0], fp[1], zM + 0.01, yawF, zone, "Wolf MD24TE/S 24\" microwave drawer · stainless (selections p20)");
      PS.put(PR.mieleCoffee(), fp[0], fp[1], zK, yawF, zone, "Miele CVA7845 built-in coffee system · Clean Touch Steel (selections p20)");
      Q.cabinetsLF += L;
    } else if (c.t === "col") { // panel-ready refrigeration column: one full-height oak panel, long bar pull at the latch side
      const z1 = b + (c.z1 ?? 7.0), lt = c.latch || 1;
      lb(cab, 0, -0.125, L - 0.02, D - 0.25, b, b + 0.33);
      lb(cab, 0, -FT / 2, L, D - FT, b + 0.33, z1);
      front(fr, 0, D / 2 - FT / 2, L - 2 * R, b + 0.33 + R, z1 - R);
      pullV(lt * (L / 2 - 0.22), D / 2, b + 0.33 + (z1 - b - 0.33) * 0.55, 3.2);
      lb(appG, 0, D / 2 - 0.1, L - 0.3, 0.02, b + 0.08, b + 0.3); // toe-kick grille
    } else if (c.t === "top") {
      counter(c, x, y, a, f, L, D, b + 2.92, ZF.edge || 0.16, b); Q.counterSF += L * D;
    } else if (c.t === "leg") lb(cab, 0, 0, L, D, b, b + 2.92);
    else if (c.t === "hood") { // plaster hood: a straight band, then tapering back to the wall (sheet 8)
      const z0 = b + (c.z0 ?? 4.5), z1 = b + (c.z1 ?? 8.0), zb = z0 + 0.55, Dt = D * 0.45;
      const pt = (s, t, z) => P(x + a[0] * s + f[0] * t, y + a[1] * s + f[1] * t, z);
      const tb = -D / 2, tf = D / 2, tt = tb + Dt, hl = L / 2;
      const F3 = V3(f[0], 0, f[1]), Ar = V3(a[0], 0, a[1]);
      dryB.quad(pt(-hl, tf, z0), pt(hl, tf, z0), pt(hl, tf, zb), pt(-hl, tf, zb), [0, z0], [L, z0], [L, zb], [0, zb], F3);
      const sl = V3(f[0], (tf - tt) / (z1 - zb), f[1]).normalize();
      dryB.quad(pt(-hl, tf, zb), pt(hl, tf, zb), pt(hl, tt, z1), pt(-hl, tt, z1), [0, zb], [L, zb], [L, z1], [0, z1], sl);
      { // underside: a plaster frame round the 46" liner opening (Wolf PL461912, selections p20)
        const lw = Math.min(3.83, L - 0.3) / 2, l0 = tb + 0.05, l1 = Math.min(tf - 0.12, l0 + 1.58), dn = V3(0, -1, 0);
        for (const [s0, s1, t0, t1] of [[-hl, hl, l1, tf], [-hl, hl, tb, l0], [-hl, -lw, l0, l1], [lw, hl, l0, l1]]) dryB.quad(pt(s0, t0, z0), pt(s1, t0, z0), pt(s1, t1, z0), pt(s0, t1, z0), [s0, t0], [s1, t0], [s1, t1], [s0, t1], dn);
        const lc = faceAt(0, l0); PS.put(PR.hoodLiner(lw * 2, l1 - l0), lc[0], lc[1], z0 + 0.06, yawF, zone, "Wolf PL461912 46\" hood liner · stainless, baffle filters, 814423 1200 CFM blower (selections p20)");
        for (const [s0, s1, t0, t1] of [[-lw, lw, l0, l0], [-lw, lw, l1, l1]]) dryB.quad(pt(s0, t0, z0), pt(s1, t1, z0), pt(s1, t1, z0 + 0.06), pt(s0, t0, z0 + 0.06), [s0, 0], [s1, 0], [s1, 0.06], [s0, 0.06], V3(f[0] * (t0 === l0 ? 1 : -1), 0, f[1] * (t0 === l0 ? 1 : -1)));
        for (const e of [-1, 1]) dryB.quad(pt(e * lw, l0, z0), pt(e * lw, l1, z0), pt(e * lw, l1, z0 + 0.06), pt(e * lw, l0, z0 + 0.06), [l0, 0], [l1, 0], [l1, 0.06], [l0, 0.06], V3(-a[0] * e, 0, -a[1] * e));
      }
      dryB.quad(pt(-hl, tb, z1), pt(hl, tb, z1), pt(hl, tt, z1), pt(-hl, tt, z1), [0, 0], [L, 0], [L, D], [0, D], V3(0, 1, 0));
      for (const e of [-1, 1]) {
        const s = e * hl, nn = Ar.clone().multiplyScalar(e);
        dryB.quad(pt(s, tb, z0), pt(s, tf, z0), pt(s, tf, zb), pt(s, tb, zb), [0, z0], [D, z0], [D, zb], [0, zb], nn);
        dryB.quad(pt(s, tb, zb), pt(s, tf, zb), pt(s, tt, z1), pt(s, tb, z1), [0, zb], [D, zb], [Dt, z1], [0, z1], nn);
      }
      // stone/quartzite backsplash behind the range, counter height to the hood
      lb(stn, 0, -D / 2 + 0.04, L + 0.6, 0.08, b + 3.08, b + Math.max(c.z1 ?? 8, 10)); // stone veneer behind the range up through the hood (sheet 8)
    } else if (c.t === "desk") { lb(cab, -L / 2 + 0.75, 0, 1.5, D, b, b + 2.4); lb(cab, L / 2 - 0.75, 0, 1.5, D, b, b + 2.4); fronts(fr, b + 0.05, b + 2.38, () => "drawers"); slab(ctr, x, y, a, L, D, b + 2.4, b + 2.52, 0.015); Q.cabinetsLF += L; }
    else if (c.t === "deck" || c.t === "hearth") {
      if (c.t === "deck") {
        const dz = b + (c.z1 ?? 1.5), [x0, y0, x1, y1] = c.r, tub = model.plumbing.fixtures.find((q) => q.t === "tub" && q.lvl === c.lvl && q.x > x0 && q.x < x1 && q.y > y0 && q.y < y1);
        if (!tub) box(ctr, x, y, a, L, D, b, dz);
        else {
          const ax = x1 - x0 >= y1 - y0, tl = Math.min(5.5, L - 1.2), tw = Math.min(3.0, D - 1.0); // Jacuzzi Elara JW00959 66" x 36" drop-in (p15)
          const hw2 = (ax ? tl : tw) / 2, hh2 = (ax ? tw : tl) / 2;
          const hx = Math.min(Math.max(tub.x, x0 + hw2 + 0.4), x1 - hw2 - 0.4), hy = Math.min(Math.max(tub.y, y0 + hh2 + 0.4), y1 - hh2 - 0.4);
          const hx0 = hx - hw2, hx1 = hx + hw2, hy0 = hy - hh2, hy1 = hy + hh2;
          const rect = (buf, ax0, ay0, ax1, ay1, z0, z1) => { if (ax1 - ax0 > 0.01 && ay1 - ay0 > 0.01) box(buf, (ax0 + ax1) / 2, (ay0 + ay1) / 2, [1, 0], ax1 - ax0, ay1 - ay0, z0, z1); };
          rect(ctr, x0, y0, hx0, y1, b, dz); rect(ctr, hx1, y0, x1, y1, b, dz); rect(ctr, hx0, y0, hx1, hy0, b, dz); rect(ctr, hx0, hy1, hx1, y1, b, dz);
          { // drop-in acrylic rim on the deck: rounded-rectangle lip round the basin
            const rim = PR.rrShape(hx1 - hx0 + 0.16, hy1 - hy0 + 0.16, 0.3); rim.holes.push(PR.rrShape(hx1 - hx0 - 0.1, hy1 - hy0 - 0.1, 0.42, 0, 0, true));
            const g = PR.ext(rim, 0.035, 0.012, 6); g.translate((hx0 + hx1) / 2, dz, (hy0 + hy1) / 2); bufGeo(porB, g);
          }
          // the tub shell below the deck: four sloped-feeling walls (inset at the bottom) and a floor
          const dep = 1.45, ins = 0.25, zb = dz - dep;
          const pt = (px, py, pz) => P(px, py, pz);
          const ring = [[hx0, hy0], [hx1, hy0], [hx1, hy1], [hx0, hy1]], inner = [[hx0 + ins, hy0 + ins], [hx1 - ins, hy0 + ins], [hx1 - ins, hy1 - ins], [hx0 + ins, hy1 - ins]];
          for (let k = 0; k < 4; k++) {
            const k2 = (k + 1) % 4, cxm = (hx0 + hx1) / 2, cym = (hy0 + hy1) / 2, mxm = (ring[k][0] + ring[k2][0]) / 2, mym = (ring[k][1] + ring[k2][1]) / 2;
            const nn = V3(cxm - mxm, 0, cym - mym).normalize();
            porB.quad(pt(...ring[k], dz - 0.01), pt(...ring[k2], dz - 0.01), pt(...inner[k2], zb), pt(...inner[k], zb), [0, 0], [1, 0], [1, 1], [0, 1], V3(nn.x, 0.3, nn.z).normalize());
          }
          basB.quad(pt(...inner[0], zb), pt(...inner[1], zb), pt(...inner[2], zb), pt(...inner[3], zb), inner[0], inner[1], inner[2], inner[3], V3(0, 1, 0));
        }
      }
      else {
        const hz = b + (c.z1 ?? 1.5), pat = /patio/i.test(c.label || ""), den = zone === "den";
        const rb = pat ? stn : den ? neg : lime, tb2 = pat ? ctr : den ? neg : lime; // p3: GR limestone, den Negresco honed, patio stone
        if (den) { box(rb, x - f[0] * 0.1, y - f[1] * 0.1, a, L - 0.1, D - 0.2, b, b + 0.25); box(rb, x, y, a, L, D, b + 0.25, hz - 0.17); } // toe kick so it floats
        else box(rb, x, y, a, L, D, b, hz - 0.17);
        slab(tb2, x + f[0] * 0.04, y + f[1] * 0.04, a, L + 0.1, D + 0.08, hz - 0.17, hz, 0.02);
      }
    } else if (c.t === "shelf") for (const z of c.z || [5]) lb(cab, 0, 0, L, D, b + z, b + z + 0.15);
    else if (c.t === "shelves") { // open shelving: side panels + boards every 14"
      for (const e of [-1, 1]) lb(shelfB, e * (L / 2 - 0.06), 0, 0.12, D, b + c.z0, b + c.z1);
      for (let z = c.z0; z <= c.z1 - 0.2; z += 1.17) lb(shelfB, 0, 0, L, D, b + z, b + z + 0.12);
      Q.cabinetsLF += L;
    } else if (c.t === "bench") { // seat + back panel + cubby uppers along the wall side
      const [x0, y0, x1, y1] = c.r, w = x1 - x0, d = y1 - y0;
      const wy = c.wall === "s" ? y1 : c.wall === "n" ? y0 : null, wx = c.wall === "e" ? x1 : c.wall === "w" ? x0 : null;
      const bxx = (buf, cx, cy, ww, dd, z0, z1) => boxFaces(buf, buf, buf, buf, cx, cy, [1, 0], ww, dd, z0, z1, null);
      bxx(cab, x, y, w, d, b, b + 1.5); slab(ctr, x, y, [1, 0], w + 0.05, d + 0.05, b + 1.5, b + 1.62, 0.015);
      if (wy != null) { const sg = c.wall === "s" ? -1 : 1; bxx(cab, x, wy + sg * 0.1, w, 0.2, b + 1.62, b + 5.5); bxx(cab, x, wy + sg * 0.6, w, 1.2, b + 5.5, b + 8.0); for (let k = 1; k < Math.round(w / 1.6); k++) bxx(fr, x0 + k * w / Math.round(w / 1.6), wy + sg * 0.62, 0.06, 1.2, b + 5.5, b + 8.0); }
      if (wx != null) { const sg = c.wall === "e" ? -1 : 1; bxx(cab, wx + sg * 0.1, y, 0.2, d, b + 1.62, b + 5.5); bxx(cab, wx + sg * 0.6, y, 1.2, d, b + 5.5, b + 8.0); }
      for (let k = 1; k < 8; k++) { const hx = x0 + (k / 8) * w; if (wy != null) bxx(hw, hx, wy + (c.wall === "s" ? -0.3 : 0.3), 0.06, 0.25, b + 4.6, b + 4.7); } // coat hooks
      Q.cabinetsLF += Math.max(w, d);
    }
  }
  addMesh(G.fixtures, dryB.geo(), SM.hood, "Range hood · Portola Roman Clay \"Fade to Black\" on sheetrock, soft edges (selections p10, sheet 8)");
  addMesh(G.fixtures, stn.geo(), M.stone, "Patio hearth / range wall · stone to match exterior (sheet 8, selections p3)");
  addMesh(G.fixtures, lime.geo(), SM.ctr.limestone, "Great room hearth · smooth-cut white limestone, 16\" sitting hearth (selections p3)");
  addMesh(G.fixtures, neg.geo(), SM.ctr.negresco, "Den hearth · Negresco honed granite riser + top, toe kick so it floats (selections p3)");
  const CABN = { oak: "rift sawn white oak, MET-0036 Natural Effect", russet: "clear alder, MET-113 Russet stain", cheat: "paint grade, BM 1618 Cheating Heart", balboa: "paint grade, BM OC-27 Balboa Mist", stoneExt: "stone to match exterior" };
  const CTRN = { negresco: "Negresco granite", ijen: "Ijen Blue quartzite, 2-3/4\" mitered edge", montblanc: "Mont Blanc quartzite", beverly: "Beverly Blue quartzite", cloud: "Quartzite Cloud", blackpearl: "Black Pearl leathered granite", cosmic: "White Cosmic leathered quartzite", macaubus: "White Macaubus quartzite", rhino: "Bianco Rhino marble", infinity: "Infinity White quartzite", mustang: "White Mustang quartzite, 2-3/4\" mitered edge" };
  for (const [z, P0] of pools) {
    const F0 = ZONE_FIN[z] || ZONE_FIN.kitchen, cm = SM.cab[F0.cab] || M.cab, vm = z === "primary" ? M.vanity : cm, km = SM.ctr[F0.ctr] || M.counter, room = z.replace(/^bath/, "Bath ").replace(/^pwdr/, "Powder ");
    const cn = `${CABN[F0.cab]}${F0.shaker ? ", skinny shaker" : ""}`;
    addMesh(G.fixtures, P0.shelf.geo(), cm, `Open shelving / closet system · ${CABN[F0.cab]} (${room})`);
    addMesh(G.fixtures, P0.cab.geo(), cm, `Cabinetry · Michael Edwards, ${cn} (${room}, selections p13)`);
    addMesh(G.fixtures, P0.fr.geo(), cm, `Cabinet doors & drawer fronts · ${cn} (${room}, selections p13)`);
    addMesh(G.fixtures, P0.van.geo(), vm, `Vanity · ${CABN[F0.cab]} (${room}, selections p13)`);
    addMesh(G.fixtures, P0.vanF.geo(), vm, `Vanity doors & drawers · ${CABN[F0.cab]} (${room})`);
    addMesh(G.fixtures, P0.ctr.geo(), km, `Countertop · ${CTRN[F0.ctr] || "stone"} (${room}, selections pp. 3–4)`);
    addMesh(G.fixtures, P0.splash.geo(), F0.splash ? SM[F0.splash] : km, F0.splash === "kitTile" ? "Backsplash · Calacatta Renaissance honed marble 3x12 (TL21336), Arctic White grout (selections p10)" : `Backsplash · ${CTRN[F0.ctr] || "stone"} (${room})`);
  }
  addMesh(G.fixtures, pull.geo(), M.hw, "Cabinet hardware · bar pulls", { cast: false });
  addMesh(G.fixtures, hw.geo(), M.hw, "Closet rods · hood liner · hooks", { cast: false });
  addMesh(G.fixtures, appS.geo(), M.steel, "Appliance · stainless (24\" freezer / refrigerator, U.C. ref, ice maker per sheet 3 tags)");
  addMesh(G.fixtures, appG.geo(), M.hw, "Appliance glass door / toe grille", { cast: false });
  addMesh(G.fixtures, mirF.geo(), M.hw, "Vanity mirror · thin black metal frame", { cast: false });
  addMesh(G.fixtures, mirB.geo(), M.mirror, "Vanity mirror (sheet 8 bath elevations)", { cast: false });
  addMesh(G.fixtures, mirE.geo(), M.steel, "Hung mirror · rods, polished edge", { cast: false });
  PS.flush(G.fixtures);
  addMesh(G.fixtures, porB.geo(), M.porcelain, "Jacuzzi Elara JW00959 66\" x 36\" acrylic drop-in soaking tub · white, in the Bianco Rhino deck (selections p15)");
  addMesh(G.fixtures, basB.geo(), M.basin, null, { cast: false });
  return frames;
}

/* ───────── plumbing fixtures, appliances, fireplaces ───────── */
const cyl = (r0, r1, h, seg = 16) => new THREE.CylinderGeometry(r0, r1, h, seg);
export function buildFixtures(C, Qy, frames) {
  const { model, M, G, Q, addMesh } = C;
  const F = model.plumbing.fixtures, SM = selMats(M), PS = prodSink(C);
  const glassP = new Buf(), flatPor = new Buf(), basin = new Buf(), stl = new Buf();
  const pools = new Map(), poolOf = (z) => { let p = pools.get(z); if (!p) pools.set(z, (p = { van: new Buf(), ctr: new Buf(), wall: new Buf(), pan: new Buf() })); return p; };
  const finB = new Map(), fb = (fin) => { let p = finB.get(fin); if (!p) finB.set(fin, (p = new Buf())); return p; };
  const faceDir = (x, y, lvl) => Qy.nearestFace(x, y, lvl, 3.5, -0.5);
  // local → plan helper with yaw: local x = right, local z = front
  const L2P = (x, y, fdir) => { const r = [fdir[1], -fdir[0]]; return (lx, lz) => [x + r[0] * lx + fdir[0] * lz, y + r[1] * lx + fdir[1] * lz]; };
  const yawFront = (fdir) => Math.atan2(fdir[0], fdir[1]); // local +z → fdir
  const put = (o, x, y, z, fdir, zone, label) => PS.put(o, x, y, z, yawFront(fdir), zone, label);
  const sinkTop = (x, y, z, fdir, w, d, steel) => { // undermount sink seen from above where no casework cut exists
    const u = [fdir[1], -fdir[0]];
    box(steel ? stl : flatPor, x, y, u, w, d, z, z + 0.006);
    box(basin, x, y, u, w - 0.14, d - 0.14, z + 0.006, z + 0.01);
  };
  const usedRing = new Set();
  const FINN = { gold: "Luxe Gold", fgold: "French Gold", bgold: "brushed gold", nickel: "brushed nickel", pnickel: "polished nickel", black: "matte black", chrome: "chrome", steel: "stainless" };
  // bath accessories (p22): matte black tissue holder on the side wall beside a toilet, towel ring beside a vanity
  const sideMount = (cx, cy, lvl, along, z0, z1, max) => {
    for (const sg of [1, -1]) {
      const mf = Qy.mountFace(cx + along[0] * sg * 0.9, cy + along[1] * sg * 0.9, lvl, z0, z1, max, 0.25);
      if (mf && Math.abs(mf.n[0] * along[0] + mf.n[1] * along[1]) > 0.9) return mf;
    }
    return null;
  };
  // lavatory fitting by zone (pp. 14–19)
  const LAV = {
    primary: ["fgold", { spout: "angle", handle: "lever", fin: "fgold" }, "California Faucets San Elijo 3802 widespread · French Gold (selections p15)"],
    bath2: ["gold", { spout: "square", handle: "knob", fin: "gold" }, "Brizo Allaria 65387LF widespread, clear knob handles · Luxe Gold (selections p16)"],
    bath3: ["bgold", { spout: "arc", handle: "lever", fin: "bgold" }, "Signature Hardware Lexia widespread · brushed gold (selections p17)"],
    bath4: ["bgold", { spout: "arc", handle: "lever", fin: "bgold" }, "Signature Hardware Lexia widespread · brushed gold (selections p17)"],
    bath5: ["nickel", { spout: "angle", handle: "lever", fin: "nickel" }, "Signature Hardware Sefina widespread · brushed nickel (selections p18)"],
    bath6: ["gold", { spout: "arc", handle: "block", fin: "gold", accent: "black" }, "Brizo Invari 65378LF widespread · Luxe Gold, matte black handles (selections p19)"],
  };
  for (const f of F) {
    const b = C.baseAt(f.lvl, f.x, f.y);
    const nf = faceDir(f.x, f.y, f.lvl);
    const fdir = nf ? nf.n : [0, 1];
    const zone = zoneAt(C, f.x, f.y, f.lvl, f.label), pz = ZONE_PLUMB[zone] || "chrome";
    if (f.t === "wc") {
      const back = nf ? [nf.x, nf.y] : [f.x - fdir[0] * 1.1, f.y - fdir[1] * 1.1];
      if (zone === "primary") put(PR.veil(), back[0], back[1], b, fdir, zone, "Kohler Veil K-5401 intelligent one-piece toilet · white, integrated bidet seat (selections p15)");
      else put(PR.carraway(LEVER[zone] || "chrome"), back[0], back[1], b, fdir, zone, `Signature Hardware Carraway two-piece skirted elongated toilet · tank lever ${FINN[LEVER[zone] || "chrome"]} (selections pp. 16–19)`);
      const u = [fdir[1], -fdir[0]], mf = sideMount(back[0] + fdir[0] * 1.2, back[1] + fdir[1] * 1.2, f.lvl, u, 2.0, 2.4, 1.6);
      if (mf) put(PR.tissueHolder("black"), mf.x, mf.y, b + 2.2, mf.n, zone, "Toilet tissue holder · matte black (selections p22)");
    } else if (f.t === "lav") {
      const vc = Qy.cwAt(f.x, f.y, f.lvl, ["vanity"], 0.3), fr0 = vc && frames.get(vc);
      const L0 = LAV[zone];
      const lavFit = (fx, fy, tz, fd) => {
        if (zone === "pwdr1" && fr0) { // Kohler Components wall-mount on the wall the vanity backs onto
          const bk = (fr0.x - fd[0] * fr0.D / 2 - fx) * fd[0] + (fr0.y - fd[1] * fr0.D / 2 - fy) * fd[1] + 0.06; // on the 9" splash face, under the mirror
          put(PR.kohlerWall("black"), fx + fd[0] * bk, fy + fd[1] * bk, tz + 0.4, fd, zone, "Kohler Components K-77967 wall-mount widespread · matte black (selections p14)"); return;
        }
        if (zone === "pwdr2") { put(PR.hibiscus("chrome"), fx, fy, tz, fd, zone, "Signature Hardware Hibiscus single-hole · chrome (selections p14)"); return; }
        if (L0) put(PR.lavWide(L0[1]), fx, fy, tz, fd, zone, L0[2]);
        else put(PR.lavWide({ fin: pz }), fx, fy, tz, fd, zone, `Widespread lavatory faucet · ${FINN[pz] || pz}`);
      };
      if (fr0) {
        const tz = b + 2.95, fd = fr0.f, k = f._cut;
        if (!k) sinkTop(f.x, f.y, tz, fd, 1.65, 1.2, false);
        const fx = k ? k.x - fd[0] * (k.d / 2 + 0.2) : f.x - fd[0] * (fr0.D / 2 - 0.35), fy = k ? k.y - fd[1] * (k.d / 2 + 0.2) : f.y - fd[1] * (fr0.D / 2 - 0.35);
        lavFit(fx, fy, k ? k.z : tz, fd);
        const mf = sideMount(fr0.x, fr0.y, f.lvl, fr0.a, 3.8, 4.4, fr0.L / 2 + 0.9);
        const rk = mf && `${mf.x.toFixed(1)},${mf.y.toFixed(1)}`;
        if (mf && !usedRing.has(rk)) usedRing.add(rk), put(PR.towelRing("black"), mf.x, mf.y, b + 4.1, mf.n, zone, "Priya towel ring · matte black (selections p22)");
      } else { // stand-alone vanity where the plan shows a lav without a casework run
        const u = [fdir[1], -fdir[0]], back = nf ? [nf.x, nf.y] : [f.x, f.y], cx = back[0] + fdir[0] * 0.9, cy = back[1] + fdir[1] * 0.9, P0 = poolOf(zone);
        box(P0.van, cx, cy, u, 2.6, 1.8, b + 0.3, b + 2.8); slab(P0.ctr, cx, cy, u, 2.7, 1.9, b + 2.8, b + 2.95, 0.02);
        sinkTop(cx, cy, b + 2.95, fdir, 1.5, 1.1, false); lavFit(cx - fdir[0] * 0.7, cy - fdir[1] * 0.7, b + 2.95, fdir);
      }
    } else if (f.t === "tub") {
      const deck = Qy.cwAt(f.x, f.y, f.lvl, ["deck"], 0.2);
      if (deck) { // Elara drop-in in the stone deck: San Elijo deck tub filler with hand shower on the deck edge
        const dz = b + (deck.z1 ?? 1.75), dw = deck.r[2] - deck.r[0], dd = deck.r[3] - deck.r[1];
        const px = f.x + (dw > dd ? 0 : deck.r[0] + 0.35 - f.x), py = f.y + (dw > dd ? deck.r[1] + 0.35 - f.y : 0);
        put(PR.tubFiller("fgold"), px, py, dz, dw > dd ? [0, 1] : [1, 0], zone, "California Faucets San Elijo 3808 deck roman tub filler with hand shower · French Gold (selections p15)");
      } else { // alcove tub/shower
        const u = [fdir[1], -fdir[0]], back = nf ? [nf.x, nf.y] : [f.x, f.y], cx = back[0] + fdir[0] * 1.3, cy = back[1] + fdir[1] * 1.3;
        put(PR.alcoveTub(5.0, 2.5, 1.75), back[0] + fdir[0] * 0.05, back[1] + fdir[1] * 0.05, b, fdir, zone, "Alcove soaking tub · integral apron, white (selections pp. 17–18)");
        const tf = zone === "bath5" ? "nickel" : zone === "bath3" || zone === "bath4" ? "bgold" : pz;
        { const sp = L2P(back[0], back[1], fdir)(-1.95, 0); put(PR.showerTrim({ fin: tf, head: "round6", headY: 6.6, valveY: 3.6, spoutY: 2.1, plate: zone === "bath5" ? "rsq" : "round" }), sp[0], sp[1], b, fdir, zone, `Tub / shower trim · head, valve trim, tub spout, ${FINN[tf] || tf} (selections pp. 17–18)`); }
        const gp = [cx + fdir[0] * 1.3 + u[0] * 0.9, cy + fdir[1] * 1.3 + u[1] * 0.9];
        box(glassP, gp[0], gp[1], u, 2.6, 0.03, b + 1.8, b + 7.0);
        box(fb(GLASS_HW[zone] || "chrome"), gp[0] - u[0] * 1.3, gp[1] - u[1] * 1.3, u, 0.06, 0.08, b + 2.2, b + 2.45);
        box(fb(GLASS_HW[zone] || "chrome"), gp[0] - u[0] * 1.3, gp[1] - u[1] * 1.3, u, 0.06, 0.08, b + 6.2, b + 6.45);
      }
    } else if (f.t === "shower" || f.t === "steam") { // tiled pan, frameless glass on the open sides, head + valve
      const S = 3.6, h = S / 2, sides = [[1, 0], [-1, 0], [0, 1], [0, -1]], TP = SM.shower[zone] ? poolOf(zone) : poolOf("_std"), hb = fb(GLASS_HW[zone] || "chrome");
      box(TP.pan, f.x, f.y, [1, 0], S, S, b + 0.01, b + 0.04);
      let headWall = null, headFace = null, doorDone = false;
      for (const s of sides) {
        const ex = f.x + s[0] * h, ey = f.y + s[1] * h, along = [Math.abs(s[1]), Math.abs(s[0])];
        const nearWall = Qy.wallClear(ex + s[0] * 0.15, ey + s[1] * 0.15, f.lvl, false) < 0.35;
        if (nearWall) { // tile the wall face to 8'
          const nf2 = Qy.nearestFace(ex, ey, f.lvl, 0.6, -2);
          if (!headWall) { headWall = s; headFace = nf2; }
          const wx2 = nf2 ? nf2.x : ex, wy2 = nf2 ? nf2.y : ey;
          box(TP.wall, wx2 - s[0] * 0.02, wy2 - s[1] * 0.02, along, S, 0.03, b + 0.04, b + 8.0);
          continue;
        }
        if (!doorDone) { // fixed panel + 24" door
          doorDone = true;
          const pw = S - 2.0, off = (S - pw) / 2;
          box(glassP, ex + along[0] * off, ey + along[1] * off, along, pw, 0.03, b + 0.04, b + 7.0);
          for (const z of [b + 1.0, b + 6.0]) box(hb, ex + along[0] * (off - pw / 2), ey + along[1] * (off - pw / 2), along, 0.08, 0.06, z, z + 0.25);
          box(glassP, ex + along[0] * (off - pw / 2 - 1.0), ey + along[1] * (off - pw / 2 - 1.0), along, 1.96, 0.03, b + 0.06, b + 7.0);
          box(hb, ex - along[0] * (S / 2 - 0.25), ey - along[1] * (S / 2 - 0.25), along, 0.05, 0.3, b + 3.2, b + 4.2); // door pull
          Q.showerGlassSF = (Q.showerGlassSF || 0) + S * 7; continue;
        }
        box(glassP, ex, ey, along, S, 0.03, b + 0.04, b + 7.0);
        Q.showerGlassSF = (Q.showerGlassSF || 0) + S * 7;
      }
      if (f.t === "steam") { const P0 = poolOf(zone); slab(P0.ctr, f.x + h - 0.65, f.y, [0, 1], S - 0.1, 1.25, b + 1.42, b + 1.58, 0.02); box(TP.pan, f.x + h - 0.7, f.y, [0, 1], S - 0.1, 1.1, b + 0.04, b + 1.42); Q.showerSeats = (Q.showerSeats || 0) + 1; }
      { const ld = headWall || [0, -1], dx = f.x + ld[0] * (h - 0.3), dy = f.y + ld[1] * (h - 0.3); box(hb, dx, dy, [Math.abs(ld[1]), Math.abs(ld[0])], S - 0.6, 0.18, b + 0.04, b + 0.05); } // linear drain
      const hwl = headWall || [0, -1], wx = headFace ? headFace.x - hwl[0] * 0.05 : f.x + hwl[0] * (h - 0.05), wy = headFace ? headFace.y - hwl[1] * 0.05 : f.y + hwl[1] * (h - 0.05), fw = [-hwl[0], -hwl[1]];
      if (f.t === "steam" || zone === "primary") {
        put(PR.showerTrim({ fin: "fgold", head: "rain", headY: 7.0, valveY: 3.8, plate: "round", lever: "lever" }), wx, wy, b, fw, zone, "California Faucets San Elijo shower: StyleFlo rain head, thermostatic trim · French Gold (selections p15)");
        const kp = L2P(wx, wy, fw)(-0.8, 0);
        put(PR.steamKit("fgold"), kp[0], kp[1], b, fw, zone, "Steam shower · California Faucets hand shower (French Gold), ThermaSol SignaTouch control + SteamVection head (polished nickel) (selections p15)");
      } else if (zone === "bath2") put(PR.showerTrim({ fin: "gold", head: "essential", headY: 6.9, valveY: 3.8, lever: "thermo" }), wx, wy, b, fw, zone, "Brizo Essential shower head, TempAssure thermostatic trim · Luxe Gold (selections p16)");
      else if (zone === "bath6") put(PR.showerTrim({ fin: "gold", head: "invari", headY: 6.9, valveY: 3.8, lever: "thermo" }), wx, wy, b, fw, zone, "Brizo Invari shower head, TempAssure thermostatic trim · Luxe Gold (selections p19)");
      else put(PR.showerTrim({ fin: pz, headY: 6.9, valveY: 3.8 }), wx, wy, b, fw, zone, `Shower head + valve trim · ${FINN[pz] || pz}`);
    } else if (f.t === "ksink" || f.t === "sink" || f.t === "usink") {
      const cw = Qy.cwAt(f.x, f.y, f.lvl, ["base", "island", "top"], 0.4), fr0 = cw && frames.get(cw);
      const fd = fr0 ? fr0.f : fdir, tz = b + 3.08, big = f.t === "ksink";
      const D = fr0 ? fr0.D : 2, k = f._cut;
      if (!k) sinkTop(f.x, f.y, tz, fd, big ? 2.6 : 1.5, big ? 1.5 : 1.25, true);
      const off = k ? k.d / 2 + 0.22 : Math.min(D / 2 - 0.2, (big ? 0.75 : 0.62) + 0.12);
      const fx = (k ? k.x : f.x) - fd[0] * off, fy = (k ? k.y : f.y) - fd[1] * off, fz = k ? k.z : tz;
      if (zone === "game") put(PR.litze("black", "gold"), fx, fy, fz, fd, zone, "Brizo Litze 61043LF bar faucet · matte black, knurled Luxe Gold lever (selections p20)");
      else if (zone === "outdoor") put(PR.ridgeway(), fx, fy, fz, fd, zone, "Signature Hardware Ridgeway pull-down · stainless (selections p20)");
      else if (zone === "utility" || zone === "craft" || zone === "mud") put(PR.kintsuWide("gold"), fx, fy, fz, fd, zone, "Brizo Kintsu 62506LF widespread pull-down · Luxe Gold (selections p20)");
      else {
        put(PR.odin("gold"), fx, fy, fz, fd, zone, zone === "pantry" ? "Brizo Odin 63075LF pull-down · Luxe Gold (pantry, selections p20)" : "Brizo Odin 63075LF pull-down, HLK175 lever · Luxe Gold (selections p20)");
        if (big) put(PR.soapAndAir("gold"), fx, fy, fz, fd, zone, "Brizo RP79275 soap dispenser + InSinkErator air switch · Luxe Gold (selections p20)");
      }
    } else if (f.t === "range") { // Wolf DF48450DG + Kintsu pot filler on the wall above
      const back = nf ? [nf.x, nf.y] : [f.x, f.y];
      put(PR.range48(), back[0], back[1], b, fdir, zone, "Wolf DF48450DG 48\" dual fuel range · 4 burners + double griddle, two ovens, red knobs (selections p20)");
      // on the face of the stone veneer, which starts at the hood run's back edge (0.08 thick)
      const hc = Qy.cwAt(f.x, f.y, f.lvl, ["hood"], 0.6), ax0 = Math.abs(fdir[0]) > 0.5;
      const hb = hc ? (ax0 ? (fdir[0] > 0 ? hc.r[0] : hc.r[2]) : (fdir[1] > 0 ? hc.r[1] : hc.r[3])) : null;
      const po = (hb == null ? 0 : Math.abs(hb - (ax0 ? back[0] : back[1]))) + 0.09;
      put(PR.potFiller("gold"), back[0] + fdir[0] * po, back[1] + fdir[1] * po, b + 3.95, fdir, zone, "Brizo Kintsu 62807LF wall-mount pot filler · Luxe Gold (selections p20)");
    } else if (f.t === "ref") { // Sub-Zero CL4850UFD/O, panel ready in the kitchen rift oak
      const back = nf ? [nf.x, nf.y] : [f.x, f.y];
      const up = (model.casework || []).find((c) => c.lvl === f.lvl && /over 48" ref/i.test(c.label || "") && f.x > c.r[0] - 0.5 && f.x < c.r[2] + 0.5 && f.y > c.r[1] - 4 && f.y < c.r[3] + 4)
        || (model.casework || []).find((c) => c.lvl === f.lvl && /over 48" ref/i.test(c.label || "") && f.y > c.r[1] - 0.5 && f.y < c.r[3] + 0.5 && f.x > c.r[0] - 4 && f.x < c.r[2] + 4);
      let W = 4.0, cx = back[0], cy = back[1];
      if (up) {
        const u = [fdir[1], -fdir[0]], Lu = Math.abs(u[0]) > 0.5 ? up.r[2] - up.r[0] : up.r[3] - up.r[1], mc = [(up.r[0] + up.r[2]) / 2, (up.r[1] + up.r[3]) / 2];
        W = Math.min(4.4, Math.max(3.9, Lu - 0.02));
        const d = (mc[0] - back[0]) * u[0] + (mc[1] - back[1]) * u[1]; cx = back[0] + u[0] * d; cy = back[1] + u[1] * d;
      }
      put(PR.ref48(7.0, W), cx, cy, b, fdir, "kitchen", "Sub-Zero CL4850UFD/O 48\" panel-ready French door refrigerator · rift oak skinny-shaker panels, black bar pulls (selections p20)");
    } else if (f.t === "wd" && !f.stack && (() => { const cw = Qy.cwAt(f.x, f.y, f.lvl, ["base"], 0.3), fr0 = cw && frames.get(cw); return fr0 && fr0.wd && fr0.wd.length; })()) {
      const fr0 = frames.get(Qy.cwAt(f.x, f.y, f.lvl, ["base"], 0.3)), fd = fr0.f, Dd = 2.25, tf = fr0.D / 2 - 0.3;
      for (const p of fr0.wd) {
        const q = [fr0.x + fr0.a[0] * p.s + fd[0] * (tf - Dd), fr0.y + fr0.a[1] * p.s + fd[1] * (tf - Dd)];
        put(PR.laundry(fr0.wd.indexOf(p) ? "dryer" : "washer", p.w - 0.08, 2.8, Dd), q[0], q[1], b, fd, zone, "Front-load washer / dryer pair");
      }
    } else if (f.t === "wd") {
      const u = [fdir[1], -fdir[0]], back = nf ? [nf.x, nf.y] : [f.x, f.y];
      if (f.stack) { // back to the wall that leaves the most room in front (the alcove's open side), not just the nearest
        let best = null;
        for (const n of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          let bk = null; for (let s = 0; s <= 3; s += 0.05) if (Qy.inWall(f.x - n[0] * s, f.y - n[1] * s, f.lvl)) { bk = [f.x - n[0] * (s - 0.05), f.y - n[1] * (s - 0.05)]; break; }
          if (!bk) continue;
          let cl = 0; for (let s = 0.1; s <= 6; s += 0.1) { if (Qy.inWall(bk[0] + n[0] * s, bk[1] + n[1] * s, f.lvl)) break; cl = s; }
          if (!best || cl > best.cl + 0.05) best = { cl, bk, n };
        }
        const bk = best ? best.bk : back, fn = best ? best.n : fdir;
        put(PR.washTower(), bk[0] + fn[0] * 0.03, bk[1] + fn[1] * 0.03, b, fn, zone, "LG WKEX200HWA WashTower · white, 27\" single-unit washer/dryer, Center Control (selections p21)");
      } else for (const lx of [-1.4, 1.4]) { const cx = back[0] + fdir[0] * 0.1 + u[0] * lx, cy = back[1] + fdir[1] * 0.1 + u[1] * lx; put(PR.laundry(lx > 0 ? "dryer" : "washer"), cx, cy, b, fdir, zone, "Front-load washer / dryer pair"); }
    } else if (f.t === "wh") { // tankless heater: hung on the nearest wall face
      const nw = Qy.mountFace(f.x, f.y, f.lvl, 4.0, 6.2, 12);
      if (nw) put(PR.tankless(), nw.x, nw.y, b + 4.0, nw.n, zone, "Tankless water heater · copper piping, ball valves");
      else put(PR.tankless(), f.x, f.y, b + 4.0, fdir, zone, "Tankless water heater · copper piping, ball valves");
    }
    else if (f.t === "ws") box(flatPor, f.x, f.y, [1, 0], 1.2, 1.2, b, b + 4.0);
    else if (f.t === "grill") { if (!f._inRun) box(stl, f.x, f.y, [1, 0], 1.8, 3.2, b + 2.9, b + 3.6); }
    else if (f.t === "pool") { /* pool equipment: built on its pad with the site equipment (house.js) */ }
    else if (f.t === "fp") fireplace(C, Qy, f, b);
    Q.plumbingFixtures += ["hb", "fp", "grill", "range"].includes(f.t) ? 0 : 1;
  }
  PS.flush(G.fixtures);
  addMesh(G.fixtures, flatPor.geo(), M.porcelain, "Plumbing fixture · vitreous china / cast tub");
  addMesh(G.fixtures, basin.geo(), M.basin, null, { cast: false });
  addMesh(G.fixtures, stl.geo(), M.steel, "Sink / appliance · stainless");
  for (const [z, P0] of pools) {
    const F0 = ZONE_FIN[z] || {}, cm = z === "primary" ? M.vanity : SM.cab[F0.cab] || M.vanity, km = SM.ctr[F0.ctr] || M.counter, sh = SM.shower[z];
    addMesh(G.fixtures, P0.van.geo(), cm, "Vanity cabinet");
    addMesh(G.fixtures, P0.ctr.geo(), km, "Vanity top / shower seat · stone (selections pp. 3–4)");
    addMesh(G.fixtures, P0.pan.geo(), sh ? sh[1] : M.tileFloor, sh ? `Shower floor tile (${z}, selections p12)` : "Shower pan · tile", { cast: false });
    addMesh(G.fixtures, P0.wall.geo(), sh ? sh[0] : M.tileFloor, sh ? `Shower wall tile to 8'-0" (${z}, selections p12)` : "Shower walls · porcelain tile to 8'-0\"", { cast: false });
  }
  for (const [fin, B] of finB) addMesh(G.fixtures, B.geo(), SM[fin] || M.chrome, `Shower door hinges / pull · linear drain · ${FINN[fin] || fin} (selections p12)`, { cast: false });
  const sg = addMesh(G.fixtures, glassP.geo(), M.showerGlass, "Frameless shower glass · ⅜\" tempered", { cast: false }); if (sg) sg.renderOrder = 5;
}

// Linear gas fireplace set in the stone wall behind its hearth: black steel surround, dark glass, flame glow.
function fireplace(C, Qy, f, b) {
  if (f.wall && f.n) { fireplaceWall(C, f, b); return; }
  const { G, M, pick } = C;
  const hearth = (C.model.casework || []).find((c) => c.t === "hearth" && c.lvl === f.lvl && f.x > c.r[0] - 2.5 && f.x < c.r[2] + 2.5 && f.y > c.r[1] - 2.5 && f.y < c.r[3] + 2.5);
  let cx, cy, u, n, z0;
  const W = /60/.test(f.label) ? 5.0 : 4.17, Hh = 1.4;
  if (hearth) {
    const [x0, y0, x1, y1] = hearth.r, alongX = x1 - x0 > y1 - y0;
    u = alongX ? [1, 0] : [0, 1];
    // the firebox is on the hearth's back edge (the edge toward the fixture point)
    if (alongX) { const back = Math.abs(f.y - y0) < Math.abs(f.y - y1) ? y0 : y1; n = [0, back === y0 ? 1 : -1]; cx = Math.min(Math.max(f.x, x0 + W / 2), x1 - W / 2); cy = back; }
    else { const back = Math.abs(f.x - x0) < Math.abs(f.x - x1) ? x0 : x1; n = [back === x0 ? 1 : -1, 0]; cx = back; cy = Math.min(Math.max(f.y, y0 + W / 2), y1 - W / 2); }
    z0 = b + (hearth.z1 ?? 1.5) + 0.35;
  } else {
    const nf = Qy.nearestFace(f.x, f.y, f.lvl, 3, -0.5);
    if (!nf) return;
    u = nf.u; n = nf.n; cx = nf.x; cy = nf.y; z0 = b + 1.6;
  }
  const yaw = Math.atan2(n[0], n[1]);
  const g = new THREE.Group(); g.position.set(cx + n[0] * 0.02, z0 + Hh / 2, cy + n[1] * 0.02); g.rotation.y = yaw;
  const sur = new THREE.Mesh(new THREE.BoxGeometry(W + 0.35, Hh + 0.35, 0.06), M.hw); sur.position.z = 0.02;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, Hh), M.fire); glass.position.z = 0.055;
  sur.castShadow = false; g.add(pick(sur, f.label + " · black steel surround")); g.add(pick(glass, f.label));
  G.fixtures.add(g); void u;
}

// Fireplace walls from the sheet 8 elevations, set around the firebox given on the fixture: (x, y) = centre of the
// firebox face, n = the way it faces, w = firebox width, wall = which elevation. Plan positions read off sheet 3 (1-ft grid).
function fireplaceWall(C, f, b) {
  const { G, M, pick, addMesh } = C;
  const n = f.n, ax = n[0] !== 0, sg = ax ? n[0] : n[1]; // the face is the plane x = f.x (ax) or y = f.y
  const F0 = ax ? f.x : f.y, A0 = ax ? f.y : f.x, W = f.w || 4.17;
  // box by absolute along-face coordinates a0..a1, depth d0..d1 behind the face (negative = in front of it)
  const bx = (buf, a0, a1, d0, d1, z0, z1) => {
    const p0 = Math.min(a0, a1), p1 = Math.max(a0, a1), t0 = F0 - sg * d0, t1 = F0 - sg * d1, q0 = Math.min(t0, t1), q1 = Math.max(t0, t1);
    if (p1 - p0 < 1e-3 || q1 - q0 < 1e-3 || z1 - z0 < 1e-3) return;
    if (ax) box(buf, (q0 + q1) / 2, (p0 + p1) / 2, [0, 1], p1 - p0, q1 - q0, z0, z1);
    else box(buf, (p0 + p1) / 2, (q0 + q1) / 2, [1, 0], p1 - p0, q1 - q0, z0, z1);
  };
  // a panel with rectangular holes [a0, a1, z0, z1]: vertical strips split at the hole edges
  const field = (buf, a0, a1, d0, d1, z0, z1, holes) => {
    const cuts = [...new Set([a0, a1, ...holes.flatMap((h) => [h[0], h[1]])])].filter((v) => v >= a0 && v <= a1).sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const s0 = cuts[i], s1 = cuts[i + 1], sm = (s0 + s1) / 2;
      let z = z0;
      for (const [h0, h1] of holes.filter((h) => sm > h[0] && sm < h[1]).map((h) => [h[2], h[3]]).sort((p, q) => p[0] - q[0])) { bx(buf, s0, s1, d0, d1, z, h0); z = Math.max(z, h1); }
      bx(buf, s0, s1, d0, d1, z, z1);
    }
  };
  const fire = (a, zc, gw, gh, d) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), refr ? openFire(M) : M.fire);
    m.position.set(ax ? F0 - sg * d : a, zc, ax ? a : F0 - sg * d); m.rotation.y = Math.atan2(n[0], n[1]);
    G.fixtures.add(pick(m, f.label));
  };
  const hearth = (C.model.casework || []).find((c) => c.t === "hearth" && c.lvl === f.lvl && f.x > c.r[0] - 1 && f.x < c.r[2] + 1 && f.y > c.r[1] - 1 && f.y < c.r[3] + 1);
  const hz = b + (hearth ? hearth.z1 ?? 1.5 : 1.5);
  const pl = new Buf(), st = new Buf(), stl = new Buf(), wd = new Buf(), dk = new Buf(), lin = new Buf(), hbn = new Buf(), lime = new Buf();
  const SM = selMats(M), refr = f.wall === "gr" ? SM.herring : f.wall === "patio" ? SM.herringW : null;
  const liner = (a0, a1, d1, z0, z1) => { // firebox: matte black lining, back, sides, top, floor; refractory panels where selected (p3)
    bx(lin, a0, a1, d1 - 0.05, d1, z0, z1); bx(lin, a0, a0 + 0.04, 0, d1, z0, z1); bx(lin, a1 - 0.04, a1, 0, d1, z0, z1);
    bx(lin, a0, a1, 0, d1, z1 - 0.04, z1); bx(lin, a0, a1, 0, d1, z0, z0 + 0.03);
    if (refr) { bx(hbn, a0 + 0.04, a1 - 0.04, d1 - 0.07, d1 - 0.05, z0 + 0.03, z1 - 0.04); bx(hbn, a0 + 0.04, a0 + 0.06, 0.05, d1 - 0.07, z0 + 0.03, z1 - 0.04); bx(hbn, a1 - 0.06, a1 - 0.04, 0.05, d1 - 0.07, z0 + 0.03, z1 - 0.04); }
  };
  if (f.wall === "gr") {
    // Great room (sheet 8): 9'-4" decorative plaster field to 14'-0", recessed TV niche (75" TV shown), stone surround
    // framing the 50" metal firebox on the raised stone hearth. The field closes the chimney-breast recess behind it.
    const a0 = 4.2, a1 = 13.2, dB = 1.26, top = b + 14.0;
    const nw = 2.9, nz0 = b + 6.0, nz1 = b + 9.55, ow = W / 2 + 0.15, oz1 = b + 4.2, sw = 3.3, sz1 = b + 5.2;
    field(pl, a0, a1, 0, dB, b, top, [[A0 - nw, A0 + nw, nz0, nz1], [A0 - ow, A0 + ow, hz, oz1]]);
    bx(pl, A0 - nw, A0 + nw, 0.33, dB, nz0, nz1); // niche back, 4" deep
    liner(A0 - ow, A0 + ow, 0.32, hz, oz1); // kept in front of the cased opening trim in the wall behind
    fire(A0, hz + 0.25 + (oz1 - hz - 0.5) / 2, W, oz1 - hz - 0.7, 0.22); // flame picture in front of the herringbone back
    field(lime, A0 - sw, A0 + sw, -0.1, 0, hz, sz1, [[A0 - ow, A0 + ow, hz, oz1]]); // smooth-cut white limestone surround, 1" proud (p3)
    { // Biltmore gas log set on the grate (ceramic logs, ember bed)
      const logs = [], ar = ax ? Math.PI / 2 : 0, at = (a, d) => [ax ? F0 - sg * d : a, ax ? a : F0 - sg * d];
      for (const [da, dd, zz, r, l, tw] of [[-0.55, 0.2, 0.12, 0.11, 2.2, 0.06], [0.5, 0.17, 0.11, 0.1, 1.9, -0.08], [0.0, 0.07, 0.3, 0.09, 1.7, 0.15], [-1.25, 0.12, 0.1, 0.08, 0.9, 0.5], [1.25, 0.12, 0.1, 0.08, 0.9, -0.5]]) {
        const p = at(A0 + da, dd); logs.push(placed(cyl(r, r * 0.9, l, 9), p[0], p[1], hz + zz, ar + tw, 0, Math.PI / 2));
      }
      const m = new THREE.Mesh(mergeGeometries(logs, false), M.trunk); m.castShadow = true; G.fixtures.add(pick(m, "Biltmore 50\" gas log set · ceramic fibre logs (selections p3)"));
    }
  } else if (f.wall === "den") {
    // Den (sheet 8): stone 6'-6" | 7'-0" plaster field with a 65" TV niche and the 60" DV firebox centred | stone 1'-6" |
    // 5'-0" plank hidden door. Sheet 3: field face 2" proud of the stone (x -28.8), stone face x -29.0.
    const a0 = A0 - 3.5, a1 = A0 + 3.5, dB = 0.63, top = b + 10.67, nw = 2.45, nz0 = b + 5.0, nz1 = b + 8.26, oz0 = b + 1.8, oz1 = b + 3.3;
    field(pl, a0, a1, 0, dB, b, top, [[A0 - nw, A0 + nw, nz0, nz1], [A0 - nw, A0 + nw, oz0, oz1]]);
    bx(pl, A0 - nw, A0 + nw, 0.33, dB, nz0, nz1);
    liner(A0 - nw, A0 + nw, 0.4, oz0, oz1);
    field(stl, A0 - nw, A0 + nw, -0.02, 0, oz0, oz1, [[A0 - W / 2, A0 + W / 2, oz0 + 0.15, oz1 - 0.12]]); // Echelon II 60" clean-face, black trim (p3)
    fire(A0, (oz0 + oz1) / 2 + 0.015, W, oz1 - oz0 - 0.27, 0.05);
    bx(st, a1, -0.78, 0.2, 0.59, b, top); // left stone 6'-6" (to the hall wall at y -0.78)
    bx(st, a0 - 1.45, a0, 0.2, 0.59, b, top); // right stone, a full 1'-6" bay to the plank wall
  } else if (f.wall === "patio") {
    // Patio 1 (sheet 3, sheet 8 outdoor grill elevation): 50" metal firebox in the wall opening, wood lintel under the
    // chimney veneer (which starts above the head, 4'-0"), stone jambs out to the veneer face (x -60.3); WD STORAGE
    // niche beside it: 2'-0" opening with a wood lintel, dark lining, stacked firewood.
    const fa0 = A0 - W / 2, fa1 = A0 + W / 2, oz1 = b + 3.6, head = b + 4.0, vf = 0.58;
    liner(fa0, fa1, 2.26, b, oz1 + 0.05); bx(st, fa0, fa1, 0.04, 2.22, b, hz);
    field(stl, fa0, fa1, -0.03, 0.03, hz, oz1, [[fa0 + 0.15, fa1 - 0.15, hz + 0.2, oz1 - 0.15]]);
    fire(A0, (hz + 0.2 + oz1 - 0.15) / 2, fa1 - fa0 - 0.3, oz1 - hz - 0.35, 0.02);
    bx(wd, fa0, fa1, -vf, 0, oz1, head); // lintel
    bx(st, -45.9, fa0, -vf, 0, hz, head); bx(st, fa1, -38.6, -vf, 0, hz, head); // jambs
    const w0 = -47.9, w1 = -45.9, wl = b + 5.4, wh = b + 5.8, wt = b + 11.0, wf = 0.5, n0 = -48.17, n1 = -45.27, nd = 2.34;
    bx(st, -48.5, w0, -wf, 0, b, wt); bx(st, w0, w1, -wf, 0, wh, wt); bx(wd, w0, w1, -wf, 0, wl, wh);
    bx(dk, n0, n1, nd - 0.06, nd, b, wh); bx(dk, n0, n0 + 0.06, 0, nd, b, wh); bx(dk, n1 - 0.06, n1, 0, nd, b, wh);
    bx(dk, n0, n1, 0, nd, wl - 0.05, wh); bx(dk, n0, n1, 0, nd, b, hz);
    const logs = [], ends = [], rotY = ax ? 0 : Math.PI / 2, len = 2.0, dc = 0.15 + len / 2;
    let row = 0;
    for (let z = hz + 0.21; z < b + 4.2; z += 0.37, row++) for (let a = w0 + 0.22 + (row % 2) * 0.2, k = 0; a <= w1 - 0.2; a += 0.45, k++) {
      const r = 0.18 + 0.025 * ((row * 7 + k * 3) % 3), j = 0.04 * (((row + k) % 3) - 1);
      const at = (d) => [ax ? F0 - sg * d : a, ax ? a : F0 - sg * d];
      let p = at(dc + j); logs.push(placed(cyl(r, r * 0.95, len, 9), p[0], p[1], z, rotY, 0, Math.PI / 2));
      p = at(0.15 + j - 0.006); ends.push(placed(cyl(r * 0.85, r * 0.85, 0.012, 9), p[0], p[1], z, rotY, 0, Math.PI / 2));
    }
    const mg = (list, mat, label) => { if (!list.length) return; const m = new THREE.Mesh(mergeGeometries(list, false), mat); m.castShadow = true; m.receiveShadow = true; G.fixtures.add(label ? pick(m, label) : m); };
    mg(logs, M.trunk, "Firewood · stacked in the WD STORAGE niche (sheet 8)");
    mg(ends, M.lumberEdge, null);
    addMesh(G.fixtures, dk.geo(), M.underlay, "WD STORAGE niche · open firewood store, dark lining (sheets 3/8)", { cast: false });
  }
  addMesh(G.fixtures, pl.geo(), M.plaster, `${f.label} wall · decorative plaster field, recessed TV niche (sheet 8)`);
  addMesh(G.fixtures, st.geo(), M.stone, `${f.label} · stone surround / veneer (sheet 8)`);
  addMesh(G.fixtures, stl.geo(), M.hw, `${f.label} · black steel frame`, { cast: false });
  addMesh(G.fixtures, lin.geo(), M.rubber, `${f.label} · firebox lining`, { cast: false });
  if (refr) addMesh(G.fixtures, hbn.geo(), refr, f.wall === "gr" ? `${f.label} · Biltmore 50" firebox, herringbone refractory panels (selections p3)` : `${f.label} · white herringbone refractory panels (selections p3)`, { cast: false });
  addMesh(G.fixtures, lime.geo(), SM.ctr.limestone, `${f.label} · smooth-cut white limestone surround (selections p3)`);
  addMesh(G.fixtures, wd.geo(), M.beam, `${f.label} · wood lintel (sheet 8)`);
}

// an open (glassless) firebox: the flame picture adds its light over the refractory instead of a dark glass pane
function openFire(M) {
  if (M._openFire) return M._openFire;
  const m = M.fire.clone(); m.blending = THREE.AdditiveBlending; m.transparent = true; m.depthWrite = false; m.metalness = 0; m.roughness = 1; m.envMapIntensity = 0;
  return (M._openFire = m);
}
// the open firewood niche beside the Patio 1 fireplace (sheet 3 'WD STOR'): no closet shelving or baseboard
const WOOD_STOR = /w\.?\s*d\.?\s*stor/i;

/* ───────── trim ───────── */
export function buildBaseboards(C, Qy) {
  const { model, M, G, Q, addMesh } = C;
  const bb = new Buf(), HB = 0.6, TB = 0.06, CW = 0.29; // 1x8 base (7-1/4"), selections p11
  const doorish = new Set(["door", "door2", "pivot2", "pocket", "cased", "hidden", "open", "storefront"]);
  const blockTypes = ["base", "vanity", "tall", "closet", "bench", "desk", "hearth", "deck", "island", "leg", "col"];
  let lf = 0;
  for (const w of Qy.walls) {
    if (w.lvl !== 1 && w.lvl !== 2) continue;
    const [cx, cy, ux, uy, L, T] = w.r, nrm = [-uy, ux], base = C.wallBase(w);
    const ops = model.openings.filter((o) => o.lvl === w.lvl && doorish.has(o.kind) && Math.abs(o.u[0] * ux + o.u[1] * uy) > 0.9 && Math.abs(-(o.c[0] - cx) * uy + (o.c[1] - cy) * ux) < T / 2 + 0.4)
      .map((o) => { const t = (o.c[0] - cx) * ux + (o.c[1] - cy) * uy; return [t - o.w / 2 - CW, t + o.w / 2 + CW]; });
    for (const s of [1, -1]) {
      const n = [nrm[0] * s, nrm[1] * s];
      if (w.ext && w.n && n[0] * w.n[0] + n[1] * w.n[1] > 0) continue; // outside face
      if (w.ext && w.stoneInner) continue;
      if (w.stoneFace) { const outerIsStone = w.stoneBoth || w.stoneFace[0] * nrm[0] + w.stoneFace[1] * nrm[1] > 0; if (w.stoneBoth || (s > 0 ? outerIsStone : !outerIsStone)) continue; }
      const off = T / 2 + TB / 2, step = 0.5, N = Math.max(1, Math.ceil(L / step));
      let run = null;
      const flush = (t1) => { if (run && t1 - run[0] > 0.25) { const tm = (run[0] + t1) / 2, len = t1 - run[0]; slab(bb, cx + ux * tm + n[0] * off, cy + uy * tm + n[1] * off, [ux, uy], len, TB, run[1], run[1] + HB, 0.014); lf += len; } run = null; };
      for (let i = 0; i < N; i++) {
        const t0 = -L / 2 + (i / N) * L, t1 = -L / 2 + ((i + 1) / N) * L, tm = (t0 + t1) / 2;
        const px = cx + ux * tm + n[0] * (T / 2 + 0.6), py = cy + uy * tm + n[1] * (T / 2 + 0.6);
        const rm = C.roomAt(px, py, w.lvl);
        // the floor as built (the room's own level, the step-up), and a floor must exist at the wall face: no trim
        // hanging over the stairwell / open-to-below, or sunk 1' into / floating 1' over a raised-zone edge
        const fz = C.floorAt ? C.floorAt(w.lvl, px, py) : C.baseAt(w.lvl, px, py);
        const fw = C.floorAt ? C.floorAt(w.lvl, cx + ux * tm + n[0] * (T / 2 + 0.08), cy + uy * tm + n[1] * (T / 2 + 0.08)) : fz;
        const ok = rm && fz != null && fw != null && !/patio|porch|carport|balcony|terrace/i.test(rm.name || "") && !WOOD_STOR.test(rm.name || "") && !ops.some(([a, b]) => tm > a && tm < b) && !Qy.cwAt(cx + ux * tm + n[0] * (T / 2 + 0.25), cy + uy * tm + n[1] * (T / 2 + 0.25), w.lvl, blockTypes, 0.05) && Math.abs(fz - base) < 1.2;
        if (!ok) { flush(t0); continue; }
        if (!run || Math.abs(run[1] - fz) > 0.05) { flush(t0); run = [t0, fz + 0.03]; }
      }
      flush(L / 2);
    }
  }
  // under windows (the wall infill below a sill is not part of the wall run)
  for (const o of model.openings) {
    if (o.kind !== "window" || (o.sill || 0) < 1.0 || o.host < 0) continue;
    const w = model.walls[o.host], T = Math.max(o.t, o.ext ? 0.5 : 0.38), base = C.wallBase(w), nr = [-o.u[1], o.u[0]];
    for (const s of [1, -1]) {
      const n = [nr[0] * s, nr[1] * s];
      if (o.ext && w.n && n[0] * w.n[0] + n[1] * w.n[1] > 0) continue;
      if (!C.roomAt(o.c[0] + n[0] * 1, o.c[1] + n[1] * 1, o.lvl)) continue;
      // on the room's finished floor (a window in a raised L2 room: the wall base is the lower floor, the trim was buried)
      const fb = C.floorAt ? C.floorAt(o.lvl, o.c[0] + n[0] * 1, o.c[1] + n[1] * 1) : base; if (fb == null) continue;
      slab(bb, o.c[0] + n[0] * (T / 2 + TB / 2), o.c[1] + n[1] * (T / 2 + TB / 2), o.u, o.w, TB, fb + 0.03, fb + 0.03 + HB, 0.014); lf += o.w;
    }
  }
  addMesh(G.drywall, bb.geo(), M.trim, "Baseboard · 1x8 paint grade (7-1/4\"), square top (selections p11)", { cast: false });
  Q.baseLF = Math.round(lf);
}

// Casing, jamb liners and stools for one opening (called from the openings loop in house.js, which knows the
// opening's floor, head, sill, wall thickness and outward normal).
export function trimOpening(C, o, { base, head, sill, no, T, ext }, bufs) {
  const u = o.u, cx = o.c[0], cy = o.c[1], cw = 0.29, ct = 0.055;
  const at = (a, b) => [cx + u[0] * a + no[0] * b, cy + u[1] * a + no[1] * b];
  if (!ext) {
    if (o.kind === "open" || o.kind === "hidden" || (o.kind === "cased" && o.w > 9)) return;
    for (const sg of [-1, 1]) box(bufs.trim, ...at(sg * (o.w / 2 - 0.03), 0), u, 0.06, T + 0.02, base, head);
    box(bufs.trim, ...at(0, 0), u, o.w, T + 0.02, head - 0.06, head);
    for (const fs of [-1, 1]) {
      const b0 = fs * (T / 2 + ct / 2);
      for (const sg of [-1, 1]) box(bufs.trim, ...at(sg * (o.w / 2 + cw / 2 - 0.02), b0), u, cw, ct, base + 0.03, head + cw - 0.02);
      box(bufs.trim, ...at(0, b0), u, o.w + 2 * cw - 0.04, ct, head - 0.02, head + cw - 0.02);
    }
    C.Q.casingLF = (C.Q.casingLF || 0) + 2 * (2 * (head - base) + o.w + 2 * cw);
    return;
  }
  // exterior: drywall returns from the frame to the inside face, stone stool under windows
  const dep = T / 2 - 0.11; if (dep < 0.03) return;
  const mid = -(0.11 + dep / 2);
  for (const sg of [-1, 1]) box(bufs.ret, ...at(sg * (o.w / 2 - 0.02), mid), u, 0.04, dep, sill, head);
  box(bufs.ret, ...at(0, mid), u, o.w, dep, head - 0.04, head);
  if (sill > base + 0.3) {
    const d2 = dep + 0.12; slab(bufs.stool, ...at(0, -(0.11 + d2 / 2)), u, o.w + 0.3, d2, sill - 0.09, sill + 0.005, 0.015);
    C.Q.stoolLF = (C.Q.stoolLF || 0) + o.w + 0.3;
  }
}

/* ───────── door leaves (pivoted at the hinge so main.js can swing them) ───────── */
const geoCache = new Map();
// box geometry with UVs in feet (so wood grain textures keep their scale)
function boxFeet(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d), pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (nx > 0.5) uv.setXY(i, z, y); else if (ny > 0.5) uv.setXY(i, x, z); else uv.setXY(i, x, y);
  }
  return g;
}
function leafGeo(lw, h, th) {
  const k = `leaf${lw.toFixed(2)}:${h}:${th}`; if (geoCache.has(k)) return geoCache.get(k);
  const g = boxFeet(lw - 0.02, h - 0.03, th); g.translate(lw / 2, h / 2 + 0.03, 0); geoCache.set(k, g); return g;
}
// 1-panel paint-grade leaf (selections p11): 4-3/4" stiles and top rail, 9-1/2" bottom rail, flat field set back 3/8"
function leafGeo1P(lw, h, th) {
  const k = `leaf1p${lw.toFixed(2)}:${h}:${th}`; if (geoCache.has(k)) return geoCache.get(k);
  const W = lw - 0.02, Hh = h - 0.03, st = Math.min(0.4, W * 0.18), tr = 0.4, br = 0.79, rec = Math.min(0.03, th * 0.2), parts = [];
  if (W < 1.2 || Hh < 3) return leafGeo(lw, h, th);
  const add = (w, hh, d, x, y) => { const g = boxFeet(w, hh, d); g.translate(x, y, 0); parts.push(g); };
  add(W - 2 * st, Hh - tr - br, th - 2 * rec, W / 2, br + (Hh - tr - br) / 2); // field
  for (const x of [st / 2, W - st / 2]) add(st, Hh, th, x, Hh / 2); // stiles
  add(W - 2 * st, br, th, W / 2, br / 2); add(W - 2 * st, tr, th, W / 2, Hh - tr / 2); // rails
  const g = mergeGeometries(parts, false); g.translate(0.01, 0.03, 0); geoCache.set(k, g); return g;
}
// hinges on the hinge edge (knuckles on the swing face), levers both sides at 36"
function hwGeo(lw, th, zs, slide = false) {
  const k = `hw${lw.toFixed(2)}:${th}:${zs}:${slide}`; if (geoCache.has(k)) return geoCache.get(k);
  const parts = [];
  if (slide) { // recessed flush pulls near the leading edge
    for (const e of [-1, 1]) { const g = new THREE.BoxGeometry(0.1, 0.42, 0.01); g.translate(lw / 2 - 0.25, 3.3, e * (th / 2 + 0.004)); parts.push(g); }
  } else {
    for (const z of [0.75, 3.9, 7.1]) { const g = new THREE.BoxGeometry(0.06, 0.29, 0.06); g.translate(0.0, z, zs * (th / 2 + 0.01)); parts.push(g); const p = new THREE.CylinderGeometry(0.03, 0.03, 0.33, 6); p.translate(0, z, zs * (th / 2 + 0.03)); parts.push(p); }
    for (const e of [-1, 1]) { // Kwikset Halifax (selections p11): 2-3/4" square rose, square neck, flat rectangular lever
      const rose = new THREE.BoxGeometry(0.23, 0.23, 0.03); rose.translate(lw - 0.23, 3.0, e * (th / 2 + 0.015)); parts.push(rose);
      const neck = new THREE.BoxGeometry(0.06, 0.06, 0.17); neck.translate(lw - 0.23, 3.0, e * (th / 2 + 0.11)); parts.push(neck);
      const lever = new THREE.BoxGeometry(0.4, 0.06, 0.035); lever.translate(lw - 0.23 - 0.17, 3.0, e * (th / 2 + 0.18)); parts.push(lever);
    }
  }
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false); geoCache.set(k, g); return g;
}
// hinge = plan point of the hinge edge on the wall line; dirU = plan unit from hinge toward the strike (closed);
// swing = plan unit the leaf opens toward. Returns the H.doors entry.
export function swingLeaf(C, { i, o, hinge, dirU, lw, base, T, swing, mat, glass = false, info, group, h = 8 }) {
  const th = glass ? 0.18 : 0.146, pv = new THREE.Group();
  const off = Math.max(0, T / 2 - th / 2 - 0.02);
  pv.position.set(hinge[0] + swing[0] * off, base, hinge[1] + swing[1] * off);
  const th0 = yawOf(dirU);
  const nLocal = [-dirU[1], dirU[0]], zs = nLocal[0] * swing[0] + nLocal[1] * swing[1] > 0 ? 1 : -1; // local +z ≙ plan nLocal
  // +90° about y turns local +x (= dirU) into plan (dirU.y, -dirU.x); open toward `swing`
  const maxAngle = (dirU[1] * swing[0] - dirU[0] * swing[1] > 0 ? 1 : -1) * 1.5;
  if (glass) { // steel-framed glass door: stiles and rails + glass
    const fr = new THREE.Group();
    const bar = (x0, x1, y0, y1) => { const g = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, th), C.M.frame); g.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); g.castShadow = true; fr.add(C.pick(g, info)); };
    bar(0.01, 0.2, 0, h); bar(lw - 0.2, lw - 0.01, 0, h); bar(0.2, lw - 0.2, 0, 0.35); bar(0.2, lw - 0.2, h - 0.2, h);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(lw - 0.4, h - 0.55), C.M.glass); gl.position.set(lw / 2, 0.35 + (h - 0.55) / 2, 0); gl.renderOrder = 5;
    fr.add(gl); pv.add(fr);
  } else {
    const leaf = new THREE.Mesh(mat === C.M.doorPaint ? leafGeo1P(lw, h, th) : leafGeo(lw, h, th), mat); leaf.castShadow = true; leaf.receiveShadow = true; pv.add(C.pick(leaf, info));
  }
  const hwm = new THREE.Mesh(hwGeo(lw, th, zs), C.M.hw); pv.add(C.pick(hwm, "Door hardware · Kwikset Halifax square-rose lever, matte black; matte black hinges (selections p11)"));
  const entry = { i, lvl: o.lvl, c: o.c, w: o.w, pivot: pv, maxAngle, type: "swing", t: 0, set(t) { this.t = t; pv.rotation.y = th0 + t * maxAngle; } };
  entry.set(0);
  group.add(pv);
  return entry;
}
export function slideLeaf(C, { i, o, base, mat, info, group, h = 8 }) {
  const th = 0.12, pv = new THREE.Group(), u = o.u;
  pv.rotation.y = yawOf(u);
  const leaf = new THREE.Mesh(mat === C.M.doorPaint ? leafGeo1P(o.w, h, th) : leafGeo(o.w, h, th), mat); leaf.position.x = -o.w / 2; leaf.castShadow = true; pv.add(C.pick(leaf, info));
  const hwm = new THREE.Mesh(hwGeo(o.w, th, 1, true), C.M.hw); hwm.position.x = -o.w / 2; pv.add(hwm);
  const entry = { i, lvl: o.lvl, c: o.c, w: o.w, pivot: pv, maxAngle: 0, slide: o.w * 0.92, type: "slide", t: 0,
    set(t) { this.t = t; const d = t * this.slide; pv.position.set(o.c[0] - u[0] * d, base, o.c[1] - u[1] * d); } };
  entry.set(0);
  group.add(pv);
  return entry;
}
// which side an interior door swings to: into the smaller (served) room, never into a wall
export function chooseSwing(C, Qy, o, hinges) {
  const nr = [-o.u[1], o.u[0]];
  let best = null;
  for (const sg of [1, -1]) {
    const sw = [nr[0] * sg, nr[1] * sg];
    let blocked = 0;
    for (const [hp, dirU, lw] of hinges) for (const fct of [0.35, 0.7, 0.95]) {
      const px = hp[0] + sw[0] * (0.25 + lw * fct) + dirU[0] * 0.2, py = hp[1] + sw[1] * (0.25 + lw * fct) + dirU[1] * 0.2;
      if (Qy.inWall(px, py, o.lvl, 0.03) || !C.roomAt(px, py, o.lvl) || Qy.cwAt(px, py, o.lvl, null, 0)) blocked++;
    }
    const rm = C.roomAt(o.c[0] + sw[0] * 1.5, o.c[1] + sw[1] * 1.5, o.lvl);
    const score = blocked * 100 + (rm ? polyArea(rm.poly) / 50 : 50) + (rm && rm.name ? 0 : 3);
    if (!best || score < best.score) best = { score, sw };
  }
  return best.sw;
}

/* ───────── devices: plates, thermostats, return grilles ───────── */
export function buildDevices(C, Qy) {
  const { model, M, G, Q, pick } = C;
  const SW = ["switch", "switch3", "switch4", "switch5", "pb"], RC = ["rec", "rec_gfi", "rec_usb", "rec_appl", "rec_high", "rec_220", "rec_wp"], LV = ["tv_data", "av_box"];
  const list = { sw: [], rc: [], lv: [], fl: [] };
  for (const L of model.electrical) for (const d of L.devices || []) {
    const kind = SW.includes(d.t) ? "sw" : RC.includes(d.t) ? "rc" : LV.includes(d.t) ? "lv" : d.t === "rec_floor" ? "fl" : null;
    if (!kind) continue;
    const base = L.garage ? 0 : L.lvl === 1 ? 0 : C.ffl2At(d.x, d.y);
    if (kind === "fl") { list.fl.push([d.x, base + 0.035, d.y, 0]); continue; }
    const z = d.z != null ? d.z : base + (d.aff ?? (kind === "sw" ? 4 : 1.33));
    if (L.garage) continue; // the garage keeps its utility boxes (electrical layer)
    const nf = Qy.nearestFace(d.x, d.y, L.lvl, 1.4, 0.18); if (!nf) continue;
    // stay clear of a door casing: slide along the wall if the plate would sit on an opening
    list[kind].push([nf.x + nf.n[0] * 0.004, z, nf.y + nf.n[1] * 0.004, Math.atan2(nf.n[0], nf.n[1]), d.t]);
  }
  // geometry in local space: plate faces +z
  const plate = (insert) => {
    const parts = [new THREE.BoxGeometry(0.235, 0.38, 0.02).translate(0, 0, 0.01)];
    if (insert === "rocker") parts.push(new THREE.BoxGeometry(0.11, 0.22, 0.03).translate(0, 0, 0.022));
    else if (insert === "rec") parts.push(new THREE.BoxGeometry(0.11, 0.22, 0.026).translate(0, 0, 0.02));
    else parts.push(new THREE.BoxGeometry(0.09, 0.09, 0.024).translate(0, 0.07, 0.02), new THREE.BoxGeometry(0.09, 0.09, 0.024).translate(0, -0.07, 0.02));
    return mergeGeometries(parts.map((p) => p.toNonIndexed()));
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
  const inst = (arr, geo, mat, label) => {
    if (!arr.length) return;
    const im = new THREE.InstancedMesh(geo, mat, arr.length);
    arr.forEach(([x, z, y, r], i) => { q.setFromAxisAngle(Y, r); m4.compose(pos.set(x, z, y), q, one); im.setMatrixAt(i, m4); });
    im.receiveShadow = true; G.fixtures.add(pick(im, label));
  };
  void plate; // switch / receptacle plates: finished on main (buildElectrical finishDevices)
  // thermostats: one per air handler, on an interior wall of the largest room it serves, 60" A.F.F.
  const tstat = products().tstat; deviceMaterial(M); // slim smart thermostat with a lit display (devices.js atlas)
  const T = [];
  const zoneOf = hvacZone(model);
  const rooms = model.rooms.filter((r) => r.name && polyArea(r.poly) > 80 && !/patio|balcony|w\.i\.c|bath|pwdr/i.test(r.name));
  for (const a of model.hvac.ahu) {
    const zr = rooms.filter((r) => zoneOf(r) === a.id).sort((p, q2) => polyArea(q2.poly) - polyArea(p.poly));
    for (const r of zr) {
      const cx = r.poly.reduce((s, p) => s + p[0], 0) / r.poly.length, cy = r.poly.reduce((s, p) => s + p[1], 0) / r.poly.length;
      // walk the room's interior walls for a face inside the room, not exterior, clear of openings
      let best = null;
      for (const w of Qy.walls) {
        if (w.lvl !== r.lvl || w.ext || w.stoneFace) continue;
        const [wx, wy, ux, uy, L, Tw] = w.r;
        for (const s of [1, -1]) { const n = [-uy * s, ux * s], px = wx + n[0] * (Tw / 2 + 0.5), py = wy + n[1] * (Tw / 2 + 0.5); if (!inPoly(px, py, r.poly) || L < 3) continue; const d = Math.hypot(px - cx, py - cy); if (!best || d < best.d) best = { d, x: wx + n[0] * Tw / 2, y: wy + n[1] * Tw / 2, n, u: [ux, uy], L }; }
      }
      if (!best) continue;
      const base = r.lvl === 1 ? 0 : C.ffl2At(best.x, best.y), sh = Math.min(1.2, best.L / 2 - 0.6);
      T.push([best.x + best.u[0] * sh, base + 5.0, best.y + best.u[1] * sh, Math.atan2(best.n[0], best.n[1])]);
      break;
    }
  }
  inst(T, tstat, M.devicePlate, "Thermostat · programmable, 60\" A.F.F.");
  Q.thermostats = T.length;
}

/* which air handler serves a room: the rooms named in each unit's "serves" list (model.hvac.ahu); "Second floor" takes every
   L2 room; any other room joins the zone of the nearest named room on its floor. Shared by the duct layout and the thermostats. */
export function hvacZone(model) {
  const ahu = model.hvac.ahu || [], norm = (s) => (s || "").toLowerCase().replace(/bedroom\s*#?/g, "bed").replace(/[^a-z0-9]/g, "");
  const cen = (r) => [r.poly.reduce((s, p) => s + p[0], 0) / r.poly.length, r.poly.reduce((s, p) => s + p[1], 0) / r.poly.length];
  const named = (r) => {
    for (const a of ahu) for (const it of String(a.serves || "").split("·").map((t) => t.trim().toLowerCase())) {
      if (it === "second floor" && r.lvl === 2) return a.id;
      if (r.lvl !== 1 || !r.name || !norm(it)) continue;
      if (it === "primary suite" ? /^primary/i.test(r.name) : norm(r.name).startsWith(norm(it))) return a.id;
    }
    return null;
  };
  const tagged = model.rooms.map((r) => [r, named(r)]).filter(([, z]) => z), memo = new Map();
  return (r) => {
    if (memo.has(r)) return memo.get(r);
    let z = named(r);
    if (!z) { const c = cen(r); let bd = 1e9; for (const [q, zq] of tagged) { if (q.lvl !== r.lvl) continue; const cq = cen(q), d = Math.hypot(cq[0] - c[0], cq[1] - c[1]); if (d < bd) { bd = d; z = zq; } } }
    z = z || (ahu[0] && ahu[0].id); memo.set(r, z); return z;
  };
}

/* ───────── ceiling: recessed trims, pendants, fans, registers ───────── */
export function buildCeilingFixtures(C, regs, sideRegs) { // (cans, pendants, fans and device plates are finished on main's buildElectrical)
  const { G, M, pick } = C;
  const q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const inst = (arr, geo, mat, label, fn) => {
    if (!arr.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, arr.length);
    arr.forEach((a, i) => { fn(a, pos, q); m4.compose(pos, q, one); im.setMatrixAt(i, m4); });
    G.fixtures.add(pick(im, label)); return im;
  };
  // supply registers as finished louvered grilles (the HVAC layer shows the duct boots)
  inst(regs, PR.registerGeo(1.05, 0.5), M.register, "Supply register · 10×4 louvered", ([x, z, y], p) => { p.set(x, z, y); q.identity(); });
  const Y = new THREE.Vector3(0, 1, 0);
  inst(sideRegs, PR.registerGeo(1.05, 0.5, true), M.register, "High sidewall supply register", ([x, z, y, ry], p) => { p.set(x, z, y); q.setFromAxisAngle(Y, ry || 0); });
}

/* ───────── stair (sheet 3): oak treads with nosings, painted risers, closed stringer / 1-hr enclosure, guard ───────── */
export function buildStair(C, Qy, S) {
  // Plan geometry (sheets 3/4, 1-ft grid): 4'-2" wide x −29.4..−25.2; 20 risers @ 7.5", treads @ 10"; risers 1–2 enter
  // from the east at the bottom, landing y 17.1..21.4, then a straight run north from riser 3 (y 17.1) to riser 20 (y 2.8).
  const { M, G, Q, addMesh } = C;
  const { x0 = -29.4, x1 = -25.2, rise, n = 20, yL0 = 17.1, yL1 = 21.4, yTopR = 2.8, xBot = -23.6 } = S;
  const tr = new Buf(), ri = new Buf(), dry = new Buf(), steel = new Buf(), rail = new Buf(), W = x1 - x0, cx = (x0 + x1) / 2;
  const run = (yL0 - yTopR) / (n - 3); // risers 3..20 over the straight run
  const runB = (xBot - x1) / 2; // two bottom treads, entering westward
  const yB0 = Math.max(yL0 + 0.6, yL1 - 3.2), yBc = (yB0 + yL1) / 2, wB = yL1 - yB0;
  // bottom flight: riser 1 at x = xBot, riser 2 at xBot − runB (treads run west, 1" nosing to the east)
  for (let k = 0; k < 2; k++) {
    const xr = xBot - k * runB, z = (k + 1) * rise;
    box(ri, xr - 0.03, yBc, [0, 1], wB, 0.06, z - rise, z - 0.1);
    if (k === 0) slab(tr, xr - runB / 2 + 0.045, yBc, [0, 1], wB, runB + 0.09, z - 0.1, z, 0.012);
    box(dry, xr - runB / 2, yBc, [0, 1], wB, runB, 0, z - 0.11);
  }
  // landing at riser 2's height
  const zl = 2 * rise;
  slab(tr, cx, (yL0 + yL1) / 2, [1, 0], W, yL1 - yL0, zl - 0.1, zl, 0.012);
  box(dry, cx, (yL0 + yL1) / 2, [1, 0], W, yL1 - yL0, 0, zl - 0.11);
  // straight run north
  for (let k = 3; k <= n; k++) {
    const yr = yL0 - (k - 3) * run, z = k * rise; // riser k face at yr, tread k north of it
    box(ri, cx, yr - 0.03, [1, 0], W, 0.06, z - rise, z - 0.1);
    if (k < n) {
      slab(tr, cx, yr - run / 2 + 0.045, [1, 0], W, run + 0.09, z - 0.1, z, 0.012);
      box(dry, cx, yr - run / 2, [1, 0], W - 0.02, run, Math.max(0, z - rise - 0.7), z - 0.11);
    }
  }
  const zAt = (y) => Math.max(zl, Math.min(n * rise, zl + ((yL0 - y) / run + 1) * rise)); // nosing line of the straight run
  const seg = 24;
  // west side: against the wall → skirt board + wall-mounted 34" rail on brackets
  for (let k = 0; k < seg; k++) {
    const ya = yL0 - (k / seg) * (yL0 - yTopR), yb = yL0 - ((k + 1) / seg) * (yL0 - yTopR), za = zAt(ya), zb = zAt(yb), xx = x0 + 0.01;
    ri.quad(P(xx, ya, za - 0.3), P(xx, yb, zb - 0.3), P(xx, yb, zb + 0.45), P(xx, ya, za + 0.45), [ya, za], [yb, zb], [yb, zb + 0.75], [ya, za + 0.75], V3(1, 0, 0));
    // east side: stud wall under the run (under-stair storage, 1-hr separation), skirt cap on top
    const x = x1 + 0.2;
    for (const off of [-0.2, 0.2]) dry.quad(P(x + off, ya, 0), P(x + off, yb, 0), P(x + off, yb, zb), P(x + off, ya, za), [ya, 0], [yb, 0], [yb, zb], [ya, za], V3(Math.sign(off), 0, 0));
    ri.quad(P(x - 0.21, ya, za + 0.1), P(x + 0.21, ya, za + 0.1), P(x + 0.21, yb, zb + 0.1), P(x - 0.21, yb, zb + 0.1), [0, ya], [1, ya], [1, yb], [0, yb], V3(0, 1, 0));
    for (const off of [-0.21, 0.21]) ri.quad(P(x + off, ya, za - 0.25), P(x + off, yb, zb - 0.25), P(x + off, yb, zb + 0.1), P(x + off, ya, za + 0.1), [ya, za], [yb, zb], [yb, zb + 0.35], [ya, za + 0.35], V3(Math.sign(off), 0, 0));
  }
  // wall rail: 1⅝" round white oak on black rosette brackets, returned to the wall at both ends
  { const xr = x0 + 0.27, zr = (y) => zAt(y) + 2.83, ya = yL0 - 0.3, yb = yTopR + 0.3, pts = [];
    pts.push(new THREE.Vector3(x0 + 0.02, zr(ya), ya + 0.25), new THREE.Vector3(xr, zr(ya), ya));
    for (let k = 1; k < 12; k++) { const y = ya + (k / 12) * (yb - ya); pts.push(new THREE.Vector3(xr, zr(y), y)); }
    pts.push(new THREE.Vector3(xr, zr(yb), yb), new THREE.Vector3(x0 + 0.02, zr(yb), yb - 0.25));
    bufGeo(rail, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.1), 80, 0.068, 12, false));
    for (let k = 0; k < 4; k++) { const y = yL0 - 1 - k * ((yL0 - yTopR - 2) / 3), z = zr(y) - 0.15;
      const ro = new THREE.LatheGeometry([[0, 0], [0.11, 0], [0.11, 0.015], [0.05, 0.04], [0, 0.04]].map(([a, b]) => new THREE.Vector2(Math.max(a, 1e-4), b)), 20); ro.rotateZ(-Math.PI / 2);
      bufGeo(steel, ro.translate(x0 + 0.005, z, y));
      bufGeo(steel, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x0 + 0.04, z, y), new THREE.Vector3(xr - 0.08, z, y), new THREE.Vector3(xr, z + 0.06, y)]), 8, 0.022, 8, false));
      bufGeo(steel, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 14).translate(xr, z + 0.075, y)); } // saddle under the rail
  }
  // open east side: 34" guard rail — horizontal black steel bars ≤4" apart following the rake (Section C), steel posts,
  // oak cap, newel at the landing
  const xg = x1 + 0.2;
  for (let h = 0.3; h < 2.75; h += 0.32) railRun(steel, xg, yL0 - 0.1, yTopR + 0.1, (y) => zAt(y) + h, 0.045);
  const nP = Math.max(1, Math.round((yL0 - yTopR) / 4.5));
  for (let k = 1; k <= nP; k++) { const y = yL0 - (k / nP) * (yL0 - yTopR) + (k === nP ? 0.1 : 0); box(steel, xg, y, [1, 0], 0.13, 0.13, zAt(y) + 0.1, zAt(y) + 2.83); }
  railRun(rail, xg, yL0, yTopR, (y) => zAt(y) + 2.9, 0.16);
  box(steel, xg, yL0, [1, 0], 0.22, 0.22, zl, zl + 3.3);
  addMesh(G.interior, tr.geo(), M.wood, "Stair · 20 risers @ 7.50\", treads @ 10\", landing · white oak treads w/ 1\" nosing (sheet 3)");
  addMesh(G.interior, ri.geo(), M.trim, "Stair risers, skirt boards and stringer cap · paint grade", { cast: false });
  addMesh(G.interior, dry.geo(), M.drywall, "Under-stair storage · 1-hr separation, 5/8\" type X (sheet 3)");
  addMesh(G.interior, steel.geo(), M.frame, "Stair guard · 34\" H. rail, horizontal black steel bars ≤4\" apart, steel posts (sheets 3–4, Section C)");
  addMesh(G.interior, rail.geo(), M.beam, "Handrail · white oak, 34\" above nosings (sheets 3–4)");
  Q.stairRisers = n;
}
// a sloped rail along y at x: from ya to yb, height zf(y), square section s
function railRun(buf, x, ya, yb, zf, s) {
  const seg = 16;
  for (let k = 0; k < seg; k++) {
    const y0 = ya + (k / seg) * (yb - ya), y1 = ya + ((k + 1) / seg) * (yb - ya), z0 = zf(y0), z1 = zf(y1);
    const q = (a, b, c, d, nn) => buf.quad(a, b, c, d, [y0, 0], [y1, 0], [y1, s], [y0, s], nn);
    q(P(x - s / 2, y0, z0 - s / 2), P(x - s / 2, y1, z1 - s / 2), P(x - s / 2, y1, z1 + s / 2), P(x - s / 2, y0, z0 + s / 2), V3(-1, 0, 0));
    q(P(x + s / 2, y0, z0 - s / 2), P(x + s / 2, y1, z1 - s / 2), P(x + s / 2, y1, z1 + s / 2), P(x + s / 2, y0, z0 + s / 2), V3(1, 0, 0));
    q(P(x - s / 2, y0, z0 + s / 2), P(x + s / 2, y0, z0 + s / 2), P(x + s / 2, y1, z1 + s / 2), P(x - s / 2, y1, z1 + s / 2), V3(0, 1, 0));
    q(P(x - s / 2, y0, z0 - s / 2), P(x + s / 2, y0, z0 - s / 2), P(x + s / 2, y1, z1 - s / 2), P(x - s / 2, y1, z1 - s / 2), V3(0, -1, 0));
  }
}

/* ───────── guards at open edges of second-floor balconies ───────── */
export function buildGuards(C, Qy) {
  const { model, M, G, Q, addMesh } = C;
  const steel = new Buf(); let lf = 0;
  // infill between the bottom rail and the cap: horizontal black steel bars <=4" apart with posts <=5' o.c. (balcony and
  // L2 open-to-below: rear elevation, Section C), or vertical pickets (Patio 2 wrought-iron rail)
  const infill = (at, u, t0, t1, b, horiz) => {
    if (!horiz) { for (let t = t0 + 0.05; t <= t1 - 0.04; t += 0.36) box(steel, ...at(t), u, 0.055, 0.055, b + 0.33, b + 3.42); return; }
    const [cx, cy] = at((t0 + t1) / 2);
    for (let h = 0.62; h < 3.38; h += 0.32) box(steel, cx, cy, u, t1 - t0, 0.04, b + h - 0.025, b + h + 0.025);
    const nP = Math.ceil((t1 - t0) / 5);
    for (let k = 1; k < nP; k++) box(steel, ...at(t0 + (k / nP) * (t1 - t0)), u, 0.1, 0.1, b + 0.33, b + 3.42);
  };
  for (const r of model.rooms) {
    if (r.lvl !== 2 || !/balcony|deck|terrace/i.test(r.name || "")) continue;
    const poly = r.poly;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x0, y0] = poly[j], [x1, y1] = poly[i], L = Math.hypot(x1 - x0, y1 - y0); if (L < 0.5) continue;
      const u = [(x1 - x0) / L, (y1 - y0) / L];
      let nI = [-u[1], u[0]]; const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      if (!inPoly(mx + nI[0] * 0.5, my + nI[1] * 0.5, poly)) nI = [-nI[0], -nI[1]]; // inward normal
      const N = Math.max(1, Math.ceil(L / 0.5));
      let run = null;
      const flush = (t1) => {
        if (run == null) return; const t0 = run, len = t1 - t0; run = null; if (len < 0.4) return;
        const tm = (t0 + t1) / 2, at = (t) => [x0 + u[0] * t + nI[0] * 0.15, y0 + u[1] * t + nI[1] * 0.15], [cx, cy] = at(tm), b = C.ffl2At(cx, cy);
        box(steel, cx, cy, u, len, 0.16, b + 3.42, b + 3.55); // cap rail, 42"
        box(steel, cx, cy, u, len, 0.08, b + 0.25, b + 0.33); // bottom rail
        infill(at, u, t0, t1, b, true);
        for (const t of [t0 + 0.08, t1 - 0.08]) box(steel, ...at(t), u, 0.17, 0.17, b, b + 3.55);
        lf += len;
      };
      for (let k = 0; k < N; k++) {
        const t0 = (k / N) * L, tm = ((k + 0.5) / N) * L, x = x0 + u[0] * tm, y = y0 + u[1] * tm;
        const open = Qy.wallClear(x - nI[0] * 0.1, y - nI[1] * 0.1, 2) > 0.55 && !model.openings.some((o) => o.lvl === 2 && Math.hypot(o.c[0] - x, o.c[1] - y) < o.w / 2 + 0.3);
        if (open) { if (run == null) run = t0; } else flush(t0);
      }
      flush(L);
    }
  }
  // Patio 2 east edge: 42" wrought-iron rail (sheet 3); L2 open-to-below over the stair hall: 42" guard on its open edges
  const runs = [
    { lvl: 1, a: [53.0, -22.25], b: [53.0, -11.0], z: 0, nI: [-1, 0], label: "42\" wrought-iron rail · Patio 2 east edge (sheet 3)" },
    { lvl: 2, a: [-19.2, 4.2], b: [-19.2, 21.4], nI: [1, 0] }, // 42" H. rail, east edge of the open-to-below (sheet 4)
    { lvl: 2, a: [-25.2, 4.2], b: [-19.2, 4.2], nI: [0, -1] }, // north edge of the open-to-below (hall side)
  ];
  for (const g of runs) {
    const L = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]), u = [(g.b[0] - g.a[0]) / L, (g.b[1] - g.a[1]) / L], N = Math.ceil(L / 0.5);
    let r0 = null;
    const go = (t0, t1) => {
      if (t1 - t0 < 0.5) return;
      const at = (t) => [g.a[0] + u[0] * t + g.nI[0] * 0.12, g.a[1] + u[1] * t + g.nI[1] * 0.12], tm = (t0 + t1) / 2, [cx, cy] = at(tm), b = g.z != null ? g.z : C.ffl2At(cx, cy);
      box(steel, cx, cy, u, t1 - t0, 0.14, b + 3.42, b + 3.55); box(steel, cx, cy, u, t1 - t0, 0.08, b + 0.25, b + 0.33);
      infill(at, u, t0, t1, b, g.lvl === 2);
      for (const t of [t0 + 0.08, t1 - 0.08]) box(steel, ...at(t), u, 0.17, 0.17, b, b + 3.55);
      lf += t1 - t0;
    };
    for (let k = 0; k < N; k++) {
      const t0 = (k / N) * L, tm = ((k + 0.5) / N) * L, x = g.a[0] + u[0] * tm, y = g.a[1] + u[1] * tm;
      const open = Qy.wallClear(x, y, g.lvl) > 0.45;
      if (open) { if (r0 == null) r0 = t0; } else if (r0 != null) { go(r0, t0); r0 = null; }
    }
    if (r0 != null) go(r0, L);
  }
  addMesh(G.exterior, steel.geo(), M.frame, "Guard · 42\" black steel rail, horizontal bars ≤4\" apart (balcony, L2 open-to-below) / wrought-iron pickets (Patio 2)");
  Q.guardLF = Math.round(lf);
}

/* ───────── closets: shelf-and-rod per the closet callouts (W.I.C. 1R1S / 2R2S on the long wall, linen & storage 5 shelves) ───────── */
export function buildClosets(C, Qy) {
  const { model, M, G, Q, addMesh } = C;
  const sh = new Buf(), rod = new Buf(); let lf = 0;
  const hasSystem = (r) => (model.casework || []).some((c) => c.t === "closet" && c.lvl === r.lvl && r.poly.some(() => inPoly((c.r[0] + c.r[2]) / 2, (c.r[1] + c.r[3]) / 2, r.poly)));
  for (const r of model.rooms) {
    const nm = r.name || "";
    const wic = /w\.?\s*i\.?\s*c|closet|\bcl\b/i.test(nm), linen = /linen|stor|sotr/i.test(nm);
    if ((!wic && !linen) || WOOD_STOR.test(nm)) continue;
    if (hasSystem(r)) continue;
    const poly = r.poly, cx0 = poly.reduce((q, p) => q + p[0], 0) / poly.length, cy0 = poly.reduce((q, p) => q + p[1], 0) / poly.length;
    // simplify the polygon to its long straight edges
    const edges = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [x0, y0] = poly[j], [x1, y1] = poly[i], L = Math.hypot(x1 - x0, y1 - y0); if (L > 1.8) edges.push([x0, y0, x1, y1, L]); }
    edges.sort((p, q) => q[4] - p[4]);
    edges.forEach(([x0, y0, x1, y1, L], ei) => {
      const u = [(x1 - x0) / L, (y1 - y0) / L]; let n = [-u[1], u[0]];
      if (!inPoly((x0 + x1) / 2 + n[0] * 0.5, (y0 + y1) / 2 + n[1] * 0.5, poly)) n = [-n[0], -n[1]];
      const dep = linen ? 1.33 : 1.0;
      // room in front: skip an edge whose opposite wall is too close for a 2' deep shelf + 2' aisle (unless linen)
      const b = r.lvl === 1 ? 0 : C.ffl2At(cx0, cy0);
      const N = Math.ceil(L / 0.4); let r0 = null;
      const go = (t0, t1) => {
        t0 += 0.05; t1 -= 0.05; if (t1 - t0 < 1.2) return;
        const tm = (t0 + t1) / 2, len = t1 - t0, px = x0 + u[0] * tm + n[0] * (dep / 2 + 0.02), py = y0 + u[1] * tm + n[1] * (dep / 2 + 0.02);
        const rx = x0 + u[0] * tm + n[0] * 0.95, ry = y0 + u[1] * tm + n[1] * 0.95;
        // shelf-and-rod brackets (ends + ≤3' o.c.): a hanger from the shelf down round the rod and an arm back to the wall,
        // so the rod is carried, not floating under the shelf
        const brackets = (zr) => { const nb = Math.max(2, Math.ceil(len / 3) + 1); for (let k = 0; k < nb; k++) { const t = t0 + 0.12 + (len - 0.24) * k / (nb - 1), bx = x0 + u[0] * t, by = y0 + u[1] * t;
          box(rod, bx + n[0] * 0.62, by + n[1] * 0.62, u, 0.03, 0.04, b + zr - 0.06, b + zr + 0.25); box(rod, bx + n[0] * 0.33, by + n[1] * 0.33, u, 0.03, 0.62, b + zr + 0.21, b + zr + 0.25); } };
        if (linen) for (let k = 0; k < 5; k++) box(sh, px, py, u, len, dep, b + 1.5 + k * 1.3, b + 1.56 + k * 1.3);
        else if (ei === 0 && L > 4) { // 2 rods / 2 shelves
          for (const zr of [3.45, 6.9]) { brackets(zr); box(sh, x0 + u[0] * tm + n[0] * 0.62, y0 + u[1] * tm + n[1] * 0.62, u, len, 1.2, b + zr + 0.25, b + zr + 0.31); box(rod, x0 + u[0] * tm + n[0] * 0.62, y0 + u[1] * tm + n[1] * 0.62, u, len, 0.09, b + zr - 0.05, b + zr + 0.04); }
        } else { // 1 rod / 1 shelf
          brackets(5.5); box(sh, x0 + u[0] * tm + n[0] * 0.62, y0 + u[1] * tm + n[1] * 0.62, u, len, 1.2, b + 5.75, b + 5.81); box(rod, x0 + u[0] * tm + n[0] * 0.62, y0 + u[1] * tm + n[1] * 0.62, u, len, 0.09, b + 5.45, b + 5.54);
          void rx; void ry;
        }
        lf += len;
      };
      for (let k = 0; k < N; k++) {
        const t0 = (k / N) * L, tm = ((k + 0.5) / N) * L, x = x0 + u[0] * tm + n[0] * 0.3, y = y0 + u[1] * tm + n[1] * 0.3;
        const door = model.openings.some((o) => o.lvl === r.lvl && Math.abs((x - o.c[0]) * o.u[0] + (y - o.c[1]) * o.u[1]) < o.w / 2 + 0.35 && Math.abs(-(x - o.c[0]) * o.u[1] + (y - o.c[1]) * o.u[0]) < 1.0);
        const ok = !door && inPoly(x + n[0] * 1.6, y + n[1] * 1.6, poly);
        if (ok) { if (r0 == null) r0 = t0; } else if (r0 != null) { go(r0, t0); r0 = null; }
      }
      if (r0 != null) go(r0, L);
    });
  }
  addMesh(G.fixtures, sh.geo(), M.trim, "Closet shelving · 1R1S / 2R2S / 5 shelves per closet callouts (sheets 3–4)", { cast: false });
  addMesh(G.fixtures, rod.geo(), M.chrome, "Closet rod", { cast: false });
  Q.closetShelfLF = Math.round(lf);
}
