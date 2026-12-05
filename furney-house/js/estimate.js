// Bottom-up estimate: quantities measured from the 3D model (Q) × unit rates for New Braunfels /
// Texas Hill Country luxury custom work, 2025–2026. Rates: [low, typical, high].
// Sources (search-level, see README): customhomequote.com NB 2026 guide, HomeGuide, HomeAdvisor TX, Fixr, Angi,
// NAHB cost reports. Items marked est:true are allowances we set where no source gave a number.

export const SOURCES = [
  ["New Braunfels luxury custom $/SF", "customhomequote.com — Custom home building costs in New Braunfels, TX (2026 guide)"],
  ["Boerne / Cordillera luxury $/SF", "mykccustomhomes.com — Building a custom home in Boerne, TX"],
  ["Austin 2026 custom costs", "neuhausre.com — Custom home building costs Austin TX 2026"],
  ["Stone veneer, cedar siding, drywall, tile, quartzite", "homeguide.com cost guides; homeadvisor.com; fixr.com"],
  ["Concrete tile / standing-seam roofing (TX)", "homeadvisor.com Texas roof cost; modernize.com"],
  ["Steel-look aluminum windows, multi-slide doors", "viewluxwindows.com 2026; swivl.tech multi-slide guide"],
  ["Builder fee, materials inflation", "NAHB cost-of-constructing & materials PPI (Oct 2026: +5.8% y/y)"],
];

