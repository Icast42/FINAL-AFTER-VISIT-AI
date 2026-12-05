// Furney Residence digital twin — app shell: renderer, build-sequence slider, system layers, X-ray, cut, views, estimate.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Sky } from "three/addons/objects/Sky.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { buildHouse, inPoly, loadSiteData } from "./house.js?v=32";
import { priceIt, money, fmt, SOURCES, cashFlow, SCHEDULE } from "./estimate.js?v=32";
import * as TX from "./textures.js?v=32";
import { specAt, specTags, specRows, specOfFixture } from "./specs.js?v=32";
import { createNav, footprints } from "./nav.js?v=32";
import { createTour } from "./tour.js?v=32";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/* ───────── stages & systems ───────── */
const STAGES = [
  { name: "Lot & grading", desc: "Lot 232R, falling toward the Guadalupe River. Pad built up at the circle drive.", on: ["site"] },
  { name: "Foundation", desc: "Post-tensioned slab with perimeter and interior grade beams; tendons @ 4' shown in orange.", on: ["site", "foundation"] },
  { name: "Framing", desc: "2x6 exterior / 2x4 interior studs @ 16\" o.c., I-joist second floor, rafters @ 24\" o.c.", on: ["site", "foundation", "framing"] },
  { name: "Dry-in", desc: "Sheathing + weather barrier, roof underlayment, windows and exterior doors set.", on: ["site", "foundation", "framing", "sheathing", "roof", "openings"] },
  { name: "MEP rough-in", desc: "Electrical per sheets 9–10; plumbing and HVAC are designed rough-ins (no MEP sheets in the set).", on: ["site", "foundation", "framing", "sheathing", "roof", "openings", "plumbing", "electrical", "hvac"] },
  { name: "Insulation", desc: "Glass fiber batts in the walls and insulation over the ceilings in a vented attic (sheet 10, cover note 7); R-values per IECC Table R402.1.3.", on: ["site", "foundation", "framing", "sheathing", "roof", "openings", "plumbing", "electrical", "hvac", "insulation"] },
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
const roomEnv = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
scene.environment = roomEnv;
// physically based sky (Preetham): drawn as the backdrop and baked into the image-based lighting, so glass,
// metal and every surface pick up the same sky the sun is in; re-baked when the sun moves (sun study)
const sky = new Sky(); sky.scale.setScalar(4500); sky.renderOrder = -1; sky.material.depthTest = false; // always behind the land (the lidar terrain runs past the sky box)
Object.assign(sky.material.uniforms.turbidity, { value: 5.5 }); sky.material.uniforms.rayleigh.value = 1.4;
sky.material.uniforms.mieCoefficient.value = 0.004; sky.material.uniforms.mieDirectionalG.value = 0.82;
const skyScene = new THREE.Scene(); const skyBake = new Sky(); skyBake.scale.setScalar(4500); skyScene.add(skyBake);
for (const k of ["turbidity", "rayleigh", "mieCoefficient", "mieDirectionalG"]) skyBake.material.uniforms[k].value = sky.material.uniforms[k].value;
let skyEnv = null; const skySun = new THREE.Vector3(), lastSun = new THREE.Vector3(1e9, 0, 0);
function bakeSky(sunPos) {
  skySun.copy(sunPos).normalize();
  if (skySun.distanceTo(lastSun) < 0.01 && skyEnv) return;
  lastSun.copy(skySun);
  sky.material.uniforms.sunPosition.value.copy(skySun); skyBake.material.uniforms.sunPosition.value.copy(skySun);
  if (skyEnv) skyEnv.dispose();
  skyEnv = pmrem.fromScene(skyScene, 0, 1, 6000).texture;
  if (!S.dark) scene.environment = skyEnv;
}
const skyTex = TX.sky();
const nightTex = (() => { const c = document.createElement("canvas"); c.width = 8; c.height = 256; const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, "#03050c"); gr.addColorStop(0.55, "#0a1226"); gr.addColorStop(1, "#1c2236"); g.fillStyle = gr; g.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
sky.visible = false; scene.add(sky);
const overcastTex = (() => { const c = document.createElement("canvas"); c.width = 8; c.height = 256; const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, "#8b929b"); gr.addColorStop(0.6, "#b3b8bf"); gr.addColorStop(1, "#c9ccd0"); g.fillStyle = gr; g.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
let skyAlt = 45;
function skyFor(alt) {
  skyAlt = alt; if (S.dark) return;
  const phys = alt < 14 && alt > -5;
  sky.visible = phys; scene.background = phys ? null : alt <= -5 ? nightTex : skyTex;
  const wx = xp ? xp.weather.kind : "clear";
  scene.fog.color.set(alt <= -5 ? 0x0b1020 : wx !== "clear" ? 0x9aa0a8 : alt < 6 ? 0x8d8a92 : 0xcfd9e3);
  scene.fog.near = wx === "rain" ? 160 : wx === "overcast" ? 420 : 1800; scene.fog.far = wx === "rain" ? 900 : wx === "overcast" ? 1800 : 11000; // clear: the lidar valley and far ridges stay legible
  if (wx !== "clear" && alt > -5) { sky.visible = false; scene.background = overcastTex; }
  if (H && H.M.glass) { H.M.glass.emissive.set(0xffc27a); H.M.glass.emissiveIntensity = alt < 2 && xp && xp.lights.on ? 0.22 : 0; }
  needsRender = true;
}
const DARK = new THREE.Color(0x070a12);
scene.background = skyTex;
scene.fog = new THREE.Fog(0xcfd9e3, 1800, 11000);

const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 7000); // far plane past the lidar terrain (±6,000 ft)
camera.position.set(...VIEWS[0].pos);
const controls = new OrbitControls(camera, canvas);
controls.target.set(...VIEWS[0].tgt);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 4; controls.maxDistance = 1400; // room to pull back over the bluff and the Guadalupe
controls.screenSpacePanning = true;

const hemi = new THREE.HemisphereLight(0xe8eefc, 0x8a6f52, 0.75); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.1);
sun.position.set(120, 190, 150); sun.castShadow = true;
sun.shadow.mapSize.set(mobile ? 1536 : 3072, mobile ? 1536 : 3072);
Object.assign(sun.shadow.camera, { left: -185, right: 185, top: 185, bottom: -185, near: 10, far: 700 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
sun.target.position.set(-25, 0, 0); scene.add(sun); scene.add(sun.target);
// ambient occlusion (ground-truth AO) for contact shadows in corners, under eaves, at cabinets; desktop only
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 800, 600);
gtao.updateGtaoMaterial({ radius: 2.2, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12 });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
gtao.blendIntensity = 0.85;
{ // GTAO's normal/depth pass uses an override material without the leaf alpha, so every foliage card would darken
  // what is behind it as a full quad; keep alpha-tested foliage out of that pass (restoreVisibility puts it back)
  const ov = gtao.overrideVisibility.bind(gtao);
  gtao.overrideVisibility = () => { ov(); scene.traverse((o) => { if (o.isMesh && o.material && o.material.alphaTest > 0) o.visible = false; }); };
}
composer.addPass(gtao); composer.addPass(new OutputPass());
const AO_OK = !mobile && !/[?&]ao=0/.test(location.search);
let QUAL = "photo"; // design: fast editing · photo: AO + full shadows + retina (cinematic uses photo)
function setQuality(q) {
  if (q === QUAL) return; QUAL = q;
  const full = mobile ? 1536 : 3072, sz = q === "design" ? 1024 : full;
  sun.shadow.mapSize.set(sz, sz); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  renderer.shadowMap.type = q === "design" ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(q === "design" ? 1 : Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
  scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  resize();
}

/* ───────── state ───────── */
const S = { stage: 9, chips: {}, xray: 0, cut: null, dark: false, labels: false, tier: 1, built: null, opt: { fee: 0, cont: 7, esc: 0, site: true, pool: true, soft: false, gc: true }, lift: 0, room: null };
let lastR = null; // last priced estimate
let H = null; // build result
let needsRender = true;
const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e5);
const sysPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e5);
const lowPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e5); // hides everything below -constant (2nd-floor view)

