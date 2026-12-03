// Appliance and fixture specifications: what each item is, read from the plan callouts (model.json plumbing.fixtures,
// casework and the electrical devices on sheet 9). The plans name type, size and fuel but no make or model, so every
// entry says so; "makers in this class" are examples only, never a selection, and no prices are attached here.
const NOT_SPEC = "Not on the plans · selection pending (appliance / fixture allowance in the estimate)";

// t → spec; fn(label) lets one type read its plan callout (sizes, room)
const FIX = {
  range: () => ({ name: '48" range', tag: '48" range', kind: "Pro-style range · gas cooktop, two ovens", plan: '"48" range (gas)" on sheet 3, with a 240 V receptacle behind it on sheet 9', hook: "Gas line + 240 V circuit (consistent with a dual-fuel range: gas burners, electric ovens); vented by the plaster hood above", makers: "Wolf, Thermador, Monogram, Miele" }),
  ref: () => ({ name: '48" built-in refrigerator', tag: '48" ref', kind: "Built-in refrigerator / freezer with ice & water", plan: '"48" fridge (ice/water)" on sheet 3', hook: "Cold water line for ice and water; dedicated 120 V receptacle (dashed on sheet 9)", makers: "Sub-Zero, Thermador, Monogram, Miele" }),
  dw: (l) => /drawer/i.test(l)
    ? { name: "Dishwasher drawers", tag: "DW drawers", kind: "Double-drawer dishwasher, 24\" class, in the wet-bar run", plan: '"DW drawers" on sheet 8 (pantry elevation)', hook: "Hot water, drain to the bar-sink trap, 120 V (concealed receptacle dashed on sheet 9)", makers: "Fisher & Paykel, Bosch" }
    : { name: '24" dishwasher', tag: "DW", kind: "Built-in dishwasher in the island, beside the sink", plan: '"DW" on sheet 3; width not dimensioned, 24" is the standard opening', hook: "Hot water, drain to the sink trap / air gap, 120 V (concealed receptacle dashed on sheet 9)", makers: "Miele, Bosch Benchmark, Cove, Thermador" },
  ksink: () => ({ name: "Kitchen sink + disposal", tag: "Sink", kind: "Main prep sink in the island, with disposal", plan: '"sink + disposal" on sheet 3; disposal air-switch push button at the counter on sheet 9', hook: "Hot / cold, 2\" drain, 120 V switched disposal circuit", makers: "" }),
  sink: (l) => /outdoor/i.test(l)
    ? { name: "Outdoor kitchen utility sink", tag: "Sink", kind: "Outdoor-rated utility sink in the grill counter", plan: '"utility sink" on sheet 3 (outdoor kitchen)', hook: "Hot / cold with freeze protection, drain", makers: "" }
    : { name: /game/i.test(l) ? "Game room bar sink" : "Pantry bar sink", tag: "Bar sink", kind: "Bar / prep sink with faucet", plan: `"${l}" on sheet 3${/pantry/i.test(l) ? " and the sheet 8 elevation" : ""}`, hook: "Hot / cold, drain; disposal push button at the pantry counter on sheet 9", makers: "" },
  usink: () => ({ name: "Utility sink", tag: "Utility sink", kind: "Deep utility sink in the utility counter", plan: '"Utility sink" on sheet 3', hook: "Hot / cold, drain", makers: "" }),
  ice: (l) => ({ name: '15" undercounter ice maker', tag: "Ice", kind: `Clear-ice maker under the counter${/game/i.test(l) ? " (game room bar)" : " (pantry)"}`, plan: `"${l.replace(/ice maker/i, "ice")}" on sheet 3; width not dimensioned, 15" is the standard unit`, hook: "Cold water line, floor drain or drain pump, 120 V (concealed receptacle dashed on sheet 9)", makers: "Scotsman, Sub-Zero, U-Line, Hoshizaki" }),
  wd: (l, f) => f && f.stack
    ? { name: "Stacked washer + dryer", tag: "W/D", kind: "Stacked front-load pair in the primary closet, electric dryer", plan: '"stack W/D" on sheet 3; 240 V receptacle beside it on sheet 9', hook: "Washer box (hot / cold, drain), 120 V washer, 240 V / 30 A dryer, 4\" dryer vent to the exterior", makers: "Miele, Electrolux, LG, Bosch" }
    : { name: "Washer + dryer", tag: "W/D", kind: "Front-load pair under the counter, electric dryer", plan: '"Washer / dryer" on sheet 3; 240 V dryer receptacle on sheet 9', hook: "Washer box (hot / cold, drain), 120 V washer, 240 V / 30 A dryer, 4\" dryer vent to the exterior", makers: "Electrolux, LG, Miele, Speed Queen" },
  wh: () => ({ name: "Tankless water heater", tag: "Tankless WH", kind: "Gas tankless, wall-hung", plan: '"Tankless water heater (gas)" on sheet 3', hook: "Gas supply, cold in / hot out with isolation valves, flue to the exterior, 120 V, condensate drain if a condensing unit", makers: "Rinnai, Navien, Noritz" }),
  ws: () => ({ name: "Water softener", tag: "Softener", kind: "Whole-house softener on the main line", plan: '"Water softener" on sheet 3', hook: "Main line with bypass, drain, 120 V", makers: "" }),
  grill: () => ({ name: "Built-in gas grill", tag: "Grill", kind: "Drop-in grill in the outdoor kitchen counter", plan: '"BBQ grill (gas)" on sheet 3; size not dimensioned', hook: "Gas line with shut-off, 120 V for ignition / lights (appliance receptacles dashed on sheet 9)", makers: "Lynx, Hestan, Twin Eagles, DCS" }),
  fp: (l) => { const sz = (l.match(/(\d+)\\?"/) || [])[1]; return { name: `${sz ? sz + '" ' : ""}${/DV/.test(l) ? "direct-vent " : ""}gas fireplace`, tag: "Fireplace", kind: `${l.replace(/\s*\d+\\?"?.*$/, "").trim() || "Fireplace"} · gas firebox${/patio/i.test(l) ? ", outdoor-rated" : ""}`, plan: `"${l}" on sheet 3, surround on sheet 8`, hook: "Gas line with key / shut-off valve, 120 V, vent or chimney per the unit", makers: "Heat & Glo, Travis Industries, Montigo, Isokern (masonry)" }; },
  tub: (l) => /UM/.test(l)
    ? { name: "Soaking tub in a stone deck", tag: "Tub", kind: "Undermount tub set into the stone tub deck", plan: '"UM tub in deck" on sheet 3', hook: "Deck-mount or wall-mount filler, drain / overflow; access panel recommended", makers: "" }
    : { name: "Tub / shower combination", tag: "Tub", kind: `${l.replace(/ tub\/shower/i, "")} tub with shower over`, plan: `"${l}" on sheet 4`, hook: "Tub / shower valve, drain / overflow", makers: "" },
  steam: () => ({ name: "Steam shower", tag: "Steam", kind: "Enclosed shower with seat and steam", plan: '"Steam shower" on sheet 3', hook: "Steam generator (location and 240 V circuit not shown on the plans; confirm), sloped ceiling, vapor-proof enclosure", makers: "Mr. Steam, ThermaSol" }),
  shower: (l) => ({ name: "Walk-in shower", tag: "Shower", kind: `${l.replace(/ shower/i, "")} shower, tiled with glass`, plan: `"${l}" on sheet 3`, hook: "Pressure-balance valve, head, linear drain", makers: "" }),
  lav: (l) => ({ name: "Lavatory sink", tag: "Lav", kind: `${l.replace(/ lav.*$/i, "")} vanity sink and faucet`, plan: `"${l}" on sheet ${/Bath [345]|Powder 2/.test(l) ? 4 : 3}`, hook: "Hot / cold, 1¼\" drain", makers: "" }),
  wc: (l) => ({ name: "Toilet", tag: "WC", kind: `${l.replace(/ toilet/i, "")} toilet`, plan: `"${l}" on sheet ${/Bath [345]|Powder 2/.test(l) ? 4 : 3}`, hook: "Cold supply, 3\" drain", makers: "" }),
  dogwash: () => ({ name: "Dog water station", tag: "Dog water", kind: "Filling spout / bowl station in the utility counter", plan: '"Dog water station" on sheet 3', hook: "Cold water, drain", makers: "" }),
  hb: () => ({ name: "Hose bib", tag: "", kind: "Exterior frost-free hose bib", plan: "Hose bib on sheet 3 / 7", hook: "Cold water with an interior shut-off", makers: "" }),
  pool: () => ({ name: "Pool equipment", tag: "Pool equip.", kind: "Pump, filter and heater pad", plan: '"Pool equipment" on the site / landscape sheets', hook: "Gas (heater), 240 V, bonding", makers: "" }),
};
// tap radius (plan feet) around a fixture's plan tag that still means "this item"
const RAD = { range: 2.4, ref: 2.4, dw: 1.3, ksink: 1.7, sink: 1.3, usink: 1.4, ice: 1.0, wd: 3.0, wh: 1.5, ws: 1.2, grill: 2.2, fp: 3.0, tub: 3.4, steam: 3.0, shower: 2.6, lav: 1.4, wc: 1.4, dogwash: 1.0, hb: 0.7, pool: 5 };

// casework that is an appliance (panel-ready columns, the hood, the coffee / microwave tower, undercounter refrigerators)
function caseSpec(c) {
  const l = c.label || "";
  if (c.t === "col") { const frz = /FRZ/.test(l); return { name: `24" ${frz ? "freezer" : "refrigerator"} column`, tag: frz ? '24" FRZ' : '24" REF', kind: "Panel-ready column with a rift oak panel to match the cabinets", plan: `"${l.replace(/\s*·.*$/, "")}" on sheets 3 / 8`, hook: `120 V (concealed receptacle dashed on sheet 9)${frz ? "; water line if an ice maker is chosen" : ""}`, makers: "Sub-Zero, Thermador, Miele, Liebherr" }; }
  if (c.t === "hood") return { name: "Range hood", tag: "Hood", kind: "Custom plaster hood, 4'-8\" wide, with a ventilation insert", plan: `"${l}" on sheets 3 / 8`, hook: "Duct to the exterior, 120 V; a 48\" range hood usually exceeds 400 CFM, which triggers make-up air (IRC M1503.6)", makers: "Insert: Best, Wolf, Vent-A-Hood" };
  if (/coffee/i.test(l)) return { name: "Built-in coffee system + microwave drawer", tag: "Coffee / MW", kind: "Tall appliance tower: plumbed coffee maker over a microwave drawer", plan: `"${l}" on sheet 3`, hook: "Two 120 V receptacles (dashed on sheet 9); water line if a plumbed coffee system is chosen", makers: "Coffee: Miele, Thermador, Wolf · Drawer: Sharp, Wolf" };
  if (/U\.?C\.? ref/i.test(l)) return { name: /outdoor/i.test(l) ? "Outdoor undercounter refrigerator" : "Undercounter refrigerator", tag: "U.C. ref", kind: `Undercounter refrigerator${/outdoor/i.test(l) ? ", outdoor-rated" : " in the pantry run"}`, plan: `"${l}" on sheet 3`, hook: "120 V (concealed receptacle dashed on sheet 9)", makers: "Sub-Zero, True Residential, U-Line, Perlick" };
  return null;
}
const pointRect = (x, y, r, pad = 0) => Math.max(r[0] - pad - x, x - r[2] - pad, r[1] - pad - y, y - r[3] - pad, 0) === 0 ? 0 : Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3]));

