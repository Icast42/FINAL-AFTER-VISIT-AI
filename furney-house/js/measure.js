// 3D tape measure. 1 scene unit = 1 foot. Click a surface for A, click again for B.
// Snaps to the nearest vertex of the hit triangle within 0.35'. Keeps up to 6 measurements. Esc cancels.
// When disabled it is completely passive: listeners return immediately and never stop propagation.
import * as THREE from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

const MAX = 6, SNAP = 0.35, CLICK_PX = 6;

/** feet → 23'-4 1/2" (rounded to `step` inches) */
export function ftIn(feet, step = 0.25) {
  const neg = feet < 0;
  let inches = Math.round((Math.abs(feet) * 12) / step) * step;
  let ft = Math.floor(inches / 12 + 1e-9), rem = inches - ft * 12;
  let whole = Math.floor(rem + 1e-9), frac = rem - whole;
  if (whole === 12) { ft++; whole = 0; }
  const q = Math.round(frac * 4);
  const fs = q === 1 ? " 1/4" : q === 2 ? " 1/2" : q === 3 ? " 3/4" : "";
  return `${neg ? "-" : ""}${ft}'-${whole}${fs}"`;
}

export function createMeasure({ camera, domElement, overlay, getTargets = () => [], filterHit = () => true, requestRender = () => {} }) {
  const group = new THREE.Group(); group.name = "measure"; group.renderOrder = 999;
  const lineMat = new LineMaterial({ color: 0x19c3e6, linewidth: 3, depthTest: false, depthWrite: false, transparent: true });
  const previewMat = new LineMaterial({ color: 0x19c3e6, linewidth: 2, dashed: true, dashSize: 0.7, gapSize: 0.4, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9 });
  const dotMat = new THREE.MeshBasicMaterial({ color: 0x19c3e6, depthTest: false, depthWrite: false, transparent: true });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
  const dotGeo = new THREE.SphereGeometry(1, 16, 12);
  const ringGeo = new THREE.RingGeometry(0.7, 1, 28);
  for (const m of [lineMat, previewMat]) m.resolution.set(domElement.clientWidth || 1, domElement.clientHeight || 1);

  const ray = new THREE.Raycaster(); ray.camera = camera;
  const ndc = new THREE.Vector2();
  const tmp = new THREE.Vector3(), tmpM = new THREE.Matrix4(), tmpI = new THREE.Matrix4();
  let enabled = false;
  const done = []; // { a, b, line, dots:[m,m], label }
  let pending = null; // { a, dot }
  const preview = makeLine(previewMat); preview.visible = false; group.add(preview);
  const previewLabel = makeLabel(); previewLabel.style.opacity = "0.85";
  const snapRing = new THREE.Mesh(ringGeo, ringMat); snapRing.visible = false; snapRing.renderOrder = 1001; group.add(snapRing);
  let hoverPt = null;

  function makeLine(mat) {
    const g = new LineSegmentsGeometry(); g.setPositions([0, 0, 0, 0, 0, 0.001]);
    const l = new LineSegments2(g, mat); l.renderOrder = 999; l.frustumCulled = false; return l;
  }
  function setLine(l, a, b) { l.geometry.setPositions([a.x, a.y, a.z, b.x, b.y, b.z]); l.computeLineDistances(); }
  function makeDot(p) { const d = new THREE.Mesh(dotGeo, dotMat); d.position.copy(p); d.renderOrder = 1000; group.add(d); return d; }
  function makeLabel() {
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;left:0;top:0;transform:translate(-50%,-50%);pointer-events:none;display:none;white-space:nowrap;" +
      "background:#05070Dcc;border:1px solid rgba(25,195,230,.6);border-radius:8px;padding:4px 8px;color:#fff;" +
      "font:600 11.5px/1.3 'JetBrains Mono',ui-monospace,Menlo,Consolas,monospace;box-shadow:0 4px 14px rgba(0,0,0,.45);text-align:center;z-index:6";
    if (overlay) overlay.appendChild(el);
    return el;
  }
  function labelText(el, a, b) {
    const d = a.distanceTo(b), dh = Math.hypot(b.x - a.x, b.z - a.z), dv = Math.abs(b.y - a.y);
    el.innerHTML = `<div style="font-size:13px">${ftIn(d)}</div><div style="font-weight:500;font-size:10.5px;color:#9fdcec">Δ plan ${ftIn(dh, 1)} · Δ height ${ftIn(dv, 1)}</div>`;
  }

  const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
  function pick(clientX, clientY) {
    const targets = (getTargets && getTargets()) || [];
    if (!targets.length) return null;
    const r = domElement.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    let hits;
    try { hits = ray.intersectObjects(targets, true); } catch (e) { return null; }
    for (const h of hits) {
      if (!h.face || !h.object.isMesh || h.object.isLineSegments2 || !shown(h.object)) continue;
      if (h.object.parent === group || h.object === preview) continue;
      const mat = Array.isArray(h.object.material) ? h.object.material[0] : h.object.material;
      if (mat && mat.visible === false) continue;
      if (!filterHit(h)) continue;
      return snap(h);
    }
    return null;
  }
  function snap(h) {
    const p = h.point.clone();
    const pos = h.object.geometry && h.object.geometry.attributes && h.object.geometry.attributes.position;
    if (!pos) return { p, snapped: false };
    tmpM.copy(h.object.matrixWorld);
    if (h.object.isInstancedMesh && h.instanceId != null) { h.object.getMatrixAt(h.instanceId, tmpI); tmpM.multiply(tmpI); }
    let best = null, bd = SNAP;
    for (const i of [h.face.a, h.face.b, h.face.c]) {
      tmp.fromBufferAttribute(pos, i).applyMatrix4(tmpM);
      const d = tmp.distanceTo(p);
      if (d < bd) { bd = d; best = tmp.clone(); }
    }
    return best ? { p: best, snapped: true } : { p, snapped: false };
  }

  // ── pointer handling (passive when disabled) ──
  const active = new Set(); let down = null; let multi = false;
  function onDown(e) {
    active.add(e.pointerId);
    if (!enabled) return;
    if (active.size > 1) { multi = true; return; }
    multi = false; down = [e.clientX, e.clientY];
  }
  function onUp(e) {
    active.delete(e.pointerId);
    if (!enabled || !down) return;
    const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]);
    const wasMulti = multi; down = null;
    if (wasMulti || moved > CLICK_PX || (e.button != null && e.button !== 0)) return;
    const hit = pick(e.clientX, e.clientY);
    if (!hit) return;
    if (!pending) { pending = { a: hit.p, dot: makeDot(hit.p) }; }
    else finalize(pending.a, hit.p);
    hoverPt = null; updatePreview(); requestRender();
  }
  function onCancel(e) { active.delete(e.pointerId); down = null; }
  let raf = 0, lastMove = null, lastPick = 0;
  function onMove(e) {
    if (!enabled || e.pointerType === "touch") return;
    lastMove = [e.clientX, e.clientY];
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const now = performance.now(); if (now - lastPick < 45 || !lastMove || down && Math.hypot(lastMove[0] - down[0], lastMove[1] - down[1]) > CLICK_PX) return;
      lastPick = now;
      const hit = pick(lastMove[0], lastMove[1]);
      hoverPt = hit;
      updatePreview(); requestRender();
    });
  }
  function onKey(e) { if (enabled && e.key === "Escape" && pending) { cancelPending(); requestRender(); } }
  function onLeave() { if (!enabled) return; hoverPt = null; updatePreview(); requestRender(); }
  domElement.addEventListener("pointerdown", onDown);
  domElement.addEventListener("pointerup", onUp);
  domElement.addEventListener("pointercancel", onCancel);
  domElement.addEventListener("pointermove", onMove);
  domElement.addEventListener("pointerleave", onLeave);
  window.addEventListener("keydown", onKey);

  function updatePreview() {
    snapRing.visible = !!(enabled && hoverPt && hoverPt.snapped);
    if (snapRing.visible) snapRing.position.copy(hoverPt.p);
    const show = !!(enabled && pending && hoverPt);
    preview.visible = show;
    if (show) { setLine(preview, pending.a, hoverPt.p); labelText(previewLabel, pending.a, hoverPt.p); }
    else previewLabel.style.display = "none";
  }
  function finalize(a, b) {
    if (a.distanceTo(b) < 0.02) { cancelPending(); return; }
    const line = makeLine(lineMat); setLine(line, a, b); group.add(line);
    const dots = [pending.dot, makeDot(b)];
    const label = makeLabel(); labelText(label, a, b);
    done.push({ a: a.clone(), b: b.clone(), line, dots, label });
    pending = null;
    while (done.length > MAX) removeOne(done.shift());
  }
  function removeOne(m) {
    group.remove(m.line); m.line.geometry.dispose();
    for (const d of m.dots) group.remove(d);
    m.label.remove();
  }
  function cancelPending() { if (pending) { group.remove(pending.dot); pending = null; } hoverPt = null; updatePreview(); }

  // ── per-frame: labels, screen-constant dots/ring, line resolution ──
  const v = new THREE.Vector3();
  function place(el, p) {
    const w = domElement.clientWidth, h = domElement.clientHeight;
    v.copy(p).project(camera);
    // behind the camera or far off screen → hide
    if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) { el.style.display = "none"; return; }
    el.style.display = "";
    el.style.left = `${(v.x * 0.5 + 0.5) * w}px`; el.style.top = `${(-v.y * 0.5 + 0.5) * h}px`;
  }
  const scaleFor = (p) => Math.max(0.05, camera.position.distanceTo(p) * 0.0065);
  function update() {
    const w = domElement.clientWidth || 1, h = domElement.clientHeight || 1;
    if (lineMat.resolution.x !== w || lineMat.resolution.y !== h) { lineMat.resolution.set(w, h); previewMat.resolution.set(w, h); }
    for (const m of done) {
      place(m.label, tmp.copy(m.a).add(m.b).multiplyScalar(0.5));
      for (const d of m.dots) d.scale.setScalar(scaleFor(d.position));
    }
    if (pending) pending.dot.scale.setScalar(scaleFor(pending.dot.position));
    if (preview.visible && pending && hoverPt) place(previewLabel, tmp.copy(pending.a).add(hoverPt.p).multiplyScalar(0.5));
    else previewLabel.style.display = "none";
    if (snapRing.visible) { snapRing.scale.setScalar(scaleFor(snapRing.position) * 1.9); snapRing.quaternion.copy(camera.quaternion); }
  }

  return {
    group,
    setEnabled(on) {
      enabled = !!on;
      domElement.style.cursor = enabled ? "crosshair" : "";
      if (!enabled) cancelPending();
      requestRender();
    },
    isEnabled: () => enabled,
    clear() { cancelPending(); while (done.length) removeOne(done.pop()); requestRender(); },
    update,
    count: () => done.length,
    dispose() {
      this.clear();
      domElement.removeEventListener("pointerdown", onDown); domElement.removeEventListener("pointerup", onUp);
      domElement.removeEventListener("pointercancel", onCancel); domElement.removeEventListener("pointermove", onMove);
      domElement.removeEventListener("pointerleave", onLeave); window.removeEventListener("keydown", onKey);
      if (raf) cancelAnimationFrame(raf);
      previewLabel.remove(); preview.geometry.dispose();
      for (const x of [lineMat, previewMat, dotMat, ringMat, dotGeo, ringGeo]) x.dispose();
      if (group.parent) group.parent.remove(group);
      domElement.style.cursor = "";
    },
  };
}
