import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { polygonGeometry, ribbon, mergeRaw, centroid } from './geo.js';
import { obb } from './landmarks.js';
import { NOISE, WET, weathered } from '../core/glsl.js';
import { TEX } from '../core/textures.js';
import { hash } from '../core/state.js';

/**
 * CHENNAI INTERNATIONAL AIRPORT (MAA)
 * Runways 07/25 and 12/30, every taxiway, apron, terminal, hangar and jet bridge lie exactly on
 * their OpenStreetMap geometry. Building heights and roof shapes are read from photographs.
 */
const len = (l) => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
const open = (r) => (Math.hypot(r[0][0] - r.at(-1)[0], r[0][1] - r.at(-1)[1]) < 1 ? r.slice(0, -1) : r);

/** kind 0 apron slabs, 1 taxiway, 2 runway. aExtra: width, length */
function pavement(kind) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 - kind, polygonOffsetUnits: -1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uWet = WET; s.uniforms.tGround = { value: TEX.ground };
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vG; varying vec2 vU, vE; ${kind ? 'attribute vec2 aExtra;' : ''}`).replace('#include <project_vertex>', `#include <project_vertex>\nvG = (modelMatrix * vec4(transformed, 1.0)).xyz; ${kind ? 'vU = uv; vE = aExtra;' : 'vU = vec2(0.0); vE = vec2(1.0);'}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}\nprecision highp sampler2DArray; uniform sampler2DArray tGround; uniform float uWet; varying vec3 vG; varying vec2 vU, vE; float ncRefl = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 P = vG.xz; float mid = ncFbm(P * 0.05), px = length(fwidth(P)); vec3 asp = texture(tGround, vec3(P * 0.16, 0.0)).rgb, con = texture(tGround, vec3(P * 0.07, 1.0)).rgb; vec3 c; float a = vU.x, b = (vU.y - 0.5) * vE.x, L = vE.y;
        ${kind === 2 ? `c = asp * (0.75 + 0.4 * mid); float e = min(a, L - a), ab = abs(b);
          float rub = smoothstep(120.0, 330.0, e) * smoothstep(900.0, 420.0, e) * exp(-pow((ab - 4.5) / 3.6, 2.0)) * (0.6 + 0.4 * ncN(vec2(a * 0.02, b * 4.0))); c *= 1.0 - 0.72 * rub;
          float p = 0.0; p += step(21.0, ab) * step(ab, 21.9);                                                             // edge lines
          p += step(ab, 0.45) * step(0.4, fract(a / 50.0)) * step(75.0, e);                                                 // centreline
          p += step(8.0, e) * step(e, 38.0) * step(2.0, ab) * step(ab, 20.0) * step(0.5, fract(ab / 3.6));                  // threshold
          p += step(400.0, e) * step(e, 455.0) * step(9.0, ab) * step(ab, 17.0);                                            // aiming point
          for (int k = 1; k < 6; k++) { float z = float(k) * 150.0; if (k != 3) p += step(z, e) * step(e, z + 22.0) * step(9.0, ab) * step(ab, 9.0 + (k < 3 ? 9.0 : k < 5 ? 5.4 : 1.8)) * step(0.4, fract((ab - 9.0) / 3.0)); }
          c = mix(c, vec3(0.74), clamp(p, 0.0, 1.0) * (1.0 - rub * 0.6) * (0.65 + 0.35 * smoothstep(0.3, 0.6, ncFbm(P * 0.8))));`
      : kind === 1 ? `c = mix(asp, mix(vec3(0.33), con, 0.3), step(0.5, ncH(vec2(floor(L), 3.0)))) * (0.85 + 0.35 * mid); float ab = abs(b); c = mix(c, vec3(0.72, 0.50, 0.06), step(ab, 0.22) * 0.9 + step(vE.x * 0.5 - 1.5, ab) * step(ab, vE.x * 0.5 - 1.2) * 0.7); c *= 1.0 - 0.25 * exp(-pow((ab - 3.6) / 1.6, 2.0));`
      : `c = mix(vec3(0.40, 0.39, 0.37), con, 0.28) * (0.9 + 0.35 * mid); vec2 g = abs(fract(P / 7.5) - 0.5); c *= 1.0 - 0.4 * smoothstep(0.488, 0.497, max(g.x, g.y)) * (1.0 - smoothstep(0.3, 1.5, px)); c *= 0.9 + 0.2 * ncH(floor(P / 7.5)); c = mix(c, vec3(0.05), smoothstep(0.62, 0.8, ncFbm(P * 0.13)) * 0.45);`}
        c *= 1.0 - uWet * 0.4; ncRefl = uWet * 0.55; diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = 0.9 - uWet * 0.6;').replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = 1.0 - ncRefl;\n#endif');
  };
  m.customProgramCacheKey = () => 'nc-pave-' + kind; return m;
}

