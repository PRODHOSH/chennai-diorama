import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { weathered } from '../core/glsl.js';
import { bayMaterial } from '../core/textures.js';
import { rajagopuram, templeComplex, tankPavilion } from './temple.js';
import { hash, rng } from '../core/state.js';

/**
 * The landmarks of the wider city, modelled by hand and set down at their mapped positions.
 * Proportions follow published heights and photographs; they are likenesses, not surveys.
 */
const std = (color, o = {}) => weathered(new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o }), { amount: 0.35, scale: 0.6, relief: 0.2, key: 'coast' });
let K = null;
const mats = () => (K ||= {
  white: std('#f2f1ec', { roughness: 0.6 }), cream: std('#e6dcc3'), red: std('#a43a2b'), brickRed: std('#9c4630'), stone: std('#a39a8a'), granite: std('#6f6c69'), dark: std('#22262a'), glass: new THREE.MeshStandardMaterial({ color: '#14242c', roughness: 0.14, metalness: 0.25 }),
  roof: std('#7c4a38'), steel: std('#8b949a', { metalness: 0.6, roughness: 0.4 }), green: std('#476a4a'), gold: new THREE.MeshStandardMaterial({ color: '#d9ab48', metalness: 1, roughness: 0.28 }), lawn: std('#5f7a3d', { roughness: 1 }), canvas: std('#eef0ee', { side: THREE.DoubleSide }),
  brick: bayMaterial('brick'), ripon: bayMaterial('ripon'), gothic: bayMaterial('gothic'),
});
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const cyl = (r0, r1, h, x = 0, y = 0, z = 0, s = 20) => new THREE.CylinderGeometry(r1, r0, h, s).translate(x, y + h / 2, z);
const dome = (r, x, y, z, k = 1.1, s = 22) => new THREE.SphereGeometry(r, s, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, k, 1).translate(x, y, z);
/** onion profile of the Indo-Saracenic domes */
const onion = (r, x, y, z) => { const p = []; for (let i = 0; i <= 18; i++) { const t = i / 18; p.push(new THREE.Vector2(Math.max(0.01, r * Math.sin(Math.PI * (0.32 + 0.68 * t)) * (1 - 0.25 * t * t) * 1.1), r * 2 * t)); } return new THREE.LatheGeometry(p, 24).translate(x, y, z); };
/** a box whose sides carry whole painted bays, bw metres wide and bh tall */
function bays(w, h, d, x, y, z, bw = 4.4, bh = 5) {
  const g = box(w, h, d, x, y, z), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const s = i < 8 ? d : w; if (i >= 8 && i < 16) uv.setXY(i, 0.02, 0.02); else uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(s / bw)), uv.getY(i) * Math.max(1, Math.round(h / bh))); } return g;
}
class Kit {
  constructor() { this.m = new Map(); }
  add(mat, ...gs) { let l = this.m.get(mat); if (!l) this.m.set(mat, (l = [])); for (const g of gs) l.push(g.index ? g.toNonIndexed() : g); return this; }
  build() { const g = new THREE.Group(); for (const [m, l] of this.m) { for (const x of l) for (const a of Object.keys(x.attributes)) if (!['position', 'normal', 'uv'].includes(a)) x.deleteAttribute(a); g.add(new THREE.Mesh(mergeGeometries(l), m)); } return g; }
}

