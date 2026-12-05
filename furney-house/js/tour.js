// "Experience the Home": an automated tour generated from the layout data. Stops come from the walk navigation's
// destinations (every named room + the outdoor living areas), ordered by real walking distance on the nav grid; captions
// come from the rooms, windows and fixtures in the model. Walking legs ride the nav auto-walk (same collision as a person
// walking); aerial legs are smooth camera flights. Nothing here changes the model.
import * as THREE from "three";
import { specOfFixture } from "./specs.js?v=32";

const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const inPoly = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
const segD = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy; const t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
const polyD = (x, y, P) => { let d = 1e9; for (let i = 0, j = P.length - 1; i < P.length; j = i++) d = Math.min(d, segD(x, y, P[j][0], P[j][1], P[i][0], P[i][1])); return d; };
const ft = (v) => { const f = Math.floor(v + 1e-6), i = Math.round((v - f) * 12); return i ? `${f}'-${i}"` : `${f}'`; };
const FLOOR = { wood: "white oak floor", tile: "tile floor", rubber: "rubber gym floor", conc: "sealed concrete floor" };
const EYE = 5.6;

export function createTour(ctx) {
  const { H, nav, camera, controls, walk } = ctx, M = H.model;
  const $ = (s) => document.querySelector(s);
  const T = { on: false, mode: "", stops: [], i: 0, legs: [], li: 0, lt: 0, st: 0, playing: false, why: "", done: false, speed: 1, timeScale: 1, speech: false, saved: null, air: false,
    log: { fallbacks: [], skipped: [], walks: 0, arrived: 0 } };
  const v3 = new THREE.Vector3(), v4 = new THREE.Vector3();

  /* ── what the data says about a room: area, ceiling, floor, windows, fixtures ── */
  const roomsOf = (d) => (d.ids || []).map((i) => M.rooms[i]).filter(Boolean);
  function windowsOf(d) {
    const polys = roomsOf(d).map((r) => r.poly);
    return M.openings.filter((o) => o.ext && o.lvl === d.L && (o.kind === "window" || o.kind === "storefront") && polys.some((P) => polyD(o.c[0], o.c[1], P) < 1.2))
      .map((o) => ({ o, a: o.w * ((o.head || 8) - (o.sill || 0)) })).sort((p, q) => q.a - p.a);
  }
  function fixturesOf(d) {
    const polys = roomsOf(d).map((r) => r.poly), out = [];
    const near = polys.length ? (f) => polys.some((P) => inPoly(f.x, f.y, P)) : (f) => Math.hypot(f.x - d.c[0], f.y - d.c[1]) < 14 && !H.roomAt(f.x, f.y, f.lvl);
    for (const f of M.plumbing.fixtures) {
      if (f.lvl !== d.L || !near(f) || /^(hb|wh|ws)$/.test(f.t)) continue;
      const s = specOfFixture(f); if (!s) continue;
      const mk = s.make && !/^Not /.test(s.make) ? s.make.split(" · ")[0].split(", ")[0] : "", last = s.name.split(" ").pop().toLowerCase();
      const t = !mk ? s.name : mk.toLowerCase().includes(last) ? mk : `${s.name} (${mk})`;
      if (!out.includes(t)) out.push(t);
    }
    return out;
  }
  // a clear sight line on the nav grid from a standing spot to a window (no wall cell in between)
  function sees(L, x, y, wx, wy) {
    const g = nav.G[L]; if (!g) return true; const d = Math.hypot(wx - x, wy - y), n = Math.ceil(Math.max(0, d - 1.4) / 0.5);
    for (let k = 1; k <= n; k++) { const t = (k * 0.5) / d, i = nav.idx(x + (wx - x) * t, y + (wy - y) * t); if (i < 0 || g.fl[i] & nav.flags.F_WALL) return false; }
    return true;
  }
  function caption(d) {
    const rs = roomsOf(d), L = d.L;
    if (!rs.length) { // an outdoor place from the site data
      const fx = fixturesOf(d), bits = ["Outdoors"];
      if (/pool/i.test(d.name) && M.site.pool && M.site.pool.water) { const P = M.site.pool.water; let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += P[j][0] * P[i][1] - P[i][0] * P[j][1]; bits.push(`pool ≈${Math.round(Math.abs(a / 2)).toLocaleString()} sq ft of water`); }
      if (fx.length) bits.push(fx.slice(0, 3).join(", "));
      return { title: d.name, sub: bits.join(" · ") };
    }
    const area = Math.round(d.area || rs.reduce((a, r) => a + (r.area || 0), 0)), big = rs.slice().sort((a, b) => (b.area || 0) - (a.area || 0))[0];
    const clg = Math.max(...rs.map((r) => r.clg || 0)), vault = rs.some((r) => r.vaulted), wood = rs.some((r) => r.woodClg);
    const W = windowsOf(d), sf = W.filter((w) => w.o.kind === "storefront").length, wn = W.length - sf;
    const bits = [`${vault ? "vaulted" : clg ? `${ft(clg)}` : ""}${wood ? " wood" : ""} ceiling`.trim(), FLOOR[big.finish] || ""];
    if (W.length) bits.push([wn ? `${wn} window${wn > 1 ? "s" : ""}` : "", sf ? `${sf} glass wall${sf > 1 ? "s" : ""}` : ""].filter(Boolean).join(" + "));
    const fx = fixturesOf(d); if (fx.length) bits.push(fx.slice(0, 3).join(", ") + (fx.length > 3 ? ` +${fx.length - 3} more` : ""));
    return { title: `${d.name} · Level ${L} · ${area.toLocaleString()} sq ft`, sub: bits.filter((b) => b && b !== "ceiling").join(" · ") };
  }

  /* ── stops ── */
  let D = null; const fields = new Map(); // walking-distance fields per stop (kept: the grid never changes)
  const field = (d) => { const k = `${d.key}|${d.cell}`; if (!fields.has(k)) fields.set(k, nav.distField(d.L, d.cell)); return fields.get(k); };
  const cost = (a, b) => field(a)[(b.L - 1) * nav.N + b.cell];
  // nearest neighbour from a fixed start, then 2-opt on the open path (the start stays first)
  function order(start, list) {
    const seq = [start], left = list.filter((d) => d !== start);
    while (left.length) { const cur = seq[seq.length - 1]; let bi = 0; for (let k = 1; k < left.length; k++) if (cost(cur, left[k]) < cost(cur, left[bi])) bi = k; seq.push(left.splice(bi, 1)[0]); }
    for (let it = 0, imp = true; imp && it < 40; it++) {
      imp = false;
      for (let i = 1; i < seq.length - 1; i++) for (let j = i + 1; j < seq.length; j++) {
        const a = seq[i - 1], b = seq[i], c = seq[j], e = seq[j + 1];
        const before = cost(a, b) + (e ? cost(c, e) : 0), after = cost(a, c) + (e ? cost(b, e) : 0);
        if (after < before - 0.5) { seq.splice(i, j - i + 1, ...seq.slice(i, j + 1).reverse()); imp = true; }
      }
    }
    return seq;
  }
  function site() { // the house's plan centre, the river direction (lidar) and its level
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const r of M.rooms) for (const p of r.poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    const hc = [(x0 + x1) / 2, (y0 + y1) / 2], rv = H.Q && H.Q.riverView, b = rv ? (rv.bearingDeg * Math.PI) / 180 : 0;
    const deck = D.find((d) => /pool/i.test(d.name)) || D.find((d) => d.outdoor) || { x: hc[0], y: y0 - 20 };
    const u = [Math.sin(b), -Math.cos(b)], dist = rv ? rv.distFt : 700;
    const rm = H.G.site.userData.river; let ry = -300;
    if (rm) { rm.geometry.computeBoundingBox(); ry = rm.geometry.boundingBox.max.y; }
    return { hc, u, deck, dist, ry, rv, river: [deck.x + u[0] * (dist + 80), deck.y + u[1] * (dist + 80)] };
  }
  function airAerial(S, dur) {
    const c = new THREE.Vector3(S.hc[0], 0, S.hc[1]), R = 380, h = 440, a0 = Math.atan2(-S.u[1], -S.u[0]); // the side away from the river
    const tgt = new THREE.Vector3(S.hc[0] + S.u[0] * 240, -110, S.hc[1] + S.u[1] * 240);
    const at = (a) => new THREE.Vector3(c.x + Math.cos(a) * R, h, c.z + Math.sin(a) * R);
    return { air: true, name: "Aerial · the house and the Guadalupe valley", cap: { title: "Aerial view · the house on its bluff", sub: `The Guadalupe River runs about ${Math.round(S.dist)} ft beyond the rear terrace and ${Math.round(-S.ry)} ft below it (USGS lidar). From up here you can see it; at eye level the bluff's crest hides it.` },
      legs: [{ t: "fly", pos: at(a0 - 0.55), tgt, fov: 34, dur: 3.5 }, { t: "orbit", c, R, h, a0: a0 - 0.55, a1: a0 + 0.55, tgt, dur }] };
  }
  function airOverlook(S, dur) {
    const p = new THREE.Vector3(S.deck.x - S.u[0] * 110, 200, S.deck.y - S.u[1] * 110), q = new THREE.Vector3(S.deck.x - S.u[0] * 30, 175, S.deck.y - S.u[1] * 30);
    const tgt = new THREE.Vector3(S.river[0] + S.u[0] * 320, S.ry + 70, S.river[1] + S.u[1] * 320);
    return { air: true, name: "River overlook (aerial)", cap: { title: "River overlook · aerial view", sub: `${Math.round(p.y)} ft up, above the terrace: the Guadalupe is ${Math.round(S.dist)} ft out and ${Math.round(-S.ry)} ft down. Standing on the terrace the convex bluff hides the water, so this view is from the air.` },
      legs: [{ t: "fly", pos: p, tgt, fov: 40, dur: 6, rise: 45 }, { t: "drift", pos: q, tgt, dur }] };
  }
  function ground(d, kind = "room", opt = {}) {
    const W = d.outdoor ? [] : windowsOf(d).filter((w) => sees(d.L, d.x, d.y, w.o.c[0], w.o.c[1]));
    const s = { air: false, d, name: d.name, L: d.L, x: d.x, y: d.y, cell: d.cell, yaw: d.yaw, cap: caption(d), legs: [] };
    const small = (d.area || 0) < 60 && !d.outdoor;
    s.legs.push({ t: "look", yaw: d.yaw, pitch: -0.04, dur: opt.look ?? (small ? 1.2 : 2) });
    if (W.length && !opt.noWin) {
      const w = W[0].o, a = Math.atan2(w.c[0] - d.x, -(w.c[1] - d.y)), dist = Math.hypot(w.c[0] - d.x, w.c[1] - d.y);
      const pitch = clamp(Math.atan2(((w.sill || 0) + (w.head || 8)) / 2 - EYE, dist), -0.12, 0.22);
      s.win = { w: w.w, h: (w.head || 8) - (w.sill || 0), kind: w.kind };
      s.legs.push({ t: "look", yaw: a, pitch, dur: 2.6, sub: `Largest window here: ${ft(w.w)} × ${ft(s.win.h)}${w.kind === "storefront" ? " glass wall" : ""}` });
    }
    if (opt.pan) s.legs.push({ t: "pan", amp: opt.pan, dur: opt.panDur || 6 });
    if (opt.hold) s.legs.push({ t: "hold", dur: opt.hold });
    s.kind = kind; return s;
  }
  function build(mode, roomKey) {
    nav.ensure(); D = nav.dests.filter((d) => d.cell >= 0);
    T.log.skipped = nav.dests.filter((d) => d.cell < 0).map((d) => `${d.name}: no open floor reachable`);
    const face = (d, to) => (to ? { ...d, yaw: Math.atan2(to.x - d.x, -(to.y - d.y)) } : d);
    const S = site(), out = D.filter((d) => d.group === "out"), rooms = D.filter((d) => d.group !== "out");
    const PW = M.site.pool && M.site.pool.water, pc = PW && { x: PW.reduce((a, p) => a + p[0], 0) / PW.length, y: PW.reduce((a, p) => a + p[1], 0) / PW.length };
    const view = (d) => (pc && /pool/i.test(d.name) ? face(d, pc) : { ...d, yaw: Math.atan2(S.u[0], -S.u[1]) });
    const court = out.find((d) => /court|drive/i.test(d.name)), entry = out.find((d) => /entry/i.test(d.name));
    const near = (p, list) => list.slice().sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    const foyer = rooms.find((d) => d.L === 1 && /foyer|entry/i.test(d.name)) || (entry && near(entry, rooms.filter((d) => d.L === 1 && !d.outdoor)));
    const by = (re, L) => rooms.filter((d) => (!L || d.L === L) && re.test(d.name)).sort((a, b) => b.area - a.area)[0];
    const holder = (t) => { const f = M.plumbing.fixtures.find((q) => q.t === t); return f && rooms.find((d) => d.L === f.lvl && roomsOf(d).some((r) => inPoly(f.x, f.y, r.poly))); };
    const pool = by(/pool/i) || out.find((d) => /pool/i.test(d.name)) || (pc ? near(pc, out.filter((d) => !/garage|court|entry|walk/i.test(d.name))) : null);
    let stops = [];
    if (mode === "full") {
      stops.push(airAerial(S, 16));
      if (court) stops.push({ ...ground(face(court, entry || foyer), "arrive"), land: true });
      if (entry) stops.push(ground(face(entry, foyer), "entry"));
      const l1 = order(foyer, rooms.filter((d) => d.L === 1 && !d.outdoor));
      const l2all = rooms.filter((d) => d.L === 2), last1 = l1[l1.length - 1];
      const l2s = l2all.slice().sort((a, b) => cost(last1, a) - cost(last1, b))[0];
      const l2 = l2s ? order(l2s, l2all) : [], last2 = l2[l2.length - 1] || last1;
      const yard = out.filter((d) => !/garage|court|entry|walk/i.test(d.name)).concat(rooms.filter((d) => d.L === 1 && d.outdoor));
      const ys = yard.slice().sort((a, b) => cost(last2, a) - cost(last2, b))[0], y2 = ys ? order(ys, yard) : [];
      for (const d of [...l1, ...l2, ...y2]) stops.push(d.group === "out" ? ground(view(d), "yard") : ground(d, d === foyer ? "foyer" : d.outdoor ? "yard" : "room"));
      const up = stops.find((s) => s.d === l2[0]); if (up) up.cap = { ...up.cap, sub: `Up the stair to Level 2 · ${up.cap.sub}` };
      stops.push(airOverlook(S, 14));
      for (const d of out) if (!stops.some((s) => s.d && s.d.key === d.key)) T.log.skipped.push(`${d.name}: ${/garage/i.test(d.name) ? "service space beside the motor court (the tour arrives at the court)" : "passed on the way (front walk)"}`);
    } else if (mode === "highlight") {
      stops.push(airAerial(S, 22));
      if (entry) stops.push({ ...ground(face(entry, foyer), "entry", { look: 2.5 }), land: true });
      const great = by(/great|living|family/i, 1) || rooms.filter((d) => d.L === 1 && !d.outdoor).sort((a, b) => b.area - a.area)[0];
      const kit = holder("range") || holder("ksink") || by(/kitchen/i);
      const prim = by(/^(primary|master|owner).*bed/i) || by(/primary|master|owner/i) || by(/bed/i);
      for (const d of [foyer, great, kit, prim].filter((d, k, a) => d && a.indexOf(d) === k)) stops.push(ground(d, "room", { pan: 0.75, panDur: 17, hold: 2.5, look: 3.5 }));
      if (pool) stops.push(ground(view(pool), "yard", { pan: 0.6, panDur: 16, look: 3.5 }));
      stops.push(airOverlook(S, 24));
    } else {
      const d = D.find((q) => q.key === roomKey) || foyer, door = entry || foyer;
      if (!walk.on && d !== door) stops.push({ ...ground(face(door, foyer), "entry", { noWin: true, look: 1.5 }), land: true });
      stops.push({ ...ground(d, "room", { noWin: true, look: 1.5, pan: 1, panDur: 18 }), land: !walk.on && d === door, around: true });
    }
    stops = stops.filter(Boolean);
    stops.forEach((s, k) => { s.n = k; });
    return stops;
  }
  // rough length of a tour in seconds (walking at the auto-walk's pace, plus every pause and flight)
  function estimate(stops) {
    let t = 0, prev = null;
    for (const s of stops) {
      for (const l of s.legs) t += l.dur || 0;
      if (!s.air) { if (prev && !prev.air) { const c = cost(prev.d, s.d); t += Number.isFinite(c) ? c / 9 : 10; } else t += 5; }
      prev = s;
    }
    return t;
  }

  /* ── legs ── */
  function legsFor(s, how) {
    const L = [];
    if (s.air) { if (walk.on) L.push({ t: "lift" }); return L.concat(s.legs.map((l) => ({ ...l }))); }
    if (!walk.on) L.push({ t: "land", dur: s.land ? 6 : 3 });
    else if (how === "jump") L.push({ t: "jump" });
    else L.push({ t: "walk" });
    return L.concat(s.legs.map((l) => ({ ...l })));
  }
  function startStop(i, how = "walk") {
    if (!T.stops.length) return;
    nav.cancel(); T.i = clamp(i, 0, T.stops.length - 1); T.done = false;
    const s = T.stops[T.i]; T.legs = legsFor(s, how); T.li = 0; T.lt = 0; T.st = 0;
    T.sub = ""; ui(); say(s);
  }
  function poseOf(s) { // eye pose at a ground stop, looking along its view
    const z = (s.d.z ?? (s.L === 2 ? H.FFL2 : 0)) + EYE, fx = Math.sin(s.yaw), fy = -Math.cos(s.yaw);
    return { pos: new THREE.Vector3(s.x, z, s.y), tgt: new THREE.Vector3(s.x + fx * 30, z - 1.2, s.y + fy * 30) };
  }
  function setFov(f) { if (Math.abs(camera.fov - f) > 1e-3) { camera.fov = f; camera.updateProjectionMatrix(); } }
  function initLeg(l, s) {
    l.p0 = camera.position.clone(); l.t0 = controls.target.clone(); l.f0 = camera.fov;
    if (!walk.on) { camera.getWorldDirection(v3); if (l.t0.distanceTo(l.p0) < 1 || v3.dot(v4.copy(l.t0).sub(l.p0).normalize()) < 0.9) l.t0.copy(l.p0).addScaledVector(v3, 40); }
    if (l.t === "land") {
      const P = poseOf(s), fx = Math.sin(s.yaw), fy = -Math.cos(s.yaw);
      l.pos = P.pos; l.tgt = P.tgt; l.fov = 62;
      if (s.d.outdoor) l.via = [new THREE.Vector3(s.x - fx * 70, P.pos.y + 55, s.y - fy * 70), new THREE.Vector3(s.x - fx * 16, P.pos.y + 6, s.y - fy * 16)];
      else { l.fade = true; l.pos = new THREE.Vector3(s.x - fx * 30, P.pos.y + 70, s.y - fy * 30); l.tgt = new THREE.Vector3(s.x, P.pos.y, s.y); } // over the roof, then a dip to black inside
    }
    if (l.rise) l.via = [l.p0.clone().add(v3.set(0, l.rise, 0))];
    if (l.via || l.t === "fly" || l.t === "land") l.curve = new THREE.CatmullRomCurve3([l.p0, ...(l.via || []), l.pos], false, "centripetal");
    if (l.t === "lift") {
      camera.getWorldDirection(v3); controls.target.copy(camera.position).addScaledVector(v3, 30);
      walk.saved = { pos: camera.position.clone(), tgt: controls.target.clone(), fov: camera.fov, near: 0.5, stage: walk.saved ? walk.saved.stage : 9, exp: 0.92 };
      ctx.leaveWalk(); controls.enabled = false;
    }
    if (l.t === "jump") ctx.setPose([s.x, s.y, s.L, s.yaw, -0.04, EYE]);
    if (l.t === "walk") {
      T.log.walks++; l.lim = 15 + (Number.isFinite(l.len = estimateLen(s)) ? l.len / 3 : 60); l.tries = 0;
      if (!nav.walkToPoint(s.x, s.y, s.L, { cell: s.cell, marker: false })) fallback(s, "no path");
    }
    if (l.t === "pan") l.prev = 0;
    if (l.sub) { T.sub = l.sub; ui(); }
  }
  function estimateLen(s) { const p = T.stops[s.n - 1]; return p && !p.air ? cost(p.d, s.d) : NaN; }
  function fallback(s, why) { T.log.fallbacks.push(`${s.name}: ${why}`); nav.cancel(); ctx.setPose([s.x, s.y, s.L, s.yaw, -0.04, EYE]); const l = T.legs[T.li]; if (l) l.fb = true; }
  const fade = (on) => { const f = $("#tourFade"); if (f) f.classList.toggle("on", !!on); };
  function steer(yaw, pitch, dt, rate = 2.4) {
    if (nav.looking()) return; // the visitor is looking around: leave the view to them
    const k = Math.min(1, dt * rate); walk.yaw += wrap(yaw - walk.yaw) * k; if (pitch != null) walk.pitch += (pitch - walk.pitch) * k; ctx.walkApply();
  }
  // one leg step; returns true when the leg is finished
  function run(l, s, dt) {
    const k = l.dur ? clamp(T.lt / l.dur, 0, 1) : 1;
    switch (l.t) {
      case "fly": case "land": {
        const e = ease(k); camera.position.copy(l.curve.getPointAt(e)); v3.lerpVectors(l.t0, l.tgt, e); controls.target.copy(v3); camera.lookAt(v3);
        setFov(l.f0 + ((l.fov ?? l.f0) - l.f0) * e);
        if (l.fade) fade(k > 0.8);
        if (k >= 1 && l.t === "land") { ctx.enterWalk(); ctx.setPose([s.x, s.y, s.L, s.yaw, -0.04, EYE]); if (l.fade) setTimeout(() => fade(false), 120); }
        return k >= 1;
      }
      case "orbit": { const a = l.a0 + (l.a1 - l.a0) * (0.5 - 0.5 * Math.cos(Math.PI * k)) ; camera.position.set(l.c.x + Math.cos(a) * l.R, l.h, l.c.z + Math.sin(a) * l.R); controls.target.copy(l.tgt); camera.lookAt(l.tgt); return k >= 1; }
      case "drift": { const e = ease(k); camera.position.lerpVectors(l.p0, l.pos, e); controls.target.copy(l.tgt); camera.lookAt(l.tgt); return k >= 1; }
      case "lift": case "jump": return true;
      case "walk": {
        if (nav.auto) { if (T.lt > l.lim) fallback(s, `walk took over ${Math.round(l.lim)} s`); return false; }
        const dd = Math.hypot(camera.position.x - s.x, camera.position.z - s.y);
        if (l.fb) return true;
        if ((dd > 1.6 || walk.lvl !== s.L) && ++l.tries <= 2 && nav.walkToPoint(s.x, s.y, s.L, { cell: s.cell, marker: false, avoid: { x: camera.position.x, y: camera.position.z, r: 4 } })) { T.log.replans = (T.log.replans || 0) + 1; return false; } // plan again from here
        if (dd > 1.6 || walk.lvl !== s.L) fallback(s, `stopped ${dd.toFixed(1)} ft short`); else T.log.arrived++;
        return true;
      }
      case "look": steer(l.yaw, l.pitch, dt); return k >= 1;
      case "pan": { const f = s.around ? (1 - Math.cos(Math.PI * k)) * Math.PI : l.amp * Math.sin(2 * Math.PI * k); if (!nav.looking()) { walk.yaw += f - l.prev; ctx.walkApply(); } l.prev = f; return k >= 1; }
      case "hold": return k >= 1;
    }
    return true;
  }
  // per frame (dt in seconds of tour time before the speed factor); returns true while the tour drives the orbit camera
  function tick(dt) {
    if (!T.on) return false;
    if (!T.playing || T.done) return false;
    if (T.freeze) return !walk.on; // test hook: hold the frame for a screenshot
    dt *= T.speed;
    const s = T.stops[T.i], l = T.legs[T.li];
    if (!l) { if (T.i + 1 < T.stops.length) startStop(T.i + 1); else finish(); return T.air; }
    if (!l._on) { l._on = true; initLeg(l, s); }
    T.lt += dt; T.st += dt;
    T.air = !walk.on;
    const done = run(l, s, dt);
    if (T.air) ctx.requestRender();
    if (done) { T.li++; T.lt = 0; }
    progress();
    return T.air;
  }
  function finish() {
    T.done = true; T.playing = false; nav.cancel(); controls.enabled = !walk.on;
    T.sub = "Tour complete · replay, or exit to explore on your own"; ui();
  }

  /* ── controls ── */
  function start(mode = "full", roomKey) {
    if (T.on) { T.on = false; nav.cancel(); } // a new tour from inside one keeps the visitor where they are and the view to return to
    else T.saved = { pos: camera.position.clone(), tgt: controls.target.clone(), fov: camera.fov, near: camera.near };
    ctx.prep();
    T.stops = build(mode, roomKey); T.mode = mode; T.on = true; T.playing = true; T.why = ""; T.done = false;
    T.log.fallbacks = []; T.log.walks = 0; T.log.arrived = 0;
    nav.speedK = T.speed; controls.enabled = false;
    document.body.classList.add("touring"); $("#tourBar").hidden = false; $("#tourCap").hidden = false; $("#tourPick").hidden = true;
    startStop(0); sizeBar();
    return T.stops.length;
  }
  function pause(why = "") {
    if (!T.on || !T.playing) return; T.playing = false; T.why = why; nav.cancel();
    if (!walk.on) controls.enabled = true;
    ui();
  }
  function resume() {
    if (!T.on) return; if (T.done) { start(T.mode); return; }
    T.playing = true; T.why = ""; controls.enabled = false; nav.speedK = T.speed;
    startStop(T.i, "walk"); // replan this stop from wherever the visitor is now
  }
  function next() { if (!T.on) return; if (T.i + 1 >= T.stops.length) { finish(); return; } T.playing = true; T.why = ""; controls.enabled = false; startStop(T.i + 1, "jump"); }
  function prev() { if (!T.on) return; T.playing = true; T.why = ""; controls.enabled = false; startStop(T.st > 4 ? T.i : T.i - 1, "jump"); }
  function setSpeed(v) { T.speed = [0.5, 1, 2].includes(+v) ? +v : 1; nav.speedK = T.on ? T.speed : 1; ui(); }
  function takeover() { if (T.on && T.playing) { pause("takeover"); ctx.toast("You have the controls · Resume tour when ready"); } }
  function exit(quiet) {
    if (!T.on) return; T.on = false; T.playing = false; T.done = false; nav.cancel(); nav.speedK = 1;
    if (window.speechSynthesis) speechSynthesis.cancel();
    fade(false); ctx.restore(T.saved); controls.enabled = true;
    document.body.classList.remove("touring"); $("#tourBar").hidden = true; $("#tourCap").hidden = true;
    if (!quiet) ctx.requestRender();
  }

  /* ── narration + UI ── */
  function say(s) {
    if (!T.speech || !window.speechSynthesis || !s) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(`${s.cap.title.replace(/ · /g, ". ").replace(/sq ft/, "square feet")}. ${s.cap.sub.replace(/ · /g, ". ")}`); u.rate = 1; speechSynthesis.speak(u); } catch (e) { /* no voice */ }
  }
  function progress() { const b = $("#tourProg"); if (b) b.style.width = `${(((T.i + (T.legs.length ? T.li / T.legs.length : 0)) / Math.max(1, T.stops.length)) * 100).toFixed(1)}%`; }
  function ui() {
    if (!T.on) return; const s = T.stops[T.i]; if (!s) return;
    $("#tourStep").textContent = `Stop ${T.i + 1} of ${T.stops.length}`; $("#tourName").textContent = s.name;
    $("#tourCapT").textContent = s.cap.title; $("#tourCapS").textContent = T.sub || s.cap.sub;
    const pb = $("#tourPlay"); pb.textContent = T.done ? "↻" : T.playing ? "❚❚" : "▶"; pb.setAttribute("aria-label", T.done ? "Replay tour" : T.playing ? "Pause tour" : "Play tour");
    $("#tourResume").hidden = !(T.why === "takeover" && !T.playing);
    document.querySelectorAll("[data-tspd]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.tspd === T.speed)));
    $("#tourVoice").setAttribute("aria-pressed", String(T.speech));
    progress();
  }
  function sizeBar() { requestAnimationFrame(() => { const b = $("#tourBar"); if (b && !b.hidden) document.documentElement.style.setProperty("--tourbar", b.offsetHeight + "px"); }); }
  function openPicker() {
    const P = $("#tourPick"); if (!P.hidden) { P.hidden = true; return; }
    nav.ensure(); const ds = nav.dests.filter((d) => d.cell >= 0 && d.group !== "out").sort((a, b) => a.L - b.L || b.area - a.area);
    const sel = $("#tourRoom"); if (!sel.options.length) sel.innerHTML = ds.map((d) => `<option value="${ctx.esc(d.key)}">${ctx.esc(d.name)}${d.L === 2 ? " · L2" : ""}</option>`).join("");
    for (const m of ["full", "highlight"]) { const st = build(m), e = $(`[data-tmin="${m}"]`); if (e) e.textContent = `${st.length} stops · about ${Math.max(1, Math.round(estimate(st) / 60))} min`; }
    P.hidden = false;
  }
  function wire() {
    $("#tourBtn").addEventListener("click", openPicker);
    $("#tourPickX").addEventListener("click", () => ($("#tourPick").hidden = true));
    document.querySelectorAll("[data-tmode]").forEach((b) => b.addEventListener("click", () => { T.speech = $("#tourVoiceP").checked; start(b.dataset.tmode, $("#tourRoom").value); }));
    $("#tourPlay").addEventListener("click", () => (T.done ? start(T.mode) : T.playing ? pause("user") : resume()));
    $("#tourResume").addEventListener("click", resume);
    $("#tourNext").addEventListener("click", next); $("#tourPrev").addEventListener("click", prev);
    $("#tourExit").addEventListener("click", () => exit());
    document.querySelectorAll("[data-tspd]").forEach((b) => b.addEventListener("click", () => setSpeed(b.dataset.tspd)));
    document.querySelectorAll("[data-ttod]").forEach((b) => b.addEventListener("click", () => setTod(b.dataset.ttod)));
    $("#tourVoice").addEventListener("click", () => { T.speech = !T.speech; if (!T.speech && window.speechSynthesis) speechSynthesis.cancel(); else say(T.stops[T.i]); ui(); });
    if (!window.speechSynthesis) { $("#tourVoice").hidden = true; $("#tourVoiceL").hidden = true; }
    addEventListener("resize", sizeBar);
    addEventListener("keydown", (e) => { if (T.on && e.key === "Escape") exit(); });
  }
  function setTod(t) { ctx.setTod(t); document.querySelectorAll("[data-ttod]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ttod === t))); T.tod = t; }
  wire();

  // test hook: drive the tour at a fixed step without rendering
  return {
    get on() { return T.on; }, get freeze() { return !!T.freeze; }, set freeze(v) { T.freeze = !!v; }, get playing() { return T.playing; }, get timeScale() { return T.timeScale; }, set timeScale(v) { T.timeScale = Math.max(1, Math.min(60, v | 0)); },
    get state() { const s = T.stops[T.i]; return { on: T.on, mode: T.mode, i: T.i, n: T.stops.length, name: s && s.name, leg: T.legs[T.li] ? T.legs[T.li].t : null, playing: T.playing, why: T.why, done: T.done, speed: T.speed, air: !walk.on, tod: T.tod || "", speech: T.speech, caption: s ? [s.cap.title, T.sub || s.cap.sub] : null, log: T.log }; },
    get stops() { return T.stops.map((s) => ({ name: s.name, air: s.air, L: s.L, x: s.x, y: s.y, kind: s.kind || "air", win: s.win || null, caption: s.cap })); },
    build: (m, k) => { const st = build(m, k); return { n: st.length, est: Math.round(estimate(st)), names: st.map((s) => s.name), skipped: T.log.skipped }; },
    start, pause, resume, next, prev, setSpeed, setTod, takeover, exit, tick, openPicker,
  };
}
