import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ribbon, mergeRaw, polygonGeometry, centroid, inPoly } from './geo.js';
import { facadeMaterial } from './facade.js';
import { scatter } from './scatter.js';
import { smoothOut } from './sea.js';
import { weathered } from '../core/glsl.js';
import { bayMaterial } from '../core/textures.js';
import { hash, rng } from '../core/state.js';
import { rajagopuram } from './temple.js';
import { PEOPLE, peopleMaterial } from './people.js';
import { buildTrains } from './trains.js';
import { setVehicleNight } from './vehicles.js';
import { buildAirport } from './airport.js';
import { beachProps, beachGeo } from './coast.js';

/**
 * GREATER CHENNAI — from the harbour to Adyar.
 * Every box is a real OpenStreetMap footprint (reduced to its oriented rectangle), every road,
 * river and beach is where it really is, and each mapped temple, mosque and church gets a tower.
 * The landmarks that make the coastline recognisable are modelled by hand at their true positions.
 */
/** undo scripts/build-region.mjs pack(): byte planes back into columns */
async function boxes(name) {
  const res = await fetch(`/data/${name}.bin`); if (!res.ok) throw new Error('map data ' + name);
  let raw = new Uint8Array(await res.arrayBuffer()); if (raw[0] === 0x1f && raw[1] === 0x8b) raw = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const n = new DataView(raw.buffer).getUint32(0, true), at = (k, i) => raw[4 + k * n + i], o = { n, x: new Float32Array(n), z: new Float32Array(n), w: new Float32Array(n), d: new Float32Array(n), a: new Float32Array(n), h: new Float32Array(n), c: new Uint8Array(n) }; let x = 0, z = 0;
  for (let i = 0; i < n; i++) { const u = at(0, i) | (at(1, i) << 8), v = at(2, i) | (at(3, i) << 8); x = ((x + ((u >>> 1) ^ -(u & 1))) << 16) >> 16; z = ((z + ((v >>> 1) ^ -(v & 1))) << 16) >> 16; o.x[i] = x / 2; o.z[i] = z / 2; o.w[i] = (at(4, i) | (at(5, i) << 8)) / 5; o.d[i] = (at(6, i) | (at(7, i) << 8)) / 5; o.a[i] = (at(8, i) / 255) * Math.PI; o.h[i] = at(9, i) / 2; o.c[i] = at(10, i); }
  return o;
}
export async function loadRegion(quality) {
  const [j, t, ...parts] = await Promise.all([fetch('/data/chennai.json').then((r) => r.json()), fetch('/data/chennai-trees.bin').then((r) => r.arrayBuffer()), boxes('city-a'), ...(quality === 'low' ? [] : [boxes('city-b')])]);
  j.yards = new Int16Array(t); j.boxes = parts;
  // longest coastline, south to north, trimmed to what the camera can ever see
  const co = j.coast.map((c) => { const o = []; for (let i = 0; i < c.length; i += 2) o.push([c[i], c[i + 1]]); return o; }).sort((a, b) => b.length - a.length)[0]; if (co[0][1] < co.at(-1)[1]) co.reverse();
  j.coastLine = co.filter(([, z]) => z > -14000 && z < 24000);
  j.pts = (a, from = 0) => { const o = []; for (let i = from; i < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
  return j;
}
export const REGION_BOUNDS = { xmin: -14200, xmax: 3400, zmin: -4900, zmax: 13200 };

/** 10 m per pixel raster of the whole region: r water, g green, b sand, a distance out to sea */
export function regionMask(R) {
  const S = 10, x0 = -14900, z0 = -5600, W = 1930, H = 1960, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d', { willReadFrequently: true });
  const path = (p) => { c.beginPath(); p.forEach(([x, z], i) => (i ? c.lineTo((x - x0) / S, (z - z0) / S) : c.moveTo((x - x0) / S, (z - z0) / S))); };
  const layer = (f) => { c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.fillStyle = c.strokeStyle = '#fff'; c.lineJoin = c.lineCap = 'round'; f(); const d = c.getImageData(0, 0, W, H).data, o = new Uint8Array(W * H); for (let i = 0; i < o.length; i++) o[i] = d[i * 4]; return o; };
  const coast = R.coastLine;
  const water = layer(() => {
    path([...coast, [9000, coast.at(-1)[1]], [9000, coast[0][1]]]); c.closePath(); c.fill();
    R.water.forEach((w) => { path(R.pts(w)); c.closePath(); c.fill(); }); R.canals.forEach((w) => { c.lineWidth = w[0] / S; path(R.pts(w, 1)); c.stroke(); });
    c.fillStyle = c.strokeStyle = '#000'; R.holes.forEach((w) => { path(R.pts(w)); c.closePath(); c.fill(); });
  });
  const green = layer(() => { R.green.forEach((w) => { path(R.pts(w)); c.closePath(); c.fill(); }); c.fillStyle = '#d8d8d8'; R.airport.field.forEach((w) => { path(w); c.closePath(); c.fill(); }); c.fillStyle = '#000'; R.airport.aprons.forEach((w) => { path(w); c.closePath(); c.fill(); }); c.fillStyle = '#fff'; c.fillStyle = '#ccc'; R.pitch.forEach((w) => { path(R.pts(w)); c.closePath(); c.fill(); }); });
  const sand = layer(() => { R.sand.forEach((w) => { path(R.pts(w)); c.closePath(); c.fill(); }); c.lineWidth = 60 / S; path(coast.filter(([, z]) => z > 900)); c.stroke(); });
  const s1 = smoothOut(water, W, H, 3), s2 = smoothOut(green, W, H, 1), s3 = smoothOut(sand, W, H, 2), sea = layer(() => { path([...coast, [9000, coast.at(-1)[1]], [9000, coast[0][1]]]); c.closePath(); c.fill(); }), s4 = smoothOut(sea, W, H, 13), data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = s1[i]; data[i * 4 + 1] = s2[i]; data[i * 4 + 2] = s3[i]; data[i * 4 + 3] = s4[i]; }
  const tex = new THREE.DataTexture(data, W, H); tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
  const at = (a) => (x, z) => { const i = Math.round((x - x0) / S), k = Math.round((z - z0) / S); return i < 0 || k < 0 || i >= W || k >= H ? 0 : a[k * W + i] / 255; };
  return { tex, water: at(water), green: at(green), sand: at(sand), uniforms: { tReg: { value: tex }, uReg: { value: new THREE.Vector4(x0 - S / 2, z0 - S / 2, 1 / (W * S), 1 / (H * S)) } } };
}

const TINT = ['#efe7d6', '#e9dfc8', '#f1e3c0', '#e4d6b8', '#d9d4c7', '#cfd6cf', '#c9d9c4', '#e8c9b8', '#dfc7c9', '#c7d3dc', '#e6d29f', '#d6b48c', '#cbbfae', '#b9b5ac', '#f2efe6', '#d8cdb0', '#a9c7c9', '#e7a98f', '#f0d27c', '#b7c98e'];

export function buildRegion(R, engine, { ground, mask, landmarks }) {
  const group = new THREE.Group(); group.name = 'region';
  const q = engine.quality, low = q === 'low';
  const clear = [...landmarks.map((l) => [l.p[0], l.p[1], l.clear ?? 40])];
  const isClear = (x, z) => { for (const [a, b, r] of clear) if (Math.abs(x - a) < r && Math.abs(z - b) < r) return false; return true; };

  // ---- buildings: 700 m tiles of instanced boxes
  const T = 700, cells = new Map(), tops = [];
  for (const B of R.boxes) for (let i = 0; i < B.n; i++) { const x = B.x[i], z = B.z[i]; if (!isClear(x, z)) continue; const k = Math.floor(x / T) + ',' + Math.floor(z / T); let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push([B, i]); }
  const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0); { const ix = [...box.index.array]; ix.splice(18, 6); box.setIndex(ix); box.clearGroups(); }
  const mat = facadeMaterial({ instanced: true }), pal = TINT.map((c) => new THREE.Color(c)), tiles = [];
  for (const [key, list] of cells) {
    const g = new THREE.InstancedBufferGeometry(); g.index = box.index; for (const a of ['position', 'normal', 'uv']) g.setAttribute(a, box.attributes[a]);
    // biggest first: a distant tile draws only the head of its list
    list.sort(([A, i], [B, j]) => B.w[j] * B.d[j] * B.h[j] - A.w[i] * A.d[i] * A.h[i]);
    const N = list.length, aI = new Float32Array(N * 4), M4 = new Float32Array(N * 16), im = new THREE.InstancedMesh(g, mat, N), C = new Float32Array(N * 3);
    for (let j = 0; j < N; j++) {
      const [B, i] = list[j], x = B.x[i], z = B.z[i], w = B.w[i], d = B.d[i], a = B.a[i], h = B.h[i], s = hash(x * 0.37 + z * 1.71), c = Math.cos(a), n2 = Math.sin(a), q2 = pal[Math.floor(hash(x * 1.7 + z) * pal.length)];
      M4.set([w * c, 0, w * n2, 0, 0, h, 0, 0, -d * n2, 0, d * c, 0, x, 0, z, 1], j * 16); C.set([q2.r, q2.g, q2.b], j * 3); aI.set([hash(x * 2.3 + z * 0.9), B.c[i], 0, 0], j * 4);
      if (!low && w * d > 40 && w * d < 1400) tops.push([x, h, z, w, d, a, s, TINT[pal.indexOf(q2)]]);
    }
    im.instanceMatrix = new THREE.InstancedBufferAttribute(M4, 16); im.instanceColor = new THREE.InstancedBufferAttribute(C, 3); g.setAttribute('aI', new THREE.InstancedBufferAttribute(aI, 4));
    im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); im.matrixAutoUpdate = false; group.add(im);
    const [tx, tz] = key.split(',').map((v) => (+v + 0.5) * T); tiles.push({ im, x: tx, z: tz, n: N });
  }
  const reach = { high: 11000, medium: 6500, low: 2600 }[q]; let acc = 1;
  engine.onUpdate((dt) => { acc += dt; if (acc < 0.25) return; acc = 0; const p = engine.camera.position, half = engine.sun.shadow.camera.right + T, tg = engine.controls.target; for (const t of tiles) { const d = Math.hypot(p.x - t.x, p.y, p.z - t.z); t.im.visible = d < reach; t.im.count = Math.ceil(t.n * THREE.MathUtils.clamp(1.25 - d / 9000, 0.35, 1)); t.im.castShadow = Math.abs(t.x - tg.x) < half && Math.abs(t.z - tg.z) < half; } });
  // terraces: tanks, stair heads and parapets on the real roofs, only near the camera
  if (!low) {
    const tank = [], head = [], para = [], cu = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    for (const [x, h, z, w, d, a, s, hue] of tops) {
      const c = Math.cos(a), sn = Math.sin(a), at = (u, v) => ({ x: x + u * c - v * sn, z: z + u * sn + v * c });
      if (s > 0.3) tank.push({ ...at(w * 0.28 * (s > 0.6 ? 1 : -1), d * 0.25), y: h, sx: 0.6 + s * 0.3 });
      if (hash(x * 5.1) > 0.35) head.push({ ...at(-w * 0.22, -d * 0.2), y: h, ry: -a, sx: Math.min(3.6, w * 0.4), sy: 2.4, sz: Math.min(2.8, d * 0.35), c: hue });
      if (q === 'high' || s > 0.5) for (const [u, v, L, r] of [[0, d / 2 - 0.1, w, 0], [0, -d / 2 + 0.1, w, 0], [w / 2 - 0.1, 0, d, Math.PI / 2], [-w / 2 + 0.1, 0, d, Math.PI / 2]]) para.push({ ...at(u, v), y: h - 0.05, ry: -a + r, sx: L, sy: 0.85, sz: 0.2, c: hue });
    }
    const wall = weathered(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 }), { amount: 0.55, scale: 0.8, relief: 0.25, key: 'parapet' });
    group.add(scatter(engine, new THREE.CylinderGeometry(0.75, 0.78, 1.4, 10).translate(0, 0.95, 0), new THREE.MeshStandardMaterial({ color: '#141517', roughness: 0.42 }), tank, { tile: 420, maxDist: 900 }));
    group.add(scatter(engine, cu, wall, head, { tile: 420, maxDist: 1500 }), scatter(engine, cu, wall, para, { tile: 420, maxDist: 800 }));
  }
  // the largest buildings keep their real outlines
  const pos = [], nor = [], uv = [], cl = [], inf = [], col = new THREE.Color();
  R.big.forEach((b, i) => {
    let o = R.pts(b, 1); const h = b[0] / 10, ctr = centroid(o); if (!isClear(...ctr)) return; let A = 0; o.forEach((p, k) => { const t = o[(k + 1) % o.length]; A += p[0] * t[1] - t[0] * p[1]; }); if (A < 0) o = o.slice().reverse();
    const sd = hash(i * 3.3), fl = Math.max(1, Math.round(h / 3.3)); col.set(TINT[Math.floor(hash(i * 9.1) * TINT.length)]);
    const put = (x, y, z, nx, ny, nz, u, v, w) => { pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(u, v); cl.push(col.r, col.g, col.b); inf.push(-9, w, sd, 1); };
    let u = 0; for (let k = 0; k < o.length; k++) { const a = o[k], c = o[(k + 1) % o.length], dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.3) continue; const nx = dz / L, nz = -dx / L, nb = Math.max(1, Math.round(L / 3.3)), q4 = [[a, 0, u, 0], [a, h, u, fl - 0.001], [c, h, u + nb, fl - 0.001], [c, 0, u + nb, 0]]; for (const j of [0, 1, 2, 0, 2, 3]) put(q4[j][0][0], q4[j][1], q4[j][0][1], nx, 0, nz, q4[j][2], q4[j][3], 1); u += nb; }
    try { const rg = polygonGeometry(o, [], h).toNonIndexed().attributes.position; for (let k = 0; k < rg.count; k++) put(rg.getX(k), h, rg.getZ(k), 0, 1, 0, 0, 0, 0); } catch { /* a self-crossing outline keeps its walls */ }
  });
  { const g = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', cl, 3], ['aInfo', inf, 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s)); const mm = facadeMaterial(); const me = new THREE.Mesh(g, mm); me.castShadow = me.receiveShadow = true; group.add(me); }

  // ---- roads, railways, water
  const rank = { motorway: 2, trunk: 2, primary: 2, secondary: 1.5, tertiary: 1, residential: 0, unclassified: 0 }, hgt = { residential: 0.12, unclassified: 0.12, tertiary: 0.15, secondary: 0.19, primary: 0.22, trunk: 0.22, motorway: 0.22 }, lamps = [], avenue = [], RR = rng(77);
  for (const [cls, list] of Object.entries(R.roads)) {
    if (low && rank[cls] < 1) continue;
    const raw = list.map((r) => { const l = R.pts(r, 2), w = r[0] / 10; if (l.length < 2) return null; let L = 0; for (let i = 1; i < l.length; i++) L += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); const H = 5.5, rp = Math.min(60, L / 2.2), rb = ribbon(l, w, hgt[cls], r[1] && L > 90 ? (s) => hgt[cls] + H * Math.min(1, s / rp, (L - s) / rp) : r[1] ? () => 0.9 : null); if (rb) rb.w = w;
      if (rank[cls] >= 1 && !r[1]) for (let i = 1, c = 8; i < l.length; i++) { const a = l[i - 1], b = l[i], D = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / D, uz = (b[1] - a[1]) / D; for (; c < D; c += 24) { const sd = RR() < 0.5 ? 1 : -1, o = (w / 2 + 2) * sd, x = a[0] + ux * c - uz * o, z = a[1] + uz * c + ux * o; if (mask.water(x, z) > 0.2) continue; if (RR() < 0.62) avenue.push({ x, z, s: 0.65 + RR() * 0.6, type: RR() < 0.55 ? 'rain' : 'neem' }); else lamps.push([x, z]); } c -= D; }
      return rb; });
    const me = new THREE.Mesh(mergeRaw(raw, (rb) => [rb.w, rank[cls]]), ground.roadMat); me.receiveShadow = true; group.add(me);
  }
  const bed = R.rails.map((r) => ribbon(R.pts(r, 1), 3.6, r[0] ? 6 : 0.17)).filter(Boolean), rl = R.rails.flatMap((r) => { const l = R.pts(r, 1); return [-0.84, 0.84].map((o) => ribbon(l.map((p, i) => { const a = l[Math.max(0, i - 1)], b = l[Math.min(l.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - ((b[1] - a[1]) / L) * o, p[1] + ((b[0] - a[0]) / L) * o]; }), 0.2, r[0] ? 6.3 : 0.42)); }).filter(Boolean);
  group.add(new THREE.Mesh(mergeRaw(bed), weathered(new THREE.MeshStandardMaterial({ color: '#5f574c', roughness: 1 }), { amount: 0.6, scale: 2, key: 'bed' })), new THREE.Mesh(mergeRaw(rl), new THREE.MeshStandardMaterial({ color: '#8d8f94', metalness: 0.85, roughness: 0.35 })));
  const wg = []; const flat = (g) => { const f = g.index ? g.toNonIndexed() : g; for (const a of Object.keys(f.attributes)) if (a !== 'position') f.deleteAttribute(a); wg.push(f); };
  const core = (p) => p.every(([x, z]) => Math.abs(x) < 1000 && z > -800 && z < 860);
  R.water.forEach((w) => { const p = R.pts(w); if (core(p)) return; try { flat(polygonGeometry(p, R.holes.map((h) => R.pts(h)).filter((h) => inPoly(h[0], p)), 0.09)); } catch { /* skip a broken ring */ } });
  R.canals.forEach((w) => { const rb = ribbon(R.pts(w, 1), w[0], 0.07); if (rb) flat(mergeRaw([rb])); });
  const C = R.coastLine;
  { const g = mergeGeometries(wg); g.computeVertexNormals(); group.add(new THREE.Mesh(g, ground.water)); }
  // breakwaters and piers of the harbour
  const stone = weathered(new THREE.MeshStandardMaterial({ color: '#77726a', roughness: 0.95 }), { amount: 0.6, key: 'pier' });
  R.piers.forEach((p) => { const l = R.pts(p); if (l.length < 2) return; const closed = l.length > 3 && Math.hypot(l[0][0] - l.at(-1)[0], l[0][1] - l.at(-1)[1]) < 2; let g; if (closed) { try { g = new THREE.ExtrudeGeometry(new THREE.Shape(l.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: 2.4, bevelEnabled: false }).rotateX(-Math.PI / 2); } catch { return; } } else { const rb = ribbon(l, 9, 2.2); g = mergeRaw([rb]); } const me = new THREE.Mesh(g, stone); me.castShadow = me.receiveShadow = true; group.add(me); });

  // ---- street lamps as light alone: at this distance a lamp is its glow
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap(([x, z]) => [x, 8, z]), 3));
  const lampU = { uK: { value: 0 }, uPx: { value: 900 } };
  const pts = new THREE.Points(lg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: lampU, vertexShader: 'uniform float uPx; varying float vK; void main(){ vec4 v = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = clamp(uPx * 5.0 / -v.z, 2.6, 70.0); vK = clamp(1800.0 / -v.z, 0.35, 1.0); }', fragmentShader: 'uniform float uK; varying float vK; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(1.0 - d, 0.0), 2.0) * uK * vK; if (a < 0.004) discard; gl_FragColor = vec4(vec3(1.0, 0.62, 0.28) * a * 5.0, a); }' }));
  pts.frustumCulled = false; group.add(pts); engine.onUpdate(() => { lampU.uPx.value = engine.renderer.domElement.height * 1.7; });

  // ---- trees: parks and avenues
  const trees = []; const cap = { high: 26000, medium: 12000, low: 2500 }[q];
  const greens = R.green.map((g) => R.pts(g)).filter((p) => !core(p));
  let room = cap - Math.min(avenue.length, cap * 0.45); for (const p of greens) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } const st = (x1 - x0) * (z1 - z0) > 4e5 ? 17 : 12; for (let x = x0; x < x1 && room > 0; x += st) for (let z = z0; z < z1; z += st) { const a = x + (RR() - 0.5) * st, b = z + (RR() - 0.5) * st; if (RR() < 0.72 && inPoly([a, b], p) && mask.water(a, b) < 0.3) { trees.push({ x: a, z: b, s: 0.7 + RR() * 0.75, type: RR() < 0.14 ? 'palm' : RR() < 0.55 ? 'rain' : 'neem' }); room--; } } }
  for (let i = 0; i < avenue.length && trees.length < cap; i++) trees.push(avenue[i]);
  for (let i = 0, st = Math.max(1, Math.ceil(R.yards.length / 2 / (low ? 1500 : q === 'high' ? 64000 : 20000))); i < R.yards.length / 2; i += st) trees.push({ x: R.yards[i * 2] / 2, z: R.yards[i * 2 + 1] / 2, s: 0.55 + RR() * 0.6, type: RR() < 0.2 ? 'palm' : RR() < 0.45 ? 'rain' : 'neem' });
  // coconut palms behind the beach
  for (let i = 0; i < C.length - 1; i += 1) { const [x, z] = C[i]; if (z < 1800) continue; for (let k = 0; k < 3; k++) { const px = x - 300 - RR() * 40, pz = z + (RR() - 0.5) * 120; if (!mask.water(px, pz)) trees.push({ x: px, z: pz, s: 0.85 + RR() * 0.4, type: 'palm' }); } }
  R.trees = trees;

  // ---- places of worship
  const shrine = (r) => {
    const parts = [];
    if (r === 'muslim') { const wall = new THREE.BoxGeometry(16, 8, 13).translate(0, 4, 0), dm = new THREE.SphereGeometry(4.2, 18, 10, 0, 6.3, 0, 1.75).translate(0, 8.6, 0); parts.push(wall, dm); for (const [x, z] of [[-8, 6.5], [8, 6.5]]) parts.push(new THREE.CylinderGeometry(0.75, 1, 19, 10).translate(x, 9.5, z), new THREE.SphereGeometry(1.15, 10, 8).translate(x, 19.4, z)); }
    else { parts.push(new THREE.BoxGeometry(9, 9, 20).translate(0, 4.5, 0), new THREE.CylinderGeometry(6.6, 6.6, 20.6, 3).rotateX(Math.PI / 2).rotateZ(Math.PI).scale(0.95, 0.5, 1).translate(0, 10.4, 0), new THREE.BoxGeometry(5, 17, 5).translate(0, 8.5, 12), new THREE.ConeGeometry(3.6, 11, 4).rotateY(Math.PI / 4).translate(0, 22.5, 12)); }
    return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  };
  const white = bayMaterial('gothic', { color: '#ffffff' }), green = weathered(new THREE.MeshStandardMaterial({ color: '#dfe9df', roughness: 0.7 }), { amount: 0.4, key: 'mosque' });
  const by = { hindu: [], muslim: [], christian: [] }; R.worship.forEach((w, i) => { if (!isClear(...w.p)) return; (by[w.r] || by.hindu).push({ x: w.p[0], z: w.p[1], ry: Math.round(hash(i) * 4) * (Math.PI / 2) + 0.1, sx: 0.75 + hash(i * 3) * 0.45 }); });
  group.add(scatter(engine, shrine('muslim'), green, by.muslim, { tile: 1200, maxDist: 6000 }), scatter(engine, shrine('christian'), white, by.christian, { tile: 1200, maxDist: 6000 }));
  // every mapped Hindu temple raises a small painted gopuram; geometry merged per material and instanced
  const proto = rajagopuram({ w: 8, d: 5.4, tiers: 4, baseH: 4.6, tierH: 1.9 }); proto.updateMatrixWorld(true); const mats = new Map(), im4 = new THREE.Matrix4();
  proto.traverse((o) => { if (!o.isMesh) return; const add = (mx, clr) => { let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); g.applyMatrix4(mx); (mats.get(o.material) || mats.set(o.material, []).get(o.material)).push(g); void clr; }; if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, im4); add(im4.clone().premultiply(o.matrixWorld)); } else add(o.matrixWorld); });
  for (const [mt, gs] of mats) { const g = mergeGeometries(gs); if (g) group.add(scatter(engine, g, mt, by.hindu, { tile: 1200, maxDist: low ? 900 : 3800 })); }
  R.towers = by.hindu.map((h) => [h.x, h.z]);

  // ---- the beach
  { const b = beachProps(C, mask), pm = weathered(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, side: THREE.DoubleSide }), { amount: 0.25, key: 'beach' });
    group.add(scatter(engine, beachGeo.stall(), pm, b.stalls, { tile: 500, maxDist: 2200 }), scatter(engine, beachGeo.boat(), pm, b.boats, { tile: 500, maxDist: 2200 }), scatter(engine, beachGeo.umbrella(), pm, b.umbrellas, { tile: 500, maxDist: 1500 })); if (!low) { const folk = peopleMaterial(0.1); group.add(...['man', 'saree', 'veshti'].map((k, i) => scatter(engine, PEOPLE[k](), folk, b.people.filter((_, n) => [0, 1, 0, 1, 2][n % 5] === i), { tile: 300, maxDist: 520 }))); } }

  const air = buildAirport(R, engine, { group });
  group.add(flow(R, engine, lampU, low), buildTrains(R, engine));

  for (const l of landmarks) { const g = l.build(); g.position.set(l.p[0], 0, l.p[1]); if (l.ry) g.rotation.y = l.ry; g.traverse((o) => { if (o.isMesh && o.userData.shadow !== false) { o.castShadow = true; o.receiveShadow = true; } }); group.add(g); l.group = g; }
  const spin = landmarks.map((l) => l.group.userData.spin).filter(Boolean); engine.onUpdate((dt, t) => spin.forEach((b) => (b.rotation.y = t * 0.55)));
  return { group, setNight: (k) => { lampU.uK.value = k; air.setNight(k); setVehicleNight(k); for (const l of landmarks) l.group?.userData.setNight?.(k); } };
}

