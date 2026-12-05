// Furney twin — Intelligence: precision BOM, material optimization, QC / conflict checks, plan-specific
// recommendations and saved design versions. Everything here is computed from the same model the 3D view draws.
// Reliability levels:  Verified = read from the plan set · Calculated = measured on the model ·
// Provisional = designed by us where the set is silent (code-based) · Unresolved = needs a document we don't have.
import { inPoly } from "./house.js?v=28";
import { NORTH_DEG } from "./sun.js?v=28";

export const REL = {
  V: ["Verified", "#2BD98A", "Read directly from the MSA plan set (schedules, symbols, dimensions)."],
  C: ["Calculated", "#19C3E6", "Measured on the 3D model built from the plan set."],
  P: ["Provisional", "#FFB020", "Designed by us to code where the plan set is silent (no MEP / structural sheets)."],
  U: ["Unresolved", "#FF4D6A", "Needs a document that is not in the set (engineering, product selections, bids)."],
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n0 = (v) => Math.round(v).toLocaleString("en-US");
export const ftin = (f) => { const t = Math.round(f * 12 * 8) / 8; const ft = Math.floor(t / 12); const i = t - ft * 12; return `${ft}'-${(+i.toFixed(3)).toString().replace(/\.(\d+)$/, (m) => ({ ".125": "⅛", ".25": "¼", ".375": "⅜", ".5": "½", ".625": "⅝", ".75": "¾", ".875": "⅞" })[m] || m)}"`; };
const rel = (k) => `<span class="rel" style="--rc:${REL[k][1]}" title="${esc(REL[k][2])}">${REL[k][0]}</span>`;
const usd = (v) => "$" + n0(v);

/* ───────── geometry helpers ───────── */
const centroid = (poly) => { let x = 0, y = 0; for (const p of poly) { x += p[0]; y += p[1]; } return [x / poly.length, y / poly.length]; };

/* ───────── 1D cutting stock (first-fit decreasing, kerf ⅛") ───────── */
export function ffd(pieces, stock, kerf = 1 / 96) {
  const bins = []; // {len, rem}
  for (const p of [...pieces].sort((a, b) => b - a)) {
    let best = null;
    for (const b of bins) if (b.rem >= p + kerf && (!best || b.rem < best.rem)) best = b;
    if (best) { best.rem -= p + kerf; best.cuts.push(p); continue; }
    const L = stock.find((s) => s >= p) ?? stock[stock.length - 1];
    bins.push({ len: L, rem: L - p - kerf, cuts: [p] });
  }
  return bins;
}
export const PRECUT = [92.625 / 12, 104.625 / 12, 116.625 / 12];
const EVEN = (max) => Array.from({ length: (max - 8) / 2 + 1 }, (_, i) => 8 + 2 * i);

export function optimize(Q, m) {
  const out = {};
  // studs: naive = each stud bought on the next even foot; optimized = precuts where they fit, everything else FFD on 8–20' stock
  for (const dim of [6, 4]) {
    const L = (Q.cut?.studs || []).filter((s) => s[1] === dim).map((s) => s[0]).filter((l) => l > 0.2);
    const naive = L.map((l) => PRECUT.find((s) => s >= l && s - l < 0.12) ?? Math.max(8, Math.ceil(l / 2) * 2)); // precuts where they fit, else next even length
    const pre = [], rest = [];
    for (const l of L) { const p = PRECUT.find((s) => s >= l && s - l < 0.12); p ? pre.push(p) : rest.push(l); }
    const bins = ffd(rest, EVEN(20));
    const bfLF = (lf) => (lf * 2 * dim) / 12;
    const nLF = naive.reduce((a, b) => a + b, 0), oLF = pre.reduce((a, b) => a + b, 0) + bins.reduce((a, b) => a + b.len, 0), need = L.reduce((a, b) => a + b, 0);
    out["studs" + dim] = { label: `2x${dim} studs, cripples, kings & jacks`, pieces: L.length, need, naive: { n: naive.length, lf: nLF, bf: bfLF(nLF) }, opt: { n: pre.length + bins.length, lf: oLF, bf: bfLF(oLF), precut: pre.length, stock: tally(bins.map((b) => b.len)) }, bins, kerf: 1 / 96 };
  }
  // plates: 3 per wall run (bottom + double top), 16' stock, FFD with 6" lap allowance
  {
    const runs = m.walls.flatMap((w) => [w.r[4], w.r[4], w.r[4]].map((l) => [l, w.ext ? 6 : 4]));
    for (const dim of [6, 4]) {
      const P = runs.filter((r) => r[1] === dim).flatMap(([l]) => { const a = []; let x = l; while (x > 16) { a.push(16); x -= 15.5; } a.push(x); return a; });
      const naive = P.reduce((a, l) => a + Math.ceil(l / 2) * 2, 0);
      const bins = ffd(P, [16]);
      out["plate" + dim] = { label: `2x${dim} plates (bottom + double top)`, pieces: P.length, need: P.reduce((a, b) => a + b, 0), naive: { n: P.length, lf: naive, bf: (naive * 2 * dim) / 12 }, opt: { n: bins.length, lf: bins.length * 16, bf: (bins.length * 16 * 2 * dim) / 12, stock: { 16: bins.length } }, bins, kerf: 1 / 96 };
    }
  }
  // rafters (2x10 assumed, Provisional) & I-joists (sold 2' increments to 48')
  for (const [key, lens, dim, stock, label] of [["rafters", Q.cut?.rafters || [], 10, EVEN(24), "2x10 rafters (size provisional)"], ["joists", Q.cut?.joists || [], 0, EVEN(48), "11⅞\" I-joists"]]) {
    const naive = lens.reduce((a, l) => a + Math.max(8, Math.ceil(l / 2) * 2), 0);
    const bins = ffd(lens, stock);
    const lf = bins.reduce((a, b) => a + b.len, 0);
    out[key] = { label, pieces: lens.length, need: lens.reduce((a, b) => a + b, 0), naive: { n: lens.length, lf: naive, bf: dim ? (naive * 2 * dim) / 12 : 0 }, opt: { n: bins.length, lf, bf: dim ? (lf * 2 * dim) / 12 : 0, stock: tally(bins.map((b) => b.len)) }, bins, kerf: 1 / 96 };
  }
  // drywall: every wall face (interior both sides, exterior inside face), wall height from the model
  {
    const faces = m.walls.flatMap((w) => (w.ext ? [[w.r[4], w.h]] : [[w.r[4], w.h], [w.r[4], w.h]])).filter((f) => f[0] > 0.4);
    const area = faces.reduce((a, [l, h]) => a + l * h, 0);
    const naiveN = Math.ceil((area * 1.15) / 32); // conventional takeoff: wall SF + 15% waste, all 4x8
    // optimized: horizontal hang, 54" board on 9'/10'-tall-ish walls (2 rows), 48" otherwise; 8/10/12' lengths, FFD across all rows
    const rows4 = [], rows54 = [];
    for (const [l, h] of faces) {
      const use54 = Math.abs(h - 9) < 0.35 || (h > 8.6 && h <= 9.05);
      const nr = use54 ? Math.ceil(h / 4.5) : Math.ceil(h / 4);
      for (let i = 0; i < nr; i++) { let x = l; while (x > 12) { (use54 ? rows54 : rows4).push(12); x -= 12; } (use54 ? rows54 : rows4).push(x); }
    }
    const b4 = ffd(rows4.filter((x) => x > 0.05), [8, 10, 12], 0), b54 = ffd(rows54.filter((x) => x > 0.05), [8, 10, 12], 0);
    const sheetSF = (bins, w) => bins.reduce((a, b) => a + b.len * w, 0);
    const oSF = sheetSF(b4, 4) + sheetSF(b54, 4.5);
    const ceil = Q.ceilingSF || 0;
    out.drywall = { label: "Gypsum board · walls (ceilings listed separately)", need: area, ceilingSF: ceil, naive: { n: naiveN, sf: naiveN * 32 }, opt: { n: b4.length + b54.length, sf: oSF, stock: { ...tally(b4.map((b) => `4x${b.len}`)), ...tally(b54.map((b) => `54"x${b.len}`)) } }, ceilSheets: Math.ceil((ceil * 1.08) / 48), bins4: b4, bins54: b54, kerf: 0 };
  }
  return out;
}
const tally = (arr) => arr.reduce((o, k) => ((o[k] = (o[k] || 0) + 1), o), {});

/* ───────── wire routing estimate (Provisional) ───────── */
const CKT = { // device type → [circuit class, gauge, devices per circuit]
  can: ["Lighting 15A", "14/2 NM-B", 10], panel24: ["Lighting 15A", "14/2 NM-B", 10], accent: ["Lighting 15A", "14/2 NM-B", 10], sconce: ["Lighting 15A", "14/2 NM-B", 10], pendant: ["Lighting 15A", "14/2 NM-B", 10], chandelier: ["Lighting 15A", "14/2 NM-B", 10], linear: ["Lighting 15A", "14/2 NM-B", 10], ucl: ["Lighting 15A", "14/2 NM-B", 10], toekick: ["Lighting 15A", "14/2 NM-B", 10], flush: ["Lighting 15A", "14/2 NM-B", 10], fan: ["Lighting 15A", "14/3 NM-B", 6], exhaust: ["Lighting 15A", "14/2 NM-B", 6], ext_light: ["Exterior lighting 15A", "14/2 NM-B", 8], flood: ["Exterior lighting 15A", "14/2 NM-B", 8],
  rec: ["Receptacles 20A", "12/2 NM-B", 8], rec_usb: ["Receptacles 20A", "12/2 NM-B", 8], rec_high: ["Receptacles 20A", "12/2 NM-B", 8], rec_floor: ["Receptacles 20A", "12/2 NM-B", 6], rec_drawer: ["Receptacles 20A", "12/2 NM-B", 6], rec_ct: ["Kitchen / bath 20A (GFCI)", "12/2 NM-B", 4], rec_gfi: ["Kitchen / bath 20A (GFCI)", "12/2 NM-B", 4], rec_wp: ["Exterior receptacles 20A (GFCI)", "12/2 UF-B", 6],
  rec_appl: ["Dedicated appliance 20A", "12/2 NM-B", 1], rec_220: ["240V appliance (dryer/range)", "10/3 NM-B · 6/3 at range", 1], rec_ev: ["EV plug (rating not on plans)", "size per charger · NEC 625", 1], heater: ["Heater (per product)", "size per nameplate", 1],
  smoke: ["Smoke / CO interconnect", "14/3 NM-B", 12], smoke_co: ["Smoke / CO interconnect", "14/3 NM-B", 12],
  tv_data: ["Low voltage (Cat6A + RG6)", "Cat6A + RG6", 1], av_box: ["Low voltage (Cat6A + RG6)", "Cat6A + RG6", 1], pb: ["Low voltage (Cat6A + RG6)", "18/2 bell", 1],
};
export function wiring(m) {
  // The plan set does not locate the service panel. Assumed (Provisional): main panel in the Utility room,
  // a second-floor sub-panel at the landing, and a sub-panel in the detached garage.
  const ctr = (name, lvl) => { const r = m.rooms.find((q) => q.name === name && q.lvl === lvl); return r ? centroid(r.poly) : null; };
  const gDev = (m.electrical[2]?.devices || []);
  const gC = gDev.length ? [gDev.reduce((a, d) => a + d.x, 0) / gDev.length, gDev.reduce((a, d) => a + d.y, 0) / gDev.length] : [-130, 45];
  const P = { main: { name: "Main panel · Utility (assumed)", lvl: 1, xy: ctr("Utility", 1) || [0, 30] }, l2: { name: "Sub-panel · L2 landing (assumed)", lvl: 2, xy: ctr("Landing / Hall", 2) || [-10, 15] }, gar: { name: "Sub-panel · detached garage (assumed)", lvl: 1, xy: gC } };
  const all = m.electrical.flatMap((e, i) => e.devices.map((d) => ({ ...d, lvl: e.lvl, pan: i === 2 ? "gar" : e.lvl === 2 ? "l2" : "main" })));
  const home = (d) => { const p = P[d.pan]; return Math.abs(p.xy[0] - d.x) + Math.abs(p.xy[1] - d.y) + 10; }; // + drop / rise into the panel
  const groups = new Map();
  for (const d of all) { const c = CKT[d.t]; if (!c) continue; const k = c[0] + "|" + c[1]; (groups.get(k) || groups.set(k, { cls: c[0], gauge: c[1], per: c[2], devs: [] }).get(k)).devs.push(d); }
  const rows = [], byPan = { main: {}, l2: {}, gar: {} };
  for (const g of groups.values()) {
    let lf = 0, circuits = 0;
    for (const pan of ["main", "l2", "gar"]) {
      const left = g.devs.filter((d) => d.pan === pan);
      while (left.length) {
        left.sort((a, b) => home(b) - home(a));
        let cur = left.shift(); const chain = [cur];
        while (chain.length < g.per && left.length) {
          let bi = 0, bd = 1e9; left.forEach((d, i) => { const dd = Math.abs(d.x - cur.x) + Math.abs(d.y - cur.y); if (dd < bd) { bd = dd; bi = i; } });
          if (bd > 45) break; // don't stretch a circuit across the house
          lf += bd + (/^rec|tv|av/.test(cur.t) ? 4 : 2); cur = left.splice(bi, 1)[0]; chain.push(cur);
        }
        lf += home(chain[chain.length - 1]) + 4; circuits++; byPan[pan][g.cls] = (byPan[pan][g.cls] || 0) + 1;
      }
    }
    rows.push({ ...g, n: g.devs.length, circuits, lf: Math.round(lf * 1.1) }); // +10% for bends, boxes, makeup
  }
  rows.sort((a, b) => b.lf - a.lf);
  const feeder = (p) => Math.round((Math.abs(p.xy[0] - P.main.xy[0]) + Math.abs(p.xy[1] - P.main.xy[1]) + (p.lvl === 2 ? 14 : 0) + 15) * 1.1);
  const feeders = [{ cls: "Feeder · main → L2 sub-panel", gauge: "size by load calc", lf: feeder(P.l2) }, { cls: "Feeder · main → garage sub-panel (underground)", gauge: "size by load calc", lf: feeder(P.gar) }];
  return { rows, feeders, panels: Object.values(P).map((p) => p.name), panelInfo: Object.entries(P).map(([k, p]) => ({ id: k, name: p.name, lvl: p.lvl, xy: p.xy, circuits: byPan[k] })) };
}

/* ───────── QC: every item below was checked by eye against the MSA plan set (sheet cited) ─────────
   Only the stud/opening check is computed live; device-in-room tests on the model's room outlines were dropped
   because rooms are split into several outlines (closets, alcoves) and gave false results. */
const roomPt = (m, name, lvl) => { const r = m.rooms.find((q) => q.name === name && (!lvl || q.lvl === lvl)); return r ? [...centroid(r.poly), r.lvl] : null; };
export function qc(m, H) {
  const out = [];
  const add = (sev, area, title, detail, ev, relK, where = null) => out.push({ sev, area, title, detail, ev, rel: relK, where });
  // life safety
  add("ok", "Egress · IRC R310 (cover note 4)", "Primary Bedroom: exterior door panels", "Storefronts SF01 (12'-0\" × 8'-0\") and SF02 (6'-0\" × 8'-0\") include exterior door panels; an exterior door satisfies R310.1.", "Sheet 3", "V", roomPt(m, "Primary Bedroom"));
  add("ok", "Egress · IRC R310", "Bedroom #2: 3'-0\" × 7'-0\" casement", "CSMT/DL, 8'-0\" head height → 12\" sill (≤ 44\").", "Sheet 3", "V", roomPt(m, "Bedroom #2"));
  add("ok", "Egress · IRC R310", "Bedroom #3: 2 – 2'-6\" × 6'-0\" casements", "CSMT/DL mulled, 9'-0\" head height → 36\" sill.", "Sheet 4", "V", roomPt(m, "Bedroom #3"));
  add("ok", "Egress · IRC R310", "Bedroom #4: 2 – 3'-0\" × 6'-0\" casements", "CSMT/DL, 8'-0\" head height → 24\" sill.", "Sheet 4", "V", roomPt(m, "Bedroom #4"));
  add("ok", "Egress · IRC R310", "Bedroom #5: 2 – 3'-0\" × 7'-0\" casements", "CSMT/DL mulled, 9'-0\" head height → 24\" sill.", "Sheet 4", "V", roomPt(m, "Bedroom #5"));
  add("review", "Egress · IRC R310", "Net clear opening depends on the casement product", "Cover note 4 requires 5.7 SF net clear, 24\" clear height, 20\" clear width. The unit sizes allow it; confirm on the window submittal (sash and hinge type reduce the clear opening).", "Sheet 1 note 4", "U");
  add("ok", "Fall protection · IRC R312.2", "Second-floor bedroom sills are at or above 24\"", "Bedrooms #4 and #5 sit exactly at 24\" (the minimum where no window opening control device is used); keep finished sills ≥ 24\" or add opening-control devices.", "Sheet 4", "V");
  add("ok", "Smoke alarms · IRC R314.3 (cover note 11)", "Every sleeping room has a smoke detector", "110V SD in the Primary Bedroom, Bedrooms #2–#5 and the Study; 110V SD/CMD in the halls outside the sleeping areas on both floors. 6 SD + 6 SD/CMD drawn.", "Sheets 9–10", "V");
  add("ok", "CO alarms · IRC R315", "Smoke/CO combination alarms outside sleeping areas", "Required here: fuel-burning appliances (tankless gas water heater, DV fireplaces, 48\" range). SD/CMD units are drawn on both floors.", "Sheets 3, 9–10", "V");
  add("ok", "Stairs · IRC R311.7 / R302.7", "Main stair geometry", "20 risers @ 7.50\" (max 7¾\"), treads 10\" (min 10\"), handrail 34\" (34–38\"), guard 42\" (min 36\"), 1-hr gypsum under the stair (cover note 6).", "Sheet 10 section", "V");
  add("ok", "Ventilation · IRC R303.3", "Exhaust fan in every bathroom", "EXH. drawn in the Primary Bath (2), Baths 2–6, Powders 1–2 and the Utility: 10 fans.", "Sheets 9–10", "V");
  // electrical (NEC edition is set by the AHJ; Texas TDLR adopted NEC 2023)
  add("review", "GFCI · NEC 2023 210.8(A)(6), 210.8(D)", "Kitchen appliance receptacles are not marked GFI", "Countertop and island receptacles are GFI / CT-GFI. The dishwasher and 48\" refrigerator receptacles, the disposal (push-button P.B. at the sink) and the 220V range receptacle carry no GFI mark; NEC 2023 extends GFCI to all kitchen receptacles up to 250 V and to dishwasher outlets. Usually solved with GFCI breakers — confirm the edition the AHJ enforces.", "Sheet 9", "V", roomPt(m, "Kitchen"));
  add("review", "GFCI · NEC 2023 210.8(A)(10)", "Utility: washer and 220V dryer receptacles not marked GFI", "All counter receptacles in the Utility are GFI. NEC 2023 covers 125–250 V receptacles in laundry areas.", "Sheet 9", "V", roomPt(m, "Utility"));
  add("review", "GFCI · NEC 2023 210.8(A)(10)", "Primary W.I.C. wash/dry: washer and 220V dryer receptacles not marked GFI", "Same requirement as the Utility.", "Sheet 9", "V", roomPt(m, "Primary W.I.C."));
  add("review", "GFCI · NEC 2023 210.8(A)(7)", "Game room: standard duplex about 2½ ft from the bar sink", "On the wall beside the door panel at the end of the bar; receptacles within 6 ft of a sink need GFCI. The bar receptacles themselves are GFI.", "Sheet 9", "V", roomPt(m, "Game Room + Golf Sim"));
  add("review", "Receptacles · NEC 210.52(A)", "Den: 2 receptacles drawn, none on the fireplace wall", "Check wall-space spacing (no point along a wall more than 6 ft from a receptacle) once furniture and the TV location are set.", "Sheet 9", "V", roomPt(m, "Den"));
  // framing: live geometric check on the model
  {
    const S = H?.Q?.cut?.studs || [], f2 = H?.FFL2 ?? 12;
    let hit = 0; const bad = [];
    for (const o of m.openings) {
      if (!o.u || o.kind === "open" || o.kind === "cased") continue;
      for (const s of S) {
        const dx = s[2] - o.c[0], dy = s[3] - o.c[1], al = dx * o.u[0] + dy * o.u[1], pe = -dx * o.u[1] + dy * o.u[0];
        if (Math.abs(pe) > 0.45 || Math.abs(al) > o.w / 2 - 0.25) continue;
        const base = o.lvl === 1 ? 0 : s[4] - 0.13 > f2 - 0.3 && s[4] - 0.13 < f2 + 1.3 ? s[4] - 0.13 : null; // L2 is split-level
        if (base == null || (o.lvl === 1 && s[4] > 1)) continue;
        const lo = base + Math.max(o.sill ?? 0, 0) + 0.3, hi = base + (o.head ?? 7) - 0.3;
        if (s[4] < hi && s[5] > lo) { hit++; if (bad.length < 4) bad.push(o); break; }
      }
    }
    add(hit ? "conflict" : "ok", "Framing · model check", hit ? `${hit} opening(s) with a stud inside the rough opening` : "No studs inside any rough opening", `${S.length.toLocaleString()} framing members on the model checked against ${m.openings.length} openings (sill → head, full width).`, "Model", "C", hit ? [bad[0].c[0], bad[0].c[1], bad[0].lvl] : null);
  }
  add("review", "Framing · IRC R602.7 / R703.8.3", "Header and lintel sizes are not drawn", "Sheet 11 detail 25 sends header sizing to IRC Tables R602.7(1)–(3) and steel lintels at masonry to R703.8.3 (cover note 5); spans beyond the tables need an engineered letter.", "Sheet 11", "U");
  // documents the set says come from others
  add("review", "Documents", "Engineering by others", "Cover note 22: civil, geotechnical, structural, mechanical, electrical and plumbing design are provided by others. Wire, pipe and duct sizes in this model are designed rough-ins, not engineering.", "Sheet 1 note 22", "V");
  add("review", "Documents", "Window products not specified", "The window schedule gives style, size and count (8 casements, the rest fixed glass). U-factor / SHGC (IECC Table R402.1.2) and manufacturer are not given.", "Sheet 1", "U");
  add("review", "Documents", "Insulation R-values by reference only", "Walls: glass fiber batts \"RE: IECC Table R402.1.3\". Attic is vented (cover note 7). No R-values are written on the set.", "Sheet 10, sheet 1 note 7", "U");
  add("review", "Documents", "Safe room construction not specified", "Sheet 3 shows the Safe Rm. with hatched walls and a SAFE DR, but no wall, ceiling, door or anchorage specification.", "Sheet 3", "U", roomPt(m, "Safe Rm."));
  add("review", "Documents", "Standby generator: area shown, unit not specified", "GENERATOR AREA (sheet 4) / GENERATOR PAD AREA (sheet 7). Size, fuel, transfer switch and panel feeders are not specified.", "Sheets 4, 7", "U");
  add("review", "Documents", "EV plugs: circuit rating not specified", "Two EV PLUG receptacles in the garage; amperage and receptacle type are not given (NEC 625).", "Sheet 7", "U");
  return out;
}

/* ───────── plan-specific recommendations (each fact checked against the set; no prices assumed) ───────── */
function azimuthOf(m, o) {
  // exterior face normal in plan coordinates (x right, y down the sheet); host wall normal points outward
  const w = o.host != null ? m.walls[o.host] : null;
  let nx = -o.u[1], ny = o.u[0];
  if (w && w.n) { nx = w.n[0]; ny = w.n[1]; }
  else { const c = m.__ctr || (m.__ctr = centroid(m.rooms.filter((r) => r.lvl === 1).flatMap((r) => r.poly))); if ((o.c[0] - c[0]) * nx + (o.c[1] - c[1]) * ny < 0) { nx = -nx; ny = -ny; } }
  const page = (Math.atan2(nx, -ny) * 180) / Math.PI; // clockwise from the top of the sheet
  return (((page - NORTH_DEG) % 360) + 360) % 360;
}
const COMPASS = (az) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(az / 45) % 8];
export function recommend(m, H) {
  const R = [];
  const add = (o) => R.push(o);
  const Q = H.Q;
  const glass = { W: 0, S: 0, E: 0, N: 0 };
  for (const o of m.openings) if (o.ext && (o.kind === "window" || o.kind === "storefront")) {
    const az = azimuthOf(m, o), sf = o.w * Math.max(0, (o.head ?? 8) - (o.sill ?? 0));
    if (az >= 225 && az < 315) glass.W += sf; else if (az >= 135 && az < 225) glass.S += sf; else if (az >= 45 && az < 135) glass.E += sf; else glass.N += sf;
  }
  add({ cat: "Energy", title: "Low-SHGC glass on the west-facing rear elevation", where: `${n0(glass.W)} SF of glass faces W (az 225–315°) — mostly the rear storefronts at the pool`, why: `True north is 106° clockwise from the top of the sheets (sheet 2 bearings, landscape north arrow), so the rear of the house faces WSW and takes the afternoon sun. Specify SHGC ≤ 0.25 on these units; east ${n0(glass.E)} SF, south ${n0(glass.S)} SF, north ${n0(glass.N)} SF.`, conf: "High", approval: "Architect + owner (window submittal)", rel: "C" });
  add({ cat: "Luxury", title: "Motorized screens at the storefront door panels", where: "9 storefront walls · 107'-6\" total width (schedule) · Rear Cov'd Patios 1 & 2 (1,131 + 825 SF)", why: "About 75 ft of the 107\u00bd ft of storefront is on the rear (WSW) elevation facing the covered patios. Recessed screen housings must be built into the headers before drywall.", conf: "Medium", approval: "Owner; header pockets by architect", rel: "V" });
  const pb = m.rooms.find((r) => /Primary Bath/i.test(r.name));
  if (pb) add({ cat: "Luxury", title: "Electric radiant floor heat in the primary bath", where: `Primary Bath · TILE floor (sheet 3) · ≈${n0(pb.area)} SF on the model`, why: "Mats go down before tile on the slab and need a dedicated circuit, which is not on sheet 9.", conf: "High", approval: "Owner", rel: "V" });
  add({ cat: "Luxury", title: "Sound isolation for the media room", where: "Media Room (L2) sits over the Exercise Room and beside Bath 3, the W.I.C.s and the stair landing", why: "Insulated walls and floor, resilient channel and a solid-core door keep the theater and the gym from sharing noise.", conf: "High", approval: "Owner", rel: "C" });
  add({ cat: "Architectural", title: "Set the safe room design standard", where: "Safe Rm. (sheet 3) · hatched walls, SAFE DR", why: "If it is meant as a storm shelter, ICC 500 / FEMA P-361 sets wall, ceiling, door and anchorage requirements that need engineering; if it is security only, specify the wall and door construction.", conf: "High", approval: "Owner + structural engineer", rel: "U" });
  add({ cat: "Systems", title: "Specify the standby generator and EV circuits", where: "Generator area (sheets 4, 7) · 2 EV plugs (sheet 7)", why: "Generator size and transfer switch come from an NEC 220 load calculation; EV circuits (e.g. 48 A chargers need 60 A circuits) affect the same service sizing.", conf: "High", approval: "Owner + electrical designer", rel: "U" });
  add({ cat: "Systems", title: "TV, data and power above the Den fireplace", where: "Den · 60\" DV fireplace wall", why: "The Den perspective on sheet 2 shows a TV over the fireplace, but sheet 9 shows no TV/data outlet or receptacle on that wall (2 receptacles in the room).", conf: "High", approval: "Owner + architect", rel: "V" });
  add({ cat: "Luxury", title: "Pot filler at the 48\" range", where: "Kitchen range wall (sheet 9)", why: "No pot filler is drawn; a cold-water stub is simple while the wall is open.", conf: "Medium", approval: "Owner", rel: "V" });
  add({ cat: "Energy", title: "If ducts go in the attic, consider conditioning it", where: "Vented attic (cover note 7) · air-handler and duct locations are not on the set (A/C condensers are shown at grade, sheet 10)", why: "Ducts and air handlers in a vented Texas attic lose capacity to attic heat. If the HVAC designer puts them there, moving the insulation to the roof deck (unvented, IRC R806.5) is a common upgrade. It changes the approved design, so it needs the architect.", conf: "Medium", approval: "HVAC designer + architect + owner", rel: "P" });
  if (Q.fillCY > 5000) add({ cat: "Architectural", title: "Study the building pad fill", where: `≈${n0(Q.fillCY)} CY of fill measured on the model to bring the pads to FFE 987.5' (landscape set)`, why: "Most of the site cost driver. Grading is by others (cover note 21): ask the civil engineer to confirm the quantity and test a stepped foundation or lower motor court.", conf: "Medium", approval: "Civil engineer + architect + owner", rel: "C" });
  return R;
}

