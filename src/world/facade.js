import * as THREE from 'three';
import { NOISE, WET } from '../core/glsl.js';
import { TEX } from '../core/textures.js';

/**
 * FACADES — one shader dresses all hundred thousand buildings.
 *
 * Walls arrive with uv in whole bays (u) and storeys (v). Each building picks a photographed bay
 * for its floors and shopfronts for its street level, tinted so no two neighbours match. Window
 * panes are real openings: by day they mirror the sky, by night an interior-mapped room with its
 * own back wall, side walls and lamp sits behind each lit one.
 */
export const FACADE_UNIFORMS = {
  uNight: { value: 0 }, uLit: { value: 0.3 }, uWarm: { value: new THREE.Color('#ffc477') }, uHover: { value: -1 }, uSelect: { value: -1 }, uTime: { value: 0 }, uFestive: { value: 0 },
};

const HEAD = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tFac, tRoom, tGround; uniform float uNight, uLit, uHover, uSelect, uTime, uFestive, uWet; uniform vec3 uWarm;
varying vec4 vInfo; varying vec2 vB; varying float vFloors; varying vec3 vWP, vWN;
${NOISE}
vec3 ncGlow = vec3(0.0); float ncGlass = 0.0; float ncRefl = 0.0; vec2 ncG = vec2(0.0); float ncPud = 0.0;
// glazed area of each photographed bay: x0, y0, x1, y1
vec4 pane(int c){
  if (c == 1) return vec4(0.13, 0.05, 0.86, 0.84); if (c == 3) return vec4(0.13, 0.05, 0.82, 0.86);
  if (c == 5) return vec4(0.28, 0.32, 0.69, 0.75); if (c == 6) return vec4(0.17, 0.42, 0.89, 0.73); if (c == 7) return vec4(0.31, 0.31, 0.69, 0.79);
  if (c == 8) return vec4(0.31, 0.23, 0.68, 0.70); if (c == 9) return vec4(0.14, 0.32, 0.55, 0.74); if (c == 10) return vec4(0.18, 0.34, 0.79, 0.70);
  if (c == 11) return vec4(0.30, 0.32, 0.69, 0.70); if (c == 12) return vec4(0.02, 0.02, 0.98, 0.98); if (c == 13) return vec4(0.01, 0.43, 0.99, 0.76);
  if (c == 14) return vec4(0.15, 0.27, 0.88, 0.74); if (c == 15) return vec4(0.05, 0.05, 0.97, 0.80);
  return vec4(0.0);
}
vec3 room(vec2 q, float id, vec3 vdir, float layer){
  // ray into a box one bay wide and 1.1 bays deep
  vec3 d = normalize(vec3(vdir.x, vdir.y, -max(vdir.z, 0.08))); vec3 o = vec3(q * 2.0 - 1.0, 1.0);
  vec3 t = (sign(d) - o) / (d + 1e-5); t.z = (-1.3 - o.z) / d.z; float m = min(t.x, min(t.y, t.z)); vec3 h = o + d * m;
  vec3 wall = mix(vec3(0.62, 0.50, 0.36), vec3(0.50, 0.58, 0.60), step(0.6, id));
  vec3 c = m == t.z ? texture(tRoom, vec3(h.xy * 0.5 + 0.5, layer)).rgb * 1.5 : m == t.y ? (h.y > 0.0 ? wall * 0.8 : wall * 0.32) : wall * 0.55;
  return c * (0.65 + 0.35 * (h.z + 1.3) * 0.5);
}`;

const COLOR = /* glsl */ `#include <color_fragment>
{
  float id = vInfo.x, seed = vInfo.z, cls = vInfo.w; bool wall = vInfo.y > 0.5;
  float r1 = ncH(vec2(seed * 517.0, 3.1)), r2 = ncH(vec2(seed * 211.0, 8.7)), r3 = ncH(vec2(seed * 83.0, 1.9));
  float grime = ncFbm(vec2(vWP.x + vWP.z, vWP.y * 0.35) * 0.35 + seed * 40.0);
  vec3 lum3 = vec3(0.2126, 0.7152, 0.0722);
  if (wall && cls < 2.5) {
    vec2 b = vB; float fl = floor(b.y), bay = floor(b.x); vec2 f = fract(b); vec2 dx = dFdx(b), dy = dFdy(b);
    float rb = ncH(vec2(bay + seed * 91.0, fl + seed * 13.0));
    int c; vec3 tint = diffuseColor.rgb; float tintK = 0.0;
    if (cls > 1.5) { c = 4; tintK = 1.0; }
    else if (cls > 0.5) { c = r1 < 0.26 ? 13 : r1 < 0.42 ? 14 : r1 < 0.50 ? 15 : r1 < 0.54 ? 12 : r1 < 0.72 ? 9 : r1 < 0.88 ? 8 : 11; tintK = (c == 9 || c == 11 || c == 13) ? 0.8 : 0.25; }
    else { c = r1 < 0.30 ? 9 : r1 < 0.50 ? 11 : r1 < 0.66 ? 4 : r1 < 0.74 ? 5 : r1 < 0.80 ? 6 : r1 < 0.87 ? 7 : r1 < 0.95 ? 8 : 10; tintK = (c == 9 || c == 11 || c == 4) ? 0.95 : 0.2; }
    bool shop = fl < 0.5 && cls < 1.5 && r2 < 0.62;
    if (shop) { c = rb < 0.30 ? 0 : rb < 0.52 ? 1 : rb < 0.78 ? 2 : 3; tintK = 0.0; }
    if (!shop && r3 > 0.5) { f.x = 1.0 - f.x; dx.x = -dx.x; dy.x = -dy.x; }
    vec3 a = textureGrad(tFac, vec3(f, float(c)), dx, dy).rgb;
    vec4 p = pane(c); vec2 aa = max(fwidth(b), vec2(0.002));
    vec2 in2 = smoothstep(p.xy - aa, p.xy + aa, f) * (1.0 - smoothstep(p.zw - aa, p.zw + aa, f)); float inP = in2.x * in2.y * step(0.01, p.z);
    if (c == 6) inP *= 1.0 - step(0.43, f.x) * step(f.x, 0.63);
    // paint: keep the photograph's stains, change its colour
    vec3 paint = a * tint * 1.55; float wallMask = 1.0 - inP; 
    a = mix(a, mix(paint, vec3(dot(a, lum3)) * tint * 1.6, 0.35), tintK * wallMask);
    a *= mix(vec3(1.0), vec3(0.72, 0.68, 0.62), smoothstep(0.42, 0.78, grime) * 0.75);
    a *= 0.62 + 0.38 * smoothstep(0.0, 1.4, vWP.y);                                        // splash zone at the pavement
    a *= 0.84 + 0.16 * smoothstep(0.0, 0.10, f.y) * smoothstep(1.0, 0.94, f.y);            // slab lines
    float far = smoothstep(0.25, 0.9, max(aa.x, aa.y));
    float glassy = shop ? 0.0 : smoothstep(0.34, 0.12, dot(a, lum3)) * inP; if (c == 12) { glassy = inP; a = mix(a, vec3(0.10, 0.19, 0.25), 0.75); }
    ncGlass = glassy * (1.0 - far * 0.6);
    // rooms
    vec3 N = normalize(vWN), T = normalize(vec3(N.z, 0.0, -N.x)), V = normalize(vWP - cameraPosition);
    vec3 vd = vec3(dot(V, T), V.y, -dot(V, N)); if (r3 > 0.5 && !shop) vd.x = -vd.x;
    vec2 q = clamp((f - p.xy) / max(p.zw - p.xy, 0.01), 0.0, 1.0);
    float on = shop ? step(0.3, ncH(vec2(rb * 9.0, seed))) : step(1.0 - uLit - uFestive * 0.14, ncH(vec2(bay * 1.7 + seed * 33.0, fl * 3.1 + seed)));
    float layer = shop ? (c == 3 ? 2.0 : floor(rb * 40.0) - floor(rb * 10.0) * 4.0) : (cls > 0.5 && cls < 1.5 ? 6.0 : 4.0 + floor(ncH(vec2(rb, 7.0)) * 3.99));
    if (uNight > 0.01 && inP > 0.01 && on > 0.5) {
      vec3 rm = far > 0.95 ? vec3(0.34, 0.24, 0.13) : mix(room(q, rb, vd, layer), vec3(0.34, 0.24, 0.13), far);
      float mask = shop ? 1.0 : mix(0.35, 1.0, smoothstep(0.02, 0.12, dot(a, lum3) + 0.06));
      ncGlow += rm * inP * mask * uNight * (shop ? 2.6 : 1.7) * (0.6 + 0.8 * rb);
      a *= 1.0 - inP * 0.7 * uNight;
    }
    if (shop && uNight > 0.01) ncGlow += a * smoothstep(0.75, 1.0, f.y) * 0.25 * uNight * on;
    // relief from the photograph's own shading
    float near = 1.0 - smoothstep(0.004, 0.02, max(aa.x, aa.y));
    if (near > 0.0) { float e = 0.0045, l0 = dot(a, lum3); ncG = vec2(dot(textureGrad(tFac, vec3(f + vec2(e, 0.0), float(c)), dx, dy).rgb, lum3), dot(textureGrad(tFac, vec3(f + vec2(0.0, e), float(c)), dx, dy).rgb, lum3)) - dot(textureGrad(tFac, vec3(f, float(c)), dx, dy).rgb, lum3); if (r3 > 0.5 && !shop) ncG.x = -ncG.x; ncG *= near * 2.2 * (1.0 - ncGlass); }
    diffuseColor.rgb = a;
  } else if (!wall && cls < 2.5) {
    // terraces: monsoon-stained concrete, some with red tile or white cool-roof paint
    vec3 g = texture(tGround, vec3(vWP.xz * 0.11 + seed * 7.0, 1.0)).rgb, g2 = texture(tGround, vec3(vWP.zx * 0.037 + seed, 1.0)).rgb;
    vec3 t = r1 < 0.16 ? vec3(0.62, 0.27, 0.17) : r1 < 0.40 ? vec3(1.25, 1.24, 1.18) : r1 < 0.5 ? vec3(0.62, 0.80, 0.74) : vec3(0.92, 0.88, 0.80);
    diffuseColor.rgb = mix(g, vec3(dot(g, lum3)), 0.4) * (0.55 + 1.5 * dot(g2, lum3)) * t * 1.5;
    ncPud = smoothstep(0.52, 0.60, ncFbm(vWP.xz * 0.16 + seed * 9.0)) * uWet; ncRefl = uWet * mix(0.14, 0.85, ncPud);
  }
  float hov = 1.0 - step(0.5, abs(id - uHover)), sel = 1.0 - step(0.5, abs(id - uSelect));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.15 + vec3(0.02, 0.07, 0.08), hov * 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.72, 0.74), sel * 0.42);
  diffuseColor.rgb *= 1.0 - uWet * 0.26; ncGlow += sel * vec3(0.02, 0.16, 0.17);
}`;

export function facadeMaterial({ instanced = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: !instanced, roughness: 0.9, metalness: 0 });
  mat.userData.uniforms = FACADE_UNIFORMS;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, FACADE_UNIFORMS, { tFac: { value: TEX.facades }, tRoom: { value: TEX.rooms }, tGround: { value: TEX.ground }, uWet: WET });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      varying vec4 vInfo; varying vec2 vB; varying float vFloors; varying vec3 vWP, vWN;
      ${instanced ? 'attribute vec4 aI;' : 'attribute vec4 aInfo;'}`)
      .replace('#include <project_vertex>', instanced ? /* glsl */ `#include <project_vertex>
        { mat4 im = modelMatrix * instanceMatrix; vWP = (im * vec4(transformed, 1.0)).xyz; vec3 sc = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz));
          vWN = normalize(mat3(im) * (normal / (sc * sc)));
          float w = abs(normal.x) > 0.5 ? sc.z : sc.x; vFloors = max(1.0, floor(sc.y / 3.3 + 0.5));
          vB = vec2(uv.x * max(1.0, floor(w / 3.3 + 0.5)), uv.y * vFloors); vInfo = vec4(-9.0, abs(normal.y) < 0.5 ? 1.0 : 0.0, aI.x, aI.y); }` : /* glsl */ `#include <project_vertex>
        vInfo = aInfo; vB = uv; vFloors = 3.0; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(0.92 - uWet * 0.4, 0.09, ncPud), 0.07, ncGlass);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = ncGlass * 0.35;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (vInfo.y > 0.5) { vec3 T = normalize(vec3(vWN.z, 0.0, -vWN.x)); normal = normalize(normal - mat3(viewMatrix) * (T * ncG.x + vec3(0.0, 1.0, 0.0) * ncG.y) * 2.6); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += ncGlow;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = 1.0 - ncRefl;\n#endif');
  };
  mat.customProgramCacheKey = () => 'nc-facade-' + instanced;
  return mat;
}
