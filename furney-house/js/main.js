// Furney Residence digital twin — app shell: renderer, build-sequence slider, system layers, X-ray, cut, views, estimate.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { buildHouse, inPoly } from "./house.js";
import { priceIt, money, fmt, SOURCES } from "./estimate.js";
import * as TX from "./textures.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/* ───────── stages & systems ───────── */
const STAGES = [
  { name: "Lot & grading", desc: "Lot 232R on Ash Juniper, falling toward the Guadalupe River. Pad built up at the circle drive.", on: ["site"] },
  { name: "Foundation", desc: "Post-tensioned slab with perimeter and interior grade beams; tendons @ 4' shown in orange.", on: ["site", "foundation"] },
  { name: "Framing", desc: "2x6 exterior / 2x4 interior studs @ 16\" o.c., I-joist second floor, rafters @ 24\" o.c.", on: ["site", "foundation", "framing"] },
  { name: "Dry-in", desc: "Sheathing + weather barrier, roof underlayment, windows and exterior doors set.", on: ["site", "foundation", "framing", "sheathing", "roof", "openings"] },
  { name: "MEP rough-in", desc: "Electrical per sheets 9–10; plumbing and HVAC are designed rough-ins (no MEP sheets in the set).", on: ["site", "foundation", "framing", "sheathing", "roof", "openings", "plumbing", "electrical", "hvac"] },
  { name: "Insulation", desc: "Spray foam at the roof deck (unvented attic) and wall cavity insulation, IECC 2021 CZ2.", on: ["site", "foundation", "framing", "sheathing", "roof", "openings", "plumbing", "electrical", "hvac", "insulation"] },
  { name: "Drywall", desc: "Gypsum board walls and ceilings; systems are now inside the walls.", on: ["site", "foundation", "framing", "sheathing", "roof", "openings", "drywall", "insulation"] },
  { name: "Exterior finishes", desc: "Chopped limestone (~78%), vertical wood siding (~22%), flat concrete tile and standing-seam metal.", on: ["site", "foundation", "roof", "openings", "drywall", "exterior"] },
  { name: "Interior finishes", desc: "White oak, tile, wood T&G ceilings, exposed beams, cabinetry, fixtures, doors.", on: ["site", "foundation", "roof", "openings", "drywall", "exterior", "interior", "doors", "fixtures"] },
  { name: "Complete", desc: "Finished home with pool, spa, motor court and landscape. Use the system chips or X-ray to look inside.", on: ["site", "foundation", "roof", "openings", "drywall", "exterior", "interior", "doors", "fixtures", "landscape"] },
];
const CHIPS = [
  { id: "exterior", label: "Walls & stone", sw: "#d9cfbb", groups: ["exterior", "drywall"] },
  { id: "roof", label: "Roof", sw: "#3a3c40", groups: ["roof"] },
  { id: "openings", label: "Windows & doors", sw: "#15171a", groups: ["openings", "doors"] },
  { id: "interior", label: "Floors, ceilings, fixtures", sw: "#c6a57c", groups: ["interior", "fixtures"] },
  { id: "framing", label: "Studs & framing", sw: "#d9b98a", groups: ["framing", "sheathing"] },
  { id: "electrical", label: "Electrical", sw: "#ff5a3c", groups: ["electrical"] },
  { id: "plumbing", label: "Plumbing & gas", sw: "#2f7bff", groups: ["plumbing"] },
  { id: "hvac", label: "HVAC", sw: "#b8c2cc", groups: ["hvac"] },
  { id: "insulation", label: "Insulation", sw: "#f3e3a2", groups: ["insulation"] },
  { id: "foundation", label: "Foundation", sw: "#9c9a94", groups: ["foundation"] },
  { id: "site", label: "Site & pool", sw: "#6f8a4a", groups: ["site", "landscape"] },
];
const SYSTEM_IDS = ["framing", "electrical", "plumbing", "hvac", "insulation", "foundation"];
const VIEWS = [
  { id: "front", label: "Front perspective", pos: [38, 26, 232], tgt: [0, 13, 6] },
  { id: "rear", label: "Rear · pool", pos: [-30, 34, -215], tgt: [2, 8, -6] },
  { id: "drive", label: "Drive-up", pos: [-215, 28, 175], tgt: [-48, 8, 10] },
  { id: "walk", label: "Walk-up entry", pos: [33, 6.5, 86], tgt: [19, 10, 38] },
  { id: "aerial", label: "Aerial", pos: [150, 175, 165], tgt: [-10, 4, 0] },
  { id: "plan", label: "Top / plan", pos: [-6, 250, 1], tgt: [-6, 0, 0] },
  { id: "great", label: "Great room", pos: [21, 5.6, 16.5], tgt: [17, 7.6, -8] },
  { id: "garage", label: "Garage + court", pos: [-90, 22, 110], tgt: [-115, 5, 45] },
];

