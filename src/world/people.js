import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * People. Every body part is an oval tube swept along a line, so shoulders, hips, calves and hems have real
 * outlines. Each vertex knows what it is made of (aM: 0 upper cloth, 1 lower cloth, 2 skin, 3 hair, 4 footwear)
 * and which joint it hangs from (aJ: hinge height, swing), and the walk cycle runs in the vertex shader.
 */
function tube(rings, mat, { seg = 10, hinge = 0, swing = 0, pleat = 0 } = {}) {
  const P = [], I = [], n = rings.length; // ring: [x, y, z, rx, rz]
  rings.forEach(([x, y, z, rx, rz], i) => { for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2, k = 1 + pleat * (1 - i / n) * Math.cos(a * 7) * (Math.sin(a) > -0.2 ? 1 : 0.3); P.push(x + Math.cos(a) * rx * k, y, z + Math.sin(a) * rz * k); } });
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + ((j + 1) % seg); I.push(a, a + seg, b, b, a + seg, b + seg); }
  for (const [i, up] of [[0, false], [n - 1, true]]) { const c = P.length / 3; P.push(rings[i][0], rings[i][1] + (up ? 0.004 : -0.004), rings[i][2]); for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + ((j + 1) % seg); up ? I.push(a, c, b) : I.push(a, b, c); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return mark(g, mat, hinge, swing);
}
function mark(g, mat, hinge = 0, swing = 0) { g = g.index ? g : g; for (const a of Object.keys(g.attributes)) if (!['position', 'normal'].includes(a)) g.deleteAttribute(a); const n = g.attributes.position.count, J = new Float32Array(n * 3); for (let i = 0; i < n; i++) J.set([mat, hinge, swing], i * 3); g.setAttribute('aJ', new THREE.BufferAttribute(J, 3)); return g; }
const ball = (r, s, p, mat) => mark(new THREE.SphereGeometry(r, 12, 9).scale(...s).translate(...p), mat);
const head = () => [tube([[0, 1.4, -0.012, 0.055, 0.056], [0, 1.47, -0.004, 0.05, 0.052], [0, 1.51, 0.006, 0.05, 0.056]], 2), tube([[0, 1.487, 0.034, 0.026, 0.024], [0, 1.505, 0.024, 0.048, 0.058], [0, 1.54, 0.012, 0.066, 0.082], [0, 1.585, 0.006, 0.073, 0.09], [0, 1.625, 0.0, 0.074, 0.092], [0, 1.67, -0.006, 0.064, 0.08], [0, 1.695, -0.01, 0.036, 0.046]], 2, { seg: 12 }), ball(0.012, [0.9, 1.5, 1.1], [0, 1.578, 0.102], 2), ball(0.018, [0.4, 1, 0.7], [0.075, 1.58, 0], 2), ball(0.018, [0.4, 1, 0.7], [-0.075, 1.58, 0], 2)];
const arm = (s, sleeve, mat = 0) => [tube([[s * 0.135, 1.432, -0.012, 0.03, 0.04], [s * 0.165, 1.412, -0.01, 0.052, 0.056], [s * 0.19, 1.385, -0.009, 0.056, 0.06], [s * 0.2, 1.35, -0.008, 0.056, 0.058], [s * 0.222, sleeve, 0, 0.053, 0.055]], mat, { seg: 8, hinge: 1.38, swing: -s * 0.8 }), tube([[s * 0.218, sleeve + 0.02, 0, 0.041, 0.042], [s * 0.232, 1.1, 0.004, 0.036, 0.038], [s * 0.24, 1.0, 0.016, 0.034, 0.034], [s * 0.244, 0.86, 0.036, 0.024, 0.026], [s * 0.244, 0.82, 0.042, 0.024, 0.032], [s * 0.242, 0.74, 0.05, 0.014, 0.022]], 2, { seg: 8, hinge: 1.38, swing: -s * 0.8 })];
const foot = (s) => tube([[s * 0.088, 0.012, 0.045, 0.043, 0.115], [s * 0.088, 0.045, 0.03, 0.04, 0.095], [s * 0.088, 0.085, -0.01, 0.034, 0.045]], 4, { seg: 8, hinge: 0.9, swing: s });

