// Experience layer: time of day, interior lighting (per room, color temperature), drone flights, render modes.
// Everything here reads the one authoritative model (H.model); nothing changes geometry.
import * as THREE from "three";
import { inPoly } from "./house.js?v=23";

const KELVIN = { 2700: 0xffb46b, 3000: 0xffc489, 3500: 0xffd6aa, 4000: 0xffe4c4 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createExperience(ctx) {
  const { scene, camera, controls, renderer, H, sun, hemi, requestRender, toast, mobile, setQuality, onCinematic } = ctx;
  const model = H.model;

  /* ── rooms as whole spaces: a named room is split into pieces in the drawing data; join touching pieces ── */
  const named = model.rooms.filter((r) => r.name && !/^\(|^W\.I\.C\.$/i.test(r.name) || (r.name && /W\.I\.C/.test(r.name) && r.area > 60));
  const spaces = [];
  for (const r of named) {
    const key = `${r.lvl}|${r.name}`;
    let s = spaces.find((q) => q.key === key && q.polys.some((p) => near(p, r.poly)));
    if (!s) { s = { key, name: r.name, lvl: r.lvl, polys: [], area: 0, clg: r.clg, vaulted: r.vaulted }; spaces.push(s); }
    s.polys.push(r.poly); s.area += r.area || 0; s.clg = Math.max(s.clg, r.clg || 0); s.vaulted = s.vaulted || r.vaulted;
  }
  function near(a, b) { for (const p of a) for (const q of b) if (Math.abs(p[0] - q[0]) < 1.2 && Math.abs(p[1] - q[1]) < 1.2) return true; return false; }
  const outdoor = /patio|porch|balcony|terrace|carport|court/i;
  for (const s of spaces) {
    let ax = 0, ay = 0, n = 0; for (const p of s.polys) for (const q of p) { ax += q[0]; ay += q[1]; n++; }
    s.c = [ax / n, ay / n];
    if (!s.polys.some((p) => inPoly(s.c[0], s.c[1], p))) { const big = s.polys.slice().sort((a, b) => b.length - a.length)[0]; s.c = big.reduce((a, q) => [a[0] + q[0] / big.length, a[1] + q[1] / big.length], [0, 0]); }
    s.base = s.lvl === 2 ? H.FFL2 : 0;
    s.outdoor = outdoor.test(s.name);
  }
  const spaceAt = (x, y, lvl) => spaces.find((s) => s.lvl === lvl && s.polys.some((p) => inPoly(x, y, p)));

  /* ── interior lighting: one warm light per lit space (capped for the GPU), fixtures glow ── */
  const lightGroup = new THREE.Group(); lightGroup.name = "interiorLights"; scene.add(lightGroup);
  const cap = mobile ? 10 : 26;
  const lit = spaces.filter((s) => !s.outdoor && s.area > 70).sort((a, b) => b.area - a.area).slice(0, cap);
  const L = { on: false, kelvin: 3000, rooms: new Map(), dim: 1 };
  for (const s of lit) {
    const pl = new THREE.PointLight(KELVIN[3000], 0, Math.sqrt(s.area) * 2.2 + 10, 1.6);
    const h = s.vaulted ? Math.min(s.clg || 12, 14) : (s.clg || 10);
    pl.position.set(s.c[0], s.base + h - 1.4, s.c[1]); pl.castShadow = false; pl.userData.space = s;
    pl.userData.k = clamp(s.area / 180, 0.6, 2.6);
    lightGroup.add(pl); L.rooms.set(s.key, { light: pl, on: false });
  }
  const glowMats = [H.M.can, H.M.lanternGlass].filter(Boolean);
  for (const m of glowMats) m.userData.ei0 = m.emissiveIntensity;
  function applyLights() {
    const c = new THREE.Color(KELVIN[L.kelvin] || KELVIN[3000]);
    L.on = [...L.rooms.values()].some((r) => r.on);
    for (const { light, on } of L.rooms.values()) { light.color.copy(c); light.intensity = on ? 26 * light.userData.k * L.dim : 0; light.visible = on; }
    for (const m of glowMats) { m.emissiveIntensity = L.on ? m.userData.eiOn ?? m.userData.ei0 * 2.4 : m.userData.ei0; m.emissive && L.on && m.emissive.copy(c); }
    if (H.M.lamp) { H.M.lamp.emissiveIntensity = L.on ? 1.6 : 0.08; if (L.on) H.M.lamp.emissive.copy(c); }
    requestRender();
  }
  function setLights(on, kelvin) { if (on != null) for (const r of L.rooms.values()) r.on = on; if (kelvin) L.kelvin = kelvin; applyLights(); }
  function toggleRoom(key, v) { const r = L.rooms.get(key); if (!r) return false; r.on = v == null ? !r.on : v; applyLights(); return r.on; }
  applyLights();

  /* ── time of day ── */
  const TIMES = { morning: 8.25, afternoon: 15.5, sunset: null, night: 21.75 };
  function sunsetHour(sunCtl, month) { let best = 19.5; for (let h = 16; h < 21.5; h += 0.05) { sunCtl.set({ month, hour: h }); if (sunCtl.get().altitudeDeg < 3) { best = h - 0.1; break; } } return best; }
  function setTime(name, sunCtl, sliders) {
    if (!sunCtl) return;
    const month = +sliders.month.value;
    const hour = name === "sunset" ? sunsetHour(sunCtl, month) : TIMES[name];
    sliders.hour.value = hour; sliders.hour.dispatchEvent(new Event("input"));
    const alt = sunCtl.get().altitudeDeg;
    setLights(alt < 6, L.kelvin);
    renderer.toneMappingExposure = alt < -4 ? 1.35 : alt < 8 ? 1.0 : 0.92;
    requestRender();
    return alt;
  }

  /* ── drone: spline flights around the real site ── */
  const ctr = new THREE.Vector3(-8, 8, 0);
  const D = { on: false, path: null, t: 0, dur: 30, alt: 120, orbit: false, ang: 0, speed: 1, rec: null, onEnd: null };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const FLIGHTS = {
    approach: { label: "Entrance approach", dur: 22, pos: [V(70, 80, 430), V(55, 48, 260), V(42, 22, 150), V(36, 9, 100), V(33, 6.5, 86)], tgt: [V(10, 10, 20), V(14, 11, 26), V(17, 11, 32), V(19, 10, 37), V(19, 10, 38)] },
    roof: { label: "Roof inspection", dur: 30, pos: [V(-90, 70, 90), V(-30, 62, 75), V(40, 60, 70), V(85, 58, 10), V(60, 58, -70), V(-10, 60, -85), V(-80, 62, -40), V(-95, 66, 40)], tgt: [V(-40, 22, 20), V(-15, 24, 15), V(15, 24, 10), V(30, 22, 0), V(20, 22, -15), V(-10, 24, -15), V(-35, 24, -5), V(-45, 22, 15)] },
    pool: { label: "Pool & outdoor living", dur: 24, pos: [V(90, 60, -220), V(55, 26, -130), V(22, 14, -88), V(-12, 14, -90), V(-50, 24, -120), V(-80, 42, -170)], tgt: [V(14, 4, -40), V(14, 4, -40), V(14, 4, -38), V(10, 5, -36), V(4, 6, -32), V(0, 6, -28)] },
    orbit360: { label: "360° orbit", dur: 36, orbit: true },
  };
  function flight(id, { onEnd } = {}) {
    const f = FLIGHTS[id]; if (!f) return;
    stopDrone(false);
    D.on = true; D.t = 0; D.dur = f.dur / D.speed; D.onEnd = onEnd || null; controls.enabled = false;
    if (f.orbit) { D.orbit = true; D.path = null; D.ang = Math.atan2(camera.position.z - ctr.z, camera.position.x - ctr.x); }
    else {
      D.orbit = false;
      const p = f.pos.map((v) => v.clone()), t = f.tgt.map((v) => v.clone());
      p.unshift(camera.position.clone()); t.unshift(controls.target.clone()); // glide in from where the camera is
      D.path = { p: new THREE.CatmullRomCurve3(p, false, "centripetal"), t: new THREE.CatmullRomCurve3(t, false, "centripetal") };
    }
    document.body.classList.add("droning"); requestRender();
  }
  function stopDrone(restore = true) {
    if (!D.on) return; D.on = false; D.path = null; controls.enabled = true;
    if (restore) controls.update();
    document.body.classList.remove("droning");
    const cb = D.onEnd; D.onEnd = null; if (cb) cb();
  }
  const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  // keep the drone clear of roofs and ground: one downward ray per frame against the roof and terrain
  const down = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0), probe = new THREE.Vector3();
  const solids = () => [H.G.roof, H.G.site].filter((g) => g && g.visible);
  function clear(pos) {
    probe.set(pos.x, 900, pos.z); down.set(probe, DOWN);
    const hit = down.intersectObjects(solids(), true)[0];
    const minY = hit ? hit.point.y + 6 : 4;
    if (pos.y < minY) pos.y += (minY - pos.y) * 0.35;
  }
  function tick(dt) {
    if (!D.on) return false;
    D.t += dt;
    if (D.orbit) {
      D.ang += dt * (2 * Math.PI / D.dur);
      const R = clamp(D.alt * 1.35 + 120, 150, 520);
      camera.position.set(ctr.x + Math.cos(D.ang) * R, D.alt, ctr.z + Math.sin(D.ang) * R);
      controls.target.copy(ctr); camera.lookAt(ctr);
      if (D.t >= D.dur && !D.loop) stopDrone();
    } else {
      const k = ease(clamp(D.t / D.dur, 0, 1));
      camera.position.copy(D.path.p.getPointAt(k)); if (k > 0.02 && k < 0.98) clear(camera.position);
      const tg = D.path.t.getPointAt(k); controls.target.copy(tg); camera.lookAt(tg);
      if (D.t >= D.dur) stopDrone();
    }
    return true;
  }
  function setAlt(a) { D.alt = clamp(+a || 120, 12, 420); if (!D.on) { const dir = camera.position.clone().sub(controls.target); dir.y = 0; const R = clamp(D.alt * 1.35 + 120, 150, 520); dir.setLength(R); camera.position.set(controls.target.x + dir.x, D.alt, controls.target.z + dir.z); controls.update(); } requestRender(); }

  /* ── record the canvas while a flight runs (WebM) ── */
  function record(id) {
    if (!renderer.domElement.captureStream || typeof MediaRecorder === "undefined") { toast("This browser cannot record the canvas"); return false; }
    const stream = renderer.domElement.captureStream(30);
    const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 12e6 } : undefined);
    const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => { const url = URL.createObjectURL(new Blob(chunks, { type: "video/webm" })); const a = document.createElement("a"); a.href = url; a.download = `furney-${id}.webm`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); toast("Flight video saved"); };
    rec.start(250); D.rec = rec;
    flight(id, { onEnd: () => { if (D.rec) { D.rec.stop(); D.rec = null; } } });
    return true;
  }

  /* ── render modes: all three draw the same model ── */
  let mode = "photo";
  function setMode(m) {
    mode = m;
    setQuality(m === "design" ? "design" : "photo");
    document.body.classList.toggle("cinematic", m === "cinematic");
    if (onCinematic) onCinematic(m === "cinematic");
    requestRender();
  }

  /* ── weather: clear · overcast · rain (wet paving and roofs read glossier) ── */
  const W = { kind: "clear", rain: null, wet: new Map() };
  const WET = ["conc", "drive", "paver", "tile", "metal", "stone", "slab", "boulder"].map((k) => H.M[k]).filter(Boolean);
  function makeRain() {
    const N = mobile ? 2500 : 7000, pos = new Float32Array(N * 6), g = new THREE.BufferGeometry();
    for (let i = 0; i < N; i++) { const x = (Math.random() - 0.5) * 240, y = Math.random() * 120, z = (Math.random() - 0.5) * 240; pos.set([x, y, z, x + 0.08, y - 1.6, z + 0.05], i * 6); }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const ln = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xb9c4d0, transparent: true, opacity: 0.35, depthWrite: false }));
    ln.frustumCulled = false; ln.name = "rain"; return ln;
  }
  function applyWeather() {
    const k = W.kind, dim = k === "clear" ? 1 : k === "overcast" ? 0.28 : 0.18;
    sun.intensity *= dim; // called right after the sun is positioned
    if (k !== "clear") hemi.intensity = Math.max(hemi.intensity, 0.62);
    requestRender();
  }
  function setWeather(kind) {
    W.kind = kind;
    for (const m of WET) { if (!W.wet.has(m)) W.wet.set(m, m.roughness); m.roughness = kind === "rain" ? Math.max(0.12, W.wet.get(m) * 0.35) : W.wet.get(m); m.needsUpdate = true; }
    if (kind === "rain" && !W.rain) { W.rain = makeRain(); scene.add(W.rain); }
    if (W.rain) W.rain.visible = kind === "rain";
    requestRender();
  }
  function tickRain(dt) {
    if (!W.rain || !W.rain.visible) return false;
    const a = W.rain.geometry.attributes.position, arr = a.array, dy = dt * 38;
    for (let i = 0; i < arr.length; i += 6) { arr[i + 1] -= dy; arr[i + 4] -= dy; if (arr[i + 4] < -8) { arr[i + 1] += 128; arr[i + 4] += 128; } }
    a.needsUpdate = true; W.rain.position.set(camera.position.x, camera.position.y - 60, camera.position.z);
    return true;
  }

  return { weather: W, setWeather, applyWeather, tickRain, spaces, spaceAt, lights: L, setLights, toggleRoom, applyLights, setTime, flight, FLIGHTS, stopDrone, tick, drone: D, setAlt, record, setMode, get mode() { return mode; } };
}
