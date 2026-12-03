// Furney twin — Intelligence: precision BOM, material optimization, QC / conflict checks, plan-specific
// recommendations and saved design versions. Everything here is computed from the same model the 3D view draws.
// Reliability levels:  Verified = read from the plan set · Calculated = measured on the model ·
// Provisional = designed by us where the set is silent (code-based) · Unresolved = needs a document we don't have.
import { inPoly } from "./house.js?v=13";

const REL = {
  V: ["Verified", "#2BD98A", "Read directly from the MSA plan set (schedules, symbols, dimensions)."],
  C: ["Calculated", "#19C3E6", "Measured on the 3D model built from the plan set."],
  P: ["Provisional", "#FFB020", "Designed by us to code where the plan set is silent (no MEP / structural sheets)."],
  U: ["Unresolved", "#FF4D6A", "Needs a document that is not in the set (engineering, product selections, bids)."],
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n0 = (v) => Math.round(v).toLocaleString("en-US");
const ftin = (f) => { const t = Math.round(f * 12 * 8) / 8; const ft = Math.floor(t / 12); const i = t - ft * 12; return `${ft}'-${(+i.toFixed(3)).toString().replace(/\.(\d+)$/, (m) => ({ ".125": "⅛", ".25": "¼", ".375": "⅜", ".5": "½", ".625": "⅝", ".75": "¾", ".875": "⅞" })[m] || m)}"`; };
const rel = (k) => `<span class="rel" style="--rc:${REL[k][1]}" title="${esc(REL[k][2])}">${REL[k][0]}</span>`;
const usd = (v) => "$" + n0(v);

/* ───────── geometry helpers ───────── */
const centroid = (poly) => { let x = 0, y = 0; for (const p of poly) { x += p[0]; y += p[1]; } return [x / poly.length, y / poly.length]; };
const roomsNamed = (m, re) => m.rooms.filter((r) => r.name && re.test(r.name));
const devIn = (m, r, types) => m.electrical.filter((e) => e.lvl === r.lvl).flatMap((e) => e.devices).filter((d) => types.includes(d.t) && inPoly(d.x, d.y, r.poly));
function opsOf(m, r) { // openings on the room's boundary: test both sides of the opening
  return m.openings.filter((o) => o.lvl === r.lvl && o.u && [1, -1].some((s) => inPoly(o.c[0] - o.u[1] * 0.9 * s, o.c[1] + o.u[0] * 0.9 * s, r.poly)));
}
const facing = (m, o) => { // compass direction the exterior face of an opening looks toward (model: -y = north, +x = east)
  const nx = -o.u[1], ny = o.u[0];
  const c = m.__ctr || (m.__ctr = centroid(m.l2footprint && m.l2footprint.length ? m.rooms.filter((r) => r.lvl === 1).flatMap((r) => r.poly) : [[0, 0]]));
  const s = (o.c[0] - c[0]) * nx + (o.c[1] - c[1]) * ny >= 0 ? 1 : -1;
  const ang = (Math.atan2(nx * s, -ny * s) * 180) / Math.PI; // 0 = north, 90 = east
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][((Math.round(ang / 45) % 8) + 8) % 8];
};

