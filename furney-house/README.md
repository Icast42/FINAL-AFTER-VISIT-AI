# Furney Residence: digital twin and bottom-up estimate

This is an interactive 3D model of the Furney residence, built from the MSA Architecture plan set **2GL-5-9250** (issue 01.14.26, Keith Wing Custom Builders).

- The house is 9,250 SF conditioned and 12,870 SF under roof.
- The viewer is styled like the BYLD Intelligence portal: Three.js r160, the same dark glass UI, and the same magenta → cyan accents.

## Run it locally

```bash
node furney-house/serve.mjs        # http://localhost:4400   (PORT=5000 to change)
```

- The server has no dependencies.
- Three.js r160 is vendored in `vendor/three/`, so the viewer works offline.

## Put it online (Render, free static site)

1. Open https://render.com/deploy?repo=https://github.com/Icast42/FINAL-AFTER-VISIT-AI/tree/claude/vigilant-faraday-jj89yl, sign in to Render and click **Apply**. Render reads `render.yaml` at the repo root and creates a static site called `furney-residence`.
2. The link is `https://furney-residence.onrender.com`, or `furney-residence-xxxx.onrender.com` if that name is taken.
3. Every push to this branch redeploys it. After the PR merges, switch the site's branch to `main` in Render.

Details:
- Only the viewer files are published (`index.html`, `css`, `js`, `data`, `vendor`); the build tools and README are not.
- Search engines are told not to index it.
- Anyone who has the link can open it.