function setVisible() {
  if (!H) return;
  if (hl) clearHighlight(false);
  const vis = new Set();
  const built = new Set(STAGES[S.stage].on);
  const FORCEABLE = new Set(["framing", "electrical", "plumbing", "hvac", "insulation", "foundation", "site", "landscape"]);
  for (const c of CHIPS) if (S.chips[c.id]) c.groups.forEach((g) => { if (built.has(g) || FORCEABLE.has(g) || S.stage === 9) vis.add(g); });
  // sheathing only during dry-in → drywall stages unless framing chip asks
  if (!(S.stage >= 3 && S.stage <= 6) && !S.chips.framing) vis.delete("sheathing");
  if (S.chips.framing && S.stage >= 3) vis.add("sheathing");
  for (const [k, g] of Object.entries(H.G)) g.visible = vis.has(k);
  // light fixtures, fans, pendants, devices are part of the finished house: they show with the fixtures layer even when
  // the wiring (electrical x-ray) is off
  const fd = H.G.electrical.userData.finishDevices;
  if (fd) {
    const only = !vis.has("electrical") && vis.has("fixtures"); if (only) H.G.electrical.visible = true; for (const c of H.G.electrical.children) c.visible = !only || fd.includes(c);
    // switches are colour-coded cyan in the x-ray; in the finished house they are white plates
    const sw = H.M.switch; if (sw) { sw.userData.x0 = sw.userData.x0 || [sw.color.getHex(), sw.emissive.getHex(), sw.emissiveIntensity]; const [c0, e0, i0] = only ? [0xf2f0ec, 0x000000, 0] : sw.userData.x0; sw.color.setHex(c0); sw.emissive.setHex(e0); sw.emissiveIntensity = i0; }
    const dv = H.M.device; if (dv) { dv.userData.i0 = dv.userData.i0 ?? dv.emissiveIntensity; dv.emissiveIntensity = only ? 0 : dv.userData.i0; }
  }
  // roof finish vs underlayment
  for (const m of H.G.roof.userData.finishMeshes) m.material = S.stage >= 7 ? m.userData.finishMat : H.M.underlay;
  // ceilings hide when looking from above with a cut, so the plan reads
  for (const m of [...(H.G.interior.userData.ceilings || []), ...(H.G.interior.userData.vaults || [])]) m.visible = S.cut == null && !liftTarget;
  needsRender = true;
  renderLegend();
}
function applyStage(i, keepChips = false) {
  i = Math.max(0, Math.min(STAGES.length - 1, Math.round(+i) || 0)); // ticks/inputs can hand over NaN or out-of-range values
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
  renderChips(); setVisible(); badge(); renderCashFlow(); saveHash(); syncXrBar();
}
function renderChips() {
  $("#sysChips").innerHTML = CHIPS.map((c) => `<button type="button" class="chip" data-chip="${c.id}" aria-pressed="${!!S.chips[c.id]}"><span class="sw" style="background:${c.sw}"></span>${c.label}</button>`).join("");
  $$("[data-chip]").forEach((b) => b.addEventListener("click", () => { S.chips[b.dataset.chip] = !S.chips[b.dataset.chip]; renderChips(); setVisible(); badge(); saveHash(); syncXrBar(); }));
}
// X-ray fades the building in three tiers so systems read clearly: the shell almost disappears, floors stay as a
// faint plan, fixtures stay as light context. Systems (pipes, wires, ducts, devices) are drawn on top (see render()).
const XRAY_TIERS = [
  [0.965, ["chimCap", "stone", "siding", "tile", "metal", "fascia", "drywall", "trim", "ceil", "ceilWood", "soffit", "soffitWood", "wrap", "batt", "foam", "underlay", "doorPaint", "door", "osb", "beam", "frame", "frost", "plaster", "trimWhite", "devicePlate", "grille"]],
  [0.86, ["wood", "tileFloor", "conc", "rubber", "epoxy", "slab", "beamConc"]],
  [0.6, ["porcelain", "vanity", "counter", "steel", "cab", "hw", "chrome", "basin", "mirror", "canLens", "fire", "showerGlass"]],
];
const SYS_GROUPS = ["electrical", "plumbing", "hvac"];
let glassOp = null;
function applyXray() {
  if (!H) return;
  const a = S.xray / 100;
  for (const [k, names] of XRAY_TIERS) for (const n of names) {
    const m = H.M[n]; if (!m) continue;
    const u = m.userData; if (u.xr0 == null) u.xr0 = { op: m.opacity, tr: m.transparent, dw: m.depthWrite };
    if (a === 0) { m.opacity = u.xr0.op; m.transparent = u.xr0.tr; m.depthWrite = u.xr0.dw; m.needsUpdate = true; continue; }
    const op = u.xr0.op * (1 - a * k); // never more opaque than the finished material (glass, lenses)
    m.transparent = true; m.opacity = op; m.depthWrite = false; m.needsUpdate = true;
  }
  // everything else in the finish groups (cloned or module-local materials: fireplace walls, niches, stone clones, built-ins)
  // ghosts too, so nothing stays solid white in X-ray. Original state is kept on the material and restored at 0%.
  const tiered = new Set(); for (const [, names] of XRAY_TIERS) for (const n of names) if (H.M[n]) tiered.add(H.M[n]);
  tiered.add(H.M.glass);
  const seen = new Set();
  for (const k of ["exterior", "roof", "drywall", "sheathing", "insulation", "interior", "openings", "doors", "fixtures"]) H.G[k].traverse((o) => {
    if (!o.isMesh || !o.material) return;
    for (const m of [].concat(o.material)) {
      if (tiered.has(m) || seen.has(m)) continue; seen.add(m);
      const u = m.userData; if (u.xr0 == null) u.xr0 = { op: m.opacity, tr: m.transparent, dw: m.depthWrite };
      if (a === 0) { m.opacity = u.xr0.op; m.transparent = u.xr0.tr; m.depthWrite = u.xr0.dw; m.needsUpdate = true; continue; }
      const op = Math.min(u.xr0.op, 1 - a * 0.95);
      m.transparent = true; m.opacity = op; m.depthWrite = false; m.needsUpdate = true;
    }
  });
  for (const g of [H.M.glass, H.M.showerGlass]) { const r = g && g.userData.refl; if (r) { r.uA.value = r.k * (1 - a); r.uB.value = r.boost * (1 - a * 0.9); } }
  if (glassOp == null) glassOp = H.M.glass.opacity;
  H.M.glass.opacity = glassOp * (1 - a * 0.85);
  const finishGroups = ["exterior", "roof", "drywall", "sheathing", "insulation", "interior", "openings", "doors", "fixtures"];
  for (const k of finishGroups) H.G[k].traverse((o) => { if (o.isMesh) o.castShadow = a < 0.3; });
  // systems glow a little brighter in X-ray
  for (const n of ["cold", "hot", "dwv", "gas", "duct", "switch", "can"]) {
    const m = H.M[n]; if (!m) continue;
    if (m.userData.e0 == null) m.userData.e0 = m.emissiveIntensity;
    m.emissiveIntensity = m.userData.e0 * (1 + a * 0.8);
  }
  syncXrBar();
  $("#xrayOut").textContent = `${S.xray}%`;
  needsRender = true; badge(); saveHash();
}
function applyCut() {
  const on = S.cut != null;
  clipPlane.constant = on ? S.cut : 1e5;
  sysPlane.constant = on ? S.cut + 3.2 : 1e5;
  $("#cutOut").textContent = on ? `${S.cut.toFixed(1)}'` : "off";
  $("#cut").value = on ? S.cut : 40;
  $$("#cutSeg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cut === (on ? String(S.cut) : "off") || (b.dataset.cut !== "off" && on && Math.abs(+b.dataset.cut - S.cut) < 0.01))));
  if (typeof floorMode !== "undefined" && floorMode !== "2") {
    const f = S.cut == null ? "all" : Math.abs(S.cut - 9.0) < 0.01 ? "1" : "";
    if (f !== floorMode) { floorMode = f || "all"; $$("[data-fl]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.fl === f))); }
  }
  setVisible(); badge(); saveHash();
}
function badge() {
  const bits = [`<span class="pill m">${esc(STAGES[S.stage].name)}</span>`];
  const sys = SYSTEM_IDS.filter((k) => S.chips[k]).map((k) => CHIPS.find((c) => c.id === k).label);
  if (sys.length) bits.push(`<span class="pill c">${esc(sys.join(" · "))}</span>`);
  if (S.xray) bits.push(`<span class="pill a">X-ray ${S.xray}%</span>`);
  if (S.cut != null) bits.push(`<span class="pill g">${Math.abs(S.cut - 9.0) < 0.01 ? "1st floor" : `Cut @ ${S.cut.toFixed(1)}'`}</span>`);
  if (typeof floorMode !== "undefined" && floorMode === "2") bits.push(`<span class="pill g">2nd floor</span>`);
  if (hl) bits.push(`<span class="pill hlpill">Showing: ${esc(hl.label)} <button type="button" id="hlClear" aria-label="Clear highlight">✕</button></span>`);
  $("#badge").innerHTML = bits.join("");
  const hc = $("#hlClear"); if (hc) hc.addEventListener("click", () => { clearHighlight(true); badge(); });
}

/* ───────── legend ───────── */
function renderLegend() {
  if (!H) return;
  const Q = H.Q, E = Q.elec, rows = [];
  const lg = (sw, t, v) => rows.push(`<div class="lg"><span class="sw" style="background:${sw}"></span>${esc(t)}<b>${v}</b></div>`);
  const grp = (t) => rows.push(`<div class="grp">${esc(t)}</div>`);
  if (S.chips.electrical) {
    grp("Electrical · counted from sheets 9–10");
    lg("#fff1c9", "Recessed cans · accent · surface lights", E.cans); lg("#fafafa", "Receptacles (all types)", E.recs); lg("#19c3e6", "Switches · 3-way · 4-way", E.switches);
    lg("#3b3027", "Ceiling fans", E.fans); lg("#ffd27a", "Sconces · exterior · floods", E.lights); lg("#ffd27a", "Pendants · chandelier · linear", E.pendants);
    lg("#9fd7ff", "GFI · weatherproof GFI", `${E.gfi} · ${E.wpgfi}`); lg("#ff2a2a", "Smoke / CO · exhaust fans", `${E.smoke} · ${E.exhaust}`);
    lg("#ffd27a", "Under-cabinet · toe-kick strips", `${E.ucl} · ${E.toekick}`); lg("#b79bff", "TV / data", E.lowv);
    lg("#ff5a3c", "Lighting circuits drawn", `${Math.round(Q.wireLF).toLocaleString()} LF`);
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
  if (S.chips.site && Q.siteData) { // what the land and river are made from
    grp("Site data");
    rows.push(`<div class="muted small"><b>Measured</b> · ${Q.siteData.measured.map(esc).join(" · ")}</div>`);
    rows.push(`<div class="muted small"><b>Estimated</b> · ${Q.siteData.estimated.map(esc).join(" · ")}</div>`);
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
  if (tour && tour.on) tour.exit(true);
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
let roomLabels = [], apLabels = [];
function renderRooms(model) {
  // appliance / fixture tags from the plan callouts (shown with Labels when you are close enough to read them)
  apLabels = specTags(model).map((t) => {
    const el = document.createElement("div"); el.className = "lb ap"; el.textContent = t.tag; el.title = t.name; el.style.display = "none"; $("#labels").appendChild(el);
    return { t, el, p: new THREE.Vector3(t.x, (t.lvl === 1 ? 0 : model.meta.l2ffl) + 3.4, t.y) };
  });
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
    showRoom(L.r);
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
  // appliance tags: nudge a tag down until it clears the room names and tags already placed (hood over range, sink under "Kitchen")
  const taken = roomLabels.filter((L) => L.el.style.display !== "none").map((L) => [parseFloat(L.el.style.left), parseFloat(L.el.style.top), L.el.offsetWidth / 2 + 3, 10]);
  for (const A of apLabels) {
    const hidden = (S.cut != null && A.p.y > S.cut) || (S.cut != null && S.cut < 10 && A.t.lvl === 2) || camera.position.distanceTo(A.p) > 75;
    tmpV.copy(A.p).project(camera);
    if (hidden || tmpV.z > 1 || Math.abs(tmpV.x) > 1.05 || Math.abs(tmpV.y) > 1.05) { A.el.style.display = "none"; continue; }
    A.el.style.display = "";
    const x = (tmpV.x * 0.5 + 0.5) * w, hw = (A.hw ||= A.el.offsetWidth / 2 + 3); let y = (-tmpV.y * 0.5 + 0.5) * h;
    for (let k = 0; k < 4 && taken.some(([tx, ty, tw, th]) => Math.abs(tx - x) < tw + hw && Math.abs(ty - y) < th + 9); k++) y += 18;
    taken.push([x, y, hw, 9]);
    A.el.style.left = `${x}px`; A.el.style.top = `${y}px`;
  }
}

/* ───────── picking ───────── */
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2(); let down = null;
canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
canvas.addEventListener("pointerup", (e) => {
  if (!down || !H || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
  if (measure && measure.isEnabled()) return;
  stopPlay();
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
  const hits = ray.intersectObjects(H.picks.filter(shown), false).filter((h) => (S.cut == null || h.point.y <= S.cut + 0.01) && !(h.object.material && h.object.material.opacity < 0.2));
  // in X-ray, what you tap is the system (pipe, wire, duct, stud), not the ghosted finish behind it
  const pref = S.xray >= 40 ? hits.find((h) => [...SYS_GROUPS, "framing"].includes(groupOf(h.object))) : null;
  const hit = pref || hits[0];
  const card = $("#info");
  // walk-through: tapping a door leaf opens or closes it (swing and pocket doors)
  if (walk.on && H.doors && hit) {
    let door = null; for (let o = hit.object; o && !door; o = o.parent) door = H.doors.find((d) => d.pivot === o) || null;
    if (!door && hit.distance < 9) door = H.doors.find((d) => d.lvl === walk.lvl && Math.hypot(d.c[0] - hit.point.x, d.c[1] - hit.point.z) < Math.max(1.6, d.w / 2 + 0.3) && hit.point.y - (walk.lvl === 2 ? H.FFL2 : 0) < 8.5 && /door/i.test(hit.object.userData.info || ""));
    if (door) { const open = (door._t || 0) > 0.5; door._pin = open ? 0 : 1; needsRender = true; card.hidden = true; return; }
  }
  if (walk.on && nav && tour && tour.playing) { tour.takeover(); if (nav.tapWalk(ray, hit)) { card.hidden = true; return; } tour.resume(); } // tap-to-walk takes over from the tour; a tap on anything else does not
  if (walk.on && nav && nav.tapWalk(ray, hit)) { card.hidden = true; return; } // a tap on open floor walks there
  if (!hit) { card.hidden = true; return; }
  let info = hit.object.userData.info || "";
  if (/frames|Exterior wood door|Interior doors/.test(info)) {
    let best = null; for (const o of H.opInfo) { const d = Math.hypot(o.c[0] - hit.point.x, o.c[1] - hit.point.z, (o.z - hit.point.y) * 0.3); if (!best || d < best[0]) best = [d, o]; }
    if (best && best[0] < 12) info = best[1].info;
  }
  const lvl = hit.point.y > H.FFL2 - 0.5 ? "Level 2" : hit.point.y < -0.2 ? "Below slab / site" : "Level 1";
  const room = H.roomAt(hit.point.x, hit.point.z, hit.point.y > H.FFL2 - 0.5 ? 2 : 1);
  const keys = hit.object.userData.keys || [];
  const lines = lastR ? lastR.L.filter((it) => keys.includes(it.key)) : [];
  const wallHtml = /stone|siding|drywall|cap/.test(matName(hit.object.material)) ? wallReport(hit.point) : "";
  const fixHtml = groupOf(hit.object) === "electrical" ? fixtureReport(hit.point) : "";
  const t = S.tier;
  // appliances and fixtures are merged by material for speed: name the specific item from the plan callout at the tapped spot
  const grp = groupOf(hit.object), plv = hit.point.y > H.FFL2 - 0.5 ? 2 : 1;
  const spec = (grp === "fixtures" || grp === "interior") && hit.point.y - (plv === 2 ? H.FFL2 : 0) < 10 ? specAt(H.model, hit.point.x, hit.point.z, plv, { fixtures: grp === "fixtures", z: hit.point.y - (plv === 2 ? H.FFL2 : 0) }) : null;
  const sl = spec ? { title: spec.name, sub: spec.kind } : shortLabel(info), more = lines.length > 2 ? lines.length - 2 : 0;
  const specHtml = spec ? `<div class="spec">${specRows(spec).map(([k, v]) => `<div><span>${esc(k)}</span><p>${esc(v)}</p></div>`).join("")}</div>` : "";
  const detail = `<div class="muted small">${esc(info)}</div><div class="muted small">x ${hit.point.x.toFixed(1)}' · y ${hit.point.z.toFixed(1)}' · z ${hit.point.y.toFixed(1)}'</div>${wallHtml}${fixHtml}`;
  card.innerHTML = `<div class="rc-h"><b>${esc(sl.title)}</b><button type="button" class="x" id="infoX" aria-label="Close">✕</button></div>${sl.sub ? `<div class="small">${esc(sl.sub)}</div>` : ""}<span class="muted small">${esc(lvl)}${room && room.name ? " · " + esc(room.name) : ""}</span>${specHtml}
    ${lines.length ? `<div class="lines"><div class="muted small">Estimate · whole house</div>${lines.slice(0, 2).map((it) => `<div><span>${esc(it.name)}</span><b>${money(it.qty * it.rate[t])}</b></div>`).join("")}${more ? `<div class="muted small">+${more} more line${more > 1 ? "s" : ""}</div>` : ""}</div>` : ""}
    <details class="more"><summary>Details</summary>${detail}</details>
    <div class="act">${keys.length ? `<button type="button" class="chip sm" id="infoShow">Light up all of it</button>` : ""}${room && room.name ? `<button type="button" class="chip sm" id="infoRoom">Room details</button>` : ""}</div>`;
  if (walk.on) card.innerHTML = `<div class="rc-h"><b>${esc(sl.title)}</b><button type="button" class="x" id="infoX" aria-label="Close">✕</button></div>${sl.sub ? `<div class="small">${esc(sl.sub)}</div>` : ""}<span class="muted small">${esc(lvl)}${room && room.name ? " · " + esc(room.name) : ""}</span>${specHtml}`;
  card.hidden = false;
  placeWalkCard(card);
  $("#infoX").addEventListener("click", () => { card.hidden = true; });
  const sh = $("#infoShow"); if (sh) sh.addEventListener("click", () => highlight(new Set(keys), lines[0] ? lines[0].name : info));
  const rb = $("#infoRoom"); if (rb) rb.addEventListener("click", () => showRoom(room));
});


// walk-through: the tap card goes in the clear band between the walk bar (when it is at the top) and the move stick
function placeWalkCard(card) {
  if (!walk.on) { card.style.top = card.style.maxHeight = ""; return; }
  if (nav) nav.closeOverlays(); // the rooms menu / big map give way to the card
  const st = canvas.getBoundingClientRect(), hud = $("#walkHud").getBoundingClientRect(), stick = $("#walkStick").getBoundingClientRect();
  const top = hud.height && hud.top < st.top + st.height / 2 ? hud.bottom - st.top + 8 : 12;
  const bottom = stick.height ? stick.top - st.top - 10 : st.height - 12;
  card.style.top = `${Math.round(top)}px`; card.style.maxHeight = `${Math.max(120, Math.round(bottom - top))}px`;
}
// pop-up headline: the part's name and one short descriptor; sheet references and notes go under "Details"
function shortLabel(info) {
  const clean = (t) => String(t).replace(/\s*\([^)]*\)/g, "").replace(/\s*[—–]\s.*$/, "").replace(/\s+/g, " ").trim();
  const parts = String(info || "").split(" · ").map(clean).filter(Boolean);
  const title = parts[0] || "Selected part";
  let sub = parts.slice(1, 3).join(" · ");
  if (sub.length > 64) sub = sub.slice(0, 62).replace(/[ ,·]+[^ ,·]*$/, "") + "…";
  return { title: title.length > 48 ? title.slice(0, 46).replace(/[ ,]+[^ ,]*$/, "") + "…" : title, sub };
}
/* ───────── inspect: a wall's assembly and a fixture's specification, from the model ───────── */
function matName(m) { if (!H || !m) return ""; for (const [k, v] of Object.entries(H.M)) if (v === m) return k; return ""; }
function nearestWall(p) {
  const lvl = p.y > H.FFL2 - 0.5 ? 2 : 1; let best = null;
  for (const w of H.model.walls) {
    if (w.lvl !== lvl || w.post) continue;
    const [cx, cy, ux, uy, L, T] = w.r, al = (p.x - cx) * ux + (p.z - cy) * uy, pe = Math.abs(-(p.x - cx) * uy + (p.z - cy) * ux);
    if (Math.abs(al) > L / 2 + 0.3) continue;
    const d = pe - T / 2; if (d < 1.0 && (!best || d < best[0])) best = [d, w];
  }
  return best && best[1];
}
function wallReport(p) {
  const w = nearestWall(p); if (!w) return "";
  const [cx, cy, ux, uy, L, T] = w.r, lvl = w.lvl;
  const ops = H.model.openings.filter((o) => o.lvl === lvl && Math.abs(-(o.c[0] - cx) * uy + (o.c[1] - cy) * ux) < T / 2 + 0.6 && Math.abs((o.c[0] - cx) * ux + (o.c[1] - cy) * uy) < L / 2 + 0.2);
  const opW = ops.reduce((a, o) => a + o.w, 0);
  const studs = Math.max(2, Math.ceil(Math.max(0, L - opW) / (16 / 12)) + 1 + ops.length * 4); // field studs + king/jack pairs
  const h = w.h, gross = L * h, net = Math.max(0, gross - ops.reduce((a, o) => a + o.w * ((o.head || 8) - (o.sill || 0)), 0));
  const E = H.model.electrical.find((e) => e.lvl === lvl) || { recs: [], switches: [] };
  const onWall = ([x, y]) => Math.abs(-(x - cx) * uy + (y - cy) * ux) < T / 2 + 0.9 && Math.abs((x - cx) * ux + (y - cy) * uy) < L / 2 + 0.2;
  const recs = E.recs.filter(onWall).length, sws = E.switches.filter(onWall).length;
  const fx = H.model.plumbing.fixtures.filter((f) => f.lvl === lvl && onWall([f.x, f.y]));
  const rate = (key) => { const it = lastR && lastR.L.find((x) => x.key === key); return it ? it.rate[S.tier] : null; };
  const finish = w.ext ? (w.mat === "siding" ? "vertical wood siding over WRB sheathing" : "chopped limestone veneer, 1\" air space, WRB sheathing") : w.stoneFace ? "interior stone wall (sheet 3 'STONE WALL')" : "½\" gypsum both faces, painted";
  const stud = w.ext ? "2×6 assumed (sheet 10 reads 2\"×_ — confirm with the architect)" : "2×4";
  const rows = [
    ["Wall", `${w.ext ? "Exterior" : "Interior"} · Level ${lvl} · ${L.toFixed(1)}' long × ${h.toFixed(1)}' plate height`, "C"],
    ["Framing", `${stud} @ 16" o.c. · ≈${studs} studs incl. king/jack · ${(L * 3).toFixed(0)} LF plates (treated sole + double top)`, w.ext ? "P" : "C"],
    ["Openings", ops.length ? ops.map((o) => `${o.tag || o.kind} ${o.w.toFixed(1)}'`).join(", ") + (ops.length ? " · headers per IRC R602.7 (not sized on the set)" : "") : "none", ops.length ? "U" : "V"],
    ["Insulation", w.ext ? `glass-fiber batts ≈${Math.round(net)} SF · R-value not written on the set` : "none shown (acoustic batts optional)", w.ext ? "U" : "V"],
    ["Finish", finish, "V"],
    ["Wiring on wall", `${recs} receptacle${recs === 1 ? "" : "s"} · ${sws} switch${sws === 1 ? "" : "es"} (sheets 9–10)`, "V"],
    ["Plumbing on wall", fx.length ? fx.map((f) => f.label).join(", ") : "none", "C"],
  ];
  const dry = rate("drywall"), paint = rate("paint"), stone = rate("stone"), sid = rate("siding");
  const faceCost = w.ext ? net * ((w.mat === "siding" ? sid : stone) || 0) + net * ((dry || 0) + (paint || 0)) : (w.stoneFace ? net * ((rate("intstone") || 0) + (dry || 0)) : 2 * net * ((dry || 0) + (paint || 0)));
  const relTag = (r) => `<span class="rel r${r}">${{ V: "Verified", C: "Calculated", P: "Provisional", U: "Unresolved" }[r]}</span>`;
  return `<div class="insp"><div class="muted small">Wall assembly · from the model</div>${rows.map(([k, v, r]) => `<div class="ir"><span>${esc(k)}</span><b>${esc(v)}</b>${relTag(r)}</div>`).join("")}
    <div class="ir"><span>Finish cost (this wall)</span><b>${money(faceCost)}</b>${relTag("C")}</div><div class="muted small">Unit rates are the estimate's cost-guide ranges (${["low", "best estimate", "high"][S.tier]}), not supplier quotes.</div></div>`;
}
function fixtureReport(p) {
  const lvl = p.y > H.FFL2 - 0.5 ? 2 : 1, E = H.model.electrical.find((e) => e.lvl === lvl); if (!E) return "";
  const cand = [...E.cans.map(([x, y]) => ({ t: "recessed can", x, y })), ...E.recs.map(([x, y]) => ({ t: "receptacle", x, y })), ...E.switches.map(([x, y]) => ({ t: "switch", x, y })), ...(E.devices || []).map((d) => ({ t: d.t, x: d.x, y: d.y, note: d.note, aff: d.aff }))];
  let best = null; for (const d of cand) { const dd = Math.hypot(d.x - p.x, d.y - p.z); if (dd < 3 && (!best || dd < best[0])) best = [dd, d]; }
  if (!best) return ""; const d = best[1];
  const room = xp ? xp.spaceAt(d.x, d.y, lvl) : null;
  const same = cand.filter((c) => c.t === d.t && room && room.polys.some((pp) => inPoly(c.x, c.y, pp))).length;
  return `<div class="insp"><div class="muted small">Device · from sheets ${lvl === 1 ? "9" : "10"}</div>
    <div class="ir"><span>Type</span><b>${esc(d.t)}${d.note ? " · " + esc(d.note) : ""}</b><span class="rel rV">Verified</span></div>
    <div class="ir"><span>Location</span><b>${esc(room ? room.name : "Level " + lvl)} · x ${d.x.toFixed(1)}' y ${d.y.toFixed(1)}'${d.aff ? ` · ${d.aff}" AFF` : ""}</b><span class="rel rV">Verified</span></div>
    <div class="ir"><span>Same type in room</span><b>${same}</b><span class="rel rC">Calculated</span></div>
    <div class="ir"><span>Manufacturer / model</span><b>Not specified on the plans — select in Procurement</b><span class="rel rU">Unresolved</span></div>
    <div class="ir"><span>Circuit / control zone</span><b>Proposed routing only (Workspace → Lighting &amp; Electrical)</b><span class="rel rP">Provisional</span></div></div>`;
}
function groupOf(o) { let g = o; while (g.parent && g.parent !== H.root) g = g.parent; return g.name; }

/* ───────── experience: time of day, lights, drone, render modes ───────── */
let xp = null;
let tour = null; // "Experience the Home" guided tour (tour.js)
let nav = null; // walk navigation (nav.js): grid, A*, tap-to-walk, rooms menu, minimap, unstuck, gamepad
function syncLightsBtn() { if (xp) { $("#lightsBtn").setAttribute("aria-pressed", String(xp.lights.on)); skyFor(skyAlt); } }
async function loadExperience() {
  const mod = await import("./experience.js?v=32");
  xp = mod.createExperience({
    scene, camera, controls, renderer, H, sun, hemi, mobile, toast, setQuality,
    requestRender: () => { needsRender = true; },
    onCinematic: (on) => {
      if (on) { if (walk.on) walkStop(); xp.flight("orbit360"); xp.drone.loop = true; toast("Cinematic · Esc to exit"); }
      else { xp.drone.loop = false; xp.stopDrone(); }
      setTimeout(resize, 60);
    },
  });
  window.__twin.xp = xp;
  const sliders = { month: $("#sunMonth"), hour: $("#sunHour") };
  $$("[data-mode]").forEach((b) => b.addEventListener("click", () => { $$("[data-mode]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); xp.setMode(b.dataset.mode); }));
  $$("[data-tod]").forEach((b) => b.addEventListener("click", () => {
    if (!sunCtl) return; $$("[data-tod]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    if (S.dark) $("#skyBtn").click();
    xp.setTime(b.dataset.tod, sunCtl, sliders); skyFor(sunCtl.get().altitudeDeg); syncLightsBtn();
  }));
  $("#moments").innerHTML = MOMENTS.map((m) => `<button type="button" class="chip sm" data-moment="${m.id}">${esc(m.label)}</button>`).join("");
  $$("[data-moment]").forEach((b) => b.addEventListener("click", () => { playMoment(b.dataset.moment); if (mobile) closePanels(); }));
  $$("[data-wx]").forEach((b) => b.addEventListener("click", () => { $$("[data-wx]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); xp.setWeather(b.dataset.wx); $("#sunHour").dispatchEvent(new Event("input")); }));
  $("#lightsBtn").disabled = false; $("#droneBtn").disabled = false;
  let studio = null;
  $("#matBtn").disabled = false;
  $("#matBtn").addEventListener("click", async () => {
    if (!studio) { const m = await import("./materials.js?v=32"); studio = m.createMaterialStudio({ H, esc, toast, requestRender: () => { needsRender = true; }, onCompare: () => setCompare(!cmp.on) }); window.__twin.studio = studio; }
    studio.open();
  });
  $("#lightsBtn").addEventListener("click", () => { xp.setLights(!xp.lights.on); skyFor(skyAlt); syncLightsBtn(); });
  $("#kelvin").addEventListener("change", (e) => { xp.setLights(null, +e.target.value); });
  $("#walkLight").addEventListener("click", () => { const sp = xp.spaceAt(camera.position.x, camera.position.z, walk.lvl); if (!sp) return; const on = xp.toggleRoom(sp.key); $("#walkLight").setAttribute("aria-pressed", String(on)); syncLightsBtn(); });
  $("#flights").innerHTML = Object.entries(xp.FLIGHTS).map(([k, f]) => `<button type="button" class="chip sm" data-fly="${k}">${esc(f.label)}</button>`).join("");
  let lastFlight = "orbit360";
  $$("[data-fly]").forEach((b) => b.addEventListener("click", () => { lastFlight = b.dataset.fly; $("#droneRec").textContent = `Record ${xp.FLIGHTS[lastFlight].label.toLowerCase()}`; if (walk.on) walkStop(); xp.drone.loop = false; xp.flight(b.dataset.fly); }));
  $("#droneBtn").addEventListener("click", () => { const on = $("#droneHud").hidden; $("#droneHud").hidden = !on; $("#droneBtn").setAttribute("aria-pressed", String(on)); if (!on) xp.stopDrone(); else if (walk.on) walkStop(); });
  $("#droneAlt").addEventListener("input", (e) => { $("#altOut").textContent = `${e.target.value}'`; xp.setAlt(e.target.value); });
  $("#droneStop").addEventListener("click", () => xp.stopDrone());
  $("#droneExit").addEventListener("click", () => { xp.stopDrone(); $("#droneHud").hidden = true; $("#droneBtn").setAttribute("aria-pressed", "false"); });
  $("#droneRec").addEventListener("click", () => { if (walk.on) walkStop(); xp.record(lastFlight); });
  window.__twin.visualQC = visualQC;
  if (framed) $("#droneRec").hidden = true;
  $("#cineExit").addEventListener("click", () => $("[data-mode=photo]").click());
  addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("cinematic")) $("[data-mode=photo]").click(); });
  canvas.addEventListener("pointerdown", () => { if (xp.drone.on && !document.body.classList.contains("cinematic")) xp.stopDrone(); });
}

/* ───────── estimate ───────── */
function renderEstimate() {
  if (!H) return;
  const R = priceIt(H.Q, H.model.meta, S.opt);
  lastR = R;
  const t = S.tier, total = R.total[t];
  $("#estTotal").textContent = money(total);
  $("#estRange").innerHTML = t === 1 ? `Likely range ${money(R.total[0])} – ${money(R.total[2])} · ${fmt(total)}` : `${["Low", "", "High"][t]}-end rates · best estimate ${money(R.total[1])}`;
  const lo = 2e6, hi = 9.5e6, X = (v) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  const mkt0 = 400 * R.living, mkt1 = 800 * R.living;
  $("#band").innerHTML = `<div class="mkt" style="left:${X(mkt0)};right:calc(100% - ${X(mkt1)})" title="NB / Hill Country luxury $400–800 per living SF"></div>
    <div class="rg" style="left:${X(R.total[0])};right:calc(100% - ${X(R.total[2])})"></div>
    <div class="mk" style="left:${X(total)}"></div>`;
  $("#band").insertAdjacentHTML("afterend", "");
  const bl = document.getElementById("bandL") || (() => { const d = document.createElement("div"); d.id = "bandL"; d.className = "band-l"; $("#band").after(d); return d; })();
  bl.innerHTML = `<span>$2M</span><span class="mono" style="color:#ffb020">market band $400–800/SF</span><span>$9.5M</span>`;
  const direct = R.direct[t];
  $("#estKpis").innerHTML = [
    ["$/SF living (9,250)", `$${Math.round(total / R.living)}`], ["$/SF under roof (12,870)", `$${Math.round(total / R.underRoof)}`],
    ["Direct cost", money(direct)], [S.opt.fee ? "GC + fee + contingency" : "General conditions + contingency", money(R.gc[t] + R.fee[t] + R.cont[t] + R.soft[t] + R.esc[t])],
  ].map(([k, v]) => `<div><span>${esc(k)}</span><b>${v}</b></div>`).join("");
  // divisions
  const maxV = Math.max(...R.divs.map((d) => d.v[t]));
  const open = new Set($$(".dv.open").map((d) => d.dataset.div));
  const extra = [...(S.opt.gc !== false ? [["General conditions (7/9/11%)", R.gc[t]]] : []), ...(S.opt.soft ? [["Architect & interior design fees", R.soft[t]]] : []), [`Builder fee ${S.opt.fee}%`, R.fee[t]], [`Contingency ${S.opt.cont}%`, R.cont[t]], ...(S.opt.esc ? [[`Escalation ${S.opt.esc}%`, R.esc[t]]] : [])];
  $("#divs").innerHTML = R.divs.map((d) => {
    return `<div class="dv ${open.has(d.div) ? "open" : ""}" data-div="${esc(d.div)}"><button type="button"><span class="nm">${esc(d.div)}</span><span class="eye" data-eye="${esc(d.div)}" role="button" tabindex="0" title="Show in 3D">👁</span><span class="v">${money(d.v[t])}</span></button><div class="bar" style="width:${(d.v[t] / maxV) * 100}%"></div>
     <div class="its">${d.items.map((it) => `<div class="it click" data-key="${esc(it.key)}" data-name="${esc(it.name)}" title="Show in 3D"><span class="n">${esc(it.name)}${it.est ? '<span class="tag">ALLOWANCE</span>' : ""}</span><b class="mono">${money(it.qty * it.rate[t])}</b><span class="q">${it.qty.toLocaleString()} ${esc(it.unit)} × $${it.rate[t].toLocaleString()}${it.note ? " · " + esc(it.note) : ""}</span></div>`).join("")}</div></div>`;
  }).join("")
    + extra.map(([n, v]) => `<div class="dv"><button type="button" disabled><span class="nm">${esc(n)}</span><span class="v">${money(v)}</span></button></div>`).join("")
    + `<div class="dv"><button type="button" disabled><span class="nm gradtxt">Total</span><span class="v">${fmt(total)}</span></button></div>`;
  $$(".dv[data-div]>button").forEach((b) => b.addEventListener("click", (e) => {
    const eye = e.target.closest("[data-eye]");
    if (eye) { const d = R.divs.find((x) => x.div === eye.dataset.eye); highlight(new Set(d.items.map((it) => it.key)), d.div); return; }
    b.parentElement.classList.toggle("open");
  }));
  $$(".it[data-key]").forEach((el) => el.addEventListener("click", () => highlight(new Set([el.dataset.key]), el.dataset.name)));
  renderCashFlow();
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
  $("#optGc").addEventListener("change", (e) => { S.opt.gc = e.target.checked; renderEstimate(); });
  const syncOpt = () => { $("#fee").value = S.opt.fee; $("#cont").value = S.opt.cont; $("#esc").value = S.opt.esc; $("#optGc").checked = S.opt.gc; $("#optSoft").checked = S.opt.soft; $("#optWorkOnly").setAttribute("aria-pressed", String(!S.opt.fee && !S.opt.cont && !S.opt.esc && !S.opt.gc && !S.opt.soft)); };
  $("#optWorkOnly").addEventListener("click", () => { Object.assign(S.opt, { fee: 0, cont: 0, esc: 0, gc: false, soft: false }); syncOpt(); renderEstimate(); });
  $("#optFull").addEventListener("click", () => { Object.assign(S.opt, { fee: 15, cont: 7, esc: 0, gc: true }); syncOpt(); renderEstimate(); });
  $("#csvBtn").addEventListener("click", exportCSV);
  try { localStorage.removeItem("furney.bids"); localStorage.removeItem("furney.actual"); } catch {} // old bid-compare data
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
$("#allSys").addEventListener("click", () => xrPreset(xrMode === "all" ? "off" : "all"));
$$("#cutSeg button").forEach((b) => b.addEventListener("click", () => { S.cut = b.dataset.cut === "off" ? null : +b.dataset.cut; applyCut(); if (S.cut != null && S.cut < 22) flyTo([28, 165, 135], [-4, 0, 2]); }));
$("#cut").addEventListener("input", (e) => { const v = +e.target.value; S.cut = v >= 40 ? null : v; applyCut(); });
$("#skyBtn").addEventListener("click", () => {
  S.dark = !S.dark; $("#skyBtn").setAttribute("aria-pressed", String(S.dark));
  sky.visible = false; scene.background = S.dark ? DARK : skyTex; scene.environment = S.dark ? roomEnv : skyEnv || roomEnv; if (!S.dark) skyFor(skyAlt); scene.fog.color.set(S.dark ? 0x070a12 : 0xcfd9e3); hemi.intensity = S.dark ? 0.45 : 0.75;
  if (sunCtl) $("#sunHour").dispatchEvent(new Event("input"));
  needsRender = true; saveHash();
});
$("#labelsBtn").addEventListener("click", () => { S.labels = !S.labels; $("#labelsBtn").setAttribute("aria-pressed", String(S.labels)); if (!S.labels) [...roomLabels, ...apLabels].forEach((L) => (L.el.style.display = "none")); needsRender = true; });
$("#spinBtn").addEventListener("click", () => { controls.autoRotate = !controls.autoRotate; controls.autoRotateSpeed = 0.6; $("#spinBtn").setAttribute("aria-pressed", String(controls.autoRotate)); });
$("#estBtnM").addEventListener("click", () => $("#right").classList.add("show"));
controls.addEventListener("start", () => { tween = null; });
controls.addEventListener("change", () => { needsRender = true; });
controls.addEventListener("end", () => saveHash());


/* ───────── estimate ↔ model: tag meshes with line keys, light up a trade ───────── */
let hl = null;
const ghost = new THREE.MeshBasicMaterial({ color: 0x9fb2cf, transparent: true, opacity: 0.07, depthWrite: false });
function tagMeshes() {
  const M = H.M;
  const byMat = new Map([
    [M.stone, ["stone", "intstone"]], [M.siding, ["siding"]], [M.tile, ["tile"]], [M.metal, ["metalroof"]], [M.fascia, ["gutters"]], [M.underlay, ["tile", "metalroof"]],
    [M.frame, ["windows", "storefront", "extdoors"]], [M.glass, ["windows", "storefront"]], [M.frost, ["garagedoors"]], [M.garAlu, ["garagedoors"]], [M.garJoint, ["garagedoors"]], [M.galv, ["garagedoors"]], [M.fgBlack, ["extdoors"]], [M.doorTan, ["extdoors"]], [M.door, ["extdoors", "intdoors"]], [M.doorPaint, ["intdoors"]],
    [M.drywall, ["drywall", "paint"]], [M.trim, ["drywall", "paint", "trim"]], [M.ceil, ["drywall", "paint"]], [M.soffit, ["drywall"]],
    [M.wood, ["woodfloor"]], [M.tileFloor, ["tilefloor", "walltile"]], [M.ceilWood, ["beams"]], [M.soffitWood, ["beams"]], [M.beam, ["beams"]],
    [M.cab, ["cabinets"]], [M.vanity, ["cabinets"]], [M.counter, ["counters"]], [M.steel, ["appliances"]], [M.porcelain, ["plumbfix"]],
    [M.slab, ["slab"]], [M.beamConc, ["slab"]], [M.osb, ["framing"]], [M.lumber, ["framing", "steel"]], [M.lumberEdge, ["framing"]], [M.joist, ["framing"]],
    [M.foam, ["foam"]], [M.batt, ["batt"]], [M.wrap, ["framing"]], [M.drive, ["drive"]], [M.conc, ["flatwork"]], [M.water, ["pool"]], [M.poolTile, ["pool"]],
    [M.grass, ["site", "landscape"]], [M.leaf, ["landscape"]], [M.trunk, ["landscape"]], [M.epoxy, ["slab"]], [M.chimCap, ["stone"]], [M.rubber, ["woodfloor"]],
  ]);
  const byGroup = { plumbing: ["plumb", "plumbmisc", "septic"], hvac: ["hvac"], electrical: ["elec", "lights", "lowvolt", "generator"], foundation: ["slab"] };
  H.root.traverse((o) => {
    if (!o.material) return;
    let g = o; while (g.parent && g.parent !== H.root) g = g.parent;
    const grp = g.name, info = o.userData.info || "";
    let keys = byGroup[grp] || byMat.get(o.material) || [];
    if (/^Stair/.test(info)) keys = ["stair"];
    if (/fireplace/i.test(info) && grp === "fixtures") keys = ["fireplaces"];
    if (/shower glass/i.test(info)) keys = ["specialties"];
    if (/BBQ|grill/i.test(info)) keys = ["outkitchen"];
    if (/LiftMaster|878MAX|garage door/i.test(info)) keys = ["garagedoors"];
    const lab = typeof info === "string" ? info : String((info && info.label) || "");
    if (!keys.length && lab) { // selections-book products: one material per finish, so match by what they are
      if (/hearth/i.test(lab)) keys = ["intstone"];
      else if (/^(Cabinetry|Cabinet doors|Cabinet hardware|Vanity( doors)?|Open shelving|Closet rods)/.test(lab)) keys = ["cabinets"];
      else if (/^(Countertop|Backsplash)/.test(lab)) keys = ["counters"];
      else if (/^Vanity mirror/.test(lab)) keys = ["specialties"];
      else if (/^Door hardware/.test(lab)) keys = ["intdoors"];
      else if (/^Range hood/.test(lab)) keys = ["drywall", "paint"];
      else if (/^Shower wall tile/.test(lab)) keys = ["walltile"];
      else if (/^Shower floor tile/.test(lab)) keys = ["tilefloor"];
      else if (/^(Shower door hinges|Priya|Toilet tissue)/.test(lab)) keys = ["specialties"];
      else if (/^Tankless/.test(lab)) keys = ["plumbmisc"];
      else if (/^(Thermostat|Supply register|High sidewall)/.test(lab)) keys = ["hvac"];
      else if (/^Closet rod/.test(lab)) keys = ["cabinets"];
      else if (/^Front-load washer/.test(lab)) keys = ["appliances"];
      else if (/^Pull-down attic stair/.test(lab)) keys = ["stair"];
      else if (/^(Coyote|Avallon|Signature Hardware Ortega)/.test(lab)) keys = ["outkitchen"];
      else if (/^(Wolf|Miele|Landmark|Sub-Zero|Bosch|Fisher|LG |JennAir|InSinkErator)/.test(lab)) keys = ["appliances"];
      else if (/^(Blanco|Brizo|Kohler|Signature Hardware|California Faucets|Jacuzzi|ThermaSol|Steam shower|Alcove|Tub \/ shower|Linkasink)|sink\b/i.test(lab)) keys = ["plumbfix"];
    }
    if (grp === "site" && o.material.map && o.material.map === M.stone.map) keys = ["retaining"];
    if (grp === "landscape" && (o.material === M.stone || o.material === M.counter)) keys = ["pool"];
    if (grp === "fixtures" && o.material === M.cab) keys = ["cabinets"];
    o.userData.keys = keys;
  });
}
function highlight(keys, label) {
  if (!H) return;
  stopPlay();
  if (hl) clearHighlight(false);
  hl = { keys, label };
  ghost.clippingPlanes = [clipPlane];
  for (const g of Object.values(H.G)) g.visible = true;
  for (const m of H.G.interior.userData.ceilings || []) m.visible = false;
  H.root.traverse((o) => {
    const k = o.userData.keys; if (!k || !o.material) return;
    const on = k.some((x) => keys.has(x));
    if (o.material.isLineMaterial || o.isLineSegments) { o.userData.hlVis = o.visible; o.visible = on; return; }
    if (!on && (k.includes("site") || k.includes("landscape"))) return; // keep the lot and trees for context
    if (!on) { o.userData.hlOrig = o.material; o.userData.hlCast = o.castShadow; o.material = ghost; o.castShadow = false; }
    else if (o.material.transparent && o.material.opacity < 0.6 && o.material !== H.M.glass) { o.userData.hlOp = o.material.opacity; o.material.opacity = 1; o.material.depthWrite = true; }
  });
  needsRender = true; badge();
  if (mobile) closePanels();
}
function clearHighlight(restore = true) {
  if (!hl || !H) return;
  hl = null;
  H.root.traverse((o) => {
    if (o.userData.hlOrig) { o.material = o.userData.hlOrig; o.castShadow = o.userData.hlCast; delete o.userData.hlOrig; }
    if (o.userData.hlVis !== undefined) { o.visible = o.userData.hlVis; delete o.userData.hlVis; }
    if (o.userData.hlOp !== undefined) { o.material.opacity = o.userData.hlOp; o.material.depthWrite = o.userData.hlOp >= 0.999; delete o.userData.hlOp; }
  });
  if (restore) { setVisible(); applyXray(); }
  needsRender = true;
}

/* ───────── CSV export ───────── */
function exportCSV() {
  if (!lastR) return;
  const R = lastR, t = S.tier, q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [["Division", "Item", "Qty", "Unit", `Rate (${["low", "best estimate", "high"][t]})`, "Cost", "Allowance", "Note"]];
  for (const d of R.divs) d.items.forEach((it) => rows.push([d.div, it.name, it.qty, it.unit, it.rate[t], Math.round(it.qty * it.rate[t]), it.est ? "yes" : "", it.note || ""]));
  rows.push([], ["Direct cost", "", "", "", "", Math.round(R.direct[t])], ["General conditions", "", "", "", "", Math.round(R.gc[t])]);
  if (S.opt.soft) rows.push(["Architect & interior design fees", "", "", "", "", Math.round(R.soft[t])]);
  rows.push([`Builder fee ${S.opt.fee}%`, "", "", "", "", Math.round(R.fee[t])], [`Contingency ${S.opt.cont}%`, "", "", "", "", Math.round(R.cont[t])]);
  if (S.opt.esc) rows.push([`Escalation ${S.opt.esc}%`, "", "", "", "", Math.round(R.esc[t])]);
  rows.push(["TOTAL", "", "", "", "", Math.round(R.total[t])], ["$/SF living", "", "", "", "", Math.round(R.total[t] / R.living)]);
  const csv = rows.map((r) => r.map(q).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `furney-estimate-${["low", "best", "high"][t]}.csv`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ───────── schedule & cash flow (S-curve under the build slider) ───────── */
function renderCashFlow() {
  if (!lastR) return;
  const cf = cashFlow(lastR, S.tier), total = lastR.total[S.tier];
  const W = 280, Hh = 74, padL = 4, padB = 14, mx = cf.end;
  const X = (m) => padL + (m / mx) * (W - padL - 4), Y = (v) => 4 + (1 - v / total) * (Hh - padB - 6);
  const pts = cf.cum.map((v, m) => `${X(Math.min(m, mx)).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const [a, b] = SCHEDULE[S.stage];
  const atM = b, spent = cf.cum[Math.min(cf.cum.length - 1, Math.ceil(atM))] * (1 - (Math.ceil(atM) - atM)) + cf.cum[Math.max(0, Math.floor(atM))] * (Math.ceil(atM) - atM);
  const bars = SCHEDULE.map(([s0, s1], i) => `<rect x="${X(s0).toFixed(1)}" y="${Hh - padB + 3 + (i % 2) * 4}" width="${Math.max(1.5, X(s1) - X(s0)).toFixed(1)}" height="3" rx="1.5" fill="${i === S.stage ? "#E3268F" : i < S.stage ? "#19C3E6" : "rgba(150,168,214,.35)"}"><title>${STAGES[i].name}: month ${s0}–${s1}</title></rect>`).join("");
  $("#cashflow").innerHTML = `<div class="cf-t"><span>Month ${a}–${b} of ${mx}</span><span><b>${money(spent)}</b> spent · ${Math.round((spent / total) * 100)}%</span></div>
    <svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Cumulative cost S-curve">
      <rect x="${X(a).toFixed(1)}" y="2" width="${(X(b) - X(a)).toFixed(1)}" height="${Hh - padB - 2}" fill="rgba(227,38,143,.12)"/>
      <polyline points="${pts}" fill="none" stroke="url(#cfg)" stroke-width="2.2" stroke-linejoin="round"/>
      <defs><linearGradient id="cfg" x1="0" x2="1"><stop offset="0" stop-color="#E3268F"/><stop offset=".5" stop-color="#7B3FE4"/><stop offset="1" stop-color="#19C3E6"/></linearGradient></defs>
      <circle cx="${X(atM).toFixed(1)}" cy="${Y(spent).toFixed(1)}" r="3.6" fill="#fff" stroke="#E3268F" stroke-width="2"/>
      ${bars}
    </svg>`;
}

/* ───────── play the build ───────── */
let play = null;
function stopPlay() {
  if (!play) return;
  play = null; $("#playBtn").setAttribute("aria-pressed", "false"); $("#playBtn").textContent = "▶ Play build";
  controls.autoRotate = false;
  if (S.cut != null && S.cut > 39) { S.cut = null; applyCut(); }
}
function startPlay() {
  clearHighlight(true);
  S.xray = 0; $("#xray").value = 0; applyXray();
  S.cut = null; applyCut();
  play = { i: 0, t0: performance.now() };
  applyStage(0);
  $("#playBtn").setAttribute("aria-pressed", "true"); $("#playBtn").textContent = "■ Stop";
  flyTo([150, 120, 175], [-10, 6, 0], 1600);
  controls.autoRotate = true; controls.autoRotateSpeed = 0.9;
}
const STAGE_MS = 2600;
function tickPlay(now) {
  if (!play) return;
  const el = now - play.t0;
  const i = Math.min(9, Math.floor(el / STAGE_MS));
  if (i !== play.i) { play.i = i; applyStage(i); }
  const k = (el - i * STAGE_MS) / STAGE_MS;
  // walls rise during framing, cladding climbs during exterior finishes
  if (i === 2 || i === 7) { S.cut = Math.min(40, 0.5 + k * 1.25 * 38); clipPlane.constant = S.cut; sysPlane.constant = S.cut + 3.2; if (k > 0.8) { S.cut = null; clipPlane.constant = 1e5; sysPlane.constant = 1e5; } }
  needsRender = true;
  if (el > 10 * STAGE_MS) stopPlay();
}

/* ───────── lift the roof (exploded view) ───────── */
let liftTarget = 0;
function tickLift() {
  if (!H) return;
  const g = H.G.roof, cur = g.position.y;
  if (Math.abs(cur - liftTarget) < 0.02) { if (cur !== liftTarget) { g.position.y = liftTarget; needsRender = true; } return; }
  g.position.y = cur + (liftTarget - cur) * 0.12; needsRender = true;
}

/* ───────── room inspector ───────── */
function segDist(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy; let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - ax - t * dx, py - ay - t * dy); }
function polyDist(x, y, poly) { let d = 1e9; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segDist(x, y, poly[j][0], poly[j][1], poly[i][0], poly[i][1])); return d; }
function showRoom(r) {
  if (!r || !H) return;
  S.room = r;
  // a named room is drawn as several pieces (alcoves, closets): count devices across the whole space
  const sp = xp ? xp.spaces.find((q) => q.lvl === r.lvl && q.polys.includes(r.poly)) || null : null;
  const polys = sp ? sp.polys : [r.poly];
  const inR = ([x, y]) => polys.some((pp) => inPoly(x, y, pp));
  const E = H.model.electrical.find((e) => e.lvl === r.lvl) || { cans: [], recs: [], switches: [], labels: [] };
  const cans = E.cans.filter(inR).length, recs = E.recs.filter(inR).length, sws = E.switches.filter(inR).length;
  const dv = (E.devices || []).filter((d) => inR([d.x, d.y]));
  const lab = (k) => dv.filter((d) => (k === "smoke" ? d.t === "smoke" || d.t === "smoke_co" : d.t === k)).length;
  const fx = H.model.plumbing.fixtures.filter((f) => f.lvl === r.lvl && inR([f.x, f.y]));
  const ops = H.model.openings.filter((o) => o.lvl === r.lvl && polys.some((pp) => polyDist(o.c[0], o.c[1], pp) < 1.2));
  const glaze = ops.filter((o) => o.ext && (o.kind === "window" || o.kind === "storefront")).reduce((a, o) => a + o.w * ((o.head || 8) - (o.sill || 0)), 0);
  let per = 0; for (const pp of polys) for (let i = 0, j = pp.length - 1; i < pp.length; j = i++) per += Math.hypot(pp[i][0] - pp[j][0], pp[i][1] - pp[j][1]);
  if (polys.length > 1) per *= 0.8; // shared edges between pieces are not wall
  const area = polys.reduce((t, pp) => t + Math.abs(pp.reduce((a, p, i) => { const q = pp[(i + 1) % pp.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2), 0);
  const rate = (key) => { const it = lastR && lastR.L.find((x) => x.key === key); return it ? it.rate[S.tier] : 0; };
  const floorRate = r.finish === "tile" ? rate("tilefloor") : r.finish === "wood" ? rate("woodfloor") : 8;
  const board = rate("drywall") + rate("paint");
  const finishCost = area * floorRate + per * r.clg * board + area * (r.woodClg ? rate("beams") : board);
  const card = $("#roomCard");
  card.innerHTML = `<div class="rc-h"><div><span class="eyebrow">Room · Level ${r.lvl}</span><br><b>${esc(r.name || "Unnamed space")}</b></div><button type="button" class="x" id="rcX" aria-label="Close">✕</button></div>
    <div class="rc-g">
      <div><span>Area</span><b>${Math.round(area).toLocaleString()} SF</b></div><div><span>Ceiling</span><b>${r.vaulted ? "vaulted" : r.clg.toFixed(1) + "'"}${r.woodClg ? " · wood" : ""}</b></div>
      <div><span>Floor</span><b>${esc(r.finish)}</b></div><div><span>Perimeter</span><b>${Math.round(per)} LF</b></div>
      <div><span>Recessed cans</span><b>${cans}</b></div><div><span>Receptacles</span><b>${recs}</b></div>
      <div><span>Switches</span><b>${sws}</b></div><div><span>Fans · smoke · exhaust</span><b>${lab("fan")} · ${lab("smoke")} · ${lab("exhaust")}</b></div>
      <div><span>Glazing</span><b>${Math.round(glaze)} SF</b></div><div><span>Openings</span><b>${ops.length}</b></div>
    </div>
    ${fx.length ? `<div class="muted small">Fixtures &amp; appliances</div><ul>${fx.map((f) => { const sp = specOfFixture(f), m = sp && sp.make && !/^Not /.test(sp.make) ? sp.make.split(" · ")[0] : ""; return `<li>${esc(sp ? sp.name : f.label)}${m ? ` <span class="muted">· ${esc(m)}</span>` : ""}</li>`; }).join("")}</ul>` : ""}
    <div class="lines"><div><span>Floor + walls + ceiling finish (${["low", "best estimate", "high"][S.tier]})</span><b>${money(finishCost)}</b></div></div>
    ${sp && xp.lights.rooms.get(sp.key) ? `<div class="act"><button type="button" class="chip sm" id="rcLight" aria-pressed="${!!xp.lights.rooms.get(sp.key).on}">Lights in this room</button><button type="button" class="chip sm" id="rcWalk">Walk in here</button></div>` : ""}
    <p class="muted small" style="margin:6px 0 0">Light, power and fan counts are read from the electrical plans (sheets 9–10) across the whole space${polys.length > 1 ? ` (${polys.length} drawn pieces)` : ""}. Fixture and appliance makes and models are from the owner&#39;s selections book (12/2/2026).</p>`;
  card.hidden = false;
  $("#rcX").addEventListener("click", () => { card.hidden = true; S.room = null; });
  const rl = $("#rcLight"); if (rl) rl.addEventListener("click", () => { const on = xp.toggleRoom(sp.key); rl.setAttribute("aria-pressed", String(on)); syncLightsBtn(); });
  const rw = $("#rcWalk"); if (rw) rw.addEventListener("click", () => { card.hidden = true; if (!walk.on) walkStart(); walkTo(sp.lvl); const [wx, wy] = walkPlace(sp.c[0], sp.c[1], sp.lvl); camera.position.x = wx; camera.position.z = wy; const f = walkFloor(wx, wy, sp.lvl, sp.lvl === 2 ? H.FFL2 : 0); if (f) walk.fz = walk.z = f.z; walk.where = ""; walkApply(); });
}

/* ───────── share link + snapshot ───────── */
let hashTimer = 0, booting = true;
function saveHash() {
  if (booting) return;
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const ch = CHIPS.map((c) => (S.chips[c.id] ? 1 : 0)).join("");
    const c = camera.position, tg = controls.target, r1 = (v) => Math.round(v * 10) / 10;
    const h = `s=${S.stage}&x=${S.xray}&c=${S.cut ?? ""}&k=${ch}&t=${S.tier}&cam=${[c.x, c.y, c.z, tg.x, tg.y, tg.z].map(r1).join(",")}${S.dark ? "&d=1" : ""}`;
    try { history.replaceState(null, "", `#${h}`); } catch { /* sandboxed viewer */ }
  }, 350);
}
function loadHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has("s")) return false;
  const st = Math.max(0, Math.min(9, +p.get("s") || 0));
  applyStage(st);
  const k = p.get("k"); if (k && k.length === CHIPS.length) { CHIPS.forEach((c, i) => (S.chips[c.id] = k[i] === "1")); renderChips(); setVisible(); }
  S.xray = Math.max(0, Math.min(100, +p.get("x") || 0)); $("#xray").value = S.xray; applyXray();
  const cut = p.get("c"); S.cut = cut === "" || cut == null ? null : Math.max(0, Math.min(40, +cut)); applyCut();
  const t = +p.get("t"); if (t >= 0 && t <= 2) { S.tier = t; $$("#tierSeg button").forEach((x) => x.setAttribute("aria-pressed", String(+x.dataset.tier === t))); }
  if (p.get("d") === "1") $("#skyBtn").click();
  const cam = (p.get("cam") || "").split(",").map(Number);
  if (cam.length === 6 && cam.every(Number.isFinite)) { camera.position.set(cam[0], cam[1], cam[2]); controls.target.set(cam[3], cam[4], cam[5]); controls.update(); }
  return true;
}
/* visual QC: every image is checked before it is delivered; a failing frame is rejected with the reasons */
const qcRay = new THREE.Raycaster(); qcRay.camera = camera;
function visualQC() {
  render();
  const issues = [], c = document.createElement("canvas"); c.width = 96; c.height = 60;
  const g = c.getContext("2d"); g.drawImage(renderer.domElement, 0, 0, 96, 60);
  const d = g.getImageData(0, 0, 96, 60).data; let sum = 0, sq = 0, clip = 0, dark = 0; const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) { const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; sum += l; sq += l * l; if (l > 0.985) clip++; if (l < 0.02) dark++; }
  const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
  if (sd < 0.035) issues.push("Frame is nearly uniform (camera may be facing a wall or inside geometry)");
  if (mean < 0.05 && !(skyAlt < -4)) issues.push("Frame is underexposed");
  if (mean > 0.93 || clip / n > 0.35) issues.push("Frame is overexposed (blown highlights)");
  if (dark / n > 0.5 && !(skyAlt < -4)) issues.push("More than half the frame is black");
  // camera clearance: a real photographer never stands inside a wall
  if (H) {
    const objs = H.picks.filter((o) => { if (!o.isMesh) return false; for (let x = o; x; x = x.parent) if (!x.visible) return false; return o.material && !(o.material.opacity < 0.5); });
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
    qcRay.set(camera.position, fwd); qcRay.near = 0; qcRay.far = 50;
    const h0 = qcRay.intersectObjects(objs, false)[0];
    if (h0 && h0.distance < 0.6) issues.push(`Camera is ${h0.distance.toFixed(2)}' from a surface straight ahead (near-plane clipping)`);
    let close = 0;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; qcRay.set(camera.position, new THREE.Vector3(Math.cos(a), 0, Math.sin(a))); qcRay.far = 0.35; if (qcRay.intersectObjects(objs, false).length) close++; }
    if (close >= 3) issues.push("Camera is inside or against geometry");
  }
  if (S.xray > 0 || S.cut != null || hl) issues.push("X-ray, cut or highlight is on: not a photographic view (allowed for construction images)");
  return { pass: !issues.filter((t) => !/allowed/.test(t)).length, issues, mean: +mean.toFixed(3), sd: +sd.toFixed(3) };
}
function snapshot() {
  const q = visualQC();
  if (!q.pass) { toast(`Snapshot rejected by visual QC: ${q.issues[0]}`); return q; }
  render();
  const url = renderer.domElement.toDataURL("image/png");
  const a = document.createElement("a"); a.href = url; a.download = `furney-${STAGES[S.stage].name.toLowerCase().replace(/[^a-z]+/g, "-")}.png`;
  document.body.appendChild(a); a.click(); a.remove();
  toast(q.issues.length ? `Saved · note: ${q.issues[0]}` : "Saved · passed visual QC");
  return q;
}
function toast(msg) {
  let t = $("#toast"); if (!t) { t = document.createElement("div"); t.id = "toast"; t.style.cssText = "position:fixed;left:50%;bottom:80px;transform:translateX(-50%);z-index:70;pointer-events:none;background:rgba(8,11,20,.95);border:1px solid rgba(25,195,230,.5);color:#E9EDF7;padding:8px 14px;border-radius:12px;font-size:13px;transition:opacity .3s"; document.body.appendChild(t); }
  t.textContent = msg; t.style.opacity = "1"; clearTimeout(t._h); t._h = setTimeout(() => (t.style.opacity = "0"), 2200);
}

/* ───────── measure + sun study (optional modules) ───────── */
let measure = null, sunCtl = null;
async function loadTools() {
  try {
    const mod = await import("./measure.js?v=32");
    const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
    measure = mod.createMeasure({
      camera, domElement: canvas, overlay: $("#measureLayer"),
      getTargets: () => H.picks.filter(shown).filter((o) => o !== H.G.site.userData.terrain || true),
      filterHit: (h) => (S.cut == null || h.point.y <= S.cut + 0.01) && !(h.object.material && h.object.material.opacity < 0.2),
      requestRender: () => { needsRender = true; },
    });
    scene.add(measure.group);
    const b = $("#measureBtn"); b.disabled = false;
    b.addEventListener("click", () => {
      const on = !measure.isEnabled(); measure.setEnabled(on); b.setAttribute("aria-pressed", String(on));
      controls.autoRotate = false; stopPlay();
      if (on) toast("Measure: click two points · Esc cancels"); else measure.clear();
      needsRender = true;
    });
  } catch (e) { console.warn("measure tool unavailable", e.message); }
  try {
    const mod = await import("./sun.js?v=32");
    sunCtl = mod.createSun({ light: sun, hemi, center: [-25, 0, 0], radius: 320, requestRender: () => { needsRender = true; } });
    $("#sunTools").hidden = false;
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const upd = () => {
      const month = +$("#sunMonth").value, hour = +$("#sunHour").value;
      sunCtl.set({ month, hour }); const g = sunCtl.get(); if (xp) xp.applyWeather(); skyFor(g.altitudeDeg);
      $("#sunMonthOut").textContent = MON[month - 1]; $("#sunOut").textContent = g.label.replace(/^\w+ \d+ · /, "");
      needsRender = true;
    };
    $("#sunMonth").addEventListener("input", upd); $("#sunHour").addEventListener("input", upd);
    upd();
  } catch (e) { console.warn("sun study unavailable", e.message); }
}

$("#playBtn").addEventListener("click", () => (play ? stopPlay() : startPlay()));
$("#liftBtn").addEventListener("click", () => { liftTarget = liftTarget ? 0 : 26; $("#liftBtn").setAttribute("aria-pressed", String(!!liftTarget)); setVisible(); needsRender = true; });
$("#shotBtn").addEventListener("click", snapshot);
// Inside a sandboxed viewer (e.g. a claude.ai page) downloads and URL sharing are blocked: hide those buttons there.
const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
if (framed) for (const id of ["#shotBtn", "#shareBtn", "#csvBtn"]) { const b = $(id); if (b) b.hidden = true; }
$("#shareBtn").addEventListener("click", async () => {
  for (let i = 0; i < 40 && tween; i++) await new Promise((r) => setTimeout(r, 50));
  booting = false; saveHash(); await new Promise((r) => setTimeout(r, 400));
  try { await navigator.clipboard.writeText(location.href); toast("View link copied"); } catch { toast("Link is in the address bar"); }
});
canvas.addEventListener("pointerdown", () => stopPlay());
window.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (hl) { clearHighlight(true); badge(); } } });

