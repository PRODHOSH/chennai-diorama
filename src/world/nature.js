import * as THREE from 'three';
import { inPoly, bboxOf, sampleLine, centroid } from './geo.js';
import { hash, rng } from '../core/state.js';
import { offsetLine } from './ground.js';
import { TEX } from '../core/textures.js';
import { WET, weathered } from '../core/glsl.js';
import { scatter } from './scatter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** spatial index of building footprints for "is this spot free?" queries */
export function makeBuildingIndex(city) {
  const cell = 25, grid = new Map();
  city.buildings.forEach((b, i) => {
    const bb = bboxOf(b.o);
    b._bb = bb;
    for (let x = Math.floor(bb.x0 / cell); x <= Math.floor(bb.x1 / cell); x++)
      for (let z = Math.floor(bb.z0 / cell); z <= Math.floor(bb.z1 / cell); z++) {
        const k = x + ',' + z; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
      }
  });
  return {
    hit([x, z], pad = 0) {
      const list = grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell));
      if (!list) return false;
      for (const i of list) {
        const b = city.buildings[i], bb = b._bb;
        if (x < bb.x0 - pad || x > bb.x1 + pad || z < bb.z0 - pad || z > bb.z1 + pad) continue;
        if (pad > 0 || inPoly([x, z], b.o)) return true;
      }
      return false;
    },
  };
}

const CELL = { neem: [0, 0.5], rain: [0.5, 0.5], frond: [0, 0], grass: [0.5, 0] };
/** a crown of photographed leaf sprays: cards on nested shells, lit as if the crown were one soft mass */
function crown(kind, cards, size, seed) {
  const r = rng(seed), pos = [], nor = [], uv = [], col = [], idx = [], [cu, cv] = CELL[kind];
  const ctr = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    const y = 1 - ((i + 0.5) / cards) * 1.55, a = i * 2.39996 + r() * 0.5, q = Math.sqrt(Math.max(0, 1 - y * y)), rad = 0.5 + 0.62 * r() * r() + 0.12 * Math.sin(a * 3 + y * 5);
    ctr.set(Math.cos(a) * q * rad, y * rad, Math.sin(a) * q * rad);
    n.copy(ctr).normalize().add(v.set(r() - 0.5, r() - 0.3, r() - 0.5).multiplyScalar(1.1)).normalize();
    t.crossVectors(up, n).normalize(); if (t.lengthSq() < 0.1) t.set(1, 0, 0); b.crossVectors(n, t);
    const roll = r() * 6.28, c = Math.cos(roll), s = Math.sin(roll), S = size * (0.8 + r() * 0.45), base = pos.length / 3;
    const shade = 0.42 + 0.5 * THREE.MathUtils.clamp(ctr.y * 0.5 + 0.55, 0, 1) + 0.12 * r();
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const X = (x * c - z * s) * S, Z = (x * s + z * c) * S; v.copy(ctr).addScaledVector(t, X).addScaledVector(b, Z); pos.push(v.x, v.y, v.z);
      v.copy(ctr).addScaledVector(t, X * 0.5).addScaledVector(b, Z * 0.5).normalize(); v.y = v.y * 0.7 + 0.3; v.normalize(); nor.push(v.x, v.y, v.z);
      uv.push(cu + (x * 0.485 + 0.5) * 0.5, cv + (z * 0.485 + 0.5) * 0.5); col.push(shade, shade, shade * 0.94);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return geo(pos, nor, uv, col, idx);
}
function geo(pos, nor, uv, col, idx) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g; }
/** coconut crown: arching fronds in two whorls */
function palmCrown(n, seg) {
  const pos = [], nor = [], uv = [], col = [], idx = [], r = rng(5);
  for (let f = 0; f < n; f++) {
    const a = f * 2.4, lift = 0.75 - (f / n) * 1.15, L = 4.6 + r() * 0.8, ca = Math.cos(a), sa = Math.sin(a); let x = 0, y = 0, pit = lift; const base = pos.length / 3;
    for (let s = 0; s <= seg; s++) {
      const k = s / seg, w = 1.15; const nx = -Math.sin(pit), ny = Math.cos(pit);
      for (const e of [-1, 1]) { pos.push(ca * x - sa * e * w, y - Math.abs(e) * 0.22 * k, sa * x + ca * e * w); nor.push(ca * nx * 0.6, ny * 0.8 + 0.2, sa * nx * 0.6); uv.push((0.01 + 0.98 * k) * 0.5, (0.5 + e * 0.34) * 0.5); const sh = 0.55 + 0.4 * k; col.push(sh, sh, sh * 0.9); }
      if (s < seg) { const q = base + s * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
      x += Math.cos(pit) * (L / seg); y += Math.sin(pit) * (L / seg); pit -= (1.75 + r() * 0.3) / seg;
    }
  }
  return geo(pos, nor, uv, col, idx);
}
function tuft() { const pos = [], nor = [], uv = [], col = [], idx = []; for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI, c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5, b = i * 4; pos.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s); for (let k = 0; k < 4; k++) nor.push(0, 1, 0); uv.push(0.52, 0.015, 0.98, 0.015, 0.98, 0.48, 0.52, 0.48); col.push(0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 1, 1, 1, 1, 1, 1); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); } return geo(pos, nor, uv, col, idx); }