| Control | What it does |
|---|---|
| **Build sequence slider (0–9)** | Steps through construction: lot → foundation (PT slab, grade beams, tendons) → framing (studs @ 16", I-joists, rafters) → dry-in → MEP rough-in → insulation → drywall → exterior finishes → interior finishes → complete |
| **System chips** | Turn on any layer at any stage: walls & stone, roof, windows & doors, floors/ceilings/fixtures, studs & framing, electrical, plumbing & gas, HVAC, insulation, foundation, site & pool |
| **X-ray bar (on the 3D view)** | One tap: **All · Plumbing · Electrical · Studs · HVAC**. The building ghosts out in tiers (shell almost invisible, floors as a faint plan, fixtures as context) and the chosen system is drawn on top, so pipes, wires and ducts are never hidden behind walls. **Floor: Both · 1st · 2nd** isolates one level. Tapping in X-ray selects the pipe/wire/stud under the cursor. |
| **X-ray slider** | Fine control of how much the finishes fade |
| **Cut / level** | Dollhouse section at Level 2, Level 1 or slab. The plane is adjustable. Ceiling-level systems stay visible for the level you cut. |
| **Views** | Front, rear/pool, drive-up, walk-up entry, aerial, top/plan, great room, garage. These match the perspectives on sheets 1, 4 and 5. |
| **Tap anything** | Shows what it is and where it came from: sheet reference, level, room, coordinates |
| **Estimate panel** | Bottom-up takeoff × unit rates. You can switch low/typical/high, change fee, contingency and escalation, and toggle site, pool and soft costs. **"How close is it?"** takes the real bid and shows the variance for each tier. |

### Round 2 additions

These ideas came from the BYLD portal; the code is separate.

- **Estimate and model are linked.**
  - Tap 👁 on a trade, or tap any line item, to light up just those elements in 3D. Everything else ghosts out.
  - Tap any element to see its line item as qty × rate = cost.
- **Bid by trade.** Tick "Enter the bid by trade" to type each trade's bid and see the variance for each trade and for the total.
  - Bids and the actual contract amount are saved in the browser.
  - **Export CSV** writes the whole estimate, plus your bids, for side-by-side comparison.
- **Schedule and cash flow.** A 19-month schedule sits under the build slider: a Gantt strip plus a cumulative-cost S-curve showing $ spent at each stage. **▶ Play build** animates the whole sequence: walls rise during framing and cladding climbs during exterior finishes.
- **Room inspector.** It shows area, ceiling, floor, cans/receptacles/switches/fans counted inside the room outline, plumbing fixtures, glazing SF and finish cost.
- **Tools:**
  - 📏 Measure: click two points; snaps to corners; shows ft-in plus plan and height deltas.
  - **Lift roof**
  - **Snapshot PNG**
  - **Copy view link:** stage, layers, X-ray, cut, tier and camera are kept in the URL hash.
- **Sun study.** Real solar position for New Braunfels (NOAA algorithm, CDT/CST) by month and time of day, so you can check shading on the patios and pool.
- **Doors from the plan's door tags.**
  - 36 of 36 interior doors are placed: D07 swing, D08 pocket, D09 double pivot, D18 hidden plank-wall door.
  - Untagged gaps render as open trim (cased) openings.

## Where the data comes from: the plan set itself

The plans are vector PDFs, so `tools/` reads the geometry directly instead of tracing images.

| Source sheet | What it provides |
|---|---|
| Sheets 3 and 4 (1/4" = 1'-0", 18 pt/ft) | Walls, from the gray wall fills and their clip paths |
| Sheets 3 and 4 | Openings, from gaps in collinear wall runs, each matched to its window or storefront callout for size, head height and transoms |
| Sheets 3 and 4 | Rooms, finishes and ceiling heights, from the room labels |
| Sheet 7 roof plan | Roof masses, edges and pitch arrows, with heights checked against the elevations on sheets 5–6 |
| Sheet 7 roof plan | Exterior envelope, from the blue dashed wall outline |
| Sheets 9 and 10 | Electrical, from symbol signatures in the vector data |
| Sheet 2 | Site: slab, driveway, flatwork and garage pad, from the impervious cover plan |

The electrical layer is a typed transcription of every device on sheets 9–10 and the detached-garage electrical plan on sheet 7. That is 709 devices: 212 recessed cans, 243 receptacles (including GFI/WP, EV plugs and garage-door-opener receptacles), 142 switches including 3- and 4-way, 17 fans, sconces, floods, garage LED panels, pendants, strips, smoke/CO and TV/data. Each sits at its mounting height, and every lighting circuit is drawn as on the sheets.

### Checks against the drawings (re-audited 12/02 against every dimension string, elevation and section)

| Check | Drawings | Model |
|---|---|---|
| Scale (330 dimension strings, sheets 3–4) | as written | all within ±0.2" once paired correctly |
| House framing | 138'-0" × 103'-4" | 138.06' × 103.37' |
| House overall incl. stone | 138'-11" × 104'-3" | 139'-1¾" × 104'-4½" (5½" stone each side; the steam-room bump-out is stone per sheets 5–6 and ends 1" past the sheet 3 overall dimension line) |
| Garage | 21'-8" × 49'-11" framing · 22'-7" × 50'-10" stone | 22'-7¼" × 50'-10¼" stone; all four walls, D01 ×2, D02 and 4 windows from the sheet 4 plan, placed from the site plan |
| First floor living | 7,110 SF | ≈7,131 SF |
| House slab · patios + carport + entry | 9,485 SF · 2,391 SF | 9,406 · 2,417 SF |
| Driveway · flatwork · slab (estimate) | 8,637 · 2,078 · 9,495 + 1,148 SF (sheet 2 table) | priced from the table |
| Windows · storefronts | 66 units · 9 / 107.5 LF | 66 · 9 / 107 LF |
| Interior doors | 36 (door schedule) | 36, placed from the D07/D08/D09/D18 tags |
| Overall height | "APPR. 31'-5½"" | ridge 31'-6" |
| Second floor | 12'-6" (stair, beds 3–4, media) · loft + front tower 2 risers up | 12'-6" / 13'-6" |
| Roof ridges and eaves (21 roof pieces) | elevations + sections, ±0.1' | each within 0.2', edges snapped to the sheet 7 roof-plan outline |
| Chimney tops | 18.1 · 36.3 · 28.9 ft | same |

### Landscape set (Strata Landscape, 2026-07-31, L0.0-L6.0)

- **Finished floor:** FFE 987.5' for both the house and the detached garage. The model's datum moved from 981.5' to 987.5', so the house now sits about 11½ ft above existing grade at its centre, which matches the stone foundations on the elevations.
- **Surfaces:** classified from L0.0 and vectorized, then registered on the house slab outline at scale 1.00:
  - driveway and motor court, from the stipple of vector marks on L1.0
  - sawn limestone paving, planting beds, artificial turf walking zones, putting greens, zoysia lawn, meadow
- **Grading:** 65 spot / TOW / BOW / TOS / BOS / proposed-contour labels set the pad levels. Rear terraces step down to the river.
- **Walls:** boulder and block walls only where the plan draws a wall band or gives TOW/BOW. Elsewhere the fill grades out at 2:1.
- **Planting:** 109 plants from L5.1/L5.2 (live oaks, Mission olives, Texas redbuds, mountain laurels, shrubs, grasses), plus beds filled at plan density.
- **Estimate:** landscape and earthwork are itemized from these quantities.

### Plan-vs-model overlay audit (12/02)

Every sheet was compared against the model drawn at the drawing's own scale:
- **Plans (sheets 3–4):** the model sliced at 4', 5'-6" and 2'-6" (casework) and laid over the 1/4" plans
- **Elevations (sheets 5–7, including the garage):** orthographic renders registered to each drawing by edge and silhouette matching, plus material-coded renders (stone red, siding orange)
- **Roof plan (sheet 7):** top view laid over the roof plan
- **Interiors (sheet 2 perspectives, sheet 8 elevations and Section A):** the model rendered from the same camera positions
- **Site (sheet 2):** contours, plus a watertightness check that floods each floor slice from outside and reports any room it reaches

Found and fixed:
- **Stone vs siding:** 22 wall faces were re-read from the four elevations, plus both L2 main gable ends.
- **Bedroom 4:** the 9' mulled window in the rear wall was a 6' hole.
- **Gable infill** covered Bed 3's window, the balcony and the kid's loft. It now fills only open gable triangles.
- **Grade** now comes from the sheet 2 contours (all 21 labels exact, FF 981.5'). The house, pool terrace, garage (lot cut) and motor court sit on pads, with stone foundation and concrete retaining walls down to grade on the river side, as on sheets 5–6.
- **Casework:** 51 built-ins measured off the plans and sized from sheet 8.
  - Kitchen: range wall with hood, island 5'-1" × 9'-1", perimeter runs
  - Wet bar, pantry and coffee tower
  - Game-room bar and outdoor kitchen
  - Mud bench, utility run, washer/dryer counter, craft desk
  - Every vanity, the primary closet system and island
  - Great-room built-ins and raised hearths
- **Columns:** 17" stone column wraps at the patio, carport and balcony posts.
- **Doors:** the D05 doors are solid, per the door schedule.
- **Garage electrical (sheet 7)** was missing: 4 LED panels, 11 GFI receptacles, 2 EV plugs, 2 door-opener receptacles, 3 switches, the generator receptacle and disconnect, 5 wall lights and 2 floods. The 10'-0" garage ceiling was missing too.
- **Exterior details:** tower metal panel; entry lanterns, eave floods and garage sconces; garage front siding bay.
- **Interior stone:** both foyer walls and the great-room fireplace wall (sheet 2 perspectives, Section A).
- **Wall heights:** interior walls now reach the highest ceiling beside them. They were stopping short of the 14' great room, the 12' kitchen and the 11' L2 landing.
- **Vaults:** walls beside vaulted rooms run up to the vault, and the foyer vault is closed at its end.
- **Valleys:** roof pieces stop where they run under another roof. Their buried parts were hanging into the great room. Roof area is now counted only where it is real roof.

Fixed in the earlier audit:
- **Great-room roof** was 2'-5" too low.
- **Garage roof** was 1'-6" too high.
- **Shed eaves** were up to 1'-4" off.
- **Kid's loft** was missing from the second floor.
- **Foyer** was split by a phantom opening.
- **Garage** was 4" too narrow and about 1' out of place.
- **Exterior stone** had no thickness.
- **Wall tops showing through roofs**: wall tops now follow the roof at the outside of the stone, not at the framing, so they stay under the roof. Interior walls and flat ceilings also stop under the roof deck. An automated check scans every wall, cap and ceiling vertex against the roof surfaces and found 340 spots before this fix. 5 remain: 2 at 0.03 ft, 1 exactly on an eave line, and 2 hidden inside the second-floor attic.
- **Game-room roof extension** drew a phantom second slope because its ridge lies outside its footprint. Each roof piece is now clipped to its own footprint.
- **Garage**: stone returns at corners and jambs, and the D02 man door has side jambs and a framed half-lite.

### Things the plan set does not include, modeled as design intent and labeled as such in the app

- **Plumbing and gas.** These are designed rough-ins.
  - Fixture locations are read from sheets 3–4.
  - Supply is PEX home-runs from a mud-room manifold.
  - Drains are PVC under the slab to an aerobic septic system.
  - Gas runs to the range, three fireplaces, the grill, the tankless water heater, the pool and the generator.
- **HVAC.** Four heat-pump systems, using the condenser pads on sheet 3 and the A/C closets on sheet 4. Tonnage and duct routing are assumed.
- **Structure.** Slab, beams and framing sizes are typical. Sheet 1 note 22 says the structural design is by others.
- **Assumed locations.** The main panel, the gas meter and the PEX manifold are not on the plans.

## Intelligence panel and walk-through

The **Intelligence** button in the header opens five tabs computed from the same model the 3D view draws (`js/intel.js`):

- **Precision BOM.** Studs grouped by cut length, plates, headers, rafters, I-joists, sheathing, drywall, insulation, every electrical device, wire by gauge and circuit class, plumbing fixtures with fitting kits, pipe by system, and HVAC.
  - Wire routing chains each device type to its nearest neighbours, up to a per-circuit cap, then home-runs to the nearest of the 4 panels drawn on sheets 9–10.
- **Optimization.** First-fit-decreasing cutting stock (⅛" kerf) on the real member lengths, compared with a conventional order. It covers studs, plates, rafters, I-joists, and wall drywall (horizontal hang, 54" board on 9' walls). It reports quantities saved only; no prices are assumed.
- **QC · conflicts.** Automated checks, each with a **Show** button that flies the camera to it:
  - IRC R310 egress at every bedroom
  - R314 smoke alarms
  - R303.3 bath exhaust
  - NEC 210.8 GFCI areas
  - fixtures outside room outlines
  - studs inside rough openings
  - documents missing from the set
- **Recommendations.** Plan-specific architectural, luxury, systems and energy items. Each gives its location, the reason, confidence, the approval needed, and a range labelled *allowance, unverified* where one applies.
- **Versions.** Save the estimate assumptions under a name, compare any two by division, or apply one. Versions are stored in this browser only.

Every row carries a reliability tag:

- **Verified:** read from the plan set
- **Calculated:** measured on the model
- **Provisional:** designed to code where the set is silent
- **Unresolved:** needs engineering, product selections or bids

Nothing in the panel changes the drawings.

### Verification log (Dec 3 2026)

Every QC item and recommendation was checked by eye against the plan set. The first version of the panel had these errors, all now corrected:

| Claim in the first version | What the plans show | Fix |
|---|---|---|
| No smoke alarm in Bedrooms #2 and #5 | 110V SD in both (Bedroom #5's is in its entry alcove), sheets 9–10 | Passes. The room-outline test was wrong because rooms are split into several outlines |
| No exhaust fan in Bath 4, Bath 6, Powder 1 | EXH. drawn in all three | Passes. 10 fans total, the same count as the plan text |
| Standard receptacles in the kitchen and mud room | Kitchen counter and island receptacles are GFI / CT-GFI. The mud room has no sink | Replaced with the real items (below) |
| Three plumbing fixtures "outside rooms" | Outline artifacts (outdoor-kitchen sink, tankless W.H. in its closet) | Check removed |
| Plan north is up the sheet | Sheet 2 survey bearings: true north is 106.07° clockwise from the top of the sheet. The Strata north arrow agrees (~107°) | `NORTH_DEG` in `js/sun.js`. The rear faces WSW, the entry ENE. Default sun study is now 10 am |
| Spray-foam roof deck, unvented attic | Cover note 7: vented attic. Sheet 10: glass fiber batts per IECC R402.1.3 | 3D model, estimate and BOM now show attic insulation over the ceilings |
| 4 "panels" used for wire home runs | They are the garage's 2'×4' LED fixtures. The panel location is not on the plans | Assumed main panel in the Utility room, plus L2 and garage sub-panels, labelled Provisional |
| Header sizes "by engineer" | Sheet 11 detail 25: IRC Tables R602.7; lintels per R703.8.3 | Reworded |
| Standby generator "add one" | GENERATOR AREA (sheet 4) / PAD AREA (sheet 7) | Now "specify unit and transfer switch" |
| EV plugs "50 A" | "EV PLUG", no rating given (sheet 7) | Unresolved |
| Safe room "standard framing" | Hatched walls and SAFE DR (sheet 3) | Now "set the design standard" |
| Media room next to Bedrooms #3–5 | It sits over the Exercise Room, beside Bath 3, the W.I.C.s and the landing | Reworded |
| Dollar allowances on recommendations | Not sourced | Removed |

Real items found on the plans:

- **Kitchen:** the dishwasher, refrigerator, disposal and 220V range receptacles carry no GFI mark (NEC 2023 210.8(A)(6), (D)).
- **Laundry:** the washer and 220V dryer receptacles in the Utility and the Primary W.I.C. carry no GFI mark (210.8(A)(10)).
- **Game room:** a standard duplex sits about 2½ ft from the bar sink (210.8(A)(7)).
- **Den:** only 2 receptacles are drawn, none on the fireplace wall. The Den perspective on sheet 2 shows a TV over the fireplace.

Passing items, all checked on the sheets:

- egress at all five bedrooms (sill heights from head heights)
- fall-protection sills
- smoke alarms (R314) and CO alarms (R315)
- stair geometry
- bath exhaust
- no studs inside any rough opening

**Walk** (bottom-right) is an eye-level walk-through. It starts in the foyer:

- Drag to look; W A S D or the arrow keys move you; Shift moves faster; Esc exits.
- Walls block you. Doors and cased openings let you through.
- Buttons switch between the 1st and 2nd floor. Phones get an on-screen pad.

## The estimate

`js/estimate.js` multiplies quantities measured on the model, or taken from the plan schedules, by 2025–2026 unit rates for New Braunfels / Hill Country luxury work. It then adds:

- General conditions: 7 / 9 / 11%
- Builder fee: 15% (editable)
- Contingency: 7% (editable)

Lines tagged **ALLOWANCE** are judgment calls, not quantity × rate. The rates come from search-level sources (listed in the app), not supplier quotes. Plug in real subcontractor numbers to tighten it.

## Rebuilding the model from a new plan issue

```bash
cd furney-house
export FURNEY_PDF=/path/to/Final_9250_KW_FURNEY_ISSUE.pdf
pip install pymupdf shapely
python3 tools/extract_plan.py                          # walls, openings, rooms  -> plan.pkl
python3 tools/roof.py                                  # roof plan raw data      -> roofraw.pkl
python3 tools/cc.py 9  300,100,3350,2250 > /dev/null    # electrical symbols L1   -> cc9.json
python3 tools/cc.py 10 2300,900,3420,2200 > /dev/null   # electrical symbols L2   -> cc10.json
export FURNEY_LANDSCAPE_PDF=/path/to/Furney_Residence_landscape_plan.pdf   # Strata set: tools/landscape.py
python3 tools/build_model.py && python3 tools/build_model2.py   # -> model.json
cp model.json data/model.json
```

Hand-entered values sit at the top of `build_model2.py`:

- Roof heights, read from the elevations
- Plumbing fixture coordinates, read from the 1/4" plans
- HVAC zoning

Check these after a revision.

Concept tool. It is not for construction and does not replace the architect's or engineers' documents.