/* ───────── before / after: left of the divider is the approved design, right is the option being previewed ───────── */
const cmp = { on: false, x: 0.5 };
function setCompare(on) {
  const st = window.__twin && window.__twin.studio;
  if (on && !(st && st.changed())) { toast("Preview a material change first, then compare it with the approved design"); return; }
  cmp.on = on; $("#cmpBar").hidden = !on; needsRender = true;
  if (on) toast("Drag the divider · left: approved · right: option");
}
{
  const bar = document.createElement("div"); bar.id = "cmpBar"; bar.className = "cmp-bar"; bar.hidden = true;
  bar.innerHTML = '<span class="cmp-l">Approved</span><span class="cmp-r">Option</span><button type="button" class="cmp-h" aria-label="Drag to compare"></button><button type="button" class="chip sm cmp-x">Close compare</button>';
  $("#stageView").appendChild(bar);
  let drag = false;
  const move = (e) => { if (!drag) return; const r = $("#stageView").getBoundingClientRect(); cmp.x = Math.max(0.05, Math.min(0.95, (e.clientX - r.left) / r.width)); bar.style.setProperty("--x", cmp.x); needsRender = true; };
  bar.querySelector(".cmp-h").addEventListener("pointerdown", (e) => { drag = true; e.preventDefault(); e.stopPropagation(); });
  addEventListener("pointermove", move); addEventListener("pointerup", () => (drag = false));
  bar.querySelector(".cmp-x").addEventListener("click", () => setCompare(false));
  bar.style.setProperty("--x", 0.5);
}
function renderCompare() {
  const st = window.__twin.studio, w = canvas.clientWidth, h = canvas.clientHeight, xs = Math.round(w * cmp.x);
  renderer.setScissorTest(true);
  renderer.setScissor(0, 0, xs, h); renderer.setViewport(0, 0, w, h);
  st.withApproved(() => renderer.render(scene, camera));
  renderer.autoClear = false; renderer.setScissor(xs, 0, w - xs, h);
  renderer.render(scene, camera);
  renderer.autoClear = true; renderer.setScissorTest(false);
}

