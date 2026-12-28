import * as THREE from 'three';
import { polygonGeometry, dense, ribbon, mergeRaw, centroid, lineLength } from './geo.js';
import { NOISE, WET, weathered } from '../core/glsl.js';
import { TEX } from '../core/textures.js';
import { LAND_GLSL } from './landcover.js';
import { makeWaterMaterial } from './sea.js';
import { Ocean, Ripples, seaSheet } from './ocean.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The diorama: plinth, ground plane, land-use areas, roads (with painted markings),
 * railway tracks, platforms with train sheds, rivers/canals/temple tanks.
 */

const AREA_STYLE = {
  park: { color: '#7f9a62', y: 0.08 },
  grass: { color: '#8ea36a', y: 0.07 },
  pitch: { color: '#93a86b', y: 0.09 },
  cemetery: { color: '#8b9573', y: 0.07 },
  railyard: { color: '#a59a8b', y: 0.03 },
  station: { color: '#cbbfae', y: 0.04 },
  fort: { color: '#a8a487', y: 0.04 },
  campus: { color: '#c8c1ad', y: 0.035 },
  parking: { color: '#a7a39b', y: 0.06 },
  market: { color: '#cdb79a', y: 0.06 },
};

const GREEN = new Set(['park', 'grass', 'pitch', 'cemetery', 'fort', 'campus']);

