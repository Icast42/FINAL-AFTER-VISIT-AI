// Furney twin — Architectural Intelligence Center.
// Reads data/advice.json (house-specific recommendations: architectural review, value engineering, homeowner
// experience) and lets the team accept / reject / defer, comment, see each item in 3D, and print an approved-changes
// report with the budget impact. Rules kept here:
//  · The approved drawings and the model are never changed. "Show me" adds a separate overlay group to the scene
//    (never to H.root) and removes it on Clear; Original/Proposed only hides or shows that overlay.
//  · Prices come only from advice.json ranges; null means "not priced" and is never counted as zero.
//  · Decisions and comments are kept in an append-only log in this browser, with who and when.
import * as THREE from "three";

const K = { log: "furney.adv.log.v1", comments: "furney.adv.comments.v1", author: "furney.adv.author", stage: "furney.adv.stage" };
const GROUPS = { A: "Architectural review", B: "Value engineering", C: "Homeowner experience" };
const CLASSES = { "no-impact": "No design impact", "minor-change": "Minor design change", "major-change": "Major design change", "invest-to-save": "Invest to save" };
const URG = ["before-foundation", "before-framing", "before-rough-in", "before-drywall", "before-finishes", "anytime"];
const URG_LABEL = { "before-foundation": "Before foundation", "before-framing": "Before framing", "before-rough-in": "Before rough-in", "before-drywall": "Before drywall", "before-finishes": "Before finishes", anytime: "Anytime" };
// construction stage reached → which urgency windows have closed (index into URG; anytime never closes)
const STAGES = [["", "Stage not set"], ["0", "Pre-construction"], ["1", "Foundation poured"], ["2", "Framed / dried in"], ["3", "Rough-ins complete"], ["4", "Drywall hung"], ["5", "Finishes underway"]];
const STATUS = { accept: "Accepted", reject: "Rejected", defer: "Deferred", reset: "Proposed" };
const BEN = { comfort: "Comfort", energy: "Energy", durability: "Durability", safety: "Safety", code: "Code", cost: "Cost", resale: "Resale", convenience: "Convenience" };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (v) => (v < 0 ? "−$" : "$") + Math.round(Math.abs(v)).toLocaleString("en-US");
const sgn = (v) => (v > 0 ? "+" : "") + usd(v);
const fmtTs = (ts) => { try { return new Date(ts).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }); } catch { return ts; } };
const today = () => new Date().toISOString().slice(0, 10);
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function makeStore() {
  const mem = {}; let ok = true;
  try { localStorage.setItem("__furney_adv_probe", "1"); localStorage.removeItem("__furney_adv_probe"); } catch { ok = false; }
  return {
    ok: () => ok,
    get(k, d) { if (k in mem) return JSON.parse(JSON.stringify(mem[k])); try { const r = localStorage.getItem(k); if (r != null) return JSON.parse(r); } catch { /* fall back */ } return d; },
    set(k, v) { mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch { ok = false; } },
  };
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export const costKind = (c) => (c.low == null || c.high == null ? "unpriced" : c.low === 0 && c.high === 0 ? "zero" : c.high <= 0 ? "savings" : c.low < 0 ? "mixed" : "investment");
export const costText = (c) => {
  const k = costKind(c);
  if (k === "unpriced") return "Not priced — needs a quote";
  if (k === "zero") return "$0 (no added cost)";
  if (c.low === c.high) return sgn(c.low);
  return `${sgn(c.low)} to ${sgn(c.high)}`;
};

export function createAdvice(ctx) {
  const store = makeStore();
  let DATA = null, loading = null;
  const ui = { group: "all", cat: "all", cost: "all", ben: "all", urg: "all", rev: "all", status: "all", q: "", view: "cards" };
  let overlay = null, cur = null, mode = "proposed";

  /* ── data ── */
  function load() {
    if (DATA) return Promise.resolve(DATA);
    if (!loading) loading = fetch("data/advice.json?v=1", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("advice.json " + r.status); return r.json(); }).then((d) => (DATA = d));
    return loading;
  }
  const items = () => (DATA ? DATA.items : []);
  const byId = (id) => items().find((x) => x.id === id);

  /* ── decision log (append-only) and comments ── */
  const log = () => store.get(K.log, []);
  const author = () => store.get(K.author, "");
  function askAuthor() {
    let a = author();
    if (a) return a;
    let v = null;
    try { v = prompt("Your name for the decision log (stored in this browser):", ""); } catch { v = null; }
    v = (v || "").trim().slice(0, 60);
    if (!v) return null;
    store.set(K.author, v); return v;
  }
  function decide(id, action, note = "") {
    const it = byId(id); if (!it || !(action in STATUS)) return null;
    const who = askAuthor(); if (!who) { ctx.toast && ctx.toast("A name is required to record a decision"); return null; }
    const e = { id: uid(), ts: new Date().toISOString(), item: id, title: it.title, action, who, role: ctx.roleLabel ? ctx.roleLabel() : "", note };
    const L = log(); L.push(e); store.set(K.log, L);
    try { ctx.record && ctx.record({ kind: "adv", ref: "adv-" + id, title: `${id} ${it.title}`, action, note: `${who}${note ? " — " + note : ""}` }); } catch { /* workspace log is optional */ }
    return e;
  }
  function statusOf(id) {
    const last = [...log()].reverse().find((e) => e.item === id && e.action in STATUS);
    return last ? STATUS[last.action] : "Proposed";
  }
  const comments = (id) => (store.get(K.comments, {})[id] || []);
  function addComment(id, text) {
    const t = String(text || "").trim().slice(0, 1000); if (!t) return null;
    const who = askAuthor(); if (!who) return null;
    const C = store.get(K.comments, {}); const c = { ts: new Date().toISOString(), who, text: t };
    (C[id] = C[id] || []).push(c); store.set(K.comments, C);
    const L = log(); L.push({ id: uid(), ts: c.ts, item: id, title: byId(id)?.title || id, action: "comment", who, role: ctx.roleLabel ? ctx.roleLabel() : "", note: t }); store.set(K.log, L);
    return c;
  }
  const stage = () => store.get(K.stage, "");
  const passed = (it) => { const s = stage(); if (s === "") return false; const u = URG.indexOf(it.urgency); return u < 5 && +s > u; };

  /* ── budget ── */
  function budget() {
    const { opt, tier } = ctx.st(); const R = ctx.price(opt);
    const base = R.total[tier], direct = R.direct[tier], k = direct ? base / direct : 1;
    const acc = items().filter((it) => statusOf(it.id) === "Accepted");
    const priced = acc.filter((it) => costKind(it.cost) !== "unpriced"), unpriced = acc.filter((it) => costKind(it.cost) === "unpriced");
    const lo = priced.reduce((s, it) => s + it.cost.low, 0), hi = priced.reduce((s, it) => s + it.cost.high, 0);
    return { tier, base, direct, k, acc, priced, unpriced, lo, hi, adjLo: base + lo * k, adjHi: base + hi * k };
  }

  /* ── filters ── */
  function filtered() {
    const q = ui.q.trim().toLowerCase();
    return items().filter((it) =>
      (ui.group === "all" || it.group === ui.group) &&
      (ui.cat === "all" || it.category === ui.cat) &&
      (ui.cost === "all" || costKind(it.cost) === ui.cost || (ui.cost === "investment" && costKind(it.cost) === "mixed")) &&
      (ui.ben === "all" || (it.benefitTags || []).includes(ui.ben)) &&
      (ui.urg === "all" || it.urgency === ui.urg) &&
      (ui.rev === "all" || (ui.rev === "yes" ? needsReview(it) : !needsReview(it))) &&
      (ui.status === "all" || statusOf(it.id) === ui.status) &&
      (!q || [it.id, it.title, it.existing, it.proposed, it.category].join(" ").toLowerCase().includes(q)));
  }
  const ENG = /engineer|official|code|energy/i;
  const needsReview = (it) => (it.review || []).some((r) => ENG.test(r));

  /* ── 3D overlay (never touches H.root) ── */
  function labelSprite(text, color) {
    const c = document.createElement("canvas"), g = c.getContext("2d"), fs = 34;
    g.font = `600 ${fs}px Inter, system-ui, sans-serif`;
    const w = Math.ceil(g.measureText(text).width) + 36; c.width = w; c.height = fs + 26;
    g.font = `600 ${fs}px Inter, system-ui, sans-serif`;
    g.fillStyle = "rgba(7,10,18,.86)"; g.strokeStyle = color; g.lineWidth = 4;
    const r = 14; g.beginPath(); g.moveTo(r, 2); g.lineTo(w - r, 2); g.quadraticCurveTo(w - 2, 2, w - 2, r); g.lineTo(w - 2, c.height - r); g.quadraticCurveTo(w - 2, c.height - 2, w - r, c.height - 2); g.lineTo(r, c.height - 2); g.quadraticCurveTo(2, c.height - 2, 2, c.height - r); g.lineTo(2, r); g.quadraticCurveTo(2, 2, r, 2); g.fill(); g.stroke();
    g.fillStyle = "#E9EDF7"; g.textBaseline = "middle"; g.fillText(text, 18, c.height / 2 + 1);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true }));
    const h = 2.2; s.scale.set((h * w) / c.height, h, 1); s.renderOrder = 1001; return s;
  }
  function buildOverlay(it) {
    const g = new THREE.Group(); g.name = "advice-overlay"; g.userData.adviceId = it.id;
    const v = it.visual || { type: "marker" }, color = new THREE.Color(v.color || "#19C3E6"), lvl = it.loc.lvl;
    const base = lvl === 2 ? (ctx.H.FFL2 || 12.5) : 0;
    const label = v.label || it.title;
    if (v.type === "box" && Array.isArray(v.r)) {
      const [x0, y0, x1, y1] = v.r, z0 = v.z0 ?? 0, z1 = v.z1 ?? 9;
      const geo = new THREE.BoxGeometry(Math.max(0.2, x1 - x0), Math.max(0.1, z1 - z0), Math.max(0.2, y1 - y0));
      const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 }));
      for (const o of [fill, edges]) { o.position.set((x0 + x1) / 2, base + (z0 + z1) / 2, (y0 + y1) / 2); o.renderOrder = 1000; g.add(o); }
      const s = labelSprite(label, "#" + color.getHexString()); s.position.set((x0 + x1) / 2, base + z1 + 2.4, (y0 + y1) / 2); g.add(s);
    } else {
      const { x, y } = it.loc, h = v.h || 6;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, h, 10), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 }));
      pole.position.set(x, base + h / 2, y);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.7, 20, 14), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true }));
      head.position.set(x, base + h + 0.7, y);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.4, 2.0, 40), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.85 }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, base + 0.15, y);
      for (const o of [pole, head, ring]) { o.renderOrder = 1000; g.add(o); }
      const s = labelSprite(label, "#" + color.getHexString()); s.position.set(x, base + h + 3.2, y); g.add(s);
    }
    g.traverse((o) => { o.raycast = () => {}; }); // overlay is never pickable
    return g;
  }
  function disposeOverlay() {
    if (!overlay) return;
    overlay.parent && overlay.parent.remove(overlay);
    overlay.traverse((o) => { o.geometry && o.geometry.dispose(); if (o.material) { o.material.map && o.material.map.dispose(); o.material.dispose(); } });
    overlay = null;
  }
  const rr = () => ctx.requestRender && ctx.requestRender();
  function setMode(m) {
    mode = m === "original" ? "original" : "proposed";
    if (!cur) return;
    if (overlay) overlay.visible = mode === "proposed";
    if (mode === "original") { ctx.clearHighlight && ctx.clearHighlight(); }
    else if (cur.keys && cur.keys.length && ctx.highlight) ctx.highlight(cur.keys, `${cur.id} · ${cur.title}`);
    syncBar(); rr();
  }
  function showMe(id) {
    const it = byId(id); if (!it) return false;
    disposeOverlay(); cur = it; mode = "proposed";
    ctx.close && ctx.close();
    const { x, y, lvl } = it.loc;
    if (ctx.flyRoom) ctx.flyRoom([x, y, lvl]);
    if (it.keys && it.keys.length && ctx.highlight) ctx.highlight(it.keys, `${it.id} · ${it.title}`);
    else if (ctx.clearHighlight) ctx.clearHighlight();
    overlay = buildOverlay(it);
    if (ctx.scene) ctx.scene.add(overlay);
    syncBar(); rr();
    return true;
  }
  function clear3D() {
    disposeOverlay(); cur = null; mode = "proposed";
    ctx.clearHighlight && ctx.clearHighlight();
    syncBar(); rr();
  }

  /* floating bar on the 3D view */
  const bar = document.createElement("div");
  bar.className = "adv-bar"; bar.hidden = true; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Recommendation shown in 3D");
  document.body.appendChild(bar);
  function syncBar() {
    if (!cur) { bar.hidden = true; bar.innerHTML = ""; return; }
    bar.hidden = false;
    bar.innerHTML = `<div class="adv-bar-t"><span class="adv-id">${esc(cur.id)}</span><b>${esc(cur.title)}</b></div>
      <div class="adv-seg" role="group" aria-label="Compare"><button type="button" data-advbar="original" aria-pressed="${mode === "original"}">Original</button><button type="button" data-advbar="proposed" aria-pressed="${mode === "proposed"}">Proposed</button></div>
      <button type="button" class="adv-bb" data-advbar="back">Back to item</button><button type="button" class="adv-bb" data-advbar="clear" aria-label="Clear the recommendation overlay">Clear ✕</button>
      <p class="adv-bar-n">Overlay only — the approved model is unchanged.</p>`;
  }
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-advbar]"); if (!b) return;
    const a = b.dataset.advbar;
    if (a === "original" || a === "proposed") setMode(a);
    else if (a === "clear") clear3D();
    else if (a === "back") { const id = cur && cur.id; ctx.openArch && ctx.openArch(id); }
  });

  /* ── rendering ── */
  const chips = (key, opts, counts) => `<div class="adv-f" role="group" aria-label="${esc(key)}">${opts.map(([v, l]) => `<button type="button" class="ws-chip" data-adv="filter" data-k="${key}" data-v="${esc(v)}" aria-pressed="${ui[key] === v}">${esc(l)}${counts ? ` <span>${counts(v)}</span>` : ""}</button>`).join("")}</div>`;
  const sel = (key, label, opts) => `<label>${esc(label)}<select data-adv-in="${key}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${ui[key] === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  function locText(it) {
    const { x, y, lvl } = it.loc;
    const r = ctx.H.roomAt ? ctx.H.roomAt(x, y, lvl) : null;
    return r && r.name ? `${r.name} · L${lvl}` : lvl === 2 ? "Second floor" : "Site / exterior";
  }
  function card(it) {
    const s = statusOf(it.id), cm = comments(it.id), hist = log().filter((e) => e.item === it.id);
    const ck = costKind(it.cost), c = it.cost;
    const f = (label, v, cls = "") => (v ? `<div class="${cls}"><dt>${label}</dt><dd>${v}</dd></div>` : "");
    const rv = needsReview(it);
    const late = passed(it);
    return `<article class="ws-rec adv-card${late ? " late" : ""}" id="adv-${esc(it.id)}" data-advid="${esc(it.id)}">
      <header><span class="adv-id">${esc(it.id)}</span><span class="ws-cat">${esc(GROUPS[it.group])} · ${esc(it.category)}</span>${it.class ? `<span class="ws-tag guide">${esc(CLASSES[it.class] || it.class)}</span>` : ""}${rv ? `<span class="ws-tag warn" title="Structural, civil, mechanical or code-sensitive: needs professional review">Review required</span>` : ""}<span class="ws-status s-${s.toLowerCase()}">${esc(s)}</span></header>
      <h3>${esc(it.title)}</h3>
      <div class="adv-cost ${ck}"><b>${esc(costText(c))}</b> <span class="muted small">${ck === "unpriced" ? "" : `direct cost · priced ${esc(c.priced || "—")} · `}confidence ${esc(c.confidence)}</span></div>
      <div class="ws-loc"><span class="ws-locl">Location</span> ${esc(locText(it))}<span class="ws-locl">Window</span> <span class="adv-urg${late ? " late" : ""}">${esc(URG_LABEL[it.urgency])}${late ? " · may have passed" : ""}</span></div>
      <dl class="ws-dl">
        ${f("What the plans show now", esc(it.existing))}
        ${f("Proposed", esc(it.proposed))}
        ${f("Why", esc(it.reasoning))}
        ${f("Benefit", esc(it.benefit) + ((it.benefitTags || []).length ? `<div class="adv-tags">${it.benefitTags.map((t) => `<span class="ws-tag">${esc(BEN[t] || t)}</span>`).join("")}</div>` : ""))}
        ${f("Cost basis", esc(c.basis))}
        ${f("Construction", esc(it.construction))}
        ${f("Review / approvals", (it.review || []).map(esc).join(" · "))}
        ${f("Estimate lines", (it.keys || []).length ? it.keys.map((k) => `<code>${esc(k)}</code>`).join(" ") : "")}
      </dl>
      ${it.refs && it.refs.length ? `<div class="adv-refs"><span class="ws-locl">References</span><ul>${it.refs.map((r) => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a> <span class="muted small">${esc(r.publisher)}</span></li>`).join("")}</ul></div>` : `<div class="adv-refs"><span class="ws-locl">References</span> <span class="muted small">None — based on the plan set and estimate only.</span></div>`}
      <div class="ws-act adv-act" role="group" aria-label="Decision">
        ${["accept", "reject", "defer"].map((a) => `<button type="button" class="ws-btn sm ${a}" data-adv="decide" data-a="${a}" aria-pressed="${STATUS[a] === s}">${{ accept: "Accept", reject: "Reject", defer: "Defer" }[a]}</button>`).join("")}
        ${s !== "Proposed" ? `<button type="button" class="ws-btn sm ghost" data-adv="decide" data-a="reset">Reset</button>` : ""}
        <span class="adv-sp"></span>
        <button type="button" class="ws-btn sm primary" data-adv="show">Show me</button>
        <button type="button" class="ws-btn sm ghost" data-adv="comment">Comment</button>
        <button type="button" class="ws-btn sm ghost" data-adv="link">Copy link</button>
      </div>
      <form class="adv-cform" data-adv-form="comment" hidden><label>Comment<textarea name="t" rows="2" maxlength="1000" required></textarea></label><div class="ws-row"><button type="submit" class="ws-btn sm primary">Add comment</button><button type="button" class="ws-btn sm ghost" data-adv="comment-cancel">Cancel</button></div></form>
      ${cm.length ? `<div class="adv-comments"><span class="ws-locl">Comments (${cm.length})</span><ol>${cm.map((x) => `<li><b>${esc(x.who)}</b> <span class="muted small">${esc(fmtTs(x.ts))}</span><div>${esc(x.text)}</div></li>`).join("")}</ol></div>` : ""}
      ${hist.length ? `<details class="ws-hist"><summary>History (${hist.length})</summary><ol>${hist.map((d) => `<li><b>${esc(STATUS[d.action] || (d.action === "comment" ? "Comment" : d.action))}</b> · ${esc(d.who)} · ${esc(fmtTs(d.ts))}${d.note && d.action !== "comment" ? ` — ${esc(d.note)}` : ""}</li>`).join("")}</ol></details>` : ""}
    </article>`;
  }
  function budgetBlock() {
    const B = budget(), m = ctx.money || usd;
    return `<div class="ws-kpis adv-kpis">
      <div class="ws-kpi"><span>Base estimate (${["low", "typical", "high"][B.tier]} tier)</span><b data-adv-base>${esc(m(B.base))}</b><em>Same total as the estimate panel · ${usd(B.base)}</em></div>
      <div class="ws-kpi"><span>Accepted items · direct cost</span><b>${B.priced.length ? `${sgn(B.lo)} to ${sgn(B.hi)}` : "$0"}</b><em>${B.acc.length} accepted · ${B.priced.length} priced${B.unpriced.length ? ` · <span class="adv-warn">${B.unpriced.length} not priced</span>` : ""}</em></div>
      <div class="ws-kpi hero"><span>Adjusted estimate with accepted items</span><b data-adv-adj>${esc(m(B.adjLo))} – ${esc(m(B.adjHi))}</b><em>${usd(B.adjLo)} to ${usd(B.adjHi)} · accepted costs carried through the estimate markups (×${B.k.toFixed(3)}: GC, contingency, fees as set)${B.unpriced.length ? ` · excludes ${B.unpriced.length} unpriced item${B.unpriced.length > 1 ? "s" : ""}` : ""}</em></div>
    </div>`;
  }
  function inner() {
    if (!DATA) return `<p class="muted">Loading recommendations…</p>`;
    const all = items(), L = filtered();
    const cats = [...new Set(all.map((x) => x.category))].sort();
    const cnt = (k) => (v) => (v === "all" ? all.length : all.filter((it) => (k === "group" ? it.group === v : statusOf(it.id) === v)).length);
    const late = all.filter((it) => passed(it) && statusOf(it.id) === "Proposed").length;
    const who = author();
    return `
      <div class="ws-note-b adv-disc"><b>Recommendations only.</b> ${esc(DATA.meta.disclaimer)}</div>
      ${budgetBlock()}
      <div class="adv-top">
        <div class="adv-who">${who ? `Recording as <b>${esc(who)}</b> <button type="button" class="ws-btn sm ghost" data-adv="author">Change</button>` : `<button type="button" class="ws-btn sm" data-adv="author">Set your name</button> <span class="muted small">Decisions and comments are signed with it.</span>`}</div>
        <label class="adv-stage">Current construction stage <select data-adv-stage>${STAGES.map(([v, l]) => `<option value="${v}" ${stage() === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        <div class="ws-row adv-out">
          <button type="button" class="ws-btn primary" data-adv="report">Approved changes report</button>
          <button type="button" class="ws-btn" data-adv="csv">CSV of accepted</button>
          <button type="button" class="ws-btn ghost" data-adv="json">Export all (JSON)</button>
          <button type="button" class="ws-btn ghost" data-adv="logview">Decision log</button>
        </div>
      </div>
      ${late ? `<p class="adv-latemsg">${late} open item${late > 1 ? "s have" : " has"} a window that may already have passed at this stage — check with the builder before deciding.</p>` : ""}
      ${chips("group", [["all", "All groups"], ["A", GROUPS.A], ["B", GROUPS.B], ["C", GROUPS.C]], cnt("group"))}
      ${chips("status", [["all", "Any status"], ["Proposed", "Proposed"], ["Accepted", "Accepted"], ["Rejected", "Rejected"], ["Deferred", "Deferred"]], cnt("status"))}
      <div class="ws-tools adv-tools">
        <label class="ws-search">Search<input type="search" data-adv-in="q" value="${esc(ui.q)}" placeholder="Title, condition, ID…"></label>
        ${sel("cat", "Category", [["all", "All categories"], ...cats.map((c) => [c, c])])}
        ${sel("cost", "Cost", [["all", "Any cost"], ["savings", "Savings"], ["investment", "Added cost"], ["zero", "No cost"], ["unpriced", "Not priced"]])}
        ${sel("ben", "Benefit", [["all", "Any benefit"], ...Object.entries(BEN)])}
        ${sel("urg", "Urgency", [["all", "Any time"], ...URG.map((u) => [u, URG_LABEL[u]])])}
        ${sel("rev", "Review", [["all", "Any"], ["yes", "Review required"], ["no", "No engineering review"]])}
        ${ui.group !== "all" || ui.status !== "all" || ui.cat !== "all" || ui.cost !== "all" || ui.ben !== "all" || ui.urg !== "all" || ui.rev !== "all" || ui.q ? `<button type="button" class="ws-btn sm ghost" data-adv="reset-filters">Clear filters</button>` : ""}
      </div>
      <p class="muted small adv-count">${L.length} of ${all.length} recommendations · compiled ${esc(DATA.meta.compiled)} · ${esc(DATA.meta.pricingNote)}</p>
      <div class="ws-recs adv-recs">${L.map(card).join("") || `<p class="muted">No recommendations match these filters.</p>`}</div>
      <p class="muted small adv-refnote">${esc(DATA.meta.refsNote)} ${esc(DATA.meta.stageNote)}</p>
      <div class="adv-panel" data-adv-panel hidden></div>`;
  }
  let root = null;
  const findRoot = () => (root && root.isConnected ? root : (root = ctx.el.querySelector("[data-adv-root]")));
  function refresh() { const r = findRoot(); if (!r) return; const y = ctx.scroller ? ctx.scroller.scrollTop : 0; r.innerHTML = inner(); if (ctx.scroller) ctx.scroller.scrollTop = y; }
  function view() {
    const wrap = (h) => `<div class="adv" data-adv-root>${h}</div>`;
    if (DATA) return wrap(inner());
    return load().then(() => wrap(inner()));
  }

  /* ── report, CSV, JSON, log ── */
  function reportHTML() {
    const B = budget(), m = DATA.meta, cmts = store.get(K.comments, {});
    const rows = B.acc.map((it) => {
      const d = [...log()].reverse().find((e) => e.item === it.id && e.action === "accept");
      return `<tr><td>${esc(it.id)}</td><td><b>${esc(it.title)}</b><div class="small">${esc(it.proposed)}</div>${(cmts[it.id] || []).length ? `<div class="small"><i>Comments:</i> ${cmts[it.id].map((c) => `${esc(c.who)}: ${esc(c.text)}`).join(" · ")}</div>` : ""}</td><td>${esc(GROUPS[it.group])}${it.class ? "<br>" + esc(CLASSES[it.class]) : ""}</td><td class="num">${esc(costText(it.cost))}<div class="small">${esc(it.cost.confidence)} confidence</div></td><td>${esc(URG_LABEL[it.urgency])}</td><td>${esc((it.review || []).join("; "))}</td><td>${d ? `${esc(d.who)}<br>${esc(fmtTs(d.ts))}` : ""}</td></tr>`;
    }).join("");
    return `<article class="adv-report" data-adv-report>
      <h3>Approved changes report</h3>
      <p class="small">Furney Residence · ${esc(m.project)} · generated ${esc(fmtTs(new Date().toISOString()))}${author() ? ` by ${esc(author())}` : ""}</p>
      <div class="adv-rdisc"><b>The approved plans are unchanged.</b> This report lists recommendations accepted for further action. Nothing here is a construction document: each item must be issued as a drawing revision by the architect (and by the engineers where review is listed) before it is built or priced as a change order.</div>
      <table class="wt adv-rt"><thead><tr><th>ID</th><th>Recommendation</th><th>Group</th><th class="num">Cost impact (direct)</th><th>Decide by</th><th>Review</th><th>Accepted by</th></tr></thead><tbody>${rows || `<tr><td colspan="7">No accepted items.</td></tr>`}</tbody></table>
      <table class="wt adv-rsum"><tbody>
        <tr><td>Base estimate (${["low", "typical", "high"][B.tier]} tier, as shown in the estimate panel)</td><td class="num">${usd(B.base)}</td></tr>
        <tr><td>Accepted priced items, direct cost (${B.priced.length})</td><td class="num">${sgn(B.lo)} to ${sgn(B.hi)}</td></tr>
        <tr><td>Same, carried through estimate markups (×${B.k.toFixed(3)})</td><td class="num">${sgn(B.lo * B.k)} to ${sgn(B.hi * B.k)}</td></tr>
        <tr><td><b>Adjusted estimate range</b></td><td class="num"><b>${usd(B.adjLo)} to ${usd(B.adjHi)}</b></td></tr>
        <tr><td>Accepted items not priced (need quotes; not included above)</td><td class="num">${B.unpriced.length}${B.unpriced.length ? ": " + B.unpriced.map((x) => esc(x.id)).join(", ") : ""}</td></tr>
      </tbody></table>
      <p class="small">Prices are ranges from the project estimate's cost-guide rates or published cost guides, as noted per item; none is a supplier quote. ${esc(m.refsNote)}</p>
    </article>`;
  }
  const reportDoc = () => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Approved changes report · Furney Residence · ${today()}</title>
<style>body{font:11pt/1.45 system-ui,sans-serif;color:#111;max-width:1100px;margin:24px auto;padding:0 18px}h3{font-size:20pt;margin:0 0 4pt}table{width:100%;border-collapse:collapse;margin:12pt 0;font-size:9.5pt}th,td{border-bottom:1px solid #ccc;padding:5pt 6pt;text-align:left;vertical-align:top}.num{text-align:right;white-space:nowrap}.small{font-size:8.5pt;color:#444}.adv-rdisc{border:2px solid #b00;padding:8pt 10pt;margin:10pt 0;background:#fff4f4}</style></head><body>${reportHTML()}</body></html>`;
  function csv() {
    const B = budget();
    const rows = [["ID", "Group", "Class", "Category", "Title", "Proposed", "Cost low", "Cost high", "Cost basis", "Confidence", "Priced", "Urgency", "Review", "Accepted by", "Accepted at", "Comments"]];
    for (const it of B.acc) {
      const d = [...log()].reverse().find((e) => e.item === it.id && e.action === "accept");
      rows.push([it.id, GROUPS[it.group], it.class ? CLASSES[it.class] : "", it.category, it.title, it.proposed, it.cost.low ?? "not priced", it.cost.high ?? "not priced", it.cost.basis, it.cost.confidence, it.cost.priced || "", URG_LABEL[it.urgency], (it.review || []).join("; "), d ? d.who : "", d ? d.ts : "", comments(it.id).map((c) => `${c.who}: ${c.text}`).join(" | ")]);
    }
    rows.push([], ["", "", "", "", "Base estimate", "", Math.round(B.base), Math.round(B.base)], ["", "", "", "", "Accepted priced items (direct)", "", B.lo, B.hi], ["", "", "", "", `Accepted items with markups (x${B.k.toFixed(4)})`, "", Math.round(B.lo * B.k), Math.round(B.hi * B.k)], ["", "", "", "", "Adjusted estimate", "", Math.round(B.adjLo), Math.round(B.adjHi)], ["", "", "", "", `Accepted but not priced: ${B.unpriced.length}`], ["", "", "", "", "The approved plans are unchanged until the architect issues revisions."]);
    return rows.map((r) => r.map(csvCell).join(",")).join("\n");
  }
  const exportJSON = () => JSON.stringify({ exported: new Date().toISOString(), meta: DATA.meta, items: items().map((it) => ({ ...it, status: statusOf(it.id), comments: comments(it.id) })), log: log() }, null, 1);
  const logCSV = () => [["When", "Who", "Role", "Item", "Title", "Action", "Note"], ...log().map((e) => [e.ts, e.who, e.role, e.item, e.title, e.action, e.note])].map((r) => r.map(csvCell).join(",")).join("\n");
  function logTable() {
    const L = [...log()].reverse();
    return `<div class="ws-tw"><table class="wt"><thead><tr><th>When</th><th>Who</th><th>Item</th><th>Action</th><th>Note</th></tr></thead><tbody>${L.map((e) => `<tr><td>${esc(fmtTs(e.ts))}</td><td>${esc(e.who)}${e.role ? `<div class="muted small">${esc(e.role)}</div>` : ""}</td><td><b>${esc(e.item)}</b> <span class="small">${esc(e.title)}</span></td><td>${esc(STATUS[e.action] || (e.action === "comment" ? "Comment" : e.action))}</td><td class="small">${esc(e.note || "")}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">No decisions yet.</td></tr>`}</tbody></table></div>`;
  }
  function openPanel(kind) {
    const p = ctx.el.querySelector("[data-adv-panel]"); if (!p) return;
    p.hidden = false; p.dataset.kind = kind;
    p.innerHTML = kind === "report"
      ? `<div class="adv-ph"><h2 class="ws-sub">Report preview</h2><div class="ws-row"><button type="button" class="ws-btn primary" data-adv="print">Print</button><button type="button" class="ws-btn" data-adv="report-html">Download HTML</button><button type="button" class="ws-btn" data-adv="csv">Download CSV</button><button type="button" class="ws-btn ghost" data-adv="panel-close">Close</button></div></div>${reportHTML()}`
      : `<div class="adv-ph"><h2 class="ws-sub">Decision log</h2><div class="ws-row"><button type="button" class="ws-btn" data-adv="log-csv">CSV</button><button type="button" class="ws-btn" data-adv="log-json">JSON</button><button type="button" class="ws-btn ghost" data-adv="panel-close">Close</button></div></div><p class="muted small">Append-only: every accept, reject, defer, reset and comment, with who and when. The original design is never modified.</p>${logTable()}`;
    p.scrollIntoView({ block: "start" });
  }
  function printReport() {
    const pr = ctx.el.querySelector(".ws-print"); if (!pr) return;
    pr.innerHTML = reportHTML();
    document.documentElement.classList.add("ws-printing");
    const done = () => { document.documentElement.classList.remove("ws-printing"); pr.innerHTML = ""; removeEventListener("afterprint", done); };
    addEventListener("afterprint", done);
    try { window.print(); } catch { /* blocked */ }
    setTimeout(() => { if (!matchMedia("print").matches) done(); }, 1500);
  }
  const link = (id) => location.origin + location.pathname + "#adv=" + encodeURIComponent(id);
  function focusItem(id, tries = 60) {
    const n = ctx.el.querySelector(`#adv-${CSS.escape(id)}`);
    if (!n) { if (tries > 0) setTimeout(() => focusItem(id, tries - 1), 100); return; }
    n.scrollIntoView({ block: "center" }); n.classList.add("flash"); setTimeout(() => n.classList.remove("flash"), 1800);
  }

  /* ── events (delegated on the workspace root; data-adv avoids the workspace's own data-act handler) ── */
  ctx.el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-adv]"); if (!b || !ctx.el.contains(b)) return;
    const a = b.dataset.adv, cardEl = b.closest("[data-advid]"), id = cardEl && cardEl.dataset.advid;
    switch (a) {
      case "filter": ui[b.dataset.k] = b.dataset.v; refresh(); break;
      case "reset-filters": Object.assign(ui, { group: "all", cat: "all", cost: "all", ben: "all", urg: "all", rev: "all", status: "all", q: "" }); refresh(); break;
      case "decide": { const d = decide(id, b.dataset.a); if (d) { ctx.toast && ctx.toast(`${id} · ${STATUS[d.action]} · logged by ${d.who}`); refresh(); focusItem(id); } break; }
      case "show": showMe(id); break;
      case "comment": { const f = cardEl.querySelector("[data-adv-form=comment]"); f.hidden = false; f.querySelector("textarea").focus(); break; }
      case "comment-cancel": cardEl.querySelector("[data-adv-form=comment]").hidden = true; break;
      case "link": { const u = link(id); (navigator.clipboard?.writeText(u) || Promise.reject()).then(() => ctx.toast && ctx.toast("Link copied"), () => ctx.toast && ctx.toast(u)); break; }
      case "author": { const v = prompt("Your name for the decision log:", author()); if (v != null && v.trim()) { store.set(K.author, v.trim().slice(0, 60)); refresh(); } break; }
      case "report": openPanel("report"); break;
      case "logview": openPanel("log"); break;
      case "panel-close": { const p = ctx.el.querySelector("[data-adv-panel]"); p.hidden = true; p.innerHTML = ""; break; }
      case "print": printReport(); break;
      case "report-html": download(`furney-approved-changes-${today()}.html`, reportDoc(), "text/html"); break;
      case "csv": download(`furney-approved-changes-${today()}.csv`, csv(), "text/csv"); ctx.toast && ctx.toast("CSV downloaded"); break;
      case "json": download(`furney-recommendations-${today()}.json`, exportJSON(), "application/json"); break;
      case "log-csv": download(`furney-adv-decision-log-${today()}.csv`, logCSV(), "text/csv"); break;
      case "log-json": download(`furney-adv-decision-log-${today()}.json`, JSON.stringify(log(), null, 1), "application/json"); break;
      default: break;
    }
  });
  ctx.el.addEventListener("submit", (e) => {
    const f = e.target; if (!f.dataset || f.dataset.advForm !== "comment") return;
    e.preventDefault();
    const id = f.closest("[data-advid]").dataset.advid, t = f.querySelector("textarea").value;
    if (addComment(id, t)) { ctx.toast && ctx.toast("Comment added"); refresh(); focusItem(id); }
  });
  ctx.el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("[data-adv-stage]")) { store.set(K.stage, t.value); refresh(); return; }
    const k = t.dataset && t.dataset.advIn; if (k && k !== "q") { ui[k] = t.value; refresh(); }
  });
  ctx.el.addEventListener("input", (e) => {
    const t = e.target; if (!t.dataset || t.dataset.advIn !== "q") return;
    ui.q = t.value; const pos = t.selectionStart; refresh();
    const n = ctx.el.querySelector('[data-adv-in="q"]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* */ } }
  });

  return {
    view, refresh, load, focusItem, showMe, clear3D, link,
    _debug: { items, statusOf, decide, addComment, comments, budget, reportHTML, reportDoc, csv, exportJSON, log, logCSV, setMode, mode: () => mode, overlay: () => overlay, current: () => cur, ui, store, K, costKind, passed, needsReview, filtered },
  };
}