/* ───────── render: true X-ray puts the systems on top of the ghosted building ───────── */
function render() {
  const sysOn = H && S.xray >= 40 && !hl && SYS_GROUPS.some((g) => H.G[g].visible);
  bakeSky(sun.position);
  if (cmp.on && window.__twin.studio) { renderCompare(); return; }
  if (!sysOn) { renderer.autoClear = true; if (AO_OK && QUAL !== "design" && S.xray < 15) composer.render(); else renderer.render(scene, camera); return; }
  const vis = SYS_GROUPS.map((g) => H.G[g].visible);
  SYS_GROUPS.forEach((g) => (H.G[g].visible = false));
  renderer.autoClear = true; renderer.render(scene, camera); // pass 1: ghosted building + site
  const others = Object.entries(H.G).filter(([k]) => !SYS_GROUPS.includes(k)).map(([, g]) => [g, g.visible]);
  others.forEach(([g]) => (g.visible = false));
  SYS_GROUPS.forEach((g, i) => (H.G[g].visible = vis[i]));
  const bg = scene.background, mg = measure ? measure.group.visible : false;
  scene.background = null; if (measure) measure.group.visible = false;
  renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
  renderer.clearDepth(); renderer.render(scene, camera); // pass 2: systems, depth-tested only against each other
  renderer.shadowMap.autoUpdate = true; renderer.autoClear = true;
  scene.background = bg; if (measure) measure.group.visible = mg;
  others.forEach(([g, v]) => (g.visible = v));
}