function basilica() { // San Thome: white neo-Gothic, one tall spire at the west front and a lantern over the tomb
  const m = mats(), k = new Kit(), L = 58, W = 13;
  k.add(m.gothic, bays(W, 13, L, 0, 0, 0, 4.6, 6.5), bays(30, 12, 11, 0, 0, -14, 5, 6), bays(9, 24, 9, 0, 0, L / 2 + 3, 9, 8));
  const roof = (w, l, y, h) => { const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]); return new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: false }).translate(0, y, -l / 2); };
  k.add(m.roof, roof(W + 1.4, L + 1, 13, 7), roof(12.4, 31, 12, 6).rotateY(Math.PI / 2).translate(0, 0, -14));
  k.add(m.white, new THREE.ConeGeometry(5.1, 23, 8).translate(0, 24 + 11.5, L / 2 + 3), box(10, 0.8, 10, 0, 23.6, L / 2 + 3), new THREE.ConeGeometry(2.6, 12, 8).translate(0, 25, -14), cyl(2.4, 2.4, 6, 0, 14, -14, 8));
  for (const x of [-4.4, 4.4]) for (const z of [-4.4, 4.4]) k.add(m.white, box(1, 5, 1, x, 23.6, L / 2 + 3 + z), new THREE.ConeGeometry(0.8, 3.4, 4).translate(x, 30.2, L / 2 + 3 + z));
  for (let i = 0; i < 12; i++) for (const s of [-1, 1]) k.add(m.white, box(1, 10, 1.1, s * (W / 2 + 0.5), 0, -L / 2 + 3 + i * 4.7), new THREE.ConeGeometry(0.6, 2.6, 4).translate(s * (W / 2 + 0.5), 15.3 - 1.6 + 1, -L / 2 + 3 + i * 4.7), box(0.8, 4, 0.8, s * (W / 2 + 0.5), 10, -L / 2 + 3 + i * 4.7));
  k.add(m.dark, new THREE.CylinderGeometry(1.9, 1.9, 0.3, 24).rotateX(Math.PI / 2).translate(0, 16, L / 2 + 7.6), box(3, 5.4, 0.3, 0, 0, L / 2 + 7.5));
  k.add(m.gold, box(0.18, 2.6, 0.18, 0, 47, L / 2 + 3), box(1.3, 0.18, 0.18, 0, 48.5, L / 2 + 3));
  return k.build();
}

function lighthouse() { // Marina lighthouse, 1977: a banded red and white shaft with the viewing gallery near the top
  const m = mats(), k = new Kit(); let y = 0; const H = 40, n = 9;
  for (let i = 0; i < n; i++) { const r0 = 4.3 - i * 0.12, h = H / n; k.add(i % 2 ? m.white : m.red, new THREE.CylinderGeometry(r0 - 0.12, r0, h, 3, 1).rotateY(0.4).translate(0, y + h / 2, 0), cyl(r0 * 0.62, r0 * 0.6, h, 0, y, 0, 24)); y += h; }
  k.add(m.white, cyl(5, 5.6, 0.9, 0, H, 0, 24), cyl(3.6, 3.6, 0.4, 0, H + 4, 0, 24)).add(m.glass, cyl(3.1, 3.1, 3.2, 0, H + 0.9, 0, 24)).add(m.red, cyl(1.8, 1.8, 3, 0, H + 4.4, 0, 16), dome(2.1, 0, H + 7.2, 0, 1.1));
  k.add(m.cream, box(22, 7, 13, -10, 0, 3)).add(m.dark, box(20, 1.6, 13.2, -10, 3, 3));
  const g = k.build();
  const beamG = new THREE.CylinderGeometry(0.6, 34, 620, 24, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 310);
  const u = { uK: { value: 0 } };
  const beam = new THREE.Mesh(beamG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: u, vertexShader: 'varying float vZ, vD; varying vec3 vN, vV; void main(){ vZ = position.z / 620.0; vN = normalize(normalMatrix * normal); vec4 v = modelViewMatrix * vec4(position, 1.0); vV = normalize(-v.xyz); vD = -v.z; gl_Position = projectionMatrix * v; }', fragmentShader: 'uniform float uK; varying float vZ, vD; varying vec3 vN, vV; void main(){ float e = pow(abs(dot(vN, vV)), 1.5); float a = uK * e * pow(1.0 - vZ, 2.0) * 0.22 * smoothstep(40.0, 420.0, vD); gl_FragColor = vec4(vec3(1.0, 0.92, 0.75) * a, a); }' }));
  beam.position.y = H + 5.8; beam.userData.shadow = false; beam.frustumCulled = false; beam.visible = false; g.add(beam);
  g.userData.setNight = (n2) => { u.uK.value = n2; beam.visible = n2 > 0.02; }; g.userData.spin = beam;
  return g;
}