const uWind = { value: 0 }, uSunV = { value: new THREE.Vector3() }, uSunC = { value: new THREE.Color() };
function leafMaterial(sway) {
  const m = new THREE.MeshStandardMaterial({ map: TEX.foliage, alphaTest: 0.38, side: THREE.DoubleSide, vertexColors: true, roughness: 0.72 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uWind = uWind; s.uniforms.uSunV = uSunV; s.uniforms.uSunC = uSunC; s.uniforms.uWet = WET;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind; varying vec3 vLW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 o = instanceMatrix[3].xyz; float h = ${sway === 'grass' ? 'position.y * position.y' : 'length(position) * 0.35'};
          transformed += vec3(sin(uWind * 1.3 + o.x * 0.11 + position.y * 2.0), sin(uWind * 2.1 + position.x * 4.0 + o.z) * 0.4, cos(uWind * 1.1 + o.z * 0.13 + position.x * 2.0)) * 0.055 * h; vLW = (instanceMatrix * vec4(transformed, 1.0)).xyz; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSunV, uSunC; uniform float uWet; varying vec3 vLW;')
      .replace('#include <alphatest_fragment>', '{ float mip = max(fwidth(vMapUv.x), fwidth(vMapUv.y)) * 1024.0; if (diffuseColor.a * (1.0 + clamp(log2(max(mip, 1.0)), 0.0, 5.0) * 0.28) < 0.38) discard; }')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(vNormal);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor -= uWet * 0.35;')
      // light through the leaf when you look toward the sun
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{ float t = pow(max(dot(normalize(vLW - cameraPosition), uSunV), 0.0), 3.0); totalEmissiveRadiance += diffuseColor.rgb * uSunC * (0.03 + 0.12 * t); }');
  };
  { const f = m.onBeforeCompile; m.onBeforeCompile = (s) => { f(s); s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.22;'); }; }
  m.customProgramCacheKey = () => 'nc-leaf-' + sway;
  return m;
}

export function buildNature(city, bidx, engine, lc, region = null) {
  const group = new THREE.Group();
  const trees = []; // {x,z,s,type}
  const R = rng(1873);

  const free = (p, pad = 1.5) => !bidx.hit(p, pad);

  // 1) parks, gardens, campuses, the Fort glacis — sampled on a jittered grid
  for (const a of city.areas) {
    const dens = { park: 13, cemetery: 16, campus: 22, fort: 26, grass: 18, pitch: 0 }[a.k];
    if (!dens) continue;
    const bb = bboxOf(a.p);
    for (let x = bb.x0; x < bb.x1; x += dens) for (let z = bb.z0; z < bb.z1; z += dens) {
      const p = [x + (R() - 0.5) * dens * 0.8, z + (R() - 0.5) * dens * 0.8];
      if (!inPoly(p, a.p) || !free(p, 2)) continue;
      if (a.k === 'campus' && R() < 0.45) continue;
      trees.push({ x: p[0], z: p[1], s: 0.8 + R() * 0.7, type: R() < 0.12 ? 'palm' : R() < 0.5 ? 'rain' : 'neem' });
    }
  }
  // 2) avenue trees along the arterials (Poonamallee High Rd, Wall Tax Rd, EVR Salai…)
  for (const r of city.roads) {
    if (!/primary|secondary|tertiary/.test(r.c) || r.br) continue;
    for (const side of [-1, 1]) {
      const line = offsetLine(r.p, side * (r.w / 2 + 2.6));
      for (const s of sampleLine(line, 19, hash(r.p.length * 7 + side) * 19)) {
        if (R() < 0.35 || !free(s.p, 1.5)) continue;
        trees.push({ x: s.p[0], z: s.p[1], s: 0.65 + R() * 0.45, type: R() < 0.5 ? 'neem' : 'rain' });
      }
    }
  }
  // 3) individually mapped trees
  for (const p of city.pois) if (p.k === 'tree' && free(p.p, 0)) trees.push({ x: p.p[0], z: p.p[1], s: 0.9, type: 'rain' });
  // 4) coconut palms ringing temple tanks
  for (const a of city.areas) if (a.k === 'pond') {
    const c = centroid(a.p);
    for (let i = 0; i < 8; i++) { const v = a.p[Math.floor((i / 8) * a.p.length)]; const dx = v[0] - c[0], dz = v[1] - c[1], L = Math.hypot(dx, dz) || 1; const p = [v[0] + (dx / L) * 5, v[1] + (dz / L) * 5]; if (free(p, 1)) trees.push({ x: p[0], z: p[1], s: 0.9 + R() * 0.3, type: 'palm' }); }
  }

  if (region) trees.push(...region.trees);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  const low = engine.quality === 'low', hiQ = engine.quality === 'high';
  const leafMat = leafMaterial('leaf'), bark = weathered(new THREE.MeshStandardMaterial({ color: '#6b5a49', roughness: 1 }), { amount: 0.5, scale: 1.6, key: 'bark' });
  const tints = ['#93a074', '#a3ab74', '#7f9468', '#b0ab72', '#8b9a78', '#9aa86a'];
  const lod = (hi, mid, lo) => ({ near: hi, mid, far: lo });
  const KIND = {
    rain: lod(crown('rain', hiQ ? 92 : 48, 0.5, 3), crown('rain', 24, 0.66, 3), crown('rain', 9, 0.95, 3)),
    neem: lod(crown('neem', hiQ ? 76 : 44, 0.48, 9), crown('neem', 22, 0.68, 9), crown('neem', 8, 1.0, 9)),
    palm: lod(palmCrown(19, 6), palmCrown(12, 3), palmCrown(7, 2)),
  };
  // trunks fork into limbs that vanish into the crown
  const limb = (x0, y0, z0, x1, y1, z1, r0, r1) => { const d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0), g = new THREE.CylinderGeometry(r1, r0, d.length(), 6, 1, true); g.translate(0, d.length() / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(x0, y0, z0); return g; };
  const forked = mergeGeometries([limb(0, 0, 0, 0.04, 0.55, 0.02, 0.062, 0.042), limb(0.04, 0.53, 0.02, 0.34, 1.0, 0.1, 0.034, 0.012), limb(0.04, 0.5, 0.02, -0.26, 1.02, 0.2, 0.034, 0.012), limb(0.04, 0.53, 0.02, 0.0, 1.08, -0.3, 0.03, 0.01)]);
  const palmTrunk = limb(0, 0, 0, 0.05, 1, 0, 0.024, 0.014);
  const crowns = { rain: [], neem: [], palm: [] }, trunks = [], stems = [];
  trees.forEach((t, i) => {
    const h1 = hash(i * 3 + 1), h2 = hash(i * 7 + 2), c = tints[Math.floor(hash(i * 11) * tints.length)];
    if (t.type === 'palm') { const H = 10.5 * t.s; crowns.palm.push({ x: t.x + 0.05 * H, y: H, z: t.z, ry: h1 * 6.28, sx: t.s, c }); stems.push({ x: t.x, z: t.z, sx: H, sy: H, sz: H }); return; }
    const rain = t.type === 'rain', H = (rain ? 7.4 : 7.0) * t.s * (0.85 + h2 * 0.35), R = (rain ? 5.8 : 4.1) * t.s;
    crowns[t.type].push({ x: t.x, y: H, z: t.z, ry: h1 * 6.28, sx: R, sy: (rain ? 2.9 : 3.5) * t.s, sz: R * (0.85 + h2 * 0.3), c }); trunks.push({ x: t.x, z: t.z, ry: h1 * 6.28, sx: H * 0.95, sy: H, sz: H * 0.95 });
  });
  for (const k of Object.keys(crowns)) {
    const G = KIND[k], g = scatter(engine, G.mid, leafMat, crowns[k], { tile: 240, maxDist: low ? 1400 : 5200, name: 'crown-' + k });
    group.add(g);
    // each tile swaps the detail of its crowns as you approach
    let acc = 0; engine.onUpdate((dt) => { acc += dt; if (acc < 0.25) return; acc = 0; const p = engine.camera.position; for (const im of g.children) { const s = im.boundingSphere.center, d = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z); im.geometry = d < (low ? 90 : 290) ? G.near : d < (low ? 300 : 900) ? G.mid : G.far; } });
  }
  group.add(scatter(engine, forked, bark, trunks, { tile: 340, maxDist: 900 }), scatter(engine, palmTrunk, bark, stems, { tile: 340, maxDist: 1600 }));

  // ---- grass, weeds and stones where the land-cover map says there is soil
  if (!low && lc) {
    const tufts = [], stones = [], N = hiQ ? 46000 : 16000, { xmin, xmax, zmin, zmax } = city.meta.bounds;
    for (let i = 0, k = 0; i < N * 14 && k < N; i++) {
      const x = xmin + R() * (xmax - xmin), z = zmin + R() * (zmax - zmin), g = lc.green(x, z), w = lc.sRiver(x, z), edge = w > 0.03 && w < 0.42;
      if (!edge && R() > g * 0.95) continue; if (lc.road(x, z) || lc.built(x, z) || lc.water(x, z)) continue;
      k++; const s = edge ? 0.7 + R() * 1.0 : 0.22 + R() * R() * 0.6; tufts.push({ x, y: edge ? lc.bank(x, z) - 0.05 : 0, z, ry: R() * 3.14, sx: s * 1.35, sy: s, c: R() < 0.35 ? '#c9b98a' : R() < 0.5 ? '#93a069' : '#7e9062' });
      if (edge && R() < 0.12) stones.push({ x: x + R() * 2, y: lc.bank(x, z), z, ry: R() * 6, rx: R(), sx: 0.3 + R() * 0.9, sy: 0.25 + R() * 0.5, sz: 0.3 + R() * 0.7 });
    }
    group.add(scatter(engine, tuft(), leafMaterial('grass'), tufts, { tile: 90, maxDist: hiQ ? 330 : 210, cast: false }));
    const rk = new THREE.IcosahedronGeometry(1, 1), rp = rk.attributes.position; for (let i = 0; i < rp.count; i++) { const n = 0.8 + 0.35 * hash(Math.round(rp.getX(i) * 50) * 7 + Math.round(rp.getY(i) * 50) * 13 + Math.round(rp.getZ(i) * 50)); rp.setXYZ(i, rp.getX(i) * n, rp.getY(i) * n, rp.getZ(i) * n); } rk.computeVertexNormals();
    group.add(scatter(engine, rk, weathered(new THREE.MeshStandardMaterial({ color: '#7d766b', roughness: 0.95 }), { amount: 0.6, key: 'rock' }), stones, { tile: 170, maxDist: 420 }));
  }
  engine.onUpdate((dt, t) => { uWind.value = t * (1 + 0.8 * WET.value); uSunV.value.copy(engine.sunDir); uSunC.value.copy(engine.sun.color).multiplyScalar(Math.min(engine.sun.intensity, 5)); });

  // ---- streetlights ---------------------------------------------------------
  const lamps = [];
  for (const r of city.roads) {
    if (!/primary|secondary|tertiary/.test(r.c) || r.br) continue;
    let side = 1;
    for (const s of sampleLine(r.p, 34, 8)) {
      const off = (r.w / 2 + 1.0) * side;
      const p = [s.p[0] - s.dir[1] * off, s.p[1] + s.dir[0] * off];
      if (free(p, 0.5)) lamps.push({ p, dir: [s.dir[1] * side, -s.dir[0] * side] });
      side = -side;
    }
  }
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 8, 5); poleGeo.translate(0, 4, 0);
  const armGeo = new THREE.BoxGeometry(0.08, 0.08, 1.8); armGeo.translate(0, 8, 0.9);
  const headGeo = new THREE.BoxGeometry(0.35, 0.16, 0.7); headGeo.translate(0, 7.92, 1.7);
  const metal = new THREE.MeshStandardMaterial({ color: '#5d6166', metalness: 0.6, roughness: 0.5 });
  const headMat = new THREE.MeshStandardMaterial({ color: '#d9d4c5', emissive: '#ffc987', emissiveIntensity: 0 });
  const poles = new THREE.InstancedMesh(poleGeo, metal, lamps.length);
  const arms = new THREE.InstancedMesh(armGeo, metal, lamps.length);
  const heads = new THREE.InstancedMesh(headGeo, headMat, lamps.length);
  // light pools on the road
  const poolTex = radialTex();
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: '#ffbf78', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const poolGeo = new THREE.PlaneGeometry(26, 26); poolGeo.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, lamps.length);
  lamps.forEach((l, i) => {
    const ang = Math.atan2(l.dir[0], l.dir[1]);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);
    m.compose(new THREE.Vector3(l.p[0], 0, l.p[1]), q, new THREE.Vector3(1, 1, 1));
    poles.setMatrixAt(i, m); arms.setMatrixAt(i, m); heads.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(l.p[0] + l.dir[0] * 1.7, 0.3, l.p[1] + l.dir[1] * 1.7), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
    pools.setMatrixAt(i, m);
  });
  poles.castShadow = true;
  pools.renderOrder = 2;
  group.add(poles, arms, heads, pools);

  return {
    group,
    count: trees.length,
    setNight(k) { headMat.emissiveIntensity = k * 14; poolMat.opacity = k * 0.42; poles.visible = arms.visible = true; },
  };
}

export function radialTex(inner = 'rgba(255,255,255,1)', size = 128) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner); g.addColorStop(0.35, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
