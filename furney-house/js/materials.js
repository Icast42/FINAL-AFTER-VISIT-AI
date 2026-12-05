// Material studio: preview finishes, colors and photographed materials on the one model.
// Previews never overwrite the approved design: "Restore approved" puts every surface back, and saved options are
// proposals (stored as design options for the change-order log), not drawing changes.
import * as THREE from "three";

const KEY = "furney.materialOptions.v1";
const store = {
  get() { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return store.mem || []; } },
  set(v) { store.mem = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode: memory only */ } },
  mem: null,
};

// surfaces a client can restyle, with what the plans say about each (approved spec)
const SURFACES = [
  { id: "stone", mats: ["stone"], label: "Exterior & interior stone", spec: "Chopped Texas limestone veneer (sheets 5–6; interior 'STONE WALL' callouts on sheet 3)", tile: 8 },
  { id: "siding", mats: ["siding"], label: "Wood siding", spec: "Vertical wood siding (elevations, sheets 5–6)", tile: 8 },
  { id: "wood", mats: ["wood"], label: "Wood floors", spec: "Wood flooring where the finish schedule says WOOD (sheets 3–4); species not specified", tile: 6 },
  { id: "tileFloor", mats: ["tileFloor"], label: "Tile floors", spec: "Tile where the finish schedule says TILE (sheets 3–4); product not specified", tile: 4 },
  { id: "cab", mats: ["cab", "vanity"], label: "Cabinetry", spec: "Light rift oak per the kitchen perspective (sheet 2); door style not specified", tile: 3 },
  { id: "counter", mats: ["counter"], label: "Countertops", spec: "Not specified on the plans", tile: 6 },
  { id: "drywall", mats: ["drywall", "ceil"], label: "Interior paint", spec: "Not specified on the plans", tile: 8 },
  { id: "tile", mats: ["tile"], label: "Roof tile", spec: "Flat concrete tile (roof plan, sheet 7)", tile: 8 },
  { id: "metal", mats: ["metal"], label: "Metal roof", spec: "Standing-seam metal (roof plan, sheet 7)", tile: 8 },
  { id: "ceilWood", mats: ["ceilWood", "beam"], label: "Wood ceilings & beams", spec: "WOOD T&G ceilings where tagged (sheets 3–4)", tile: 8 },
];
// how finishes behave: roughness / metalness / clearcoat-like sheen
const FINISHES = {
  natural: { label: "Natural", rough: null, metal: null },
  polished: { label: "Polished", rough: 0.12, metal: 0.02 },
  honed: { label: "Honed", rough: 0.42, metal: 0 },
  brushed: { label: "Brushed", rough: 0.55, metal: 0.05 },
  textured: { label: "Textured", rough: 0.92, metal: 0 },
  smooth: { label: "Smooth-faced", rough: 0.6, metal: 0 },
};

