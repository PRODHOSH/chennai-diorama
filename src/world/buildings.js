import * as THREE from 'three';
import { hash } from '../core/state.js';
import { centroid, inPoly, bboxOf } from './geo.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { facadeMaterial } from './facade.js';
import { scatter } from './scatter.js';
import { weathered } from '../core/glsl.js';

/**
 * All ~2,400 OSM building footprints extruded into ONE merged mesh.
 * A custom shader paints floors, windows, shopfront shutters and night-time window light
 * procedurally, so the whole district costs a single draw call.
 */

// Chennai street palette: lime-wash whites, temple-cream, pista green, rose, sky blue,
// faded ochre, grey concrete — deliberately desaturated so cultural colour can sing.
const WALL_PALETTE = [
  '#efe7d6', '#e9dfc8', '#f1e3c0', '#e4d6b8', '#d9d4c7', '#cfd6cf', '#c9d9c4', '#e8c9b8',
  '#dfc7c9', '#c7d3dc', '#e6d29f', '#d6b48c', '#cbbfae', '#b9b5ac', '#e9e2d0', '#d8cdb0',
];
const ROOF_PALETTE = ['#b9b0a2', '#a9a196', '#c3b9a8', '#9f9488', '#b0846c', '#a6a39c', '#c7bfae'];

