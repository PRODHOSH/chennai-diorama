/** Shared GLSL noise. One copy, so every surface in the city weathers from the same field. */
export const NOISE = /* glsl */ `
#ifndef NC_NOISE
#define NC_NOISE
float ncH(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 ncH2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float ncN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(ncH(i), ncH(i+vec2(1,0)), f.x), mix(ncH(i+vec2(0,1)), ncH(i+vec2(1,1)), f.x), f.y); }
float ncFbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * ncN(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return v; }
// distance to the nearest cell border: cracks, dried mud, paving joints
float ncCrack(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 8.0, b = 8.0; for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) { vec2 g = vec2(float(x),float(y)); float d = length(g + ncH2(i+g) - f); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return b - a; }
// expanding rings where raindrops land; returns a height gradient
vec2 ncRipple(vec2 p, float t){ vec2 g = vec2(0.0); for (int k = 0; k < 2; k++) { vec2 q = p * (k == 0 ? 1.0 : 1.7) + float(k) * 5.3; vec2 i = floor(q), f = fract(q) - 0.5; vec2 h = ncH2(i + float(k) * 17.0); float ph = fract(t * (0.8 + h.x * 0.5) + h.y); vec2 d = f - (h - 0.5) * 0.5; float r = length(d); float w = sin((r - ph * 0.45) * 60.0) * smoothstep(0.07, 0.0, abs(r - ph * 0.45)) * (1.0 - ph); g += d / max(r, 1e-3) * w; } return g; }
#endif
`;

/**
 * Give a stock MeshStandardMaterial world-space grime, fine relief and a wet response.
 * `WET` is one shared uniform, driven by the weather.
 */
export const WET = { value: 0 };
export function weathered(mat, { amount = 0.22, scale = 1, relief = 0.35, key = '' } = {}) {
  if (mat.userData.weathered) return mat;
  mat.userData.weathered = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uWet = WET;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vNcW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 ncw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          ncw = instanceMatrix * ncw;
        #endif
        vNcW = (modelMatrix * ncw).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vNcW; uniform float uWet;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 ncAx = abs(normalize(cross(dFdx(vNcW), dFdy(vNcW))));
        vec2 ncP = (ncAx.y > 0.6 ? vNcW.xz : ncAx.x > ncAx.z ? vNcW.zy : vNcW.xy) * ${scale.toFixed(2)};
        float ncG = ncFbm(ncP * 0.35) * 0.6 + (ncAx.y > 0.6 ? ncN(ncP * 1.3) : ncN(vec2(ncP.x * 2.6, ncP.y * 0.22))) * 0.4;
        float ncF = ncN(ncP * 7.0);
        float ncNear = 1.0 - smoothstep(0.02, 0.14, length(fwidth(ncP)));
        diffuseColor.rgb *= 1.0 - ${amount.toFixed(3)} * smoothstep(0.35, 0.85, ncG) - ${(amount * 0.35).toFixed(3)} * ncF * ncNear;
        diffuseColor.rgb *= 1.0 - uWet * 0.3;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (ncG - 0.5) * 0.18, 0.06, 1.0) * (1.0 - uWet * (ncAx.y > 0.6 ? 0.62 : 0.3));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float e = 0.07; float b0 = ncN(ncP * 7.0), bx = ncN((ncP + vec2(e, 0.0)) * 7.0), by = ncN((ncP + vec2(0.0, e)) * 7.0);
          vec3 up = ncAx.y > 0.6 ? vec3(0,0,1) : vec3(0,1,0); vec3 rt = ncAx.x > ncAx.z && ncAx.y <= 0.6 ? vec3(0,0,1) : vec3(1,0,0);
          normal = normalize(normal - mat3(viewMatrix) * (rt * (bx - b0) + up * (by - b0)) * ${relief.toFixed(2)} * ncNear); }`);
  };
  const pk = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => `w${amount}-${scale}-${relief}-${key}-${pk ? pk.call(mat) : ''}`;
  return mat;
}