/* ───────── renderer ───────── */
const canvas = $("#c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
const mobile = matchMedia("(max-width: 980px)").matches || /iPhone|Android/i.test(navigator.userAgent);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
const skyTex = TX.sky();
const DARK = new THREE.Color(0x070a12);
scene.background = skyTex;
scene.fog = new THREE.Fog(0xdfe6ec, 700, 1600);

const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 3000);
camera.position.set(...VIEWS[0].pos);
const controls = new OrbitControls(camera, canvas);
controls.target.set(...VIEWS[0].tgt);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 4; controls.maxDistance = 700;
controls.screenSpacePanning = true;

const hemi = new THREE.HemisphereLight(0xdbe8ff, 0x6b5c45, 0.55); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.1);
sun.position.set(120, 190, 150); sun.castShadow = true;
sun.shadow.mapSize.set(mobile ? 1536 : 3072, mobile ? 1536 : 3072);
Object.assign(sun.shadow.camera, { left: -170, right: 120, top: 120, bottom: -110, near: 10, far: 600 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
sun.target.position.set(-25, 0, 0); scene.add(sun); scene.add(sun.target);

/* ───────── state ───────── */
const S = { stage: 9, chips: {}, xray: 0, cut: null, dark: false, labels: false, tier: 1, built: null, opt: { fee: 15, cont: 7, esc: 0, site: true, pool: true, soft: false }, actual: null };
let H = null; // build result
let needsRender = true;
const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e5);
const sysPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e5);

