import * as THREE from 'three';

/**
 * Procedural PBR surfaces. Colour, relief and gloss all come from the same 3D noise, read at the point's own
 * position, so a pillar and the beam above it share one grain and nothing needs unwrapping. Relief is turned
 * into a normal from screen derivatives and fades out before it can shimmer.
 */
const KIND = {
  // rings stretched along the grain, pores, wear on the edges of the boards
  wood: 'vec3 q = P; if (uGrain < 0.5) q = q.yxz; else if (uGrain > 1.5) q = q.yzx; float g = f3(vec3(q.x * 22.0, q.y * 1.3, q.z * 22.0)), r = sin((length(q.xz * vec2(1.0, 1.7)) * 46.0 + g * 5.0 + n3(q * vec3(3.0, 0.5, 3.0)) * 7.0)); alb *= 0.72 + 0.34 * g + 0.1 * r; float pore = smoothstep(0.66, 0.8, n3(vec3(q.x * 260.0, q.y * 9.0, q.z * 260.0))); alb *= 1.0 - 0.35 * pore; h = g * 0.0022 - pore * 0.0008; rgh += 0.18 * (g - 0.5) + pore * 0.2;',
  // limewash over plaster: trowel marks, damp from the ground, hairline cracks
  plaster: 'float g = f3(P * 2.3), d = f3(P * 13.0), damp = smoothstep(0.9, 0.0, P.y + g * 0.7 - 0.2); float cr = abs(n3(P * 1.7 + d * 0.5) - 0.5); cr = 1.0 - smoothstep(0.0, 0.006, cr); alb *= 0.86 + 0.2 * g + 0.07 * d; alb = mix(alb, alb * vec3(0.62, 0.6, 0.55), damp * 0.55); alb *= 1.0 - 0.28 * cr * step(0.55, g); h = d * 0.003 + n3(P * 60.0) * 0.0006 - cr * 0.001; rgh += 0.05 * d;',
  // speckle of quartz and mica, chisel marks
  stone: 'float g = f3(P * 3.1), s = n3(P * 190.0), t = n3(P * 85.0 + 9.0), c = f3(P * 24.0); alb *= 0.74 + 0.36 * g; alb = mix(alb, vec3(0.1), smoothstep(0.7, 0.85, s) * 0.5); alb = mix(alb, vec3(0.62, 0.6, 0.56), smoothstep(0.74, 0.9, t) * 0.45); h = c * 0.0035 + s * 0.0004; rgh -= 0.25 * smoothstep(0.78, 0.9, t);',
  // fired clay: lime bloom, soot, throwing rings
  clay: 'float g = f3(P * 5.0), d = f3(P * 38.0); alb *= 0.7 + 0.5 * g; alb = mix(alb, vec3(0.5, 0.4, 0.33), smoothstep(0.58, 0.8, f3(P * 9.0 + 4.0)) * 0.4); alb = mix(alb, vec3(0.05, 0.05, 0.035), smoothstep(0.6, 0.78, f3(P * 2.2 + 8.0)) * 0.45); h = d * 0.0018 + sin(P.y * 420.0) * 0.00012; rgh += 0.08 * d;',
  // a yard washed with cow dung: broom arcs, trodden patches, straw
  earth: 'float g = f3(P * 0.9), d = f3(P * 9.0), a = atan(P.z, P.x) * 9.0 + length(P.xz) * 14.0; float br = n3(vec3(P.x * 6.0 + sin(P.z * 1.3) * 5.0, 0.0, P.z * 60.0 + sin(P.x * 0.9) * 30.0)); vec2 st = P.xz * 7.0; vec2 id = floor(st), f = fract(st) - 0.5; float an = hh(vec3(id, 1.0)) * 6.28; f = mat2(cos(an), -sin(an), sin(an), cos(an)) * f; float straw = step(abs(f.y), 0.018) * step(abs(f.x), 0.36) * step(0.93, hh(vec3(id, 3.0))); alb *= 0.62 + 0.55 * g + 0.22 * d; alb *= 0.9 + 0.14 * br; alb = mix(alb, alb * 1.5, straw * 0.6); float peb = smoothstep(0.72, 0.8, n3(P * 34.0)); alb = mix(alb, vec3(0.32, 0.28, 0.23), peb * 0.5); h = d * 0.009 + br * 0.0022 + peb * 0.003 + straw * 0.002; rgh += 0.05 * d;',
  // paddy straw, laid down the slope
  thatch: 'float g = n3(vec3(P.x * 90.0, P.y * 6.0, P.z * 7.0)), b = f3(P * 2.0), l = fract(P.z * 1.6 + n3(P * vec3(20.0, 1.0, 1.0)) * 0.3); alb *= 0.4 + 0.75 * g; alb *= 0.75 + 0.45 * b; alb *= 0.55 + 0.45 * smoothstep(0.0, 0.25, l); h = g * 0.012 + l * 0.02; ',
  // rubbed brass: bright where it is handled, brown where it is not
  metal: 'float g = f3(P * 14.0), s = n3(vec3(P.x * 30.0, P.y * 500.0, P.z * 30.0)); alb *= mix(vec3(0.62, 0.5, 0.36), vec3(1.05), smoothstep(0.3, 0.6, g)); rgh += 0.24 * (0.55 - g) + 0.06 * s; h = s * 0.00004;',
  // cement polished with red oxide: cloudy, hard, faintly crazed
  oxide: 'float g = f3(P * 1.9), d = f3(P * 11.0); alb *= 0.74 + 0.4 * g + 0.12 * d; float cr = 1.0 - smoothstep(0.0, 0.008, abs(n3(P * 2.6 + d * 0.3) - 0.5)); alb *= 1.0 - 0.25 * cr * step(0.5, d); rgh += 0.2 * (g - 0.5) + 0.1 * cr; h = d * 0.0004 - cr * 0.0002;',
  // veins, and light coming through from behind
  leaf: 'float g = f3(P * 6.0), d = n3(P * 48.0); alb *= 0.72 + 0.5 * g; alb = mix(alb, alb * vec3(1.35, 1.2, 0.6), smoothstep(0.55, 0.8, d) * 0.4); h = d * 0.0008; thin = 1.0;',
  // a woven cloth: warp and weft
  cloth: 'float w = sin(P.x * 1500.0) * sin((P.z + P.y) * 1500.0), g = f3(P * 6.0); alb *= 0.88 + 0.2 * g; h = w * 0.0001 + g * 0.004; ',
};
export function surface(mat, kind, { grain = 1, depth = 1 } = {}) {
  mat.userData.surface = kind; const uG = (mat.userData.uGrain = { value: grain });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uGrain = uG;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSp;').replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 sp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nsp = instanceMatrix * sp;\n#endif\nvSp = (modelMatrix * sp).xyz; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vSp; uniform float uGrain; float srfH = 0.0, srfR = 0.0, thin = 0.0;
      float hh(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hh(i), hh(i + vec3(1, 0, 0)), f.x), mix(hh(i + vec3(0, 1, 0)), hh(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hh(i + vec3(0, 0, 1)), hh(i + vec3(1, 0, 1)), f.x), mix(hh(i + vec3(0, 1, 1)), hh(i + 1.0), f.x), f.y), f.z); }
      float f3(vec3 p){ return n3(p) * 0.52 + n3(p * 2.1 + 7.0) * 0.28 + n3(p * 4.3 + 3.0) * 0.2; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n{ vec3 P = vSp + 20.0 * vec3(0.0), alb = diffuseColor.rgb; float h = 0.0, rgh = 0.0; ${KIND[kind]} diffuseColor.rgb = alb; srfH = h * ${depth.toFixed(2)}; srfR = rgh; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + srfR, 0.04, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 X = dFdx(-vViewPosition), Y = dFdy(-vViewPosition); float px = max(length(X), length(Y)); vec3 R1 = cross(Y, normal), R2 = cross(normal, X); float dt = dot(X, R1); vec3 gr = sign(dt) * (dFdx(srfH) * R1 + dFdy(srfH) * R2) * clamp(1.0 - px * 45.0, 0.0, 1.0); normal = normalize(abs(dt) * normal - clamp(gr, -abs(dt) * 1.2, abs(dt) * 1.2)); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      reflectedLight.directDiffuse += thin * diffuseColor.rgb * vec3(1.15, 1.25, 0.5) * directionalLights[0].color * max(0.0, dot(-normal, directionalLights[0].direction)) * 0.24;
      #endif`);
  };
  mat.customProgramCacheKey = () => 'srf-' + kind + depth; return mat;
}
/** wood grain runs along the longest side of whatever it is made into */
export function setGrain(mesh) {
  const m = mesh.material; if (m?.userData?.surface !== 'wood') return; mesh.geometry.computeBoundingBox(); const b = mesh.geometry.boundingBox.getSize(new THREE.Vector3()).applyQuaternion(mesh.getWorldQuaternion(new THREE.Quaternion())), a = [b.x, b.y, b.z].map(Math.abs), k = a.indexOf(Math.max(...a));
  if (m.userData.used === undefined) { m.userData.used = k; m.userData.uGrain.value = k; } else if (m.userData.used !== k) { const c = surface(new THREE.MeshStandardMaterial({ color: m.color, roughness: m.roughness }), 'wood', { grain: k }); c.userData.used = k; mesh.material = c; }
}
