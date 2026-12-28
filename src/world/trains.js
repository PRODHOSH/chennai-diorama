import * as THREE from 'three';
import { coachGeometry, coachMaterial } from './vehicles.js';
import { state } from '../core/state.js';

/**
 * Suburban trains on the real tracks. The map stores railways as hundreds of short pieces, so they are
 * first joined end to end into running lines, always taking the straightest continuation at a junction.
 */
function runningLines(segs) {
  const key = (p) => Math.round(p[0] / 4) + ',' + Math.round(p[1] / 4), ends = new Map(), used = new Set();
  segs.forEach((s, i) => [0, 1].forEach((e) => { const k = key(e ? s.p.at(-1) : s.p[0]); (ends.get(k) || ends.set(k, []).get(k)).push([i, e]); }));
  const dir = (p, e) => { const a = e ? p.at(-1) : p[0], b = e ? p.at(-2) : p[1], L = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [(a[0] - b[0]) / L, (a[1] - b[1]) / L]; }, out = [];
  const len = (p) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
  for (const i0 of segs.map((s, i) => [len(s.p), i]).sort((a, b) => b[0] - a[0]).map((x) => x[1])) {
    if (used.has(i0)) continue; used.add(i0); let line = segs[i0].p.map((p) => [...p, segs[i0].br]);
    for (const front of [false, true]) { if (front) line.reverse(); for (let guard = 0; guard < 400; guard++) { const end = line.at(-1), d = dir(line, 1); let best = null; for (const [i, e] of ends.get(key(end)) || []) { if (used.has(i)) continue; const q = dir(segs[i].p, e), dot = -(d[0] * q[0] + d[1] * q[1]); if (dot > 0.9 && (!best || dot > best.dot)) best = { i, e, dot }; } if (!best) break; used.add(best.i); const add = segs[best.i].p.map((p) => [...p, segs[best.i].br]); if (best.e) add.reverse(); line = line.concat(add.slice(1)); } }
    out.push({ p: line, L: len(line) });
  }
  return out.sort((a, b) => b.L - a.L);
}

export function buildTrains(R, engine) {
  const n = engine.quality === 'low' ? 4 : engine.quality === 'medium' ? 8 : 14, lines = runningLines(R.rails.map((r) => ({ br: r[0] ? 1 : 0, p: R.pts(r, 1) })).filter((s) => s.p.length > 1)).filter((l) => l.L > 900).slice(0, n), CARS = 9, group = new THREE.Group(); group.name = 'suburban'; if (!lines.length) return group;
  for (const l of lines) {
    let s = 0; l.s = l.p.map((p, i) => (i ? (s += Math.hypot(p[0] - l.p[i - 1][0], p[1] - l.p[i - 1][1])) : 0)); // viaducts ramp up over 120 m instead of jumping
    l.y = l.p.map((p) => (p[2] ? 6.2 : 0.35)); for (const seq of [l.p.keys(), [...l.p.keys()].reverse()]) { let prev = null; for (const i of seq) { if (prev != null) l.y[i] = Math.max(l.y[i], l.y[prev] - Math.abs(l.s[i] - l.s[prev]) * 0.05); prev = i; } }
  }
  const N = lines.length * CARS, im = new THREE.InstancedMesh(coachGeometry(), coachMaterial(), N), band = new Float32Array(N * 4), c = new THREE.Color(), LIV = [['#e9e4d2', '#8b2f3c'], ['#4d2f7a', '#e8e6ee'], ['#e6e8e6', '#1f6b52']];
  lines.forEach((l, k) => { const v = LIV[k % LIV.length]; for (let i = 0; i < CARS; i++) { im.setColorAt(k * CARS + i, c.set(v[0])); c.set(v[1]); band.set([c.r, c.g, c.b, i === 0 ? 1 : i === CARS - 1 ? 2 : 0], (k * CARS + i) * 4); } });
  im.geometry.setAttribute('aBand', new THREE.InstancedBufferAttribute(band, 4)); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; group.add(im);
  const at = (l, d, o) => { let lo = 0, hi = l.s.length - 1; while (lo < hi - 1) { const m = (lo + hi) >> 1; l.s[m] <= d ? (lo = m) : (hi = m); } const k = (d - l.s[lo]) / (l.s[hi] - l.s[lo] || 1); o[0] = l.p[lo][0] + (l.p[hi][0] - l.p[lo][0]) * k; o[1] = l.y[lo] + (l.y[hi] - l.y[lo]) * k; o[2] = l.p[lo][1] + (l.p[hi][1] - l.p[lo][1]) * k; return o; };
  const a = [0, 0, 0], b = [0, 0, 0], o3 = new THREE.Object3D(), LEN = CARS * 21.4;
  engine.onUpdate((dt, t) => { im.visible = state.traffic; if (!im.visible) return; lines.forEach((l, k) => {
    // run the line at 16 m/s, stand for 12 s, come back; eased at both ends like a driver would
    const run = (l.L - LEN) / 16, cyc = (run + 12) * 2, q = (t + k * 97) % cyc, out = q < run + 12, u = Math.min(1, (out ? q : q - run - 12) / run), e = u * u * (3 - 2 * u) * 0.25 + u * 0.75, head = LEN + (out ? e : 1 - e) * (l.L - LEN);
    for (let i = 0; i < CARS; i++) { const d = head - i * 21.4; at(l, Math.max(0, d - 2.5), a); at(l, Math.max(0, d - 18.1), b); o3.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); o3.rotation.set(-Math.atan2(a[1] - b[1], 15.6), Math.atan2(a[0] - b[0], a[2] - b[2]), 0, 'YXZ'); o3.updateMatrix(); im.setMatrixAt(k * CARS + i, o3.matrix); } }); im.instanceMatrix.needsUpdate = true; });
  return group;
}
