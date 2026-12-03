// Shared geometry helpers for the Furney twin (plan feet → scene).
// Plan units are feet: X east, Y south. Scene: x = X, y = height, z = Y.
import * as THREE from "three";

export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const P = (X, Y, Z) => V3(X, Z, Y); // plan → scene
export function inPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
export function polyArea(poly) { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]); return Math.abs(a / 2); }

// Triangle/quad buffer with explicit normals + world-feet UVs.
export class Buf {
  constructor() { this.p = []; this.n = []; this.uv = []; this.area = 0; }
  tri(a, b, c, ua, ub, uc, nrm) {
    const e1 = b.clone().sub(a), e2 = c.clone().sub(a), cr = e1.clone().cross(e2);
    const len = cr.length(); if (len < 1e-9) return;
    let n = cr.clone().divideScalar(len);
    if (nrm && n.dot(nrm) < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; n.negate(); }
    for (const v of [a, b, c]) { this.p.push(v.x, v.y, v.z); this.n.push(n.x, n.y, n.z); }
    this.uv.push(...ua, ...ub, ...uc); this.area += len / 2;
  }
  quad(a, b, c, d, ua, ub, uc, ud, nrm) { this.tri(a, b, c, ua, ub, uc, nrm); this.tri(a, c, d, ua, uc, ud, nrm); }
  geo() {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}
// Axis-free box between plan points along u, from z0 to z1, thickness T centered on the line.
export function boxFaces(buf, sideBufOut, sideBufIn, capBuf, cx, cy, u, L, T, z0, z1, outN, ends = !!buf, endBuf = capBuf) {
  const n = [-u[1], u[0]];
  const s = outN ? Math.sign(n[0] * outN[0] + n[1] * outN[1]) || 1 : 1;
  const no = [n[0] * s, n[1] * s];
  const a0 = [cx - (u[0] * L) / 2, cy - (u[1] * L) / 2], a1 = [cx + (u[0] * L) / 2, cy + (u[1] * L) / 2];
  const o = (p, k) => [p[0] + (no[0] * T) / 2 * k, p[1] + (no[1] * T) / 2 * k];
  const sA = a0[0] * u[0] + a0[1] * u[1], sB = sA + L;
  const face = (bf, p0, p1, sgn) => {
    if (!bf) return;
    bf.quad(P(p0[0], p0[1], z0), P(p1[0], p1[1], z0), P(p1[0], p1[1], z1), P(p0[0], p0[1], z1), [sA, z0], [sB, z0], [sB, z1], [sA, z1], V3(no[0] * sgn, 0, no[1] * sgn));
  };
  face(sideBufOut, o(a0, 1), o(a1, 1), 1);
  face(sideBufIn, o(a0, -1), o(a1, -1), -1);
  if (capBuf) {
    const c0 = o(a0, 1), c1 = o(a1, 1), c2 = o(a1, -1), c3 = o(a0, -1);
    capBuf.quad(P(...c0, z1), P(...c1, z1), P(...c2, z1), P(...c3, z1), [c0[0], c0[1]], [c1[0], c1[1]], [c2[0], c2[1]], [c3[0], c3[1]], V3(0, 1, 0));
    capBuf.quad(P(...c0, z0), P(...c1, z0), P(...c2, z0), P(...c3, z0), [c0[0], c0[1]], [c1[0], c1[1]], [c2[0], c2[1]], [c3[0], c3[1]], V3(0, -1, 0));
    if (ends) {
      endBuf.quad(P(...c3, z0), P(...c0, z0), P(...c0, z1), P(...c3, z1), [0, z0], [T, z0], [T, z1], [0, z1], V3(-u[0], 0, -u[1]));
      endBuf.quad(P(...c1, z0), P(...c2, z0), P(...c2, z1), P(...c1, z1), [0, z0], [T, z0], [T, z1], [0, z1], V3(u[0], 0, u[1]));
    }
  }
}
// Full box (all six faces into one buffer) given its centre, along-axis u, length, depth and z range.
export const box = (buf, x, y, u, L, T, z0, z1) => boxFaces(buf, buf, buf, buf, x, y, u, L, T, z0, z1, null);

// Slab with eased (chamfered) top edges: countertops, stools, caps. Plan rectangle given by centre, axis u, length L,
// depth T; c = chamfer in ft. UVs: top in plan feet, edges along-length × height.
export function slab(buf, x, y, u, L, T, z0, z1, c = 0.02) {
  const n = [-u[1], u[0]], pt = (a, b) => [x + u[0] * a + n[0] * b, y + u[1] * a + n[1] * b];
  const hl = L / 2, ht = T / 2, zc = z1 - c;
  const ring = (inset, z) => [pt(-hl + inset, -ht + inset), pt(hl - inset, -ht + inset), pt(hl - inset, ht - inset), pt(-hl + inset, ht - inset)].map((p) => [p[0], p[1], z]);
  const top = ring(c, z1), mid = ring(0, zc), bot = ring(0, z0);
  const uvp = (p) => [p[0], p[1]];
  buf.quad(P(...top[0]), P(...top[1]), P(...top[2]), P(...top[3]), uvp(top[0]), uvp(top[1]), uvp(top[2]), uvp(top[3]), V3(0, 1, 0));
  buf.quad(P(...bot[0]), P(...bot[1]), P(...bot[2]), P(...bot[3]), uvp(bot[0]), uvp(bot[1]), uvp(bot[2]), uvp(bot[3]), V3(0, -1, 0));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, ex = (mid[i][0] + mid[j][0]) / 2 - x, ey = (mid[i][1] + mid[j][1]) / 2 - y, el = Math.hypot(ex, ey) || 1;
    const on = V3(ex / el, 0, ey / el), len = Math.hypot(mid[j][0] - mid[i][0], mid[j][1] - mid[i][1]);
    buf.quad(P(...bot[i]), P(...bot[j]), P(...mid[j]), P(...mid[i]), [0, z0], [len, z0], [len, zc], [0, zc], on);
    buf.quad(P(...mid[i]), P(...mid[j]), P(...top[j]), P(...top[i]), [0, zc], [len, zc], [len, z1], [0, z1], V3(on.x, 1, on.z).normalize());
  }
}
// Geometry helper: transform a three geometry (non-indexed) and push into a list for merging
export function placed(geo, x, y, z, rotY = 0, rotX = 0, rotZ = 0, sx = 1, sy = 1, sz = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, z, y), new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ, "YXZ")), new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(m);
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
  return g;
}
// rotation about +y (scene) that turns local +x into the plan direction u
export const yawOf = (u) => Math.atan2(-u[1], u[0]);