function napier() { // six white bowstring arches on each side
  const m = mats(), k = new Kit(), L = 154, n = 6, w = 26, s = L / n;
  k.add(m.stone, box(w, 1.2, L, 0, 2.2, 0)); k.add(m.dark, box(w - 5, 0.06, L, 0, 3.4, 0));
  for (let i = 0; i < n; i++) for (const e of [-1, 1]) {
    const z0 = -L / 2 + i * s, pts = []; for (let j = 0; j <= 12; j++) pts.push(new THREE.Vector3(e * w / 2, 3.2 + Math.sin((j / 12) * Math.PI) * 6.2, z0 + 1 + (j / 12) * (s - 2)));
    k.add(m.white, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.55, 6)); for (let j = 1; j < 8; j++) { const t = j / 8, h = Math.sin(t * Math.PI) * 6.2; k.add(m.white, box(0.3, h, 0.3, e * w / 2, 3.2, z0 + 1 + t * (s - 2))); }
    k.add(m.stone, box(4, 3, 2.4, e * (w / 2 - 3), -0.6, z0));
  }
  k.add(m.white, box(0.4, 1.1, L, -w / 2 - 0.6, 3.4, 0), box(0.4, 1.1, L, w / 2 + 0.6, 3.4, 0));
  for (const e of [-1, 1]) { const rm = box(w, 0.3, 40).rotateX(e * 0.08).translate(0, 1.7, e * (L / 2 + 19.5)); k.add(m.dark, rm); }
  return k.build();
}

function warMemorial() {
  const m = mats(), k = new Kit(); k.add(m.lawn, cyl(48, 48, 0.12, 0, 0, 0, 40)); for (let i = 0; i < 4; i++) k.add(m.stone, cyl(15 - i * 1.6, 15 - i * 1.6, 0.45, 0, i * 0.45, 0, 40));
  k.add(m.granite, box(2.6, 9, 2.6, 0, 1.8, 0)); for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; if (Math.abs(a - 3.14) < 0.5) continue; k.add(m.granite, cyl(0.5, 0.44, 5.6, Math.cos(a) * 21, 0.2, Math.sin(a) * 21, 10)); } k.add(m.stone, new THREE.TorusGeometry(21, 0.7, 6, 48, 5.3).rotateX(Math.PI / 2).rotateY(-3.6).translate(0, 6.2, 0));
  return k.build();
}

function stadium() { // Chepauk: a bowl of stands under white tensile roofs, floodlit
  const m = mats(), k = new Kit(), A = 92, B = 82, n = 12;
  k.add(m.lawn, cyl(1, 1, 0.3, 0, 0, 0, 48).scale(A - 12, 1, B - 12)); k.add(m.cream, box(3.2, 0.36, 22, 0, 0, 0));
  const seat = [std('#e8c93a'), std('#2d6aa8')];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * 6.2832 + 0.03, a1 = ((i + 1) / n) * 6.2832 - 0.03, P = (a, r) => [Math.cos(a) * (A - 10 + r), Math.sin(a) * (B - 10 + r)];
    const quad = (r0, y0, r1, y1) => { const pos = [], S = 6; for (let j = 0; j < S; j++) { const u = a0 + ((a1 - a0) * j) / S, v = a0 + ((a1 - a0) * (j + 1)) / S, [ax, az] = P(u, r0), [bx, bz] = P(v, r0), [cx, cz] = P(v, r1), [dx, dz] = P(u, r1); pos.push(ax, y0, az, dx, y1, dz, bx, y0, bz, bx, y0, bz, dx, y1, dz, cx, y1, cz); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.computeVertexNormals(); return g; };
    k.add(seat[i % 2], quad(2, 1, 17, 9), quad(18, 12, 31, 21)); k.add(m.white, quad(32, 0, 31.8, 22), quad(17, 9, 18, 12)); if (i % 3 !== 2) k.add(m.canvas, quad(36, 24, 24, 30), quad(24, 30, 10, 27));
    const [x, z] = P(a0, 33); k.add(m.steel, cyl(0.5, 0.4, 28, x, 0, z, 8));
  }
  const lamp = new THREE.MeshStandardMaterial({ color: '#d8dde0', emissive: '#fff4d8', emissiveIntensity: 0 });
  for (const a of [0.7, 2.4, 3.9, 5.5]) { const x = Math.cos(a) * 128, z = Math.sin(a) * 118; k.add(m.steel, cyl(1, 0.6, 50, x, 0, z, 8)); k.add(lamp, box(12, 7, 1.2).rotateY(-a + Math.PI / 2).translate(x, 48, z)); }
  const g = k.build(); g.userData.setNight = (n2) => { lamp.emissiveIntensity = n2 * 6; }; return g;
}