function setVisible() {
  if (!H) return;
  const vis = new Set();
  const built = new Set(STAGES[S.stage].on);
  const FORCEABLE = new Set(["framing", "electrical", "plumbing", "hvac", "insulation", "foundation", "site", "landscape"]);
  for (const c of CHIPS) if (S.chips[c.id]) c.groups.forEach((g) => { if (built.has(g) || FORCEABLE.has(g) || S.stage === 9) vis.add(g); });
  // sheathing only during dry-in → drywall stages unless framing chip asks
  if (!(S.stage >= 3 && S.stage <= 6) && !S.chips.framing) vis.delete("sheathing");
  if (S.chips.framing && S.stage >= 3) vis.add("sheathing");
  for (const [k, g] of Object.entries(H.G)) g.visible = vis.has(k);
  // roof finish vs underlayment
  for (const m of H.G.roof.userData.finishMeshes) m.material = S.stage >= 7 ? m.userData.finishMat : H.M.underlay;
  // ceilings hide when looking from above with a cut, so the plan reads
  for (const m of H.G.interior.userData.ceilings || []) m.visible = S.cut == null;
  needsRender = true;
  renderLegend();
}
function applyStage(i, keepChips = false) {
  S.stage = i;
  const st = STAGES[i];
  if (!keepChips) {
    for (const c of CHIPS) S.chips[c.id] = c.groups.some((g) => st.on.includes(g));
    if (i === 9) S.chips.foundation = false;
    if (i === 4 || i === 5) S.chips.roof = false; // look into the rough-in from above
    if (i <= 2) S.chips.openings = false;
  }
  $("#stage").value = i;
  $("#stageNo").textContent = `${i} / 9`;
  $("#stageName").textContent = st.name;
  $("#stageDesc").textContent = st.desc;
  $$("#ticks span").forEach((s, k) => s.classList.toggle("on", k <= i));
  renderChips(); setVisible(); badge();
}
function renderChips() {
  $("#sysChips").innerHTML = CHIPS.map((c) => `<button type="button" class="chip" data-chip="${c.id}" aria-pressed="${!!S.chips[c.id]}"><span class="sw" style="background:${c.sw}"></span>${c.label}</button>`).join("");
  $$("[data-chip]").forEach((b) => b.addEventListener("click", () => { S.chips[b.dataset.chip] = !S.chips[b.dataset.chip]; renderChips(); setVisible(); badge(); }));
}
const XRAY_MATS = ["chimCap", "stone", "siding", "tile", "metal", "fascia", "drywall", "trim", "ceil", "ceilWood", "soffit", "soffitWood", "wrap", "batt", "foam", "underlay", "doorPaint", "osb"];
function applyXray() {
  if (!H) return;
  const a = S.xray / 100;
  for (const k of XRAY_MATS) {
    const m = H.M[k]; if (!m) continue;
    const op = 1 - a * 0.93;
    m.transparent = op < 0.999; m.opacity = op; m.depthWrite = op >= 0.999; m.needsUpdate = true;
  }
  const finishGroups = ["exterior", "roof", "drywall", "sheathing", "insulation"];
  for (const k of finishGroups) H.G[k].traverse((o) => { if (o.isMesh) o.castShadow = a < 0.3; });
  $("#xrayOut").textContent = `${S.xray}%`;
  needsRender = true; badge();
}
function applyCut() {
  const on = S.cut != null;
  clipPlane.constant = on ? S.cut : 1e5;
  sysPlane.constant = on ? S.cut + 3.2 : 1e5;
  $("#cutOut").textContent = on ? `${S.cut.toFixed(1)}'` : "off";
  $("#cut").value = on ? S.cut : 40;
  $$("#cutSeg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cut === (on ? String(S.cut) : "off") || (b.dataset.cut !== "off" && on && Math.abs(+b.dataset.cut - S.cut) < 0.01))));
  setVisible(); badge();
}
function badge() {
  const bits = [`<span class="pill m">${esc(STAGES[S.stage].name)}</span>`];
  const sys = SYSTEM_IDS.filter((k) => S.chips[k]).map((k) => CHIPS.find((c) => c.id === k).label);
  if (sys.length) bits.push(`<span class="pill c">${esc(sys.join(" · "))}</span>`);
  if (S.xray) bits.push(`<span class="pill a">X-ray ${S.xray}%</span>`);
  if (S.cut != null) bits.push(`<span class="pill g">Cut @ ${S.cut.toFixed(1)}'</span>`);
  $("#badge").innerHTML = bits.join("");
}

/* ───────── legend ───────── */
function renderLegend() {
  if (!H) return;
  const Q = H.Q, E = Q.elec, rows = [];
  const lg = (sw, t, v) => rows.push(`<div class="lg"><span class="sw" style="background:${sw}"></span>${esc(t)}<b>${v}</b></div>`);
  const grp = (t) => rows.push(`<div class="grp">${esc(t)}</div>`);
  if (S.chips.electrical) {
    grp("Electrical · counted from sheets 9–10");
    lg("#fff1c9", "Recessed LED cans", E.cans); lg("#fafafa", "Receptacles (duplex)", E.recs); lg("#19c3e6", "Switches / dimmers", E.switches);
    lg("#3b3027", "Ceiling fans", E.fans); lg("#ff5a3c", "Lighting circuits drawn", `${Math.round(Q.wireLF).toLocaleString()} LF`);
    lg("#8f9ab3", "GFI · WP/GFI receptacles", `${E.gfi} · ${E.wpgfi}`); lg("#8f9ab3", "Smoke / CO · exhaust fans", `${E.smoke} · ${E.exhaust}`);
  }
  if (S.chips.plumbing) {
    grp("Plumbing & gas · designed rough-in");
    lg("#2f7bff", "Cold water (PEX)", `${Math.round(Q.pipeLF.cold)} LF`); lg("#ff3b3b", "Hot water (PEX)", `${Math.round(Q.pipeLF.hot)} LF`);
    lg("#dfe3e8", "Drain / waste (PVC)", `${Math.round(Q.pipeLF.dwv)} LF`); lg("#9aa3ad", "Vents", `${Math.round(Q.pipeLF.vent)} LF`); lg("#ffc21a", "Gas", `${Math.round(Q.pipeLF.gas)} LF`);
    lg("#fbfbf9", "Fixtures served", Q.plumbingFixtures);
  }
  if (S.chips.hvac) {
    grp("HVAC · 4 systems (condenser pads per sheet 3)");
    lg("#d8dde2", "Heat pump capacity", `${Q.tons} tons`); lg("#b8c2cc", "Supply trunks", `${Math.round(Q.ductLF)} LF`); lg("#d7dde3", "Flex runouts", `${Math.round(Q.flexLF)} LF`); lg("#ffffff", "Supply registers", Q.registers);
  }
  if (S.chips.framing) {
    grp("Framing");
    lg("#d9b98a", "Studs @ 16\" o.c.", Q.studs.toLocaleString()); lg("#e6c895", "Floor I-joists", Q.joists); lg("#d9b98a", "Rafters @ 24\" o.c.", Q.rafters); lg("#c79c62", "Headers", Q.headers);
  }
  if (S.chips.foundation) { grp("Foundation"); lg("#b9b6ae", "Slab area", `${Math.round(Q.slabSF).toLocaleString()} SF`); lg("#9c9a94", "Grade beams", `${Math.round(Q.beamLF).toLocaleString()} LF`); lg("#ff8a3d", "PT tendons", `${Math.round(Q.tendonLF).toLocaleString()} LF`); }
  if (S.chips.exterior || S.chips.roof) {
    grp("Exterior · measured on the model");
    lg("#d9cfbb", "Stone veneer", `${Math.round(Q.stoneSF).toLocaleString()} SF`); lg("#a98a66", "Vertical wood siding", `${Math.round(Q.sidingSF).toLocaleString()} SF`);
    const pct = Math.round((Q.stoneSF / (Q.stoneSF + Q.sidingSF)) * 100); lg("#8f9ab3", "Stone share (plan says ~78%)", `${pct}%`);
    lg("#3a3c40", "Concrete tile roof", `${Math.round(Q.tileSF / 100)} sq`); lg("#2b2d31", "Standing-seam metal", `${Math.round(Q.metalSF / 100)} sq`);
    lg("#15171a", "Windows · storefront", `${Q.windowUnits} units · ${Q.storefronts}`);
  }
  $("#legend").innerHTML = rows.join("") || `<div class="muted small">Turn on a system to see its counts.</div>`;
}

/* ───────── views & tweening ───────── */
let tween = null;
// Pull the camera back on tall/narrow viewports so preset framings still fit (phones).
function fitPos(pos, tgt) {
  const a = camera.aspect || 1.6;
  if (a >= 1.25) return pos;
  const k = Math.pow(1.25 / a, 0.9);
  return pos.map((v, i) => tgt[i] + (v - tgt[i]) * k);
}
function flyTo(pos, tgt, ms = 1200) {
  const p0 = camera.position.clone(), t0 = controls.target.clone(), p1 = new THREE.Vector3(...fitPos(pos, tgt)), t1 = new THREE.Vector3(...tgt), start = performance.now();
  tween = (now) => {
    const k = Math.min(1, (now - start) / ms), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(p0, p1, e); controls.target.lerpVectors(t0, t1, e);
    if (k >= 1) tween = null;
    needsRender = true;
  };
}
function renderViews() {
  $("#views").innerHTML = VIEWS.map((v) => `<button type="button" data-view="${v.id}">${esc(v.label)}</button>`).join("");
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => {
    const v = VIEWS.find((x) => x.id === b.dataset.view);
    $$("[data-view]").forEach((x) => x.classList.toggle("on", x === b));
    controls.autoRotate = false; $("#spinBtn").setAttribute("aria-pressed", "false");
    flyTo(v.pos, v.tgt);
    if (mobile) closePanels();
  }));
}

