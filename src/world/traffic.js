import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, state } from '../core/state.js';
import { lineLength } from './geo.js';
import { VEHICLES, lightVehicle, footprint, underMaterial, beamGeometry, beamMaterial, vehiclePaint, tickVehicles, coachGeometry, coachMaterial } from './vehicles.js';
import { Crowd } from './crowd.js';
import { PEOPLE, peopleMaterial, tickPeople, setPeopleNight } from './people.js';

/** Path helper: cumulative-length sampling of a polyline */
class Path {
  constructor(pts) {
    this.pts = pts; this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.L = this.cum.at(-1);
  }
  at(s, out) {
    s = Math.max(0, Math.min(this.L, s));
    let lo = 0, hi = this.cum.length - 1;
    while (lo < hi - 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    const a = this.pts[lo], b = this.pts[hi];
    const seg = this.cum[hi] - this.cum[lo] || 1e-6, t = (s - this.cum[lo]) / seg;
    out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t;
    out.dx = (b[0] - a[0]) / seg; out.dz = (b[1] - a[1]) / seg;
    return out;
  }
}

function boxAt(w, h, d, x = 0, y = 0, z = 0) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }

export function buildTraffic(city, engine) {
  const group = new THREE.Group();
  const R = rng(2025);
  const q = engine.quality;
  const N = q === 'high' ? 420 : q === 'medium' ? 220 : 80, PARK = q === 'high' ? 420 : q === 'medium' ? 200 : 60;

  // ---- road graph (drivable classes) ---------------------------------------
  const drivable = city.roads.filter((r) => /trunk|primary|secondary|tertiary|residential|unclassified|living_street|_link/.test(r.c) && r.p.length > 1);
  const paths = drivable.map((r) => new Path(r.p));
  const key = (p) => Math.round(p[0] / 3) + ',' + Math.round(p[1] / 3);
  const ends = new Map();
  drivable.forEach((r, i) => {
    for (const [end, p] of [[0, r.p[0]], [1, r.p.at(-1)]]) { const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push({ i, end }); }
  });
  const weight = (r) => (/trunk|primary/.test(r.c) ? 6 : /secondary/.test(r.c) ? 4 : /tertiary/.test(r.c) ? 2.5 : 0.6);
  const totalW = drivable.reduce((s, r, i) => s + weight(r) * paths[i].L, 0);
  const pickRoad = () => { let x = R() * totalW; for (let i = 0; i < drivable.length; i++) { x -= weight(drivable[i]) * paths[i].L; if (x <= 0) return i; } return 0; };

  const kinds = ['car', 'sedan', 'auto', 'bike', 'scooter', 'bus', 'van'];
  const mix = [0.2, 0.15, 0.25, 0.14, 0.14, 0.06, 0.06];
  const meshes = {};
  const carColors = ['#e8e9e8', '#aab0b5', '#e8e9e8', '#4b5157', '#17191c', '#7c1016', '#e8e9e8', '#1d3a66', '#6d5a45', '#aab0b5'];
  const vehicles = [];
  for (let n = 0; n < N; n++) {
    let x = R(), k = 0; while (x > mix[k]) { x -= mix[k]; k++; }
    const kind = kinds[Math.min(k, kinds.length - 1)];
    const i = pickRoad();
    vehicles.push({ kind, road: i, s: R() * paths[i].L, dir: R() < 0.5 ? 1 : -1, speed: (kind === 'bus' ? 7 : /bike|scooter/.test(kind) ? 10 : 9) * (0.7 + R() * 0.6), lane: /bike|scooter/.test(kind) ? 2.4 : 1.9, idx: 0 });
  }
  // cars and autos left at the kerb, nose along the road; they share the moving ones' meshes
  const kerb = drivable.map((r, i) => [r, i]).filter(([r, i]) => !r.br && r.w > 5 && paths[i].L > 24 && !/trunk|_link/.test(r.c));
  for (let n = 0; n < PARK && kerb.length; n++) { const [r, i] = kerb[Math.floor(R() * kerb.length)], dir = R() < 0.5 ? 1 : -1, P = paths[i].at(8 + R() * (paths[i].L - 16), {}), dx = P.dx * dir, dz = P.dz * dir, side = r.w / 2 - 1.05, kind = R() < 0.42 ? 'car' : R() < 0.5 ? 'sedan' : R() < 0.75 ? 'auto' : 'van', x = P.x + dz * side, z = P.z - dx * side; if (vehicles.some((v) => v.parked && Math.hypot(v.x - x, v.z - z) < 5.2)) continue; vehicles.push({ kind, parked: true, x, z, y: 0.22, ry: Math.atan2(dx, dz), idx: 0 }); }
  const tmpC = new THREE.Color();
  for (const kind of kinds) {
    const list = vehicles.filter((v) => v.kind === kind);
    const paint = kind === 'bus' ? ['#a5161d', '#1f5f8b', '#a5161d'] : /car|sedan|bike|scooter/.test(kind) ? carColors : ['#e9ebea'];
    list.forEach((v, j) => (v.idx = j));
    meshes[kind] = new Crowd(group, engine, vehiclePaint(kind), [{ geo: VEHICLES[kind](), to: q === 'low' ? 45 : 110 }, { geo: lightVehicle(kind), mat: vehiclePaint(kind, true), to: q === 'low' ? 700 : 1500 }], list.map((_, j) => tmpC.set(paint[j % paint.length]).toArray()));
  }

  // contact shadow under every vehicle, and a pool of headlight on the road ahead of the moving ones
  const SIZE = { car: [0.86, 1.93], sedan: [0.86, 2.12], auto: [0.65, 1.25], bike: [0.16, 0.85], scooter: [0.18, 0.8], bus: [1.24, 5.5], van: [0.75, 1.86] }, under = {}, um = underMaterial(), white = vehicles.map(() => [1, 1, 1]);
  for (const kind of kinds) { under[kind] = new Crowd(group, engine, um, [{ geo: footprint(...SIZE[kind]), to: q === 'low' ? 250 : 600, shadow: false }], vehicles.filter((v) => v.kind === kind).map(() => [1, 1, 1])); for (const l of under[kind].lv) { l.im.receiveShadow = false; l.im.renderOrder = 2; } }
  const beams = new Crowd(group, engine, beamMaterial(), [{ geo: beamGeometry(), to: 700, shadow: false }], white, 20); beams.lv[0].im.renderOrder = 3;

  // ---- trains into Central --------------------------------------------------
  // Trains by line: MRTS viaduct → suburban EMU sets; lines into Central → long-distance rakes
  // (ICF blue, LHB red/grey) and suburban EMUs. Liveries are stylised, not exact.
  const railPaths = city.rails.map((r) => { const p = new Path(r.p); p.rail = r; return p; })
    .filter((p) => p.L > (p.rail.n === 'MRTS' ? 120 : 260)).sort((a, b) => b.L - a.L);
  const chosen = [...railPaths.filter((p) => p.rail.n === 'MRTS').slice(0, 2), ...railPaths.filter((p) => p.rail.n !== 'MRTS').slice(0, q === 'low' ? 3 : 7)];
  const coachGeo = coachGeometry();
  const LIVERY = { icf: ['#2c5e9e', '#efe4c4'], lhb: ['#9e2f2a', '#c9c7c2'], emu: ['#f0ece1', '#5b3f8f'], mrts: ['#ece8df', '#2c5e9e'] };
  const rakeKinds = ['icf', 'lhb', 'emu'];
  const trains = chosen.map((p, i) => {
    const kind = p.rail.n === 'MRTS' ? 'mrts' : rakeKinds[i % rakeKinds.length];
    const L = p.L, ramp = Math.min(70, L / 2.2);
    const yFn = p.rail.br ? (s) => 0.45 + 6 * Math.min(1, s / ramp, (L - s) / ramp) : () => 0.45;
    return { p, s: R() * p.L, dir: 1, n: kind === 'mrts' || kind === 'emu' ? (kind === 'mrts' ? 4 : 9) : 12 + Math.floor(R() * 6), speed: kind === 'emu' || kind === 'mrts' ? 14 : 10 + R() * 4, wait: 0, livery: LIVERY[kind], kind, yFn };
  }).filter((t) => t.p.L > t.n * 22 + 20 || t.kind === 'mrts');
  for (const t of trains) if (t.p.L < t.n * 22 + 20) t.n = Math.max(2, Math.floor((t.p.L - 20) / 22));
  const coachCount = trains.reduce((s, t) => s + t.n, 0);
  const coachMat = coachMaterial(), band = new Float32Array(coachCount * 4);
  const coaches = new THREE.InstancedMesh(coachGeo, coachMat, coachCount);
  coaches.castShadow = true;
  coaches.frustumCulled = false;
  let ci = 0;
  for (const t of trains) {
    t.base = ci;
    for (let k = 0; k < t.n; k++) {
      const loco = (t.kind === 'icf' || t.kind === 'lhb') && k === 0;
      coaches.setColorAt(ci, tmpC.set(loco ? '#3b3f46' : t.livery[0]));
      tmpC.set(loco ? '#d9a521' : t.livery[1]); band.set([tmpC.r, tmpC.g, tmpC.b, k === 0 ? 1 : k === t.n - 1 ? 2 : 0], ci * 4);
      ci++;
    }
  }
  coachGeo.setAttribute('aBand', new THREE.InstancedBufferAttribute(band, 4)); group.add(coaches);

  // ---- pedestrians around the station forecourt, markets & bazaars ----------
  const walkable = city.roads.filter((r) => /footway|pedestrian|living_street|residential/.test(r.c) && lineLength(r.p) > 25);
  const hubs = [[5, 40], [300, -560], [650, -700], [-560, 560], [-310, 60], [390, -400]];
  const nearHub = (r) => hubs.some(([x, z]) => Math.hypot(r.p[0][0] - x, r.p[0][1] - z) < 260);
  const walkPaths = walkable.filter(nearHub).map((r) => new Path(r.p));
  const PN = walkPaths.length ? (q === 'high' ? 420 : q === 'medium' ? 240 : 80) : 0;
  const wear = ['man', 'saree', 'man', 'saree', 'veshti'], pm = peopleMaterial(1), peds = {};
  const sarees = ['#a01c4a', '#1c5f86', '#c98a12', '#7d1524', '#1f7048', '#b8431f', '#5a2f86', '#0f5f63', '#c23b6d', '#3b3f8f'], clothes = ['#e4e6e6', '#4f6f8f', '#8fa3b0', '#26364d', '#c9cfd2', '#5f7f6a', '#9a3b34', '#dfe2df', '#75624f', '#3a3f45'];
  const people = [];
  for (let n = 0; n < PN; n++) {
    const p = walkPaths[Math.floor(R() * walkPaths.length)];
    people.push({ p, s: R() * p.L, dir: R() < 0.5 ? 1 : -1, speed: 0.9 + R() * 0.6, side: (R() - 0.5) * 2.4, k: wear[n % 5], c: tmpC.set((wear[n % 5] === 'saree' ? sarees : clothes)[n % 11 % 10]).toArray() });
  }
  for (const k of ['man', 'saree', 'veshti']) { const list = people.filter((h) => h.k === k); list.forEach((h, j) => (h.j = j)); peds[k] = new Crowd(group, engine, pm, [{ geo: PEOPLE[k](), to: q === 'low' ? 160 : 420 }], list.map((h) => h.c), 2); }

  // ---- per-frame update -----------------------------------------------------
  const m = new THREE.Matrix4(), qt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const o = {};
  let nightLevel = 0;
  const roadY = (r, s) => (r.yFn ? r.yFn(s) + 0.03 : 0.22);
  const step = (dt, now = 0) => {
    if (!state.traffic) return; tickVehicles(now); tickPeople(now); for (const k of kinds) { meshes[k].begin(); under[k].begin(); } beams.begin(); const lit = nightLevel > 0.15; let vi = 0; for (const k in peds) peds[k].begin();
    for (const v of vehicles) {
      vi++;
      if (v.parked) { if (!v.m) { pos.set(v.x, v.y, v.z); qt.setFromAxisAngle(up, v.ry); v.m = new THREE.Matrix4().compose(pos, qt, one); } meshes[v.kind].put(v.idx, v.x, v.y, v.z, v.m); under[v.kind].put(v.idx, v.x, v.y, v.z, v.m); continue; }
      const path = paths[v.road];
      v.s += v.speed * dt * v.dir;
      if (v.s > path.L || v.s < 0) {
        const atEnd = v.s > path.L ? 1 : 0;
        const pt = atEnd ? drivable[v.road].p.at(-1) : drivable[v.road].p[0];
        const opts = (ends.get(key(pt)) || []).filter((e) => e.i !== v.road);
        if (opts.length) {
          const nx = opts[Math.floor(R() * opts.length)];
          v.road = nx.i; v.dir = nx.end === 0 ? 1 : -1; v.s = nx.end === 0 ? 0 : paths[nx.i].L;
        } else { v.dir *= -1; v.s = Math.max(0, Math.min(path.L, v.s)); }
      }
      const P = paths[v.road].at(v.s, o);
      const dx = P.dx * v.dir, dz = P.dz * v.dir;
      const w = drivable[v.road].w;
      const lane = Math.min(v.lane, w * 0.3);
      // keep left — this is India
      pos.set(P.x + dz * lane, roadY(drivable[v.road], v.s), P.z - dx * lane);
      qt.setFromAxisAngle(up, Math.atan2(dx, dz));
      m.compose(pos, qt, one);
      meshes[v.kind].put(v.idx, pos.x, pos.y, pos.z, m); under[v.kind].put(v.idx, pos.x, pos.y, pos.z, m); if (lit) beams.put(vi - 1, pos.x, pos.y, pos.z, m);
    }
    for (const k of kinds) { meshes[k].end(); under[k].end(); } beams.end();

    let c = 0;
    for (const t of trains) {
      if (t.wait > 0) t.wait -= dt;
      else {
        t.s += t.speed * dt * t.dir;
        const lenTrain = t.n * 22;
        if (t.s > t.p.L) { t.s = t.p.L; t.dir = -1; t.wait = 8 + R() * 10; }
        if (t.s < lenTrain) { t.s = lenTrain; t.dir = 1; t.wait = 6 + R() * 8; }
      }
      for (let k = 0; k < t.n; k++) {
        const sk = t.s - k * 22 - 11;
        const P = t.p.at(sk, o);
        pos.set(P.x, t.yFn(Math.max(0, Math.min(t.p.L, sk))), P.z);
        qt.setFromAxisAngle(up, Math.atan2(P.dx, P.dz));
        m.compose(pos, qt, one);
        coaches.setMatrixAt(c, m); c++;
      }
    }
    coaches.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < people.length; i++) {
      const h = people[i];
      h.s += h.speed * dt * h.dir;
      if (h.s > h.p.L || h.s < 0) { h.dir *= -1; h.s = Math.max(0, Math.min(h.p.L, h.s)); }
      const P = h.p.at(h.s, o);
      pos.set(P.x + P.dz * h.side, 0.2, P.z - P.dx * h.side);
      qt.setFromAxisAngle(up, Math.atan2(P.dx * h.dir, P.dz * h.dir));
      m.compose(pos, qt, one);
      peds[h.k].put(h.j, pos.x, pos.y, pos.z, m);
    }
    for (const k in peds) peds[k].end();
  };
  step(0.016);
  engine.onUpdate(step);
  return { group, setNight: (k) => { nightLevel = k; setPeopleNight(k); }, setVisible: (v) => { group.visible = v; } };
}
