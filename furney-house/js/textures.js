// Procedural material textures drawn on canvas (no image downloads).
// Every texture is tiled in WORLD FEET: geometry UVs are written in feet and each texture
// declares how many feet one tile covers (tex.userData.ft).
import * as THREE from "three";

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; }
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16); let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.max(0, Math.min(255, Math.round(r * f))); g = Math.max(0, Math.min(255, Math.round(g * f))); b = Math.max(0, Math.min(255, Math.round(b * f)));
  return `rgb(${r},${g},${b})`;
};
function noise(ctx, w, h, amt, rnd, alpha = 0.08) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
}
function finish(c, ft, aniso = 8) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  t.userData.ft = ft; t.repeat.set(1 / ft[0], 1 / ft[1]);
  return t;
}

// Chopped Texas limestone, random ashlar with soft cream mortar (≈ the renderings).
export function stone() {
  const W = 1024, H = 1024, ft = [8, 8], ppf = W / ft[0], rnd = rng(7);
  const [c, x] = canvas(W, H);
  x.fillStyle = "#cfc6b4"; x.fillRect(0, 0, W, H); // mortar
  const tones = ["#e4dccb", "#ddd4c1", "#d6ccb8", "#e9e2d3", "#d1c6b0", "#ded6c6", "#cbbfa8"];
  let y = 0;
  while (y < H) {
    const ch = Math.round((0.33 + rnd() * 0.5) * ppf); // 4"–10" course
    let xx = -Math.round(rnd() * ppf);
    while (xx < W) {
      const len = Math.round((0.9 + rnd() * 1.8) * ppf);
      const sub = rnd() < 0.22 ? 2 : 1;
      for (let k = 0; k < sub; k++) {
        const hh = sub === 2 ? Math.floor(ch / 2) : ch, yy = y + k * hh;
        const g = 3;
        const base = tones[Math.floor(rnd() * tones.length)];
        x.fillStyle = base;
        x.beginPath();
        const r = 4 + rnd() * 6;
        x.roundRect(xx + g, yy + g, len - 2 * g, hh - 2 * g, r);
        x.fill();
        // chopped face: darker lower edge, highlights, pits
        const grd = x.createLinearGradient(0, yy, 0, yy + hh);
        grd.addColorStop(0, "rgba(255,255,255,0.10)"); grd.addColorStop(0.7, "rgba(0,0,0,0)"); grd.addColorStop(1, "rgba(60,45,25,0.16)");
        x.fillStyle = grd; x.fillRect(xx + g, yy + g, len - 2 * g, hh - 2 * g);
        for (let p = 0; p < 18; p++) {
          x.fillStyle = `rgba(${rnd() < 0.5 ? "90,75,50" : "255,250,240"},${0.05 + rnd() * 0.08})`;
          x.beginPath(); x.arc(xx + g + rnd() * (len - 2 * g), yy + g + rnd() * (hh - 2 * g), 1 + rnd() * 5, 0, Math.PI * 2); x.fill();
        }
      }
      xx += len;
    }
    y += ch;
  }
  noise(x, W, H, 22, rnd);
  return finish(c, ft);
}

// Vertical cedar-tone siding: 1x8 boards with reveal grooves.
export function siding() {
  const W = 512, H = 1024, ft = [4, 8], ppf = W / ft[0], rnd = rng(11);
  const [c, x] = canvas(W, H);
  const bw = Math.round(ppf * 8 / 12);
  for (let b = 0; b * bw < W; b++) {
    const tone = ["#a98a66", "#b39271", "#a2835f", "#ad8e69", "#9f7f5c"][Math.floor(rnd() * 5)];
    x.fillStyle = tone; x.fillRect(b * bw, 0, bw, H);
    for (let g = 0; g < 40; g++) { // grain
      x.strokeStyle = `rgba(${rnd() < 0.5 ? "70,50,30" : "230,210,180"},${0.06 + rnd() * 0.08})`;
      x.lineWidth = 1 + rnd() * 1.5;
      const gx = b * bw + rnd() * bw;
      x.beginPath(); x.moveTo(gx, 0);
      for (let yy = 0; yy <= H; yy += 64) x.lineTo(gx + Math.sin(yy * 0.01 + g) * 2.5, yy);
      x.stroke();
    }
    x.fillStyle = "rgba(35,25,15,0.85)"; x.fillRect(b * bw, 0, 3, H); // groove
    x.fillStyle = "rgba(255,240,220,0.16)"; x.fillRect(b * bw + 3, 0, 2, H);
  }
  noise(x, W, H, 14, rnd);
  return finish(c, ft);
}

