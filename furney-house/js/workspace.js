// Furney twin — Construction Workspace.
// One full-screen workspace with the 15 primary tabs of the owner's directive (§14), a role selector, and one shared
// source of data: the model (H.model, H.Q), the estimate (lineItems / priceIt) and the plan-verified QC findings and
// recommendations in intel.js. Rules kept throughout:
//  · No supplier prices, SKUs, lead times, discounts or savings are invented. The only prices are the estimate's
//    cost-guide unit-rate ranges (estimate.js SOURCES); allowances are labelled. Quotes are entered by the user.
//  · Every number carries a reliability tag (Verified / Calculated / Provisional / Unresolved) and a source.
//  · Nothing here changes the approved drawings or the model. Decisions go to an append-only log in this browser.
import { qrSVG } from "./qr.js?v=32";
import { createAdvice } from "./advice.js?v=32";

/* ───────── constants ───────── */
const TABS = [
  ["overview", "Project Overview"], ["home3d", "Interactive 3D Home"], ["estimate", "Precision Estimation"], ["optimize", "Material Optimization"],
  ["arch", "Architectural Intelligence Center"], ["luxury", "Luxury Home Recommendations"], ["elec", "Lighting & Electrical"], ["mep", "Plumbing & Mechanical"],
  ["conflicts", "Construction Conflict Detection"], ["procure", "Regional Pricing & Procurement"], ["budget", "Budget & Financial Tracking"],
  ["schedule", "Construction Schedule"], ["packages", "Installer Packages"], ["revisions", "Design Revisions & Change Orders"], ["docs", "Project Documents & Approvals"],
].map(([id, label], i) => ({ id, label, n: i + 1 }));
const ROLES = {
  owner: { label: "Homeowner", focus: ["overview", "estimate", "luxury", "arch", "budget", "schedule", "revisions", "docs"], approve: true },
  architect: { label: "Architect", focus: ["overview", "arch", "luxury", "elec", "mep", "conflicts", "revisions", "docs"], approve: true },
  builder: { label: "Builder", focus: TABS.map((t) => t.id).filter((t) => t !== "home3d"), approve: true },
  sub: { label: "Subcontractor", focus: ["estimate", "optimize", "elec", "mep", "conflicts", "procure", "schedule", "packages"], approve: false },
  installer: { label: "Installer", focus: ["packages", "optimize", "conflicts", "schedule", "docs"], approve: false },
};
const TIER = ["Low", "Typical", "High"];
const STAGE_NAMES = ["Lot & grading", "Foundation", "Framing", "Dry-in", "MEP rough-in", "Insulation", "Drywall", "Exterior finishes", "Interior finishes", "Site, pool & landscape closeout"];
// Finish-to-start logic used by the Gantt (the windows themselves are estimate.js SCHEDULE; overlaps are normal)
const DEPS = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [3, 7], [6, 8], [7, 9], [8, 9]];
// Typical inspection sequence for one- and two-family dwellings (IRC R109). Generic; confirm with the AHJ.
const INSPECT = [
  { id: "found", stage: 1, name: "Foundation (pre-pour)", what: "Forms, reinforcement, PT tendons and under-slab plumbing/electrical in place before the pour; under-slab drain test" },
  { id: "frame", stage: 4, name: "Framing", what: "Framing, fire-blocking, bracing and connectors, after the roof is on and MEP rough-in is complete" },
  { id: "rough", stage: 4, name: "Electrical / plumbing / mechanical rough-in", what: "Wiring, boxes, pipe (pressure test), gas test and ducts before the walls are covered" },
  { id: "insul", stage: 5, name: "Insulation / energy", what: "Insulation installation and air sealing per IECC (sheet 12) before drywall" },
  { id: "final", stage: 9, name: "Final", what: "Building, electrical, plumbing, mechanical and energy finals before occupancy" },
];
const CATS = ["Critical construction issue", "Code or safety concern requiring verification", "Architectural improvement", "Material cost optimization", "Labor efficiency improvement", "Luxury homeowner experience", "Energy efficiency", "Long-term maintenance", "Future-proofing", "Optional premium upgrade"];
const ACTIONS = [["accept", "Accept"], ["reject", "Reject"], ["modify", "Modify"], ["discuss", "Discuss"], ["defer", "Defer"]];
const STATUS_OF = { accept: "Accepted", reject: "Rejected", modify: "Modified", defer: "Deferred", discuss: "In discussion" };
const DOC_STATUS = ["Not reviewed", "Under review", "Approved", "Approved as noted", "Revise and resubmit"];
const K = { role: "furney.ws.role", log: "furney.ws.log.v1", proc: "furney.ws.proc.v1", ledger: "furney.ws.ledger.v1", docs: "furney.ws.docs.v1", co: "furney.ws.co.v1", ver: "furney.versions.v1" };

const REL_FALLBACK = {
  V: ["Verified", "#2BD98A", "Read directly from the MSA plan set (schedules, symbols, dimensions)."],
  C: ["Calculated", "#19C3E6", "Measured on the 3D model built from the plan set."],
  P: ["Provisional", "#FFB020", "Designed by us to code where the plan set is silent (no MEP / structural sheets)."],
  U: ["Unresolved", "#FF4D6A", "Needs a document that is not in the set (engineering, product selections, bids)."],
};

/* ───────── small helpers ───────── */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n0 = (v) => (Number.isFinite(+v) ? Math.round(+v).toLocaleString("en-US") : "—");
const n1 = (v) => (+v).toLocaleString("en-US", { maximumFractionDigits: 1 });
const usd = (v) => (v < 0 ? "−$" : "$") + Math.round(Math.abs(v)).toLocaleString("en-US");
const rate$ = (v) => (v >= 100 ? usd(v) : "$" + (+v).toFixed(2).replace(/\.00$/, ""));
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const sum = (a, f = (x) => x) => a.reduce((s, x) => s + (+f(x) || 0), 0);
const tally = (arr) => arr.reduce((o, k) => ((o[k] = (o[k] || 0) + 1), o), {});
const today = () => new Date().toISOString().slice(0, 10);
const fmtTs = (ts) => { try { return new Date(ts).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }); } catch { return ts; } };
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
function download(name, text, type = "text/csv") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const ftin = (f) => { const t = Math.round(f * 12 * 8) / 8; const ft = Math.floor(t / 12); const i = +(t - ft * 12).toFixed(3); const fr = { 0.125: "⅛", 0.25: "¼", 0.375: "⅜", 0.5: "½", 0.625: "⅝", 0.75: "¾", 0.875: "⅞" }; const w = Math.floor(i), r = +(i - w).toFixed(3); return `${ft}'-${w}${fr[r] || ""}"`; };

/* storage with an in-memory fallback (private mode / sandboxed iframes throw on localStorage) */
function makeStore() {
  const mem = {}; let ok = true;
  try { const k = "__furney_ws_probe"; localStorage.setItem(k, "1"); localStorage.removeItem(k); } catch { ok = false; }
  return {
    ok: () => ok,
    get(k, d) {
      if (k in mem) return JSON.parse(JSON.stringify(mem[k]));
      let raw = null;
      try { raw = localStorage.getItem(k); } catch { ok = false; }
      if (raw != null) { try { return JSON.parse(raw); } catch { /* corrupted entry: fall back to the default */ } }
      return d;
    },
    set(k, v) { mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch { ok = false; } },
  };
}

/* geometry */
function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return a / 2; }
function polyCentroid(p) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; const f = x1 * y2 - x2 * y1; a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f; }
  if (Math.abs(a) < 1e-6) return [sum(p, (q) => q[0]) / p.length, sum(p, (q) => q[1]) / p.length];
  return [cx / (3 * a), cy / (3 * a)];
}

/* device families (electrical symbols transcribed from sheets 7, 9–10) */
const DEV = {
  light: ["can", "accent", "sconce", "pendant", "chandelier", "linear", "ucl", "toekick", "flush", "panel24", "ext_light", "flood"],
  rec: ["rec", "rec_usb", "rec_high", "rec_floor", "rec_drawer", "rec_ct", "rec_gfi", "rec_wp", "rec_appl", "rec_220", "rec_ev"],
  sw: ["switch", "switch3", "switch4", "switch5"],
  fan: ["fan", "exhaust"],
  ls: ["smoke", "smoke_co"],
  lv: ["tv_data", "av_box", "pb"],
  other: ["heater"],
};
const DEV_FAM = Object.fromEntries(Object.entries(DEV).flatMap(([f, ts]) => ts.map((t) => [t, f])));
const DEV_LABEL = { can: "Recessed can", accent: "Accent / directional", sconce: "Sconce", pendant: "Pendant", chandelier: "Chandelier", linear: "Linear fixture", ucl: "Under-cabinet light", toekick: "Toe-kick light", flush: "Flush mount", panel24: "2×4 LED panel", ext_light: "Exterior wall light", flood: "Flood light", rec: "Duplex receptacle", rec_usb: "USB receptacle", rec_high: "High receptacle", rec_floor: "Floor receptacle", rec_drawer: "Drawer receptacle", rec_ct: "Countertop pop-up (CT/GFI)", rec_gfi: "GFI receptacle", rec_wp: "WP/GFI receptacle", rec_appl: "Appliance receptacle", rec_220: "220V receptacle", rec_ev: "EV plug", switch: "Switch", switch3: "3-way switch", switch4: "4-way switch", switch5: "5-way / multi-location", fan: "Ceiling fan", exhaust: "Exhaust fan", smoke: "Smoke detector (110V)", smoke_co: "Smoke / CO (110V)", tv_data: "TV / data", av_box: "A/V box", pb: "Push button / chime", heater: "Heater" };
const FIX_LABEL = { wc: "Toilet", lav: "Lavatory", tub: "Tub", shower: "Shower", sink: "Bar / utility sink", ksink: "Kitchen sink + disposal", usink: "Utility sink", dw: "Dishwasher", ice: "Ice maker", ref: "Refrigerator (ice/water)", wd: "Washer / dryer", hb: "Hose bib", dogwash: "Dog water station", steam: "Steam shower", wh: "Tankless water heater (gas)", range: "48\" range (gas)", grill: "BBQ grill (gas)", fp: "Fireplace (gas)", pool: "Pool equipment", ws: "Water softener" };