/* ───────── X-ray quick bar ───────── */
const XR = {
  all: { chips: ["framing", "electrical", "plumbing", "hvac"], x: 88 },
  plumbing: { chips: ["plumbing"], x: 92 },
  electrical: { chips: ["electrical"], x: 92 },
  framing: { chips: ["framing"], x: 90 },
  hvac: { chips: ["hvac"], x: 92 },
};
const XR_CAM = { pos: [96, 108, 132], tgt: [-6, 7, 3] };
let xrMode = "off";
function xrPreset(id) {
  stopPlay(); if (hl) clearHighlight(false);
  xrMode = id;
  if (id === "off") {
    S.xray = 0; $("#xray").value = 0;
    applyStage(S.stage); applyXray();
  } else {
    const p = XR[id];
    for (const k of SYSTEM_IDS) S.chips[k] = p.chips.includes(k);
    for (const k of ["exterior", "roof", "openings", "interior"]) S.chips[k] = true; // ghosted context
    S.xray = p.x; $("#xray").value = p.x;
    renderChips(); setVisible(); applyXray(); badge();
    const d = camera.position.distanceTo(controls.target);
    if (S.cut == null && (d > 260 || d < 40)) flyTo(XR_CAM.pos, XR_CAM.tgt, 1100);
  }
  syncXrBar(); needsRender = true; saveHash();
  if (mobile) closePanels();
}
function syncXrBar() {
  const sys = SYSTEM_IDS.filter((k) => S.chips[k] && k !== "foundation" && k !== "insulation");
  let m = "off";
  if (S.xray >= 40) m = Object.keys(XR).find((k) => XR[k].chips.length === sys.length && XR[k].chips.every((c) => sys.includes(c))) || (sys.length ? "custom" : "off");
  xrMode = m;
  $$("[data-xr]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.xr === m)));
}
$$("[data-xr]").forEach((b) => b.addEventListener("click", () => xrPreset(b.dataset.xr)));

/* floor filter: Both · 1st (cut just under the 2nd floor) · 2nd (hide everything below it) */
let floorMode = "all";
function setFloor(f) {
  floorMode = f;
  if (f === "1") { lowPlane.constant = 1e5; S.cut = 9.0; applyCut(); }
  else if (f === "2") { S.cut = null; applyCut(); lowPlane.constant = -11.2; }
  else { lowPlane.constant = 1e5; S.cut = null; applyCut(); }
  for (const m of H.G.interior.userData.vaults || []) m.visible = f === "all" && !liftTarget;
  $$("[data-fl]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.fl === f)));
  needsRender = true; badge();
}
$$("[data-fl]").forEach((b) => b.addEventListener("click", () => { if (H) setFloor(b.dataset.fl); }));

/* ───────── resize & loop ───────── */
function resize() {
  const el = $("#stageView"), w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
  if (H) for (const m of H.G.electrical.userData.lineMats || []) m.resolution.set(w, h);
  needsRender = true;
}
new ResizeObserver(resize).observe($("#stageView"));
let frames = 0, lastNow = 0, tourLast = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const tdt = Math.max(0, Math.min(0.1, (now - (tourLast || now)) / 1000)); tourLast = now;
  lastNow = now;
  if (tween) tween(now);
  tickPlay(now); tickLift();
  let touring = false;
  if (tour && tour.on && tour.timeScale > 1) { const d = tdt || 0.016; for (let k = 0; k < tour.timeScale; k++) { touring = tour.tick(d) || touring; tickWalk((walk.last || now) + d * 1000); } walk.last = now; }
  else { if (tour && tour.on) touring = tour.tick(tdt); tickWalk(now); }
  const flying = (xp ? xp.tick(Math.min(0.5, (now - (xp._t || now)) / 1000)) : false) || touring; if (xp) xp._t = now;
  if (flying) needsRender = true;
  if (xp && xp.tickRain(Math.min(0.1, (now - (xp._r || now)) / 1000))) needsRender = true; if (xp) xp._r = now;
  const moved = walk.on || flying ? false : controls.update();
  if (moved || needsRender || controls.autoRotate) {
    render(); needsRender = false; frames++;
    updateLabels();
    if (measure) measure.update();
  }
}


/* ───────── moments: experience living in the house (eye-level poses and one guided walk) ───────── */
// poses are plan x, y, level, yaw (0 faces the rear / pool, π/2 faces east), eye height above the floor
const MOMENTS = [
  { id: "island", label: "Kitchen island → great room", pose: [3.4, 8.8, 1, Math.PI / 2, -0.06, 5.6] },
  { id: "foyer", label: "Arriving in the foyer", pose: [19.6, 36.5, 1, 0, -0.02, 5.6] },
  { id: "bedroom", label: "Waking up · primary bedroom", pose: [44.5, 5.5, 1, 0, -0.04, 3.4] },
  { id: "porch", label: "Seated on the back porch", pose: [20.5, -12.5, 1, 0, -0.08, 3.9] },
  { id: "window", label: "Bedroom #3 window (2nd floor)", pose: [-29.5, -17.5, 2, 0, -0.1, 5.6] },
  // route checked against every wall and door on the plan (garage door D02 → motor court → mud-room door D04 → kitchen)
  { id: "garage", label: "Walk: garage → kitchen", tour: [[-120, 25.7], [-112, 25.5], [-80, 25.4], [-50.5, 25.4], [-40, 24.06], [-36.5, 23.2], [-20, 23], [-8, 23], [-7, 20], [-6.8, 14.6], [-1, 14.6], [3.4, 13.2], [3.4, 9.2]], endYaw: Math.PI / 2, dur: 26 },
];
function setPose([x, y, lvl, yaw, pitch, eye]) {
  if (nav) nav.noteTeleport(true);
  walk.lvl = lvl; walk.eye = eye || 5.6; walk.tour = null;
  const f = walkFloor(x, y, lvl, lvl === 2 ? H.FFL2 : 0); walk.fz = walk.z = f ? f.z : lvl === 2 ? H.FFL2 : 0;
  camera.position.set(x, 0, y); walk.yaw = yaw; walk.pitch = pitch;
  $$("[data-wl]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.wl === lvl)));
  setFloor("all"); // a walk-through is the whole house: no cutaway, so the stair and the floor below stay real
  walk.where = ""; walkApply();
}
function playMoment(id) {
  const m = MOMENTS.find((q) => q.id === id); if (!m || !H) return;
  if (tour && tour.on) tour.exit(true);
  if (xp && xp.drone.on) xp.stopDrone();
  if (!walk.on) walkStart();
  if (m.pose) { setPose(m.pose); toast(m.label); return; }
  const pts = m.tour.map(([x, y]) => new THREE.Vector3(x, 0, y));
  setPose([m.tour[0][0], m.tour[0][1], 1, Math.PI / 2, -0.03, 5.6]);
  walk.tour = { curve: new THREE.CatmullRomCurve3(pts, false, "centripetal"), t: 0, dur: m.dur, endYaw: m.endYaw, last: 0 };
  toast(`${m.label} · drag to look around, any move key takes over`);
}
function tickTour(now) {
  const T = walk.tour; if (!T) return false;
  const dt = Math.min(0.5, (now - (T.last || now)) / 1000); T.last = now; T.t += dt;
  const k = Math.min(1, T.t / T.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  const p = T.curve.getPointAt(e), q = T.curve.getPointAt(Math.min(1, e + 0.02));
  camera.position.x = p.x; camera.position.z = p.z;
  let yaw = k > 0.96 ? T.endYaw : Math.atan2(q.x - p.x, -(q.z - p.z));
  let d = yaw - walk.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  walk.yaw += d * Math.min(1, dt * 3); walk.bob += 0.06;
  if (k >= 1) walk.tour = null;
  walkApply(); return true;
}

/* ───────── walk-through (first person, wall collision, doors passable) ───────── */
const walk = { on: false, sx: 0, sy: 0, yaw: 0, pitch: 0, lvl: 1, keys: new Set(), pad: null, last: 0, saved: null, vx: 0, vz: 0, bob: 0, z: 0, fz: 0, where: "" };
// stair (sheets 3/4, built by interior.js buildStair): 4'-2" wide x -29.4..-25.2; risers 1-2 enter from the east
// (riser 1 at x -23.6) onto a landing y 17.1..21.4, then a straight run north from riser 3 (y 17.1) to riser 20 (y 2.8).
// The walk rides that geometry (it used to ride a straight ramp 0.6'-1.5' west of the real treads, floating above them).
const STAIR = { x0: -29.4, x1: -25.2, yL0: 17.1, yL1: 21.4, yTop: 2.8, xBot: -23.6, n: 20 };
STAIR.run = (STAIR.yL0 - STAIR.yTop) / (STAIR.n - 3); STAIR.runB = (STAIR.xBot - STAIR.x1) / 2; STAIR.yB0 = Math.max(STAIR.yL0 + 0.6, STAIR.yL1 - 3.2);
function stairZ(x, y) {
  const S_ = STAIR, rise = H.FFL2 / S_.n, zl = 2 * rise;
  if (x >= S_.x0 - 0.05 && x <= S_.x1 + 0.05 && y >= S_.yTop && y <= S_.yL1) return y >= S_.yL0 ? zl : Math.min(S_.n * rise, zl + ((S_.yL0 - y) / S_.run + 0.5) * rise);
  if (x > S_.x1 && x <= S_.xBot + 0.4 && y >= S_.yB0 && y <= S_.yL1) return Math.max(0, Math.min(zl, ((S_.xBot - x) / S_.runB + 0.5) * rise)); // the two bottom treads
  return null;
}
// L2 floor cut-out (house.js HOLES) beside the stairwell: the open-to-below over the stair hall, kept 0.5' back from its guard
// (the stairwell itself is all stair, above)
const L2HOLES = [[-25.2, 4.2, -19.2, 21.4]];
const STEP = 1.4; // the most the walker steps up or down in one stride (a 15" landing edge is fine, a terrace wall is not)
let surfMemo = new Map(), surfRay = null;
// first walkable surface below a point (patios, pool deck, terrace steps, lawn, balcony), 0.5' cells, memoised; pool and
// spa water read as no floor; trees and shrubs are looked through
let surfHook = null; // nav.js swaps in a pre-rendered heightmap while it builds its grid (one render instead of ~200k raycasts)
function surfaceAt(x, y, z0) {
  if (surfHook) { const v = surfHook(x, y, z0); if (v !== undefined) return v; }
  const key = Math.round(x * 2) + "," + Math.round(y * 2) + "," + Math.round(z0);
  if (surfMemo.has(key)) return surfMemo.get(key);
  if (!surfRay) surfRay = new THREE.Raycaster();
  const skip = new Set([H.M.leaf, H.M.trunk].filter(Boolean)), shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  const cast = (px, py) => {
    surfRay.set(new THREE.Vector3(px, z0, py), new THREE.Vector3(0, -1, 0)); surfRay.far = 40;
    for (const h of surfRay.intersectObjects([H.G.site, H.G.landscape, H.G.exterior, H.G.foundation, H.G.interior], true)) {
      const m = h.object.material; if (skip.has(m) || !shown(h.object) || (m && m.transparent && m.opacity < 0.2)) continue;
      return m === H.M.water || /\bwater\b/i.test(h.object.userData.info || "") ? NaN : h.point.y;
    }
    return null;
  };
  let z = cast(x, y);
  // a ray that slips through the seam between two paving pieces finds the ground far below: look a hair to each side
  if (z != null && z < z0 - 6) for (const [ox, oy] of [[0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]]) { const q = cast(x + ox, y + oy); if (q != null && !Number.isNaN(q) && q > z) z = q; }
  if (surfMemo.size > 20000) surfMemo = new Map();
  surfMemo.set(key, z); return z;
}
const inL2Hole = (x, y, m = 0.5) => L2HOLES.some(([x0, y0, x1, y1]) => x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m);
// the floor the walker would stand on at (x, y) coming from level lvl at height cur: { z, lvl, stair } or null (no floor /
// water). On the first floor with full headroom under the high end of the run (the under-stair closet), the slab is the floor.
function walkFloor(x, y, lvl, cur = walk.fz ?? walk.z) {
  const sz = stairZ(x, y);
  if (sz != null && !(lvl === 1 && cur < 1 && sz > 7.5)) return { z: sz, lvl: sz > H.FFL2 / 2 ? 2 : 1, stair: true };
  if (lvl === 2) {
    if (inL2Hole(x, y)) return null;
    const r = H.roomAt(x, y, 2), dk = H.model.l2deck || [];
    for (const d of dk.slice().sort((a, b) => b.z - a.z)) if (d.polys.some((pp) => inPoly(x, y, pp.ext) && !(pp.holes || []).some((hh) => inPoly(x, y, hh)))) return { z: d.z, lvl: 2 };
    if (!r) return null; // off the second floor (over a roof or the yard)
    const z = surfaceAt(x, y, H.FFL2 + 3); return z == null || Number.isNaN(z) || Math.abs(z - H.FFL2) > 3 ? { z: H.ffl2At(x, y), lvl: 2 } : { z, lvl: 2 };
  }
  if (H.roomAt(x, y, 1)) return { z: 0, lvl: 1 };
  const z = surfaceAt(x, y, cur + STEP + 0.2);
  if (Number.isNaN(z)) return null;
  return { z: z == null ? cur : z, lvl: 1 };
}
const PASS = new Set(["door", "cased", "open", "pocket", "pivot2", "hidden"]);
// storefronts: the swing door bay (doorBay), the centred pair (SF09 doorPair), or the whole multi-slide opens for the walk
let sfPass = null;
function storefrontPasses() { // the openings the walk passes through (cached)
  if (sfPass) return sfPass;
  sfPass = H.model.openings.slice(); // every opening, plus the storefront door spans as walk-through doors
  for (const o of H.model.openings) {
    if (o.kind !== "storefront" || !o.u) continue;
    const panes = Math.max(1, o.panes || 1), bw = o.bays && o.bays.length === panes ? o.bays : null, bs = bw ? bw.reduce((a, b) => a + b, 0) : 1;
    const edgeT = (k) => { if (!bw) return -o.w / 2 + (k / panes) * o.w; let a = 0; for (let j = 0; j < k; j++) a += bw[j]; return -o.w / 2 + (a / bs) * o.w; };
    const [ta, tb] = o.doorPair != null ? [edgeT(o.doorPair), edgeT(o.doorPair + 2)] : o.doorBay != null ? [edgeT(o.doorBay), edgeT(o.doorBay + 1)] : [-o.w / 2, o.w / 2];
    const tc = (ta + tb) / 2; sfPass.push({ lvl: o.lvl, kind: "door", u: o.u, c: [o.c[0] + o.u[0] * tc, o.c[1] + o.u[1] * tc], w: tb - ta });
  }
  return sfPass;
}
// standing in a doorway's throat (between its jambs, within a stride of its wall line) the walls it opens through don't block:
// its own wall line (with any glass beside it) and walls meeting the jambs at right angles; a parallel wall behind it still does
const inThroat = (o, x, y) => { const dx = x - o.c[0], dy = y - o.c[1]; return Math.abs(dx * o.u[0] + dy * o.u[1]) < o.w / 2 - 0.4 && Math.abs(-dx * o.u[1] + dy * o.u[0]) < 1.3; };
const opensThrough = (o, r) => Math.abs(r[2] * o.u[0] + r[3] * o.u[1]) < 0.3 || Math.abs(-(o.c[0] - r[0]) * r[3] + (o.c[1] - r[1]) * r[2]) < 0.35;
let barCache = null;
// everything the walker can't pass: wall pieces and glass (some windows sit in a gap between two wall pieces), per level
function barriers(lvl) {
  if (!barCache) barCache = new Map();
  if (!barCache.has(lvl)) barCache.set(lvl, H.model.walls.filter((w) => w.lvl === lvl || (lvl === 1 && w.lvl === 0)).map((w) => w.r)
    .concat(H.model.openings.filter((o) => o.lvl === lvl && o.u && (o.kind === "window" || o.kind === "storefront")).map((o) => [o.c[0], o.c[1], o.u[0], o.u[1], o.w + 0.2, o.t || 0.5])));
  return barCache.get(lvl);
}
const passCache = new Map(); // the openings are fixed: filter them once per level (wallBlocked runs every walk sub-step)
const passes = (lvl) => { if (!passCache.has(lvl)) passCache.set(lvl, storefrontPasses().filter((o) => o.lvl === lvl && PASS.has(o.kind) && o.u)); return passCache.get(lvl); };
function wallBlocked(x, y, lvl) {
  const th = passes(lvl).filter((o) => inThroat(o, x, y));
  for (const r of barriers(lvl)) {
    const [ax, ay, ux, uy, L, t] = r;
    const al = (x - ax) * ux + (y - ay) * uy, pe = Math.abs(-(x - ax) * uy + (y - ay) * ux);
    if (Math.abs(al) > L / 2 + 0.8 || pe > t / 2 + 0.8) continue;
    if (!th.some((o) => opensThrough(o, r))) return true;
  }
  return false;
}
// does the step a → b cross a wall or glass (outside a doorway)? used to walk out of a bad spot without passing through walls
function crossesWall(ax0, ay0, bx, by, lvl) {
  const ops = passes(lvl);
  for (const r of barriers(lvl)) {
    const [cx, cy, ux, uy, L] = r, pa = -(ax0 - cx) * uy + (ay0 - cy) * ux, pb = -(bx - cx) * uy + (by - cy) * ux;
    if (pa * pb > 0) continue;
    const k = pa / (pa - pb || 1), mx = ax0 + (bx - ax0) * k, my = ay0 + (by - ay0) * k;
    if (Math.abs((mx - cx) * ux + (my - cy) * uy) > L / 2 + 0.1 || ops.some((o) => inThroat(o, mx, my) && opensThrough(o, r))) continue;
    return true;
  }
  return false;
}
// a step is blocked by a wall, by no floor (stairwell, open-to-below, off the balcony, the pool), or by a rise or drop
// bigger than a stair step (the stair's closed side, the guard, a terrace wall)
function walkBlocked(x, y) {
  const f = walkFloor(x, y, walk.lvl), cx = camera.position.x, cy = camera.position.z;
  // never stuck: from a bad spot (teleported against a wall, onto an island) any step that crosses no wall and lands on a floor is allowed
  if (!spotOK(cx, cy)) return !f || crossesWall(cx, cy, x, y, f.lvl);
  if (!f || Math.abs(f.z - (walk.fz ?? walk.z)) > STEP) return true;
  return wallBlocked(x, y, f.lvl) || furnBlocked(x, y, f.lvl);
}
function spotOK(x, y, lvl = walk.lvl, cur) { const f = walkFloor(x, y, lvl, cur); return !!f && !wallBlocked(x, y, f.lvl) && !furnBlocked(x, y, f.lvl); }
// kitchen island, cabinets, vanities, tubs, toilets block the walker (footprints from the model, nav.js); door approaches stay clear
let furnFP = null;
function furnBlocked(x, y, lvl) { if (!furnFP) furnFP = footprints(H, passes); return furnFP.hit(x, y, lvl); }
// nearest spot to (x, y) on level lvl the walker can stand on (a room's centre can be open air, a wall, an island)
function walkPlace(x, y, lvl) {
  const cur = lvl === 2 ? H.FFL2 : 0;
  for (let r = 0; r <= 8; r += 0.5) for (let k = 0, n = r ? Math.round(r * 8) : 1; k < n; k++) {
    const a = (k / n) * Math.PI * 2, qx = x + Math.cos(a) * r, qy = y + Math.sin(a) * r;
    if (spotOK(qx, qy, lvl, cur) && H.roomAt(qx, qy, lvl)) return [qx, qy];
  }
  return [x, y];
}
function walkEye() { return walk.z + (walk.eye || 5.6) + Math.sin(walk.bob) * 0.035; }
function walkApply() {
  camera.position.y = walkEye();
  const d = new THREE.Vector3(Math.sin(walk.yaw) * Math.cos(walk.pitch), Math.sin(walk.pitch), -Math.cos(walk.yaw) * Math.cos(walk.pitch));
  camera.lookAt(camera.position.clone().add(d)); needsRender = true;
}
function walkTo(lvl) {
  if (nav) nav.noteTeleport(false);
  walk.lvl = lvl; walk.eye = 5.6; walk.tour = null;
  let c;
  if (lvl === 2) { c = [-27.3, 0.6]; walk.yaw = Math.PI; walk.pitch = -0.22; } // top of the stair, looking down the run (the landing hall's centre is open air over the stair hall)
  else {
    const r = H.model.rooms.find((q) => q.lvl === lvl && /Foyer/i.test(q.name)) || H.model.rooms.find((q) => q.lvl === lvl && q.name);
    const xs = r.poly.map((p) => p[0]), ys = r.poly.map((p) => p[1]); c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    if (!inPoly(c[0], c[1], r.poly)) c = r.poly.reduce((a, p) => [a[0] + p[0] / r.poly.length, a[1] + p[1] / r.poly.length], [0, 0]);
  }
  const f = walkFloor(c[0], c[1], lvl, lvl === 2 ? H.FFL2 : 0); walk.fz = walk.z = f ? f.z : lvl === 2 ? H.FFL2 : 0;
  camera.position.set(c[0], walkEye(), c[1]);
  $$("[data-wl]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.wl === lvl)));
  setFloor("all"); // a walk-through is the whole house: no cutaway, so the stair and the floor below stay real
  walk.where = ""; walkApply();
}
function walkStart(quiet) {
  if (!H || walk.on) return;
  walk.tour = null; walk.eye = 5.6;
  walk.saved = { pos: camera.position.clone(), tgt: controls.target.clone(), fov: camera.fov, near: camera.near, stage: S.stage, exp: renderer.toneMappingExposure };
  if (xp && xp.drone.on) xp.stopDrone();
  walk.on = true; tween = null; controls.enabled = false; controls.autoRotate = false;
  if (S.stage !== 9) applyStage(9);
  if (xrMode !== "off") xrPreset("off");
  camera.fov = 62; camera.near = 0.15; camera.updateProjectionMatrix();
  walk.yaw = 0; walk.pitch = -0.04; // face up the sheet, from the foyer toward the great room
  document.body.classList.add("walking"); $("#walkHud").hidden = false; requestAnimationFrame(() => document.documentElement.style.setProperty("--walkhud", $("#walkHud").offsetHeight + "px")); $("#walkBtn").setAttribute("aria-pressed", "true"); // the stick sits above the walk bar on phones
  walkTo(1); if (nav) nav.onStart(); if (!quiet) toast(mobile ? "Walk mode · drag to look, use the stick to move, tap a door to open it" : "Walk mode · drag to look, W A S D or the stick to move, click a door to open it");
}
function walkStop() {
  if (!walk.on) return;
  walk.on = false; walk.keys.clear(); walk.sx = walk.sy = 0; controls.enabled = true; if (nav) nav.onStop();
  const v = walk.saved; renderer.toneMappingExposure = v.exp; walk.where = ""; camera.fov = v.fov; camera.near = v.near; camera.updateProjectionMatrix();
  camera.position.copy(v.pos); controls.target.copy(v.tgt); controls.update(); setFloor("all");
  document.body.classList.remove("walking"); $("#walkHud").hidden = true; $("#walkBtn").setAttribute("aria-pressed", "false"); needsRender = true;
}
function tickWalk(now) {
  const dt = Math.max(0, Math.min(0.1, (now - (walk.last || now)) / 1000)); walk.last = now; // never negative: a rAF timestamp can trail a performance.now() taken earlier in the frame
  // doors in the walk-through open as you come up to them and close behind you (H.doors from the realism pass)
  if (H && H.doors) {
    const cx = camera.position.x, cz = camera.position.z, lvl = walk.on ? walk.lvl : 0; let moving = false;
    for (const d of H.doors) {
      const dist = Math.hypot(d.c[0] - cx, d.c[1] - cz), near = walk.on && d.lvl === lvl && dist < 6;
      if (d._pin != null && (!walk.on || dist > 14)) d._pin = null; // a tapped door goes back to automatic once you leave it
      const goal = d._pin != null ? d._pin : near ? 1 : 0, t = d._t || 0;
      if (Math.abs(goal - t) > 1e-3) { d._t = t + Math.sign(goal - t) * Math.min(Math.abs(goal - t), dt * 1.6); d.set(d._t); moving = true; }
    }
    if (moving) needsRender = true;
  }
  if (!walk.on) return;
  const gp = nav ? nav.input(dt) : null; // gamepad: left stick moves, right stick looks
  if (gp && (gp.dyaw || gp.dpitch)) { walk.yaw += gp.dyaw; walk.pitch = Math.max(-1.2, Math.min(1.2, walk.pitch + gp.dpitch)); nav.noteLook(); walkApply(); }
  if (!walk.on) return; // Start on the pad exits
  const k = walk.keys, f = Math.max(-1, Math.min(1, (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) - walk.sy - (gp ? gp.sy : 0)));
  const sd = Math.max(-1, Math.min(1, (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0) + walk.sx + (gp ? gp.sx : 0))); // the analog stick adds a proportional push
  const turn = (k.has("ArrowRight") ? 1 : 0) - (k.has("ArrowLeft") ? 1 : 0);
  const manual = !!(f || sd || turn);
  if (manual && tour && tour.playing) tour.takeover(); // a move key, the stick or a pad pauses the guided tour (looking around does not)
  if (manual && nav) nav.cancel(); // any manual input takes over from an auto-walk at once
  if (walk.tour && (f || sd || turn)) walk.tour = null;
  if ((f || sd) && walk.eye !== 5.6) walk.eye = 5.6;
  if (walk.tour) { tickTour(now); }
  if (turn) { walk.yaw += turn * 1.6 * dt; walkApply(); }
  // camera stabilization: ease velocity toward the input instead of jumping
  const spd = k.has("ShiftLeft") || k.has("ShiftRight") ? 19.5 : 10.8; // brisk walk (1.5x); Shift jogs
  const fx = Math.sin(walk.yaw), fz = -Math.cos(walk.yaw);
  let tx = (fx * f - fz * sd) * spd, tz = (fz * f + fx * sd) * spd; const a = 1 - Math.exp(-dt * 7);
  const intended = Math.hypot(tx, tz), p0x = camera.position.x, p0z = camera.position.z;
  const av = nav && !manual && !walk.tour ? nav.autoVel(dt) : null; // auto-walk (tap / Rooms / map): a path, eased in and out
  if (av) { tx = av.tx; tz = av.tz; if (av.yaw != null) { let d = av.yaw - walk.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; walk.yaw += d * Math.min(1, dt * 4); walkApply(); } }
  else if (nav && manual) { const m = nav.magnet(tx, tz); if (m) { tx = m[0]; tz = m[1]; } } // pushing into a wall beside a doorway: steer into it
  walk.vx += (tx - walk.vx) * a; walk.vz += (tz - walk.vz) * a;
  const moving = Math.hypot(walk.vx, walk.vz) > 0.05;
  if (moving) {
    // sub-steps of at most 0.2 ft, so a fast walk on a slow frame can never hop through a wall
    const DX = walk.vx * dt, DZ = walk.vz * dt, n = Math.min(12, Math.max(1, Math.ceil(Math.hypot(DX, DZ) / 0.2)));
    for (let i = 0; i < n; i++) {
      const dx = walk.vx * dt / n, dz = walk.vz * dt / n, x = camera.position.x, y = camera.position.z;
      if (!dx && !dz) break;
      if (!walkBlocked(x + dx, y + dz)) camera.position.set(x + dx, 0, y + dz);
      else if (!walkBlocked(x + dx, y)) { camera.position.set(x + dx, 0, y); walk.vz = 0; }
      else if (!walkBlocked(x, y + dz)) { camera.position.set(x, 0, y + dz); walk.vx = 0; }
      else { walk.vx = 0; walk.vz = 0; break; }
    }
    walk.bob += Math.hypot(DX, DZ) * 2.4;
  } else { walk.vx = 0; walk.vz = 0; }
  // floor under the walker: stair treads, the split-level second floor (13.5' zones), patios and terraces outdoors;
  // past half way up the stair the walk switches floors
  const px = camera.position.x, py = camera.position.z, fl = walkFloor(px, py, walk.lvl);
  if (fl) { walk.fz = fl.z; if (fl.lvl !== walk.lvl) { walk.lvl = fl.lvl; $$("[data-wl]").forEach((bt) => bt.setAttribute("aria-pressed", String(+bt.dataset.wl === fl.lvl))); } }
  const floorZ = walk.fz ?? (walk.lvl === 2 ? H.FFL2 : 0), onStair = !!(fl && fl.stair);
  walk.z += (floorZ - walk.z) * (1 - Math.exp(-dt * (onStair ? 30 : 10))); // the treads are a continuous ramp: follow them closely (no float)
  if (floorMode !== "all") setFloor("all");
  // where am I + automatic exposure (eyes adjust between a bright terrace and an interior room)
  const sp = xp ? xp.spaceAt(px, py, walk.lvl) : null, rm = sp || onStair ? null : H.roomAt(px, py, walk.lvl);
  const indoor = onStair || (sp ? !sp.outdoor : !!rm); // halls, showers and closets are indoors too (they have no named space)
  const where = onStair ? "Stair" : sp ? `${sp.name} · Level ${walk.lvl}` : rm ? `${rm.name || nearName(px, py, walk.lvl) || "Hall"} · Level ${walk.lvl}` : "Outdoors";
  if (where !== walk.where) {
    walk.where = where; $("#walkWhere").textContent = where;
    const rl = sp && xp.lights.rooms.get(sp.key); $("#walkLight").disabled = !rl;
    $("#walkLight").setAttribute("aria-pressed", String(!!(rl && rl.on)));
  }
  const night = sunCtl && sunCtl.get().altitudeDeg < 0;
  const tExp = indoor ? (night ? 1.15 : 1.22) : night ? 1.3 : 0.92;
  if (Math.abs(renderer.toneMappingExposure - tExp) > 0.004) { renderer.toneMappingExposure += (tExp - renderer.toneMappingExposure) * (1 - Math.exp(-dt * 1.6)); needsRender = true; }
  if (moving || onStair || Math.abs(walk.z - floorZ) > 0.01) walkApply();
  if (nav) nav.after(dt, { manual, intended, moved: Math.hypot(camera.position.x - p0x, camera.position.z - p0z) });
}
// an unnamed plan room (a hall, a shower, a closet) takes the name of the named room it opens off, if one is within 4'
function nearName(x, y, lvl) {
  for (const d of [2, 4]) for (let k = 0; k < 8; k++) { const r = H.roomAt(x + Math.cos(k * Math.PI / 4) * d, y + Math.sin(k * Math.PI / 4) * d, lvl); if (r && r.name && r.area < 400) return r.name; }
  return "";
}
{
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => { if (walk.on) { drag = [e.clientX, e.clientY]; canvas.setPointerCapture?.(e.pointerId); } });
  canvas.addEventListener("pointermove", (e) => { if (!walk.on || !drag) return; if (nav) nav.noteLook(); walk.yaw += (e.clientX - drag[0]) * 0.0042; walk.pitch = Math.max(-1.2, Math.min(1.2, walk.pitch - (e.clientY - drag[1]) * 0.0042)); drag = [e.clientX, e.clientY]; walkApply(); });
  addEventListener("pointerup", () => { drag = null; });
  addEventListener("keydown", (e) => { if (!walk.on || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; if (e.code === "Escape") return nav && nav.closeOverlays() ? undefined : walkStop(); walk.keys.add(e.code); if (/Arrow/.test(e.code)) e.preventDefault(); });
  addEventListener("keyup", (e) => walk.keys.delete(e.code));
  addEventListener("blur", () => walk.keys.clear());
  addEventListener("resize", () => { if (walk.on) requestAnimationFrame(() => document.documentElement.style.setProperty("--walkhud", $("#walkHud").offsetHeight + "px")); }); // rotating a phone re-wraps the walk bar: keep the stick above it
  $("#walkBtn").addEventListener("click", () => { if (tour && tour.on) tour.exit(true); walk.on ? walkStop() : walkStart(); });
  $("#walkExit").addEventListener("click", walkStop);
  $$("[data-wl]").forEach((b) => b.addEventListener("click", () => walkTo(+b.dataset.wl)));
  // virtual analog stick: drag the knob any direction; distance from centre sets the speed
  const stick = $("#walkStick"), knob = $("#walkKnob"); let sid = null;
  const stickSet = (e) => {
    const r = stick.getBoundingClientRect(), R = r.width / 2 - 8;
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    const m = Math.min(1, d / R), dead = 0.12, g = m < dead ? 0 : (m - dead) / (1 - dead); // dead zone so a resting thumb doesn't drift
    walk.sx = d ? (dx / d) * g : 0; walk.sy = d ? (dy / d) * g : 0;
  };
  const stickEnd = (e) => { if (e.pointerId !== sid) return; sid = null; walk.sx = walk.sy = 0; knob.style.transform = ""; stick.classList.remove("on"); };
  stick.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); sid = e.pointerId; stick.setPointerCapture?.(e.pointerId); stick.classList.add("on"); stickSet(e); });
  stick.addEventListener("pointermove", (e) => { if (e.pointerId === sid) { e.preventDefault(); stickSet(e); } });
  stick.addEventListener("pointerup", stickEnd); stick.addEventListener("pointercancel", stickEnd); stick.addEventListener("lostpointercapture", stickEnd);
  stick.addEventListener("contextmenu", (e) => e.preventDefault());
  stick.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false }); // iOS: no magnifier, callout or text selection while held
}

