#!/usr/bin/env node
/**
 * Greater Chennai: turns raw OpenStreetMap JSON (© OpenStreetMap contributors, ODbL) into the two
 * files behind the wider city, from the harbour down to Adyar.
 *
 *   node scripts/build-region.mjs <folder with roads.json misc.json rel.json poi.json c0..c6.json>
 *
 * public/data/city-a.bin, city-b.bin   every building as an oriented box, delta-coded and gzipped
 * public/data/chennai.json  roads, coast, rivers, parks, railways, places of worship, stations
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const DIR = process.argv[2];
/** every file whose name starts with n (roads.json, roads2.json …), without duplicates */
const read = (n) => { const ids = new Set(), out = []; for (const f of fs.readdirSync(DIR).filter((f) => new RegExp(`^${n}\\d?\\.json$`).test(f)).sort()) { let e; try { e = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')).elements; } catch { continue; } for (const x of e) { const k = x.type + x.id; if (!ids.has(k)) { ids.add(k); out.push(x); } } } return out; };
const O = { lat: 13.0825, lon: 80.2755 }, KX = Math.cos((O.lat * Math.PI) / 180) * 111320, KZ = 110574;
const P = (g) => [(g.lon - O.lon) * KX, -(g.lat - O.lat) * KZ], R = (v) => Math.round(v);
const CORE = { x0: -1030, x1: 1030, z0: -829, z1: 884 };
const inCore = ([x, z], p = 0) => x > CORE.x0 + p && x < CORE.x1 - p && z > CORE.z0 + p && z < CORE.z1 - p;
const hash = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
function rdp(p, e) { if (p.length < 3) return p; const a = p[0], b = p.at(-1), dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1e-9; let m = 0, k = 0; for (let i = 1; i < p.length - 1; i++) { const d = L < 1e-6 ? Math.hypot(p[i][0] - a[0], p[i][1] - a[1]) : Math.abs(dz * p[i][0] - dx * p[i][1] + b[0] * a[1] - b[1] * a[0]) / L; if (d > m) { m = d; k = i; } } return m > e ? [...rdp(p.slice(0, k + 1), e).slice(0, -1), ...rdp(p.slice(k), e)] : [a, b]; }
const flat = (p, e = 2) => rdp(p, e).flatMap(([x, z]) => [R(x), R(z)]);

// ---- buildings → smallest oriented rectangle around each footprint
function obb(r) {
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, z] of r) { const u = x * ux + z * uz, v = -x * uz + z * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const A = (u1 - u0) * (v1 - v0); if (!best || A < best.A) { const u = (u0 + u1) / 2, v = (v0 + v1) / 2; best = { A, c: [u * ux - v * uz, u * uz + v * ux], w: u1 - u0, d: v1 - v0, ang: Math.atan2(uz, ux) }; }
  }
  return best;
}
const recs = [], big = []; const seen = new Set();
const SKIP = /Ripon|Light ?house|San Thome.*(Basilica|Cathedral)|Santhome (Basilica|Church|Cathedral)|Valluvar|Chidambaram Stadium|Air Traffic Control|Control Tower/i;
for (const n of fs.readdirSync(DIR).filter((f) => /^[bcd]\d\.json$/.test(f) && fs.statSync(path.join(DIR, f)).size > 5000).map((f) => f.slice(0, -5))) for (const e of read(n)) {
  if (!e.geometry || seen.has(e.id)) continue; seen.add(e.id);
  const r = e.geometry.map(P); if (r.length < 4) continue; r.pop();
  const a = area(r); if (a < 12) continue; const o = obb(r); if (!o || inCore(o.c)) continue; const t = e.tags || {};
  if (SKIP.test(t.name || '') || t.building === 'roof' || t.aeroway) continue;
  let lv = parseFloat(t['building:levels']); const h0 = parseFloat(t.height), q = hash(e.id);
  if (!Number.isFinite(lv)) lv = a < 60 ? 1 + (q * 2 | 0) : a < 260 ? 1 + (q * 3.4 | 0) : a < 900 ? 2 + (q * 4 | 0) : 2 + (q * 4 | 0);
  const h = Number.isFinite(h0) ? h0 : lv * 3.3 + 0.6; const k = Math.sqrt(a / o.A);
  if (a > 1500 && k < 0.93) { big.push([R(h * 10), ...flat(r, 1)]); continue; }
  const s = k > 0.86 ? 1 : k * 1.04;
  recs.push([o.c[0], o.c[1], o.w * s, o.d * s, o.ang, h, lv >= 5 || a > 900 ? 1 : 0]);
}

// ---- lines, cut where the hand-detailed core begins
const cut = (p) => { const out = []; let cur = []; for (const q of p) { if (inCore(q, 2)) { if (cur.length) { cur.push(q); out.push(cur); cur = []; } } else { cur.push(q); } } if (cur.length > 1) out.push(cur); return out.filter((l) => l.length > 1); };
const enter = (p) => { const out = cut(p); return out; };
const W = { motorway: 16, trunk: 16, primary: 14, secondary: 11, tertiary: 8.5, residential: 5.5, unclassified: 6 };
const roads = {}; for (const e of read('roads')) { const c = e.tags.highway.replace('_link', ''); const one = e.tags.oneway === 'yes'; for (const l of enter(e.geometry.map(P))) (roads[c] ||= []).push([R((one ? W[c] * 0.72 : W[c]) * 10), e.tags.bridge ? 1 : 0, ...flat(l, 1.6)]); }
const misc = read('misc'), rel = read('rel'); const of = (f) => misc.filter((e) => e.type === 'way' && f(e.tags || {}));
const polys = (list, min = 60) => list.map((e) => e.geometry.map(P)).filter((r) => area(r) > min).map((r) => flat(r, 2));
const ring = (segs) => { segs = segs.map((s) => s.slice()); const out = [], eq = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5; while (segs.length) { let r = segs.shift(), g = 0; while (!eq(r[0], r.at(-1)) && g++ < 999) { const i = segs.findIndex((s) => eq(s[0], r.at(-1)) || eq(s.at(-1), r.at(-1))); if (i < 0) break; let s = segs.splice(i, 1)[0]; if (!eq(s[0], r.at(-1))) s.reverse(); r = r.concat(s.slice(1)); } out.push(r); } return out; };
const water = polys(of((t) => t.natural === 'water' || t.landuse === 'reservoir')); const holes = [];
for (const e of rel) if (e.tags?.natural === 'water') { const g = (role) => ring(e.members.filter((m) => m.type === 'way' && m.geometry && (m.role || 'outer') === role).map((m) => m.geometry.filter(Boolean).map(P))); g('outer').forEach((r) => area(r) > 60 && water.push(flat(r, 2))); g('inner').forEach((r) => area(r) > 60 && holes.push(flat(r, 2))); }
const coast = ring(of((t) => t.natural === 'coastline').map((e) => e.geometry.map(P))).sort((a, b) => b.length - a.length);
const poi = read('poi').map((e) => { const g = e.type === 'node' ? e : e.center || (e.bounds && { lat: (e.bounds.minlat + e.bounds.maxlat) / 2, lon: (e.bounds.minlon + e.bounds.maxlon) / 2 }); return g && { p: P(g).map(R), t: e.tags }; }).filter(Boolean);
const slim = (l) => l.map((x) => ({ p: x.p, n: x.t.name, ...(x.t['name:ta'] ? { ta: x.t['name:ta'] } : {}), ...(x.t.religion ? { r: x.t.religion } : {}) }));
const out = { source: '© OpenStreetMap contributors, ODbL 1.0', count: recs.length + big.length,
  roads, coast: coast.map((c) => flat(c, 3)), water, holes, canals: of((t) => t.waterway).map((e) => [e.tags.waterway === 'river' ? 40 : 14, ...flat(e.geometry.map(P), 3)]),
  sand: polys(of((t) => /beach|sand/.test(t.natural || ''))), green: polys(of((t) => t.natural === 'wood' || /park|garden|golf|nature/.test(t.leisure || '') || /grass|forest|cemetery|recreation/.test(t.landuse || '')), 400), pitch: polys(of((t) => /pitch/.test(t.leisure || '')), 400),
  rails: of((t) => t.railway === 'rail' || t.railway === 'light_rail').flatMap((e) => enter(e.geometry.map(P)).map((l) => [e.tags.bridge ? 1 : 0, ...flat(l, 1.5)])), piers: of((t) => /pier|breakwater|groyne/.test(t.man_made || '')).map((e) => flat(e.geometry.map(P), 2)), big,
  worship: slim(poi.filter((x) => x.t.amenity === 'place_of_worship' && !inCore(x.p))), stations: slim(poi.filter((x) => x.t.railway === 'station' && x.t.name)), areas: slim(poi.filter((x) => x.t.place && x.t.name)), sights: slim(poi.filter((x) => x.t.historic || x.t.tourism || x.t.man_made || x.t.leisure)) };
// ---- the airport, exactly as surveyed: every runway, taxiway, apron, terminal and gate
const aero = read('aero').filter((e) => e.type === 'way' && e.geometry), kind = (k) => aero.filter((e) => e.tags?.aeroway === k), line = (e) => e.geometry.map(P).map(([x, z]) => [Math.round(x * 2) / 2, Math.round(z * 2) / 2]);
out.airport = { runways: kind('runway').map((e) => ({ ref: e.tags.ref || '', w: parseFloat(e.tags.width) || 45, p: line(e) })), taxiways: [...kind('taxiway'), ...kind('taxilane')].map((e) => ({ ref: e.tags.ref || '', w: parseFloat(e.tags.width) || 23, p: line(e) })), aprons: kind('apron').map(line), terminals: kind('terminal').map((e) => ({ n: e.tags.name || e.tags.ref || '', h: parseFloat(e.tags.height) || 0, p: line(e) })), hangars: kind('hangar').map(line), bridges: kind('jet_bridge').map(line), stands: kind('parking_position').map((e) => ({ ref: e.tags.ref || '', p: line(e) })), field: kind('aerodrome').map(line), gates: read('aero').filter((e) => e.type === 'node').map((e) => ({ ref: e.tags.ref || '', p: P(e).map(R) })) };

// ---- estimated infill. Whole neighbourhoods have streets on the map but no houses yet; left bare they
// would read as wasteland. Modest houses go up along those real streets, only where nothing is mapped.
const G = 3, gx0 = -14800, gz0 = -5800, GW = Math.ceil(18600 / G), GH = Math.ceil(19600 / G), occ = new Uint8Array(GW * GH);
const fill = (r) => { let z0 = 1e9, z1 = -1e9; for (const p of r) { z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } for (let j = Math.max(0, Math.floor((z0 - gz0) / G)); j <= Math.min(GH - 1, Math.ceil((z1 - gz0) / G)); j++) { const z = gz0 + (j + 0.5) * G, xs = []; for (let i = 0, k = r.length - 1; i < r.length; k = i++) { const a = r[i], b = r[k]; if ((a[1] > z) !== (b[1] > z)) xs.push(a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0])); } xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) occ.fill(1, j * GW + Math.max(0, Math.round((xs[i] - gx0) / G)), j * GW + Math.max(0, Math.min(GW, Math.round((xs[i + 1] - gx0) / G)))); } };
const rect = (x, z, w, d, a) => { const c = Math.cos(a), s = Math.sin(a); return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]) => [x + (u * c - v * s) / 2, z + (u * s + v * c) / 2]); };
const stroke = (l, w) => { for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 0.5) fill(rect((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, L + w * 0.6, w, Math.atan2(b[1] - a[1], b[0] - a[0]))); } };
const un = (f, k = 0) => { const o = []; for (let i = k; i < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
recs.forEach((r) => fill(rect(r[0], r[1], r[2] + 2, r[3] + 2, r[4]))); big.forEach((b) => fill(un(b, 1)));
[water, out.green, out.pitch, out.sand].forEach((l) => l.forEach((p) => fill(un(p)))); out.airport.field.forEach(fill); out.canals.forEach((c) => stroke(un(c, 1), c[0] + 10)); out.rails.forEach((c) => stroke(un(c, 1), 14));
fill([[CORE.x0 - 8, CORE.z0 - 8], [CORE.x1 + 8, CORE.z0 - 8], [CORE.x1 + 8, CORE.z1 + 8], [CORE.x0 - 8, CORE.z1 + 8]]); { const c = out.coast.map((c) => un(c)).sort((a, b) => b.length - a.length)[0]; fill([...c.map(([x, z]) => [x - 90, z]), [9000, c.at(-1)[1]], [9000, c[0][1]]]); }
for (const [x, z, r] of [[-603, 5398, 62], [-705, 5418, 60], [-737, 5480, 66], [-737, 5372, 66], [104, 3156, 55], [259, 3170, 58], [251, 5407, 60], [423, 4733, 40], [1101, 996, 60], [407, 2180, 145], [-985, 1968, 50], [-3658, 3140, 90], [1290, -500, 95], [748, 1772, 50], [-2212, 3031, 50], [1100, 1950, 90]]) fill(rect(x, z, r * 1.6, r * 1.6, 0));
for (const x of out.worship) fill(rect(x.p[0], x.p[1], 24, 24, 0));
Object.values(roads).forEach((l) => l.forEach((r) => stroke(un(r, 2), r[0] / 10 + 1.5)));
const free = (r) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } if (x0 < gx0 + 200 || z0 < gz0 + 900 || z1 > 13450) return false; for (let k = 0; k < 5; k++) for (let m = 0; m < 5; m++) { const u = k / 4, v = m / 4, x = (r[0][0] * (1 - u) + r[1][0] * u) * (1 - v) + (r[3][0] * (1 - u) + r[2][0] * u) * v, z = (r[0][1] * (1 - u) + r[1][1] * u) * (1 - v) + (r[3][1] * (1 - u) + r[2][1] * u) * v; if (occ[Math.floor((z - gz0) / G) * GW + Math.floor((x - gx0) / G)]) return false; } return true; };
const mapped = recs.length, trees = []; let sd = 7; const rnd = () => hash(sd++ * 1.37);
for (const row of [0, 1, 2]) for (const cls of ['primary', 'secondary', 'tertiary', 'unclassified', 'residential']) for (const f of roads[cls] || []) {
  if (f[1]) continue; const l = un(f, 2), rw = f[0] / 20, main = cls !== 'residential' && cls !== 'unclassified';
  for (const side of [-1, 1]) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; let s = 2;
    while (s < L - 5) { const w = 7.5 + rnd() * (main ? 9 : 5.5), d = 9 + rnd() * 6, o = rw + 2.2 + rnd() * 1.4 + d / 2 + row * 15.5; if (s + w > L + 3) break; const m = s + w / 2, x = a[0] + ux * m - uz * o * side, z = a[1] + uz * m + ux * o * side, r = rect(x, z, w + 0.6, d + 0.6, Math.atan2(uz, ux));
      if (free(r)) { if (rnd() < 0.13) trees.push([x, z]); else { const q = rnd(), lv = main ? 2 + (q * 4 | 0) : 1 + (q * 3.3 | 0); recs.push([x, z, w, d, Math.atan2(uz, ux), lv * 3.3 + 0.6, lv >= 5 ? 1 : 0]); if (rnd() < 0.1) trees.push([a[0] + ux * s - uz * (rw + 1.4) * side, a[1] + uz * s + ux * (rw + 1.4) * side]); } fill(r); } s += w + 0.5 + (rnd() < 0.12 ? 4 : rnd() * 1.2); } }
}
// what is still open between the houses is yards, and Chennai's yards have neem, mango and coconut in them
for (let i = 0; i < 420000 && trees.length < 95000; i++) { const x = gx0 + 300 + rnd() * 18000, z = gz0 + 900 + rnd() * 18200, c = Math.floor((z - gz0) / G) * GW + Math.floor((x - gx0) / G); if (z > 13400 || occ[c] || occ[c + 1] || occ[c - 1] || occ[c + GW] || occ[c - GW]) continue; let n = 0; for (const o of [9, -9, 9 * GW, -9 * GW]) n += occ[c + o] || 0; if (n < 1) continue; trees.push([x, z]); for (const o of [0, 1, -1, GW, -GW]) occ[c + o] = 1; }
out.count = mapped + big.length; out.estimated = recs.length - mapped;
const tb = Buffer.alloc(trees.length * 4); trees.forEach(([x, z], i) => { tb.writeInt16LE(R(x * 2), i * 4); tb.writeInt16LE(R(z * 2), i * 4 + 2); }); fs.writeFileSync('public/data/chennai-trees.bin', tb);

