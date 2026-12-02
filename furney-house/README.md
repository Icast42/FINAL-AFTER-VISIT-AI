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

## What's in the viewer

| Control | What it does |
|---|---|
| **Build sequence slider (0–9)** | Steps through construction: lot → foundation (PT slab, grade beams, tendons) → framing (studs @ 16", I-joists, rafters) → dry-in → MEP rough-in → insulation → drywall → exterior finishes → interior finishes → complete |
| **System chips** | Turn on any layer at any stage: walls & stone, roof, windows & doors, floors/ceilings/fixtures, studs & framing, electrical, plumbing & gas, HVAC, insulation, foundation, site & pool |
| **X-ray slider** | Fades the finishes so the systems inside the walls show through |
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

The electrical counts are 195 recessed cans, 210 receptacles, 136 switches and 22 fans, plus every lighting circuit as drawn.

### Checks against the plans

| Check | Plan says | Model measures |
|---|---|---|
| Window units | 66 (schedule) | 66 |
| Storefront units | 9 (schedule) | 9 |
| Stone / siding share | ~78% / 22% (sheet 5) | ~76–77% / 23% |
| House slab | ≈9,485 SF (sheet 2) | ≈9,406 SF |
| Driveway | ≈8,637 SF | ≈9,170 SF |

### Things the plan set does not include, modeled as design intent and labeled as such in the app

- **Plumbing and gas.** These are designed rough-ins.
  - Fixture locations are read from sheets 3–4.
  - Supply is PEX home-runs from a mud-room manifold.
  - Drains are PVC under the slab to an aerobic septic system.
  - Gas runs to the range, three fireplaces, the grill, the tankless water heater, the pool and the generator.
- **HVAC.** Four heat-pump systems, using the condenser pads on sheet 3 and the A/C closets on sheet 4. Tonnage and duct routing are assumed.
- **Structure.** Slab, beams and framing sizes are typical. Sheet 1 note 22 says the structural design is by others.
- **Assumed locations.** The main panel, the gas meter and the PEX manifold are not on the plans.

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
python3 tools/build_model.py && python3 tools/build_model2.py   # -> model.json
cp model.json data/model.json
```

Hand-entered values sit at the top of `build_model2.py`:

- Roof heights, read from the elevations
- Plumbing fixture coordinates, read from the 1/4" plans
- HVAC zoning

Check these after a revision.

Concept tool. It is not for construction and does not replace the architect's or engineers' documents.