/** traffic for a whole city, moved entirely on the GPU: each car slides along its road segment and hands over to the next */
function flow(R, engine, lampU, low) {
  const A = [], S = [], col = [], gap = low ? 130 : 62, pal = ['#eeeeec', '#c9ccd0', '#8b9096', '#2d2f33', '#7a1f24', '#2f4f7a', '#e8c21c', '#e8c21c', '#d9d5c9'].map((c) => new THREE.Color(c)); let id = 0;
  for (const cls of ['trunk', 'primary', 'secondary', ...(low ? [] : ['tertiary'])]) for (const r of R.roads[cls] || []) {
    const w = r[0] / 10, p = R.pts(r, 2), br = r[1] ? 1 : 0; for (const dir of [1, -1]) { const l = dir > 0 ? p : p.slice().reverse(); let s = 0; const lane = w * 0.24, v = 8 + hash(id++) * 5;
      for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue; const n = Math.ceil(L / gap); for (let k = 0; k < n; k++) { const c = pal[Math.floor(hash(id * 7 + k + i * 3) * pal.length)]; A.push(a[0], a[1], b[0], b[1]); S.push(s, L, k, v, lane, n * gap, br, 0); col.push(c.r, c.g, c.b); } s += L; } }
  }
  const N = A.length / 4, body = new THREE.BoxGeometry(1.72, 0.75, 4.1).translate(0, 0.72, 0), cab = new THREE.BoxGeometry(1.5, 0.62, 2.2).translate(0, 1.38, -0.2), g0 = mergeGeometries([body, cab]), kind = new Float32Array(48).fill(1, 24);
  const g = new THREE.InstancedBufferGeometry(); g.index = g0.index; for (const a of ['position', 'normal']) g.setAttribute(a, g0.attributes[a]); g.setAttribute('aK', new THREE.BufferAttribute(kind, 1));
  const s8 = new Float32Array(S); const buf = new THREE.InstancedInterleavedBuffer(s8, 8);
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4)); g.setAttribute('aS', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('aT', new THREE.InterleavedBufferAttribute(buf, 4, 4)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(col), 3)); g.instanceCount = N;
  const uT = { value: 0 }; engine.onUpdate((dt) => { uT.value += dt; });
  const MOVE = `float sA = mod(aS.z * (aT.y / max(1.0, floor(aT.y / ${gap}.0 + 0.5))) + uT * aS.w - aS.x, aT.y); vec2 dA = normalize(aA.zw - aA.xy); float on = step(sA, aS.y); vec2 cA = aA.xy + dA * sA + vec2(-dA.y, dA.x) * -aT.x;`;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.25 });
  mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, { uT, uK: lampU.uK });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT; attribute vec4 aA, aS, aT; attribute vec3 aC; attribute float aK; varying vec3 vC; varying float vZ, vG;')
      .replace('#include <beginnormal_vertex>', `${MOVE} vec3 objectNormal = vec3(normal.x * dA.y + normal.z * dA.x, normal.y, -normal.x * dA.x + normal.z * dA.y);`)
      .replace('#include <begin_vertex>', 'vec3 q = position * on; vec3 transformed = vec3(cA.x + q.x * dA.y + q.z * dA.x, q.y + 0.2 - (1.0 - on) * 40.0 + aT.z * 0.8, cA.y - q.x * dA.x + q.z * dA.y); vC = aC; vZ = position.z; vG = aK;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uK; varying vec3 vC; varying float vZ, vG;').replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vC, vec3(0.03, 0.04, 0.05), vG * 0.85);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += uK * (1.0 - vG) * (smoothstep(2.0, 2.05, vZ) * vec3(9.0, 8.0, 6.2) + smoothstep(-2.0, -2.05, vZ) * vec3(5.0, 0.2, 0.1));'); };
  mat.customProgramCacheKey = () => 'nc-flow';
  const me = new THREE.Mesh(g, mat); me.frustumCulled = false; me.receiveShadow = true; me.name = 'flow'; R.flow = me; return me;
}