/* ───────── rooms & labels ───────── */
let roomLabels = [];
function renderRooms(model) {
  const seen = new Set();
  const list = model.rooms.filter((r) => r.name && r.area > 35 && !/^W\.I\.C\.$/i.test(r.name)).filter((r) => { const k = r.name + r.lvl; if (seen.has(k)) return false; seen.add(k); return true; });
  list.sort((a, b) => a.lvl - b.lvl || b.area - a.area);
  $("#rooms").innerHTML = list.map((r, i) => `<button type="button" data-room="${i}">${esc(r.name)}${r.lvl === 2 ? " · L2" : ""}</button>`).join("");
  roomLabels = list.map((r) => {
    const cx = r.poly.reduce((s, p) => s + p[0], 0) / r.poly.length, cy = r.poly.reduce((s, p) => s + p[1], 0) / r.poly.length;
    const el = document.createElement("div"); el.className = "lb"; el.textContent = r.name; el.style.display = "none"; $("#labels").appendChild(el);
    return { r, el, p: new THREE.Vector3(cx, (r.lvl === 1 ? 0 : model.meta.l2ffl) + 3.5, cy) };
  });
  $$("[data-room]").forEach((b) => b.addEventListener("click", () => {
    const L = roomLabels[+b.dataset.room]; const lvl = L.r.lvl;
    S.cut = lvl === 1 ? 9.0 : 21.6; applyCut();
    flyTo([L.p.x + 26, L.p.y + 46, L.p.z + 34], [L.p.x, L.p.y - 3, L.p.z]);
    if (mobile) closePanels();
  }));
}
const tmpV = new THREE.Vector3();
function updateLabels() {
  if (!S.labels) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  for (const L of roomLabels) {
    const lvlTop = L.r.lvl === 1 ? 12 : 23;
    const hidden = (S.cut != null && L.p.y > S.cut) || (S.cut != null && S.cut < 10 && L.r.lvl === 2);
    tmpV.copy(L.p).project(camera);
    if (hidden || tmpV.z > 1 || Math.abs(tmpV.x) > 1.05 || Math.abs(tmpV.y) > 1.05) { L.el.style.display = "none"; continue; }
    L.el.style.display = ""; L.el.style.left = `${(tmpV.x * 0.5 + 0.5) * w}px`; L.el.style.top = `${(-tmpV.y * 0.5 + 0.5) * h}px`;
    void lvlTop;
  }
}