export function specOfFixture(f) { const fn = FIX[f.t]; if (!fn) return null; const s = fn(f.label || "", f); return { ...s, make: NOT_SPEC, label: f.label }; }
export function specOfCase(c) { const s = caseSpec(c); return s && { ...s, make: NOT_SPEC, label: c.label }; }

// the specific item at a tapped point (plan x, y, level): nearest fixture tag within its radius, else an appliance casework box
// z: height of the tap above the floor; items only answer for the heights they occupy (the hood is not the range below it)
const ZMAX = { range: 3.6, dw: 3.1, ice: 3.1, ksink: 4.2, sink: 4.2, usink: 4.2, lav: 4.2, wc: 3.2, grill: 4.2, dogwash: 4.2, hb: 3 };
export function specAt(model, x, y, lvl, { fixtures = true, z = 0 } = {}) {
  let best = null;
  if (fixtures) for (const f of model.plumbing.fixtures) {
    if (f.lvl !== lvl || !FIX[f.t] || z > (ZMAX[f.t] ?? 9.5)) continue;
    const d = Math.hypot(f.x - x, f.y - y) / (RAD[f.t] || 1.5);
    if (d < 1 && (!best || d < best[0])) best = [d, specOfFixture(f)];
  }
  for (const c of model.casework || []) {
    if (c.lvl !== lvl) continue;
    if (!fixtures && !(c.t === "col" || c.t === "hood" || /coffee/i.test(c.label || ""))) continue;
    const s = caseSpec(c); if (!s) continue;
    if (pointRect(x, y, c.r, 0.25) !== 0) continue;
    if (c.z0 != null && (z < c.z0 - 0.3 || z > (c.z1 ?? 10) + 0.3)) continue; // hoods and uppers live above the counter
    const d = c.z0 != null ? 0 : 0.5; // a hit inside a raised box is that box; otherwise a direct fixture hit ranks first
    if (d < 1 && (!best || d < best[0])) best = [d, specOfCase(c)];
  }
  return best && best[1];
}

// every tagged item, for the plan labels: [{ x, y, lvl, tag }]
export function specTags(model) {
  const out = [];
  for (const f of model.plumbing.fixtures) { const s = FIX[f.t] && specOfFixture(f); if (s && s.tag && !["lav", "wc", "shower", "dogwash"].includes(f.t)) out.push({ x: f.x, y: f.y, lvl: f.lvl, tag: s.tag, name: s.name }); }
  for (const c of model.casework || []) { const s = specOfCase(c); if (s) out.push({ x: (c.r[0] + c.r[2]) / 2, y: (c.r[1] + c.r[3]) / 2, lvl: c.lvl, tag: s.tag, name: s.name }); }
  return out;
}

export function specRows(s) {
  return [["On the plans", s.plan], ["Hookups", s.hook], ["Make & model", s.make], ...(s.makers ? [["Makers in this class", s.makers + " (examples, not a selection)"]] : [])];
}