/* ───────── estimate traceability: what each line's quantity comes from ───────── */
const TRACE = [
  [/^Earthwork/, "C", "Q.fillCY + 0.6 × Q.cutCY", "Strata L1.0 / L2.0 grading; pads to FFE 987.5'", "Sitework"],
  [/^Clearing/, "U", "allowance", "—", "Sitework"],
  [/^Retaining/, "C", "Q.plinthSF + 600 SF", "Sheets 5–6 (stone foundation where grade falls) + circle-drive wall", "Sitework"],
  [/^Aerobic septic/, "U", "allowance", "Comal County OSSF (design by others, sheet 1 note 22)", "Sitework"],
  [/^Utilities/, "U", "allowance", "—", "Sitework"],
  [/^Concrete driveway/, "C", "Q.driveSF (or sheet 2 impervious table)", "Strata L1.0 layout / sheet 2", "Sitework"],
  [/^Pool deck/, "V", "meta.impervious.flatwork", "Sheet 2 impervious-cover table", "Sitework"],
  [/boulder \/ block retaining/, "C", "Q.landWallSF", "Strata L1.0, L4.0 details 3–5", "Landscape"],
  [/sawn limestone paving/, "C", "Q.landPaveSF", "Strata L5.x, L6.0", "Landscape"],
  [/planting beds/, "C", "Q.landBedSF", "Strata L5.1–L5.2", "Landscape"],
  [/trees/, "V", "Q.trees", "Strata L5.1–L5.2 (trees counted on the plan)", "Landscape"],
  [/artificial turf/, "C", "Q.landTurfSF", "Strata L5.2", "Landscape"],
  [/putting greens/, "C", "Q.landPuttSF", "Strata L5.2", "Landscape"],
  [/zoysia/, "C", "Q.landLawnSF", "Strata L5.x", "Landscape"],
  [/meadow/, "C", "Q.landMeadowSF", "Strata L5.1", "Landscape"],
  [/irrigation \(drip/, "C", "Q.landBedSF + Q.landLawnSF + Q.landMeadowSF", "Strata L2.1 sleeving, L5.x", "Landscape"],
  [/lighting, water trough/, "U", "allowance", "Strata L6.0 materials", "Landscape"],
  [/^Landscape, irrigation/, "U", "allowance", "—", "Landscape"],
  [/^Gunite pool/, "V", "1 (pool + raised spa)", "Sheet 3 (Q.poolSF measured)", "Pool & outdoor"],
  [/^Outdoor kitchen/, "V", "1", "Sheet 8", "Pool & outdoor"],
  [/^Post-tensioned slab/, "V", "impervious.houseSlab + garageSlab", "Sheet 2 impervious-cover table", "Concrete"],
  [/^Chopped Texas limestone/, "C", "Q.stoneSF", "Sheets 5–7 elevations (material read per wall face)", "Masonry"],
  [/^Interior stone/, "C", "Q.intStoneSF", "Sheet 3 STONE WALL callouts; sheet 2 perspectives", "Masonry"],
  [/^Hearths/, "U", "allowance (3 ea)", "Sheet 3", "Masonry"],
  [/^Wall, floor & roof framing/, "V", "meta.sf.covered", "Sheet 1 square-footage table (12,870 SF total covered)", "Framing"],
  [/^Steel \/ flitch/, "U", "allowance", "Structure by others (sheet 1 note 22)", "Framing"],
  [/^Exposed beams/, "C", "Q.woodCeilSF + 2,200 SF patio ceilings", "Sheets 3–4 ceiling labels (WOOD TG)", "Carpentry"],
  [/^Custom cabinetry/, "C", "LF measured off the plan layouts", "Sheets 3, 4, 8", "Carpentry"],
  [/^Interior doors/, "V", "meta.schedule.intDoors", "Sheet 1 door schedule (36)", "Carpentry"],
  [/^Base, casing/, "U", "allowance per living SF", "Sheet 1 (9,250 SF living)", "Carpentry"],
  [/^Stair/, "U", "allowance", "Sheets 3, 10", "Carpentry"],
  [/^Flat concrete tile/, "C", "Q.tileSF ÷ 100", "Sheet 7 roof plan; elevations 5–6", "Roofing"],
  [/^Standing-seam/, "C", "Q.metalSF ÷ 100", "Sheet 7 roof plan", "Roofing"],
  [/^Gutters/, "U", "allowance", "Sheet 7", "Roofing"],
  [/^Vertical wood siding/, "C", "Q.sidingSF", "Sheets 5–7 elevations", "Envelope"],
  [/^Attic insulation/, "C", "Q.atticSF", "Sheet 1 cover note 7 (vented attic); R-value per IECC R402.1.3", "Envelope"],
  [/^Wall insulation/, "C", "Q.battSF", "Sheet 10 wall sections", "Envelope"],
  [/^Steel-look aluminum windows/, "V", "meta.schedule.windowSF", "Sheet 1 window schedule (66 units)", "Openings"],
  [/^Storefront/, "V", "meta.schedule.storefrontSF", "Sheet 1 storefront schedule (SF01–SF09)", "Openings"],
  [/^Exterior doors/, "V", "meta.schedule.extDoors", "Sheet 1 door schedule", "Openings"],
  [/^Full-view glass garage/, "V", "meta.schedule.garageDoors", "Sheet 1 door schedule (D01)", "Openings"],
  [/^Drywall/, "C", "Q.drywallSF + Q.ceilingSF", "Measured on the model (walls both faces + ceilings)", "Finishes"],
  [/^Paint/, "C", "Q.drywallSF + Q.ceilingSF", "Measured on the model", "Finishes"],
  [/^Wide-plank white oak/, "C", "Q.woodFloorSF", "Sheets 3–4 room finish labels", "Finishes"],
  [/^Tile floors/, "C", "Q.tileFloorSF", "Sheets 3–4 room finish labels", "Finishes"],
  [/^Shower \/ tub/, "U", "allowance (11 rooms)", "Sheets 3–4, 8", "Finishes"],
  [/^Countertops/, "C", "Q.counterSF + 180 SF", "Casework on sheets 3, 4, 8", "Finishes"],
  [/^Fireplaces/, "V", "3", "Sheet 3", "Specialties"],
  [/^Shower glass/, "U", "allowance", "—", "Specialties"],
  [/^Engineering, survey/, "U", "allowance", "Sheet 1 note 22 (by others)", "Specialties"],
  [/^Appliance package/, "U", "allowance", "Sheets 8–9 (appliance locations)", "Equipment"],
  [/^Rough-in \+ set/, "V", "Q.plumbingFixtures (routing Provisional)", "Fixture symbols, sheets 3–4", "Plumbing"],
  [/^Fixtures & trim/, "V", "Q.plumbingFixtures", "Fixture symbols, sheets 3–4", "Plumbing"],
  [/^Tankless WH/, "P", "1 ls (designed rough-in)", "Sheet 3 (W.H. closet); routing designed", "Plumbing"],
  [/^Heat pumps/, "P", "Q.tons (assumed tonnage)", "Sheet 3 condenser pads, sheet 4 A/C closets; no HVAC design in the set", "HVAC"],
  [/^Service, rough/, "V", "meta.sf.living", "Sheet 1 (9,250 SF); devices on sheets 7, 9–10", "Electrical"],
  [/^Light fixtures/, "U", "allowance", "Fixture selections not in the set", "Electrical"],
  [/^Whole-house generator/, "V", "1 (unit not specified)", "Generator area, sheet 4 / pad, sheet 7", "Electrical"],
  [/^Low voltage/, "U", "allowance", "TV/data symbols sheets 9–10", "Electrical"],
];
const traceOf = (it) => {
  const t = TRACE.find(([re]) => re.test(it.name));
  const relK = it.est ? "U" : t ? t[1] : "C";
  return { rel: relK, q: t ? t[2] : "see note", sheet: t ? t[3] : "—" };
};
const CATEGORY_OF_DIV = { Sitework: "Site & outdoor", Landscape: "Site & outdoor", "Pool & outdoor": "Site & outdoor", Concrete: "Structure", Masonry: "Structure", Framing: "Structure", Roofing: "Envelope", Envelope: "Envelope", Openings: "Envelope", Carpentry: "Interiors", Finishes: "Interiors", Specialties: "Interiors", Equipment: "Interiors", Plumbing: "MEP", HVAC: "MEP", Electrical: "MEP" };
const SITE_DIVS = new Set(["Sitework", "Landscape", "Pool & outdoor"]);

/* markup chain, identical to estimate.js priceIt (checked against it at runtime) */
function markup(direct, opt, t) {
  const gc = direct * [0.07, 0.09, 0.11][t], sub = direct + gc, soft = opt.soft ? sub * [0.04, 0.05, 0.07][t] : 0;
  const fee = (sub + soft) * (opt.fee / 100), cont = (sub + soft + fee) * (opt.cont / 100), escv = (sub + soft + fee + cont) * (opt.esc / 100);
  return sub + soft + fee + cont + escv;
}

/* ═════════════════════════════ workspace ═════════════════════════════ */
export function createWorkspace(ctx) {
  const { H } = ctx;
  const m = H.model, Q = H.Q, meta = m.meta;
  const intel = ctx.intel || {};
  const REL = intel.REL || REL_FALLBACK;
  const store = makeStore();
  const relB = (k, extra = "") => `<span class="rel" style="--rc:${REL[k][1]}" title="${esc(REL[k][2])}">${REL[k][0]}${extra}</span>`;
  const allowB = () => `<span class="ws-tag allow" title="A judgment amount set where no quantity × rate applies; needs a bid or a selection">Allowance</span>`;
  const guideB = () => `<span class="ws-tag guide" title="Unit-rate range from published cost guides (see Sources). Not a supplier quote.">Cost-guide range</span>`;

  /* ── state ── */
  let role = store.get(K.role, "builder"); if (!ROLES[role]) role = "builder";
  let tab = "overview", lastFocus = null, isOpen = false;
  const built = new Set();
  const ui = { estQ: "", estRel: "all", estGroup: "div", procF: "all", procQ: "", recStatus: {}, pkgOpen: "trade-framing", va: "-1", vb: null, coType: "opt", ledgerTab: "commit" };
  const cache = {};
  const memo = (k, f) => (k in cache ? cache[k] : (cache[k] = f()));
  const undo = [], redo = [];

  /* ── data access ── */
  const st = () => { const s = ctx.getState(); return { opt: { ...s.opt }, tier: s.tier }; };
  const price = (opt) => ctx.priceIt(Q, meta, opt || st().opt);
  const O = () => memo("opt", () => intel.optimize(Q, m));
  const W = () => memo("wire", () => intel.wiring(m));
  const QC = () => memo("qc", () => intel.qc(m, H));
  const RECS = () => memo("rec", () => intel.recommend(m, H));

  const roomList = () => memo("rooms", () => {
    const g = new Map();
    for (const r of m.rooms) {
      if (!r.name) continue;
      const k = r.name + "|" + r.lvl;
      const e = g.get(k) || { id: slug(r.name) + "-" + r.lvl, name: r.name, lvl: r.lvl, area: 0, polys: [], clg: r.clg, vaulted: false, woodClg: false, finish: {}, n: 0 };
      const a = Math.abs(polyArea(r.poly)) || r.area || 0;
      e.area += r.area || a; e.polys.push({ poly: r.poly, a }); e.clg = Math.max(e.clg, r.clg); e.vaulted ||= r.vaulted; e.woodClg ||= r.woodClg; e.finish[r.finish] = (e.finish[r.finish] || 0) + (r.area || a); e.n++;
      g.set(k, e);
    }
    for (const e of g.values()) { const big = e.polys.sort((a, b) => b.a - a.a)[0]; e.c = polyCentroid(big.poly); }
    return [...g.values()];
  });
  const roomByName = (name, lvl) => roomList().find((r) => r.name === name && (!lvl || r.lvl === lvl));
  const roomOf = (x, y, lvl) => { const r = H.roomAt ? H.roomAt(x, y, lvl) : null; return r && r.name ? r.name + "|" + r.lvl : null; };
  const spaceOf = (x, y, lvl) => { const r = H.roomAt ? H.roomAt(x, y, lvl) : null; return r ? (r.name ? r.name + "|" + r.lvl : `Unlabeled hall / closet|${lvl}`) : `Exterior / outside room outlines|${lvl}`; };
  const where = (name, lvl) => { const r = roomByName(name, lvl); return r ? [r.c[0], r.c[1], r.lvl] : null; };

  const devices = () => memo("dev", () => m.electrical.flatMap((e, i) => e.devices.map((d) => ({ ...d, lvl: e.lvl, room: i === 2 ? "Detached garage|1" : spaceOf(d.x, d.y, e.lvl) }))));
  const fixtures = () => memo("fix", () => m.plumbing.fixtures.map((f) => ({ ...f, room: /garage/i.test(f.label) ? "Detached garage|1" : (f.t === "hb" || /outdoor|patio|pool|grill/i.test(f.label) ? roomOf(f.x, f.y, f.lvl) || "Exterior / outside room outlines|1" : spaceOf(f.x, f.y, f.lvl)) })));
  const openingsByRoom = () => memo("open", () => {
    const out = {};
    for (const o of m.openings) {
      if (!o.u) continue;
      const w = o.host != null ? m.walls[o.host] : null, nx = w && w.n ? w.n[0] : -o.u[1], ny = w && w.n ? w.n[1] : o.u[0];
      const ks = new Set([roomOf(o.c[0] + nx * 0.9, o.c[1] + ny * 0.9, o.lvl), roomOf(o.c[0] - nx * 0.9, o.c[1] - ny * 0.9, o.lvl)].filter(Boolean));
      const glass = o.kind === "window" || o.kind === "storefront" ? o.w * Math.max(0, (o.head ?? 8) - Math.max(0, o.sill ?? 0)) : 0;
      for (const k of ks) { const e = out[k] || (out[k] = { kinds: {}, glass: 0 }); e.kinds[o.kind] = (e.kinds[o.kind] || 0) + 1; e.glass += glass; }
    }
    return out;
  });
  const caseworkByRoom = () => memo("cw", () => {
    const out = {};
    for (const c of m.casework) { const x = (c.r[0] + c.r[2]) / 2, y = (c.r[1] + c.r[3]) / 2; const k = roomOf(x, y, c.lvl) || "Exterior / outdoor|1"; (out[k] || (out[k] = [])).push(c); }
    return out;
  });
  const roomLabel = (k) => { const [n, l] = k.split("|"); return `${n} · L${l}`; };

  /* ── decision log (append-only) ── */
  const logAll = () => store.get(K.log, []);
  function record(e) {
    const L = logAll();
    const entry = { id: uid(), ts: new Date().toISOString(), role, roleLabel: ROLES[role].label, ...e };
    L.push(entry); store.set(K.log, L); storageBanner();
    return entry;
  }
  const decisionsFor = (ref) => logAll().filter((d) => d.ref === ref);
  function statusOf(ref) {
    const D = decisionsFor(ref).filter((d) => d.kind === "rec");
    const last = [...D].reverse().find((d) => d.action !== "discuss");
    if (last) return STATUS_OF[last.action];
    return D.length ? STATUS_OF.discuss : "Proposed";
  }

  /* ═════ Recommendation Center data model (directive §9) ═════ */
  const estLine = (re) => price().L.find((it) => re.test(it.name));
  const lineRange = (re) => { const it = estLine(re); return it ? `Related estimate line “${it.name}”: ${usd(it.qty * it.rate[0])} – ${usd(it.qty * it.rate[2])} (${it.est ? "allowance" : "cost-guide range"})` : ""; };
  function recCenter() {
    return memo("center", () => {
      const out = [];
      const W0 = W();
      const garageXY = W0.panelInfo ? W0.panelInfo.find((p) => p.id === "gar")?.xy : null;
      const EXTRA = {
        "Low-SHGC glass on the west-facing rear elevation": { cat: "Energy efficiency", tabs: ["arch"], hl: ["windows", "storefront"], existing: "Window schedule gives style, size and count; U-factor and SHGC are not specified (sheet 1).", proposed: "Specify SHGC ≤ 0.25 for the west-facing units on the window submittal.", benefit: "Less afternoon solar heat gain and glare in the rear rooms.", cons: "Low-SHGC coatings lower visible light and can tint the view; may narrow product choices.", complexity: "Low", stage: "Window submittal (before ordering)", cost: () => "Not priced separately — any premium over the window line needs a quote. " + lineRange(/^Steel-look aluminum windows/) },
        "Motorized screens at the storefront door panels": { cat: "Luxury homeowner experience", tabs: ["luxury"], hl: ["storefront"], room: ["Great Room", 1], existing: "Storefront schedule: 9 units, 107'-6\" total width (sheet 1).", proposed: "Decide on motorized screens before framing so the header pockets and power are built in.", benefit: "Sun and insect control at the covered patios with housings hidden in the header.", cons: "Adds cost, a power point at each head, and motor maintenance.", complexity: "Medium", stage: "Before framing (header pockets) and electrical rough-in", cost: () => "Not priced — needs a quote." },
        "Electric radiant floor heat in the primary bath": { cat: "Luxury homeowner experience", tabs: ["luxury", "mep"], room: ["Primary Bath", 1], existing: "Tile floor (sheet 3); no heating circuit on sheet 9.", proposed: "Electric mat under the tile on a dedicated circuit with a thermostat.", benefit: "Warm floor in the primary bath.", cons: "Adds a circuit and a thermostat; a failed mat cannot be repaired without lifting tile.", complexity: "Low", stage: "Electrical rough-in (circuit), before tile", cost: () => "Not priced — needs a quote." },
        "Sound isolation for the media room": { cat: "Luxury homeowner experience", tabs: ["luxury", "arch"], room: ["Media Room", 2], existing: "Standard partitions assumed; no acoustic assembly on the set.", proposed: "Insulated walls and floor, resilient channel and a solid-core door.", benefit: "Theater sound stays out of the gym, bath and bedrooms nearby.", cons: "Thicker assemblies and added cost; HVAC and door paths must be detailed or the benefit is lost.", complexity: "Medium", stage: "Before insulation and drywall", cost: () => "Not priced — needs a quote." },
        "Set the safe room design standard": { cat: "Critical construction issue", tabs: ["arch", "conflicts"], room: ["Safe Rm.", 1], existing: "Safe Rm. with hatched walls and a SAFE DR; no wall, ceiling, door or anchorage specification (sheet 3).", proposed: "Owner decides storm shelter (ICC 500 / FEMA P-361, engineered) or security room (specify wall and door).", benefit: "A buildable, inspectable specification.", cons: "A storm-shelter standard adds engineering, concrete or steel and cost.", complexity: "High", stage: "Before the slab (anchorage) and framing", cost: () => "Not priced — needs engineering and a quote." },
        "Specify the standby generator and EV circuits": { cat: "Future-proofing", tabs: ["elec"], hl: ["generator"], xy: garageXY ? [garageXY[0], garageXY[1], 1] : null, existing: "Generator area (sheets 4, 7) and 2 EV PLUG receptacles (sheet 7); size, fuel, transfer switch and EV ratings not given.", proposed: "Electrical designer runs the NEC 220 load calculation, then sizes the service, generator, transfer switch and EV circuits together.", benefit: "Service and feeders sized once, before rough-in.", cons: "Larger service or load management may be needed.", complexity: "Medium", stage: "Before electrical rough-in and utility application", cost: () => lineRange(/^Whole-house generator/) },
        "TV, data and power above the Den fireplace": { cat: "Architectural improvement", tabs: ["elec", "arch"], room: ["Den", 1], existing: "Sheet 2 Den perspective shows a TV over the fireplace; sheet 9 shows no TV/data outlet or receptacle on that wall.", proposed: "Add a recessed TV box with power and data, and a conduit to the media location, above the fireplace.", benefit: "No visible cords; TV location ready at handover.", cons: "Heat above a fireplace may limit TV placement; check the fireplace manufacturer's clearances.", complexity: "Low", stage: "Electrical rough-in", cost: () => "Not priced — small electrical change." },
        "Pot filler at the 48\" range": { cat: "Luxury homeowner experience", tabs: ["luxury", "mep"], room: ["Kitchen", 1], existing: "No pot filler drawn at the range wall (sheet 9).", proposed: "Cold-water stub and pot filler above the 48\" range.", benefit: "Fill large pots at the range.", cons: "Another supply line in an exterior or range wall; must be coordinated with the hood and backsplash.", complexity: "Low", stage: "Plumbing rough-in", cost: () => "Not priced — needs a quote." },
        "If ducts go in the attic, consider conditioning it": { cat: "Energy efficiency", tabs: ["mep", "arch"], hl: ["hvac"], existing: "Vented attic (cover note 7); air handler and duct locations not on the set.", proposed: "If the HVAC designer puts equipment in the attic, evaluate an unvented attic (IRC R806.5).", benefit: "Ducts and equipment inside conditioned space.", cons: "Changes the approved insulation design and cost; needs the architect.", complexity: "High", stage: "HVAC design, before roof insulation", cost: () => lineRange(/^Attic insulation/) },
        "Study the building pad fill": { cat: "Material cost optimization", tabs: ["arch"], hl: ["site"], existing: "Pads at FFE 987.5' per the landscape set.", proposed: "Civil engineer confirms the fill quantity and tests a stepped foundation or a lower motor court.", benefit: "Earthwork is the largest site cost driver.", cons: "A stepped foundation changes structure and drawings.", complexity: "High", stage: "Before grading and foundation design", cost: () => lineRange(/^Earthwork/) },
      };
      const CAT0 = { Energy: "Energy efficiency", Luxury: "Luxury homeowner experience", Architectural: "Architectural improvement", Systems: "Future-proofing" };
      for (const r of RECS()) {
        const x = EXTRA[r.title] || {};
        out.push({
          id: "rec-" + slug(r.title), src: "Plan-specific recommendation", cat: x.cat || CAT0[r.cat] || "Architectural improvement", tabs: x.tabs || ["arch"], title: r.title,
          location: r.where, xy: x.xy || (x.room ? where(...x.room) : null), hl: x.hl, existing: x.existing || "", proposed: x.proposed || "", reasoning: r.why,
          cost: x.cost ? x.cost() : "Not priced — needs a quote.", savings: x.savings || "None claimed.", benefit: x.benefit || "", cons: x.cons || "", complexity: x.complexity || "—", stage: x.stage || "—",
          evidence: "Plan set (see location); verified line by line 12/03", conf: r.conf, rel: r.rel, approval: r.approval,
        });
      }
      // QC findings that need action (verified against the set) become conflict / code items
      const QCX = [
        [/^GFCI/, { consequence: "Inspection failure at rough-in or final if the AHJ enforces NEC 2023 210.8.", resolution: "Confirm the enforced NEC edition with the AHJ; if 2023, add GFCI protection (breaker or device) at the listed receptacles on the electrical plan.", approval: "Electrical designer / electrician; AHJ", tabs: ["elec", "conflicts"], cat: "Code or safety concern requiring verification", stage: "Electrical design, before rough-in" }],
        [/^Receptacles/, { consequence: "Cords across the floor or a TV wall without power once furnished.", resolution: "Set the furniture plan and TV location, then re-check NEC 210.52(A) spacing and add receptacles.", approval: "Owner + architect; electrician", tabs: ["elec", "conflicts"], cat: "Code or safety concern requiring verification", stage: "Electrical rough-in" }],
        [/^Egress/, { consequence: "A casement that does not deliver 5.7 SF net clear fails R310.", resolution: "Check net clear opening, height and width on the window submittal for every bedroom egress unit.", approval: "Architect; window supplier", tabs: ["conflicts", "arch"], cat: "Code or safety concern requiring verification", stage: "Window submittal" }],
        [/^Framing · IRC/, { consequence: "Framer sizes headers in the field; spans beyond the IRC tables need engineering.", resolution: "Header / lintel schedule from the framer or engineer per IRC R602.7 and R703.8.3; engineered letter for larger spans.", approval: "Structural engineer / framer", tabs: ["conflicts"], cat: "Critical construction issue", stage: "Before framing" }],
        [/^Framing · model/, { consequence: "A stud inside a rough opening blocks the window or door.", resolution: "Re-frame the opening with king, jack and header.", approval: "Framer", tabs: ["conflicts"], cat: "Critical construction issue", stage: "Framing" }],
        [/^Documents/, { consequence: "Work cannot be priced firmly or permitted without the document.", resolution: "Obtain the document from the responsible party before the dependent work is bought.", approval: "Owner + architect / engineer of record", tabs: ["conflicts"], cat: "Critical construction issue", stage: "Before permitting / purchasing" }],
      ];
      QC().forEach((q, i) => {
        if (q.sev === "ok") return;
        const x = (QCX.find(([re]) => re.test(q.area)) || [null, {}])[1];
        out.push({
          id: "qc-" + slug(q.title), src: "QC finding", qc: true, sev: q.sev, cat: x.cat || "Code or safety concern requiring verification", tabs: x.tabs || ["conflicts"], title: q.title,
          location: q.area, xy: q.where, existing: q.detail, proposed: x.resolution || "", reasoning: q.detail, consequence: x.consequence || "", cost: "Not priced.", savings: "None claimed.", benefit: "", cons: "",
          complexity: "—", stage: x.stage || "—", evidence: q.ev, conf: q.rel === "V" ? "High" : "Medium", rel: q.rel, approval: x.approval || "Architect",
        });
        void i;
      });
      // material optimisation items
      const OP = O();
      for (const [k, o] of Object.entries(OP)) {
        if (k === "drywall") continue;
        const sv = o.naive.lf - o.opt.lf; if (sv <= 0) continue;
        out.push({
          id: "opt-" + k, src: "Cutting-stock optimisation", cat: "Material cost optimization", tabs: ["optimize"], title: `Order ${o.label} from the cutting schedule`,
          location: "Whole house (all members of this type on the model)", xy: null, hl: ["framing"], existing: `${n0(o.pieces)} pieces, ${n0(o.need)} LF needed; conventional order ${n0(o.naive.n)} pcs / ${n0(o.naive.lf)} LF.`,
          proposed: `Optimized order ${n0(o.opt.n)} pcs / ${n0(o.opt.lf)} LF using the stock mix in Material Optimization.`, reasoning: "First-fit-decreasing cutting stock on the real member lengths, ⅛\" kerf.",
          cost: "Not priced — framing is priced per SF under roof in the estimate; no lumber unit price is assumed.", savings: `${n0(sv)} LF${o.naive.bf ? ` (${n0(o.naive.bf - o.opt.bf)} BF)` : ""} of material, quantity only.`, benefit: "Less waste hauled off; fewer trips for missing lengths.",
          cons: "Mixed lengths must be staged and labelled; some cut pieces need marking.", complexity: "Low", stage: "Lumber take-off / order", evidence: "Model member lengths (Q.cut)", conf: k.startsWith("rafters") || k.startsWith("joists") ? "Medium" : "High", rel: k.startsWith("rafters") || k.startsWith("joists") || k === "studs6" ? "P" : "C", approval: "Framer + builder",
        });
      }
      return out.concat(luxury());
    });
  }

  /* luxury checklist (§6): questions for the owner / architect, mapped to rooms that exist, evidence from the model */
  function luxury() {
    const F = fixtures(), D = devices();
    const fx = (re) => F.filter((f) => re.test(f.label));
    const has = (name, lvl) => !!roomByName(name, lvl);
    const devIn = (types) => { const c = tally(D.filter((d) => types.includes(d.t)).map((d) => roomLabel(d.room))); return Object.entries(c).map(([r, n]) => `${n} in ${r}`).join(", "); };
    const wh = F.find((f) => f.t === "wh");
    const hot = F.filter((f) => ["lav", "shower", "tub", "ksink", "sink", "usink", "dw", "wd", "dogwash", "steam"].includes(f.t) && !/outdoor/i.test(f.label));
    const far = wh ? hot.map((f) => ({ f, d: Math.hypot(f.x - wh.x, f.y - wh.y) + (f.lvl !== wh.lvl ? 12.5 : 0) })).sort((a, b) => b.d - a.d).slice(0, 3) : [];
    const OB = openingsByRoom();
    const glassRooms = Object.entries(OB).filter(([k]) => !k.startsWith("|")).sort((a, b) => b[1].glass - a[1].glass).slice(0, 4).map(([k, v]) => `${roomLabel(k)} ${n0(v.glass)} SF`).join(", ");
    const L = [];
    const add = (o) => { if ((o.rooms || []).every(([n, l]) => n === "Detached garage" || has(n, l))) L.push(o); };
    const base = { src: "Luxury checklist (directive §6)", tabs: ["luxury"], conf: "Medium", savings: "None claimed.", cost: "Not priced — needs a quote.", basis: "Professional checklist item; relevance to this house is shown in the evidence. Not a claim that it is popular or technically superior." };
    const room1 = (o) => (o.rooms && o.rooms[0] ? where(o.rooms[0][0], o.rooms[0][1]) : null);
    const items = [
      { id: "lux-scullery", title: "Working pantry / scullery function", cat: "Luxury homeowner experience", rooms: [["Pantry", 1], ["Kitchen", 1]], status: fx(/Pantry.*sink/i).length ? "in" : "q", rel: "P",
        existing: `Pantry casework: ${(m.casework.filter((c) => /Pantry|coffee/i.test(c.label)).map((c) => c.label).join("; ")) || "—"}. Fixtures in the Pantry: ${fx(/Pantry/).map((f) => f.label).join(", ") || "none"}${fx(/Pantry.*sink/i).length ? " — the bar sink and DW drawers are already in the design (sheets 3, 8)." : "; no sink in the model's fixture list."}`,
        proposed: fx(/Pantry.*sink/i).length ? "Confirm the bar-sink drain and vent route under the post-tensioned slab before the pour." : "Owner question: should the Pantry work as a scullery (prep sink, second dishwasher)?", reasoning: "A sink needs a drain and vent path under the post-tensioned slab, so it must be decided before the pour.", benefit: "Mess and cleanup kept out of the open kitchen.", cons: "Takes cabinet and storage space; adds under-slab plumbing.", complexity: "Medium", stage: "Before slab (under-slab drain)", approval: "Owner + architect; plumber" },
      { id: "lux-route", title: "Grocery and package route from the detached garage", cat: "Luxury homeowner experience", rooms: [["Mud Rm.", 1], ["Pantry", 1]], status: "q", rel: "P",
        existing: `The garage is detached (sheets 4 and 7); carport ${n0(meta.sf.carport)} SF (sheet 1).`, proposed: "Owner question: confirm the covered route from the garage/carport to the Mud Rm. and Pantry, and where deliveries are left and kept.", reasoning: "A detached garage means every grocery and package trip crosses the site.", benefit: "Daily convenience; secure package drop.", cons: "A covered walkway or package locker changes the site and landscape design.", complexity: "Low", stage: "Design (site / landscape)", approval: "Owner + architect + landscape designer" },
      { id: "lux-laundry", title: "Laundry in the primary closet", cat: "Luxury homeowner experience", rooms: [["Primary W.I.C.", 1]], status: "in", rel: "V",
        existing: `Already in the design: ${fx(/Primary WIC/i).map((f) => f.label).join(", ") || "washer/dryer in the Primary W.I.C."} (sheets 3, 9).`, proposed: "Confirm a drain pan, leak sensor, dryer-vent route and the GFCI item listed in Conflict Detection.", reasoning: "A closet stack sits next to clothing and finished floors.", benefit: "Protects the closet from leaks.", cons: "Minor added cost.", complexity: "Low", stage: "Plumbing and electrical rough-in", approval: "Owner; plumber; electrician" },
      { id: "lux-hotwater", title: "Hot-water delivery time to the far fixtures", cat: "Energy efficiency", rooms: [["Primary Bath", 1]], status: "q", rel: "C",
        existing: wh ? `Tankless W.H. (sheet 3). Farthest hot fixtures, straight-line plan distance on the model (piping will be longer): ${far.map((x) => `${x.f.label} ${n0(x.d)} ft`).join(", ")}.` : "Water heater location not found on the model.",
        proposed: "Decide the recirculation type and control (dedicated return, demand pump, timer) with the plumbing designer.", reasoning: "Long runs from a single tankless heater mean a long wait for hot water without recirculation.", benefit: "Faster hot water, less water run down the drain.", cons: "A continuously running loop wastes energy; use demand or timer control.", complexity: "Medium", stage: "Plumbing design, before rough-in", approval: "Owner + plumbing designer", cost: lineRange(/^Tankless WH/) },
      { id: "lux-ice", title: "Dedicated ice makers", cat: "Luxury homeowner experience", rooms: [["Pantry", 1], ["Game Room + Golf Sim", 1]], status: "in", rel: "V",
        existing: `Already in the design: ${fx(/ice maker/i).map((f) => f.label).join(", ")}.`, proposed: "Confirm drain type (gravity or pump) for each ice maker.", reasoning: "Ice makers need a drain as well as a supply.", benefit: "Avoids a late pump add.", cons: "—", complexity: "Low", stage: "Plumbing rough-in", approval: "Plumber" },
      { id: "lux-leak", title: "Whole-home water shutoff and leak detection", cat: "Long-term maintenance", rooms: [["Utility", 1]], status: "q", rel: "P",
        existing: `Water service enters at the site (model: plumbing.service); the PEX manifold location is assumed (not on the plans). Fixtures modeled: ${F.length}.`, proposed: "Owner question: motorized main shutoff with leak sensors at the water heater, laundry, ice makers and under sinks?", reasoning: "Two laundry locations, two ice makers, a steam shower and a dog station are all leak points in a slab-on-grade house.", benefit: "Limits water damage when nobody is home.", cons: "Added valve, sensors and a hub; needs a power and network point.", complexity: "Low", stage: "Plumbing rough-in", approval: "Owner; plumber" },
      { id: "lux-tech", title: "Technology / network head-end in the (A/V Stor) room", cat: "Future-proofing", rooms: [["(A/V Stor)", 2]], status: "q", rel: "V",
        existing: `(A/V Stor) room on L2 (sheet 4), ≈${n0(roomByName("(A/V Stor)", 2)?.area || 0)} SF. TV/data outlets: ${D.filter((d) => d.t === "tv_data").length}; A/V boxes: ${D.filter((d) => d.t === "av_box").length} (sheets 9–10).`, proposed: "Confirm it as the network/AV head-end: dedicated circuit, ventilation, conduit to each floor and to the detached garage.", reasoning: "Equipment closets overheat without ventilation; pull paths are cheap before drywall.", benefit: "Serviceable, expandable low-voltage system.", cons: "Uses storage space.", complexity: "Low", stage: "Low-voltage rough-in", approval: "Owner + low-voltage designer", cost: lineRange(/^Low voltage/) },
      { id: "lux-storage", title: "Seasonal storage", cat: "Luxury homeowner experience", rooms: [["Sotr. Cl.", 1]], status: "q", rel: "V",
        existing: `Storage closet ≈${n0(roomByName("Sotr. Cl.", 1)?.area || 0)} SF (sheet 3).`, proposed: "Owner question: is more seasonal storage needed (e.g. decked attic with pull-down stair, garage storage)?", reasoning: "Holiday décor, luggage and sports gear need a home.", benefit: "Less clutter in the living spaces.", cons: "Attic storage needs decking, access and a load check.", complexity: "Low", stage: "Before framing", approval: "Owner + architect" },
      { id: "lux-outdoor", title: "Outdoor kitchen infrastructure", cat: "Luxury homeowner experience", rooms: [], xy: (() => { const g = F.find((f) => f.t === "grill"); return g ? [g.x, g.y, 1] : null; })(), status: "in", rel: "V",
        existing: `Already in the design: ${fx(/Outdoor kitchen|BBQ/i).map((f) => f.label).join(", ")}; outdoor kitchen casework with U.C. ref (sheet 8).`, proposed: "Confirm gas sizing for the grill, WP/GFCI receptacles at the counter and a hose-down drain path.", reasoning: "Outdoor kitchens are commonly short of power and drainage.", benefit: "Avoids surface-run cords and hoses.", cons: "—", complexity: "Low", stage: "Plumbing / electrical rough-in", approval: "Plumber; electrician" },
      { id: "lux-extlight", title: "Exterior and landscape lighting control", cat: "Future-proofing", rooms: [], status: "q", rel: "V",
        existing: `Exterior wall lights ${D.filter((d) => d.t === "ext_light").length}, floods ${D.filter((d) => d.t === "flood").length} (sheets 7, 9–10). Strata L2.1 sleeving key includes 2" SCH 40 gray PVC for electrical / lighting.`, proposed: "Decide the control (astronomical timer or scene system) and transformer locations before the landscape sleeves go in.", reasoning: "Sleeves under paving cannot be added later without cutting stone.", benefit: "Automated exterior lighting without trenching later.", cons: "—", complexity: "Low", stage: "Before flatwork and landscape", approval: "Owner + landscape designer + electrician", cost: lineRange(/lighting, water trough/) },
      { id: "lux-curbless", title: "Curbless shower entries", cat: "Long-term maintenance", rooms: [["Primary Bath", 1], ["Bath 2", 1], ["Bath 6", 1]], status: "q", rel: "P",
        existing: `Showers on the model: ${fx(/shower/i).map((f) => f.label).join(", ")}.`, proposed: "Owner question: curbless entries? On a slab they need a recessed slab or sloped substrate set before the pour.", reasoning: "Ageing-in-place and a cleaner look; the slab must be designed for it.", benefit: "Step-free bathrooms.", cons: "Slab recess detailing; linear drains; more waterproofing care.", complexity: "Medium", stage: "Before slab design", approval: "Owner + architect + slab engineer" },
      { id: "lux-registers", title: "Concealed / linear supply registers in the main rooms", cat: "Optional premium upgrade", rooms: [["Great Room", 1], ["Primary Bedroom", 1], ["Kitchen", 1]], status: "q", rel: "P",
        existing: `Register layout is a designed rough-in on the model (${Q.registers} registers); there are no HVAC drawings in the set.`, proposed: "Owner / architect question: linear slot diffusers where ceilings are featured (Great Room 14', wood ceilings).", reasoning: "Register placement shows on finished ceilings.", benefit: "Cleaner ceilings.", cons: "Higher cost; needs the HVAC designer to size them.", complexity: "Medium", stage: "HVAC design, before framing", approval: "Owner + architect + HVAC designer" },
      { id: "lux-humidity", title: "Humidity control", cat: "Energy efficiency", rooms: [], status: "q", rel: "U",
        existing: `${(m.hvac.ahu || []).length} heat-pump systems, ${Q.tons} tons, are assumed on the model (no load calculation).`, proposed: "Ask the HVAC designer whether supplemental dehumidification is warranted once Manual J / S are done.", reasoning: "Equipment sizing should come from a load calculation, not square footage.", benefit: "Comfort and moisture control.", cons: "Added equipment and a condensate drain.", complexity: "Medium", stage: "HVAC design", approval: "HVAC designer" },
      { id: "lux-shades", title: "Motorized shades with concealed pockets", cat: "Optional premium upgrade", rooms: [["Primary Bedroom", 1], ["Great Room", 1]], status: "q", rel: "C",
        existing: `Rooms with the most glass (measured on the model): ${glassRooms}.`, proposed: "Owner question: shade pockets in these rooms? Pockets need header depth and power at each head.", reasoning: "Pockets must be framed; retrofitted shades are surface-mounted.", benefit: "Light and privacy control with hidden hardware.", cons: "Cost; motors and power at every window head.", complexity: "Medium", stage: "Before framing and electrical rough-in", approval: "Owner + architect" },
      { id: "lux-audio", title: "Whole-home audio", cat: "Optional premium upgrade", rooms: [["Great Room", 1], ["Media Room", 2]], status: "q", rel: "V",
        existing: "The transcribed device list (sheets 9–10) has no speaker type; A/V boxes and TV/data outlets are drawn.", proposed: "Owner question: in-ceiling speakers in which rooms and on the patios? Pre-wire before drywall.", reasoning: "Speaker wire is cheap before drywall and costly after.", benefit: "Audio without visible speakers.", cons: "Can-light and speaker layouts must be coordinated on the ceilings.", complexity: "Low", stage: "Low-voltage rough-in", approval: "Owner + low-voltage designer" },
      { id: "lux-charging", title: "Charging and docking points", cat: "Luxury homeowner experience", rooms: [], status: "in", rel: "V",
        existing: `USB receptacles: ${devIn(["rec_usb"]) || "none"}. Drawer receptacles: ${devIn(["rec_drawer"]) || "none"}.`, proposed: "Owner question: add charging drawers at the bedside tables or the mud bench?", reasoning: "Phones and tablets otherwise end up on counters.", benefit: "Hidden charging.", cons: "Drawer receptacles need listed hardware.", complexity: "Low", stage: "Electrical rough-in", approval: "Owner; electrician" },
      { id: "lux-conduit", title: "Future-ready conduit", cat: "Future-proofing", rooms: [], status: "q", rel: "P",
        existing: `EV plugs: ${D.filter((d) => d.t === "rec_ev").length} in the detached garage (sheet 7); service panel location not on the plans.`, proposed: "Owner question: spare conduit from the main panel to the attic (future solar / battery) and to the garage and pool equipment?", reasoning: "Empty conduit is cheap before slab, trenching and drywall.", benefit: "Future solar, battery and EV upgrades without trenching.", cons: "Small added cost.", complexity: "Low", stage: "Before slab and trenching", approval: "Owner + electrical designer" },
      { id: "lux-service", title: "Mechanical equipment service access", cat: "Long-term maintenance", rooms: [], status: "q", rel: "P",
        existing: `Air handlers assumed at: ${(m.hvac.ahu || []).map((a) => `${a.id} L${a.lvl}`).join(", ")}; condensers at the pads on sheet 3.`, proposed: "Confirm service clearance and a replacement path for each air handler and the tankless heater.", reasoning: "Equipment is replaced at least once in the life of the house.", benefit: "Cheaper service and replacement.", cons: "May cost closet space.", complexity: "Low", stage: "HVAC design", approval: "HVAC designer + architect" },
    ];
    for (const it of items) add({ ...base, ...it, location: it.rooms && it.rooms.length ? it.rooms.map(([n, l]) => `${n} (L${l})`).join(", ") : "Site / whole house", xy: it.xy || room1(it), evidence: it.status === "in" ? "Model data read from the plan set" : "Model data; question for owner / architect", conf: it.status === "in" ? "High" : "Provisional — needs owner / architect confirmation", savings: "None claimed.", cost: it.cost || "Not priced — needs a quote.", inDesign: it.status === "in" });
    return L;
  }

  /* ═════ DOM shell ═════ */
  const el = document.createElement("div");
  el.className = "ws"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Construction workspace");
  el.innerHTML = `
  <header class="ws-top">
    <div class="ws-brand"><span class="mark" aria-hidden="true"></span><div><b>Furney Residence</b><span>Construction workspace · ${esc(meta.sheet)}</span></div></div>
    <div class="ws-role" role="group" aria-label="Viewing as">
      <span class="ws-role-l">Viewing as</span>
      <div class="ws-roleseg">${Object.entries(ROLES).map(([k, r]) => `<button type="button" data-role="${k}" aria-pressed="${k === role}">${r.label}</button>`).join("")}</div>
      <select class="ws-rolesel" aria-label="Viewing as">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}" ${k === role ? "selected" : ""}>${r.label}</option>`).join("")}</select>
    </div>
    <button type="button" class="ws-close" data-act="close" aria-label="Close workspace and return to the 3D model">Close<span aria-hidden="true"> ✕</span></button>
  </header>
  <div class="ws-banner" hidden></div>
  <nav class="ws-nav" role="tablist" aria-orientation="vertical" aria-label="Workspace sections"></nav>
  <main class="ws-main" tabindex="-1">${TABS.filter((t) => t.id !== "home3d").map((t) => `<section class="ws-panel" role="tabpanel" id="wsp-${t.id}" aria-labelledby="wst-${t.id}" hidden></section>`).join("")}</main>
  <aside class="ws-drawer" hidden aria-label="Details"><div class="ws-drawer-in"></div></aside>
  <div class="ws-print" aria-hidden="true"></div>`;
  document.body.appendChild(el);
  const nav = el.querySelector(".ws-nav"), main = el.querySelector(".ws-main"), drawer = el.querySelector(".ws-drawer"), banner = el.querySelector(".ws-banner");

  function storageBanner() {
    const off = !store.ok();
    banner.hidden = !off;
    if (off) banner.textContent = "Browser storage is unavailable (private browsing or blocked). Decisions, quotes and ledger entries are kept for this session only — export the decision log before closing.";
  }
  function renderNav() {
    const focus = ROLES[role].focus;
    const btn = (t) => `<button type="button" role="tab" id="wst-${t.id}" ${t.id === "home3d" ? 'data-act="home3d"' : `data-tab="${t.id}" aria-controls="wsp-${t.id}"`} aria-selected="${t.id === tab}" tabindex="${t.id === tab ? 0 : -1}" class="${focus.includes(t.id) ? "focus" : "other"}${t.id === "home3d" ? " act" : ""}"><span class="n">${t.n}</span><span class="l">${esc(t.label)}</span>${t.id === "home3d" ? '<span class="go" aria-hidden="true">↗</span>' : ""}</button>`;
    const a = TABS.filter((t) => focus.includes(t.id) || t.id === "home3d"), b = TABS.filter((t) => !focus.includes(t.id) && t.id !== "home3d");
    nav.innerHTML = `<div class="ws-navh">Focus · ${esc(ROLES[role].label)}</div>${a.map(btn).join("")}${b.length ? `<div class="ws-navh">Other sections</div>${b.map(btn).join("")}` : ""}
      <div class="ws-navfoot">${Object.keys(REL).map((k) => relB(k)).join("")}<p>Reliability describes the quantity. All prices are cost-guide ranges or allowances, never supplier quotes.</p></div>`;
  }
  function show(id) {
    if (id === "home3d") return close();
    if (!TABS.some((t) => t.id === id)) id = "overview";
    tab = id; closeDrawer();
    nav.querySelectorAll("[role=tab]").forEach((b) => { const on = b.dataset.tab === id; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
    main.querySelectorAll(".ws-panel").forEach((p) => (p.hidden = p.id !== "wsp-" + id));
    const ab = nav.querySelector(`#wst-${id}`);
    if (ab && nav.scrollWidth > nav.clientWidth + 4) nav.scrollLeft += ab.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - ab.offsetWidth) / 2;
    render(id);
    main.scrollTop = 0;
  }
  function render(id) {
    const p = el.querySelector("#wsp-" + id); if (!p) return;
    let html;
    try { html = VIEWS[id](); } catch (e) { console.error(e); html = `<div class="ws-err">This section could not be computed: ${esc(e.message)}</div>`; }
    if (html instanceof Promise) { p.innerHTML = `<p class="muted">Loading…</p>`; html.then((h) => { p.innerHTML = h; }).catch((e) => { console.error(e); p.innerHTML = `<div class="ws-err">${esc(e.message)}</div>`; }); }
    else p.innerHTML = html;
    built.add(id);
  }
  const rerender = () => render(tab);
  const head = (title, lede, right = "") => `<div class="ws-h"><div><span class="eyebrow">${String(TABS.find((t) => t.id === tab)?.n || "").padStart(2, "0")} · ${esc(ROLES[role].label)} view</span><h1>${esc(title)}</h1>${lede ? `<p class="ws-lede">${lede}</p>` : ""}</div>${right ? `<div class="ws-hr">${right}</div>` : ""}</div>`;
  const kpi = (label, value, sub = "", cls = "") => `<div class="ws-kpi ${cls}"><span>${esc(label)}</span><b>${value}</b>${sub ? `<em>${sub}</em>` : ""}</div>`;
  function table(cols, rows, { cls = "", rowAttr = () => "", empty = "Nothing to show." } = {}) {
    if (!rows.length) return `<p class="muted small">${esc(empty)}</p>`;
    return `<div class="ws-tw"><table class="wt ${cls}"><thead><tr>${cols.map((c) => `<th class="${c.num ? "num" : ""}" scope="col">${c.label}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => r.group ? `<tr class="grp"><td colspan="${cols.length}">${r.group}</td></tr>` : `<tr ${rowAttr(r)}>${cols.map((c) => `<td class="${c.num ? "num" : ""}" data-l="${esc(c.label.replace(/<br>/g, " · ").replace(/<[^>]+>/g, ""))}">${r[c.k] ?? ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  const flyBtn = (xy, label = "Show in 3D") => (xy && ctx.flyRoom ? `<button type="button" class="ws-btn ghost sm" data-act="fly" data-xy="${xy.map((v) => +(+v).toFixed(2)).join(",")}">${label}</button>` : "");
  const hlBtn = (keys, label) => (keys && keys.length && ctx.highlight ? `<button type="button" class="ws-btn ghost sm" data-act="hl" data-keys="${esc(keys.join(","))}" data-label="${esc(label)}">Light up in 3D</button>` : "");

  /* ═════ recommendation cards ═════ */
  function recCard(r) {
    const s = statusOf(r.id), hist = decisionsFor(r.id);
    const f = (label, v) => (v ? `<div><dt>${label}</dt><dd>${v}</dd></div>` : "");
    const sevPill = r.qc ? `<span class="ws-tag ${r.sev === "conflict" ? "crit" : "warn"}">${r.sev === "conflict" ? "Conflict" : "Requires verification"}</span>` : r.inDesign ? `<span class="ws-tag ok">Already in the design</span>` : "";
    return `<article class="ws-rec" id="r-${esc(r.id)}" data-rec="${esc(r.id)}">
      <header><span class="ws-cat">${esc(r.cat)}</span>${sevPill}${relB(r.rel)}<span class="ws-status s-${slug(s)}">${esc(s)}</span></header>
      <h3>${esc(r.title)}</h3>
      <div class="ws-loc"><span class="ws-locl">Location</span> ${esc(r.location)}${r.xy || r.hl ? `<span class="ws-locb">${flyBtn(r.xy, "Fly to")}${hlBtn(r.hl, r.title)}</span>` : ""}</div>
      <dl class="ws-dl">
        ${f("Existing condition", esc(r.existing))}
        ${f(r.qc ? "Proposed resolution" : "Proposed improvement", esc(r.proposed))}
        ${f("Potential consequence", esc(r.consequence))}
        ${f("Implementation cost", esc(r.cost))}
        ${f("Required approval", esc(r.approval))}
      </dl>
      <div class="ws-meta"><span>Complexity <b>${esc(r.complexity)}</b></span><span>Stage <b>${esc(r.stage)}</b></span><span>Confidence <b>${esc(r.conf)}</b></span></div>
      <details class="ws-more"><summary>Reasoning, benefits, disadvantages, evidence</summary><dl class="ws-dl">
        ${f("Professional reasoning", r.qc ? "" : esc(r.reasoning))}
        ${f("Long-term benefit", esc(r.benefit))}
        ${f("Disadvantages", esc(r.cons))}
        ${f("Construction savings", esc(r.savings))}
        ${f("Evidence", esc(r.evidence))}
        ${f("Basis", esc(r.basis))}
        ${f("Source", esc(r.src))}
      </dl></details>
      <div class="ws-act" role="group" aria-label="Decision">${ACTIONS.map(([a, l]) => `<button type="button" class="ws-btn sm ${a}" data-act="decide" data-a="${a}">${l}</button>`).join("")}</div>
      <div class="ws-note" hidden><label>Note <span class="muted small">(required for Modify and Discuss)</span><textarea rows="2" maxlength="600"></textarea></label><div class="ws-row"><button type="button" class="ws-btn sm primary" data-act="decide-save">Record decision</button><button type="button" class="ws-btn sm ghost" data-act="decide-cancel">Cancel</button></div></div>
      ${hist.length ? `<details class="ws-hist"><summary>Decision history (${hist.length})</summary><ol>${hist.map((d) => `<li><b>${esc(STATUS_OF[d.action] || d.action)}</b> · ${esc(d.roleLabel)} · ${esc(fmtTs(d.ts))}${d.note ? ` — ${esc(d.note)}` : ""}</li>`).join("")}</ol></details>` : ""}
    </article>`;
  }
  function recList(filterFn, key) {
    const all = recCenter().filter(filterFn);
    const sf = ui.recStatus[key] || "all";
    const stats = tally(all.map((r) => statusOf(r.id)));
    const L = sf === "all" ? all : all.filter((r) => statusOf(r.id) === sf);
    const cats = CATS.filter((c) => L.some((r) => r.cat === c));
    return `<div class="ws-filter" data-key="${key}">${["all", "Proposed", "Accepted", "Modified", "In discussion", "Deferred", "Rejected"].map((s) => `<button type="button" class="ws-chip" data-act="recfilter" data-s="${s}" aria-pressed="${sf === s}">${s === "all" ? "All" : s} <span>${s === "all" ? all.length : stats[s] || 0}</span></button>`).join("")}</div>
      <p class="muted small">Accepting records a decision only. It does not change the approved drawings or the model; drawing revisions go through the architect.</p>
      ${cats.map((c) => `<h2 class="ws-sub">${esc(c)}</h2><div class="ws-recs">${L.filter((r) => r.cat === c).map(recCard).join("")}</div>`).join("") || `<p class="muted">No items with this status.</p>`}`;
  }

  /* ═════ views ═════ */
  const VIEWS = {};

  VIEWS.overview = () => {
    const { opt, tier } = st(), R = price(opt), sf = meta.sf;
    const qc = QC(), conflicts = qc.filter((q) => q.sev === "conflict").length, review = qc.filter((q) => q.sev === "review").length, pass = qc.filter((q) => q.sev === "ok").length;
    const recs = recCenter(), byS = tally(recs.map((r) => statusOf(r.id)));
    const relMix = tally(R.L.map((it) => traceOf(it).rel));
    const allowT = sum(R.L.filter((it) => it.est), (it) => it.qty * it.rate[tier]);
    const end = Math.max(...ctx.SCHEDULE.map((s) => s[1]));
    const docs = store.get(K.docs, {}), approved = Object.values(docs).filter((d) => /^Approved/.test(d.status)).length;
    const cos = store.get(K.co, []), coOpen = cos.filter((c) => statusOf(c.id) === "Proposed" || statusOf(c.id) === "In discussion").length;
    const pending = (byS.Proposed || 0) + (byS["In discussion"] || 0) + coOpen;
    const totalRel = R.L.length;
    const bar = Object.keys(REL).map((k) => `<span style="flex:${relMix[k] || 0};background:${REL[k][1]}" title="${REL[k][0]}: ${relMix[k] || 0} lines"></span>`).join("");
    return head("Project overview", `${esc(meta.name)} · ${esc(meta.city)} · ${esc(meta.architect)} · ${esc(meta.builder)}`) +
      `<div class="ws-kpis">
        ${kpi("Estimated total", `${ctx.money(R.total[0])} – ${ctx.money(R.total[2])}`, `${TIER[tier]} tier ${ctx.money(R.total[tier])} · ${usd(R.total[tier] / sf.living)}/SF living · cost-guide ranges`, "hero")}
        ${kpi("Living area", `${n0(sf.living)} SF`, `L1 ${n0(sf.l1)} · L2 ${n0(sf.l2)} · ${n0(sf.covered)} SF under roof (sheet 1)`)}
        ${kpi("Bedrooms / baths", "5 bed · 6 bath · 2 powder", "Sheets 3–4")}
        ${kpi("Windows · storefronts", `${meta.windows} · ${meta.storefronts}`, `${n0(meta.schedule.windowSF)} SF windows · ${meta.schedule.storefrontLF} LF storefront (sheet 1)`)}
        ${kpi("Schedule", `${end} months`, "Estimate schedule model, 10 stages (Provisional)")}
        ${kpi("Allowances in the estimate", ctx.money(allowT), `${R.L.filter((it) => it.est).length} lines need bids or selections`)}
      </div>
      <div class="ws-grid2">
        <section class="ws-card"><h2>Coordination status</h2>
          <ul class="ws-stat">
            <li><b class="c-crit">${conflicts}</b> model conflicts</li><li><b class="c-warn">${review}</b> items requiring verification</li><li><b class="c-ok">${pass}</b> checks passing</li>
          </ul>
          <ul class="ws-stat">${["Proposed", "Accepted", "Modified", "In discussion", "Deferred", "Rejected"].map((s) => `<li><b>${byS[s] || 0}</b> ${s.toLowerCase()}</li>`).join("")}</ul>
          <p class="muted small">${recs.length} recommendations and findings · <b>${pending}</b> decisions pending (incl. ${coOpen} change orders) · ${approved} of ${memo("sheetsN", () => 22)} sheets approved.</p>
          <div class="ws-row"><button type="button" class="ws-btn sm" data-goto="conflicts">Review conflicts</button><button type="button" class="ws-btn sm ghost" data-goto="arch">Open recommendations</button></div>
        </section>
        <section class="ws-card"><h2>Reliability of estimate quantities</h2>
          <div class="ws-relbar" role="img" aria-label="Reliability mix">${bar}</div>
          <ul class="ws-legend">${Object.keys(REL).map((k) => `<li>${relB(k)} <b>${relMix[k] || 0}</b> of ${totalRel} lines</li>`).join("")}</ul>
          <p class="muted small">Unresolved lines are allowances. Every rate is a published cost-guide range (Sources below), not a supplier quote.</p>
        </section>
      </div>
      <section class="ws-card"><h2>Estimate by division · ${TIER[tier]} tier</h2>${divBars(R, tier)}</section>
      <section class="ws-card"><h2>Sources</h2><ul class="ws-src">${ctx.SOURCES.map(([a, b]) => `<li><b>${esc(a)}</b> — ${esc(b)}</li>`).join("")}</ul>
        <p class="muted small">The plan set is ${esc(meta.sheet)} by ${esc(meta.architect)}; the landscape set is Strata Landscape 2026-07-31 (for review only). This is a concept tool and does not replace the architect's or engineers' documents.</p></section>`;
  };
  function divBars(R, tier) {
    const D = [...R.divs].sort((a, b) => b.v[tier] - a.v[tier]), max = D[0]?.v[tier] || 1;
    return `<div class="ws-bars">${D.map((d) => `<div class="ws-barr" title="${esc(d.div)}: ${usd(d.v[0])} – ${usd(d.v[2])}"><span class="lb">${esc(d.div)}</span><span class="tr"><i style="width:${((100 * d.v[tier]) / max).toFixed(1)}%"></i></span><span class="v">${ctx.money(d.v[tier])}</span></div>`).join("")}</div>`;
  }

  /* ── 3 · precision estimation ── */
  function estRows() {
    const { opt, tier } = st(), R = price(opt);
    return { R, tier, rows: R.L.map((it, i) => ({ it, i, id: slug(it.name), tr: traceOf(it), ext: it.qty * it.rate[tier] })) };
  }
  VIEWS.estimate = () => {
    const { R, tier, rows } = estRows();
    const q = ui.estQ.toLowerCase();
    let L = rows.filter((r) => (!q || (r.it.name + " " + r.it.div + " " + r.it.note).toLowerCase().includes(q)) && (ui.estRel === "all" || (ui.estRel === "A" ? r.it.est : r.tr.rel === ui.estRel)));
    const gkey = { div: (r) => r.it.div, phase: (r) => `${String(r.it.stage).padStart(2, "0")} · ${STAGE_NAMES[r.it.stage] || "Other"}`, floor: (r) => (SITE_DIVS.has(r.it.div) ? "Site (outside the building)" : "Whole house — the estimate is not split by floor"), cat: (r) => CATEGORY_OF_DIV[r.it.div] || "Other" }[ui.estGroup];
    const groups = new Map(); for (const r of L) { const g = gkey(r); (groups.get(g) || groups.set(g, []).get(g)).push(r); }
    const keys = [...groups.keys()]; if (ui.estGroup === "phase") keys.sort();
    const C = { item: { k: "item", label: "Item" }, qty: { k: "qty", label: "Qty", num: 1 }, unit: { k: "unit", label: "Unit" }, rate: { k: "rate", label: "Unit rate low · typ · high", num: 1 }, ext: { k: "ext", label: `Extended (${TIER[tier].toLowerCase()})`, num: 1 }, range: { k: "range", label: "Extended range", num: 1 }, rel: { k: "rel", label: "Reliability" }, src: { k: "src", label: "Source" } };
    const COLS = { owner: ["item", "qty", "unit", "range", "ext", "rel"], architect: ["item", "qty", "unit", "ext", "rel", "src"], builder: ["item", "qty", "unit", "rate", "ext", "range", "rel", "src"], sub: ["item", "qty", "unit", "rate", "ext", "rel", "src"], installer: ["item", "qty", "unit", "src", "rel", "ext"] }[role].map((k) => C[k]);
    const out = [];
    for (const g of keys) {
      const rs = groups.get(g);
      out.push({ group: `<span>${esc(g)}</span><span class="gsum">${ctx.money(sum(rs, (r) => r.it.qty * r.it.rate[0]))} – ${ctx.money(sum(rs, (r) => r.it.qty * r.it.rate[2]))} · ${TIER[tier].toLowerCase()} ${ctx.money(sum(rs, (r) => r.ext))}</span>` });
      for (const r of rs) out.push({ _i: r.i, item: `<b>${esc(r.it.name)}</b>${r.it.est ? " " + allowB() : ""}`, qty: n0(r.it.qty), unit: esc(r.it.unit), rate: `${rate$(r.it.rate[0])} · ${rate$(r.it.rate[1])} · ${rate$(r.it.rate[2])}`, ext: usd(r.ext), range: `${ctx.money(r.it.qty * r.it.rate[0])} – ${ctx.money(r.it.qty * r.it.rate[2])}`, rel: relB(r.tr.rel), src: `<span class="small">${esc(r.tr.sheet)}</span>` });
    }
    const relCounts = tally(rows.map((r) => (r.it.est ? "A" : r.tr.rel)));
    return head("Precision estimation", `Bottom-up: ${R.L.length} line items, quantities measured on the model or read from the plan schedules, × ${guideB()} unit rates. Click any line to trace its quantity.`,
      `<button type="button" class="ws-btn" data-act="csv-est">Export CSV</button>`) +
      `<div class="ws-kpis sm">${kpi("Direct cost", `${ctx.money(R.direct[0])} – ${ctx.money(R.direct[2])}`, `${TIER[tier]} ${ctx.money(R.direct[tier])}`)}${kpi("General conditions", ctx.money(R.gc[tier]), "7 / 9 / 11% by tier")}${kpi("Builder fee + contingency", ctx.money(R.fee[tier] + R.cont[tier]), `fee ${st().opt.fee}% · contingency ${st().opt.cont}%`)}${kpi("Total", `${ctx.money(R.total[0])} – ${ctx.money(R.total[2])}`, `${TIER[tier]} ${ctx.money(R.total[tier])}`, "hero")}</div>
      <div class="ws-tools">
        <label class="ws-search"><span class="sr">Search line items</span><input type="search" data-in="estQ" placeholder="Search items, divisions, notes" value="${esc(ui.estQ)}"></label>
        <label>Reliability <select data-in="estRel">${[["all", "All"], ["V", "Verified"], ["C", "Calculated"], ["P", "Provisional"], ["U", "Unresolved"], ["A", "Allowances only"]].map(([v, l]) => `<option value="${v}" ${ui.estRel === v ? "selected" : ""}>${l}${v !== "all" ? ` (${relCounts[v] || 0})` : ""}</option>`).join("")}</select></label>
        <label>Group by <select data-in="estGroup">${[["div", "Trade / division"], ["phase", "Construction phase"], ["floor", "Floor"], ["cat", "Category"]].map(([v, l]) => `<option value="${v}" ${ui.estGroup === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <span class="muted small">${L.length} of ${rows.length} lines</span>
      </div>` +
      table(COLS, out, { cls: "est click", rowAttr: (r) => `data-act="trace" data-i="${r._i}" tabindex="0"`, empty: "No line items match." }) +
      `<p class="muted small">Tier: ${TIER[tier]} (change it in the Estimate panel or under Design Revisions). Rates are 2025–2026 New Braunfels / Hill Country cost-guide ranges; see Sources on the Overview. Reliability describes the quantity.</p>`;
  };
  function traceDrawer(i) {
    const { R, tier } = estRows(); const it = R.L[i]; if (!it) return;
    const tr = traceOf(it);
    const sysLayer = { plumb: "plumbing", plumbmisc: "plumbing", hvac: "hvac", elec: "electrical", lights: "electrical", lowvolt: "electrical", framing: "framing" }[it.key];
    openDrawer(`<div class="ws-dh"><span class="eyebrow">Trace · ${esc(it.div)}</span><button type="button" class="ws-x" data-act="drawer-close" aria-label="Close details">✕</button></div>
      <h2>${esc(it.name)}</h2>
      <dl class="ws-dl one">
        <div><dt>Quantity</dt><dd><b>${n0(it.qty)} ${esc(it.unit)}</b> ${relB(tr.rel)} ${it.est ? allowB() : ""}</dd></div>
        <div><dt>Derivation</dt><dd><code>${esc(tr.q)}</code></dd></div>
        <div><dt>Source</dt><dd>${esc(tr.sheet)}</dd></div>
        ${it.note ? `<div><dt>Note</dt><dd>${esc(it.note)}</dd></div>` : ""}
        <div><dt>Unit rate</dt><dd>${rate$(it.rate[0])} · ${rate$(it.rate[1])} · ${rate$(it.rate[2])} per ${esc(it.unit)} ${it.est ? allowB() : guideB()}</dd></div>
        <div><dt>Extended</dt><dd>${usd(it.qty * it.rate[0])} – ${usd(it.qty * it.rate[2])} · ${TIER[tier].toLowerCase()} <b>${usd(it.qty * it.rate[tier])}</b></dd></div>
        <div><dt>Phase</dt><dd>${esc(STAGE_NAMES[it.stage] || "—")} (months ${ctx.SCHEDULE[it.stage]?.join("–")})</dd></div>
        <div><dt>3D model key</dt><dd><code>${esc(it.key)}</code></dd></div>
      </dl>
      <div class="ws-row">${it.key !== "other" && ctx.highlight ? `<button type="button" class="ws-btn primary" data-act="hl" data-keys="${esc(it.key)}" data-label="${esc(it.name)}">Show in 3D</button>` : ""}${sysLayer && ctx.showLayer ? `<button type="button" class="ws-btn ghost" data-act="layer" data-layer="${sysLayer}">Show ${sysLayer} layer</button>` : ""}</div>
      <p class="muted small">Reliability: ${esc(REL[tr.rel][2])} Prices are not supplier quotes; enter quotes under Regional Pricing & Procurement.</p>`);
  }
  function estCSV() {
    const { R, tier, rows } = estRows();
    const out = [["Division", "Item", "Qty", "Unit", "Rate low", "Rate typical", "Rate high", `Extended (${TIER[tier]})`, "Extended low", "Extended high", "Reliability (quantity)", "Allowance", "Derivation", "Source", "Phase", "Note"]];
    for (const r of rows) out.push([r.it.div, r.it.name, r.it.qty, r.it.unit, ...r.it.rate, Math.round(r.ext), Math.round(r.it.qty * r.it.rate[0]), Math.round(r.it.qty * r.it.rate[2]), REL[r.tr.rel][0], r.it.est ? "yes" : "", r.tr.q, r.tr.sheet, STAGE_NAMES[r.it.stage], r.it.note || ""]);
    out.push([], ["Direct cost", "", "", "", "", "", "", Math.round(R.direct[tier])], ["General conditions", "", "", "", "", "", "", Math.round(R.gc[tier])], ["Soft costs", "", "", "", "", "", "", Math.round(R.soft[tier])], ["Builder fee", "", "", "", "", "", "", Math.round(R.fee[tier])], ["Contingency", "", "", "", "", "", "", Math.round(R.cont[tier])], ["Escalation", "", "", "", "", "", "", Math.round(R.esc[tier])], ["TOTAL", "", "", "", "", "", "", Math.round(R.total[tier])]);
    out.push([], ["Prices are cost-guide unit-rate ranges (see estimate SOURCES), not supplier quotes. Allowance lines need bids or selections."]);
    download(`furney-estimate-${TIER[tier].toLowerCase()}-${today()}.csv`, out.map((r) => r.map(csvCell).join(",")).join("\n"));
  }

  /* ── 4 · material optimisation ── */
  function cutSVG(bins, { kerf = 1 / 96, reuse = 14.5 / 12, unit = "ft", maxRows = 6 } = {}) {
    const pats = new Map();
    for (const b of bins) { const cuts = [...(b.cuts || [])].sort((x, y) => y - x); const k = b.len + "|" + cuts.map((c) => c.toFixed(3)).join(","); const e = pats.get(k) || { len: b.len, cuts, n: 0, rem: b.rem }; e.n++; pats.set(k, e); }
    const P = [...pats.values()].sort((a, b) => b.n * b.len - a.n * a.len).slice(0, maxRows);
    const maxL = Math.max(...P.map((p) => p.len), 1), Wd = 640, rowH = 30, lx = 96;
    const rows = P.map((p, i) => {
      let x = 0; const sc = (Wd - lx - 70) / maxL, y = 8 + i * rowH;
      const segs = p.cuts.map((c) => { const s = `<rect x="${(lx + x * sc).toFixed(1)}" y="${y}" width="${Math.max(1, c * sc - 2).toFixed(1)}" height="18" rx="3" class="cut"><title>Cut ${unit === "ft" ? ftin(c) : c.toFixed(2) + " ft"}</title></rect>${c * sc > 34 ? `<text x="${(lx + x * sc + (c * sc) / 2).toFixed(1)}" y="${y + 13}" class="cl">${ftin(c)}</text>` : ""}`; x += c + kerf; return s; }).join("");
      const rem = Math.max(0, p.len - x), rw = rem * sc;
      const off = rem > 0.02 ? `<rect x="${(lx + x * sc).toFixed(1)}" y="${y}" width="${Math.max(1, rw - 1).toFixed(1)}" height="18" rx="3" class="${rem >= reuse ? "reuse" : "waste"}"><title>Offcut ${ftin(rem)} — ${rem >= reuse ? "reuse (blocking / backing)" : "waste"}</title></rect>` : "";
      return `<text x="0" y="${y + 13}" class="rl">${p.n} × ${typeof p.len === "number" ? ftin(p.len) : p.len}</text>${segs}${off}<text x="${Wd - 64}" y="${y + 13}" class="rr">${rem > 0.02 ? ftin(rem) : "0"}</text>`;
    }).join("");
    return `<svg class="ws-cut" viewBox="0 0 ${Wd} ${P.length * rowH + 14}" role="img" aria-label="Cutting diagram: most common stock patterns">${rows}</svg>`;
  }
  function offcutStats(bins, reuse = 14.5 / 12) {
    let reuseN = 0, reuseLF = 0, waste = 0;
    for (const b of bins) { const r = b.rem; if (r >= reuse) { reuseN += Math.floor(r / reuse); reuseLF += r; } else waste += Math.max(0, r); }
    return { reuseN, reuseLF, waste };
  }
  VIEWS.optimize = () => {
    const OP = O();
    const blocks = [];
    const card = (k, o, svg, extra = "") => {
      const sv = o.naive.lf - o.opt.lf, pct = o.naive.lf ? (100 * sv) / o.naive.lf : 0;
      const oc = o.bins ? offcutStats(o.bins) : null;
      const relK = /rafters|joists/.test(k) || k === "studs6" ? "P" : "C";
      return `<section class="ws-card ws-opt"><header><h2>${esc(o.label)}</h2>${relB(relK)}</header>
        <dl class="ws-dl">
          <div><dt>Original requirement</dt><dd>${n0(o.pieces)} pieces · ${n0(o.need)} LF on the model${o.naive.bf ? ` · conventional order ${n0(o.naive.bf)} BF` : ""}</dd></div>
          <div><dt>Conventional order</dt><dd>${n0(o.naive.n)} pcs · ${n0(o.naive.lf)} LF (each piece bought on the next even length${k.startsWith("studs") ? ", precuts where they fit" : ""}, no offcut reuse)</dd></div>
          <div><dt>Recommended purchasing strategy</dt><dd>${n0(o.opt.n)} pcs · ${n0(o.opt.lf)} LF — ${esc(Object.entries(o.opt.stock).map(([s, v]) => `${v} × ${isNaN(+s) ? s : ftin(+s)}`).join(", "))}${o.opt.precut ? ` + ${n0(o.opt.precut)} precut studs` : ""}</dd></div>
          <div><dt>Waste reduction</dt><dd><b class="pos">${n0(sv)} LF (${pct.toFixed(1)}%)</b>${o.naive.bf ? ` · ${n0(o.naive.bf - o.opt.bf)} BF` : ""}${oc ? ` · ${n0(oc.reuseN)} offcuts ≥ 14½" for blocking / backing (${n0(oc.reuseLF)} LF), ${n0(oc.waste)} LF short waste` : ""}</dd></div>
          <div><dt>Estimated cost</dt><dd>Not priced. Framing is priced per SF under roof in the estimate (${esc(lineRange(/^Wall, floor & roof framing/))}); no lumber unit price is assumed, so savings are material quantity only.</dd></div>
          <div><dt>Labor</dt><dd>Fewer field measurements for long members; cut lists add a staging step. Not quantified.</dd></div>
          <div><dt>Implementation</dt><dd>Order the stock mix; cut longest pieces first from each stock length per the diagram; mark and stage offcuts ≥ 14½" by wall line for blocking and backing.</dd></div>
          <div><dt>Disadvantages</dt><dd>Mixed lengths need sorting on site; member sizes${relK === "P" ? " are assumed (not on the set) and must be confirmed" : " follow the model"}.</dd></div>
          <div><dt>Required approvals</dt><dd>Framer + builder${relK === "P" ? "; member sizes by the structural engineer (sheet 1 note 22)" : ""}. No grade, species or size substitution is proposed.</dd></div>
        </dl>${extra}${svg ? `<h3 class="ws-sub3">Cutting diagram · most common patterns</h3>${svg}<div class="ws-cutkey"><span><i class="cut"></i>Cut piece</span><span><i class="reuse"></i>Offcut ≥ 14½" (reuse)</span><span><i class="waste"></i>Waste</span></div>` : ""}</section>`;
    };
    for (const k of ["studs6", "studs4", "plate6", "plate4", "rafters", "joists"]) if (OP[k]) blocks.push(card(k, OP[k], OP[k].bins && OP[k].bins.length ? cutSVG(OP[k].bins) : ""));
    const D = OP.drywall;
    const wasteN = (D.naive.sf - D.need) / D.naive.sf * 100, wasteO = (D.opt.sf - D.need) / D.opt.sf * 100;
    const dBins = [...(D.bins4 || []).map((b) => ({ ...b, len: b.len, label: `4' × ${b.len}'` })), ...(D.bins54 || []).map((b) => ({ ...b }))];
    blocks.push(`<section class="ws-card ws-opt"><header><h2>Gypsum board · walls</h2>${relB("C")}</header>
      <dl class="ws-dl">
        <div><dt>Original requirement</dt><dd>${n0(D.need)} SF of wall face (interior both sides, exterior inside face); ceilings ${n0(D.ceilingSF)} SF listed separately (${n0(D.ceilSheets)} × 4×12)</dd></div>
        <div><dt>Conventional order</dt><dd>${n0(D.naive.n)} × 4×8 (wall SF + 15% waste) · ${n0(D.naive.sf)} SF board · ${wasteN.toFixed(1)}% over wall face</dd></div>
        <div><dt>Recommended purchasing strategy</dt><dd>${n0(D.opt.n)} sheets · ${n0(D.opt.sf)} SF — ${esc(Object.entries(D.opt.stock).map(([s, v]) => `${v} × ${s}`).join(", "))} · ${wasteO.toFixed(1)}% over wall face</dd></div>
        <div><dt>Waste reduction</dt><dd><b class="pos">${n0(D.naive.n - D.opt.n)} sheets · ${n0(D.naive.sf - D.opt.sf)} SF</b>; fewer butt joints to finish. Openings are not deducted in either case.</dd></div>
        <div><dt>Estimated cost</dt><dd>Not priced separately: the estimate prices drywall per SF of finished surface, installed (${esc(lineRange(/^Drywall/))}).</dd></div>
        <div><dt>Implementation</dt><dd>Hang horizontally; 54" board on the 9' walls (two rows, no rip), 48" elsewhere; 8 / 10 / 12' lengths per wall run from the row cut lists.</dd></div>
        <div><dt>Disadvantages</dt><dd>54" board is a separate SKU to stage; longer sheets need more hands and lift access.</dd></div>
        <div><dt>Required approvals</dt><dd>Drywall contractor; fire-rated assemblies (garage separation, under-stair 1-hr per cover note 6) keep their listed board.</dd></div>
      </dl><h3 class="ws-sub3">Board allocation · most common row patterns (lengths in feet along the wall)</h3>${cutSVG(dBins, { kerf: 0, reuse: 2 })}<div class="ws-cutkey"><span><i class="cut"></i>Board piece on a wall run</span><span><i class="reuse"></i>Offcut ≥ 2' (use on short runs)</span><span><i class="waste"></i>Waste</span></div></section>`);
    return head("Material optimization", "Cutting-stock optimisation (first-fit decreasing, ⅛\" kerf) on the actual member lengths of the model. Savings are material quantities; no lumber or board prices are assumed because none are sourced.") +
      `<div class="ws-note-b">Not evaluated without product data: tile and slab layouts, wire spools, pipe stick lengths, bulk vs. single purchase, prefabrication and light-gauge steel. These need supplier package sizes and prices, which this tool does not invent.</div>` + blocks.join("");
  };

  /* ── 5–8 · recommendation tabs ── */
  VIEWS.arch = () => {
    const top = head("Architectural Intelligence Center", "House-specific recommendations from an architectural review, value engineering and the homeowner's daily experience. Each one says what the plans show now, what to change, why, what it costs and when it must be decided. Accept, reject or defer, comment, and see it in 3D — the approved drawings and the model never change.");
    const rest = `<details class="ws-more adv-legacy"><summary>Plan-check recommendations and room schedule (earlier review)</summary>` + recList((r) => r.tabs.includes("arch"), "arch") + `<h2 class="ws-sub">Room schedule · measured on the model</h2>` + roomTable() + `</details>`;
    const v = advice.view();
    return v instanceof Promise ? v.then((h) => top + h + rest) : top + v + rest;
  };
  function roomTable() {
    const OB = openingsByRoom();
    return table([{ k: "room", label: "Room" }, { k: "area", label: "Area SF", num: 1 }, { k: "clg", label: "Ceiling" }, { k: "fl", label: "Floor" }, { k: "glass", label: "Glass SF", num: 1 }, { k: "go", label: "" }],
      roomList().sort((a, b) => a.lvl - b.lvl || b.area - a.area).map((r) => ({ room: `<b>${esc(r.name)}</b> <span class="muted small">L${r.lvl}${r.n > 1 ? ` · ${r.n} areas` : ""}</span>`, area: n0(r.area), clg: `${n1(r.clg)}'${r.vaulted ? " vaulted" : ""}${r.woodClg ? " · wood T&G" : ""}`, fl: esc(Object.keys(r.finish).join(" / ")), glass: n0(OB[r.name + "|" + r.lvl]?.glass || 0), go: flyBtn([r.c[0], r.c[1], r.lvl], "Fly to") })), { cls: "rooms" }) +
      `<p class="muted small">Areas, ceilings and finishes from the room labels on sheets 3–4 as modeled ${relB("C")}. Glass SF counts windows and storefronts in walls bounding the room.</p>`;
  }
  VIEWS.luxury = () => head("Luxury home recommendations", "Owner experience items checked against what this plan already contains. Items not in the drawings are framed as questions for the owner and architect; none are priced without a quote.") +
    recList((r) => r.tabs.includes("luxury"), "luxury");

  VIEWS.elec = () => {
    const D = devices(), Wr = W();
    const byRoom = new Map();
    for (const d of D) { const e = byRoom.get(d.room) || { light: 0, rec: 0, sw: 0, fan: 0, ls: 0, lv: 0, other: 0, n: 0, types: {} }; e[DEV_FAM[d.t] || "other"]++; e.n++; e.types[d.t] = (e.types[d.t] || 0) + 1; byRoom.set(d.room, e); }
    const fam = tally(D.map((d) => DEV_FAM[d.t] || "other"));
    const circuits = sum(Wr.rows, (r) => r.circuits), cable = sum(Wr.rows, (r) => r.lf);
    const roomRows = [...byRoom.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, e]) => ({ room: `<b>${esc(roomLabel(k))}</b>`, light: e.light, rec: e.rec, sw: e.sw, fan: e.fan, ls: e.ls, lv: e.lv, n: `<b>${e.n}</b>`, det: `<span class="small muted">${esc(Object.entries(e.types).map(([t, n]) => `${n} ${DEV_LABEL[t] || t}`).join(", "))}</span>` }));
    const panels = (Wr.panelInfo || []).map((p) => {
      const cl = Object.entries(p.circuits || {}); const n = sum(cl, ([, v]) => v);
      const poles = sum(cl, ([c, v]) => (/240V|EV|Heater/.test(c) ? 2 : 1) * v);
      return { p: `<b>${esc(p.name)}</b>`, lvl: "L" + p.lvl, n, poles, det: `<span class="small">${esc(cl.map(([c, v]) => `${v} × ${c}`).join(" · "))}</span>`, rel: relB("P") };
    });
    return head("Lighting & electrical", `${D.length} devices transcribed from sheets 7 and 9–10 ${relB("V")}. Circuits, cable and panels are a proposed routing ${relB("P")}: the plan set does not locate the panel or give circuiting.`, `${ctx.showLayer ? `<button type="button" class="ws-btn" data-act="layer" data-layer="electrical">Show electrical in 3D</button>` : ""}`) +
      `<div class="ws-kpis sm">${kpi("Lighting", fam.light || 0, "cans, sconces, pendants, strips, floods")}${kpi("Receptacles", fam.rec || 0, "incl. GFI, WP, 220V, EV")}${kpi("Switches", fam.sw || 0, "incl. 3-, 4-, 5-way")}${kpi("Fans · exhaust", fam.fan || 0)}${kpi("Smoke / CO", fam.ls || 0)}${kpi("Low voltage", fam.lv || 0)}${kpi("Branch circuits (proposed)", circuits, `${n0(cable)} LF cable`)}</div>` +
      `<h2 class="ws-sub">Devices by room</h2>` + table([{ k: "room", label: "Room" }, { k: "light", label: "Lights", num: 1 }, { k: "rec", label: "Recept.", num: 1 }, { k: "sw", label: "Switches", num: 1 }, { k: "fan", label: "Fans", num: 1 }, { k: "ls", label: "Smoke/CO", num: 1 }, { k: "lv", label: "LV", num: 1 }, { k: "n", label: "Total", num: 1 }, { k: "det", label: "Detail" }], roomRows, { cls: "dev" }) +
      `<p class="muted small">Rooms are assigned by testing each symbol's position against the modeled room outlines; devices in unnamed halls and closets, or outside every room outline (exterior, patios), are grouped as such.</p>` +
      `<h2 class="ws-sub">Wire by circuit class ${relB("P")}</h2>` + table([{ k: "c", label: "Circuit class" }, { k: "g", label: "Cable" }, { k: "n", label: "Devices", num: 1 }, { k: "ck", label: "Circuits", num: 1 }, { k: "lf", label: "Cable LF", num: 1 }],
        Wr.rows.map((r) => ({ c: esc(r.cls), g: esc(r.gauge), n: r.n, ck: r.circuits, lf: n0(r.lf) })).concat(Wr.feeders.map((f) => ({ c: esc(f.cls), g: esc(f.gauge), n: "", ck: "", lf: n0(f.lf) })))) +
      `<p class="muted small">Routing chains each device type to its nearest neighbours up to a per-circuit cap, then home-runs to the assumed panel, with drops and +10% for bends and makeup. A licensed electrical designer must produce the circuiting and load calculation.</p>` +
      `<h2 class="ws-sub">Panel schedule · assumed ${relB("P")}</h2>` + table([{ k: "p", label: "Panel" }, { k: "lvl", label: "Level" }, { k: "n", label: "Circuits", num: 1 }, { k: "poles", label: "Breaker poles", num: 1 }, { k: "det", label: "Circuits by class" }, { k: "rel", label: "Reliability" }], panels) +
      `<p class="muted small">Panel locations are assumptions (Utility, L2 landing, detached garage); breaker poles count 240 V, EV and heater circuits as 2-pole. Service size, generator and EV ratings are Unresolved (see recommendations below).</p>` +
      `<h2 class="ws-sub">Recommendations & findings</h2>` + recList((r) => r.tabs.includes("elec"), "elec");
  };

  VIEWS.mep = () => {
    const F = fixtures(), pl = Q.pipeLF || {};
    const byRoom = new Map();
    for (const f of F) (byRoom.get(f.room) || byRoom.set(f.room, []).get(f.room)).push(f);
    const fxRows = [...byRoom.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, fs]) => ({ room: `<b>${esc(roomLabel(k))}</b>`, n: fs.length, list: `<span class="small">${esc(fs.map((f) => f.label).join(" · "))}</span>` }));
    const fxType = Object.entries(tally(F.map((f) => f.t))).sort((a, b) => b[1] - a[1]);
    return head("Plumbing & mechanical", `Designed rough-in: the plan set has no MEP sheets (sheet 1 note 22). Fixture locations are read from sheets 3–4 and 7 ${relB("V")}; pipe routing, sizes and HVAC are proposed ${relB("P")} and need the plumbing and mechanical designers.`, `${ctx.showLayer ? `<button type="button" class="ws-btn" data-act="layer" data-layer="plumbing">Show plumbing in 3D</button> <button type="button" class="ws-btn ghost" data-act="layer" data-layer="hvac">Show HVAC in 3D</button>` : ""}`) +
      `<div class="ws-kpis sm">${kpi("Fixtures & gas points", F.length, `${Q.plumbingFixtures} plumbing fixtures priced`)}${kpi("Supply PEX", `${n0((pl.cold || 0) + (pl.hot || 0))} LF`, `cold ${n0(pl.cold)} · hot ${n0(pl.hot)}`)}${kpi("DWV + vent", `${n0((pl.dwv || 0) + (pl.vent || 0))} LF`, `drain ${n0(pl.dwv)} · vent ${n0(pl.vent)}`)}${kpi("Gas", `${n0(pl.gas)} LF`)}${kpi("HVAC", `${Q.tons} tons`, `${(m.hvac.ahu || []).length} systems · ${Q.registers} registers`)}</div>` +
      `<div class="ws-grid2"><section class="ws-card"><h2>Pipe by system ${relB("P")}</h2>` + table([{ k: "s", label: "System" }, { k: "lf", label: "LF", num: 1 }, { k: "b", label: "Basis" }], [
        { s: "PEX cold (¾\" trunk / ½\" branches)", lf: n0(pl.cold), b: "home-runs from an assumed manifold" }, { s: "PEX hot", lf: n0(pl.hot), b: "from the tankless W.H." }, { s: "PVC DWV (3\" / 2\" / 1½\")", lf: n0(pl.dwv), b: "under-slab to the aerobic septic" }, { s: "Vents", lf: n0(pl.vent), b: "through roof" }, { s: "Gas (black iron / CSST)", lf: n0(pl.gas), b: "range, grill, fireplaces, W.H., pool, generator" },
      ]) + `</section><section class="ws-card"><h2>HVAC systems ${relB("P")}</h2>` + table([{ k: "id", label: "System" }, { k: "lvl", label: "Air handler" }, { k: "t", label: "Tons", num: 1 }, { k: "s", label: "Serves" }],
        (m.hvac.ahu || []).map((a) => ({ id: `<b>${esc(a.id)}</b>`, lvl: "L" + a.lvl, t: a.tons, s: esc(a.serves) }))) +
      `<p class="muted small">${(m.hvac.condensers || []).length} condenser pads (sheet 3) ${relB("V")} · ${n0(Q.ductLF)} LF trunk · ${n0(Q.flexLF)} LF flex · ${Q.registers} registers. Tonnage is assumed; sizing must come from Manual J / S / D.</p></section></div>` +
      `<h2 class="ws-sub">Fixtures by room</h2>` + table([{ k: "room", label: "Room" }, { k: "n", label: "Count", num: 1 }, { k: "list", label: "Fixtures" }], fxRows) +
      `<p class="muted small">By type: ${esc(fxType.map(([t, n]) => `${n} ${FIX_LABEL[t] || t}`).join(" · "))}.</p>` +
      `<h2 class="ws-sub">Recommendations</h2>` + recList((r) => r.tabs.includes("mep"), "mep");
  };

  /* ── 9 · conflicts ── */
  VIEWS.conflicts = () => {
    const qc = QC();
    const passing = qc.filter((q) => q.sev === "ok");
    const cannot = [
      ["Structural beams vs. HVAC ductwork", "No structural framing plan and no duct design in the set (sheet 1 note 22)."],
      ["Plumbing vs. floor joists", "Floor framing is by others; the I-joist layout on the model is assumed."],
      ["Recessed lights vs. framing", "Can positions are verified (sheets 9–10); joist and rafter layout is assumed."],
      ["Shower fixtures vs. wall framing", "No plumbing drawings; valve heights and wall depths are not set."],
      ["Equipment maintenance clearances", "Air-handler and water-heater locations are assumed or closet-only."],
      ["Roofing and drainage", "Gutters and downspouts are not drawn on sheet 7."],
    ];
    return head("Construction conflict detection", "Checks of the drawings against each other and against the model. Every item was checked by eye against the plan set; the framing check runs live on the model.") +
      `<div class="ws-kpis sm">${kpi("Conflicts", qc.filter((q) => q.sev === "conflict").length, "found on the model", "crit")}${kpi("Requiring verification", qc.filter((q) => q.sev === "review").length, "code / documents", "warn")}${kpi("Passing", passing.length, "checked on the sheets", "ok")}</div>` +
      recList((r) => r.tabs.includes("conflicts"), "conflicts") +
      `<h2 class="ws-sub">Passing checks</h2><ul class="ws-pass">${passing.map((q) => `<li><span class="ws-tag ok">Pass</span><div><b>${esc(q.title)}</b> <span class="muted small">${esc(q.area)}</span> ${relB(q.rel)}<p class="small">${esc(q.detail)}</p><p class="muted small">Evidence: ${esc(q.ev)}</p></div>${flyBtn(q.where, "Fly to")}</li>`).join("")}</ul>` +
      `<h2 class="ws-sub">Coordination that cannot be checked with this set</h2>` + table([{ k: "a", label: "Check" }, { k: "b", label: "Why not" }, { k: "r", label: "Reliability" }], cannot.map(([a, b]) => ({ a: `<b>${esc(a)}</b>`, b: esc(b), r: relB("U") })));
  };

  /* ── 10 · procurement ── */
  function procItems() {
    const { opt } = st(), R = price(opt), OP = O(), Wr = W(), D = devices(), F = fixtures();
    const rows = [];
    for (const it of R.L) { const tr = traceOf(it); rows.push({ id: "L-" + slug(it.name), kind: "Estimate line", item: it.name, qty: it.qty, unit: it.unit, src: tr.sheet, rel: tr.rel, rate: it.rate, est: it.est, div: it.div }); }
    const B = (id, item, qty, unit, src, relK, within) => rows.push({ id: "B-" + id, kind: "Material", item, qty, unit, src, rel: relK, within });
    for (const [k, dim] of [["studs6", 6], ["studs4", 4]]) { const o = OP[k]; if (!o) continue; if (o.opt.precut) B(k + "-precut", `2x${dim} precut studs (92⅝ / 104⅝ / 116⅝")`, o.opt.precut, "ea", "Model members (optimized order)", dim === 6 ? "P" : "C", "Wall, floor & roof framing"); for (const [L, n] of Object.entries(o.opt.stock)) B(`${k}-${L}`, `2x${dim} × ${L}'`, n, "ea", "Cutting schedule (Material Optimization)", dim === 6 ? "P" : "C", "Wall, floor & roof framing"); }
    for (const [k, dim] of [["plate6", 6], ["plate4", 4]]) if (OP[k]) B(k, `2x${dim} plate stock × 16'`, OP[k].opt.n, "ea", "Cutting schedule", "C", "Wall, floor & roof framing");
    if (OP.rafters) for (const [L, n] of Object.entries(OP.rafters.opt.stock)) B("raf-" + L, `2x10 rafter × ${L}' (size assumed)`, n, "ea", "Cutting schedule", "P", "Wall, floor & roof framing");
    if (OP.joists) for (const [L, n] of Object.entries(OP.joists.opt.stock)) B("joi-" + L, `11⅞" I-joist × ${L}' (assumed)`, n, "ea", "Cutting schedule", "P", "Wall, floor & roof framing");
    B("headers", "Headers (sizes per IRC R602.7, not drawn)", Q.headers, "ea", "Sheet 11 detail 25", "U", "Wall, floor & roof framing");
    B("sheathing", "Wall sheathing w/ integral WRB, 4×8", Math.ceil(((Q.stoneSF || 0) + (Q.sidingSF || 0)) * 1.08 / 32), "sheets", "Sheet 10; exterior wall face + 8%", "C", "Wall, floor & roof framing");
    for (const [s, n] of Object.entries(OP.drywall.opt.stock)) B("gyp-" + slug(s), `½" gypsum board ${s}`, n, "sheets", "Board allocation (Material Optimization)", "C", "Drywall · level 4/5");
    B("gyp-ceil", "½\" sag-resistant ceiling board 4×12", OP.drywall.ceilSheets, "sheets", "Ceilings measured + 8%", "C", "Drywall · level 4/5");
    B("batt", "Glass fiber wall batts (R per IECC R402.1.3)", Math.round(Q.battSF), "SF", "Sheet 10", "C", "Wall insulation");
    B("attic", "Attic insulation over ceilings (vented attic)", Math.round(Q.atticSF || 0), "SF", "Cover note 7", "C", "Attic insulation");
    for (const [t, n] of Object.entries(tally(D.map((d) => d.t))).sort((a, b) => b[1] - a[1])) B("dev-" + t, DEV_LABEL[t] || t, n, "ea", "Sheets 7, 9–10 symbols", "V", /light|can|sconce|pendant|chandelier|linear|ucl|toekick|flush|panel|flood/.test(t) ? "Light fixtures allowance" : "Service, rough & devices");
    for (const [g, lf] of Object.entries(Wr.rows.reduce((o, r) => ((o[r.gauge] = (o[r.gauge] || 0) + r.lf), o), {}))) B("wire-" + slug(g), `Cable ${g}`, lf, "LF", "Proposed routing (Lighting & Electrical)", "P", "Service, rough & devices");
    for (const [t, n] of Object.entries(tally(F.map((f) => f.t)))) B("fix-" + t, FIX_LABEL[t] || t, n, "ea", "Sheets 3–4, 7 fixture symbols", "V", "Fixtures & trim allowance (luxury)");
    const pl = Q.pipeLF || {};
    for (const [k, l] of [["cold", "PEX cold"], ["hot", "PEX hot"], ["dwv", "PVC DWV"], ["vent", "PVC vent"], ["gas", "Gas piping"]]) B("pipe-" + k, l, Math.round(pl[k] || 0), "LF", "Designed rough-in", "P", k === "gas" ? "Tankless WH, softener, recirc, gas piping" : "Rough-in + set fixtures");
    for (const a of m.hvac.ahu || []) B("hp-" + slug(a.id), `Heat-pump system ${a.id} (${a.tons} T, assumed)`, 1, "system", "Assumed zoning; Manual J/S required", "P", "Heat pumps + air handlers + ductwork");
    B("reg", "Supply registers", Q.registers, "ea", "Designed rough-in", "P", "Heat pumps + air handlers + ductwork");
    B("duct", "Supply trunk duct", Math.round(Q.ductLF), "LF", "Designed rough-in (Manual D)", "P", "Heat pumps + air handlers + ductwork");
    B("flex", "Flex runouts R-8", Math.round(Q.flexLF), "LF", "Designed rough-in", "P", "Heat pumps + air handlers + ductwork");
    return rows;
  }
  const quoteOf = (id) => (store.get(K.proc, {})[id] || null);
  const verified = (q) => !!(q && +q.price > 0 && q.source && q.date);
  VIEWS.procure = () => {
    const { tier } = st(), rows = procItems(), Qs = store.get(K.proc, {});
    const q = ui.procQ.toLowerCase();
    const L = rows.filter((r) => (ui.procF === "all" || (ui.procF === "line" && r.kind === "Estimate line") || (ui.procF === "mat" && r.kind === "Material") || (ui.procF === "ver" && verified(Qs[r.id])) || (ui.procF === "unv" && !verified(Qs[r.id]))) && (!q || r.item.toLowerCase().includes(q)));
    const ver = rows.filter((r) => verified(Qs[r.id])), quoted = sum(ver, (r) => r.qty * +Qs[r.id].price);
    const strat = (r, t) => (r.rate ? usd(r.qty * r.rate[t]) : `<span class="muted small">in “${esc(r.within)}”</span>`);
    const out = L.map((r) => {
      const qq = Qs[r.id]; const v = verified(qq);
      return { _id: r.id, item: `<b>${esc(r.item)}</b>${r.est ? " " + allowB() : ""}<div class="muted small">${esc(r.kind)} · ${esc(r.src)}</div>`, qty: `${n0(r.qty)} <span class="muted small">${esc(r.unit)}</span>`, rel: relB(r.rel), s1: strat(r, 0), s2: strat(r, 1), s3: strat(r, 2),
        quote: qq && (qq.supplier || +qq.price > 0) ? `<div>${esc(qq.supplier || "—")}${qq.sku ? ` · ${esc(qq.sku)}` : ""}</div><div class="small">${+qq.price > 0 ? `${usd(+qq.price)} / ${esc(r.unit)} · ext ${usd(r.qty * +qq.price)}` : "no price"}${qq.date ? ` · ${esc(qq.date)}` : ""}</div>` : `<span class="muted small">Supplier, SKU, unit price, date — empty</span>`,
        stt: (v ? `<span class="ws-tag ok">Verified</span><div class="muted small">${esc(qq.source)}</div>` : `<span class="ws-tag warn">Unverified — needs quote</span>`) + `<div><button type="button" class="ws-btn sm ghost" data-act="quote" data-id="${esc(r.id)}">${qq ? "Edit quote" : "Enter quote"}</button></div>` };
    });
    void tier;
    return head("Regional pricing & procurement", `What must be bought, from the estimate lines and the bill of materials. No supplier, SKU, price, availability or lead time is filled in by this tool: those come from your quotes. A row is <b>Verified</b> only when a quote, its source and the date verified are entered.`,
      `<button type="button" class="ws-btn" data-act="csv-proc">Export CSV</button>`) +
      `<div class="ws-kpis sm">${kpi("Items to buy", rows.length, `${rows.filter((r) => r.kind === "Estimate line").length} estimate lines · ${rows.filter((r) => r.kind === "Material").length} material rows`)}${kpi("Verified quotes", `${ver.length} / ${rows.length}`, "entered by you", ver.length ? "ok" : "")}${kpi("Quoted value", quoted ? usd(quoted) : "—", "sum of verified rows (user-entered)")}</div>
      <div class="ws-note-b">The three strategy columns are the estimate's <b>cost-guide unit-rate ranges</b> — low → <i>lowest responsible</i>, typical → <i>balanced</i>, high → <i>premium</i> — × quantity. They are not supplier pricing. Material rows are priced inside the estimate line named in the column.</div>
      <div class="ws-tools"><label class="ws-search"><span class="sr">Search items</span><input type="search" data-in="procQ" placeholder="Search items" value="${esc(ui.procQ)}"></label>
        <label>Show <select data-in="procF">${[["all", "All"], ["line", "Estimate lines"], ["mat", "Material (BOM)"], ["unv", "Unverified"], ["ver", "Verified"]].map(([v, l]) => `<option value="${v}" ${ui.procF === v ? "selected" : ""}>${l}</option>`).join("")}</select></label><span class="muted small">${L.length} rows</span></div>` +
      table([{ k: "item", label: "Item" }, { k: "qty", label: "Qty", num: 1 }, { k: "rel", label: "Qty reliability" }, { k: "s1", label: "Lowest responsible<br><span class='muted'>low</span>", num: 1 }, { k: "s2", label: "Balanced<br><span class='muted'>typical</span>", num: 1 }, { k: "s3", label: "Premium<br><span class='muted'>high</span>", num: 1 }, { k: "quote", label: "Quote (user-entered)" }, { k: "stt", label: "Status" }], out, { cls: "proc" });
  };
  function quoteDrawer(id) {
    const r = procItems().find((x) => x.id === id); if (!r) return;
    const qq = quoteOf(id) || {};
    const f = (k, l, type = "text", extra = "") => `<label>${l}<input type="${type}" name="${k}" value="${esc(qq[k] ?? "")}" ${extra}></label>`;
    openDrawer(`<div class="ws-dh"><span class="eyebrow">Quote · ${esc(r.kind)}</span><button type="button" class="ws-x" data-act="drawer-close" aria-label="Close">✕</button></div>
      <h2>${esc(r.item)}</h2><p class="muted small">Required: ${n0(r.qty)} ${esc(r.unit)} · ${esc(r.src)}</p>
      <form class="ws-form" data-form="quote" data-id="${esc(id)}">
        ${f("supplier", "Supplier")}${f("location", "Supplier location")}${f("manufacturer", "Manufacturer")}${f("sku", "Product / model / SKU")}
        ${f("price", `Unit price (per ${esc(r.unit)})`, "number", 'min="0" step="0.01"')}${f("pkg", "Package quantity")}${f("lead", "Lead time (as quoted)")}${f("delivery", "Delivery cost", "number", 'min="0" step="0.01"')}
        ${f("source", "Quote source / link / quote no.")}${f("date", "Date verified", "date")}
        <label class="full">Notes<textarea name="notes" rows="2">${esc(qq.notes || "")}</textarea></label>
        <p class="muted small full">Status becomes <b>Verified</b> when unit price, source and date verified are all filled. Saved in this browser; each save is recorded in the decision log.</p>
        <div class="ws-row full"><button type="submit" class="ws-btn primary">Save quote</button>${qq.supplier || qq.price ? `<button type="button" class="ws-btn ghost" data-act="quote-clear" data-id="${esc(id)}">Clear quote</button>` : ""}</div>
      </form>`);
  }
  function procCSV() {
    const rows = procItems(), Qs = store.get(K.proc, {});
    const out = [["Kind", "Item", "Qty", "Unit", "Source", "Qty reliability", "Lowest responsible (cost-guide low)", "Balanced (cost-guide typical)", "Premium (cost-guide high)", "Priced within", "Supplier", "Location", "Manufacturer", "SKU", "Unit price (user quote)", "Package qty", "Lead time", "Delivery", "Quote source", "Date verified", "Status"]];
    for (const r of rows) { const q = Qs[r.id] || {}; out.push([r.kind, r.item, r.qty, r.unit, r.src, REL[r.rel][0], r.rate ? Math.round(r.qty * r.rate[0]) : "", r.rate ? Math.round(r.qty * r.rate[1]) : "", r.rate ? Math.round(r.qty * r.rate[2]) : "", r.within || "", q.supplier, q.location, q.manufacturer, q.sku, q.price, q.pkg, q.lead, q.delivery, q.source, q.date, verified(q) ? "Verified" : "Unverified — needs quote"]); }
    download(`furney-procurement-${today()}.csv`, out.map((r) => r.map(csvCell).join(",")).join("\n"));
  }

  /* ── 11 · budget & ledgers ── */
  const LEDGERS = [["commit", "Commitments", "Approved contracts and subcontracts"], ["po", "Purchase orders", "Issued POs (link to a commitment if it is part of one)"], ["inv", "Invoices", "Received invoices — actual cost"], ["pay", "Payments", "Payments made against invoices"]];
  const ledger = () => { const L = store.get(K.ledger, null); return L && typeof L === "object" ? { commit: [], po: [], inv: [], pay: [], ...L } : { commit: [], po: [], inv: [], pay: [] }; };
  function rollup() {
    const { opt, tier } = st(), R = price(opt), Lg = ledger();
    const live = (a) => a.filter((e) => !e.void);
    const divs = R.divs.map((d) => d.div).concat(["General conditions, fee & contingency"]);
    const est = Object.fromEntries(R.divs.map((d) => [d.div, d.v[tier]])); est["General conditions, fee & contingency"] = R.total[tier] - R.direct[tier];
    const rows = divs.map((div) => {
      const c = sum(live(Lg.commit).filter((e) => e.div === div), (e) => e.amount);
      const poFree = sum(live(Lg.po).filter((e) => e.div === div && !e.link), (e) => e.amount); // POs not under a commitment are commitments themselves
      const committed = c + poFree;
      const inv = sum(live(Lg.inv).filter((e) => e.div === div), (e) => e.amount);
      const paid = sum(live(Lg.pay).filter((e) => e.div === div), (e) => e.amount);
      const proj = Math.max(est[div] || 0, committed, inv);
      return { div, est: est[div] || 0, committed, inv, paid, ctc: proj - inv, proj, varc: proj - (est[div] || 0) };
    });
    const T = (k) => sum(rows, (r) => r[k]);
    return { R, tier, rows, tot: { est: T("est"), committed: T("committed"), inv: T("inv"), paid: T("paid"), ctc: T("ctc"), proj: T("proj"), varc: T("varc") } };
  }
  VIEWS.budget = () => {
    const { R, tier, rows, tot } = rollup(), { opt } = st(), Lg = ledger();
    const allowT = sum(R.L.filter((it) => it.est), (it) => it.qty * it.rate[tier]);
    const byStage = new Array(10).fill(0); for (const it of R.L) byStage[it.stage] += it.qty * it.rate[tier];
    const OP = O(); const lfSaved = sum(Object.values(OP).filter((o) => o.naive.lf != null), (o) => o.naive.lf - o.opt.lf);
    const lt = ui.ledgerTab, entries = Lg[lt] || [];
    const divOpts = rows.map((r) => `<option>${esc(r.div)}</option>`).join("");
    const linkable = lt === "po" ? Lg.commit : lt === "inv" ? Lg.po.concat(Lg.commit) : lt === "pay" ? Lg.inv : [];
    const linkOpts = linkable.filter((e) => !e.void).map((e) => `<option value="${esc(e.id)}">${esc(e.ref || e.id)} · ${esc(e.vendor)} · ${usd(e.amount)}</option>`).join("");
    return head("Budget & financial tracking", `Estimate (${TIER[tier].toLowerCase()} tier, cost-guide ranges) against your commitments, purchase orders, invoices and payments. The four ledgers are kept separately so nothing is counted twice.`, `<button type="button" class="ws-btn" data-act="csv-budget">Export CSV</button>`) +
      `<div class="ws-kpis">${kpi("Total estimated cost", ctx.money(R.total[tier]), `${ctx.money(R.total[0])} – ${ctx.money(R.total[2])} range`, "hero")}${kpi("Direct cost", ctx.money(R.direct[tier]), "materials + labor + subcontract (not split in the cost guides)")}${kpi("General conditions", ctx.money(R.gc[tier]))}${kpi("Soft costs", ctx.money(R.soft[tier]), opt.soft ? "architect & design fees" : "excluded")}${kpi("Builder fee", ctx.money(R.fee[tier]), `${opt.fee}%`)}${kpi("Contingency", ctx.money(R.cont[tier]), `${opt.cont}%`)}${kpi("Escalation", ctx.money(R.esc[tier]), `${opt.esc}%`)}${kpi("Allowances", ctx.money(allowT), "need bids / selections")}${kpi("Cost per SF", usd(R.total[tier] / R.living), `${n0(R.living)} SF living`)}
        ${kpi("Committed", ctx.money(tot.committed), "commitments + POs outside a commitment")}${kpi("Actual (invoiced)", ctx.money(tot.inv), `paid ${ctx.money(tot.paid)}`)}${kpi("Cost to complete", ctx.money(tot.ctc))}${kpi("Projected final", ctx.money(tot.proj), tot.varc ? `${tot.varc > 0 ? "+" : "−"}${ctx.money(Math.abs(tot.varc))} vs. estimate` : "on estimate", tot.varc > 0 ? "warn" : "")}${kpi("Optimization savings", `${n0(lfSaved)} LF lumber`, "quantity only; not priced")}</div>
      <p class="muted small">Not shown because not separable in the estimate: material vs. labor, equipment, delivery and taxes. Permits and engineering sit in the “Engineering, survey, permits & testing” allowance.</p>
      <h2 class="ws-sub">By division</h2>` +
      table([{ k: "div", label: "Division" }, { k: "est", label: "Estimate", num: 1 }, { k: "committed", label: "Committed", num: 1 }, { k: "inv", label: "Invoiced", num: 1 }, { k: "paid", label: "Paid", num: 1 }, { k: "ctc", label: "Cost to complete", num: 1 }, { k: "proj", label: "Projected final", num: 1 }, { k: "varc", label: "Variance", num: 1 }],
        rows.map((r) => ({ div: `<b>${esc(r.div)}</b>`, est: usd(r.est), committed: r.committed ? usd(r.committed) : "—", inv: r.inv ? usd(r.inv) : "—", paid: r.paid ? usd(r.paid) : "—", ctc: usd(r.ctc), proj: usd(r.proj), varc: r.varc ? `<b class="${r.varc > 0 ? "neg" : "pos"}">${r.varc > 0 ? "+" : "−"}${usd(Math.abs(r.varc))}</b>` : "—" }))
          .concat([{ div: "<b>Total</b>", est: `<b>${usd(tot.est)}</b>`, committed: `<b>${usd(tot.committed)}</b>`, inv: `<b>${usd(tot.inv)}</b>`, paid: `<b>${usd(tot.paid)}</b>`, ctc: `<b>${usd(tot.ctc)}</b>`, proj: `<b>${usd(tot.proj)}</b>`, varc: tot.varc ? `<b>${usd(tot.varc)}</b>` : "—" }]), { cls: "budget" }) +
      `<p class="muted small">Projected final per division = the larger of estimate, committed and invoiced. Cost to complete = projected final − invoiced. Payments do not add cost; they reduce what is owed.</p>
      <div class="ws-grid2"><section class="ws-card"><h2>By phase · ${TIER[tier]} direct cost</h2><div class="ws-bars">${byStage.map((v, i) => `<div class="ws-barr"><span class="lb">${esc(STAGE_NAMES[i])}</span><span class="tr"><i style="width:${((100 * v) / Math.max(...byStage)).toFixed(1)}%"></i></span><span class="v">${ctx.money(v)}</span></div>`).join("")}</div></section>
      <section class="ws-card"><h2>By category</h2><div class="ws-bars">${Object.entries(R.L.reduce((o, it) => ((o[CATEGORY_OF_DIV[it.div] || "Other"] = (o[CATEGORY_OF_DIV[it.div] || "Other"] || 0) + it.qty * it.rate[tier]), o), {})).sort((a, b) => b[1] - a[1]).map(([k, v], i, A) => `<div class="ws-barr"><span class="lb">${esc(k)}</span><span class="tr"><i style="width:${((100 * v) / A[0][1]).toFixed(1)}%"></i></span><span class="v">${ctx.money(v)}</span></div>`).join("")}</div>
      <p class="muted small">By room and by floor are not available: the estimate is priced for the whole house, not per room.</p></section></div>
      <h2 class="ws-sub">Ledgers</h2>
      <div class="ws-filter">${LEDGERS.map(([k, l]) => `<button type="button" class="ws-chip" data-act="ledgertab" data-l="${k}" aria-pressed="${lt === k}">${l} <span>${(Lg[k] || []).filter((e) => !e.void).length}</span></button>`).join("")}</div>
      <form class="ws-form ledger" data-form="ledger" data-l="${lt}">
        <label>Division<select name="div" required>${divOpts}</select></label>
        <label>Vendor / payee<input name="vendor" required maxlength="80"></label>
        <label>Reference no.<input name="ref" maxlength="40" placeholder="${lt === "po" ? "PO-001" : lt === "inv" ? "INV-001" : lt === "pay" ? "Check / ACH" : "Contract no."}"></label>
        <label>Amount ($)<input name="amount" type="number" min="0.01" step="0.01" required></label>
        <label>Date<input name="date" type="date" value="${today()}" required></label>
        ${linkable.length ? `<label>${lt === "pay" ? "Against invoice" : lt === "inv" ? "Against PO / commitment" : "Under commitment"}<select name="link"><option value="">${lt === "pay" ? "Select invoice" : "None"}</option>${linkOpts}</select></label>` : ""}
        <label class="full">Description<input name="desc" maxlength="160"></label>
        <div class="ws-row full"><button type="submit" class="ws-btn primary">Add to ${esc(LEDGERS.find((x) => x[0] === lt)[1].toLowerCase())}</button><span class="ws-ferr" role="alert"></span></div>
      </form>` +
      table([{ k: "date", label: "Date" }, { k: "ref", label: "Ref" }, { k: "div", label: "Division" }, { k: "vendor", label: "Vendor" }, { k: "desc", label: "Description" }, { k: "link", label: "Linked to" }, { k: "amt", label: "Amount", num: 1 }, { k: "by", label: "Entered by" }, { k: "x", label: "" }],
        entries.map((e) => ({ date: esc(e.date), ref: esc(e.ref || "—"), div: esc(e.div), vendor: esc(e.vendor), desc: esc(e.desc || ""), link: e.link ? esc(linkLabel(e.link)) : "—", amt: e.void ? `<s>${usd(e.amount)}</s> <span class="ws-tag crit">Void</span>` : usd(e.amount), by: `<span class="small">${esc(e.roleLabel)} · ${esc(fmtTs(e.ts))}</span>`, x: e.void ? "" : `<button type="button" class="ws-btn sm ghost" data-act="void" data-l="${lt}" data-id="${esc(e.id)}">Void</button>` })),
        { empty: "No entries yet." }) + `<p class="muted small">Entries are never deleted; voiding keeps the record and removes it from the totals. Ledger changes are recorded in the decision log.</p>`;
  };
  const findEntry = (id) => { const L = ledger(); for (const k of Object.keys(L)) { const e = L[k].find((x) => x.id === id); if (e) return e; } return null; };
  const linkLabel = (id) => { const e = findEntry(id); return e ? [e.ref, e.vendor, usd(e.amount)].filter(Boolean).join(" · ") : id; };

  /* ── 12 · schedule ── */
  VIEWS.schedule = () => {
    const { opt, tier } = st(), R = price(opt), cf = ctx.cashFlow(R, tier);
    const S = ctx.SCHEDULE, end = cf.end, months = cf.months;
    const Wd = 980, lx = 200, rowH = 30, top = 28, gw = Wd - lx - 64, X = (mo) => lx + (mo / months) * gw, NR = S.length + 1;
    const byStage = new Array(10).fill(0); for (const it of R.L) byStage[it.stage] += it.qty * it.rate[tier];
    const grid = Array.from({ length: months + 1 }, (_, i) => `<line x1="${X(i)}" x2="${X(i)}" y1="${top - 6}" y2="${top + NR * rowH}" class="g"/><text x="${X(i)}" y="${top - 10}" class="ax">${i}</text>`).join("");
    const bars = S.map(([a, b], i) => `<g><text x="0" y="${top + i * rowH + 19}" class="sl">${String(i).padStart(2, "0")} ${esc(STAGE_NAMES[i])}</text><rect x="${X(a)}" y="${top + i * rowH + 7}" width="${Math.max(3, X(b) - X(a))}" height="16" rx="4" class="bar"><title>${esc(STAGE_NAMES[i])}: month ${a}–${b} · ${ctx.money(byStage[i])} direct</title></rect><text x="${X(b) + 6}" y="${top + i * rowH + 19}" class="bv">${ctx.money(byStage[i])}</text></g>`).join("");
    const arrows = DEPS.map(([p, s]) => { const xs = X(S[s][0]), xa = Math.min(X(S[p][1]), xs), y1 = top + p * rowH + 23, y2 = top + s * rowH + 7; return `<path d="M${xa} ${y1} V ${y1 + 4} H ${xs} V ${y2}" class="dep"><title>${esc(STAGE_NAMES[s])} follows ${esc(STAGE_NAMES[p])}${S[s][0] < S[p][1] ? " (overlapping start)" : ""}</title></path>`; }).join("");
    const IX = { found: S[1][0] + (S[1][1] - S[1][0]) * 0.6, frame: S[4][1] - 0.35, rough: S[4][1], insul: S[5][1], final: S[9][1] };
    const iy = top + S.length * rowH + 15;
    const insp = `<text x="0" y="${iy + 4}" class="sl">Inspections</text>` + INSPECT.map((ins, k) => { const x = X(IX[ins.id]); return `<g><path d="M${x} ${iy - 7} l7 7 l-7 7 l-7 -7z" class="insp"><title>Inspection ${k + 1}: ${esc(ins.name)} — ${esc(ins.what)}</title></path><text x="${x}" y="${iy - 10}" class="ax">${k + 1}</text></g>`; }).join("");
    const gantt = `<svg class="ws-gantt" viewBox="0 0 ${Wd} ${top + NR * rowH + 6}" role="img" aria-label="Construction schedule Gantt chart, ${end} months">${grid}${arrows}${bars}${insp}</svg>`;
    // cumulative cost curve
    const Hc = 240, pb = 28, pl = 64, cw = Wd - pl - 20, maxC = cf.cum[months] || 1, Xc = (mo) => pl + (mo / months) * cw, Yc = (v) => Hc - pb - (v / maxC) * (Hc - pb - 14);
    const pts = cf.cum.map((v, i) => `${Xc(i).toFixed(1)},${Yc(v).toFixed(1)}`).join(" ");
    const yt = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${pl}" x2="${Wd - 20}" y1="${Yc(maxC * f)}" y2="${Yc(maxC * f)}" class="g"/><text x="${pl - 8}" y="${Yc(maxC * f) + 4}" class="ay">${ctx.money(maxC * f)}</text>`).join("");
    const dots = cf.cum.map((v, i) => `<circle cx="${Xc(i)}" cy="${Yc(v)}" r="9" class="hit"><title>Month ${i}: ${usd(v)} cumulative${i ? ` · ${usd(v - cf.cum[i - 1])} this month` : ""}</title></circle><circle cx="${Xc(i)}" cy="${Yc(v)}" r="3.5" class="pt"/>`).join("");
    const curve = `<svg class="ws-curve" viewBox="0 0 ${Wd} ${Hc}" role="img" aria-label="Cumulative cost by month">${yt}${Array.from({ length: months + 1 }, (_, i) => `<text x="${Xc(i)}" y="${Hc - 8}" class="ax">${i}</text>`).join("")}<polyline points="${pts}" class="line"/>${dots}</svg>`;
    return head("Construction schedule", `${end}-month schedule model from the estimate (10 overlapping stages) ${relB("P")}. Durations are a planning model for a ~9,250 SF Hill Country custom home, not the builder's schedule.`) +
      `<section class="ws-card"><h2>Gantt · stages, dependencies and inspections</h2><div class="ws-scrollx">${gantt}</div><div class="ws-cutkey"><span><i class="bar"></i>Stage window (months)</span><span><i class="dep"></i>Follows (finish → start; overlaps allowed)</span><span><i class="insp"></i>Typical inspection (IRC R109, confirm with the AHJ)</span></div></section>
      <section class="ws-card"><h2>Cumulative cost · ${TIER[tier]} tier, incl. GC, fee and contingency spread evenly</h2><div class="ws-scrollx">${curve}</div><p class="muted small">Each line's cost is spread evenly across its stage window (estimate.js cashFlow). Hover a point for the month's spend.</p></section>
      <div class="ws-grid2"><section class="ws-card"><h2>Stages</h2>` + table([{ k: "s", label: "Stage" }, { k: "w", label: "Months" }, { k: "d", label: "Duration", num: 1 }, { k: "c", label: "Direct cost", num: 1 }], S.map(([a, b], i) => ({ s: esc(STAGE_NAMES[i]), w: `${a} – ${b}`, d: `${n1(b - a)} mo`, c: ctx.money(byStage[i]) }))) + `</section>
      <section class="ws-card"><h2>Inspections · typical sequence</h2><ol class="ws-ol">${INSPECT.map((i) => `<li><b>${esc(i.name)}</b> <span class="muted small">during ${esc(STAGE_NAMES[i.stage])}</span><div class="small">${esc(i.what)}</div></li>`).join("")}</ol><p class="muted small">Generic IRC R109 sequence; the AHJ (Comal County / City of New Braunfels ETJ) sets the actual inspections.</p></section></div>
      <section class="ws-card"><h2>Monthly spend</h2>` + table([{ k: "m", label: "Month" }, { k: "s", label: "Spend", num: 1 }, { k: "c", label: "Cumulative", num: 1 }], cf.cum.slice(1).map((v, i) => ({ m: i + 1, s: usd(v - cf.cum[i]), c: usd(v) })), { cls: "compact" }) + `</section>`;
  };

  /* ── 13 · installer packages ── */
  function tradePackages() {
    const OP = O(), Wr = W(), D = devices(), F = fixtures(), qc = QC();
    const qcBy = (re) => qc.filter((q) => re.test(q.area)).map((q) => ({ t: q.title, s: q.sev, rel: q.rel, ev: q.ev }));
    const mat = (item, qty, unit, src, relK) => ({ item, qty, unit, src, rel: relK });
    const dev = (types) => Object.entries(tally(D.filter((d) => types.includes(d.t)).map((d) => d.t))).map(([t, n]) => mat(DEV_LABEL[t] || t, n, "ea", "Sheets 7, 9–10", "V"));
    const pl = Q.pipeLF || {};
    return [
      { id: "trade-framing", name: "Framing", sheets: "3, 4, 7, 10, 11", inspect: ["found", "frame"], hl: ["framing"], layer: "framing",
        mats: [mat("2x6 exterior studs (size assumed)", OP.studs6?.pieces, "pcs", "Model; sheet 10 \"2\"x_\" @ 16\"\"", "P"), mat("2x4 interior studs @ 16\"", OP.studs4?.pieces, "pcs", "Model", "C"), mat("Plates (bottom + double top)", Math.round(Q.plateLF), "LF", "Model; ½\"×10\" anchor bolts @ 6'-0\" (sheet 10)", "C"), mat("Headers (size per IRC R602.7)", Q.headers, "ea", "Sheet 11 detail 25", "U"), mat("Rafters @ 24\" (2x10 assumed)", Q.rafters, "ea", "Model", "P"), mat("11⅞\" I-joists @ 16\" (assumed)", Q.joists, "ea", "Model", "P"), mat("Wall sheathing w/ integral WRB 4×8", Math.ceil(((Q.stoneSF || 0) + (Q.sidingSF || 0)) * 1.08 / 32), "sheets", "Sheet 10", "C")],
        checks: [...qcBy(/^Framing/), { t: "Cut lists and offcut reuse per Material Optimization", s: "info" }] },
      { id: "trade-electrical", name: "Electrical & low voltage", sheets: "7, 9, 10, 11 (symbols legend)", inspect: ["found", "rough", "final"], hl: ["elec", "lights", "lowvolt", "generator"], layer: "electrical",
        mats: [...dev(DEV.light), ...dev(DEV.rec), ...dev(DEV.sw), ...dev(DEV.fan), ...dev(DEV.ls), ...dev(DEV.lv)].concat(Object.entries(Wr.rows.reduce((o, r) => ((o[r.gauge] = (o[r.gauge] || 0) + r.lf), o), {})).map(([g, lf]) => mat(`Cable ${g}`, lf, "LF", "Proposed routing", "P"))),
        checks: [...qcBy(/GFCI|Receptacles|Smoke|CO alarms|Ventilation/), { t: "Panel locations are assumed — confirm with the electrical designer before rough-in", s: "review" }] },
      { id: "trade-plumbing", name: "Plumbing & gas", sheets: "3, 4, 7 (hose bibs)", inspect: ["found", "rough", "final"], hl: ["plumb", "plumbmisc", "plumbfix"], layer: "plumbing",
        mats: Object.entries(tally(F.map((f) => f.t))).map(([t, n]) => mat(FIX_LABEL[t] || t, n, "ea", "Sheets 3–4, 7", "V")).concat([mat("PEX cold", Math.round(pl.cold || 0), "LF", "Designed rough-in", "P"), mat("PEX hot", Math.round(pl.hot || 0), "LF", "Designed rough-in", "P"), mat("PVC DWV", Math.round(pl.dwv || 0), "LF", "Designed rough-in", "P"), mat("Vents", Math.round(pl.vent || 0), "LF", "Designed rough-in", "P"), mat("Gas piping", Math.round(pl.gas || 0), "LF", "Designed rough-in", "P")]),
        checks: [{ t: "No plumbing drawings in the set — routing and sizes need the plumbing designer (sheet 1 note 22)", s: "review" }, { t: "Under-slab drain test before the pour", s: "info" }] },
      { id: "trade-hvac", name: "HVAC", sheets: "3 (condenser pads), 4 (A/C closets), 10", inspect: ["rough", "final"], hl: ["hvac"], layer: "hvac",
        mats: (m.hvac.ahu || []).map((a) => mat(`Heat-pump system ${a.id} · ${a.tons} T · ${a.serves}`, 1, "system", "Assumed zoning", "P")).concat([mat("Supply registers", Q.registers, "ea", "Designed", "P"), mat("Trunk duct", Math.round(Q.ductLF), "LF", "Designed", "P"), mat("Flex runouts R-8", Math.round(Q.flexLF), "LF", "Designed", "P"), mat("Exhaust fans", D.filter((d) => d.t === "exhaust").length, "ea", "Sheets 9–10", "V")]),
        checks: [...qcBy(/Ventilation/), { t: "Equipment sizing from Manual J / S / D, not square footage", s: "review" }] },
      { id: "trade-insulation-drywall", name: "Insulation & drywall", sheets: "10, 12; cover notes 6–7", inspect: ["insul"], hl: ["batt", "foam", "drywall"],
        mats: [mat("Wall batts (R per IECC R402.1.3)", Math.round(Q.battSF), "SF", "Sheet 10", "C"), mat("Attic insulation over ceilings", Math.round(Q.atticSF || 0), "SF", "Cover note 7", "C")].concat(Object.entries(OP.drywall.opt.stock).map(([s, n]) => mat(`½" gypsum ${s} (walls)`, n, "sheets", "Board allocation", "C"))).concat([mat("½\" sag-resistant 4×12 (ceilings)", OP.drywall.ceilSheets, "sheets", "Ceilings + 8%", "C")]),
        checks: [...qcBy(/^Documents/).filter((x) => /Insulation/.test(x.t)), { t: "1-hr gypsum under the stair (cover note 6)", s: "info" }] },
      { id: "trade-roofing", name: "Roofing", sheets: "5–7", inspect: ["frame", "final"], hl: ["tile", "metalroof", "gutters"],
        mats: [mat("Flat concrete tile", Math.round(Q.tileSF / 100), "squares", "Sheet 7, model roof pieces", "C"), mat("Standing-seam metal", Math.round(Q.metalSF / 100), "squares", "Sheet 7", "C")], checks: [{ t: "Gutters and downspouts are not drawn — confirm layout", s: "review" }] },
      { id: "trade-masonry-siding", name: "Masonry & siding", sheets: "2, 3, 5–7", inspect: ["frame", "final"], hl: ["stone", "intstone", "siding"],
        mats: [mat("Chopped Texas limestone veneer", Math.round(Q.stoneSF), "SF", "Sheets 5–7", "C"), mat("Interior stone walls", Math.round(Q.intStoneSF || 0), "SF", "Sheet 3", "C"), mat("Vertical wood siding", Math.round(Q.sidingSF), "SF", "Sheets 5–7", "C")], checks: [{ t: "Steel lintels at masonry per IRC R703.8.3 (cover note 5)", s: "review" }] },
      { id: "trade-openings", name: "Windows & doors", sheets: "1 (schedules), 3, 4", inspect: ["frame", "final"], hl: ["windows", "storefront", "extdoors", "intdoors", "garagedoors"],
        mats: [mat("Windows (window schedule)", meta.schedule.windowUnits, "units", `Sheet 1 · ${meta.schedule.windowSF} SF`, "V"), mat("Storefronts SF01–SF09", meta.schedule.storefronts, "units", `Sheet 1 · ${meta.schedule.storefrontLF} LF`, "V"), mat("Exterior doors", meta.schedule.extDoors, "ea", "Sheet 1", "V"), mat("Garage doors D01 18'×8'", meta.schedule.garageDoors, "ea", "Sheet 1", "V"), mat("Interior doors", meta.schedule.intDoors, "ea", "Sheet 1", "V")],
        checks: qcBy(/Egress|Fall protection/) },
      { id: "trade-cabinets-trim", name: "Cabinets & finish carpentry", sheets: "3, 4, 8", inspect: ["final"], hl: ["cabinets", "trim", "intdoors", "stair"],
        mats: Object.entries(tally(m.casework.map((c) => c.label))).map(([l, n]) => mat(l, n, "ea", "Sheets 3, 4, 8", "C")), checks: [{ t: "Receptacles at cabinets per sheet 9 before cabinet install", s: "info" }] },
      { id: "trade-flooring-tile", name: "Flooring & tile", sheets: "3, 4, 8", inspect: ["final"], hl: ["woodfloor", "tilefloor", "walltile"],
        mats: [mat("Wide-plank white oak", Math.round(Q.woodFloorSF), "SF", "Sheets 3–4 finish labels", "C"), mat("Tile floors", Math.round(Q.tileFloorSF), "SF", "Sheets 3–4", "C"), mat("Countertops (quartzite / stone)", Math.round(Q.counterSF + 180), "SF", "Sheets 3, 4, 8", "C")], checks: [{ t: "Shower waterproofing system not specified", s: "review" }] },
      { id: "trade-site-landscape", name: "Site & landscape", sheets: "2; Strata L0.0–L6.0 (for review only)", inspect: ["found", "final"], hl: ["site", "landscape", "drive", "flatwork", "retaining"],
        mats: [mat("Earthwork fill", Math.round(Q.fillCY), "CY", "Model (FFE 987.5')", "C"), mat("Boulder / block walls", Math.round(Q.landWallSF || 0), "SF face", "L4.0", "C"), mat("Sawn limestone paving", Math.round(Q.landPaveSF || 0), "SF", "L5.x", "C"), mat("Planting beds", Math.round(Q.landBedSF || 0), "SF", "L5.1–L5.2", "C"), mat("Trees", Q.trees, "ea", "L5.1–L5.2", "V"), mat("Shrubs / grasses", Q.shrubs, "ea", "L5.x", "C"), mat("Zoysia sod", Math.round(Q.landLawnSF || 0), "SF", "L5.x", "C")],
        checks: [{ t: "Strata set is stamped FOR REVIEW ONLY — not for permitting or construction", s: "review" }] },
    ];
  }
  function roomPackages() {
    const D = devices(), F = fixtures(), OB = openingsByRoom(), CW = caseworkByRoom(), recs = recCenter();
    const { tier } = st(), R = price();
    const rate = (re) => R.L.find((it) => re.test(it.name))?.rate;
    const rooms = roomList().map((r) => ({ ...r, key: r.name + "|" + r.lvl }));
    rooms.push({ id: "detached-garage-1", name: "Detached garage", lvl: 1, key: "Detached garage|1", area: meta.sf.garage, clg: 10, finish: {}, c: null, n: 1 });
    return rooms.map((r) => {
      const dv = D.filter((d) => d.room === r.key), fx = F.filter((f) => f.room === r.key), cw = CW[r.key] || [], op = OB[r.key];
      const wood = r.finish.wood || 0, tile = r.finish.tile || 0, rw = rate(/^Wide-plank/), rt = rate(/^Tile floors/);
      const floorCost = rw && rt ? [0, 1, 2].map((t) => wood * rw[t] + tile * rt[t]) : null;
      return { id: "room-" + r.id, name: r.name, lvl: r.lvl, room: r, devs: tally(dv.map((d) => d.t)), fx, cw, op, floorCost, tier,
        recs: recs.filter((x) => x.xy && r.c && Math.abs(x.xy[0] - r.c[0]) < 0.01 && Math.abs(x.xy[1] - r.c[1]) < 0.01) };
    }).filter((p) => p.name === "Detached garage" || Object.keys(p.devs).length || p.fx.length || p.cw.length || p.room.area > 60).sort((a, b) => a.lvl - b.lvl || a.name.localeCompare(b.name));
  }
  const pkgURL = (id) => location.origin + location.pathname + "#pkg=" + encodeURIComponent(id);
  function pkgQR(id) {
    try { return qrSVG(pkgURL(id), { ecl: "M", scale: 3, title: "Open this package: " + pkgURL(id) }); } catch (e) { return `<span class="muted small">QR unavailable: ${esc(e.message)}</span>`; }
  }
  function tradeHTML(p) {
    return `<article class="ws-pkg" id="pkg-${esc(p.id)}" data-pkg="${esc(p.id)}">
      <header><div><span class="eyebrow">Trade package</span><h3>${esc(p.name)}</h3><p class="muted small">Sheets ${esc(p.sheets)} · package ${esc(p.id)}</p></div><figure class="ws-qr">${pkgQR(p.id)}<figcaption class="small">Scan to open this package</figcaption></figure></header>
      <div class="ws-row noprint">${hlBtn(p.hl, p.name)}${p.layer && ctx.showLayer ? `<button type="button" class="ws-btn ghost sm" data-act="layer" data-layer="${p.layer}">Show ${p.layer} layer</button>` : ""}<button type="button" class="ws-btn sm" data-act="print" data-id="${esc(p.id)}">Print package</button><button type="button" class="ws-btn ghost sm" data-act="copylink" data-id="${esc(p.id)}">Copy link</button></div>
      <h4>Materials</h4>${table([{ k: "item", label: "Item" }, { k: "qty", label: "Qty", num: 1 }, { k: "unit", label: "Unit" }, { k: "src", label: "Source" }, { k: "rel", label: "Reliability" }], p.mats.filter((x) => x.qty).map((x) => ({ item: esc(x.item), qty: n0(x.qty), unit: esc(x.unit), src: `<span class="small">${esc(x.src)}</span>`, rel: relB(x.rel) })), { cls: "pkgt" })}
      <h4>Quality-control checkpoints</h4><ul class="ws-checks">${p.checks.map((c) => `<li class="${c.s}"><span class="box" aria-hidden="true"></span>${esc(c.t)}${c.rel ? " " + relB(c.rel) : ""}${c.ev ? ` <span class="muted small">(${esc(c.ev)})</span>` : ""}</li>`).join("") || "<li>—</li>"}</ul>
      <h4>Inspections</h4><ul class="ws-checks">${p.inspect.map((k) => INSPECT.find((i) => i.id === k)).map((i) => `<li class="info"><span class="box" aria-hidden="true"></span><b>${esc(i.name)}</b> — ${esc(i.what)}</li>`).join("")}</ul>
      <p class="muted small">Inspection list is the typical IRC R109 sequence; confirm with the AHJ. Quantities are for planning; verify against the approved drawings before ordering.</p></article>`;
  }
  function roomHTML(p) {
    const r = p.room, op = p.op;
    const devRows = Object.entries(p.devs).sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ item: esc(DEV_LABEL[t] || t), qty: n, src: "Sheets 7, 9–10", rel: relB("V") }));
    return `<article class="ws-pkg" id="pkg-${esc(p.id)}" data-pkg="${esc(p.id)}">
      <header><div><span class="eyebrow">Room package · L${p.lvl}</span><h3>${esc(p.name)}</h3><p class="muted small">${n0(r.area)} SF${r.clg ? ` · ${n1(r.clg)}' ceiling${r.vaulted ? " vaulted" : ""}${r.woodClg ? " · wood T&G" : ""}` : ""}${Object.keys(r.finish).length ? ` · floor ${esc(Object.keys(r.finish).join(" / "))}` : ""} · package ${esc(p.id)}</p></div><figure class="ws-qr">${pkgQR(p.id)}<figcaption class="small">Scan to open this package</figcaption></figure></header>
      <div class="ws-row noprint">${r.c ? flyBtn([r.c[0], r.c[1], r.lvl], "Fly to room") : ""}<button type="button" class="ws-btn sm" data-act="print" data-id="${esc(p.id)}">Print package</button><button type="button" class="ws-btn ghost sm" data-act="copylink" data-id="${esc(p.id)}">Copy link</button></div>
      ${devRows.length ? `<h4>Electrical devices (${sum(Object.values(p.devs))})</h4>${table([{ k: "item", label: "Device" }, { k: "qty", label: "Qty", num: 1 }, { k: "src", label: "Source" }, { k: "rel", label: "Reliability" }], devRows, { cls: "pkgt" })}` : ""}
      ${p.fx.length ? `<h4>Plumbing & gas</h4><ul class="ws-li">${p.fx.map((f) => `<li>${esc(f.label)}</li>`).join("")}</ul>` : ""}
      ${p.cw.length ? `<h4>Casework</h4><ul class="ws-li">${p.cw.map((c) => `<li>${esc(c.label)}</li>`).join("")}</ul>` : ""}
      ${op ? `<h4>Openings</h4><p class="small">${esc(Object.entries(op.kinds).map(([k, n]) => `${n} ${k}`).join(" · "))}${op.glass ? ` · ${n0(op.glass)} SF glass` : ""} ${relB("C")}</p>` : ""}
      ${p.floorCost ? `<h4>Floor finish</h4><p class="small">${n0((r.finish.wood || 0) + (r.finish.tile || 0))} SF · ${usd(p.floorCost[0])} – ${usd(p.floorCost[2])} ${guideB()}</p>` : ""}
      ${p.recs.length ? `<h4>Open recommendations here</h4><ul class="ws-li">${p.recs.map((x) => `<li>${esc(x.title)} — <i>${esc(statusOf(x.id))}</i></li>`).join("")}</ul>` : ""}
      <h4>Sequence</h4><ol class="ws-ol small"><li>Rough-in per the trade packages; inspection before cover.</li><li>Insulation, drywall, then cabinets and trim.</li><li>Finishes, devices and fixtures set; final inspection.</li></ol></article>`;
  }
  VIEWS.packages = () => {
    const T = tradePackages(), Rm = roomPackages();
    const sel = ui.pkgOpen;
    const all = T.map((p) => ({ id: p.id, name: p.name, kind: "Trade" })).concat(Rm.map((p) => ({ id: p.id, name: `${p.name} · L${p.lvl}`, kind: "Room" })));
    const cur = sel && (T.find((p) => p.id === sel) || Rm.find((p) => p.id === sel));
    return head("Installer packages", "Per-trade and per-room packages built from the bill of materials and the room data. Each has a QR code that opens the package in this workspace, a printable sheet, QC checkpoints and inspections.") +
      `<label class="ws-pkgsel">Package <select data-in="pkgOpen">${all.map((p) => `<option value="${p.id}" ${sel === p.id ? "selected" : ""}>${p.kind} · ${esc(p.name)}</option>`).join("")}</select></label>
      <div class="ws-pkgnav"><div><h2 class="ws-sub">By trade</h2><div class="ws-pkgl">${T.map((p) => `<button type="button" class="ws-chip" data-act="pkg" data-id="${p.id}" aria-pressed="${sel === p.id}">${esc(p.name)}</button>`).join("")}</div></div>
       <div><h2 class="ws-sub">By room</h2><div class="ws-pkgl">${Rm.map((p) => `<button type="button" class="ws-chip" data-act="pkg" data-id="${p.id}" aria-pressed="${sel === p.id}">${esc(p.name)} <span>L${p.lvl}</span></button>`).join("")}</div></div></div>` +
      (cur ? (cur.mats ? tradeHTML(cur) : roomHTML(cur)) : `<p class="muted">Choose a package above. ${all.length} packages available.</p>`);
  };

  /* ── 14 · revisions & change orders ── */
  const versions = () => { const v = store.get(K.ver, []); return Array.isArray(v) ? v : []; };
  function snapVersion(name) { const { opt, tier } = st(), R = price(opt); return { name: name || `Version ${versions().length + 1}`, at: new Date().toISOString(), opt, tier, total: R.total[tier], divs: Object.fromEntries(R.divs.map((d) => [d.div, d.v[tier]])), role }; }
  function applyOptions(opt, tier, why) {
    const cur = st();
    if (tier === cur.tier && optTxt(opt, tier) === optTxt(cur.opt, cur.tier)) return; // no-op: nothing to undo or log
    undo.push(cur); if (undo.length > 50) undo.shift(); redo.length = 0;
    ctx.applyOpt({ ...opt }, tier);
    record({ kind: "option", ref: "estimate-options", title: "Estimate assumptions", action: "change", note: `${why}: ${optTxt(cur.opt, cur.tier)} → ${optTxt(opt, tier)}` });
    invalidate();
  }
  const optTxt = (o, t) => `fee ${o.fee}% · contingency ${o.cont}% · escalation ${o.esc}% · ${TIER[t].toLowerCase()} tier${o.site ? "" : " · no site"}${o.pool ? "" : " · no pool"}${o.soft ? " · + soft costs" : ""}`;
  function lineDiff(A, B, ta, tb) {
    const map = new Map(); for (const it of A.L) map.set(it.name, { a: it }); for (const it of B.L) (map.get(it.name) || map.set(it.name, {}).get(it.name)).b = it;
    return [...map.entries()].map(([name, { a, b }]) => ({ name, div: (a || b).div, qa: a ? a.qty : 0, qb: b ? b.qty : 0, ca: a ? a.qty * a.rate[ta] : 0, cb: b ? b.qty * b.rate[tb] : 0, stage: (a || b).stage, unit: (a || b).unit })).filter((d) => Math.abs(d.cb - d.ca) > 0.5 || d.qa !== d.qb);
  }
  function coImpact(co) {
    const base = price(co.from.opt), t0 = co.from.tier;
    let L2 = base.L, opt2 = co.to ? co.to.opt : co.from.opt, t1 = co.to ? co.to.tier : t0;
    if (co.type === "qty") L2 = base.L.map((it) => (it.name === co.line ? { ...it, qty: +co.qty } : it));
    else L2 = price(opt2).L;
    const d0 = [0, 1, 2].map((t) => sum(base.L, (it) => it.qty * it.rate[t])), d1 = [0, 1, 2].map((t) => sum(L2, (it) => it.qty * it.rate[t]));
    const T0 = [0, 1, 2].map((t) => markup(d0[t], co.from.opt, t)), T1 = [0, 1, 2].map((t) => markup(d1[t], opt2, t));
    const lines = lineDiff(base, { L: L2 }, t0, t1);
    const stages = new Array(10).fill(0); for (const l of lines) stages[l.stage] += l.cb - l.ca;
    return { T0, T1, dT: [0, 1, 2].map((t) => T1[t] - T0[t]), lines, stages, t0, t1 };
  }
  VIEWS.revisions = () => {
    const { opt, tier } = st(), V = versions(), cos = store.get(K.co, []);
    const R = price(opt);
    const verOpt = (s) => `<option value="-1" ${s === "-1" ? "selected" : ""}>Current (unsaved) · ${ctx.money(R.total[tier])}</option>${V.map((v, i) => `<option value="${i}" ${String(i) === s ? "selected" : ""}>${esc(v.name)} · ${ctx.money(v.total)}</option>`).join("")}`;
    const vb = ui.vb ?? String(V.length - 1);
    const pick = (s) => { const v = V[+s]; return v ? { name: v.name, opt: { ...opt, ...v.opt }, tier: v.tier } : { name: "Current", opt, tier }; };
    const A = pick(ui.va), B = pick(vb), RA = price(A.opt), RB = price(B.opt);
    const divs = [...new Set([...RA.divs.map((d) => d.div), ...RB.divs.map((d) => d.div)])];
    const dv = (R0, d, t) => R0.divs.find((x) => x.div === d)?.v[t] || 0;
    const ld = lineDiff(RA, RB, A.tier, B.tier);
    const lineOpts = R.L.map((it) => `<option value="${esc(it.name)}">${esc(it.name)} (${n0(it.qty)} ${esc(it.unit)})</option>`).join("");
    const chk = (k, l) => `<label class="ws-chk"><input type="checkbox" data-opt="${k}" ${opt[k] ? "checked" : ""}> ${l}</label>`;
    const num = (k, l, max) => `<label>${l}<input type="number" data-opt="${k}" value="${opt[k]}" min="0" max="${max}" step="0.5"></label>`;
    return head("Design revisions & change orders", "Estimate assumptions with undo / redo, saved versions with side-by-side comparison, and a change-order log whose cost impact is computed by re-running the estimate. Nothing here alters the approved drawings.") +
      `<section class="ws-card"><h2>Estimate assumptions</h2>
        <div class="ws-form inline">${num("fee", "Builder fee %", 40)}${num("cont", "Contingency %", 40)}${num("esc", "Escalation %", 40)}${chk("site", "Site & landscape")}${chk("pool", "Pool & outdoor kitchen")}${chk("soft", "Soft costs")}
          <div class="ws-seg" role="group" aria-label="Tier">${TIER.map((t, i) => `<button type="button" data-act="tier" data-t="${i}" aria-pressed="${i === tier}">${t}</button>`).join("")}</div></div>
        <div class="ws-row"><button type="button" class="ws-btn sm" data-act="undo" ${undo.length ? "" : "disabled"}>Undo</button><button type="button" class="ws-btn sm" data-act="redo" ${redo.length ? "" : "disabled"}>Redo</button><span class="muted small">Current: ${esc(optTxt(opt, tier))} · total ${ctx.money(R.total[tier])}</span></div>
        <p class="muted small">Changes apply to the estimate panel too and are logged. Geometry changes (walls, windows, ceilings) need a revised plan set.</p></section>
      <section class="ws-card"><h2>Versions</h2><div class="ws-row"><input type="text" class="ws-in" id="wsVerName" maxlength="60" placeholder="Name this version (e.g. Owner review 1)"><button type="button" class="ws-btn sm primary" data-act="ver-save">Save current</button></div>
        ${V.length ? `<ul class="ws-vlist">${V.map((v, i) => `<li><b>${esc(v.name)}</b><span class="muted small">${esc(fmtTs(v.at))}</span><span>${ctx.money(v.total)}</span><span class="muted small">${esc(optTxt({ ...opt, ...v.opt }, v.tier))}</span><button type="button" class="ws-btn sm ghost" data-act="ver-apply" data-i="${i}">Apply</button><button type="button" class="ws-btn sm ghost" data-act="ver-del" data-i="${i}">Delete</button></li>`).join("")}</ul>` : `<p class="muted small">No saved versions yet.</p>`}
        <h3 class="ws-sub3">Compare</h3><div class="ws-row"><label>A <select data-in="va">${verOpt(ui.va)}</select></label><label>B <select data-in="vb">${verOpt(vb)}</select></label></div>
        <div class="ws-cmp"><div class="ws-cmpc"><span class="eyebrow">A · ${esc(A.name)}</span><b>${ctx.money(RA.total[A.tier])}</b><em>${esc(optTxt(A.opt, A.tier))}</em></div><div class="ws-cmpc"><span class="eyebrow">B · ${esc(B.name)}</span><b>${ctx.money(RB.total[B.tier])}</b><em>${esc(optTxt(B.opt, B.tier))}</em></div><div class="ws-cmpc d"><span class="eyebrow">B − A</span>${(() => { const d = RB.total[B.tier] - RA.total[A.tier]; return Math.abs(d) < 0.5 ? "<b>No change</b>" : `<b class="${d > 0 ? "neg" : "pos"}">${d > 0 ? "+" : "−"}${ctx.money(Math.abs(d))}</b>`; })()}</div></div>` +
      table([{ k: "d", label: "Division" }, { k: "a", label: "A", num: 1 }, { k: "b", label: "B", num: 1 }, { k: "x", label: "Δ", num: 1 }], divs.map((d) => { const a = dv(RA, d, A.tier), b = dv(RB, d, B.tier), x = b - a; return { d: esc(d), a: usd(a), b: usd(b), x: Math.abs(x) > 0.5 ? `<b class="${x > 0 ? "neg" : "pos"}">${x > 0 ? "+" : "−"}${usd(Math.abs(x))}</b>` : "—" }; })) +
      (ld.length ? `<details class="ws-hist"><summary>Line-level differences (${ld.length})</summary>${table([{ k: "n", label: "Line" }, { k: "q", label: "Qty A → B" }, { k: "x", label: "Δ cost", num: 1 }], ld.map((l) => ({ n: esc(l.name), q: `${n0(l.qa)} → ${n0(l.qb)} ${esc(l.unit)}`, x: `${l.cb - l.ca >= 0 ? "+" : "−"}${usd(Math.abs(l.cb - l.ca))}` })))}</details>` : "") +
      `</section>
      <section class="ws-card"><h2>Change orders</h2>
        <div class="ws-filter">${[["opt", "Estimate assumptions"], ["qty", "Quantity change on a line"]].map(([k, l]) => `<button type="button" class="ws-chip" data-act="cotype" data-t="${k}" aria-pressed="${ui.coType === k}">${l}</button>`).join("")}</div>
        <form class="ws-form" data-form="co">
          <label class="full">Title<input name="title" required maxlength="100" placeholder="${ui.coType === "qty" ? "e.g. Add 48 SF of windows at the study" : "e.g. Remove pool from the base contract"}"></label>
          ${ui.coType === "qty" ? `<label class="full">Line item<select name="line" required>${lineOpts}</select></label><label>New quantity<input name="qty" type="number" min="0" step="any" required></label>` :
            `<label>Builder fee %<input name="fee" type="number" min="0" max="40" step="0.5" value="${opt.fee}"></label><label>Contingency %<input name="cont" type="number" min="0" max="40" step="0.5" value="${opt.cont}"></label><label>Escalation %<input name="esc" type="number" min="0" max="40" step="0.5" value="${opt.esc}"></label>
            <label>Tier<select name="tier">${TIER.map((t, i) => `<option value="${i}" ${i === tier ? "selected" : ""}>${t}</option>`).join("")}</select></label>${["site", "pool", "soft"].map((k) => `<label class="ws-chk"><input type="checkbox" name="${k}" ${opt[k] ? "checked" : ""}> ${{ site: "Site & landscape", pool: "Pool & outdoor kitchen", soft: "Soft costs" }[k]}</label>`).join("")}`}
          <label class="full">Reason / description<input name="desc" maxlength="300"></label>
          <div class="ws-row full"><button type="submit" class="ws-btn primary">Create change order</button><span class="ws-ferr" role="alert"></span></div>
        </form>
        ${cos.length ? cos.slice().reverse().map(coCard).join("") : `<p class="muted small">No change orders yet.</p>`}
      </section>`;
  };
  function coCard(co) {
    const I = coImpact(co), s = statusOf(co.id);
    const t = I.t1;
    const stg = I.stages.map((v, i) => [i, v]).filter(([, v]) => Math.abs(v) > 0.5);
    return `<article class="ws-rec co" data-rec="${esc(co.id)}" data-co="${esc(co.id)}"><header><span class="ws-cat">Change order ${esc(co.no)}</span><span class="ws-status s-${slug(s)}">${esc(s)}</span><span class="muted small">${esc(co.roleLabel)} · ${esc(fmtTs(co.ts))}</span></header>
      <h3>${esc(co.title)}</h3>${co.desc ? `<p class="small">${esc(co.desc)}</p>` : ""}
      <dl class="ws-dl">
        <div><dt>Change</dt><dd>${co.type === "qty" ? `${esc(co.line)}: ${n0(co.oldQty)} → ${n0(co.qty)}` : `${esc(optTxt(co.from.opt, co.from.tier))} → ${esc(optTxt(co.to.opt, co.to.tier))}`}</dd></div>
        <div><dt>Cost impact (total incl. markups)</dt><dd>${[0, 1, 2].map((k) => `${TIER[k]} <b class="${I.dT[k] > 0 ? "neg" : I.dT[k] < 0 ? "pos" : ""}">${I.dT[k] >= 0 ? "+" : "−"}${usd(Math.abs(I.dT[k]))}</b>`).join(" · ")} <span class="muted small">(${guideB()})</span></dd></div>
        <div><dt>Quantity / line impact</dt><dd>${I.lines.length ? I.lines.slice(0, 8).map((l) => `${esc(l.name)}: ${l.qa !== l.qb ? `${n0(l.qa)} → ${n0(l.qb)} ${esc(l.unit)}, ` : ""}${l.cb - l.ca >= 0 ? "+" : "−"}${usd(Math.abs(l.cb - l.ca))}`).join("<br>") + (I.lines.length > 8 ? `<br>… ${I.lines.length - 8} more` : "") : "Markups only"}</dd></div>
        <div><dt>Schedule impact</dt><dd>${stg.length ? stg.map(([i, v]) => `${esc(STAGE_NAMES[i])} ${v >= 0 ? "+" : "−"}${usd(Math.abs(v))}`).join(" · ") + " direct cost by stage. " : ""}Duration change not computed: stage durations are fixed in the schedule model ${relB("U")}.</dd></div>
        <div><dt>Drawings</dt><dd>${co.type === "qty" ? "A quantity change on paper; the approved drawings and model are unchanged until the architect issues a revision." : "Estimate assumptions only."}</dd></div>
      </dl>
      <div class="ws-act" role="group" aria-label="Decision">${ACTIONS.map(([a, l]) => `<button type="button" class="ws-btn sm ${a}" data-act="decide" data-a="${a}">${l}</button>`).join("")}${co.type === "opt" && s === "Accepted" ? `<button type="button" class="ws-btn sm primary" data-act="co-apply" data-id="${esc(co.id)}">Apply to estimate…</button>` : ""}</div>
      <div class="ws-note" hidden><label>Note <span class="muted small">(required for Modify and Discuss)</span><textarea rows="2" maxlength="600"></textarea></label><div class="ws-row"><button type="button" class="ws-btn sm primary" data-act="decide-save">Record decision</button><button type="button" class="ws-btn sm ghost" data-act="decide-cancel">Cancel</button></div></div>
      ${decisionsFor(co.id).length ? `<details class="ws-hist"><summary>Decision history (${decisionsFor(co.id).length})</summary><ol>${decisionsFor(co.id).map((d) => `<li><b>${esc(STATUS_OF[d.action] || d.action)}</b> · ${esc(d.roleLabel)} · ${esc(fmtTs(d.ts))}${d.note ? ` — ${esc(d.note)}` : ""}</li>`).join("")}</ol></details>` : ""}
      <p class="muted small">Tier shown for line impact: ${TIER[t]}.</p></article>`;
  }

  /* ── 15 · documents & approvals ── */
  let sheetsP = null;
  const loadSheets = () => sheetsP || (sheetsP = fetch("data/sheets.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("sheets.json " + r.status); return r.json(); }).then((j) => { cache.sheetsN = j.sets.reduce((a, s) => a + s.sheets.length, 0); return j; }).catch((e) => { sheetsP = null; throw e; }));
  VIEWS.docs = () => loadSheets().then((J) => {
    const docs = store.get(K.docs, {}), can = ROLES[role].approve, log = logAll();
    const set = (S) => `<section class="ws-card"><h2>${esc(S.name)}</h2><p class="muted small">${esc(S.job)} · issue ${esc(S.issue)} · ${S.pages} sheets · ${esc(S.note)}</p>` +
      table([{ k: "no", label: "Sheet" }, { k: "t", label: "Title" }, { k: "s", label: "Approval status" }, { k: "by", label: "Last change" }, { k: "c", label: "" }],
        S.sheets.map((sh) => { const id = S.id + ":" + sh.no, d = docs[id] || { status: "Not reviewed" };
          return { no: `<b>${esc(sh.no)}</b>`, t: `${esc(sh.title)}${sh.source !== "title block" && !/index/.test(sh.source) ? ` <span class="muted small">(${esc(sh.source)})</span>` : ""}`,
            s: can ? `<select data-doc="${esc(id)}" aria-label="Approval status for sheet ${esc(sh.no)}">${DOC_STATUS.map((x) => `<option ${x === d.status ? "selected" : ""}>${x}</option>`).join("")}</select>` : `<span class="ws-status s-${slug(d.status)}">${esc(d.status)}</span>`,
            by: d.ts ? `<span class="small">${esc(d.roleLabel)} · ${esc(fmtTs(d.ts))}</span>` : "—", c: `<button type="button" class="ws-btn sm ghost" data-act="doc-comment" data-id="${esc(id)}" data-t="${esc(sh.no + " " + sh.title)}">Comment</button>` }; }), { cls: "docs" }) +
      (S.revisions.length ? `<details class="ws-hist"><summary>Issue / revision history on the title block (${S.revisions.length})</summary><ol>${S.revisions.map((r) => `<li>${esc(r.date)} · ${esc(r.what)} · ${esc(r.by)}</li>`).join("")}</ol></details>` : "") + `</section>`;
    return head("Project documents & approvals", `Sheet index extracted from the PDFs (tools/sheet_index.py). ${can ? "Your role can set approval status." : `The ${esc(ROLES[role].label.toLowerCase())} role can comment; Homeowner, Architect and Builder set approval status.`} Every change is appended to the decision log.`,
      `<button type="button" class="ws-btn" data-act="log-csv">Export decision log (CSV)</button> <button type="button" class="ws-btn ghost" data-act="log-json">JSON</button>`) +
      J.sets.map(set).join("") +
      `<section class="ws-card"><h2>Not in the document set</h2><p class="small">Structural, civil, geotechnical, mechanical, electrical and plumbing design are by others (sheet 1 note 22); window and product submittals, header schedule and safe-room specification are not issued. See Conflict Detection.</p></section>
      <section class="ws-card"><h2>Decision log · ${log.length} entries</h2><p class="muted small">Append-only. Roles are self-selected in this browser (there are no user accounts). Stored ${store.ok() ? "in this browser's local storage" : "for this session only — storage is unavailable"}.</p>` +
      table([{ k: "ts", label: "When" }, { k: "r", label: "Role" }, { k: "k", label: "Type" }, { k: "t", label: "Item" }, { k: "a", label: "Action" }, { k: "n", label: "Note" }], log.slice().reverse().slice(0, 200).map((d) => ({ ts: `<span class="small">${esc(fmtTs(d.ts))}</span>`, r: esc(d.roleLabel), k: esc(d.kind), t: esc(d.title), a: `<b>${esc(STATUS_OF[d.action] || d.action)}</b>`, n: `<span class="small">${esc(d.note || "")}</span>` })), { empty: "No decisions recorded yet." }) + `</section>`;
  });
  function logCSV() {
    const L = logAll();
    download(`furney-decision-log-${today()}.csv`, [["Timestamp", "Role", "Type", "Reference", "Item", "Action", "Note"], ...L.map((d) => [d.ts, d.roleLabel, d.kind, d.ref, d.title, STATUS_OF[d.action] || d.action, d.note || ""])].map((r) => r.map(csvCell).join(",")).join("\n"));
  }

  /* ═════ drawer ═════ */
  function openDrawer(html) { drawer.querySelector(".ws-drawer-in").innerHTML = html; drawer.hidden = false; el.classList.add("drawer-open"); const f = drawer.querySelector("input,select,textarea,button:not(.ws-x)") || drawer.querySelector("button"); f && f.focus(); }
  function closeDrawer() { if (drawer.hidden) return; drawer.hidden = true; el.classList.remove("drawer-open"); }
  function noteDrawer(title, cb) {
    openDrawer(`<div class="ws-dh"><span class="eyebrow">Comment</span><button type="button" class="ws-x" data-act="drawer-close" aria-label="Close">✕</button></div><h2>${esc(title)}</h2><form class="ws-form" data-form="note"><label class="full">Comment<textarea name="note" rows="4" required maxlength="600"></textarea></label><div class="ws-row full"><button type="submit" class="ws-btn primary">Add comment</button></div></form>`);
    pendingNote = cb;
  }
  let pendingNote = null;

  /* ═════ events ═════ */
  function invalidate() { for (const k of ["center"]) delete cache[k]; built.clear(); if (isOpen) rerender(); }
  function toast(msg) {
    let t = el.querySelector(".ws-toast"); if (!t) { t = document.createElement("div"); t.className = "ws-toast"; t.setAttribute("role", "status"); el.appendChild(t); }
    t.textContent = msg; t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 2600);
  }
  function printPkg(id) {
    const node = el.querySelector(`[data-pkg="${CSS.escape(id)}"]`); if (!node) return;
    const pr = el.querySelector(".ws-print");
    pr.innerHTML = `<div class="ws-print-h"><b>${esc(meta.name)}</b> · ${esc(meta.sheet)} · printed ${esc(new Date().toLocaleDateString())} · ${esc(pkgURL(id))}</div>` + node.outerHTML;
    document.documentElement.classList.add("ws-printing");
    const done = () => { document.documentElement.classList.remove("ws-printing"); pr.innerHTML = ""; removeEventListener("afterprint", done); };
    addEventListener("afterprint", done);
    try { window.print(); } catch { /* print blocked */ }
    setTimeout(() => { if (!matchMedia("print").matches) done(); }, 1500);
  }
  const advice = createAdvice({
    H, el, scroller: main, scene: ctx.scene, requestRender: ctx.requestRender, flyRoom: ctx.flyRoom, highlight: ctx.highlight, clearHighlight: ctx.clearHighlight,
    st, price, money: ctx.money, record, toast, close: () => close(), roleLabel: () => ROLES[role].label,
    openArch: (id) => { open("arch"); if (id) advice.focusItem(id); },
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act],[data-tab],[data-goto],[data-role]");
    if (!b || !el.contains(b)) return;
    if (b.dataset.role) { setRole(b.dataset.role); return; }
    if (b.dataset.tab) { show(b.dataset.tab); return; }
    if (b.dataset.goto) { show(b.dataset.goto); nav.querySelector(`#wst-${b.dataset.goto}`)?.focus(); return; }
    const a = b.dataset.act;
    const recEl = b.closest("[data-rec]");
    switch (a) {
      case "close": case "home3d": close(); break;
      case "fly": { const xy = b.dataset.xy.split(",").map(Number); close(); ctx.flyRoom(xy); break; }
      case "hl": close(); ctx.highlight(b.dataset.keys.split(","), b.dataset.label); break;
      case "layer": close(); ctx.showLayer && ctx.showLayer(b.dataset.layer); break;
      case "trace": traceDrawer(+b.dataset.i); break;
      case "drawer-close": closeDrawer(); break;
      case "csv-est": estCSV(); toast("Estimate CSV downloaded"); break;
      case "csv-proc": procCSV(); toast("Procurement CSV downloaded"); break;
      case "csv-budget": budgetCSV(); toast("Budget CSV downloaded"); break;
      case "log-csv": logCSV(); toast("Decision log downloaded"); break;
      case "log-json": download(`furney-decision-log-${today()}.json`, JSON.stringify(logAll(), null, 1), "application/json"); break;
      case "recfilter": { const k = b.closest("[data-key]").dataset.key; ui.recStatus[k] = b.dataset.s; rerender(); break; }
      case "decide": {
        const note = recEl.querySelector(".ws-note"); recEl.dataset.pending = b.dataset.a;
        note.hidden = false; note.querySelector("textarea").placeholder = { accept: "Optional note", reject: "Optional reason", defer: "Optional: until when / why", modify: "Describe the modification", discuss: "Comment" }[b.dataset.a];
        recEl.querySelectorAll("[data-act=decide]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        note.querySelector("textarea").focus(); break;
      }
      case "decide-cancel": recEl.querySelector(".ws-note").hidden = true; recEl.querySelectorAll("[data-act=decide]").forEach((x) => x.removeAttribute("aria-pressed")); break;
      case "decide-save": {
        const act = recEl.dataset.pending, ta = recEl.querySelector(".ws-note textarea"), note = ta.value.trim();
        if ((act === "modify" || act === "discuss") && !note) { ta.focus(); ta.setAttribute("aria-invalid", "true"); toast("A note is required for " + act); break; }
        const id = recEl.dataset.rec, r = recCenter().find((x) => x.id === id) || store.get(K.co, []).find((c) => c.id === id);
        record({ kind: "rec", ref: id, title: r ? r.title : id, action: act, note });
        toast(`${STATUS_OF[act]} · recorded in the decision log`); delete cache.center; rerender();
        break;
      }
      case "quote": quoteDrawer(b.dataset.id); break;
      case "quote-clear": { if (!confirm("Clear this quote? The decision log keeps the history.")) break; const P = store.get(K.proc, {}); delete P[b.dataset.id]; store.set(K.proc, P); record({ kind: "quote", ref: b.dataset.id, title: b.dataset.id, action: "cleared", note: "" }); closeDrawer(); rerender(); break; }
      case "ledgertab": ui.ledgerTab = b.dataset.l; rerender(); break;
      case "void": {
        if (!confirm("Void this entry? It stays on record but no longer counts.")) break;
        const L = ledger(), e = L[b.dataset.l].find((x) => x.id === b.dataset.id); if (!e) break;
        e.void = { ts: new Date().toISOString(), role }; store.set(K.ledger, L);
        record({ kind: "ledger", ref: e.id, title: `${b.dataset.l.toUpperCase()} ${e.ref || ""} ${e.vendor}`, action: "void", note: usd(e.amount) }); rerender(); break;
      }
      case "pkg": ui.pkgOpen = b.dataset.id; rerender(); el.querySelector(`[data-pkg="${CSS.escape(b.dataset.id)}"]`)?.scrollIntoView({ block: "start" }); break;
      case "print": printPkg(b.dataset.id); break;
      case "copylink": { const u = pkgURL(b.dataset.id); (navigator.clipboard?.writeText(u) || Promise.reject()).then(() => toast("Link copied"), () => toast(u)); break; }
      case "tier": { const { opt } = st(); applyOptions(opt, +b.dataset.t, "Tier"); break; }
      case "undo": if (undo.length) { const cur = st(), p = undo.pop(); redo.push(cur); ctx.applyOpt(p.opt, p.tier); record({ kind: "option", ref: "estimate-options", title: "Estimate assumptions", action: "undo", note: optTxt(p.opt, p.tier) }); invalidate(); } break;
      case "redo": if (redo.length) { const cur = st(), p = redo.pop(); undo.push(cur); ctx.applyOpt(p.opt, p.tier); record({ kind: "option", ref: "estimate-options", title: "Estimate assumptions", action: "redo", note: optTxt(p.opt, p.tier) }); invalidate(); } break;
      case "ver-save": { const nm = el.querySelector("#wsVerName").value.trim(); const V = versions(); V.push(snapVersion(nm)); store.set(K.ver, V); ui.vb = String(V.length - 1); record({ kind: "version", ref: "v-" + V.length, title: V[V.length - 1].name, action: "saved", note: optTxt(V[V.length - 1].opt, V[V.length - 1].tier) }); rerender(); toast("Version saved"); break; }
      case "ver-apply": { const v = versions()[+b.dataset.i]; if (v && confirm(`Apply “${v.name}” to the estimate? (Undo is available.)`)) { applyOptions({ ...st().opt, ...v.opt }, v.tier, `Applied version “${v.name}”`); } break; }
      case "ver-del": { const V = versions(); const v = V[+b.dataset.i]; if (v && confirm(`Delete version “${v.name}”?`)) { V.splice(+b.dataset.i, 1); store.set(K.ver, V); record({ kind: "version", ref: "v", title: v.name, action: "deleted", note: "" }); ui.va = "-1"; ui.vb = null; rerender(); } break; }
      case "cotype": ui.coType = b.dataset.t; rerender(); break;
      case "co-apply": { const co = store.get(K.co, []).find((c) => c.id === b.dataset.id); if (co && confirm(`Apply change order ${co.no} to the estimate assumptions?\n${optTxt(co.to.opt, co.to.tier)}\n\nThe approved drawings are not changed.`)) applyOptions(co.to.opt, co.to.tier, `Applied change order ${co.no}`); break; }
      case "doc-comment": noteDrawer("Comment · sheet " + b.dataset.t, (note) => { record({ kind: "doc", ref: b.dataset.id, title: "Sheet " + b.dataset.t, action: "comment", note }); rerender(); }); break;
      default: break;
    }
  });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.stopPropagation(); if (!drawer.hidden) { closeDrawer(); return; } close(); return; }
    const t = e.target;
    if (t.matches && t.matches("tr[data-act=trace]") && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); traceDrawer(+t.dataset.i); }
    if (t.getAttribute && t.getAttribute("role") === "tab" && /Arrow(Up|Down|Left|Right)|Home|End/.test(e.key)) {
      const tabs = [...nav.querySelectorAll("[role=tab]")]; let i = tabs.indexOf(t);
      i = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (/Down|Right/.test(e.key) ? 1 : -1) + tabs.length) % tabs.length;
      tabs[i].focus(); e.preventDefault();
    }
  });
  el.addEventListener("input", (e) => {
    const k = e.target.dataset.in;
    if (k === "estQ" || k === "procQ") { ui[k] = e.target.value; const pos = e.target.selectionStart; rerender(); const n = el.querySelector(`[data-in="${k}"]`); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* */ } } }
  });
  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.classList.contains("ws-rolesel")) return setRole(t.value);
    const k = t.dataset.in;
    if (k && k !== "estQ" && k !== "procQ") { ui[k] = t.value; rerender(); return; }
    if (t.dataset.opt) {
      const { opt, tier } = st(); const o = { ...opt };
      if (t.type === "checkbox") o[t.dataset.opt] = t.checked; else { const v = Math.max(0, Math.min(40, +t.value)); if (!Number.isFinite(v)) return; o[t.dataset.opt] = v; }
      applyOptions(o, tier, "Option " + t.dataset.opt); return;
    }
    if (t.dataset.doc) {
      const D = store.get(K.docs, {}); const prev = (D[t.dataset.doc] || {}).status || "Not reviewed";
      D[t.dataset.doc] = { status: t.value, ts: new Date().toISOString(), role, roleLabel: ROLES[role].label }; store.set(K.docs, D);
      record({ kind: "doc", ref: t.dataset.doc, title: "Sheet " + t.dataset.doc, action: "status", note: `${prev} → ${t.value}` }); toast("Approval status recorded"); rerender();
    }
  });
  el.addEventListener("submit", (e) => {
    const f = e.target; if (!f.dataset.form) return; e.preventDefault();
    const fd = Object.fromEntries(new FormData(f).entries());
    const err = (msg) => { const s = f.querySelector(".ws-ferr"); if (s) s.textContent = msg; else toast(msg); };
    if (f.dataset.form === "quote") {
      const P = store.get(K.proc, {}); const id = f.dataset.id;
      const q = { ...fd, price: fd.price === "" ? "" : Math.max(0, +fd.price), savedAt: new Date().toISOString(), role };
      P[id] = q; store.set(K.proc, P);
      record({ kind: "quote", ref: id, title: id, action: verified(q) ? "verified" : "saved", note: [q.supplier, q.sku, q.price !== "" ? usd(+q.price) : "", q.source, q.date].filter(Boolean).join(" · ") });
      closeDrawer(); toast(verified(q) ? "Quote saved · Verified" : "Quote saved · still unverified (needs price, source and date)"); rerender();
    } else if (f.dataset.form === "ledger") {
      const lt = f.dataset.l, amount = +fd.amount;
      if (!(amount > 0)) return err("Enter an amount greater than zero.");
      if (!fd.vendor.trim()) return err("Enter a vendor.");
      const L = ledger();
      if (lt === "pay") {
        const inv = L.inv.find((x) => x.id === fd.link && !x.void);
        if (!inv) return err("Payments must be made against an invoice.");
        const paid = sum(L.pay.filter((p) => p.link === inv.id && !p.void), (p) => p.amount);
        if (amount > inv.amount - paid + 0.005) return err(`Exceeds the open balance on that invoice (${usd(inv.amount - paid)}).`);
        fd.div = inv.div;
      }
      const e2 = { id: uid(), ts: new Date().toISOString(), role, roleLabel: ROLES[role].label, div: fd.div, vendor: fd.vendor.trim(), ref: (fd.ref || "").trim(), amount: Math.round(amount * 100) / 100, date: fd.date, desc: (fd.desc || "").trim(), link: fd.link || "" };
      L[lt].push(e2); store.set(K.ledger, L);
      record({ kind: "ledger", ref: e2.id, title: `${LEDGERS.find((x) => x[0] === lt)[1]} · ${e2.vendor}`, action: "added", note: `${usd(e2.amount)} · ${e2.div}` });
      toast("Entry added"); rerender();
    } else if (f.dataset.form === "co") {
      const cur = st(); const cos = store.get(K.co, []);
      const co = { id: "co-" + uid(), no: "CO-" + String(cos.length + 1).padStart(3, "0"), ts: new Date().toISOString(), role, roleLabel: ROLES[role].label, title: fd.title.trim(), desc: (fd.desc || "").trim(), type: ui.coType, from: cur };
      if (!co.title) return err("Enter a title.");
      if (co.type === "qty") {
        const it = price(cur.opt).L.find((x) => x.name === fd.line); if (!it) return err("Choose a line item.");
        if (!(fd.qty !== "" && +fd.qty >= 0)) return err("Enter the new quantity.");
        co.line = it.name; co.oldQty = it.qty; co.qty = +fd.qty;
      } else {
        const o = { ...cur.opt, fee: +fd.fee, cont: +fd.cont, esc: +fd.esc, site: !!fd.site, pool: !!fd.pool, soft: !!fd.soft };
        if (![o.fee, o.cont, o.esc].every((v) => Number.isFinite(v) && v >= 0 && v <= 40)) return err("Percentages must be between 0 and 40.");
        co.to = { opt: o, tier: +fd.tier };
        if (JSON.stringify(co.to) === JSON.stringify(cur)) return err("Nothing changes — adjust at least one assumption.");
      }
      cos.push(co); store.set(K.co, cos);
      record({ kind: "co", ref: co.id, title: `${co.no} ${co.title}`, action: "created", note: co.desc });
      toast(`${co.no} created`); rerender();
    } else if (f.dataset.form === "note") {
      const n = (fd.note || "").trim(); if (!n) return; const cb = pendingNote; pendingNote = null; closeDrawer(); cb && cb(n); toast("Comment recorded");
    }
  });
  function budgetCSV() {
    const { rows, tot, tier } = rollup(), Lg = ledger();
    const out = [["Division", `Estimate (${TIER[tier]})`, "Committed", "Invoiced", "Paid", "Cost to complete", "Projected final", "Variance"], ...rows.map((r) => [r.div, r.est, r.committed, r.inv, r.paid, r.ctc, r.proj, r.varc].map((v) => (typeof v === "number" ? Math.round(v) : v))), ["Total", ...[tot.est, tot.committed, tot.inv, tot.paid, tot.ctc, tot.proj, tot.varc].map(Math.round)], [], ["Ledger", "Date", "Ref", "Division", "Vendor", "Description", "Amount", "Linked to", "Void", "Entered by"]];
    for (const [k, l] of LEDGERS) for (const e of Lg[k]) out.push([l, e.date, e.ref, e.div, e.vendor, e.desc, e.amount, e.link ? linkLabel(e.link) : "", e.void ? "void" : "", e.roleLabel]);
    download(`furney-budget-${today()}.csv`, out.map((r) => r.map(csvCell).join(",")).join("\n"));
  }
  function setRole(r) {
    if (!ROLES[r] || r === role) return;
    role = r; store.set(K.role, r);
    el.querySelectorAll("[data-role]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.role === r)));
    el.querySelector(".ws-rolesel").value = r;
    renderNav(); built.clear(); rerender(); toast(`Viewing as ${ROLES[r].label}`);
  }
  function onDocKey(e) { if (isOpen && e.key === "Escape" && !el.contains(e.target)) { if (!drawer.hidden) closeDrawer(); else close(); } }

  /* sanity: the markup chain here must match priceIt */
  try { const s0 = st(), R0 = price(s0.opt); for (const t of [0, 1, 2]) if (Math.abs(markup(R0.direct[t], s0.opt, t) - R0.total[t]) > 1) console.warn("workspace: markup chain differs from priceIt"); } catch (e) { console.warn(e); }

  /* ═════ public API ═════ */
  function open(tabId) {
    const m2 = /[#&]pkg=([^&]+)/.exec(location.hash);
    let scrollPkg = false;
    if (!tabId && m2) { tabId = "packages"; ui.pkgOpen = decodeURIComponent(m2[1]); scrollPkg = true; }
    const m3 = /[#&]adv=([^&]+)/.exec(location.hash);
    if (!tabId && m3) { tabId = "arch"; advice.focusItem(decodeURIComponent(m3[1])); }
    if (!isOpen) { lastFocus = document.activeElement; el.hidden = false; isOpen = true; document.documentElement.classList.add("ws-open"); addEventListener("keydown", onDocKey); }
    storageBanner(); renderNav(); delete cache.center;
    show(tabId || tab);
    requestAnimationFrame(() => { if (scrollPkg && tab === "packages") el.querySelector(`[data-pkg="${CSS.escape(ui.pkgOpen)}"]`)?.scrollIntoView({ block: "start" }); nav.querySelector(`#wst-${tab}`)?.focus({ preventScroll: true }); });
  }
  function close() {
    if (!isOpen) return;
    closeDrawer(); el.hidden = true; isOpen = false; document.documentElement.classList.remove("ws-open"); removeEventListener("keydown", onDocKey);
    if (/[#&](pkg|adv)=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch { /* */ }
  }
  return { open, close, el, get isOpen() { return isOpen; }, _debug: { recCenter, procItems, rollup, coImpact, store, tradePackages, roomPackages, pkgURL }, advice };
}