/* ───────── picking ───────── */
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2(); let down = null;
canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
canvas.addEventListener("pointerup", (e) => {
  if (!down || !H || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
  const hits = ray.intersectObjects(H.picks.filter(shown), false).filter((h) => (S.cut == null || h.point.y <= S.cut + 0.01) && !(h.object.material && h.object.material.opacity < 0.2));
  const hit = hits[0];
  const card = $("#info");
  if (!hit) { card.hidden = true; return; }
  let info = hit.object.userData.info || "";
  if (/frames|Exterior wood door|Interior doors/.test(info)) {
    let best = null; for (const o of H.opInfo) { const d = Math.hypot(o.c[0] - hit.point.x, o.c[1] - hit.point.z, (o.z - hit.point.y) * 0.3); if (!best || d < best[0]) best = [d, o]; }
    if (best && best[0] < 12) info = best[1].info;
  }
  const lvl = hit.point.y > H.FFL2 - 0.5 ? "Level 2" : hit.point.y < -0.2 ? "Below slab / site" : "Level 1";
  const room = H.roomAt(hit.point.x, hit.point.z, hit.point.y > H.FFL2 - 0.5 ? 2 : 1);
  card.innerHTML = `<b>${esc(info)}</b><span class="muted">${esc(lvl)}${room && room.name ? " · " + esc(room.name) : ""} · x ${hit.point.x.toFixed(1)}' y ${hit.point.z.toFixed(1)}' z ${hit.point.y.toFixed(1)}'</span>`;
  card.hidden = false;
});

/* ───────── estimate ───────── */
function renderEstimate() {
  if (!H) return;
  const R = priceIt(H.Q, H.model.meta, S.opt);
  const t = S.tier, total = R.total[t];
  $("#estTotal").textContent = money(total);
  $("#estRange").innerHTML = `Range ${money(R.total[0])} – ${money(R.total[2])} · ${["low", "typical", "high"][t]} rates`;
  const lo = 2e6, hi = 9.5e6, X = (v) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  const mkt0 = 400 * R.living, mkt1 = 800 * R.living;
  const act = S.actual;
  $("#band").innerHTML = `<div class="mkt" style="left:${X(mkt0)};right:calc(100% - ${X(mkt1)})" title="NB / Hill Country luxury $400–800 per living SF"></div>
    <div class="rg" style="left:${X(R.total[0])};right:calc(100% - ${X(R.total[2])})"></div>
    <div class="mk" style="left:${X(total)}"></div>${act ? `<div class="act" style="left:${X(act)}" title="Actual"></div>` : ""}`;
  $("#band").insertAdjacentHTML("afterend", "");
  const bl = document.getElementById("bandL") || (() => { const d = document.createElement("div"); d.id = "bandL"; d.className = "band-l"; $("#band").after(d); return d; })();
  bl.innerHTML = `<span>$2M</span><span class="mono" style="color:#ffb020">market band $400–800/SF</span><span>$9.5M</span>`;
  const direct = R.direct[t];
  $("#estKpis").innerHTML = [
    ["$/SF living (9,250)", `$${Math.round(total / R.living)}`], ["$/SF under roof (12,870)", `$${Math.round(total / R.underRoof)}`],
    ["Direct cost", money(direct)], ["GC + fee + contingency", money(R.gc[t] + R.fee[t] + R.cont[t] + R.soft[t] + R.esc[t])],
  ].map(([k, v]) => `<div><span>${esc(k)}</span><b>${v}</b></div>`).join("");
  // variance
  const vEl = $("#variance");
  if (act) {
    vEl.innerHTML = ["Low", "Typical", "High"].map((nm, i) => {
      const d = (R.total[i] - act) / act * 100;
      const cls = Math.abs(d) <= 5 ? "g" : Math.abs(d) <= 12 ? "a" : "r";
      return `<div class="vr"><span>${nm} estimate ${money(R.total[i])}</span><span class="pill ${cls}">${d >= 0 ? "+" : ""}${d.toFixed(1)}%</span></div>`;
    }).join("") + `<div class="vr"><span>Actual $/SF living</span><b class="mono">$${Math.round(act / R.living)}</b></div>`;
  } else vEl.innerHTML = "Enter the real number to see the variance by tier.";
  // divisions
  const maxV = Math.max(...R.divs.map((d) => d.v[t]));
  const open = new Set($$(".dv.open").map((d) => d.dataset.div));
  const extra = [["General conditions (7/9/11%)", R.gc[t]], ...(S.opt.soft ? [["Design, engineering, permits", R.soft[t]]] : []), [`Builder fee ${S.opt.fee}%`, R.fee[t]], [`Contingency ${S.opt.cont}%`, R.cont[t]], ...(S.opt.esc ? [[`Escalation ${S.opt.esc}%`, R.esc[t]]] : [])];
  $("#divs").innerHTML = R.divs.map((d) => `<div class="dv ${open.has(d.div) ? "open" : ""}" data-div="${esc(d.div)}"><button type="button"><span class="nm">${esc(d.div)}</span><span class="v">${money(d.v[t])}</span></button><div class="bar" style="width:${(d.v[t] / maxV) * 100}%"></div>
     <div class="its">${d.items.map((it) => `<div class="it"><span class="n">${esc(it.name)}${it.est ? '<span class="tag">ALLOWANCE</span>' : ""}</span><b class="mono">${money(it.qty * it.rate[t])}</b><span class="q">${it.qty.toLocaleString()} ${esc(it.unit)} × $${it.rate[t].toLocaleString()}${it.note ? " · " + esc(it.note) : ""}</span></div>`).join("")}</div></div>`).join("")
    + extra.map(([n, v]) => `<div class="dv"><button type="button" disabled><span class="nm">${esc(n)}</span><span class="v">${money(v)}</span></button></div>`).join("")
    + `<div class="dv"><button type="button" disabled><span class="nm gradtxt">Total</span><span class="v">${fmt(total)}</span></button></div>`;
  $$(".dv[data-div]>button").forEach((b) => b.addEventListener("click", () => b.parentElement.classList.toggle("open")));
}
function wireEstimate() {
  $("#srcs").innerHTML = SOURCES.map(([a, b]) => `<li><b>${esc(a)}</b> — ${esc(b)}</li>`).join("") +
    `<li>Quantities are measured on this model (stone, siding, roof squares, glazing, slab, framing, pipe/duct runs) and electrical device counts come from sheets 9–10. Items tagged ALLOWANCE are set by us; rates are search-level, not supplier quotes.</li>
     <li>Structural, plumbing, mechanical and civil design are by others (sheet 1 note 22); framing, plumbing and HVAC layers are modeled rough-ins.</li>`;
  $$("#tierSeg button").forEach((b) => b.addEventListener("click", () => { S.tier = +b.dataset.tier; $$("#tierSeg button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); renderEstimate(); }));
  for (const id of ["fee", "cont", "esc"]) $("#" + id).addEventListener("input", (e) => { const v = parseFloat(e.target.value); if (!Number.isFinite(v)) return; S.opt[id] = Math.max(0, Math.min(40, v)); renderEstimate(); });
  $("#optSite").addEventListener("change", (e) => { S.opt.site = e.target.checked; renderEstimate(); });
  $("#optPool").addEventListener("change", (e) => { S.opt.pool = e.target.checked; renderEstimate(); });
  $("#optSoft").addEventListener("change", (e) => { S.opt.soft = e.target.checked; renderEstimate(); });
  $("#actual").addEventListener("input", (e) => {
    const raw = e.target.value.replace(/[^0-9.]/g, ""); let v = parseFloat(raw);
    if (/m$/i.test(e.target.value.trim())) v *= 1e6; else if (/k$/i.test(e.target.value.trim())) v *= 1e3;
    S.actual = Number.isFinite(v) && v > 100000 && v < 1e9 ? v : null; renderEstimate();
  });
}

/* ───────── panels (mobile) ───────── */
function closePanels() { $$(".panel").forEach((p) => p.classList.remove("show")); $$("#tabbar button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === "model"))); }
$$("#tabbar button").forEach((b) => b.addEventListener("click", () => {
  const tab = b.dataset.tab;
  $("#left").classList.toggle("show", tab === "controls");
  $("#right").classList.toggle("show", tab === "estimate");
  $$("#tabbar button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
}));
$("#estClose").addEventListener("click", closePanels);

/* ───────── wiring ───────── */
$("#ticks").innerHTML = STAGES.map((s, i) => `<span data-tick="${i}" title="${esc(s.name)}">${i}</span>`).join("");
$$("[data-tick]").forEach((s) => s.addEventListener("click", () => applyStage(+s.dataset.tick)));
$("#stage").addEventListener("input", (e) => applyStage(+e.target.value));
$("#xray").addEventListener("input", (e) => { S.xray = +e.target.value; applyXray(); });
$("#allSys").addEventListener("click", () => {
  const on = !SYSTEM_IDS.filter((k) => k !== "foundation").every((k) => S.chips[k]);
  for (const k of SYSTEM_IDS) S.chips[k] = on && k !== "insulation";
  if (on && S.xray < 55) { S.xray = 70; $("#xray").value = 70; applyXray(); }
  renderChips(); setVisible(); badge();
});
$$("#cutSeg button").forEach((b) => b.addEventListener("click", () => { S.cut = b.dataset.cut === "off" ? null : +b.dataset.cut; applyCut(); if (S.cut != null && S.cut < 22) flyTo([28, 165, 135], [-4, 0, 2]); }));
$("#cut").addEventListener("input", (e) => { const v = +e.target.value; S.cut = v >= 40 ? null : v; applyCut(); });
$("#skyBtn").addEventListener("click", () => {
  S.dark = !S.dark; $("#skyBtn").setAttribute("aria-pressed", String(S.dark));
  scene.background = S.dark ? DARK : skyTex; scene.fog.color.set(S.dark ? 0x070a12 : 0xdfe6ec); hemi.intensity = S.dark ? 0.45 : 0.55; needsRender = true;
});
$("#labelsBtn").addEventListener("click", () => { S.labels = !S.labels; $("#labelsBtn").setAttribute("aria-pressed", String(S.labels)); if (!S.labels) roomLabels.forEach((L) => (L.el.style.display = "none")); needsRender = true; });
$("#spinBtn").addEventListener("click", () => { controls.autoRotate = !controls.autoRotate; controls.autoRotateSpeed = 0.6; $("#spinBtn").setAttribute("aria-pressed", String(controls.autoRotate)); });
$("#estBtnM").addEventListener("click", () => $("#right").classList.add("show"));
controls.addEventListener("start", () => { tween = null; });
controls.addEventListener("change", () => { needsRender = true; });

/* ───────── resize & loop ───────── */
function resize() {
  const el = $("#stageView"), w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (H) for (const m of H.G.electrical.userData.lineMats || []) m.resolution.set(w, h);
  needsRender = true;
}
new ResizeObserver(resize).observe($("#stageView"));
let frames = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if (tween) tween(now);
  const moved = controls.update();
  if (moved || needsRender || controls.autoRotate) {
    renderer.render(scene, camera); needsRender = false; frames++;
    updateLabels();
  }
}

/* ───────── boot ───────── */
async function boot() {
  const res = await fetch("data/model.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`model.json ${res.status}`);
  const model = await res.json();
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  const t0 = performance.now();
  const built = buildHouse(model);
  H = { ...built, model, FFL2: model.meta.l2ffl };
  H.roomAt = (x, y, lvl) => model.rooms.find((r) => r.lvl === lvl && inPoly(x, y, r.poly));
  for (const m of H.G.roof.userData.finishMeshes) m.userData.finishMat = m.material;
  for (const m of Object.values(H.M)) if (m.isMeshStandardMaterial) m.envMapIntensity = m.metalness > 0.3 ? 0.9 : 0.35;
  scene.add(H.root);
  // clipping on everything except terrain & trees
  const skip = new Set([H.M.grass, H.M.leaf, H.M.trunk]);
  H.root.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) if (!skip.has(m)) { m.clippingPlanes = [clipPlane]; if (m.isShaderMaterial) m.clipping = true; }
  });
  for (const g of ["electrical", "plumbing", "hvac"]) H.G[g].traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.clippingPlanes = [sysPlane]; });
  H.M.underlay.clippingPlanes = [clipPlane];
  window.__twin = { H, S, scene, camera, controls, renderer, frames: () => frames, buildMs: Math.round(performance.now() - t0) };
  const sf = model.meta.sf;
  $("#stats").innerHTML = [`${sf.living.toLocaleString()} SF living`, `${sf.covered.toLocaleString()} SF under roof`, "5 bed · 6 bath · 2 powder", `${model.meta.windows} windows · ${model.meta.storefronts} storefronts`].map((t, i) => `<span class="pill ${i ? "" : "c"}">${t}</span>`).join("");
  renderViews(); renderRooms(model); wireEstimate();
  applyStage(9); applyXray(); applyCut(); renderEstimate(); resize();
  camera.position.set(...fitPos(VIEWS[0].pos, VIEWS[0].tgt)); controls.target.set(...VIEWS[0].tgt); controls.update();
  $("#loading").classList.add("done");
  requestAnimationFrame(loop);
}
boot().catch((e) => { console.error(e); $("#loading").innerHTML = `<span style="color:#ff4d6a">Could not load the model: ${esc(e.message)}</span>`; });