function lic() { // 1959, India's first skyscraper: a slim fifteen-storey slab
  const m = mats(), k = new Kit(), fins = []; k.add(m.cream, box(62, 9, 34, 6, 0, 0), box(46, 45, 15, 0, 9, 0)); for (let i = 0; i < 15; i++) k.add(m.glass, box(44.6, 2.0, 15.7, 0, 10 + i * 2.95, 0)); for (let i = 0; i < 24; i++) for (const s of [-1, 1]) fins.push(box(0.22, 44, 0.5, -22 + i * 1.92, 9.5, s * 7.7)); k.add(m.white, ...fins, box(48, 1, 17, 0, 54, 0), box(12, 4.5, 9, 6, 55, 0));
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const c = cv.getContext('2d'); c.fillStyle = '#0d3f8f'; c.fillRect(0, 0, 256, 128); c.fillStyle = '#ffd23c'; c.font = '700 96px "Anek Latin Variable", sans-serif'; c.textAlign = 'center'; c.fillText('LIC', 128, 98);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const sign = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.1 });
  const g = k.build(); for (const s of [0, Math.PI]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(13, 6.5), sign); p.position.set(6, 62.5, s ? -0.1 : 0.1); p.rotation.y = s; g.add(p); } g.userData.setNight = (n) => { sign.emissiveIntensity = 0.1 + n * 1.6; }; return g;
}

function valluvarKottam() { // the stone chariot of the poet, 39 m, after the temple car of Thiruvarur
  const m = mats(), k = new Kit(); k.add(m.granite, box(26, 1.2, 26, 0, 0, 0), box(18, 3.4, 18, 0, 2.6, 0), box(21, 0.8, 21, 0, 6, 0), box(15, 7, 15, 0, 6.8, 0), box(22, 1, 22, 0, 13.8, 0));
  for (const s of [-1, 1]) for (const z of [-6.5, 6.5]) k.add(m.stone, new THREE.CylinderGeometry(3.4, 3.4, 1.8, 28).rotateZ(Math.PI / 2).translate(s * 10.2, 4.2, z), new THREE.CylinderGeometry(0.9, 0.9, 2.4, 12).rotateZ(Math.PI / 2).translate(s * 10.4, 4.2, z));
  let y = 14.8; for (let i = 0; i < 6; i++) { const w = 17 - i * 2.3; k.add(m.stone, box(w, 2.3, w, 0, y, 0)); k.add(m.granite, box(w + 1.4, 0.5, w + 1.4, 0, y + 2.3, 0)); for (let j = 0; j < 4; j++) for (const s of [-1, 1]) for (const f of [0, 1]) { const o = (-0.5 + (j + 0.5) / 4) * w; k.add(m.granite, dome(0.75, f ? o : s * (w / 2 + 0.2), y + 2.8, f ? s * (w / 2 + 0.2) : o, 1.3, 8)); } y += 2.8; }
  k.add(m.stone, cyl(2.6, 2.2, 2, 0, y, 0, 8), onion(2.7, 0, y + 1.6, 0)).add(m.gold, cyl(0.5, 0.1, 2.4, 0, y + 6.6, 0, 10));
  k.add(m.cream, box(60, 9, 44, 0, 0, -46)).add(m.dark, box(58, 4, 44.4, 0, 2, -46));
  return k.build();
}