/* ───────── panel UI ───────── */
export function createIntel({ H, getState, applyOpt, priceIt, money, flyRoom }) {
  const m = H.model;
  const el = document.createElement("div");
  el.className = "intel"; el.id = "intel"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Intelligence");
  el.innerHTML = `<div class="intel-in"><header><b class="gradtxt">Intelligence</b><nav class="seg" id="intelTabs">
    <button type="button" data-t="bom" aria-pressed="true">Precision BOM</button><button type="button" data-t="opt">Optimization</button>
    <button type="button" data-t="qc">QC · conflicts</button><button type="button" data-t="rec">Recommendations</button><button type="button" data-t="ver">Versions</button></nav>
    <button type="button" class="link" id="intelClose">Close</button></header>
    <div class="legend-rel">${Object.keys(REL).map(rel).join("")}<span class="muted small">No prices are assumed in this panel. Nothing here changes the approved drawings.</span></div>
    <div class="intel-body" id="intelBody"></div></div>`;
  document.body.appendChild(el);
  const body = el.querySelector("#intelBody");
  let tab = "bom", cache = {};
  const get = (k, f) => cache[k] || (cache[k] = f());

  const table = (head, rows, cls = "") => `<table class="itab ${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td data-l="${String(head[i]).replace(/<[^>]+>/g, "")}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

  function bom() {
    const Q = H.Q, W = get("w", () => wiring(m)), O = get("o", () => optimize(Q, m));
    const E = Q.elec || {}; void E;
    const studs = (dim) => { const t = {}; for (const [l, d] of Q.cut?.studs || []) if (d === dim) { const k = l < 4 ? "cripples < 4'" : PRECUT.find((s) => s >= l && s - l < 0.12) ? `precut ${ftin(PRECUT.find((s) => s >= l && s - l < 0.12))}` : `${Math.ceil(l / 2) * 2}' cut to length`; t[k] = (t[k] || 0) + 1; } return Object.entries(t).sort().map(([k, v]) => `${v} × ${k}`).join(" · "); };
    const fx = {}; for (const f of m.plumbing.fixtures) fx[f.t] = (fx[f.t] || 0) + 1;
    const FIT = { wc: [3, "3\" closet bend + flange, ½\" stop"], lav: [5, "1½\" trap arm, 2 × ½\" stops"], tub: [6, "1½\" drain, ½\" valve stubs"], shower: [6, "2\" drain, valve + 2 body sprays stubs"], sink: [5, "1½\" trap arm, 2 × ½\" stops"], ksink: [7, "2\" drain, DW tee, 2 stops"], usink: [5, "1½\" drain, 2 stops"], dw: [2, "⅜\" supply, drain to disposal"], ice: [1, "¼\" ice-maker box"], ref: [1, "ice-maker box"], wd: [4, "washer box, 2\" standpipe"], hb: [2, "frost-free sillcock"], dogwash: [6, "2\" drain, 2 stops"], steam: [3, "steam generator supply + drain"], wh: [6, "¾\" in/out, T&P, expansion tank, gas"], range: [2, "¾\" gas stub + valve"], grill: [2, "gas stub + valve"], fp: [2, "gas key valve"], pool: [3, "fill line, auto-fill"], ws: [4, "softener loop + bypass"] };
    const fitN = Object.entries(fx).reduce((a, [t, n]) => a + (FIT[t]?.[0] || 2) * n, 0);
    const pl = Q.pipeLF || {};
    const sec = (t, rows) => `<h3>${t}</h3>` + table(["Item", "Qty", "Unit", "Spec / basis", "Reliability"], rows);
    return `<p class="muted small">Every count below is taken from the model in this view. Device and fixture counts are read from the plan symbols; routing and sizes are designed where the set is silent.</p>` +
      sec("Framing", [
        ["Exterior studs (2x6 assumed — sheet 10 says 2\"x_\" @ 16\" o.c.)", n0(O.studs6.pieces), "ea", esc(studs(6)), rel("P")],
        ["Interior studs (2x4 @ 16\" o.c.)", n0(O.studs4.pieces), "ea", esc(studs(4)), rel("C")],
        ["Plates (bottom + double top)", n0(Q.plateLF), "LF", "treated sole plate w/ sill gasket, ½\"×10\" anchor bolts @ 6'-0\" o.c. (sheet 10)", rel("C")],
        ["Headers", n0(Q.headers), "ea", `${n0((Q.cut?.headers || []).reduce((a, b) => a + b, 0))} LF · sizes per IRC Tables R602.7 (sheet 11 detail 25), not drawn`, rel("U")],
        ["Rafters @ 24\" o.c.", n0(Q.rafters), "ea", `${n0((Q.cut?.rafters || []).reduce((a, b) => a + b, 0))} LF · size and spacing not on the set: 2x10 @ 24\" assumed`, rel("P")],
        ["Floor I-joists @ 16\" o.c.", n0(Q.joists), "ea", `${n0((Q.cut?.joists || []).reduce((a, b) => a + b, 0))} LF · 11⅞\" I-joist @ 16\" assumed (floor system by structural)`, rel("P")],
        ["Wall sheathing with integral weather barrier (sheet 10)", n0(Math.ceil(((Q.stoneSF || 0) + (Q.sidingSF || 0)) * 1.08 / 32)), "4x8 sheets", `${n0((Q.stoneSF || 0) + (Q.sidingSF || 0))} SF exterior wall face + 8% waste`, rel("C")],
      ]) +
      sec("Drywall & insulation", [
        ["½\" gypsum board · walls (sheet 10)", n0(O.drywall.opt.n), "sheets", `${n0(O.drywall.need)} SF of wall face, optimized hang (see Optimization)`, rel("C")],
        ["Gypsum board · ceilings (½\" sag-resistant)", n0(O.drywall.ceilSheets), "sheets 4x12", `${n0(O.drywall.ceilingSF)} SF drywall ceilings + 8% (wood T&G ceilings excluded)`, rel("C")],
        ["Attic insulation · over ceilings, batts at vaults", n0(Q.atticSF || 0), "SF", "vented attic (cover note 7); R-value per IECC Table R402.1.3 — not written on the set", rel("C")],
        ["Wall insulation · glass fiber batts (sheet 10)", n0(Q.battSF || 0), "SF", "R-value per IECC Table R402.1.3 — not written on the set", rel("C")],
      ]) +
      `<h3>Electrical · devices <span class="muted small">(symbols on sheets 9–10)</span></h3>` +
      table(["Device", "Qty", "Reliability"], Object.entries(m.electrical.flatMap((e) => e.devices).reduce((o, d) => ((o[d.t] = (o[d.t] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1]).map(([t, n]) => [esc(t.replace(/_/g, " ")), n, rel("V")]), "compact") +
      `<h3>Electrical · wire by gauge & circuit <span class="muted small">(device chains routed on the model; the plans do not locate the panel — assumed: ${esc(W.panels.join(" · "))})</span></h3>` +
      table(["Circuit class", "Cable", "Devices", "Circuits", "Cable LF", "Reliability"], W.rows.map((r) => [esc(r.cls), esc(r.gauge), r.n, r.circuits, n0(r.lf), rel("P")]).concat(W.feeders.map((f) => [esc(f.cls), esc(f.gauge), "", "", n0(f.lf), rel("P")])).concat([["<b>Total branch circuits</b>", "", "", `<b>${W.rows.reduce((a, r) => a + r.circuits, 0)}</b>`, `<b>${n0(W.rows.reduce((a, r) => a + r.lf, 0))}</b>`, ""]])) +
      sec("Plumbing", [
        ...Object.entries(fx).sort((a, b) => b[1] - a[1]).map(([t, n]) => [esc(t), n, "ea", esc(FIT[t]?.[1] || "rough-in"), rel("V")]),
        ["PEX cold (¾\" trunk / ½\" branches)", n0(pl.cold || 0), "LF", "routed on the model", rel("P")],
        ["PEX hot (¾\" trunk / ½\" branches)", n0(pl.hot || 0), "LF", "recirculation loop recommended", rel("P")],
        ["PVC DWV (3\"/2\"/1½\")", n0(pl.dwv || 0), "LF", "under-slab + walls", rel("P")],
        ["Vents", n0(pl.vent || 0), "LF", "through roof", rel("P")],
        ["Gas (black iron / CSST)", n0(pl.gas || 0), "LF", "range, grill, fireplaces, water heater", rel("P")],
        ["Fixture rough-in fittings", n0(fitN), "ea", "per-fixture kits listed above; trunk and branch fittings are counted by the plumber from the final layout", rel("P")],
      ]) +
      sec("HVAC", [
        ["Heat pump systems", n0(Q.tons), "tons", (m.hvac.ahu || []).map((a) => `${a.id} ${a.tons}T`).join(" · "), rel("P")],
        ["Supply trunk duct", n0(Q.ductLF), "LF", "sizes by Manual D", rel("P")],
        ["Flex runouts", n0(Q.flexLF), "LF", "R-8", rel("P")],
        ["Supply registers", n0(Q.registers), "ea", "", rel("P")],
      ]);
  }

  function opt() {
    const O = get("o", () => optimize(H.Q, m));
    const rows = Object.values(O).filter((o) => o.naive.lf != null).map((o) => {
      const sv = o.naive.lf - o.opt.lf, pct = o.naive.lf ? (100 * sv) / o.naive.lf : 0;
      return [esc(o.label), n0(o.pieces), n0(o.need) + " LF", `${n0(o.naive.n)} pcs · ${n0(o.naive.lf)} LF`, `${n0(o.opt.n)} pcs · ${n0(o.opt.lf)} LF`, `<b class="${sv > 0 ? "pos" : ""}">${n0(sv)} LF (${pct.toFixed(1)}%)</b>`, o.naive.bf ? `${n0(o.naive.bf - o.opt.bf)} BF` : "—", `<span class="muted small">${esc(Object.entries(o.opt.stock).map(([k, v]) => `${v}×${isNaN(+k) ? k : ftin(+k)}`).join(" "))}</span>`];
    });
    const D = O.drywall;
    const wasteN = (D.naive.sf - D.need) / D.naive.sf * 100, wasteO = (D.opt.sf - D.need) / D.opt.sf * 100;
    return `<p class="muted small">First-fit-decreasing cutting-stock on the actual member lengths in the model (⅛" kerf). Baseline = precut studs where they fit, every other piece bought on the next even length with no offcut reuse. Savings are material quantity; multiply by your supplier's price (no prices are assumed here).</p>` +
      table(["Material", "Pieces", "Needed", "Baseline order", "Optimized order", "Saved", "Board feet saved", "Optimized stock mix"], rows) +
      `<h3>Drywall · walls</h3>` + table(["", "Sheets", "Board SF", "Waste vs. wall face"], [
        ["Baseline · conventional takeoff, wall SF + 15% waste, all 4x8", n0(D.naive.n), n0(D.naive.sf), wasteN.toFixed(1) + "%"],
        [`Optimized · horizontal, 54" board on 9' walls, 8/10/12' lengths`, n0(D.opt.n), n0(D.opt.sf), wasteO.toFixed(1) + "%"],
        ["<b>Saved</b>", `<b class="pos">${n0(D.naive.n - D.opt.n)}</b>`, `<b class="pos">${n0(D.naive.sf - D.opt.sf)}</b>`, ""],
      ]) + `<p class="muted small">Stock mix: ${esc(Object.entries(D.opt.stock).map(([k, v]) => `${v} × ${k}`).join(" · "))}. Openings are not deducted (both cases), so true waste is a few points higher. Fewer butt joints also means less finishing labor.</p>`;
  }

  function qcv() {
    const L = get("q", () => qc(m, H));
    const c = { conflict: 0, review: 0, ok: 0 }; L.forEach((x) => c[x.sev]++);
    const icon = { conflict: "●", review: "▲", ok: "✓" };
    return `<div class="kpis"><span class="k bad">${c.conflict} conflicts</span><span class="k warn">${c.review} to review</span><span class="k good">${c.ok} passing</span></div>` +
      `<p class="muted small">Each item was checked by eye against the MSA plan set (IRC 2021 per sheet 1; NEC 2023 as adopted in Texas — confirm the edition with the AHJ). The framing item is a live check on the model. Nothing here changes the drawings.</p>` +
      `<ul class="qcl">${L.sort((a, b) => ["conflict", "review", "ok"].indexOf(a.sev) - ["conflict", "review", "ok"].indexOf(b.sev)).map((x, i) => `<li class="${x.sev}"><span class="ic">${icon[x.sev]}</span><div><b>${esc(x.title)}</b> <span class="muted small">${esc(x.area)}</span> ${rel(x.rel)}<div class="small">${esc(x.detail)}</div><div class="muted small">Evidence: ${esc(x.ev)}</div></div>${x.where ? `<button type="button" class="link" data-fly="${i}">Show</button>` : ""}</li>`).join("")}</ul>`;
  }

  function recv() {
    const L = get("r", () => recommend(m, H));
    return `<p class="muted small">Generated from this plan's rooms, openings, devices and site, with each fact checked against the sheets. No prices are shown: each item needs a quote. Nothing changes the drawings until the listed people approve it.</p>` +
      table(["Category", "Recommendation", "Location / evidence", "Why", "Confidence", "Approval", "Reliability"], L.map((r) => [esc(r.cat), `<b>${esc(r.title)}</b>`, esc(r.where), `<span class="small">${esc(r.why)}</span>`, esc(r.conf), esc(r.approval), rel(r.rel)]), "rec");
  }

  const KEY = "furney.versions.v1";
  let mem = [];
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return mem; } };
  const save = (v) => { mem = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sandboxed: keep in memory */ } };
  function snap(name) {
    const st = getState(); const R = priceIt(H.Q, m.meta, st.opt);
    return { name: name || `Version ${load().length + 1}`, at: new Date().toISOString(), opt: { ...st.opt }, tier: st.tier, total: R.total[st.tier], divs: Object.fromEntries(R.divs.map((d) => [d.div, d.v[st.tier]])) };
  }
  function verv() {
    const V = load(), cur = snap("Current (unsaved)");
    const a = V[+(el.dataset.va ?? -1)] || cur, b = V[+(el.dataset.vb ?? V.length - 1)] || cur;
    const divs = [...new Set([...Object.keys(a.divs), ...Object.keys(b.divs)])];
    const optTxt = (v) => `fee ${v.opt.fee}% · cont ${v.opt.cont}% · esc ${v.opt.esc}% · ${["low", "best", "high"][v.tier]}${v.opt.site ? "" : " · no site"}${v.opt.pool ? "" : " · no pool"}${v.opt.soft ? " · +soft" : ""}`;
    const sel = (id, s) => `<select id="${id}"><option value="-1">Current (unsaved)</option>${V.map((v, i) => `<option value="${i}" ${String(i) === s ? "selected" : ""}>${esc(v.name)} · ${money(v.total)}</option>`).join("")}</select>`;
    return `<div class="vrow"><input id="vName" type="text" maxlength="60" placeholder="Name this version (e.g. Owner review 1)"><button type="button" class="chip" id="vSave">Save current</button></div>
      ${V.length ? `<ul class="vlist">${V.map((v, i) => `<li><b>${esc(v.name)}</b> <span class="muted small">${new Date(v.at).toLocaleString()}</span> <span>${money(v.total)}</span> <span class="muted small">${esc(optTxt(v))}</span><button type="button" class="link" data-vapply="${i}">Apply</button><button type="button" class="link" data-vdel="${i}">Delete</button></li>`).join("")}</ul>` : `<p class="muted small">No saved versions yet. Save one, change assumptions on the Estimate panel, then compare.</p>`}
      <h3>Compare</h3><div class="vrow">A ${sel("vA", el.dataset.va ?? "-1")} B ${sel("vB", el.dataset.vb ?? String(V.length - 1))}</div>` +
      table(["Division", "A", "B", "Δ"], divs.map((d) => { const x = a.divs[d] || 0, y = b.divs[d] || 0, dd = y - x; return [esc(d), money(x), money(y), dd ? `<b class="${dd > 0 ? "neg" : "pos"}">${dd > 0 ? "+" : "−"}${money(Math.abs(dd))}</b>` : "—"]; }).concat([["<b>Total (incl. fee, contingency)</b>", `<b>${money(a.total)}</b>`, `<b>${money(b.total)}</b>`, `<b>${b.total - a.total > 0 ? "+" : "−"}${money(Math.abs(b.total - a.total))}</b>`]])) +
      `<p class="muted small">Versions are stored in this browser only. They record estimate assumptions; geometry changes need a revised plan set.</p>`;
  }

  const VIEW = { bom, opt, qc: qcv, rec: recv, ver: verv };
  function draw() {
    let html; try { html = VIEW[tab](); } catch (e) { console.error(e); html = `<p class="bad">Could not compute this view: ${esc(e.message)}</p>`; }
    body.innerHTML = html;
    el.querySelectorAll("#intelTabs button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.t === tab)));
  }
  el.querySelector("#intelTabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-t]"); if (b) { tab = b.dataset.t; draw(); } });
  el.querySelector("#intelClose").addEventListener("click", () => close());
  body.addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.fly != null) { const L = cache.q; const x = L && L[+t.dataset.fly]; if (x?.where) { close(); flyRoom(x.where); } }
    if (t.id === "vSave") { const v = load(); v.push(snap(el.querySelector("#vName").value.trim())); save(v); el.dataset.vb = String(v.length - 1); draw(); }
    if (t.dataset.vdel != null) { const v = load(); v.splice(+t.dataset.vdel, 1); save(v); delete el.dataset.va; delete el.dataset.vb; draw(); }
    if (t.dataset.vapply != null) { const v = load()[+t.dataset.vapply]; if (v) { applyOpt(v.opt, v.tier); draw(); } }
  });
  body.addEventListener("change", (e) => { if (e.target.id === "vA") { el.dataset.va = e.target.value; draw(); } if (e.target.id === "vB") { el.dataset.vb = e.target.value; draw(); } });
  el.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  function open(t) { if (t) tab = t; el.hidden = false; draw(); el.querySelector("#intelClose").focus(); }
  function close() { el.hidden = true; }
  return { open, close, el, compute: () => ({ opt: optimize(H.Q, m), wiring: wiring(m), qc: qc(m, H), rec: recommend(m, H) }) };
}