/* ───────── construction workspace (15 tabs; replaces the 5-tab Intelligence modal) ───────── */
let ws = null;
async function openWorkspace(tabId) {
  if (!H) return;
  if (!ws) {
    const [mod, intelMod] = await Promise.all([import("./workspace.js?v=32"), import("./intel.js?v=32")]);
    ws = mod.createWorkspace({
      H, priceIt, money, SOURCES, SCHEDULE, cashFlow, intel: intelMod,
      scene, requestRender: () => { needsRender = true; }, clearHighlight: () => { clearHighlight(true); badge(); },
      lineItems: (Q, meta, opt) => priceIt(Q, meta, opt).L,
      getState: () => ({ opt: { ...S.opt }, tier: S.tier }),
      applyOpt: (o, tier) => {
        Object.assign(S.opt, o); S.tier = tier;
        $("#fee").value = S.opt.fee; $("#cont").value = S.opt.cont; $("#esc").value = S.opt.esc;
        $("#optSite").checked = S.opt.site; $("#optPool").checked = S.opt.pool; $("#optSoft").checked = S.opt.soft; $("#optGc").checked = S.opt.gc !== false;
        $$("#tierSeg button").forEach((x) => x.setAttribute("aria-pressed", String(+x.dataset.tier === tier)));
        renderEstimate(); saveHash();
      },
      flyRoom: ([x, y, lvl]) => { if (walk.on) walkStop(); setFloor(lvl === 2 ? "2" : "1"); flyTo([x + 22, (lvl === 2 ? H.FFL2 : 0) + 48, y + 30], [x, lvl === 2 ? H.FFL2 : 0, y]); },
      highlight: (keys, label) => highlight(new Set(keys), label),
      showLayer: (name) => xrPreset(XR[name] ? name : "all"),
    });
    window.__twin.workspace = ws;
  }
  ws.open(tabId);
}
$("#intelBtn").addEventListener("click", () => openWorkspace());