/* ───────── 1D cutting stock (first-fit decreasing, kerf ⅛") ───────── */
function ffd(pieces, stock, kerf = 1 / 96) {
  const bins = []; // {len, rem}
  for (const p of [...pieces].sort((a, b) => b - a)) {
    let best = null;
    for (const b of bins) if (b.rem >= p + kerf && (!best || b.rem < best.rem)) best = b;
    if (best) { best.rem -= p + kerf; continue; }
    const L = stock.find((s) => s >= p) ?? stock[stock.length - 1];
    bins.push({ len: L, rem: L - p - kerf });
  }
  return bins;
}
const PRECUT = [92.625 / 12, 104.625 / 12, 116.625 / 12];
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
    out["studs" + dim] = { label: `2x${dim} studs, cripples, kings & jacks`, pieces: L.length, need, naive: { n: naive.length, lf: nLF, bf: bfLF(nLF) }, opt: { n: pre.length + bins.length, lf: oLF, bf: bfLF(oLF), precut: pre.length, stock: tally(bins.map((b) => b.len)) } };
  }
  // plates: 3 per wall run (bottom + double top), 16' stock, FFD with 6" lap allowance
  {
    const runs = m.walls.flatMap((w) => [w.r[4], w.r[4], w.r[4]].map((l) => [l, w.ext ? 6 : 4]));
    for (const dim of [6, 4]) {
      const P = runs.filter((r) => r[1] === dim).flatMap(([l]) => { const a = []; let x = l; while (x > 16) { a.push(16); x -= 15.5; } a.push(x); return a; });
      const naive = P.reduce((a, l) => a + Math.ceil(l / 2) * 2, 0);
      const bins = ffd(P, [16]);
      out["plate" + dim] = { label: `2x${dim} plates (bottom + double top)`, pieces: P.length, need: P.reduce((a, b) => a + b, 0), naive: { n: P.length, lf: naive, bf: (naive * 2 * dim) / 12 }, opt: { n: bins.length, lf: bins.length * 16, bf: (bins.length * 16 * 2 * dim) / 12, stock: { 16: bins.length } } };
    }
  }
  // rafters (2x10 assumed, Provisional) & I-joists (sold 2' increments to 48')
  for (const [key, lens, dim, stock, label] of [["rafters", Q.cut?.rafters || [], 10, EVEN(24), "2x10 rafters (size provisional)"], ["joists", Q.cut?.joists || [], 0, EVEN(48), "11⅞\" I-joists"]]) {
    const naive = lens.reduce((a, l) => a + Math.max(8, Math.ceil(l / 2) * 2), 0);
    const bins = ffd(lens, stock);
    const lf = bins.reduce((a, b) => a + b.len, 0);
    out[key] = { label, pieces: lens.length, need: lens.reduce((a, b) => a + b, 0), naive: { n: lens.length, lf: naive, bf: dim ? (naive * 2 * dim) / 12 : 0 }, opt: { n: bins.length, lf, bf: dim ? (lf * 2 * dim) / 12 : 0, stock: tally(bins.map((b) => b.len)) } };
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
    out.drywall = { label: "Gypsum board · walls (ceilings listed separately)", need: area, ceilingSF: ceil, naive: { n: naiveN, sf: naiveN * 32 }, opt: { n: b4.length + b54.length, sf: oSF, stock: { ...tally(b4.map((b) => `4x${b.len}`)), ...tally(b54.map((b) => `54"x${b.len}`)) } }, ceilSheets: Math.ceil((ceil * 1.08) / 48) };
  }
  return out;
}
const tally = (arr) => arr.reduce((o, k) => ((o[k] = (o[k] || 0) + 1), o), {});