export const PEOPLE = {
  /** shirt and trousers */
  man: () => mergeGeometries([...head(), mark(new THREE.SphereGeometry(0.088, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.92, 1.04, 1.12).rotateX(-0.3).translate(0, 1.615, -0.014), 3), tube([[0, 0.84, 0, 0.17, 0.118], [0, 0.95, 0, 0.162, 0.112], [0, 1.08, 0.004, 0.155, 0.108], [0, 1.22, 0.006, 0.178, 0.116], [0, 1.34, 0, 0.192, 0.108], [0, 1.405, -0.008, 0.15, 0.085], [0, 1.435, -0.012, 0.07, 0.064]], 0, { seg: 14 }), ...arm(1, 1.16), ...arm(-1, 1.16), ...[1, -1].flatMap((s) => [tube([[s * 0.088, 0.055, 0.0, 0.062, 0.068], [s * 0.088, 0.25, -0.008, 0.06, 0.066], [s * 0.088, 0.46, 0.004, 0.064, 0.07], [s * 0.086, 0.68, 0.002, 0.08, 0.088], [s * 0.08, 0.86, 0, 0.09, 0.104]], 1, { seg: 9, hinge: 0.9, swing: s }), foot(s)])]),
  /** a saree: pleats to the ankle, the pallu over the left shoulder and down the back, hair in a bun with flowers */
  saree: () => mergeGeometries([...head(), mark(new THREE.SphereGeometry(0.089, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.92, 1.03, 1.12).rotateX(-0.42).translate(0, 1.612, -0.016), 3), ball(0.05, [1.05, 0.95, 0.8], [0, 1.56, -0.112], 3), mark(new THREE.TorusGeometry(0.045, 0.011, 5, 12).translate(0, 1.562, -0.125), 5), tube([[0, 0.92, 0, 0.158, 0.118], [0, 1.03, 0.004, 0.134, 0.1], [0, 1.1, 0.006, 0.138, 0.102]], 2, { seg: 12 }), tube([[0, 1.08, 0.006, 0.139, 0.104], [0, 1.2, 0.014, 0.156, 0.122], [0, 1.32, 0.002, 0.162, 0.104], [0, 1.395, -0.006, 0.12, 0.078]], 1, { seg: 12 }),
    tube([[0, 0.035, 0.012, 0.205, 0.18], [0, 0.2, 0.008, 0.188, 0.166], [0, 0.45, 0.002, 0.176, 0.15], [0, 0.72, -0.004, 0.182, 0.146], [0, 0.86, -0.002, 0.18, 0.138], [0, 0.98, 0.002, 0.152, 0.116]], 0, { seg: 26, pleat: 0.055 }), tube([[-0.13, 0.92, 0.07, 0.05, 0.075], [-0.05, 1.08, 0.095, 0.075, 0.045], [0.04, 1.22, 0.1, 0.08, 0.048], [0.105, 1.34, 0.07, 0.066, 0.05], [0.12, 1.425, 0, 0.05, 0.062], [0.115, 1.36, -0.09, 0.066, 0.03], [0.09, 1.1, -0.125, 0.082, 0.02], [0.07, 0.72, -0.165, 0.095, 0.016]], 0, { seg: 8 }), ...arm(1, 1.22, 1), ...arm(-1, 1.22, 1), ...[1, -1].map((s) => tube([[s * 0.08, 0.012, 0.09, 0.038, 0.085], [s * 0.08, 0.05, 0.07, 0.034, 0.06]], 4, { seg: 7 }))]),
  /** shirt over a white veshti */
  veshti: () => mergeGeometries([...head(), mark(new THREE.SphereGeometry(0.088, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.92, 1.04, 1.12).rotateX(-0.3).translate(0, 1.615, -0.014), 3), tube([[0, 0.86, 0, 0.172, 0.12], [0, 1.02, 0.008, 0.166, 0.122], [0, 1.2, 0.006, 0.178, 0.118], [0, 1.34, 0, 0.19, 0.108], [0, 1.41, -0.008, 0.14, 0.082], [0, 1.435, -0.012, 0.07, 0.064]], 0, { seg: 14 }), ...arm(1, 1.16), ...arm(-1, 1.16), tube([[0, 0.09, 0.006, 0.186, 0.142], [0, 0.4, 0, 0.176, 0.132], [0, 0.7, 0, 0.178, 0.13], [0, 0.9, 0, 0.168, 0.118]], 6, { seg: 22, pleat: 0.045 }), foot(1), foot(-1)]),
};