/** curtain wall: storey-high panes, slim mullions, a lit concourse behind them after dark */
function curtain(uNight) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#7f9aa3', metalness: 0.55, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04 });
  m.onBeforeCompile = (s) => { s.uniforms.uNight = uNight; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vU;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvU = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}\nvarying vec2 vU; uniform float uNight; float mul = 0.0;`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n{ vec2 g = abs(fract(vec2(vU.x / 3.0, vU.y / 3.6)) - 0.5); mul = max(smoothstep(0.465, 0.48, g.x), smoothstep(0.47, 0.485, g.y)); float band = step(vU.y, 1.2); diffuseColor.rgb *= 0.55 + 0.4 * ncH(floor(vec2(vU.x / 3.0, vU.y / 3.6))); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.65, 0.66), max(mul, band)); }')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.5, mul);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * uNight * (1.0 - mul) * (0.5 + 0.7 * ncN(vec2(vU.x * 0.08, floor(vU.y / 7.2) * 3.0))) * 1.5;'); };
  m.customProgramCacheKey = () => 'nc-curtain'; return m;
}
function walls(ring, y0, y1) { const pos = [], uv = [], nor = []; let r = open(ring), A = 0, u = 0; r.forEach((p, i) => { const q = r[(i + 1) % r.length]; A += p[0] * q[1] - q[0] * p[1]; }); if (A < 0) r = r.slice().reverse(); r.forEach((a, i) => { const b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.05) return; const n = [dz / L, 0, -dx / L]; for (const [p, y, uu] of [[a, y0, u], [a, y1, u], [b, y1, u + L], [a, y0, u], [b, y1, u + L], [b, y0, u + L]]) { pos.push(p[0], y, p[1]); nor.push(...n); uv.push(uu, y - y0); } u += L; }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g; }
const grow = (ring, d) => { const c = centroid(ring); return ring.map(([x, z]) => { const L = Math.hypot(x - c[0], z - c[1]) || 1; return [x + ((x - c[0]) / L) * d, z + ((z - c[1]) / L) * d]; }); };

/** a narrow-body airliner, 37.6 m, nose toward +z, wheels on the ground */
function airliner() {
  const prof = [[0, 18.8], [0.35, 18.6], [0.9, 18], [1.45, 16.8], [1.85, 15], [1.98, 13], [1.98, -7], [1.85, -10], [1.45, -13.5], [0.9, -16.6], [0.35, -18.6], [0, -18.8]].map(([r, z]) => new THREE.Vector2(r, z)).reverse();
  const body = new THREE.LatheGeometry(prof, 32).rotateX(Math.PI / 2); { const p = body.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z < -7) p.setY(i, p.getY(i) + ((-7 - z) / 11.8) ** 1.6 * 1.05); if (z > 14.5) p.setY(i, p.getY(i) - ((z - 14.5) / 4.3) ** 2 * 0.45); } body.computeVertexNormals(); body.translate(0, 3.65, 0); }
  const foil = (span, c0, c1, sweep, dih, th) => { const pos = [], idx = [], n = 14; for (const k of [0, 1]) for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, c = k ? c1 : c0, x = Math.cos(a) * 0.5, y = Math.sin(a) * th * (0.55 + 0.45 * Math.cos(a)) ; pos.push(k * span, y * c + k * dih, x * c - k * sweep); } for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, n + i, j, j, n + i, n + j); } for (let i = 1; i < n - 1; i++) idx.push(n, n + i + 1, n + i); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const mir = (g) => { const h = g.clone(); h.scale(-1, 1, 1); const ix = h.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } h.computeVertexNormals(); return h; };
  const wing = foil(16, 6.4, 1.6, 6.6, 1.25, 0.12).translate(1.2, 2.75, 1.6), tail = foil(5.4, 3.4, 1.3, 2.9, 0.4, 0.1).translate(0.6, 4.6, -15.6), let2 = foil(2.2, 1.6, 0.6, 1.2, 0, 0.08).rotateZ(1.35).translate(17.2, 4.0, -5.0);
  const eng = (s) => [new THREE.CylinderGeometry(1.08, 0.86, 3.6, 24, 1, true).rotateX(Math.PI / 2).translate(s * 5.7, 1.75, 3.9), new THREE.TorusGeometry(1.02, 0.1, 8, 24).translate(s * 5.7, 1.75, 5.7)], fan = (s) => new THREE.CircleGeometry(1, 24).translate(s * 5.7, 1.75, 5.35);
  const wheels = []; for (const [x, z, r] of [[-2.6, -1.3, 0.55], [2.6, -1.3, 0.55], [-3.2, -1.3, 0.55], [3.2, -1.3, 0.55], [-0.25, 12.6, 0.38], [0.25, 12.6, 0.38]]) wheels.push(new THREE.CylinderGeometry(r, r, 0.35, 14).rotateZ(Math.PI / 2).translate(x, r, z)); for (const [x, z] of [[-2.9, -1.3], [2.9, -1.3], [0, 12.6]]) wheels.push(new THREE.CylinderGeometry(0.12, 0.12, 1.9, 8).translate(x, 1.3, z));
  const flatN = (l) => mergeGeometries(l.map((g) => { const h = g.index ? g.toNonIndexed() : g; for (const a of Object.keys(h.attributes)) if (!['position', 'normal'].includes(a)) h.deleteAttribute(a); return h; }));
  const fin = foil(6.2, 5.4, 2.0, 4.6, 0, 0.09).rotateZ(Math.PI / 2).translate(0, 5.5, -13.4);
  return { white: flatN([body, wing, mir(wing), tail, mir(tail)]), tint: flatN([fin, let2, mir(let2), ...eng(1), ...eng(-1)]), dark: flatN([fan(1), fan(-1), ...wheels]) };
}

export function buildAirport(R, engine, { group, mats }) {
  const A = R.airport, uNight = { value: 0 }, g = new THREE.Group(); g.name = 'airport'; const add = (geo, m, cast = false) => { const me = new THREE.Mesh(geo, m); me.castShadow = cast; me.receiveShadow = true; g.add(me); return me; };
  // ---- pavement
  add(mergeGeometries(A.aprons.map((p) => polygonGeometry(open(p), [], 0.1))), pavement(0));
  const tx = A.taxiways.map((t) => { const r = ribbon(t.p, t.w, 0.13); if (r) r.e = [t.w, len(t.p)]; return r; }).filter(Boolean); add(mergeRaw(tx, (r) => r.e), pavement(1));
  // 12/30 is mapped in pieces: chain them into one strip
  const by = {}; for (const r of A.runways) (by[r.ref] ||= []).push(r.p.slice()); const strips = Object.entries(by).map(([ref, l]) => { let c = l.shift(); for (let k = 0; k < 9 && l.length; k++) for (let i = 0; i < l.length; i++) { const s = l[i], eq = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3; if (eq(c.at(-1), s[0])) c = c.concat(s.slice(1)); else if (eq(c.at(-1), s.at(-1))) c = c.concat(s.slice(0, -1).reverse()); else if (eq(c[0], s.at(-1))) c = s.concat(c.slice(1)); else if (eq(c[0], s[0])) c = s.slice(1).reverse().concat(c); else continue; l.splice(i, 1); break; } if (c[0][0] > c.at(-1)[0]) c.reverse(); return { ref, p: c, L: len(c) }; });
  add(mergeRaw(strips.map((s) => { const r = ribbon(s.p, 45, 0.17); r.e = [45, s.L]; return r; }), (r) => r.e), pavement(2));
  for (const s of strips) { const nums = s.ref.split('/'); [[s.p[0], s.p[1], nums[0]], [s.p.at(-1), s.p.at(-2), nums[1]]].forEach(([a, b, n]) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d'); c.fillStyle = '#cfcfca'; c.font = '700 104px "Anek Latin Variable", sans-serif'; c.textAlign = 'center'; c.fillText(n, 64, 100); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const m = new THREE.Mesh(new THREE.PlaneGeometry(22, 26).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -6 })); m.position.set(a[0] + ux * 60, 0.2, a[1] + uz * 60); m.rotation.y = Math.atan2(-ux, -uz); m.receiveShadow = true; g.add(m); }); }

  // ---- terminals: exact plan, glass walls, a sheet-metal roof that swells across the depth
  const glass = curtain(uNight), roofM = weathered(new THREE.MeshStandardMaterial({ color: '#dfe4e4', metalness: 0.45, roughness: 0.38, side: THREE.DoubleSide }), { amount: 0.22, scale: 0.4, relief: 0.1, key: 'airroof' }), wallM = weathered(new THREE.MeshStandardMaterial({ color: '#d5d2c8', roughness: 0.8 }), { amount: 0.4, key: 'airwall' }), steel = new THREE.MeshStandardMaterial({ color: '#c9cfd2', metalness: 0.6, roughness: 0.35 });
  const H = (n) => (/Cargo/.test(n) ? 13 : /International/.test(n) ? 25 : /^Terminal 2$/.test(n) ? 12 : /4/.test(n) ? 23 : 19);
  for (const t of A.terminals) { const h = t.h || H(t.n), cargo = /Cargo/.test(t.n), ring = open(t.p); add(walls(ring, 0, h), cargo ? wallM : glass, true); const o = obb(ring), c = Math.cos(o.ang), s = Math.sin(o.ang), long = o.w > o.d; let rg = polygonGeometry(grow(ring, cargo ? 1 : 7), [], 0).toNonIndexed(); rg = new TessellateModifier(9, 7).modify(rg); const p = rg.attributes.position; for (let i = 0; i < p.count; i++) { const dx = p.getX(i) - o.cx, dz = p.getZ(i) - o.cz, u = (dx * c + dz * s) / (o.w / 2), v = (-dx * s + dz * c) / (o.d / 2), w = long ? v : u, l = long ? u : v; p.setY(i, h + (cargo ? 0.6 : 1.4 + 5.2 * Math.max(0, 1 - w * w) + 1.1 * Math.cos(l * 22) * Math.max(0, 1 - w * w * 0.8))); } rg.deleteAttribute('normal'); rg.computeVertexNormals(); { const n = rg.attributes.normal; let sy = 0; for (let i = 0; i < n.count; i++) sy += n.getY(i); if (sy < 0) for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); } add(rg, roofM, true); }
  // ---- hangars
  for (const r of A.hangars) { const o = obb(open(r)), m = new THREE.Group(), w = Math.min(o.w, o.d), d = Math.max(o.w, o.d), a = new THREE.CylinderGeometry(w / 2, w / 2, d, 28, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.42, 1).translate(0, 9, 0), b = new THREE.BoxGeometry(w, 9, d).translate(0, 4.5, 0); const h1 = new THREE.Mesh(a, roofM), h2 = new THREE.Mesh(b, wallM); for (const x of [h1, h2]) { x.castShadow = x.receiveShadow = true; m.add(x); } m.position.set(o.cx, 0, o.cz); m.rotation.y = -o.ang + (o.w > o.d ? Math.PI / 2 : 0); g.add(m); }
  // ---- jet bridges and the aircraft standing at them
  const tubes = [], legs = [], park = [], T = A.terminals.map((t) => open(t.p)), near = (p) => { let b = { d: 1e9 }; for (const r of T) for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length], dx = c[0] - a[0], dz = c[1] - a[1], k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))), x = a[0] + dx * k, z = a[1] + dz * k, d = Math.hypot(p[0] - x, p[1] - z); if (d < b.d) b = { d, x, z, dx, dz }; } return b; };
  for (const b of A.bridges) { for (let i = 1; i < b.length; i++) { const [p, q] = [b[i - 1], b[i]], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 0.5) continue; tubes.push(new THREE.BoxGeometry(3, 3, L + 2.6).rotateY(Math.atan2(q[0] - p[0], q[1] - p[1])).translate((p[0] + q[0]) / 2, 5.4, (p[1] + q[1]) / 2)); }
    const [s, e] = near(b[0]).d < near(b.at(-1)).d ? [b[0], b.at(-1)] : [b.at(-1), b[0]]; legs.push(new THREE.CylinderGeometry(0.4, 0.4, 4, 10).translate(e[0], 2, e[1]), new THREE.CylinderGeometry(2.3, 2.3, 3.4, 18).translate(s[0], 5.4, s[1]), new THREE.CylinderGeometry(0.7, 0.7, 4, 10).translate(s[0], 2, s[1])); const n = near(e), L = Math.hypot(e[0] - n.x, e[1] - n.z) || 1, fx = (n.x - e[0]) / L, fz = (n.z - e[1]) / L, x = e[0] - fx * 11 + fz * 5, z = e[1] - fz * 11 - fx * 5; if (!park.some((q) => Math.hypot(q[0] - x, q[1] - z) < 37)) park.push([x, z, Math.atan2(fx, fz)]); }
  add(mergeGeometries(tubes), steel, true); add(mergeGeometries(legs), steel, true);
  const inR = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  for (const ap of A.aprons) { const o = obb(open(ap)), c = Math.cos(o.ang), s = Math.sin(o.ang); for (let u = -o.w / 2 + 30; u < o.w / 2 - 20; u += 46) for (let v = -o.d / 2 + 26; v < o.d / 2 - 20; v += 62) { const x = o.cx + u * c - v * s, z = o.cz + u * s + v * c; if (park.length > 58 || hash(x + z * 3) < 0.52 || !inR([x, z], open(ap)) || near([x, z]).d < 34 || park.some((q) => Math.hypot(q[0] - x, q[1] - z) < 42) || A.taxiways.some((t) => t.p.some((q, i) => i && segD([x, z], t.p[i - 1], q) < 27))) continue; park.push([x, z, -o.ang + (hash(x) > 0.5 ? 0 : Math.PI)]); } }
  const plane = airliner(), body = new THREE.MeshPhysicalMaterial({ color: '#f3f4f4', roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 }), paint = new THREE.MeshPhysicalMaterial({ roughness: 0.28, clearcoat: 1, side: THREE.DoubleSide }), dark = new THREE.MeshStandardMaterial({ color: '#1c1f22', roughness: 0.6 });
  body.onBeforeCompile = (s) => { s.uniforms.uNight = uNight; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; uniform float uNight; float win;').replace('#include <color_fragment>', `#include <color_fragment>
      win = step(1.5, abs(vO.x)) * step(abs(vO.x), 2.1) * step(-11.5, vO.z) * step(vO.z, 14.0) * smoothstep(0.24, 0.20, abs(vO.y - 4.05)) * smoothstep(0.17, 0.14, abs(fract(vO.z / 0.56) - 0.5) * 0.56); float cock = step(16.0, vO.z) * step(vO.z, 17.35) * step(3.75, vO.y) * step(vO.y, 4.45); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.04, 0.05), max(win, cock)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.52, 0.53), step(vO.y, 2.35) * step(abs(vO.x), 2.1) * 0.6);`).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(1.0, 0.85, 0.6) * win * uNight * 1.2;'); }; body.customProgramCacheKey = () => 'nc-plane';
  const N = park.length + 4, IM = [[plane.white, body], [plane.tint, paint], [plane.dark, dark]].map(([geo, m]) => { const im = new THREE.InstancedMesh(geo, m, N); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; g.add(im); return im; }), o = new THREE.Object3D(), C = new THREE.Color(), liv = ['#1a2a6c', '#1a2a6c', '#c0271f', '#e8641b', '#5a2a82', '#0e6b57', '#1a2a6c', '#b88a2a'];
  const put = (i, x, y, z, ry, pitch = 0) => { o.position.set(x, y, z); o.rotation.set(-pitch, ry, 0, 'YXZ'); o.updateMatrix(); for (const im of IM) im.setMatrixAt(i, o.matrix); }; for (let i = 0; i < N; i++) IM[1].setColorAt(i, C.set(liv[i % liv.length])); park.forEach(([x, z, ry], i) => put(i, x, 0.15, z, ry));
  // ---- arrivals and departures on 07/25, one of each on 12/30
  const at = (l, s) => { for (let i = 1; i < l.length; i++) { const L = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); if (s <= L || i === l.length - 1) { const k = s / L; return [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * k, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * k, (l[i][0] - l[i - 1][0]) / L, (l[i][1] - l[i - 1][1]) / L]; } s -= L; } };
  const main = strips.find((s) => s.ref.startsWith('07')) || strips[0], cross = strips.find((s) => s !== main) || main, first = at(main.p, 0), last = at(main.p, main.L);
  const flight = (i, t, S, arrive) => { const cyc = 95, k = (((t % cyc) + cyc) % cyc) / cyc, a = at(S.p, 0), b = at(S.p, S.L), ux = (b[0] - a[0]) / S.L, uz = (b[1] - a[1]) / S.L, ry = Math.atan2(ux, uz); let s, y, p;
    if (arrive) { const D = 5200; if (k < 0.55) { const q = 1 - k / 0.55; s = 420 - q * D; y = q * D * 0.052; p = 0.045 + (q < 0.04 ? 0.03 : 0); } else { const q = Math.min(1, (k - 0.55) / 0.33); s = 420 + (1 - (1 - q) ** 2) * (S.L - 1100); y = 0; p = 0; if (k > 0.9) y = -50; } } else { const q = Math.min(1, k / 0.4); s = 120 + q * q * 1750; y = 0; p = 0; if (k > 0.4) { const r = (k - 0.4) / 0.6; s = 1870 + r * 6800; y = r * 6800 * 0.13 * Math.min(1, r * 6); p = 0.2 * Math.min(1, r * 10); } }
    put(i, a[0] + ux * s, y + 0.18, a[1] + uz * s, ry, p); };
  engine.onUpdate((dt, t) => { const c = engine.controls.target; if (Math.hypot(c.x + 11500, c.z - 10200) > 9000) return; flight(park.length, t, main, true); flight(park.length + 1, t + 48, main, false); flight(park.length + 2, t + 20, main, false); flight(park.length + 3, t + 70, cross, true); IM.forEach((im) => (im.instanceMatrix.needsUpdate = true)); });
  // ---- the control tower
  { const tw = [-11520, 10890], q = [new THREE.CylinderGeometry(3.4, 4.4, 46, 20).translate(0, 23, 0), new THREE.CylinderGeometry(7.6, 4.2, 5, 20).translate(0, 48.5, 0), new THREE.CylinderGeometry(6, 6.4, 0.9, 20).translate(0, 56.4, 0), new THREE.CylinderGeometry(0.2, 0.3, 9, 8).translate(0, 61, 0)]; const m = add(mergeGeometries(q), wallM, true), cab = add(new THREE.CylinderGeometry(7, 6.2, 4.6, 20), glass, true); m.position.set(tw[0], 0, tw[1]); cab.position.set(tw[0], 53.4, tw[1]); }
  // ---- airfield lighting
  const lp = [], lc = [], L1 = (x, z, r, gg, b) => { lp.push(x, 0.7, z); lc.push(r, gg, b); };
  for (const s of strips) for (let d = 0; d < s.L; d += 60) { const [x, z, ux, uz] = at(s.p, d); for (const e of [-24, 24]) L1(x - uz * e, z + ux * e, 1, 0.9, 0.7); L1(x, z, 1, 1, 1); }
  for (const [e, sg] of [[first, -1], [last, 1]]) for (let k = 1; k < 26; k++) for (let j = -2; j <= 2; j++) L1(e[0] + e[2] * sg * k * 30 - e[3] * j * 2, e[1] + e[3] * sg * k * 30 + e[2] * j * 2, 1, 0.95, 0.85);
  for (const t of A.taxiways) { const l = len(t.p); for (let d = 0; d < l; d += 45) { const [x, z, ux, uz] = at(t.p, d); for (const e of [-1, 1]) L1(x - uz * e * (t.w / 2 + 1), z + ux * e * (t.w / 2 + 1), 0.1, 0.3, 1.4); } }
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); pg.setAttribute('aC', new THREE.Float32BufferAttribute(lc, 3));
  const lights = new THREE.Points(pg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNight, uPx: { value: 900 } }, vertexShader: 'attribute vec3 aC; varying vec3 vC; uniform float uPx; void main(){ vC = aC; vec4 v = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = clamp(uPx * 1.6 / -v.z, 1.5, 16.0); }', fragmentShader: 'varying vec3 vC; uniform float uNight; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0, a = pow(max(1.0 - d, 0.0), 1.6) * (0.06 + uNight); if (a < 0.01) discard; gl_FragColor = vec4(vC * a * 5.0, a); }' })); g.add(lights);
  engine.onUpdate(() => { lights.material.uniforms.uPx.value = engine.renderer.domElement.height * 1.7; g.visible = Math.hypot(engine.camera.position.x + 11500, engine.camera.position.z - 10200) < 16000; });
  group.add(g); void mats; return { setNight: (n) => (uNight.value = n) };
}
function segD(p, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - dx * k, p[1] - a[1] - dz * k); }
