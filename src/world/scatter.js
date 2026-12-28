import * as THREE from 'three';

const hues = new Map();
const hue = (c) => { let v = hues.get(c); if (!v) hues.set(c, (v = new THREE.Color(c))); return v; };

/**
 * Instancing by tile. Hundreds of thousands of small props are split into square tiles, so the GPU
 * only ever sees the ones in view and close enough to matter, and only nearby tiles cast shadows.
 * items: { x, y, z, ry?, rx?, sx?, sy?, sz?, c? }
 */
export function scatter(engine, geo, mat, items, { tile = 180, maxDist = 900, cast = true, receive = true, name = '' } = {}) {
  const group = new THREE.Group(), cells = new Map(), tiles = [], tinted = items.some((i) => i.c), o = new THREE.Object3D(); group.name = name;
  for (const it of items) { const k = Math.floor(it.x / tile) * 65536 + Math.floor(it.z / tile); const l = cells.get(k); if (l) l.push(it); else cells.set(k, [it]); }
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const gr = geo.boundingSphere.radius + geo.boundingSphere.center.length();
  for (const list of cells.values()) {
    const n = list.length, M = new Float32Array(n * 16), C = tinted ? new Float32Array(n * 3) : null; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, big = 0;
    for (let i = 0; i < n; i++) {
      const it = list[i], sx = it.sx ?? 1, sy = it.sy ?? sx, sz = it.sz ?? sx, y = it.y || 0, k = i * 16;
      if (it.rx) { o.position.set(it.x, y, it.z); o.rotation.set(it.rx, it.ry || 0, 0); o.scale.set(sx, sy, sz); o.updateMatrix(); M.set(o.matrix.elements, k); }
      else { const c = it.ry ? Math.cos(it.ry) : 1, s = it.ry ? Math.sin(it.ry) : 0; M[k] = c * sx; M[k + 2] = -s * sx; M[k + 5] = sy; M[k + 8] = s * sz; M[k + 10] = c * sz; M[k + 12] = it.x; M[k + 13] = y; M[k + 14] = it.z; M[k + 15] = 1; }
      if (C) { const h = hue(it.c || '#ffffff'); C[i * 3] = h.r; C[i * 3 + 1] = h.g; C[i * 3 + 2] = h.b; }
      if (it.x < x0) x0 = it.x; if (it.x > x1) x1 = it.x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (it.z < z0) z0 = it.z; if (it.z > z1) z1 = it.z; big = Math.max(big, sx, sy, sz);
    }
    const im = new THREE.InstancedMesh(geo, mat, 0); im.count = n; im.instanceMatrix = new THREE.InstancedBufferAttribute(M, 16); if (C) im.instanceColor = new THREE.InstancedBufferAttribute(C, 3);
    im.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + gr * big);
    im.castShadow = cast; im.receiveShadow = receive; im.matrixAutoUpdate = false; group.add(im); tiles.push({ im, x: (x0 + x1) / 2, z: (z0 + z1) / 2 });
  }
  let acc = 1;
  engine.onUpdate((dt) => {
    acc += dt; if (acc < 0.2) return; acc = 0; const p = engine.camera.position, t = engine.controls.target, half = engine.sun.shadow.camera.right + tile;
    for (const q of tiles) { q.im.visible = Math.hypot(p.x - q.x, p.y, p.z - q.z) < maxDist + tile * 0.7; if (cast) q.im.castShadow = Math.abs(q.x - t.x) < half && Math.abs(q.z - t.z) < half; }
  });
  return group;
}