// ---- pack. Sorted along a Z-curve and stored column by column as byte planes, neighbours differ by almost
// nothing, so gzip gets each building down to about five bytes. Part a alone is a complete-looking city for phones.
const morton = (x, z) => { let m = 0; for (let b = 0; b < 12; b++) m |= (((x >> b) & 1) << (2 * b)) | (((z >> b) & 1) << (2 * b + 1)); return m >>> 0; };
const pack = (name, l) => {
  l = l.map((r) => [r, morton(Math.floor((r[0] + 16000) / 12), Math.floor((r[1] + 16000) / 12))]).sort((a, b) => a[1] - b[1]).map((x) => x[0]); const n = l.length, o = Buffer.alloc(4 + n * 11); o.writeUInt32LE(n, 0); let px = 0, pz = 0;
  l.forEach((r, i) => { const x = R(r[0] * 2), z = R(r[1] * 2), z2 = (v) => ((v << 1) ^ (v >> 31)) & 0xffff, dx = z2(((x - px) << 16) >> 16), dz = z2(((z - pz) << 16) >> 16), w = Math.min(65535, R(r[2] * 5)), d = Math.min(65535, R(r[3] * 5)); px = x; pz = z; let a = r[4] % Math.PI; if (a < 0) a += Math.PI; [dx & 255, dx >> 8, dz & 255, dz >> 8, w & 255, w >> 8, d & 255, d >> 8, R((a / Math.PI) * 255), Math.min(255, R(r[5] * 2)), r[6]].forEach((v, k) => (o[4 + k * n + i] = v)); });
  const z = zlib.gzipSync(o, { level: 9 }); fs.writeFileSync(`public/data/${name}.bin`, z); return `${name} ${n} (${z.length >> 10} KB)`; };
const A = [], B = []; recs.forEach((r, i) => (i % 4 === 0 || r[2] * r[3] > 320 ? A : B).push(r)); const buf = [pack('city-a', A), pack('city-b', B)];
for (const f of ['chennai.bin']) fs.rmSync('public/data/' + f, { force: true });


fs.writeFileSync('public/data/chennai.json', JSON.stringify(out));
console.log('mapped', out.count, 'estimated', out.estimated, 'trees', trees.length, '+', big.length, 'roads', Object.entries(roads).map(([k, v]) => k + ':' + v.length).join(' '), 'coast', out.coast.map((c) => c.length / 2), 'water', water.length, 'json KB', fs.statSync('public/data/chennai.json').size >> 10, ...buf);