export function buildGround(city, engine, lc) {
  const group = new THREE.Group();
  const { xmin, xmax, zmin, zmax } = city.meta.bounds;
  const W = xmax - xmin, D = zmax - zmin;
  const cx = (xmin + xmax) / 2, cz = (zmin + zmax) / 2;

  // ---- ground: one sheet of earth, concrete and grass that runs on past the mapped city to the Bay
  const groundGeo = new THREE.PlaneGeometry(60000, 60000, 1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  groundGeo.translate(cx, 0, cz);
  const groundMat = makeGroundMaterial(lc);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  ground.name = 'ground';
  group.add(ground);
  void W; void D;

  // ---- land-use areas (merged per style) -----------------------------------
  const byKind = {};
  for (const a of city.areas) {
    if (!AREA_STYLE[a.k] || GREEN.has(a.k)) continue; // greenery is painted by the ground shader
    try {
      const g = polygonGeometry(a.p, [], AREA_STYLE[a.k].y);
      (byKind[a.k] ||= []).push(g);
    } catch {}
  }
  for (const [k, list] of Object.entries(byKind)) {
    const g = mergeGeometries(list.map((x) => x.toNonIndexed()));
    const m = new THREE.MeshStandardMaterial({ color: AREA_STYLE[k].color, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    weathered(m, { amount: 0.3, scale: 0.7, key: k });
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---- water: Cooum, Buckingham Canal, temple tanks -----------------------
  const water = makeWaterMaterial(lc.uniforms);
  const waterGeos = [];
  const tanks = [];
  for (const a of city.areas) {
    if (a.k !== 'water' && a.k !== 'pond') continue;
    try { waterGeos.push(polygonGeometry(a.p, [], 0.12).toNonIndexed()); } catch {}
    if (a.k === 'pond') tanks.push(a);
  }
  const wwRaw = city.waterways.map((w) => ribbon(w.p, w.w * 0.8, 0.1));
  if (wwRaw.some(Boolean)) waterGeos.push(mergeRaw(wwRaw).toNonIndexed());
  if (waterGeos.length) {
    const wg = mergeGeometries(waterGeos.map((g) => { g.deleteAttribute('uv'); g.deleteAttribute('normal'); return g; }));
    wg.computeVertexNormals();
    const wm = new THREE.Mesh(wg, water);
    group.add(wm);
    const seaMat = makeWaterMaterial(null, { sea: true, share: water.uniforms }), sheet = new THREE.Mesh(seaSheet(engine.quality === 'low'), seaMat), ocean = new Ocean(engine), rip = new Ripples(engine);
    sheet.frustumCulled = false; sheet.visible = false; group.add(sheet); group.sea = sheet; water.uniforms.tOcean.value = ocean.tex; water.uniforms.tRip = rip.uniforms.tRip; water.uniforms.uRip = rip.uniforms.uRip; rip.u.uRain = water.uniforms.uRain = WET;
    engine.onUpdate((dt, t) => { water.uniforms.uTime.value = t; const p = engine.camera.position; sheet.position.set(Math.round(p.x / 4) * 4, 0, Math.round(p.z / 4) * 4); ocean.active = sheet.visible && p.x > -4200; });
  }
  // river banks: earth heaped along the water, sculpted from the same map that wets the shoreline
  {
    const { W: gw, H: gh, S, x0, z0 } = lc, soft = lc.soft.river, pos = [], idx = [], id = new Int32Array(gw * gh).fill(-1);
    const v = (i, j) => { const k = j * gw + i; if (id[k] < 0) { id[k] = pos.length / 3; const x = x0 + i * S, z = z0 + j * S; pos.push(x, lc.bank(x, z) - 0.02, z); } return id[k]; };
    for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) { const w = soft[j * gw + i]; if (w < 2 || w > 175) continue; const a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1); idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const banks = new THREE.Mesh(g, groundMat); banks.receiveShadow = banks.castShadow = true; group.add(banks);
  }
  // temple tank stepped edges (படித்துறை) — concentric granite steps
  for (const t of tanks) group.add(templeTankSteps(t.p));

  // ---- roads ---------------------------------------------------------------
  const roadGroups = { major: [], minor: [], foot: [] };
  const bridges = [];
  for (const r of city.roads) {
    const cls = r.c;
    const isFoot = cls === 'footway' || cls === 'path' || cls === 'steps' || cls === 'pedestrian';
    const isMajor = /trunk|primary|secondary/.test(cls);
    const y = isFoot ? 0.16 : isMajor ? 0.22 : 0.19;
    let yFn = null;
    if (r.br) {
      // bridges & viaducts ramp up and down rather than floating
      // (a river crossing barely rises; only flyovers and footbridges climb clear of traffic)
      const L = lineLength(r.p), high = isFoot || (r.L || 1) > 1 || L > 150, H = high ? 5.5 * (r.L || 1) : Math.min(1.1, L * 0.018), ramp = isFoot ? Math.min(9, L / 2.4) : Math.min(90, L / 2.2);
      yFn = (s) => y + H * Math.min(1, s / ramp, (L - s) / ramp);
      bridges.push({ line: r.p, w: r.w, yFn, L }); r.yFn = yFn;
    }
    const rb = ribbon(r.br ? dense(r.p) : r.p, r.w, y, yFn);
    if (!rb) continue;
    rb.cls = cls; rb.w = r.w;
    (isFoot ? roadGroups.foot : isMajor ? roadGroups.major : roadGroups.minor).push(rb);
  }
  const roadMat = makeRoadMaterial();
  const extra = (rb) => [rb.w, rb.cls === 'primary' || rb.cls === 'trunk' ? 2 : rb.cls === 'secondary' ? 1.5 : rb.cls === 'tertiary' ? 1 : 0];
  for (const [k, list] of Object.entries(roadGroups)) {
    if (!list.length) continue;
    const g = mergeRaw(list, extra);
    const mat = k === 'foot' ? makePaverMaterial('#a89a86', false) : roadMat;
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.name = 'roads-' + k;
    group.add(mesh);
  }
  // kerbs/footpaths flanking major roads — a lighter band underneath the asphalt
  const kerbRaw = [...roadGroups.major, ...roadGroups.minor.filter((r) => r.w >= 6)].map((r) => r);
  const kerbList = city.roads.filter((r) => /trunk|primary|secondary|tertiary/.test(r.c) && !r.br).map((r) => { const rb = ribbon(r.p, r.w + 4.6, 0.17); if (rb) rb.w = r.w; return rb; });
  if (kerbList.length) {
    const kerb = new THREE.Mesh(mergeRaw(kerbList, (rb) => [rb.w + 4.6, 1]), makePaverMaterial('#9c8f80', true));
    kerb.receiveShadow = true;
    group.add(kerb);
  }
  void kerbRaw;

  // ---- railway -------------------------------------------------------------
  for (const r of city.rails) if (r.br) bridges.push({ line: r.p, w: 4.6, yFn: bridgeY(r.p, 0.14), L: lineLength(r.p) });
  // bridge decks (roads + MRTS viaduct): side walls + piers
  group.add(buildBridgeStructures(bridges));
  const bedRaw = city.rails.map((r) => ribbon(r.br ? dense(r.p) : r.p, 4.2, 0.14, r.br ? bridgeY(r.p, 0.14) : null));
  const bed = new THREE.Mesh(mergeRaw(bedRaw), makeBallastMaterial());
  bed.receiveShadow = true;
  group.add(bed);
  const railRaw = [];
  for (const r of city.rails) {
    for (const off of [-0.84, 0.84]) {
      const line = offsetLine(r.br ? dense(r.p) : r.p, off);
      railRaw.push(ribbon(line, 0.22, 0.42, r.br ? bridgeY(r.p, 0.42) : null));
    }
  }
  const rails = new THREE.Mesh(mergeRaw(railRaw), new THREE.MeshStandardMaterial({ color: '#8d8f94', metalness: 0.85, roughness: 0.35 }));
  group.add(rails);

  // platforms & the great train sheds of Central
  const platforms = city.areas.filter((a) => a.k === 'platform');
  const platGeos = [];
  const shedGeos = [];
  for (const p of platforms) {
    try {
      const shape = new THREE.Shape(p.p.map(([x, z]) => new THREE.Vector2(x, -z)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.95, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      platGeos.push(g);
      // shed: a slightly wider pitched canopy over each platform
      const ctr = centroid(p.p);
      if (Math.hypot(ctr[0] + 30, ctr[1] + 200) < 420) {
        const s = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: true, bevelSize: 3.2, bevelThickness: 0.3, bevelSegments: 1 });
        s.rotateX(-Math.PI / 2);
        s.translate(0, 8.2, 0);
        shedGeos.push(s);
      }
    } catch {}
  }
  if (platGeos.length) {
    const pm = new THREE.Mesh(mergeGeometries(platGeos), weathered(new THREE.MeshStandardMaterial({ color: '#a89f90', roughness: 0.85 }), { amount: 0.35, key: 'plat' }));
    pm.receiveShadow = pm.castShadow = true;
    group.add(pm);
  }
  if (shedGeos.length) {
    const sm = new THREE.Mesh(mergeGeometries(shedGeos), weathered(new THREE.MeshStandardMaterial({ color: '#7f8a90', roughness: 0.5, metalness: 0.4 }), { amount: 0.45, scale: 0.6, key: 'shed' }));
    sm.castShadow = sm.receiveShadow = true;
    sm.name = 'sheds';
    group.add(sm);
  }

  return { group, ground, water, roadMat, groundMat };
}

function bridgeY(line, y) {
  const L = lineLength(line), ramp = Math.min(70, L / 2.2), H = 6;
  return (s) => y + H * Math.min(1, s / ramp, (L - s) / ramp);
}

export function offsetLine(line, off) {
  const out = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    out.push([line[i][0] - (dz / L) * off, line[i][1] + (dx / L) * off]);
  }
  return out;
}

function buildBridgeStructures(bridges) {
  const g = new THREE.Group();
  // the deck is a box girder with parapets, swept along the line, so it is solid from below as well
  const girder = ({ line, w, yFn }) => {
    const pts = []; let acc = 0; for (let i = 0; i < line.length; i++) { if (i) { const a = line[i - 1], c = line[i], L = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(1, Math.ceil(L / 6)); for (let k = 1; k <= n; k++) pts.push([a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n, acc + (L * k) / n]); acc += L; } else pts.push([...line[0], 0]); }
    if (pts.length < 2) return null; const h = w / 2, S = [[-h, 0.02], [-h, 0.95], [-h - 0.3, 0.95], [-h - 0.3, -0.45], [-h * 0.55, -1.15], [h * 0.55, -1.15], [h + 0.3, -0.45], [h + 0.3, 0.95], [h, 0.95], [h, 0.02]], P = [];
    const ring = pts.map(([x, z, s], i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, y = yFn(s); return S.map(([o, u]) => [x + nx * o, Math.max(0.02, y + u), z + nz * o]); });
    for (let i = 1; i < ring.length; i++) for (let j = 1; j < S.length; j++) { const a = ring[i - 1][j - 1], b = ring[i - 1][j], c = ring[i][j - 1], d = ring[i][j]; P.push(...a, ...b, ...c, ...b, ...d, ...c); }
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.computeVertexNormals(); return q;
  };
  const pierGeo = mergeGeometries([new THREE.CylinderGeometry(0.75, 0.75, 1, 18).translate(0, 0.5, 0)]), capPts = [];
  const pierPts = [];
  const wallRaw = [];
  for (const b of bridges) {
    const gd = girder(b); if (gd) wallRaw.push(gd);
    let acc = 0;
    for (let i = 1; i < b.line.length; i++) {
      const a = b.line[i - 1], c = b.line[i];
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      for (let s = 12 - (acc % 12); s < L; s += 12) {
        const t = s / L, y = b.yFn(acc + s);
        if (y > 2.5) { pierPts.push([a[0] + (c[0] - a[0]) * t, y - 1.5, a[1] + (c[1] - a[1]) * t]); capPts.push([a[0] + (c[0] - a[0]) * t, y - 1.45, a[1] + (c[1] - a[1]) * t, Math.atan2(c[0] - a[0], c[1] - a[1]), b.w * 0.72]); }
      }
      acc += L;
    }
  }
  if (wallRaw.length) g.add(new THREE.Mesh(mergeGeometries(wallRaw), weathered(new THREE.MeshStandardMaterial({ color: '#b5ab9b', roughness: 0.9, side: THREE.DoubleSide }), { amount: 0.5, key: 'deck' })));
  const piers = new THREE.InstancedMesh(pierGeo, weathered(new THREE.MeshStandardMaterial({ color: '#a19889', roughness: 0.9 }), { amount: 0.5, key: 'pier' }), pierPts.length);
  const m = new THREE.Matrix4();
  pierPts.forEach(([x, y, z], i) => { m.makeScale(1, y, 1).setPosition(x, 0, z); piers.setMatrixAt(i, m); });
  const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.7, 1.7), piers.material, capPts.length), qa = new THREE.Quaternion(), upV = new THREE.Vector3(0, 1, 0); capPts.forEach(([x, y, z, a, w], i) => caps.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), qa.setFromAxisAngle(upV, a), new THREE.Vector3(w, 1, 1)))); caps.castShadow = caps.receiveShadow = true; g.add(caps); g.children[0].castShadow = g.children[0].receiveShadow = true;
  piers.castShadow = true;
  g.add(piers);
  return g;
}