/* ───────── wire routing estimate (Provisional) ───────── */
const CKT = { // device type → [circuit class, gauge, devices per circuit]
  can: ["Lighting 15A", "14/2 NM-B", 10], accent: ["Lighting 15A", "14/2 NM-B", 10], sconce: ["Lighting 15A", "14/2 NM-B", 10], pendant: ["Lighting 15A", "14/2 NM-B", 10], chandelier: ["Lighting 15A", "14/2 NM-B", 10], linear: ["Lighting 15A", "14/2 NM-B", 10], ucl: ["Lighting 15A", "14/2 NM-B", 10], toekick: ["Lighting 15A", "14/2 NM-B", 10], flush: ["Lighting 15A", "14/2 NM-B", 10], fan: ["Lighting 15A", "14/3 NM-B", 6], exhaust: ["Lighting 15A", "14/2 NM-B", 6], ext_light: ["Exterior lighting 15A", "14/2 NM-B", 8], flood: ["Exterior lighting 15A", "14/2 NM-B", 8],
  rec: ["Receptacles 20A", "12/2 NM-B", 8], rec_usb: ["Receptacles 20A", "12/2 NM-B", 8], rec_high: ["Receptacles 20A", "12/2 NM-B", 8], rec_floor: ["Receptacles 20A", "12/2 NM-B", 6], rec_drawer: ["Receptacles 20A", "12/2 NM-B", 6], rec_ct: ["Kitchen / bath 20A (GFCI)", "12/2 NM-B", 4], rec_gfi: ["Kitchen / bath 20A (GFCI)", "12/2 NM-B", 4], rec_wp: ["Exterior receptacles 20A (GFCI)", "12/2 UF-B", 6],
  rec_appl: ["Dedicated appliance 20A", "12/2 NM-B", 1], rec_220: ["240V appliance (dryer/range)", "10/3 NM-B · 6/3 at range", 1], rec_ev: ["EV charger 50A", "6/3 NM-B", 1], heater: ["240V appliance (dryer/range)", "10/2 NM-B", 1],
  smoke: ["Smoke / CO interconnect", "14/3 NM-B", 12], smoke_co: ["Smoke / CO interconnect", "14/3 NM-B", 12],
  tv_data: ["Low voltage (Cat6A + RG6)", "Cat6A + RG6", 1], av_box: ["Low voltage (Cat6A + RG6)", "Cat6A + RG6", 1], pb: ["Low voltage (Cat6A + RG6)", "18/2 bell", 1],
};
export function wiring(m) {
  const all = m.electrical.flatMap((e) => e.devices.map((d) => ({ ...d, lvl: e.lvl })));
  const panels = all.filter((d) => d.t === "panel24");
  const home = (d) => { // nearest panel (any level), Manhattan + 9' per floor change + 6' service loop
    let best = 1e9; for (const p of panels) best = Math.min(best, Math.abs(p.x - d.x) + Math.abs(p.y - d.y) + (p.lvl !== d.lvl ? 11 : 0));
    return (panels.length ? best : 60) + 6;
  };
  const groups = new Map();
  for (const d of all) { const c = CKT[d.t]; if (!c) continue; const k = c[0] + "|" + c[1]; (groups.get(k) || groups.set(k, { cls: c[0], gauge: c[1], per: c[2], devs: [] }).get(k)).devs.push(d); }
  const rows = [];
  for (const g of groups.values()) {
    // circuits: spatial greedy chains — start at the device farthest from a panel, chain nearest neighbours up to the per-circuit cap
    const left = [...g.devs]; let lf = 0, circuits = 0;
    while (left.length) {
      left.sort((a, b) => home(b) - home(a));
      let cur = left.shift(); const chain = [cur];
      while (chain.length < g.per && left.length) {
        let bi = 0, bd = 1e9; left.forEach((d, i) => { const dd = Math.abs(d.x - cur.x) + Math.abs(d.y - cur.y) + (d.lvl !== cur.lvl ? 11 : 0); if (dd < bd) { bd = dd; bi = i; } });
        if (bd > 45) break; // don't stretch a circuit across the house
        lf += bd + (/^rec|tv|av/.test(cur.t) ? 4 : 2); cur = left.splice(bi, 1)[0]; chain.push(cur);
      }
      lf += home(chain[chain.length - 1]) + 4; circuits++;
    }
    rows.push({ ...g, n: g.devs.length, circuits, lf: Math.round(lf * 1.1) }); // +10% for bends, boxes, makeup
  }
  rows.sort((a, b) => b.lf - a.lf);
  return { rows, panels: panels.length };
}