export function buildBuildings(city, { exclude = [], overrides = {}, engine } = {}) {
  const pos = [], nor = [], uv = [], col = [], info = [];
  const triStart = []; // per building index → first triangle
  const meta = [];
  let tri = 0;
  const c = new THREE.Color();

  const tanks = [], edges = [], heads = [], acs = [], dishes = [];

  for (const b of city.buildings) {
    const ctr = centroid(b.o);
    if (exclude.some((ex) => ex(b, ctr))) continue;
    const ov = overrides[b.id] || {};
    const seed = hash(b.id);
    const h = ov.h ?? b.h;
    const isRoof = b.k === 'roof';
    const base = isRoof ? Math.max(0, h - 1.2) : 0; // canopies float on posts
    const wallHex = ov.wall || (isRoof ? '#9a9890' : b.col === 'white' ? '#f2efe8' : WALL_PALETTE[Math.floor(seed * WALL_PALETTE.length)]);
    const roofHex = ov.roof || (isRoof ? '#8f8b84' : ROOF_PALETTE[Math.floor(hash(b.id * 7 + 3) * ROOF_PALETTE.length)]);
    // building class drives the facade shader: 0 house/shop, 1 office/apartment, 2 heritage, 3 canopy
    const cls = ov.cls ?? (isRoof ? 3 : b.k === 'office' || b.k === 'hospital' || b.lv >= 5 ? 1 : 0);
    const idx = meta.length;
    triStart.push(tri);
    meta.push({ id: b.id, name: b.n, nameTa: b.nt, levels: ov.lv ?? b.lv, h, kind: b.k, area: b.a, c: ctr, o: b.o, est: !!b.est, ...ov.meta });

    const rings = [b.o, ...(b.hl || [])];
    // ---- walls
    c.set(wallHex);
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      let u = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], bb = ring[(i + 1) % ring.length];
        const dx = bb[0] - a[0], dz = bb[1] - a[1];
        const L = Math.hypot(dx, dz); if (L < 0.05) continue;
        // build-geo.mjs normalises outer rings and holes so that (-dz, dx) always faces
        // away from the solid; the triangle order below winds front faces that way.
        const nx = -dz / L, nz = dx / L;
        // uv in whole bays and whole storeys, so a window is never cut by a corner or a parapet
        const bays = L < 1.5 ? 0 : Math.max(1, Math.round(L / 3.3)), u0 = Math.ceil(u), uA = bays ? u0 : 0.02, uB = bays ? u0 + bays : 0.08, vT = Math.max(1, Math.round((h - base) / 3.3));
        u = u0;
        const quad = [[a[0], base, a[1], uA, 0], [bb[0], base, bb[1], uB, 0], [bb[0], h, bb[1], uB, vT - 0.001], [a[0], h, a[1], uA, vT - 0.001]];
        if (!isRoof) edges.push([a[0], a[1], bb[0], bb[1], nx, nz, h, L, seed, cls, b.a, wallHex]);
        const order = [0, 1, 2, 0, 2, 3];
        for (const k of order) {
          const q = quad[k];
          pos.push(q[0], q[1], q[2]); nor.push(nx, 0, nz); uv.push(q[3], q[4]);
          col.push(c.r, c.g, c.b); info.push(idx, 1, seed, cls);
        }
        tri += 2; u += bays;
      }
    }
    // ---- roof
    c.set(roofHex);
    const contour = b.o.map(([x, z]) => new THREE.Vector2(x, z));
    const holes = (b.hl || []).map((hh) => hh.map(([x, z]) => new THREE.Vector2(x, z)));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch { tris = []; }
    const all = contour.concat(...holes);
    for (const t of tris) {
      for (const k of upward(all, t)) {
        const v = all[k];
        pos.push(v.x, h, v.y); nor.push(0, 1, 0); uv.push(v.x, v.y);
        col.push(c.r, c.g, c.b); info.push(idx, 0, seed, cls);
      }
      tri += 1;
    }
    // under-side of canopies so they read from low angles
    if (isRoof) {
      for (const t of tris) for (const k of upward(all, t).reverse()) { const v = all[k]; pos.push(v.x, base, v.y); nor.push(0, -1, 0); uv.push(0, 0); col.push(c.r * 0.7, c.g * 0.7, c.b * 0.7); info.push(idx, 0, seed, 3); }
      tri += tris.length;
    }

    if (!isRoof && cls !== 2 && b.a > 70 && !ov.noTank) {
      // stair head-room, and a dish or two, set well inside the terrace
      const [cx, cz] = ctr, e = b.o[0], e2 = b.o[1], ry = Math.atan2(e2[1] - e[1], e2[0] - e[0]);
      if (inPoly(ctr, b.o) && seed > 0.25) heads.push({ x: cx, y: h, z: cz, ry: -ry, sx: Math.min(4.2, Math.sqrt(b.a) * 0.3), sy: 2.5, sz: Math.min(3, Math.sqrt(b.a) * 0.24), c: wallHex });
      const n = Math.min(4, Math.floor(b.a / 130)); for (let k = 0; k <= n; k++) { const q = b.o[Math.floor(hash(b.id + k * 7) * b.o.length)], t = 0.2 + 0.25 * hash(b.id * 2 + k); const x = q[0] + (cx - q[0]) * t, z = q[1] + (cz - q[1]) * t; if (hash(b.id * 9 + k) > 0.45 && inPoly([x, z], b.o)) (hash(b.id + k * 3) > 0.5 ? dishes : acs).push({ x, y: h, z, ry: hash(k + b.id) * 6, sx: 1 }); }
    }
    // Black PVC water tanks on terraces are a defining Chennai skyline detail.
    if (!isRoof && cls !== 2 && (ov.lv ?? b.lv) >= 1 && b.a > 50 && b.a < 900 && hash(b.id * 13) > 0.38 && !ov.noTank) {
      const bb = bboxOf(b.o);
      for (let tries = 0; tries < 6; tries++) {
        const px = bb.x0 + (bb.x1 - bb.x0) * (0.25 + 0.5 * hash(b.id + tries * 31));
        const pz = bb.z0 + (bb.z1 - bb.z0) * (0.25 + 0.5 * hash(b.id * 3 + tries * 17));
        if (inPoly([px, pz], b.o)) { tanks.push([px, h, pz, 0.55 + hash(b.id * 5) * 0.3]); break; }
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  g.computeBoundingSphere();

  const material = facadeMaterial();
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'buildings';

  // water tanks — instanced
  const tankGeo = new THREE.CylinderGeometry(0.75, 0.75, 1.4, 12);
  tankGeo.translate(0, 0.7 + 0.25, 0);
  const tankMat = new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.42, metalness: 0.0 });
  const tankMesh = new THREE.InstancedMesh(tankGeo, tankMat, tanks.length);
  const m = new THREE.Matrix4();
  tanks.forEach(([x, y, z, s], i) => { m.makeScale(s, s, s).setPosition(x, y, z); tankMesh.setMatrixAt(i, m); });
  tankMesh.castShadow = true;

  const group = new THREE.Group();
  group.add(mesh, tankMesh);

  // ---- the skyline: parapets, stair heads, condensers, dishes. None of it is pickable, all of it casts shadows.
  const wallMat = weathered(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 }), { amount: 0.55, scale: 0.8, relief: 0.25, key: 'parapet' });
  const low = engine?.quality === 'low';
  const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
  if (engine) {
    group.add(scatter(engine, box, wallMat, edges.filter((e) => e[7] > 1.2 && (!low || e[7] > 6)).map(([ax, az, bx, bz, nx, nz, y, L, sd, , , hex]) => ({ x: (ax + bx) / 2 - nx * 0.1, y: y - 0.12, z: (az + bz) / 2 - nz * 0.1, ry: -Math.atan2(bz - az, bx - ax), sx: L, sy: 0.75 + sd * 0.45, sz: 0.2, c: hex })), { tile: 260, maxDist: low ? 500 : 1500, name: 'parapets' }));
    group.add(scatter(engine, box, wallMat, heads, { tile: 260, maxDist: 1500 }));
    if (!low) {
      // concrete chajjas: the sun-shade slab over every storey of the older streets
      const sh = []; for (const [ax, az, bx, bz, nx, nz, y, L, sd, c] of edges) if (c < 0.5 && L > 4 && sd > 0.45) { const n = Math.round(y / 3.3); for (let k = 1; k < Math.min(n, 5); k++) sh.push({ x: (ax + bx) / 2 + nx * 0.24, y: (y / n) * k - 0.08, z: (az + bz) / 2 + nz * 0.24, ry: -Math.atan2(bz - az, bx - ax), sx: L * 0.98, sy: 0.13, sz: 0.52, c: '#b9b3a8' }); }
      group.add(scatter(engine, box, wallMat, sh, { tile: 260, maxDist: 650, name: 'chajjas' }));
      const ac = mergeGeometries([new THREE.BoxGeometry(0.95, 0.7, 0.38).translate(0, 0.42, 0), new THREE.CylinderGeometry(0.26, 0.26, 0.06, 14).rotateX(Math.PI / 2).translate(-0.12, 0.42, 0.2)]);
      group.add(scatter(engine, ac, new THREE.MeshStandardMaterial({ color: '#c9ccca', roughness: 0.55, metalness: 0.2 }), acs, { tile: 260, maxDist: 420 }));
      const dish = mergeGeometries([new THREE.SphereGeometry(0.55, 14, 5, 0, Math.PI * 2, 0, 0.75).rotateX(Math.PI * 0.78).translate(0, 1.25, 0.3), new THREE.CylinderGeometry(0.035, 0.035, 1.1, 5).translate(0, 0.55, 0)]);
      group.add(scatter(engine, dish, new THREE.MeshStandardMaterial({ color: '#b4b8b8', roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }), dishes, { tile: 260, maxDist: 420 }));
    }
  }

  const findIndex = (faceIndex) => {
    let lo = 0, hi = triStart.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (triStart[mid] <= faceIndex) lo = mid; else hi = mid - 1; }
    return lo;
  };

  return { group, mesh, material, meta, findIndex };
}

/** order a triangle's indices so its face points up (+y) when vertices are (x, z) Vector2s */
export function upward(all, t) {
  const a = all[t[0]], b = all[t[1]], c = all[t[2]];
  // y component of (b-a)x(c-a) with points (x,0,z): (b.z-a.z)(c.x-a.x) - (b.x-a.x)(c.z-a.z)
  const y = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y);
  return y >= 0 ? [t[0], t[1], t[2]] : [t[0], t[2], t[1]];
}

