import * as THREE from 'three';

/**
 * Instances that move. Each frame the visible ones are packed to the front of the buffer, split between a
 * detailed and a light mesh by distance, so nothing is drawn that is too far away to matter. aId carries the
 * difference between an item's own number and its slot, which keeps plates, faces and clothes from swapping.
 */
export class Crowd {
  constructor(group, engine, mat, levels, colors, box = 8) {
    this.cam = engine.camera; this.colors = colors; this.fr = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.sp = new THREE.Sphere(new THREE.Vector3(), box);
    this.lv = levels.map(({ geo, to, shadow = true, mat: own }) => { const N = Math.max(1, colors.length), im = new THREE.InstancedMesh(geo, own || mat, N), id = new THREE.InstancedBufferAttribute(new Float32Array(N), 1); id.setUsage(THREE.DynamicDrawUsage); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aId', id); im.count = 0; im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = true; group.add(im); return { im, id, to2: to * to }; });
  }
  begin() { for (const l of this.lv) l.im.count = 0; this.fr.setFromProjectionMatrix(this.pm.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse)); }
  put(i, x, y, z, m) {
    const p = this.cam.position, dx = p.x - x, dy = p.y - y, dz = p.z - z, d = dx * dx + dy * dy + dz * dz, l = this.lv.find((q) => d < q.to2); if (!l) return;
    // just out of frame still counts nearby, because its shadow may reach in
    this.sp.center.set(x, y, z); if (d > 14400 && !this.fr.intersectsSphere(this.sp)) return;
    const n = l.im.count++, c = this.colors[i]; m.toArray(l.im.instanceMatrix.array, n * 16); l.id.array[n] = i - n; l.im.instanceColor.array.set(c, n * 3);
  }
  end() { for (const { im, id } of this.lv) { im.visible = im.count > 0; if (!im.count) continue; for (const [a, k] of [[im.instanceMatrix, 16], [im.instanceColor, 3], [id, 1]]) { a.clearUpdateRanges(); a.addUpdateRange(0, im.count * k); a.needsUpdate = true; } } }
}