/* ───────── boot ───────── */
async function boot() {
  const res = await fetch("data/model.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`model.json ${res.status}`);
  const model = await res.json();
  await loadSiteData(model); // USGS 3DEP lidar grids for the land beyond the lot (data/lidar*)
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  const t0 = performance.now();
  const built = buildHouse(model);
  H = { ...built, model, FFL2: model.meta.l2ffl };
  H.roomAt = (x, y, lvl) => model.rooms.find((r) => r.lvl === lvl && inPoly(x, y, r.poly));
  for (const m of H.G.roof.userData.finishMeshes) m.userData.finishMat = m.material;
  // the baked sky is bright (it is the real sky radiance): give it a measured share of the light, more on metal and glass,
  // little on matte finishes, so interiors keep their colour instead of washing out to the sky's blue-white
  const REFL = { glass: 1.0, showerGlass: 1.0, mirror: 0.8, chrome: 0.8, frost: 0.25 }; // glass and polished metal reflect the sky
  const reflOf = (m) => { for (const [k, v] of Object.entries(REFL)) if (H.M[k] === m) return v; return null; };
  const envK = (m) => reflOf(m) ?? (m.metalness > 0.3 ? 0.5 : m.transparent ? 0.45 : 0.13);
  for (const m of Object.values(H.M)) if (m.isMeshStandardMaterial) m.envMapIntensity = envK(m);
  scene.add(H.root); // add first, so the traverse below reaches every material built outside H.M (landscape, fixtures)
  scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m && m.isMeshStandardMaterial && !Object.values(H.M).includes(m) && m.userData.envK == null) m.envMapIntensity = envK(m); });
  // indoor metal and mirrors reflect a neutral room, not the blue-white sky (which made faucets white, mirrors glow and stainless go blue)
  const inMetal = new Set();
  for (const g of ["interior", "fixtures", "doors", "electrical"]) H.G[g].traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m && m.isMeshStandardMaterial && !m.transparent && m.metalness >= 0.5) inMetal.add(m); });
  for (const m of inMetal) { m.envMap = roomEnv; m.envMapIntensity = m.roughness < 0.08 ? 0.75 : 0.9; m.userData.envK = m.envMapIntensity; m.needsUpdate = true; }
  // clipping on everything except terrain & trees
  const skip = new Set([H.M.grass, H.M.leaf, H.M.trunk]);
  H.root.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) if (!skip.has(m)) { m.clippingPlanes = [clipPlane, lowPlane]; if (m.isShaderMaterial) m.clipping = true; }
  });
  for (const g of ["electrical", "plumbing", "hvac"]) H.G[g].traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.clippingPlanes = [sysPlane, lowPlane]; });
  H.M.underlay.clippingPlanes = [clipPlane, lowPlane];
  window.__twin = { H, S, scene, camera, controls, renderer, frames: () => frames, buildMs: Math.round(performance.now() - t0), highlight: (k, l) => highlight(new Set(k), l), clearHighlight: () => clearHighlight(true), showRoom: (r) => showRoom(r), lastR: () => lastR, walk, walkStart: () => walkStart(), walkApply: () => walkApply(), walkTo: (l) => walkTo(l), walkStop: () => walkStop(), walkBlocked: (x, y) => walkBlocked(x, y), walkFloor: (x, y, l, c) => walkFloor(x, y, l, c), spotOK: (x, y, l, c) => spotOK(x, y, l, c) };
  nav = createNav({ H, scene, camera, renderer, canvas, walk, mobile, STEP, walkFloor, wallBlocked, furnBlocked, spotOK, walkBlocked, barriers, passes,
    setSurfaceHook: (f) => { surfHook = f; }, setPose, walkApply, walkStop, toast, requestRender: () => { needsRender = true; } });
  tour = createTour({ H, nav, camera, controls, walk, mobile, esc, toast, requestRender: () => { needsRender = true; },
    walkApply, setPose, enterWalk: () => walkStart(true), leaveWalk: walkStop,
    prep: () => { stopPlay(); if (xp && xp.drone.on) xp.stopDrone(); if (hl) { clearHighlight(true); badge(); } if (S.stage !== 9) applyStage(9); if (xrMode !== "off") xrPreset("off"); if (S.cut != null || floorMode !== "all") setFloor("all"); controls.autoRotate = false; $("#info").hidden = true; $("#roomCard").hidden = true; if (nav) nav.closeOverlays(); },
    setTod: (t) => { const b = $(`[data-tod="${t === "day" ? "afternoon" : t}"]`); if (b && sunCtl) b.click(); },
    restore: (v) => { // back to the orbit view the tour started from
      if (walk.on) { walk.saved = { ...walk.saved, ...v, stage: S.stage, exp: walk.saved ? walk.saved.exp : renderer.toneMappingExposure }; walkStop(); }
      camera.position.copy(v.pos); controls.target.copy(v.tgt); camera.fov = v.fov; camera.near = v.near; camera.updateProjectionMatrix(); controls.enabled = true; controls.update(); needsRender = true;
    } });
  Object.assign(window.__twin, { tour, nav, furnBlocked: (x, y, l) => furnBlocked(x, y, l), furnInside: (x, y, l) => { furnBlocked(0, 0, 1); return furnFP.inside(x, y, l); }, wallBlocked: (x, y, l) => wallBlocked(x, y, l), setPose: (p) => setPose(p), playMoment: (id) => playMoment(id), tickWalk: (t) => tickWalk(t) });
  const sf = model.meta.sf;
  $("#stats").innerHTML = [`${sf.living.toLocaleString()} SF living`, `${sf.covered.toLocaleString()} SF under roof`, "5 bed · 6 bath · 2 powder", `${model.meta.windows} windows · ${model.meta.storefronts} storefronts`].map((t, i) => `<span class="pill ${i ? "" : "c"}">${t}</span>`).join("");
  tagMeshes();
  renderViews(); renderRooms(model); wireEstimate();
  renderEstimate();
  applyStage(9); applyXray(); applyCut(); resize();
  camera.position.set(...fitPos(VIEWS[0].pos, VIEWS[0].tgt)); controls.target.set(...VIEWS[0].tgt); controls.update();
  loadHash(); renderEstimate();
  booting = false;
  loadTools().then(loadExperience).catch((e) => console.warn("experience unavailable", e.message));
  $("#intelBtn").disabled = false; $("#walkBtn").disabled = false; $("#tourBtn").disabled = false;
  if (/[#&](pkg|adv)=/.test(location.hash)) openWorkspace(); // QR deep link to an installer package or a recommendation
  $("#loading").classList.add("done");
  requestAnimationFrame(loop);
}
boot().catch((e) => { console.error(e); $("#loading").innerHTML = `<span style="color:#ff4d6a">Could not load the model: ${esc(e.message)}</span>`; });