function templeTankSteps(ring) {
  const g = new THREE.Group();
  const mat = weathered(new THREE.MeshStandardMaterial({ color: '#988d7b', roughness: 0.9 }), { amount: 0.5, key: 'tank' });
  const ctr = centroid(ring);
  for (let k = 0; k < 3; k++) {
    const s = 1 + 0.06 * (k + 1);
    const pts = ring.map(([x, z]) => new THREE.Vector2(ctr[0] + (x - ctr[0]) * s, -(ctr[1] + (z - ctr[1]) * s)));
    const inner = ring.map(([x, z]) => new THREE.Vector2(ctr[0] + (x - ctr[0]) * (s - 0.06), -(ctr[1] + (z - ctr[1]) * (s - 0.06))));
    const shape = new THREE.Shape(pts);
    shape.holes.push(new THREE.Path(inner));
    try {
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.35 + (2 - k) * 0.35, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      g.add(mesh);
    } catch {}
  }
  return g;
}

const WORLD_VS = (sh, extraDecl = '', extraBody = '') => {
  sh.uniforms.uWet = WET;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vGW; ${extraDecl}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz; ${extraBody}`);
};
/** standing water collects in the low spots of one shared noise field, so puddles cross from lane to road */
const PUDDLE = /* glsl */ `
uniform float uWet; varying vec3 vGW; float ncRefl = 0.0;
float puddle(vec2 p){ float n = ncFbm(p * 0.085 + 7.0) * 0.75 + ncN(p * 0.6) * 0.25; return smoothstep(0.60 - 0.13 * uWet, 0.66 - 0.10 * uWet, n) * smoothstep(0.1, 0.6, uWet); }`;
const REFLECT = `#include <opaque_fragment>
  #ifdef OPAQUE
    gl_FragColor.a = 1.0 - ncRefl;
  #endif`;
const BUMP = (h, k) => `#include <normal_fragment_maps>
  { float e = 0.06; vec2 P = vGW.xz; float near = 1.0 - smoothstep(0.012, 0.07, length(fwidth(P))); if (near > 0.0) { float a = ${h('P')}, bx = ${h('P + vec2(e, 0.0)')}, by = ${h('P + vec2(0.0, e)')};
    normal = normalize(normal - mat3(viewMatrix) * vec3(bx - a, 0.0, by - a) * ${k} * near * (1.0 - pud)); } }`;

/** bare earth, broken concrete, dust and grass, blended by the land-cover map */
function makeGroundMaterial(lc) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, lc.uniforms, { tGround: { value: TEX.ground } });
    WORLD_VS(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}\n${LAND_GLSL}\n${PUDDLE}\nfloat pud = 0.0; float gGreen = 0.0; precision highp sampler2DArray; uniform sampler2DArray tGround;\n`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 P = vGW.xz; float px = length(fwidth(P));
        float big = ncFbm(P * 0.012), mid = ncFbm(P * 0.11 + 3.0), fine = mix(ncN(P * 3.1) * 0.6 + ncN(P * 11.0) * 0.4, 0.5, smoothstep(0.05, 0.4, px));
        vec3 L = land(P + (vec2(ncN(P * 0.45), ncN(P * 0.45 + 9.0)) - 0.5) * 5.0);
        vec3 co0 = texture(tGround, vec3(P * 0.13, 1.0)).rgb, co1 = texture(tGround, vec3(mat2(0.8, 0.6, -0.6, 0.8) * P * 0.047 + 0.3, 1.0)).rgb; float cfar = smoothstep(0.04, 0.35, px); vec3 concrete = mix(mix(co0, co1, 0.4), vec3(0.235, 0.225, 0.205), cfar * 0.85) * (0.75 + 0.6 * mid) * vec3(1.06, 1.0, 0.92);
        vec3 earth = texture(tGround, vec3(P * 0.17 + 0.3, 3.0)).rgb; earth = mix(vec3(dot(earth, vec3(0.333))), earth, 0.62) * (0.8 + 0.6 * mid) * vec3(1.02, 1.0, 0.94);
        vec3 c = mix(concrete, earth, smoothstep(0.42, 0.62, big + (mid - 0.5) * 0.5));
        // slab joints and cracks where it is paved
        float paved = 1.0 - smoothstep(0.42, 0.62, big + (mid - 0.5) * 0.5);
        float cr = ncCrack(P * 0.38 + mid * 0.7); c *= 1.0 - paved * 0.35 * smoothstep(0.05, 0.0, cr) * (1.0 - smoothstep(0.05, 0.3, px));
        // damp grime creeping out from the foot of every wall
        c *= 1.0 - 0.42 * smoothstep(0.05, 0.6, L.b);
        c *= 0.9 + 0.2 * fine;
        // out past the mapped streets: a patchwork of plots and scrub
        vec4 RG = region(P); float outside = step(1.0, max(abs(P.x) / 1070.0, abs(P.y - 27.0) / 898.0));
        if (RG.a > 0.6 && RG.r > 0.9) discard;
        L.r = max(L.r, RG.r * outside);
        gGreen = max(max(L.g, RG.g * outside), outside * smoothstep(0.55, 0.68, ncFbm(P * 0.0045 + 2.0)) * 0.7);
        gGreen = smoothstep(0.28, 0.62, gGreen + (mid - 0.5) * 0.55 * step(0.02, gGreen));
        vec3 grass = mix(vec3(0.058, 0.088, 0.032), vec3(0.150, 0.165, 0.068), mid * 0.75 + fine * 0.35);
        grass = mix(grass, vec3(0.33, 0.275, 0.135), smoothstep(0.55, 0.8, ncFbm(P * 0.05 + 20.0)) * 0.75);
        c = mix(c, grass * (0.8 + 0.4 * fine), gGreen);
        // mud and weed at the river
        c = mix(c, vec3(0.115, 0.098, 0.062) * (0.7 + 0.6 * fine), smoothstep(0.03, 0.4, L.r));
        // the beach
        float sandy = smoothstep(0.35, 0.6, RG.b + (mid - 0.5) * 0.3); vec3 beach = texture(tGround, vec3(P * 0.11, 2.0)).rgb; beach = mix(vec3(dot(beach, vec3(0.333))), beach, 0.58) * (1.12 + 0.35 * mid) * mix(0.86, 1.08, big);
        beach = mix(beach, beach * vec3(0.42, 0.40, 0.38), smoothstep(0.455, 0.495, RG.a + 0.012 * sin(ncN(P * 0.012) * 9.0)));   // sand the last wave reached
        c = mix(c, beach, sandy); gGreen *= 1.0 - sandy; float damp = sandy * smoothstep(0.475, 0.498, RG.a);
        pud = puddle(P) * (1.0 - gGreen * 0.75);
        c *= 1.0 - uWet * 0.42; c = mix(c, c * 0.45, pud);
        ncRefl = max(uWet * mix(0.16 * (1.0 - gGreen), 0.9, pud), damp * 0.6);
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.93 - uWet * 0.38, 0.09, pud);`)
      .replace('#include <normal_fragment_maps>', BUMP((q) => `(ncN((${q}) * 3.1) + ncN((${q}) * 9.0) * 0.5)`, '0.34'))
      .replace('#include <opaque_fragment>', REFLECT);
  };
  mat.customProgramCacheKey = () => 'nc-ground-3';
  return mat;
}