/* ───────── QC / conflict detection ───────── */
export function qc(m, H) {
  const out = []; // {sev: "conflict"|"review"|"ok", area, title, detail, where:[x,y,lvl]?, rel}
  const add = (sev, area, title, detail, r, relK = "C") => out.push({ sev, area, title, detail, where: r ? [...centroid(r.poly), r.lvl] : null, rel: relK });
  // egress: every sleeping room needs an operable window/door with a ≤ 44" sill (IRC R310)
  for (const r of roomsNamed(m, /^Bedroom|Primary Bedroom/i)) {
    const ops = opsOf(m, r).filter((o) => o.ext);
    const egress = ops.filter((o) => o.kind !== "window" || ((o.op === "csmt" || !o.op) && (o.sill ?? 0) <= 3.67));
    if (!ops.length) add("conflict", "Life safety", `${r.name}: no exterior opening found`, "IRC R310 requires an emergency escape opening in every sleeping room.", r);
    else if (!egress.length) add("conflict", "Life safety", `${r.name}: no compliant egress opening`, `${ops.length} exterior opening(s), all fixed or sill > 44" AFF. Confirm an operable casement (5.7 SF net clear) with the architect.`, r);
    else add("ok", "Life safety", `${r.name}: egress opening present`, `${egress.length} qualifying opening(s): ${egress.map((o) => (o.kind === "window" ? `${ftin(o.w)} ${o.op || "operable"} window, sill ${ftin(o.sill ?? 0)}` : `${o.kind} ${ftin(o.w)}`)).join(" · ")}. Net clear area to be confirmed on the window submittal.`, r);
    const sm = devIn(m, r, ["smoke", "smoke_co"]);
    if (!sm.length) add("conflict", "Life safety", `${r.name}: no smoke alarm drawn`, "IRC R314.3 requires a smoke alarm in each sleeping room. Sheets 9–10 show none inside this room outline.", r, "V");
  }
  // bathrooms need exhaust (IRC R303.3) unless an operable window is provided
  for (const r of roomsNamed(m, /Bath|Pwdr/i)) {
    const ex = devIn(m, r, ["exhaust"]);
    const win = opsOf(m, r).some((o) => o.kind === "window" && o.op && o.op !== "fixed");
    if (!ex.length && !win) add("review", "Ventilation", `${r.name}: no exhaust fan drawn`, "IRC R303.3: provide a 50 cfm intermittent / 20 cfm continuous fan ducted outside (no operable window found).", r, "V");
  }
  // GFCI: wet-area receptacles drawn as standard duplex
  for (const r of roomsNamed(m, /Bath|Pwdr|Kitchen|Utility|Mud|Pantry/i)) {
    const std = devIn(m, r, ["rec", "rec_usb"]);
    if (std.length) add("review", "Electrical", `${r.name}: ${std.length} standard receptacle(s) in a GFCI area`, "NEC 210.8(A): protect with GFCI devices or dual-function breakers; mark on the panel schedule.", r, "V");
  }
  // plumbing fixtures must land inside a room (or be an exterior fixture)
  const outdoor = new Set(["hb", "grill", "pool", "ws", "fp"]);
  for (const f of m.plumbing.fixtures) {
    if (outdoor.has(f.t)) continue;
    const r = m.rooms.find((r) => r.lvl === f.lvl && inPoly(f.x, f.y, r.poly));
    if (!r) out.push({ sev: "review", area: "Plumbing", title: `${f.label || f.t}: not inside a named room outline`, detail: "Fixture sits outside every room polygon on its level (check wall location / chase).", where: [f.x, f.y, f.lvl], rel: "C" });
  }
  // studs crossing rough openings: re-check the framing that was actually placed
  {
    const S = H?.Q?.cut?.studs || [], f2 = H?.FFL2 ?? 12;
    let hit = 0; const bad = [];
    for (const o of m.openings) {
      if (!o.u || o.kind === "open" || o.kind === "cased") continue;
      for (const s of S) {
        const dx = s[2] - o.c[0], dy = s[3] - o.c[1], al = dx * o.u[0] + dy * o.u[1], pe = -dx * o.u[1] + dy * o.u[0];
        if (Math.abs(pe) > 0.45 || Math.abs(al) > o.w / 2 - 0.25) continue;
        // the floor this member stands on: L1 slab, or the L2 deck (split level: 12'-6" or 13'-6")
        const base = o.lvl === 1 ? 0 : s[4] - 0.13 > f2 - 0.3 && s[4] - 0.13 < f2 + 1.3 ? s[4] - 0.13 : null;
        if (base == null || (o.lvl === 1 && s[4] > 1)) continue;
        const lo = base + Math.max(o.sill ?? 0, 0) + 0.3, hi = base + (o.head ?? 7) - 0.3;
        if (s[4] < hi && s[5] > lo) { hit++; if (bad.length < 4) bad.push(o); break; }
      }
    }
    out.push({ sev: hit ? "conflict" : "ok", area: "Framing", title: hit ? `${hit} opening(s) with a stud through the rough opening` : "No studs inside any rough opening", detail: `${S.length.toLocaleString()} framing members checked against ${m.openings.length} openings (sill → head, full width).`, where: hit ? [bad[0].c[0], bad[0].c[1], bad[0].lvl] : null, rel: "C" });
  }
  // what the set does not contain
  for (const [t, d] of [
    ["No structural sheets", "Foundation design, beam/header sizes, uplift & shear walls need the engineer's sealed drawings. Sizes shown are provisional."],
    ["No MEP sheets", "Plumbing, HVAC and wire routing are designed rough-ins to code; a licensed MEP designer must confirm sizes and loads (Manual J/S/D, NEC 220 load calc)."],
    ["No window / door product schedule", "Rough openings come from the plans; unit sizes, U-factor/SHGC and egress net-clear area need the window submittal."],
  ]) out.push({ sev: "review", area: "Documents", title: t, detail: d, where: null, rel: "U" });
  return out;
}

