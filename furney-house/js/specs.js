// Appliance and fixture specifications: what each item is, read from the plan callouts (model.json plumbing.fixtures,
// casework and the electrical devices on sheet 9). The plans name type, size and fuel but no make or model, so every
// entry says so; "makers in this class" are examples only, never a selection, and no prices are attached here.
const NOT_SPEC = "Not on the plans · selection pending (appliance / fixture allowance in the estimate)";
const NOT_SEL = "Not in the owner's selections book (12/2/2026) · confirm with the builder";

/* ── owner's final selections (Furney · 146 Ash Juniper selections book, compiled 12/2/2026; Ferguson picture books).
   Each entry: sel = make + model as scheduled, fin = finish, also = companion parts, src = page in the book.
   Where the schedule overrides what the plans imply, `name` / `kind` say what was actually chosen. */
const BATH = (l) => { const m = String(l).match(/^(Primary|Bath \d|Powder \d)/i); return m ? m[1].replace(/^primary/i, "Primary") : ""; };
const MYERS = "Signature Hardware Myers SHU1812WH · 21\" rectangular porcelain undermount sink, white";
const CARRAWAY = (lever) => ({ sel: "Signature Hardware Carraway SHK447385 · 1.28 GPF two-piece, elongated, skirted, chair height (seat included)", fin: `White · tank lever ${lever}`, src: "p15–19" });
const LAV = {
  Primary: { sel: `${MYERS} + California Faucets San Elijo 3802-FRG widespread faucet (1.2 GPM)`, fin: "French Gold faucet · white sink", src: "p15" },
  "Bath 2": { sel: `${MYERS} + Brizo Allaria 65368LF-GLLHP-ECO widespread faucet, square spout, HK5367 knob handles`, fin: "Luxe Gold / clear knobs", src: "p16" },
  "Bath 3": { sel: `${MYERS} + Signature Hardware Lexia SHWSCLE808BG widespread faucet`, fin: "Brushed Gold", src: "p17" },
  "Bath 4": { sel: `${MYERS} + Signature Hardware Lexia SHWSCLE808BG widespread faucet`, fin: "Brushed Gold", src: "p17" },
  "Bath 5": { sel: `${MYERS} + Signature Hardware Sefina SHWSCSF807ZBN widespread faucet`, fin: "Brushed Nickel", src: "p18" },
  "Bath 6": { sel: `${MYERS} + Brizo Invari 65376LF-GLLHP widespread faucet, lever handles`, fin: "Luxe Gold", src: "p18–19" },
  "Powder 1": { sel: "Linkasink AC01UM 21\" rectangular concrete undermount sink + GC001 decorative grate + Kohler Components K-T23888 wall-mount faucet with wheel handles", fin: "Black concrete · matte black faucet", src: "p15" },
  "Powder 2": { sel: `${MYERS} + Signature Hardware Hibiscus SHWSCHB107CP single-hole faucet`, fin: "Chrome", src: "p15" },
};
const WC = {
  Primary: { sel: "Kohler Veil K-5401-PA-0 · one-piece intelligent toilet, dual flush, elongated, chair height, quiet-close seat", fin: "White", src: "p16" },
  "Bath 2": CARRAWAY("Brushed Gold"), "Bath 3": CARRAWAY("Brushed Gold"), "Bath 4": CARRAWAY("Brushed Gold"), "Bath 5": CARRAWAY("Brushed Nickel"), "Bath 6": CARRAWAY("Brushed Gold"), "Powder 1": CARRAWAY("Matte Black"), "Powder 2": CARRAWAY("(not listed)"),
};
const ALCOVE_TUB = (fin, trim) => ({ name: "60\" alcove soaking tub with shower", sel: `Jacuzzi Linea MU26959 · 60" × 30" acrylic three-wall alcove tub, right drain + ${trim} pressure-balanced trim, FundamentALL 6" multifunction head, tub spout`, fin: `White tub · ${fin} trim`, src: "p17–18" });
const TUB = { "Bath 3": ALCOVE_TUB("Brushed Gold", "Lexia"), "Bath 4": ALCOVE_TUB("Brushed Gold", "Lexia"), "Bath 5": ALCOVE_TUB("Brushed Nickel", "Sefina") };
const SHOWER = {
  "Bath 2": { sel: "Brizo thermostatic trim T60006 + Kintsu lever, Essential 82392 2.5 GPM head on a 7\" arm, 4\" tile-in square drain", fin: "Luxe Gold", src: "p16" },
  "Bath 6": { sel: "Brizo Invari thermostatic trim T60076, Invari 87476 multi-function head, 4\" tile-in square drain", fin: "Luxe Gold", src: "p19" },
};
function selFixture(f) {
  const l = f.label || "", b = BATH(l);
  switch (f.t) {
    case "range": return { kind: "Dual-fuel range · 4 burners + double griddle, two ovens, 7.8 cu ft", sel: "Wolf DF48450DG/S/P/LP · 48\" dual fuel, double griddle, Gourmet mode", fin: "Stainless steel", src: "p20", hook: "Gas line + 240 V circuit: dual fuel (gas burners and griddle, electric ovens), confirmed by the Wolf selection; vented by the plaster hood above" };
    case "ref": return { name: '48" panel-ready refrigerator', kind: "Over-and-under French door refrigerator with freezer drawers, 28.9 cu ft, panelled to match the cabinets", sel: "Sub-Zero CL4850UFD/O · 48\" Classic over-and-under, panel ready", fin: "Panel ready (cabinet panels)", src: "p20" };
    case "dw": return /drawer/i.test(l)
      ? { sel: "Fisher & Paykel DD24DTX6I1 · 24\" double DishDrawer, 14 place settings", fin: "Panel ready", src: "p20" }
      : { name: '24" panel-ready dishwasher', sel: "Bosch Benchmark SHV9PCM3N · 24\" top control, 16 place settings, CrystalDry", fin: "Panel ready", src: "p20" };
    case "ksink": return { name: "Kitchen sink, faucet + disposal", sel: "Blanco Precis 441478 · 32\" undermount single bowl SILGRANIT", fin: "Cinder sink · Luxe Gold fittings", also: "Brizo Odin 63075LF pull-down faucet + HLK175 lever, Brizo 69080 disposal air switch, RP79275 soap dispenser (Luxe Gold); InSinkErator Pro 750 ¾ HP disposal", src: "p14" };
    case "sink":
      if (/outdoor/i.test(l)) return { sel: "Signature Hardware Ortega SHORUCA2418 · 24\" undermount stainless sink + Ridgeway SHXCRD107ZSS pull-down faucet", fin: "Stainless steel", src: "p14" };
      if (/game/i.test(l)) return { sel: "Blanco Precis 442932 · 13¾\" undermount SILGRANIT bar sink + Brizo Litze 61043LF bar faucet, knurled handle", fin: "Coal Black sink · Matte Black / Luxe Gold faucet", src: "p15" };
      return { sel: "Blanco Precis 522412 · 23½\" undermount SILGRANIT sink + Brizo Odin pull-down faucet", fin: "Cinder sink · Luxe Gold fittings", also: "InSinkErator Pro 750 disposal, Brizo air switch and soap dispenser (Luxe Gold)", src: "p14" };
    case "usink": return { sel: "Blanco Liven 401923 · 25\" dual-mount SILGRANIT laundry sink + Brizo Kintsu 62506LF widespread pull-down faucet, knob handles", fin: "Cinder sink · Lumicoat Luxe Gold faucet", src: "p14" };
    case "dogwash": return { sel: "Brizo Kintsu 62807LF-GL-L · wall-mounted single-hole pot filler, knob handle (scheduled under Utility)", fin: "Lumicoat Luxe Gold", also: "Dog bowl top & riser in Calico White quartz; penny marble mosaic backsplash (selections p4, p9)", src: "p14" };
    case "ice": return /game/i.test(l)
      ? { sel: "JennAir JUIFX15HX · 15\" undercounter ice maker, 25 lb storage", fin: "Panel ready", also: "Beside it in the bar: Landmark L3124UI1BPRGRH 24\" beverage cooler, panel ready", src: "p20" }
      : { name: "Nugget ice maker", sel: "SSRNP110A1SU · 110 lb nugget ice maker (final schedule; the Feb. picture book listed Scotsman SCN60PA-1SU, 15\" panel ready)", fin: "Panel ready", src: "p20, p68" };
    case "wd": return f.stack
      ? { name: "Laundry center", kind: "Single-unit washer over electric dryer, 27\" wide", sel: "LG WKEX200HWA · 4.5 cu ft washer + 7.4 cu ft electric dryer, Center Control", fin: "White", src: "p20" }
      : { sel: NOT_SEL + " (only the primary-closet laundry center is scheduled)", fin: "", src: "" };
    case "grill": return { name: '36" built-in grill', kind: "Built-in LP grill with access doors and drawers below", sel: "Coyote C3SL36LP · SL Series 36\", 90,000 BTU, liquid propane", fin: "Stainless steel", also: "Coyote CLPREG LP regulator, C3-DA2436 and C3-DA2431 double access doors, C3-3DC three-drawer cabinet", src: "p20", hook: "Liquid propane (selected as LP, not natural gas) with regulator; 120 V for lights / ignition" };
    case "fp":
      if (/Great/i.test(l)) return { name: '50" wood-burning fireplace', kind: "Wood-burning firebox with herringbone refractory, gas log set, 16\" sitting hearth", sel: "Majestic Biltmore 50\" wood-burning fireplace, herringbone refractory lining", fin: "Herringbone refractory", also: "30\" gas log set (budget / allowance)", src: "p23" };
      if (/Den/i.test(l)) return { kind: "Direct-vent gas fireplace, tile surround with 16\" sitting hearth", sel: "Majestic Echelon II 60\" direct vent (NG) + black clean-face trim + LP conversion kit", fin: "Black clean-face trim", src: "p23" };
      return { kind: "Outdoor fireplace, 30\" high opening, stone surround with 16\" sitting hearth", sel: "Superior Custom Series 50\" outdoor fireplace", fin: "White herringbone refractory panels", src: "p23" };
    case "tub":
      if (/UM tub/i.test(l)) return { name: "66\" soaking tub", kind: "Drop-in soaking tub set into the stone tub deck", sel: "Jacuzzi Elara JW00959 · 66\" acrylic soaking tub, drop-in + MF35959 linear drain + California Faucets San Elijo 3808 deck-mount roman tub filler with 38.62.20 hand shower", fin: "White tub · French Gold filler", src: "p15–16" };
      return TUB[b] || null;
    case "steam": return { sel: "ThermaSol PROIII-240 steam generator + SignaTouch STCM controller + SteamVection SVRD steam head; California Faucets 9120 shower heads (2), HS-403 multi-function hand shower, PB1 pressure-balance valves", fin: "French Gold shower trim · Polished Nickel steam controls (the book notes they will not match)", src: "p16, p46", hook: "Steam generator ThermaSol PROIII-240 (240 V); its location is not shown on the plans, so confirm with the plumber" };
    case "shower": return SHOWER[b] || null;
    case "lav": return LAV[b] || null;
    case "wc": return WC[b] || null;
    case "wh": case "ws": return { sel: NOT_SEL, fin: "", src: "" };
    default: return null;
  }
}
function selCase(c) {
  const l = c.label || "";
  if (c.t === "col") return /FRZ/.test(l)
    ? { sel: "LSIF5181 · 24\" integrated all-freezer with ice maker (as scheduled; brand not printed)", fin: "Panel ready", src: "p20" }
    : { sel: "LIRBP5170 · 24\" integrated all-refrigerator, BioFresh (as scheduled; brand not printed)", fin: "Panel ready", src: "p20" };
  if (c.t === "hood") return { sel: "Wolf PL461912 · 46\" hood liner insert + Wolf 814423 1,200 CFM internal blower, in the custom plaster hood", fin: "Stainless liner", src: "p20", hook: "Duct to the exterior, 120 V; the 1,200 CFM blower is over 400 CFM, so make-up air is required (IRC M1503.6)" };
  if (/coffee/i.test(l)) return { sel: "Miele CVA7845 · built-in plumbed coffee machine with grinder + Wolf MD24TE/S · 24\" 1.2 cu ft microwave drawer", fin: "CleanTouch steel / stainless", src: "p20" };
  if (/U\.?C\.? ref/i.test(l) && /outdoor/i.test(l)) return { sel: "Avallon AFR242SSODRH · 24\" built-in outdoor refrigerator, 5.66 cu ft, right hinge", fin: "Stainless steel", src: "p20" };
  if (/U\.?C\.? ref/i.test(l)) return { name: '15" wine cooler', kind: "Undercounter single-zone wine cooler in the pantry run", sel: "Landmark L3015UI1WPR-LH · 15\", 23 bottles, LED lighting, lockable left-hinged door", fin: "Panel ready", src: "p20" };
  return null;
}
const withSel = (base, sel) => {
  if (!sel) return { ...base, make: NOT_SPEC };
  const { name, kind, hook, sel: m, fin, also, src } = sel;
  return { ...base, ...(name ? { name } : {}), ...(kind ? { kind } : {}), ...(hook ? { hook } : {}), make: m, fin, also, src, makers: m === NOT_SEL ? base.makers : "" };
};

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

export function specOfFixture(f) { const fn = FIX[f.t]; if (!fn) return null; return { ...withSel(fn(f.label || "", f), selFixture(f)), label: f.label }; }
export function specOfCase(c) { const s = caseSpec(c); return s && { ...withSel(s, selCase(c)), label: c.label }; }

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
  const chosen = s.make !== NOT_SPEC && !String(s.make).startsWith(NOT_SEL);
  return [[chosen ? "Selected" : "Make & model", s.make], ...(s.fin ? [["Finish", s.fin]] : []), ...(s.also ? [["Also", s.also]] : []),
    ["On the plans", s.plan], ["Hookups", s.hook], ...(chosen && s.src ? [["Source", `Owner's selections book, ${s.src}`]] : []),
    ...(s.makers ? [["Makers in this class", s.makers + " (examples, not a selection)"]] : [])];
}