function highCourt() { // 1892, Indo-Saracenic: red brick, painted domes, and the tall lamp tower that was once the lighthouse
  const m = mats(), k = new Kit(); k.add(m.brick, bays(118, 17, 22, 0, 0, 30, 5, 5.6), bays(118, 17, 22, 0, 0, -30, 5, 5.6), bays(22, 17, 60, -48, 0, 0, 5, 5.6), bays(22, 17, 60, 48, 0, 0, 5, 5.6), bays(24, 20, 60, 0, 0, 0, 5, 6.6));
  k.add(m.white, box(120, 0.9, 24, 0, 17, 30), box(120, 0.9, 24, 0, 17, -30), box(24, 0.9, 62, -48, 17, 0), box(24, 0.9, 62, 48, 17, 0), box(26, 0.9, 62, 0, 20, 0));
  const tower = (x, z, w, h, r) => { k.add(m.brick, bays(w, h, w, x, 0, z, w / 2, 6)); k.add(m.white, box(w + 1, 0.9, w + 1, x, h, z)); k.add(m.brickRed, cyl(r * 0.9, r * 0.9, 2.4, x, h + 0.9, z, 16)); k.add(m.white, onion(r, x, h + 3.1, z)); k.add(m.gold, cyl(0.3, 0.05, 3, x, h + 3 + r * 2, z, 8)); };
  for (const x of [-55, 55]) for (const z of [-38, 38]) tower(x, z, 10, 21, 4.4); for (const x of [-24, 24]) for (const z of [-40, 40]) tower(x, z, 7, 20, 3); tower(0, 0, 14, 38, 6);
  k.add(m.brick, bays(7, 34, 7, 0, 37, 0, 3.5, 8)); k.add(m.white, box(9, 1, 9, 0, 40, 0)); k.add(m.glass, cyl(2.4, 2.4, 3.6, 0, 71, 0, 14)).add(m.white, dome(3, 0, 74.6, 0, 1.2));
  return k.build();
}

function senateHouse() { // Chisholm's 1879 hall for the University of Madras
  const m = mats(), k = new Kit(); k.add(m.brick, bays(26, 17, 54, 0, 0, 0, 4.5, 8.5)); k.add(m.cream, box(28, 1, 56, 0, 17, 0), box(34, 7, 40, 0, 0, 0)); k.add(m.roof, box(24, 2.4, 50, 0, 18, 0));
  for (const x of [-13, 13]) for (const z of [-27, 27]) { k.add(m.brick, bays(7.6, 24, 7.6, x, 0, z, 3.8, 6)); k.add(m.cream, box(9, 0.9, 9, x, 24, z)); k.add(m.green, onion(4.1, x, 25, z)); k.add(m.gold, cyl(0.25, 0.05, 3, x, 33, z, 8)); }
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) k.add(m.cream, cyl(0.7, 0.6, 7, s * 18, 0, -18 + i * 4.5, 10)); return k.build();
}

function mosque() { // Thousand Lights: many domes and a pair of slim minarets
  const m = mats(), k = new Kit(); k.add(m.white, box(44, 9, 34, 0, 0, 0)); for (let i = 0; i < 9; i++) k.add(m.green, box(2.8, 6, 34.4, -19 + i * 4.75, 0.6, 0)); k.add(m.white, box(46, 1.2, 36, 0, 9, 0), cyl(8, 8, 3.2, 0, 10, 0, 28), onion(8.4, 0, 13, 0));
  for (const x of [-15, 15]) for (const z of [-10, 10]) k.add(m.white, cyl(3.4, 3.4, 1.6, x, 10, z, 18), onion(3.6, x, 11.4, z)); for (const x of [-23, 23]) { k.add(m.white, cyl(1.9, 1.5, 24, x, 0, 18, 16), cyl(2.5, 2.5, 0.8, x, 17, 18, 16), cyl(2.3, 2.3, 0.8, x, 24, 18, 16), onion(1.9, x, 24.8, 18)); k.add(m.gold, cyl(0.18, 0.04, 2.4, x, 28.6, 18, 8)); } return k.build();
}