const uT = { value: 0 }, uN = { value: 0 };
export const setPeopleNight = (k) => (uN.value = k);
export const tickPeople = (t) => (uT.value = t);
/** walk = 1 for pedestrians, a small value for people standing about */
export function peopleMaterial(walk = 1) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTp = uT; s.uniforms.uNightP = uN; s.uniforms.uWalk = { value: walk };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aJ; attribute float aId; uniform float uTp, uWalk; varying vec3 vL; varying float vM, vH; mat2 rt(float a){ return mat2(cos(a), sin(a), -sin(a), cos(a)); }')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        #ifdef USE_INSTANCING
        vH = fract(sin(floor(float(gl_InstanceID) + aId + 0.5) * 78.233 + 1.7) * 43758.5);
        #endif
        float sw = sin(uTp * 6.4 + vH * 40.0) * aJ.z * 0.46 * uWalk; objectNormal.yz = rt(sw) * objectNormal.yz;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vL = position; vM = aJ.x; if (aJ.z != 0.0) { transformed.y -= aJ.y; transformed.yz = rt(sw) * transformed.yz; transformed.y += aJ.y; if (aJ.y < 1.0) { float back = max(0.0, -sw); transformed.z -= back * 0.35 * smoothstep(0.48, 0.0, position.y); transformed.y += back * 0.16 * smoothstep(0.48, 0.0, position.y); } }
        transformed.y += abs(cos(uTp * 6.4 + vH * 40.0)) * 0.018 * uWalk; transformed.xz *= 0.93 + vH * 0.12; transformed.y *= 0.94 + fract(vH * 7.0) * 0.1;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uNightP; varying vec3 vL; varying float vM, vH; float skinK = 0.0, hairK = 0.0; float h2(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.2))) * 43758.5); } float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + 1.0), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 up = diffuseColor.rgb, lo = vH < 0.4 ? vec3(0.03, 0.045, 0.085) : vH < 0.7 ? vec3(0.028) : vec3(0.16, 0.13, 0.09); vec3 sk = mix(vec3(0.15, 0.062, 0.032), vec3(0.42, 0.215, 0.125), fract(vH * 5.3)); vec3 c = up; float a = atan(vL.z, vL.x);
        if (vM < 0.5) { // cloth: weave, a checked or plain shirt, and a zari border along every hem
          c *= 0.9 + 0.2 * n2(vec2(a * 30.0, vL.y * 90.0)); if (fract(vH * 11.0) > 0.6) c *= 0.82 + 0.18 * step(0.12, fract(a * 6.0)) * step(0.12, fract(vL.y * 22.0)); c = mix(c, vec3(0.62, 0.42, 0.12), step(vL.y, 0.115) * step(0.02, vL.y)); }
        else if (vM < 1.5) c = lo; else if (vM < 2.5) { c = sk; skinK = 1.0; float f = step(0.04, vL.z); vec2 e = vec2(abs(vL.x) - 0.031, vL.y - 1.6); c = mix(c, vec3(0.6), f * step(length(e * vec2(1.0, 1.9)), 0.013)); c = mix(c, vec3(0.012), f * step(length(e), 0.0062)); c = mix(c, vec3(0.03, 0.015, 0.01), f * step(abs(e.y - 0.021 + abs(e.x) * 0.15), 0.0035) * step(abs(e.x), 0.018)); c = mix(c, sk * vec3(0.95, 0.5, 0.45), f * step(length(vec2(vL.x * 0.4, vL.y - 1.532)), 0.0085)); }
        else if (vM < 3.5) { c = vec3(0.012, 0.01, 0.009) * (0.7 + 0.6 * n2(vec2(vL.x * 180.0, vL.z * 14.0))); hairK = 1.0; } else if (vM < 4.5) c = vec3(0.045, 0.03, 0.02); else if (vM < 5.5) c = vec3(0.86, 0.84, 0.76); else { c = vec3(0.8, 0.79, 0.74) * (0.92 + 0.1 * n2(vec2(a * 20.0, vL.y * 5.0))); c = mix(c, vec3(0.5, 0.34, 0.08), step(vL.y, 0.125) * step(0.1, vL.y)); }
        diffuseColor.rgb = c; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = skinK > 0.5 ? 0.52 : hairK > 0.5 ? 0.38 : 0.88;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (vM < 1.5 || vM > 5.5) { float a = atan(vL.z, vL.x), k = clamp(1.0 - fwidth(vL.y) * 40.0, 0.0, 1.0), f = n2(vec2(a * 5.0 + vL.y * 3.0, vL.y * 7.0 + vH * 9.0)); normal = normalize(normal + (vec3(dFdx(f), dFdy(f), 0.0) * 1.2) * k); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.62, 0.3) * uNightP * (0.16 + 0.2 * step(1.2, vL.y));')
      // light that enters skin comes out red a little past the terminator
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      if (skinK > 0.5) { float nl = dot(normal, directionalLights[0].direction); float wrap = max(0.0, (nl + 0.45) / 1.45) - max(0.0, nl); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.34, 0.2) * directionalLights[0].color * wrap * 0.22; }
      #endif`);
  };
  m.customProgramCacheKey = () => 'nc-people'; return m;
}