/** footpaths: interlocking pavers, with the black-and-yellow kerb stones of every Chennai arterial */
function makePaverMaterial(color, kerb) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  mat.onBeforeCompile = (sh) => {
    WORLD_VS(sh, 'varying vec2 vRUv; varying float vRW;' + (kerb ? 'attribute vec2 aExtra;' : ''), `vRUv = uv; vRW = ${kerb ? 'aExtra.x' : '3.0'};`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}\n${PUDDLE}\nvarying vec2 vRUv; varying float vRW; float pud = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float along = vRUv.x, ac = vRUv.y * vRW, px = length(fwidth(vGW.xz));
        float det = 1.0 - smoothstep(0.03, 0.12, px);
        vec2 b = vec2(along / 0.44, ac / 0.24); b.x += 0.5 * mod(floor(b.y), 2.0); vec2 bf = fract(b);
        float joint = max(smoothstep(0.08, 0.0, min(bf.x, 1.0 - bf.x) * 1.8), smoothstep(0.12, 0.0, min(bf.y, 1.0 - bf.y)));
        float tone = ncH(floor(b));
        diffuseColor.rgb *= mix(1.0, (0.78 + 0.4 * tone) * (1.0 - 0.5 * joint), det);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.33, 0.13, 0.085) * (0.7 + 0.5 * tone), det * step(0.62, ncN(vec2(along * 0.05, 3.0))) * 0.55);
        float g = ncFbm(vGW.xz * 0.22); diffuseColor.rgb *= 0.68 + 0.55 * g;
        ${kerb ? `float kd = min(ac, vRW - ac); float ks = step(1.95, kd) * step(kd, 2.32);
        vec3 kc = mix(vec3(0.03), vec3(0.62, 0.42, 0.03), step(0.5, fract(along / 1.8))); kc = mix(kc, vec3(0.3, 0.28, 0.25), smoothstep(0.45, 0.75, ncN(vGW.xz * 2.3)) * 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, kc, ks * 0.9);` : ''}
        pud = puddle(vGW.xz) * 0.8; diffuseColor.rgb *= 1.0 - uWet * 0.4; ncRefl = uWet * mix(0.3, 0.85, pud);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.9 - uWet * 0.5, 0.1, pud);')
      .replace('#include <opaque_fragment>', REFLECT);
  };
  mat.customProgramCacheKey = () => 'nc-paver-' + kerb;
  return mat;
}