const fmt = (n) => "$" + Math.round(n).toLocaleString("en-US");
export const money = (n) => (n >= 1e6 ? "$" + (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? "$" + Math.round(n / 1e3).toLocaleString("en-US") + "k" : fmt(n));

export function lineItems(Q, meta, opt) {
  const sf = meta.sf, living = sf.living, underRoof = sf.covered;
  const L = [];
  const add = (div, name, qty, unit, rate, note = "", est = false) => L.push({ div, name, qty, unit, rate, note, est });
  const E = Q.elec || {};
  const imp = meta.impervious || {};
  // 02 · Site
  if (opt.site) {
    if (Q.fillCY) add("Sitework", "Earthwork · imported select fill, compaction, rock excavation", Math.round(Q.fillCY + Q.cutCY * 0.6), "cy", [38, 52, 75], `measured on the model: ${Math.round(Q.fillCY).toLocaleString()} CY fill to bring pads to FFE 987.5' + ${Math.round(Q.cutCY).toLocaleString()} CY cut (Strata grading, L1.0)${Q.padCheck ? ` · cross-check, pads only: ${Math.round(Q.padCheck.fillSurveyCY).toLocaleString()} CY fill on the survey vs ${Math.round(Q.padCheck.fillLidarCY).toLocaleString()} CY on USGS lidar (${Math.round(Q.padCheck.cutSurveyCY).toLocaleString()} vs ${Math.round(Q.padCheck.cutLidarCY).toLocaleString()} CY cut); civil engineer to confirm` : ""}`);
    else add("Sitework", "Clearing, cut/fill & rock excavation · sloped river lot", 1, "ls", [60000, 95000, 160000], "Hill Country limestone; built-up circle drive", true);
    if (Q.fillCY) add("Sitework", "Clearing, erosion control & rough grading", 1, "ls", [25000, 40000, 65000], "", true);
    add("Sitework", "Retaining / stone-faced foundation walls", Math.round(Q.plinthSF + 600), "sf face", [35, 45, 70], "measured where grade falls to river + circle-drive wall");
    add("Sitework", "Aerobic septic system", 1, "ls", [22000, 30000, 45000], "Comal County OSSF", true);
    add("Sitework", "Utilities · water, electric service, gas tap, trenching", 1, "ls", [25000, 40000, 65000], "", true);
    if (Q.landBedSF) add("Sitework", "Concrete driveway + motor court", Math.round(Q.driveSF), "sf", [9, 11, 15], "Strata L1.0 layout (circle drive, motor court, approach), measured on the model");
    else add("Sitework", "Concrete driveway + motor court", imp.drive || Math.round(Q.driveSF), "sf", [8, 10, 14], `sheet 2 impervious-cover table · model outline measures ${Math.round(Q.driveSF).toLocaleString()} SF`);
    if (Q.curbWallSF) add("Sitework", "Retaining · concrete curb walls, 30\" max incl. 6\" curb", Math.round(Q.curbWallSF), "sf face", [35, 45, 70], "2 locations on Strata L2.0, measured on the model · rate of the retaining-wall line");
    if (Q.poolDeckSF) add("Sitework", "Pool deck · sawn limestone pavers (Strata L5.2 / L6.0)", Math.round(Q.poolDeckSF), "sf", [30, 40, 58], `measured on the model; the landscape set replaces the sheet 2 concrete flatwork (${(imp.flatwork || 0).toLocaleString()} SF) · rate of the sawn limestone paving line`);
    else add("Sitework", "Pool deck / flatwork", imp.flatwork || Math.round(Q.flatworkSF), "sf", [12, 16, 24], "sheet 2 impervious-cover table");
    if (Q.landBedSF) { // itemized from the Strata Landscape set (L0.0-L6.0), quantities measured on the model
      const sp = Q.plantsBySp || {}, cnt = (k) => sp[k] || 0;
      add("Landscape", "Landscape · limestone boulder / block retaining walls", Math.round(Q.landWallSF || 0), "sf face", [48, 68, 98], `pancake-boulder terrace, entry and drive walls (L4.0 details 3-5) + ${Math.round(Q.blockWallSF || 0)} SF limestone block walls (garage planter, garage-pad L-wall, utility screen) · measured on the model`);
      add("Landscape", "Landscape · sawn limestone paving, pavers & stairs", Math.round((Q.landPaveSF || 0) + (Q.landPaverSF || 0) + (Q.landStairSF || 0)), "sf", [30, 40, 58], `entry walk + landing ${Math.round(Q.landPaveSF || 0)} SF, pavers with block spacers ${Math.round(Q.landPaverSF || 0)} SF, stairs ${Math.round(Q.landStairSF || 0)} SF (L5.x, L6.0)`);
      add("Landscape", "Landscape · planting beds (soil, mulch, shrubs, perennials, grasses)", Math.round(Q.landBedSF || 0), "sf", [9, 14, 22], `${Q.shrubs || 0} shrubs/perennials/grasses at their L5.1-L5.2 symbol positions`);
      add("Landscape", "Landscape · trees (live oak, Mission olive, redbud, mountain laurel, Anacacho orchid)", Q.trees || 0, "ea", [900, 1800, 3500], `container / box trees per L5.1-L5.2: ${cnt("Live oak")} live oak, ${cnt("Mission olive")} Mission olive, ${cnt("Texas redbud")} redbud, ${cnt("Texas mountain laurel")} mountain laurel, ${cnt("Anacacho orchid")} Anacacho orchid`);
      add("Landscape", "Landscape · artificial turf walking zones", Math.round(Q.landTurfSF || 0), "sf", [11, 15, 21], "rear terraces (L5.2)");
      add("Landscape", "Landscape · putting greens", Math.round(Q.landPuttSF || 0), "sf", [18, 25, 36], "rear terraces (L5.2)");
      add("Landscape", "Landscape · zoysia sod lawn", Math.round(Q.landLawnSF || 0), "sf", [1.6, 2.2, 3.2], "");
      add("Landscape", "Landscape · prairie / meadow planting", Math.round(Q.landMeadowSF || 0), "sf", [1.5, 2.6, 4.5], "circle-drive island (L5.1)");
      add("Landscape", "Landscape · irrigation (drip + spray, sleeving per L1.x)", Math.round((Q.landBedSF || 0) + (Q.landLawnSF || 0) + (Q.landMeadowSF || 0)), "sf", [1.4, 2.1, 3.0], "");
      add("Landscape", "Landscape · ALLOWANCE: lighting, limestone trough water feature, fire pit + gravel area, decorative pots, boulder accents, chipping-pad targets", 1, "ls", [35000, 60000, 110000], `allowance, no source rate · L5.x / L6.0: ${Math.round(Q.gravelSF || 0)} SF river gravel, 14 pots, 10 boulder accents, 4 chipping pads`, true);
      if (Q.inlets) add("Landscape", "Landscape · ALLOWANCE: drainage — catch basin + atrium inlets, culvert with headwalls, rip-rap outlets", 1, "ls", [6000, 11000, 18000], `allowance, no source rate · Strata L2.0: ${Q.inlets} inlets, 1 culvert under the drive, 2 rip-rap aprons`, true);
    } else add("Sitework", "Landscape, irrigation, lighting", 1, "ls", [60000, 110000, 200000], "", true);
  }
  if (opt.pool) {
    add("Pool & outdoor", "Gunite pool + raised spa", 1, "ea", [120000, 165000, 250000], Q.poolDeckSF ? `${Math.round(Q.poolSF)} SF water (≈51' × 14' with tanning ledge, entry steps, bench) + 10' × 10' raised spa + feature wall / spillway (Strata L0.0 / L5.2)` : `${Math.round(Q.poolSF)} SF water + spa (sheet 3)`);
    add("Pool & outdoor", "Outdoor kitchen + patio fireplace surround", 1, "ea", [35000, 55000, 90000], "BBQ, sink, UC ref (sheet 8)");
  }
  // 03 · Concrete
  const slab = imp.houseSlab ? imp.houseSlab + (imp.garageSlab || 0) : Math.round(Q.slabSF);
  add("Concrete", "Post-tensioned slab w/ grade beams (house, patios, carport, garage)", slab, "sf", [13, 16, 21], `sheet 2: house ${(imp.houseSlab || 0).toLocaleString()} + garage ${(imp.garageSlab || 0).toLocaleString()} SF · ${Math.round(Q.beamLF)} LF beams modeled`);
  // 04 · Masonry
  add("Masonry", "Chopped Texas limestone veneer", Math.round(Q.stoneSF), "sf", [28, 36, 48], "full-bed, includes chimneys & columns");
  add("Masonry", "Interior stone walls (7 'STONE WALL' callouts, sheet 3)", Math.round(Q.intStoneSF || 0), "sf", [34, 44, 58], "den fireplace wall (both sides), kitchen, great room, foyer, primary bedroom · measured on the model");
  add("Masonry", "Hearths, fireplace surrounds & mantels", 3, "ea", [6000, 9000, 14000], "great room, den, patio", true);
  // 05/06 · Structure & carpentry
  add("Framing", "Wall, floor & roof framing · labor + lumber", underRoof, "sf under roof", [20, 25, 32], `${Q.studs.toLocaleString()} studs · ${Q.joists} I-joists · ${Q.rafters} rafters modeled`);
  add("Framing", "Steel / flitch beams, hardware, cable rails", 1, "ls", [25000, 40000, 70000], "", true);
  add("Carpentry", "Exposed beams + wood T&G ceilings", Math.round(Q.woodCeilSF + 2200), "sf", [14, 18, 26], "rooms tagged WOOD TG + patio ceilings");
  // Cabinet runs estimated from the plan layouts on sheets 3, 4 and 8 (LF of base/tall cabinet; uppers included in the rate)
  const CAB = { kitchen: 54, pantry: 24, "game-room bar": 10, utility: 20, "craft desk": 12, "mud bench + lockers": 14, "primary vanities": 16, "baths 2–6 + powders": 41, "media + great-room built-ins": 26 };
  const cabLF = Object.values(CAB).reduce((a, v) => a + v, 0);
  add("Carpentry", "Custom cabinetry", cabLF, "lf", [900, 1200, 1600], "LF estimated from plan layouts: " + Object.entries(CAB).map(([k, v]) => `${k} ${v}`).join(" · "));
  add("Carpentry", "Interior doors, casing & hardware (D07/D08/D09/D18)", (meta.schedule && meta.schedule.intDoors) || 36, "door", [1400, 2000, 3000], `door schedule: 36 · model places ${Q.intDoors} from the plan door tags`);
  add("Carpentry", "Base, casing, built-ins (per living SF)", living, "sf", [6, 9, 14], "", true);
  add("Carpentry", "Stair · 20 risers, wood treads, 34\" rail", 1, "ls", [25000, 40000, 65000], "sheet 3", true);
  // 07 · Envelope
  add("Roofing", "Flat concrete tile roofing", Math.round(Q.tileSF / 100), "sq", [1100, 1400, 1800], "8/12 & 4/12 gables");
  add("Roofing", "Standing-seam metal roofing", Math.round(Q.metalSF / 100), "sq", [1100, 1400, 1800], "low-slope sheds & awning");
  add("Roofing", "Gutters, flashing, crickets", 1, "ls", [18000, 28000, 40000], "", true);
  add("Envelope", "Vertical wood siding", Math.round(Q.sidingSF), "sf", [14, 18, 26]);
  add("Envelope", "Attic insulation · glass fiber over ceilings, batts at vaults (vented attic)", Math.round(Q.atticSF || 0), "sf", [1.1, 1.5, 2.1], "cover note 7 (attic cross-ventilation) · R-value per IECC Table R402.1.3");
  add("Envelope", "Wall insulation · glass fiber batts", Math.round(Q.battSF), "sf", [1.3, 1.8, 2.6], "sheet 10 wall sections");
  // 08 · Openings
  const sch = meta.schedule || {};
  add("Openings", "Steel-look aluminum windows · 66 units (window schedule)", sch.windowSF || Math.round(Q.windowSF), "sf", [120, 150, 210], `schedule ${sch.windowSF} SF · model measures ${Math.round(Q.windowSF)} SF / ${Q.windowUnits} units`);
  add("Openings", "Storefront / multi-slide walls · SF01–SF09 (storefront schedule)", sch.storefrontSF || Math.round(Q.storefrontSF), "sf", [145, 185, 260], `model finds ${Q.storefronts} of 9 · tariff-exposed (50% §232 on aluminum)`);
  add("Openings", "Exterior doors + hardware (D02/D04/D05)", sch.extDoors || Q.extDoors, "door", [4500, 7000, 11000], "door schedule · pivot entry is part of SF09");
  add("Openings", "Full-view glass garage doors 18'×8' (D01)", sch.garageDoors || 2, "ea", [9000, 12000, 16000]);
  // 09 · Finishes
  const board = Math.round(Q.drywallSF + Q.ceilingSF);
  add("Finishes", "Drywall · level 4/5", board, "sf", [2.6, 3.2, 4.0]);
  add("Finishes", "Paint · interior + exterior trim", board, "sf", [1.8, 2.4, 3.2]);
  add("Finishes", "Wide-plank white oak flooring", Math.round(Q.woodFloorSF), "sf", [16, 20, 26]);
  add("Finishes", "Tile floors", Math.round(Q.tileFloorSF), "sf", [28, 38, 55]);
  add("Finishes", "Shower / tub / backsplash wall tile", 11, "room", [6000, 9000, 15000], "", true);
  add("Finishes", "Countertops · quartzite / natural stone", Math.round(Q.counterSF + 180), "sf", [110, 150, 220]);
  // 10/11 · Specialties & equipment
  add("Specialties", "Fireplaces (3 interior/patio + faux chimney)", 3, "ea", [8000, 12000, 20000]);
  add("Specialties", "Shower glass, mirrors, closet systems, safe-room door", 1, "ls", [45000, 70000, 110000], "", true);
  add("Specialties", "Engineering, survey, permits & testing (structural, MEP, PT slab, energy)", 1, "ls", [40000, 60000, 90000], "by others per sheet 1 note 22 · Comal County / New Braunfels ETJ", true);
  add("Equipment", "Appliance package (48\" range, 48\" ref, DW, ice, bev, W/D ×2, grill)", 1, "ls", [85000, 120000, 180000], "", true);
  // MEP
  add("Plumbing", "Rough-in + set fixtures", Q.plumbingFixtures, "fixture", [1400, 1900, 2600], `${Math.round(Q.pipeLF.cold + Q.pipeLF.hot)} LF supply · ${Math.round(Q.pipeLF.dwv)} LF DWV modeled`);
  add("Plumbing", "Fixtures & trim allowance (luxury)", Q.plumbingFixtures, "fixture", [1200, 2000, 3500]);
  add("Plumbing", "Tankless WH, softener, recirc, gas piping", 1, "ls", [12000, 18000, 26000], `${Math.round(Q.pipeLF.gas)} LF gas modeled`);
  add("HVAC", "Heat pumps + air handlers + ductwork (4 systems)", Q.tons, "ton", [5000, 6200, 8000], `${Q.registers} registers · ${Math.round(Q.flexLF)} LF flex modeled`);
  add("Electrical", "Service, rough & devices (per living SF)", living, "sf", [9, 12, 16], `${Q.elecDevices || 0} devices counted on sheets 7 and 9–10 (house + detached garage): ${E.cans} lights, ${E.recs} receptacles, ${E.switches} switches, ${E.fans} fans`);
  add("Electrical", "Light fixtures allowance", 1, "ls", [45000, 75000, 120000], "", true);
  add("Electrical", "Whole-house generator (26–38 kW)", 1, "ea", [28000, 38000, 52000], "generator area at garage (sheet 4)");
  add("Electrical", "Low voltage · AV, security, lighting control", 1, "ls", [35000, 60000, 110000], "", true);
  for (const it of L) { const m = TAGS.find(([re]) => re.test(it.name)); it.key = m ? m[1] : "other"; it.stage = m ? m[2] : 8; }
  return L;
}

// line → model key (used to light up the matching elements in 3D) and build-sequence stage (for the cash-flow curve)
const TAGS = [
  [/^Clearing/, "site", 0], [/^Retaining/, "retaining", 1], [/^Aerobic septic/, "septic", 4], [/^Utilities/, "utilities", 1],
  [/^Concrete driveway/, "drive", 9], [/^Pool deck/, "flatwork", 9], [/^Landscape/, "landscape", 9], [/^Earthwork/, "site", 0], [/^Gunite pool/, "pool", 9], [/^Outdoor kitchen/, "outkitchen", 9],
  [/^Post-tensioned slab/, "slab", 1], [/^Chopped Texas limestone/, "stone", 7], [/^Interior stone/, "intstone", 8], [/^Hearths/, "intstone", 8],
  [/^Wall, floor & roof framing/, "framing", 2], [/^Steel \/ flitch/, "steel", 2], [/^Exposed beams/, "beams", 8], [/^Custom cabinetry/, "cabinets", 8],
  [/^Interior doors/, "intdoors", 8], [/^Base, casing/, "trim", 8], [/^Stair/, "stair", 8],
  [/^Flat concrete tile/, "tile", 7], [/^Standing-seam/, "metalroof", 7], [/^Gutters/, "gutters", 7], [/^Vertical wood siding/, "siding", 7],
  [/^Attic insulation/, "foam", 5], [/^Wall insulation/, "batt", 5],
  [/^Steel-look aluminum windows/, "windows", 3], [/^Storefront/, "storefront", 3], [/^Exterior doors/, "extdoors", 3], [/^Full-view glass garage/, "garagedoors", 7],
  [/^Drywall/, "drywall", 6], [/^Paint/, "paint", 8], [/^Wide-plank white oak/, "woodfloor", 8], [/^Tile floors/, "tilefloor", 8], [/^Shower \/ tub/, "walltile", 8], [/^Countertops/, "counters", 8],
  [/^Fireplaces/, "fireplaces", 4], [/^Shower glass/, "specialties", 8], [/^Engineering, survey/, "other", 0], [/^Appliance package/, "appliances", 8],
  [/^Rough-in \+ set/, "plumb", 4], [/^Fixtures & trim/, "plumbfix", 8], [/^Tankless WH/, "plumbmisc", 4],
  [/^Heat pumps/, "hvac", 4], [/^Service, rough/, "elec", 4], [/^Light fixtures/, "lights", 8], [/^Whole-house generator/, "generator", 9], [/^Low voltage/, "lowvolt", 4],
];

// Construction schedule for a ~9,250 SF Hill Country custom (months from start; overlaps are normal).
export const SCHEDULE = [
  [0, 1.5], [1, 3], [2.5, 5.5], [5, 7], [6, 8.5], [8.5, 9.25], [9, 10.75], [7, 11.5], [10.5, 16.5], [14, 19],
];
// Cumulative spend by month: each line spreads evenly over its stage window; GC/fee/contingency spread over the whole job.
export function cashFlow(R, tier) {
  const end = Math.max(...SCHEDULE.map((s) => s[1]));
  const months = Math.ceil(end);
  const spend = new Array(months + 1).fill(0);
  const add = (v, a, b) => { for (let m = 0; m < months; m++) { const o = Math.max(0, Math.min(b, m + 1) - Math.max(a, m)); if (o > 0) spend[m + 1] += (v * o) / (b - a); } };
  for (const it of R.L) { const [a, b] = SCHEDULE[it.stage] || SCHEDULE[8]; add(it.qty * it.rate[tier], a, b); }
  add(R.total[tier] - R.direct[tier], 0, end);
  for (let m = 1; m <= months; m++) spend[m] += spend[m - 1];
  return { months, end, cum: spend };
}

export function priceIt(Q, meta, opt) {
  const L = lineItems(Q, meta, opt);
  const tiers = [0, 1, 2];
  const direct = tiers.map((t) => L.reduce((s, it) => s + it.qty * it.rate[t], 0));
  const gc = tiers.map((t, i) => (opt.gc === false ? 0 : direct[i] * [0.07, 0.09, 0.11][t])); // general conditions can be switched off to see the cost of the work alone
  const sub = tiers.map((t, i) => direct[i] + gc[i]);
  const soft = tiers.map((t, i) => (opt.soft ? sub[i] * [0.04, 0.05, 0.07][t] : 0));
  const fee = tiers.map((t, i) => (sub[i] + soft[i]) * (opt.fee / 100));
  const cont = tiers.map((t, i) => (sub[i] + soft[i] + fee[i]) * (opt.cont / 100));
  const esc = tiers.map((t, i) => (sub[i] + soft[i] + fee[i] + cont[i]) * (opt.esc / 100));
  const total = tiers.map((t, i) => sub[i] + soft[i] + fee[i] + cont[i] + esc[i]);
  // group by division
  const byDiv = new Map();
  for (const it of L) {
    const d = byDiv.get(it.div) || { div: it.div, items: [], v: [0, 0, 0] };
    d.items.push(it); tiers.forEach((t) => (d.v[t] += it.qty * it.rate[t])); byDiv.set(it.div, d);
  }
  return { L, divs: [...byDiv.values()], direct, gc, soft, fee, cont, esc, total, living: meta.sf.living, underRoof: meta.sf.covered };
}
export { fmt };