// Flat concrete roof tile, charcoal, 13" exposure courses with staggered joints.
export function tile() {
  const W = 512, H = 512, ft = [5, 5], ppf = W / ft[0], rnd = rng(5);
  const [c, x] = canvas(W, H);
  x.fillStyle = "#34363a"; x.fillRect(0, 0, W, H);
  const ch = Math.round(ppf * 13 / 12), tw = Math.round(ppf * 13 / 12);
  for (let r = 0; r * ch < H + ch; r++) {
    const off = (r % 2) * tw / 2;
    for (let k = -1; k * tw < W + tw; k++) {
      const v = 0.86 + rnd() * 0.22;
      x.fillStyle = shade("#3b3d42", v); x.fillRect(k * tw + off + 1, r * ch + 1, tw - 2, ch - 2);
      const grd = x.createLinearGradient(0, r * ch, 0, r * ch + ch);
      grd.addColorStop(0, "rgba(0,0,0,0.35)"); grd.addColorStop(0.18, "rgba(0,0,0,0)"); grd.addColorStop(1, "rgba(255,255,255,0.05)");
      x.fillStyle = grd; x.fillRect(k * tw + off + 1, r * ch + 1, tw - 2, ch - 2);
    }
    x.fillStyle = "rgba(0,0,0,0.6)"; x.fillRect(0, r * ch, W, 2);
  }
  noise(x, W, H, 18, rnd);
  return finish(c, ft);
}

// Standing-seam metal, dark bronze/charcoal, 16" pans.
export function metal() {
  const W = 256, H = 256, ft = [4, 4], ppf = W / ft[0], rnd = rng(3);
  const [c, x] = canvas(W, H);
  x.fillStyle = "#2b2d31"; x.fillRect(0, 0, W, H);
  const pw = Math.round(ppf * 16 / 12);
  for (let k = 0; k * pw < W; k++) {
    const grd = x.createLinearGradient(k * pw, 0, k * pw + pw, 0);
    grd.addColorStop(0, "#26282b"); grd.addColorStop(0.5, "#303236"); grd.addColorStop(1, "#27292c");
    x.fillStyle = grd; x.fillRect(k * pw, 0, pw, H);
    x.fillStyle = "#4a4d53"; x.fillRect(k * pw, 0, 2, H); x.fillStyle = "#151618"; x.fillRect(k * pw + 2, 0, 2, H);
  }
  noise(x, W, H, 8, rnd);
  return finish(c, ft);
}

// Planks: wood floors / tongue & groove ceilings.
export function planks({ base = "#c6a77f", board = 7, len = 6, seed = 9, ft = [6, 6], dark = 0.16 } = {}) {
  const W = 1024, H = 1024, ppf = W / ft[0], rnd = rng(seed);
  const [c, x] = canvas(W, H);
  const bw = Math.round(ppf * board / 12);
  for (let r = 0; r * bw < H; r++) {
    let xx = -Math.round(rnd() * ppf * len);
    while (xx < W) {
      const l = Math.round(ppf * (len * (0.5 + rnd())));
      x.fillStyle = shade(base, 0.86 + rnd() * 0.24); x.fillRect(xx, r * bw, l, bw);
      for (let g = 0; g < 10; g++) {
        x.strokeStyle = `rgba(80,55,30,${0.05 + rnd() * 0.07})`; x.lineWidth = 1;
        const gy = r * bw + rnd() * bw; x.beginPath(); x.moveTo(xx, gy); x.bezierCurveTo(xx + l / 3, gy + 3, xx + (2 * l) / 3, gy - 3, xx + l, gy); x.stroke();
      }
      x.fillStyle = `rgba(40,25,10,${dark})`; x.fillRect(xx, r * bw, 2, bw);
      xx += l;
    }
    x.fillStyle = `rgba(40,25,10,${dark + 0.1})`; x.fillRect(0, r * bw, W, 2);
  }
  noise(x, W, H, 10, rnd);
  return finish(c, ft);
}