export const ROAD_NIGHT = { value: 0 };
/** asphalt: aggregate, tyre-polished wheel tracks, tar seams, patched potholes, faded paint */
function makeRoadMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tGround = { value: TEX.ground };
    sh.uniforms.uNightR = ROAD_NIGHT;
    WORLD_VS(sh, 'attribute vec2 aExtra; varying vec2 vRUv; varying vec2 vEx;', 'vRUv = uv; vEx = aExtra;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}\n${PUDDLE}\nvarying vec2 vRUv; varying vec2 vEx; uniform float uNightR; float pud = 0.0; float rPaint = 0.0; precision highp sampler2DArray; uniform sampler2DArray tGround;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float w = vEx.x, rank = vEx.y, across = vRUv.y * w, along = vRUv.x; vec2 P = vGW.xz; float px = length(fwidth(P));
        float mid = ncFbm(P * 0.16), agg = mix(ncN(P * 14.0) * 0.5 + ncN(P * 5.0) * 0.5, 0.5, smoothstep(0.02, 0.2, px));
        vec3 c = texture(tGround, vec3(P * 0.21, 0.0)).rgb * (0.62 + 0.75 * mid);
        if (rank < 0.5) c = mix(c, vec3(0.24, 0.21, 0.175), 0.35 + 0.35 * smoothstep(0.4, 0.7, ncFbm(P * 0.05)));   // lanes: worn to concrete and dust
        // wheel tracks polish darker, dust banks up along the edge
        float lane = max(w * 0.25, 1.5), tr = abs(mod(across, lane) - lane * 0.5); c *= 1.0 - 0.16 * smoothstep(0.55, 0.1, abs(tr - 0.75));
        float edgeD = min(across, w - across); c = mix(c, vec3(0.30, 0.235, 0.165), smoothstep(1.3, 0.0, edgeD + (mid - 0.5) * 1.6) * 0.62);
        // utility cuts re-laid in fresh tar, and hairline cracks
        vec2 cell = vec2(floor(along / 9.0), floor(across / 2.2)); float cut = step(0.9, ncH(cell + floor(w * 7.0))); vec2 cf = fract(vec2(along / 9.0, across / 2.2));
        c = mix(c, vec3(0.035), cut * 0.7 * step(0.15, cf.x) * step(cf.x, 0.6) * step(0.1, cf.y) * step(cf.y, 0.85));
        c *= 1.0 - 0.45 * smoothstep(0.035, 0.0, ncCrack(P * 0.3 + mid)) * (1.0 - smoothstep(0.03, 0.2, px));
        float worn = smoothstep(0.28, 0.6, ncFbm(P * 0.9 + 4.0));
        if (rank > 0.5) {
          float cd = abs(across - w * 0.5);
          rPaint = (step(0.28, edgeD) * step(edgeD, 0.42) * 0.8 + step(cd, 0.09) * (rank > 1.5 ? 0.0 : step(0.5, fract(along / 6.0)))) * worn;
          if (rank > 1.5) { float md = step(cd, 0.32); vec3 mc = mix(vec3(0.03), vec3(0.6, 0.42, 0.04), step(0.5, fract(along / 1.6))); c = mix(c, mix(mc, vec3(0.3), 0.3), md);
            float ld = abs(abs(across - w * 0.5) - w * 0.25); rPaint += step(ld, 0.07) * step(0.55, fract(along / 7.0)) * worn; }
          c = mix(c, vec3(0.62, 0.60, 0.54), clamp(rPaint, 0.0, 1.0) * 0.85);
        }
        pud = max(puddle(P), smoothstep(1.0, 0.1, edgeD + (mid - 0.5) * 2.2) * uWet * 0.9);
        c *= 1.0 - uWet * 0.38; c = mix(c, c * 0.5, pud);
        ncRefl = uWet * mix(0.52, 0.92, pud);
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(0.9, 0.7, rPaint) - uWet * 0.55, 0.08, pud);')
      .replace('#include <normal_fragment_maps>', BUMP((q) => `ncN((${q}) * 14.0)`, '0.3 * (1.0 - uWet * 0.6)'))
      // sodium light pooling under the street lamps
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float pool = 0.25 + 0.75 * pow(0.5 + 0.5 * cos(vRUv.x * 0.2618), 2.0); pool = mix(pool, 0.55, smoothstep(0.5, 4.0, length(fwidth(vGW.xz)))); totalEmissiveRadiance += (diffuseColor.rgb + 0.02) * vec3(1.0, 0.60, 0.26) * uNightR * pool * (vEx.y > 0.5 ? 1.15 : 0.5); }`)
      .replace('#include <opaque_fragment>', REFLECT);
  };
  mat.customProgramCacheKey = () => 'nc-road-3';
  return mat;
}

function makeBallastMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: '#7d7468', roughness: 1 });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      // sleepers every 0.65 m
      float sl = step(0.62, fract(vMapUv.x / 0.65));
      float inner = step(0.18, vMapUv.y) * step(vMapUv.y, 0.82);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36,0.32,0.28), sl * inner) * 0.62;`);
  };
  // needs a map for vMapUv to exist → tiny 1px texture
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true;
  mat.map = t;
  return mat;
}