function memorials() { // the leaders' memorials at the head of the Marina
  const m = mats(), k = new Kit(); k.add(m.lawn, box(110, 0.1, 130, 0, 0.02, 0)); k.add(m.stone, box(12, 0.16, 130, 0, 0.02, 0));
  const arch = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-15, 0, 0], [-13, 9, 0], [-6, 15, 0], [0, 17, 0], [6, 15, 0], [13, 9, 0], [15, 0, 0]].map((p) => new THREE.Vector3(...p))), 40, 1.1, 8); k.add(m.white, arch.translate(-58, 0, 40));
  // the winged phoenix canopy
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) { const t = i / 6; k.add(m.white, box(17 - t * 6, 0.35, 2.3).translate(8 - t * 3, 0, 0).rotateZ(0.42 + t * 0.32).scale(s, 1, 1).translate(0, 5 + t * 1.6, -36 - 7 + i * 2.2)); }
  k.add(m.granite, box(14, 1, 18, 0, 0, -36), box(5, 0.9, 3, 0, 1, -36)); return k.build();
}

function harbour() { // berths, gantries and box ships of Chennai Port
  const m = mats(), k = new Kit(), R = rng(9), cols = ['#a83a2e', '#2d5f8f', '#d28b2c', '#3f7f5a', '#8c8f94', '#d8d6cf'].map((c) => std(c));
  const ship = (x, z, L, ry) => { const w = L * 0.145, s = new THREE.Shape(); s.moveTo(-w / 2, -L / 2); s.lineTo(w / 2, -L / 2); s.lineTo(w / 2, L * 0.33); s.quadraticCurveTo(w * 0.42, L * 0.45, 0, L / 2); s.quadraticCurveTo(-w * 0.42, L * 0.45, -w / 2, L * 0.33); const T = (g) => g.rotateY(ry).translate(x, 0, z), hull = (d, y) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(1, 1, -1).translate(0, y, 0);
    const h1 = hull(3, -1), h2 = hull(7.5, 2); for (const h of [h1, h2]) { const p = h.attributes.position, nn = h.attributes.normal; for (let i = 0; i < p.count; i += 3) { for (const a of [p, nn]) { const t = [a.getX(i), a.getY(i), a.getZ(i)]; a.setXYZ(i, a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1)); a.setXYZ(i + 1, ...t); } } }
    k.add(m.red, T(h1)).add(m.dark, T(h2)); k.add(m.white, T(box(w * 0.94, 17, L * 0.06, 0, 9.5, -L * 0.4)), T(box(w * 1.1, 2.4, L * 0.04, 0, 26, -L * 0.4))); for (let i = 0; i < Math.floor((L * 0.72) / 13); i++) for (let j = 0; j < Math.floor(w / 2.7); j++) { const n = 1 + Math.floor(R() * 5); for (let c = 0; c < n; c++) k.add(cols[Math.floor(R() * 6)], T(box(2.45, 2.55, 12.2, -w / 2 + 1.6 + j * 2.6, 9.5 + c * 2.6, -L * 0.34 + 7 + i * 13))); } };
  ship(430, -330, 230, 0.05); ship(470, 260, 190, Math.PI + 0.02); ship(1500, 900, 240, 1.2); ship(2300, -1100, 260, 0.7); ship(3000, 2600, 220, 2.2);
  const yel = std('#d8a12b'), crane = (x, z) => { for (const a of [-13, 13]) for (const b of [-9, 9]) k.add(yel, box(1.5, 42, 1.5, x + a, 0, z + b)); k.add(yel, box(100, 2.2, 3, x + 22, 42, z - 3), box(100, 2.2, 3, x + 22, 42, z + 3), box(28, 2, 20, x, 40, z), box(1.4, 24, 1.4, x + 6, 43, z)); k.add(m.white, box(10, 5, 8, x - 14, 43, z)); };
  void crane; return k.build();
}