export function floorTile() {
  const W = 512, H = 512, ft = [4, 4], ppf = W / ft[0], rnd = rng(21);
  const [c, x] = canvas(W, H);
  x.fillStyle = "#cfccc5"; x.fillRect(0, 0, W, H);
  const s = ppf * 2;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    x.fillStyle = shade("#dcd9d2", 0.95 + rnd() * 0.08); x.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
    for (let v = 0; v < 6; v++) { x.strokeStyle = `rgba(150,145,135,${0.08 + rnd() * 0.08})`; x.beginPath(); x.moveTo(i * s + rnd() * s, j * s); x.bezierCurveTo(i * s + rnd() * s, j * s + s / 3, i * s + rnd() * s, j * s + (2 * s) / 3, i * s + rnd() * s, j * s + s); x.stroke(); }
  }
  noise(x, W, H, 8, rnd);
  return finish(c, ft);
}

export function concrete(base = "#c4c1ba", ft = [10, 10], seed = 31, joints = true) {
  const W = 512, H = 512, rnd = rng(seed);
  const [c, x] = canvas(W, H);
  x.fillStyle = base; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? "0,0,0" : "255,255,255"},${0.02 + rnd() * 0.04})`; x.beginPath(); x.arc(rnd() * W, rnd() * H, 2 + rnd() * 18, 0, 7); x.fill(); }
  if (joints) { x.fillStyle = "rgba(0,0,0,0.25)"; x.fillRect(0, 0, W, 2); x.fillRect(0, 0, 2, H); }
  noise(x, W, H, 14, rnd);
  return finish(c, ft);
}

export function grass() {
  const W = 512, H = 512, ft = [24, 24], rnd = rng(41);
  const [c, x] = canvas(W, H);
  x.fillStyle = "#6f8a4a"; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) {
    x.fillStyle = ["#7d9a55", "#647d41", "#86a35c", "#5c733b", "#8aa865"][Math.floor(rnd() * 5)];
    x.globalAlpha = 0.35 + rnd() * 0.4;
    x.beginPath(); x.arc(rnd() * W, rnd() * H, 1 + rnd() * 7, 0, 7); x.fill();
  }
  x.globalAlpha = 1; noise(x, W, H, 16, rnd);
  return finish(c, ft);
}

export function water() {
  const W = 256, H = 256, ft = [12, 12], rnd = rng(51);
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#3fb6d6"); g.addColorStop(1, "#1f8db5");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) { x.strokeStyle = `rgba(255,255,255,${0.08 + rnd() * 0.12})`; x.lineWidth = 1 + rnd() * 2; x.beginPath(); const yy = rnd() * H; x.moveTo(0, yy); x.bezierCurveTo(W / 3, yy + 8, (2 * W) / 3, yy - 8, W, yy); x.stroke(); }
  return finish(c, ft);
}

// Sky gradient used as scene background in daylight mode.
export function sky() {
  const [c, x] = canvas(16, 512);
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, "#5f8fc4"); g.addColorStop(0.55, "#a9c6e3"); g.addColorStop(0.78, "#dfe8ef"); g.addColorStop(1, "#e9e4d8");
  x.fillStyle = g; x.fillRect(0, 0, 16, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Leaf cluster card (alpha): many small leaves in light/dark greys, tinted per species by vertex colour.
export function leaves(seed = 77, petals = false) {
  const W = 256, rnd = rng(seed);
  const [c, x] = canvas(W, W);
  x.clearRect(0, 0, W, W);
  for (let i = 0; i < 420; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * W * 0.46, px = W / 2 + Math.cos(a) * r, py = W / 2 + Math.sin(a) * r;
    const l = 150 + Math.floor(rnd() * 105); x.fillStyle = `rgb(${l},${l},${l})`;
    x.save(); x.translate(px, py); x.rotate(rnd() * Math.PI); x.beginPath();
    if (petals) x.arc(0, 0, 3 + rnd() * 3, 0, Math.PI * 2); else x.ellipse(0, 0, 7 + rnd() * 6, 2.5 + rnd() * 2, 0, 0, Math.PI * 2);
    x.fill(); x.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// Fine blade texture for ornamental grasses.
export function blades(seed = 5) {
  const W = 128, H = 256, rnd = rng(seed);
  const [c, x] = canvas(W, H); x.clearRect(0, 0, W, H);
  for (let i = 0; i < 140; i++) {
    const bx = W / 2 + (rnd() - 0.5) * W * 0.5, tx = W / 2 + (rnd() - 0.5) * W * 1.0, l = 170 + Math.floor(rnd() * 85);
    x.strokeStyle = `rgb(${l},${l},${l})`; x.lineWidth = 1 + rnd() * 1.5; x.beginPath(); x.moveTo(bx, H); x.quadraticCurveTo((bx + tx) / 2, H * 0.4, tx, H * (0.02 + rnd() * 0.3)); x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