export function createMaterialStudio({ H, requestRender, toast, esc, onSaved, onCompare }) {
  const orig = new Map(); // material → snapshot of the approved look
  const snap = (m) => { if (!orig.has(m)) orig.set(m, { color: m.color.clone(), map: m.map, rough: m.roughness, metal: m.metalness }); };
  const matsOf = (s) => s.mats.map((k) => H.M[k]).filter(Boolean);
  const active = {}; // surface id → { finish, color, photo, tile }

  function apply(id) {
    const s = SURFACES.find((x) => x.id === id), a = active[id]; if (!s) return;
    for (const m of matsOf(s)) {
      snap(m); const o = orig.get(m);
      m.color.copy(a && a.color ? new THREE.Color(a.color) : o.color);
      if (a && a.photoTex) m.map = a.photoTex; else m.map = o.map;
      const f = FINISHES[(a && a.finish) || "natural"];
      m.roughness = f.rough == null ? o.rough : f.rough; m.metalness = f.metal == null ? o.metal : f.metal;
      m.needsUpdate = true;
    }
    requestRender();
  }
  function restore(id) { delete active[id]; apply(id); }
  function restoreAll() { for (const s of SURFACES) restore(s.id); }

  function photo(id, file, tileFt) {
    return new Promise((res, rej) => {
      if (!file || !/^image\//.test(file.type)) return rej(new Error("Choose an image file"));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        // downscale to ≤1024 so phone photos do not blow up GPU memory
        const k = Math.min(1, 1024 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.max(4, Math.round(img.width * k)); c.height = Math.max(4, Math.round(img.height * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
        const ft = Math.max(0.25, +tileFt || 2), asp = c.height / c.width; t.repeat.set(1 / ft, 1 / (ft * asp)); t.userData.ft = [ft, ft * asp];
        active[id] = { ...(active[id] || {}), photoTex: t, photoName: file.name, tile: ft, color: "#ffffff" };
        apply(id); res(t);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Could not read that image")); };
      img.src = url;
    });
  }

  /* ── panel ── */
  const el = document.createElement("div"); el.className = "mstudio card"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Material studio");
  document.body.appendChild(el);
  let cur = SURFACES[0].id;
  function render() {
    const s = SURFACES.find((x) => x.id === cur), a = active[cur] || {};
    const saved = store.get();
    el.innerHTML = `<div class="ms-h"><b>Material studio</b><span class="muted small">Preview only · approved specs are unchanged until you approve a change order</span><button type="button" class="x" data-ms="close" aria-label="Close">✕</button></div>
      <label class="field sm"><span>Surface</span><select data-ms="surface">${SURFACES.filter((x) => matsOf(x).length).map((x) => `<option value="${x.id}" ${x.id === cur ? "selected" : ""}>${esc(x.label)}${active[x.id] ? " •" : ""}</option>`).join("")}</select></label>
      <div class="muted small">Approved: ${esc(s.spec)}</div>
      <div class="ms-l">Finish</div><div class="seg wrap">${Object.entries(FINISHES).map(([k, f]) => `<button type="button" data-fin="${k}" aria-pressed="${(a.finish || "natural") === k}">${f.label}</button>`).join("")}</div>
      <div class="ms-row"><label class="field sm"><span>Tint</span><input type="color" data-ms="color" value="${a.color || "#ffffff"}"></label>
        <label class="field sm"><span>Photo of the real material</span><input type="file" accept="image/*" data-ms="file"></label>
        <label class="field sm"><span>Photo covers (ft)</span><input type="number" min="0.25" max="20" step="0.25" value="${a.tile || s.tile / 4}" data-ms="tile"></label></div>
      ${a.photoName ? `<div class="muted small">Using photo: ${esc(a.photoName)} · scale ${a.tile}' per photo width</div>` : ""}
      <div class="ms-row"><button type="button" class="chip sm" data-ms="restore">Restore approved (this surface)</button><button type="button" class="chip sm" data-ms="restoreAll">Restore all</button><button type="button" class="chip sm" data-ms="save">Save as design option</button><button type="button" class="chip sm" data-ms="compare">Before / after slider</button></div>
      ${saved.length ? `<div class="ms-l">Saved design options</div><ul class="ms-saved">${saved.slice(-8).reverse().map((o, i) => `<li><span>${esc(o.name)}</span><span class="muted small">${esc(o.at.slice(0, 16).replace("T", " "))}</span><button type="button" class="link" data-apply="${saved.length - 1 - i}">Preview</button></li>`).join("")}</ul>` : ""}
      <p class="muted small">Pricing does not change from a preview. A material change affects cost only when it is entered as a change order in the Workspace (Design Revisions &amp; Change Orders), where it is priced as an allowance until a supplier quote is entered.</p>`;
  }
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.fin) { active[cur] = { ...(active[cur] || {}), finish: b.dataset.fin }; apply(cur); render(); return; }
    if (b.dataset.apply != null) {
      const o = store.get()[+b.dataset.apply]; if (!o) return; restoreAll();
      for (const [id, v] of Object.entries(o.surfaces)) { active[id] = { finish: v.finish, color: v.color }; apply(id); }
      toast(`Previewing "${o.name}"${Object.values(o.surfaces).some((v) => v.photoName) ? " (photos are not stored; re-upload to see them)" : ""}`); render(); return;
    }
    const k = b.dataset.ms;
    if (k === "close") close();
    else if (k === "compare") { if (onCompare) onCompare(); }
    else if (k === "restore") { restore(cur); render(); }
    else if (k === "restoreAll") { restoreAll(); render(); toast("All surfaces back to the approved design"); }
    else if (k === "save") {
      const surf = Object.fromEntries(Object.entries(active).map(([id, v]) => [id, { finish: v.finish || "natural", color: v.color || null, photoName: v.photoName || null, tile: v.tile || null }]));
      if (!Object.keys(surf).length) { toast("Change a surface first"); return; }
      const name = Object.entries(surf).map(([id, v]) => `${SURFACES.find((x) => x.id === id).label}: ${FINISHES[v.finish].label}${v.photoName ? " · photo" : ""}${v.color && v.color !== "#ffffff" ? " · tint " + v.color : ""}`).join("; ");
      const all = store.get(); all.push({ name, at: new Date().toISOString(), surfaces: surf, status: "proposed" }); store.set(all);
      toast("Saved as a proposed design option"); if (onSaved) onSaved(all[all.length - 1]); render();
    }
  });
  el.addEventListener("change", async (e) => {
    const t = e.target, k = t.dataset.ms;
    if (k === "surface") { cur = t.value; render(); }
    else if (k === "color") { active[cur] = { ...(active[cur] || {}), color: t.value }; apply(cur); }
    else if (k === "tile") { const a = active[cur]; if (a && a.photoTex) { const ft = Math.max(0.25, +t.value || 2), asp = a.photoTex.userData.ft[1] / a.photoTex.userData.ft[0]; a.tile = ft; a.photoTex.repeat.set(1 / ft, 1 / (ft * asp)); a.photoTex.userData.ft = [ft, ft * asp]; requestRender(); render(); } }
    else if (k === "file") { try { await photo(cur, t.files[0], el.querySelector("[data-ms=tile]").value); render(); toast("Photo applied at real-world scale"); } catch (err) { toast(err.message); } }
  });
  el.addEventListener("input", (e) => { if (e.target.dataset.ms === "color") { active[cur] = { ...(active[cur] || {}), color: e.target.value }; apply(cur); } });
  const onKey = (e) => { if (e.key === "Escape" && !el.hidden) close(); };
  addEventListener("keydown", onKey);
  // draw a frame with the approved look, then put the preview back (before/after slider)
  function withApproved(fn) {
    const saved = [];
    for (const [m, o] of orig) { saved.push([m, m.color.clone(), m.map, m.roughness, m.metalness]); m.color.copy(o.color); m.map = o.map; m.roughness = o.rough; m.metalness = o.metal; }
    try { fn(); } finally { for (const [m, c, map, r, mt] of saved) { m.color.copy(c); m.map = map; m.roughness = r; m.metalness = mt; } }
  }
  const changed = () => Object.keys(active).length > 0;
  function open(id) { if (id) cur = id; render(); el.hidden = false; }
  function close() { el.hidden = true; }
  return { withApproved, changed, open, close, el, restoreAll, active, SURFACES, FINISHES, options: () => store.get() };
}