export const COAST = [
  { id: 'kapal', p: [-603, 5398], clear: 58, ry: 1.335, build: () => { const g = new THREE.Group(); g.add(templeComplex({ W: 62, D: 86, gopuramTiers: 7 })); const w = rajagopuram({ w: 10, d: 6.5, tiers: 3, baseH: 5.5, tierH: 2.1 }); w.position.set(0, 0, -45); w.rotation.y = Math.PI; g.add(w); g.add(shrines()); return g; } },
  { id: 'kapal-tank', p: [-737, 5426], clear: 70, ry: -0.145, build: () => tank(133, 184) },
  { id: 'partha', p: [104, 3156], clear: 48, ry: 1.8, build: () => templeComplex({ W: 50, D: 70, gopuramTiers: 5 }) },
  { id: 'partha-tank', p: [259, 3170], clear: 46, ry: -0.24, build: () => tank(66, 100) },
  { id: 'santhome', p: [251, 5407], clear: 44, ry: -1.3, build: basilica },
  { id: 'lighthouse', p: [423, 4733], clear: 26, build: lighthouse },
  { id: 'napier', p: [971, 1518], clear: 0, ry: -0.238 + Math.PI, build: napier },
  { id: 'warmemorial', p: [1101, 996], clear: 40, build: warMemorial },
  { id: 'chepauk', p: [407, 2180], clear: 135, ry: 0.2, build: stadium },
  { id: 'lic', p: [-985, 1968], clear: 46, ry: -0.75, build: lic },
  { id: 'valluvar', p: [-3658, 3140], clear: 62, build: valluvarKottam },
  { id: 'highcourt', p: [1290, -500], clear: 78, ry: 0.06, build: highCourt },
  { id: 'senate', p: [748, 1772], clear: 34, ry: 0.12, build: senateHouse },
  { id: 'mosque', p: [-2212, 3031], clear: 34, ry: 0.7, build: mosque },
  { id: 'memorials', p: [1100, 1950], clear: 74, ry: 0.12, build: memorials },
  { id: 'harbour', p: [1500, -1200], clear: 0, build: harbour },
];

/** the crowded inner courtyard: pillared halls, flat granite roofs and small gilded vimanas */
function shrines() {
  const m = mats(), k = new Kit(); const hall = (x, z, w, d, h = 4.6) => { k.add(m.granite, box(w, 0.7, d, x, 0, z)); k.add(m.stone, box(w + 0.8, 0.7, d + 0.8, x, h, z)); for (let a = -w / 2 + 0.7; a <= w / 2 - 0.6; a += 2.9) for (let b = -d / 2 + 0.7; b <= d / 2 - 0.6; b += 2.9) if (Math.abs(a) > w / 2 - 3 || Math.abs(b) > d / 2 - 3) k.add(m.granite, box(0.6, h, 0.6, x + a, 0, z + b)); k.add(m.dark, box(w - 5, h - 0.8, d - 5, x, 0.7, z)); };
  const vim = (x, z, s) => { let y = 5.3; for (let i = 0; i < 3; i++) { const w = s * (1 - i * 0.24); k.add(i % 2 ? m.cream : m.stone, box(w, s * 0.36, w, x, y, z)); k.add(m.gold, box(w + 0.5, 0.25, w + 0.5, x, y + s * 0.36, z)); y += s * 0.36 + 0.25; } k.add(m.gold, onion(s * 0.3, x, y, z), cyl(0.16, 0.03, 1.2, x, y + s * 0.6, z, 8)); };
  hall(-19, 2, 15, 52); hall(19, 2, 15, 52); hall(0, -26, 22, 12); hall(-20, 31, 13, 9); hall(20, 31, 13, 9); for (const [x, z, s] of [[-19, -14, 5], [-19, 14, 4], [19, -14, 5], [19, 14, 4], [0, -27, 6]]) vim(x, z, s); return k.build();
}