/* ───────── plan-specific recommendations ───────── */
export function recommend(m, H, W) {
  const R = []; // {cat, title, where, why, conf, approval, allow:[lo,hi] | null, unit, rel}
  const add = (o) => R.push(o);
  const Q = H.Q;
  // glazing by orientation (exterior windows + storefronts)
  const by = {}; for (const o of m.openings) if (o.ext && (o.kind === "window" || o.kind === "storefront")) { const f = facing(m, o); by[f] = (by[f] || 0) + o.w * Math.max(0, (o.head ?? 8) - (o.sill ?? 0)); }
  const west = (by.W || 0) + (by.SW || 0) + (by.NW || 0) * 0.5, south = (by.S || 0) + (by.SE || 0) * 0.5;
  add({ cat: "Architectural", title: "Solar-control glazing on west/southwest openings", where: `${n0(west)} SF of glass facing W/SW (model, plan north up)`, why: "Afternoon sun in Comal County drives cooling load and fades oak floors; specify low-SHGC (≤ 0.25) glass on these elevations only, keep clear high-VT glass elsewhere.", conf: west > 150 ? "High" : "Medium", approval: "Architect + owner", allow: null, unit: "price on window submittal", rel: "C" });
  const sf = m.openings.filter((o) => o.kind === "storefront");
  if (sf.length) add({ cat: "Luxury", title: "Motorized retractable screens at the storefront openings", where: `${sf.length} storefronts · ${n0(sf.reduce((a, o) => a + o.w, 0))} LF of opening`, why: "The great room / patio storefronts open to the pool; recessed screen housings must be framed into the header before drywall, so decide now.", conf: "High", approval: "Owner (header pocket: architect)", allow: [550, 900], unit: "per LF of opening · allowance, unverified", qty: sf.reduce((a, o) => a + o.w, 0), rel: "P" });
  const pb = m.rooms.find((r) => /Primary Bath/i.test(r.name));
  if (pb) add({ cat: "Luxury", title: "Electric radiant floor heat · primary bath", where: `Primary Bath · ${n0(pb.area)} SF`, why: "Tile floor on slab; mat + thermostat go in before tile, dedicated 20A circuit (not on sheets 9–10).", conf: "High", approval: "Owner", allow: [22, 35], unit: "per SF heated · allowance, unverified", qty: pb.area * 0.7, rel: "P" });
  const media = m.rooms.find((r) => /Media/i.test(r.name));
  if (media) add({ cat: "Luxury", title: "Acoustic isolation around the media room", where: `Media Room (L2) · ${n0(media.area)} SF`, why: "Mineral-wool cavity fill, resilient channel + double drywall on its walls and ceiling keep sound out of Bedrooms #3–5 and the loft below/beside it.", conf: "High", approval: "Owner", allow: [18, 30], unit: "per SF of room · allowance, unverified", qty: media.area, rel: "P" });
  const safe = m.rooms.find((r) => /Safe/i.test(r.name));
  if (safe) add({ cat: "Architectural", title: "Engineer the safe room to ICC 500 / FEMA P-361", where: `Safe Rm. · ${n0(safe.area)} SF`, why: "The plans label a safe room but show standard framing; tornado-rated walls, ceiling, door and anchorage need engineering.", conf: "High", approval: "Structural engineer + owner", allow: null, unit: "requires engineered design", rel: "U" });
  const ev = m.electrical.flatMap((e) => e.devices).filter((d) => d.t === "rec_ev").length;
  add({ cat: "Systems", title: ev ? `EV charging: ${ev} outlets on the plans — confirm 60A for 48A chargers` : "Add EV charging in the garage", where: "Garage", why: ev ? "Sheets show 50A EV receptacles; hard-wired 48A Level-2 chargers need 60A circuits and panel capacity." : "No EV outlet found on sheets 9–10.", conf: "High", approval: "Owner + electrician", allow: null, unit: "per electrician", rel: ev ? "V" : "C" });
  add({ cat: "Systems", title: "Whole-home standby generator & surge protection", where: `${W.panels} panels drawn · ${Q.tons} tons HVAC`, why: "River-area outages; a 26–48 kW natural-gas standby set with an automatic transfer switch and a Type-1 SPD protects HVAC, pool and refrigeration.", conf: "Medium", approval: "Owner", allow: null, unit: "size from NEC 220 load calc", rel: "P" });
  const bedNoData = roomsNamed(m, /Bedroom|Study|Den|Kid/i).filter((r) => !devIn(m, r, ["tv_data", "av_box"]).length);
  if (bedNoData.length) add({ cat: "Systems", title: "Cat6A data drop where none is drawn", where: bedNoData.map((r) => r.name).join(" · "), why: "Wired backhaul for Wi-Fi access points and TVs is far cheaper at rough-in than after drywall.", conf: "High", approval: "Owner", allow: [250, 450], unit: "per drop · allowance, unverified", qty: bedNoData.length, rel: "C" });
  const kit = m.plumbing.fixtures.find((f) => f.t === "range");
  if (kit && !m.plumbing.fixtures.some((f) => /pot/i.test(f.label || ""))) add({ cat: "Luxury", title: "Pot filler at the range wall", where: "Kitchen range wall", why: "Cold-water stub to the range wall while the wall is open.", conf: "Medium", approval: "Owner", allow: [900, 1800], unit: "each incl. rough + faucet · allowance, unverified", qty: 1, rel: "P" });
  if (Q.fillCY > 5000) add({ cat: "Architectural", title: "Value-engineer the building pad fill", where: `${n0(Q.fillCY)} CY of fill to reach FFE 987.5'`, why: "The landscape set holds FFE 987.5' over a falling lot; a stepped foundation or a lower garage/court elevation could remove thousands of yards of select fill. Requires civil + architect review — never changed automatically.", conf: "Medium", approval: "Civil engineer + architect + owner", allow: null, unit: "study", rel: "C" });
  add({ cat: "Energy", title: "Unvented attic: confirm ERV / supplemental dehumidification", where: `${n0(Q.foamSF || 0)} SF of roof-deck foam`, why: "A tight, foam-sealed envelope in CZ2 needs mechanical ventilation (IRC M1505) and humidity control; not on the plans.", conf: "High", approval: "HVAC designer", allow: null, unit: "per Manual J/S", rel: "P" });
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
    <div class="legend-rel">${Object.keys(REL).map(rel).join("")}<span class="muted small">Prices without a supplier quote are labelled allowance. Nothing here changes the approved drawings.</span></div>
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
        ["2x6 exterior studs", n0(O.studs6.pieces), "ea", esc(studs(6)), rel("C")],
        ["2x4 interior studs", n0(O.studs4.pieces), "ea", esc(studs(4)), rel("C")],
        ["Plates (bottom + double top)", n0(Q.plateLF), "LF", "2x6 PT bottom plate on slab · 2x top", rel("C")],
        ["Headers", n0(Q.headers), "ea", `${n0((Q.cut?.headers || []).reduce((a, b) => a + b, 0))} LF · sizes by engineer`, rel("U")],
        ["Rafters @ 24\" o.c.", n0(Q.rafters), "ea", `${n0((Q.cut?.rafters || []).reduce((a, b) => a + b, 0))} LF · 2x10 assumed`, rel("P")],
        ["Floor I-joists @ 16\" o.c.", n0(Q.joists), "ea", `${n0((Q.cut?.joists || []).reduce((a, b) => a + b, 0))} LF · 11⅞" TJI`, rel("C")],
        ["Wall sheathing (7/16\" OSB / ZIP)", n0(Math.ceil(((Q.stoneSF || 0) + (Q.sidingSF || 0)) * 1.08 / 32)), "sheets", `${n0((Q.stoneSF || 0) + (Q.sidingSF || 0))} SF exterior wall face + 8% waste`, rel("C")],
      ]) +
      sec("Drywall & insulation", [
        ["Gypsum board · walls", n0(O.drywall.opt.n), "sheets", `${n0(O.drywall.need)} SF of wall face, optimized hang (see Optimization)`, rel("C")],
        ["Gypsum board · ceilings (½\" sag-resistant)", n0(O.drywall.ceilSheets), "sheets 4x12", `${n0(O.drywall.ceilingSF)} SF drywall ceilings + 8% (wood T&G ceilings excluded)`, rel("C")],
        ["Open-cell spray foam · roof deck", n0(Q.foamSF || 0), "SF", "unvented attic, R-38 equivalent", rel("P")],
        ["Wall cavity insulation", n0(Q.battSF || 0), "SF", "R-13 + R-5 ci / R-20 (IECC 2021 CZ2)", rel("P")],
      ]) +
      `<h3>Electrical · devices <span class="muted small">(symbols on sheets 9–10)</span></h3>` +
      table(["Device", "Qty", "Reliability"], Object.entries(m.electrical.flatMap((e) => e.devices).reduce((o, d) => ((o[d.t] = (o[d.t] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1]).map(([t, n]) => [esc(t.replace(/_/g, " ")), n, rel("V")]), "compact") +
      `<h3>Electrical · wire by gauge & circuit <span class="muted small">(routed on the model: device chains → nearest of ${W.panels} panels)</span></h3>` +
      table(["Circuit class", "Cable", "Devices", "Circuits", "Cable LF", "Reliability"], W.rows.map((r) => [esc(r.cls), esc(r.gauge), r.n, r.circuits, n0(r.lf), rel("P")]).concat([["<b>Total</b>", "", "", `<b>${W.rows.reduce((a, r) => a + r.circuits, 0)}</b>`, `<b>${n0(W.rows.reduce((a, r) => a + r.lf, 0))}</b>`, ""]])) +
      sec("Plumbing", [
        ...Object.entries(fx).sort((a, b) => b[1] - a[1]).map(([t, n]) => [esc(t), n, "ea", esc(FIT[t]?.[1] || "rough-in"), rel("V")]),
        ["PEX cold (¾\" trunk / ½\" branches)", n0(pl.cold || 0), "LF", "routed on the model", rel("P")],
        ["PEX hot (¾\" trunk / ½\" branches)", n0(pl.hot || 0), "LF", "recirculation loop recommended", rel("P")],
        ["PVC DWV (3\"/2\"/1½\")", n0(pl.dwv || 0), "LF", "under-slab + walls", rel("P")],
        ["Vents", n0(pl.vent || 0), "LF", "through roof", rel("P")],
        ["Gas (black iron / CSST)", n0(pl.gas || 0), "LF", "range, grill, fireplaces, water heater", rel("P")],
        ["Fittings (elbows, tees, stops, adapters)", n0(fitN * 2.2), "ea", "per-fixture fitting kits × 2.2 for trunk/branch joints", rel("P")],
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
      `<p class="muted small">Automated checks against IRC 2021 / NEC 2023 on the model. These flag items for the architect and engineers; nothing is changed in the drawings.</p>` +
      `<ul class="qcl">${L.sort((a, b) => ["conflict", "review", "ok"].indexOf(a.sev) - ["conflict", "review", "ok"].indexOf(b.sev)).map((x, i) => `<li class="${x.sev}"><span class="ic">${icon[x.sev]}</span><div><b>${esc(x.title)}</b> <span class="muted small">${esc(x.area)}</span> ${rel(x.rel)}<div class="small">${esc(x.detail)}</div></div>${x.where ? `<button type="button" class="link" data-fly="${i}">Show</button>` : ""}</li>`).join("")}</ul>`;
  }

  function recv() {
    const W = get("w", () => wiring(m));
    const L = get("r", () => recommend(m, H, W));
    return `<p class="muted small">Generated from this plan's rooms, openings, devices and site — not generic. Allowances are planning ranges, not quotes; each needs the listed approval before it touches the drawings.</p>` +
      table(["Category", "Recommendation", "Location", "Why", "Confidence", "Approval", "Allowance", "Reliability"], L.map((r) => [esc(r.cat), `<b>${esc(r.title)}</b>`, esc(r.where), `<span class="small">${esc(r.why)}</span>`, esc(r.conf), esc(r.approval), r.allow ? `${usd(r.allow[0])}–${usd(r.allow[1])} <span class="muted small">${esc(r.unit)}</span>${r.qty ? `<div class="small">≈ ${money(r.allow[0] * r.qty)}–${money(r.allow[1] * r.qty)}</div>` : ""}` : `<span class="muted small">${esc(r.unit)}</span>`, rel(r.rel)]), "rec");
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
  return { open, close, el, compute: () => ({ opt: optimize(H.Q, m), wiring: wiring(m), qc: qc(m, H), rec: recommend(m, H, wiring(m)) }) };
}