/** a temple tank: granite steps on four sides and the little pavilion at the centre */
function tank(w, d) {
  const m = mats(), k = new Kit(); for (let i = 0; i < 5; i++) { const W = w - i * 3, D = d - i * 3, y = 1.3 - i * 0.27; for (const s of [-1, 1]) k.add(m.stone, box(W, y, 1.7, 0, 0, s * (D / 2)), box(1.7, y, D, s * (W / 2), 0, 0)); }
  for (const s of [-1, 1]) { k.add(m.red, box(w + 6, 1.5, 0.35, 0, 0, s * (d / 2 + 4)), box(0.35, 1.5, d + 8, s * (w / 2 + 3), 0, 0)); }
  const g = k.build(), p = tankPavilion(5); g.add(p); return g;
}

/** life on the sand: stalls, boats drawn up in rows, umbrellas, and a scatter of people */
export function beachProps(coast, mask) {
  const R = rng(31), out = { stalls: [], boats: [], umbrellas: [], people: [] }, hue = ['#c23b32', '#2c6fa6', '#e0b12f', '#3d8a5c', '#dd6f3a', '#e9e6dc', '#7d4b92'];
  for (let i = 1; i < coast.length; i++) {
    const [x0, z0] = coast[i - 1], [x1, z1] = coast[i], L = Math.hypot(x1 - x0, z1 - z0); if (z1 < 1750 || z1 > 9800) continue;
    const marina = z1 < 4900, n = Math.round((L / 100) * (marina ? 26 : 9));
    for (let k = 0; k < n; k++) {
      const t = R(), inl = 14 + R() * R() * (marina ? 230 : 60), x = x0 + (x1 - x0) * t - inl, z = z0 + (z1 - z0) * t; if (mask.water(x, z) > 0.32 || mask.sand(x, z) < 0.35) continue; const q = R();
      if (q < 0.09) out.stalls.push({ x, z, ry: R() * 0.6 - 0.3, sx: 0.9 + R() * 0.5, c: hue[Math.floor(R() * 7)] }); else if (q < 0.2) out.boats.push({ x: x0 + (x1 - x0) * t - 22 - R() * 14, z, y: -0.18, ry: 1.5 + R() * 0.4, sx: 0.9 + R() * 0.4, c: hue[Math.floor(R() * 7)] }); else if (q < 0.3) out.umbrellas.push({ x, z, sx: 1, c: hue[Math.floor(R() * 7)] });
      else for (let j = 0; j < 2 + R() * 4; j++) out.people.push({ x: x + R() * 5, z: z + R() * 5, ry: R() * 6, sx: 0.92 + R() * 0.15, c: hue[Math.floor(R() * 7)] });
    }
  }
  return out;
}
export const beachGeo = {
  stall: () => mergeGeometries([box(3, 0.9, 1.4, 0, 0, 0.6), box(3.4, 0.12, 3, 0, 2.5, 0), box(0.1, 2.5, 0.1, -1.6, 0, 1.4), box(0.1, 2.5, 0.1, 1.6, 0, 1.4), box(3, 2.4, 0.1, 0, 0, -1.2)]),
  boat: () => { const g = new THREE.SphereGeometry(1, 16, 8, 0, 6.284, Math.PI / 2, Math.PI / 2).scale(1, 0.95, 4.4), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const e = Math.abs(p.getZ(i)) / 4.4; p.setY(i, p.getY(i) + 0.95 + e * e * 0.7); } g.computeVertexNormals(); return mergeGeometries([g.toNonIndexed(), box(1.7, 0.08, 0.4, 0, 0.8, 1).toNonIndexed(), box(1.7, 0.08, 0.4, 0, 0.8, -1).toNonIndexed(), box(0.4, 0.5, 0.5, 0, 0.8, -4.1).toNonIndexed()]); },
  umbrella: () => mergeGeometries([new THREE.ConeGeometry(1.4, 0.55, 10).translate(0, 2.3, 0), new THREE.CylinderGeometry(0.03, 0.03, 2.2, 5).translate(0, 1.1, 0)]),
};
void hash;
