import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { NOISE } from './glsl.js';

/**
 * THE CAMERA — everything that happens between "triangles" and "photograph".
 *
 *  CityPass   renders the city once with a depth texture, then from that depth derives
 *               · ambient occlusion      contact shadows under eaves, cars, trees
 *               · volumetric sunlight    a march through the sun's real shadow map, so beams are
 *                                        cut by the actual buildings and trees
 *               · height haze            dust in the lower 60 m of air, lit by the sun
 *               · wet reflections        ray-marched mirrors on roads, puddles and the river.
 *                                        Surfaces ask for one by writing alpha < 1.
 *  LensPass   depth of field around whatever you are looking at
 *  GradePass  contrast, split-tone, vignette, grain, and raindrops on the lens
 */
const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DEPTH = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 uInvProj; uniform mat4 uCamWorld;
vec3 viewAt(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 v = uInvProj * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
`;

const HALF = /* glsl */ `
#include <packing>
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
varying vec2 vUv; uniform sampler2D tColor; uniform mat4 uProj; uniform vec3 uSunV;
${DEPTH}
uniform sampler2D tShadow; uniform mat4 uShadow; uniform float uHasShadow; uniform vec2 uRes; uniform float uProjY; uniform vec3 uCam; uniform float uVol; uniform float uFrame;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  float d0 = texture2D(tDepth, vUv).x;
  vec3 P = viewAt(vUv);
  vec2 px = 1.0 / uRes;
  float z = -P.z;
  float ao = 1.0, contact = 1.0; vec3 gi = vec3(0.0);
  if (d0 < 0.99999) {
    vec3 r = viewAt(vUv + vec2(px.x, 0.0)) - P, l = P - viewAt(vUv - vec2(px.x, 0.0));
    vec3 u = viewAt(vUv + vec2(0.0, px.y)) - P, b = P - viewAt(vUv - vec2(0.0, px.y));
    vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
    float R = clamp(z * 0.022, 1.1, 13.0);
    float rs = min(R * uProjY / z, 0.16);
    float a0 = ign(gl_FragCoord.xy) * 6.2831853;
    float occ = 0.0;
    for (int i = 0; i < AO_TAPS; i++) {
      float fi = (float(i) + 0.5) / float(AO_TAPS);
      float a = a0 + fi * 6.2831853 * 3.0;
      vec2 o = vec2(cos(a) * uRes.y / uRes.x, sin(a)) * rs * mix(0.08, 1.0, fi * fi);
      vec3 v = viewAt(vUv + o) - P;
      float dd = dot(v, v), dn = dot(v, N) - 0.012 * z * 0.06;
      float oc = max(0.0, dn / (sqrt(dd) + 1e-3) - 0.08) * smoothstep(1.0, 0.0, dd / (R * R)); occ += oc;
      gi += min(texture2D(tColor, vUv + o).rgb, vec3(3.0)) * oc;                       // light leaving that surface lands here
    }
    gi *= 2.4 / float(AO_TAPS);
    // contact shadows: the last metre between an object and its own shadow, below shadow-map resolution
    if (z < 420.0) { float L = clamp(z * 0.02, 0.35, 3.0), jj = ign(gl_FragCoord.xy + 5.0); vec3 S0 = P + N * z * 0.0012;
      for (int i = 0; i < 9; i++) { float s = (float(i) + jj) / 9.0; vec3 q = S0 + uSunV * L * s * s; vec4 c = uProj * vec4(q, 1.0); vec2 u2 = c.xy / c.w * 0.5 + 0.5; float dz = -viewAt(u2).z; float df = -q.z - dz; if (df > z * 0.0008 && df < L * 0.55) { contact = mix(0.45, 1.0, s * s) ; break; } }
      contact = mix(contact, 1.0, smoothstep(260.0, 420.0, z)); }
    ao = clamp(1.0 - occ * 2.1 / float(AO_TAPS) * 1.35, 0.0, 1.0);
  }
  // sunlight in the air
  float lit = 1.0;
  if (uVol > 0.001 && uHasShadow > 0.5) {
    vec3 W = (uCamWorld * vec4(P, 1.0)).xyz;
    vec3 dir = W - uCam; float len = length(dir); dir /= len;
    float top = 62.0, t0 = 0.0, t1 = min(len, 1600.0);
    if (uCam.y > top) t0 = dir.y < 0.0 ? (top - uCam.y) / dir.y : t1;
    else if (dir.y > 0.0) t1 = min(t1, (top - uCam.y) / dir.y);
    t0 = max(t0, t1 - 520.0);
    if (t1 > t0) {
      float s = 0.0, wsum = 1e-4, st = (t1 - t0) / float(VOL_STEPS), j = ign(gl_FragCoord.xy + 17.0);
      for (int i = 0; i < VOL_STEPS; i++) {
        vec3 p = uCam + dir * (t0 + (float(i) + j) * st);
        vec4 sc = uShadow * vec4(p, 1.0); sc.xyz /= sc.w;
        float w = exp(-max(p.y, 0.0) / 26.0);
        float v = 1.0;
        if (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0) v = step(sc.z - 0.0015, unpackRGBAToDepth(texture2D(tShadow, sc.xy)));
        s += v * w; wsum += w;
      }
      lit = s / wsum;
    }
  }
  o0 = vec4(ao, lit, z, contact); o1 = vec4(gi, 1.0);
}`;

const COMPOSITE = /* glsl */ `
varying vec2 vUv;
${NOISE}
${DEPTH}
uniform sampler2D tColor; uniform sampler2D tHalf; uniform sampler2D tGi; uniform vec2 uHalfRes; uniform mat4 uViewM; uniform mat4 uProj; uniform vec3 uCam;
uniform float uAO; uniform float uVol; uniform vec3 uFog; uniform float uFogD; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSkyUp; uniform vec3 uSkyMid; uniform float uTime; uniform float uRain; uniform float uShaft;
vec3 skyFor(vec3 r){ return mix(uSkyMid, uSkyUp, smoothstep(0.0, 0.7, r.y)) + uSunCol * 0.12 * pow(max(dot(r, uSunDir), 0.0), 24.0); }
void main(){
  vec4 src = texture2D(tColor, vUv);
  float d = texture2D(tDepth, vUv).x;
  vec3 P = viewAt(vUv); float z = -P.z;
  vec3 W = (uCamWorld * vec4(P, 1.0)).xyz;
  vec3 col = src.rgb;
  bool sky = d > 0.99999;
  // depth-aware 4x4 upsample of the half-resolution buffer
  vec2 hp = vUv * uHalfRes - 0.5; float ao = 0.0, lit = 0.0, ws = 0.0, ct = 0.0; vec3 gi = vec3(0.0);
  for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) {
    vec2 q = (floor(hp) + vec2(float(x), float(y)) + 0.5) / uHalfRes;
    vec4 h = texture2D(tHalf, q);
    float w = exp(-abs(h.z - z) / (0.02 * z + 0.15)) + 1e-4;
    ao += h.x * w; lit += h.y * w; ct += h.w * w; gi += texture2D(tGi, q).rgb * w; ws += w;
  }
  ao /= ws; lit /= ws; ct /= ws; gi /= ws;
  vec3 V = normalize(W - uCam);
  float refl = clamp(1.0 - src.a, 0.0, 1.0);
  #ifdef SSR_STEPS
  if (refl > 0.015 && !sky) {
    float rough = refl > 0.7 ? 0.35 : 1.0;   // water is a cleaner mirror than asphalt
    vec2 rip = (vec2(ncN(W.xz * 1.7 + uTime * 0.5), ncN(W.xz * 1.7 + 31.0 - uTime * 0.4)) - 0.5) * 0.05 * (rough < 0.5 ? 1.5 : 0.35);
    float nearK = 1.0 - smoothstep(60.0, 220.0, z);
    if (uRain > 0.01) rip += ncRipple(W.xz * 1.15, uTime) * 0.10 * uRain * nearK;
    vec2 j = ncH2(gl_FragCoord.xy + fract(uTime) * 0.0) - 0.5;
    vec3 N = normalize(vec3(rip.x + j.x * 0.018 * rough, 1.0, rip.y + j.y * 0.07 * rough));
    vec3 R = reflect(V, N); R.y = abs(R.y) + 0.002;
    float st = max(z * 0.006, 0.25), t = st * (0.4 + ncH(gl_FragCoord.xy + 3.0));
    vec3 hit = skyFor(R); float conf = 0.0;
    for (int i = 0; i < SSR_STEPS; i++) {
      vec3 p = W + R * t;
      vec4 c = uProj * (uViewM * vec4(p, 1.0)); vec2 uv = c.xy / c.w * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
      float sz = -viewAt(uv).z, pz = c.w;
      if (pz > sz + st * 0.05 && pz - sz < st * 2.2 + t * 0.06) {
        vec2 e = smoothstep(vec2(0.0), vec2(0.08), uv) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - uv);
        conf = e.x * e.y; hit = mix(hit, min(texture2D(tColor, uv).rgb, vec3(12.0)), conf); break;
      }
      t += st; st *= 1.14;
    }
    float F = 0.1 + 0.9 * pow(1.0 - max(dot(-V, N), 0.0), 4.0);
    col = mix(col, hit, clamp(refl * F * 1.25, 0.0, 0.94));
  }
  #endif
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (!sky) { vec3 alb = src.rgb / (lum + 0.25); float keep = smoothstep(1.2, 4.0, lum);
    col *= mix(1.0, mix(ao, 1.0, keep), uAO) * mix(1.0, ct, 0.75 * (1.0 - keep));
    col += alb * gi * 0.34 * uAO; }
  // haze: thicker near the ground, brighter toward the sun where the light actually reaches
  float len = sky ? 9000.0 : length(W - uCam);
  float hy = 0.0055, dy = V.y * len;
  float avg = abs(dy) > 0.5 ? (exp(-max(uCam.y, 0.0) * hy) - exp(-max(uCam.y + dy, 0.0) * hy)) / (dy * hy) : exp(-uCam.y * hy);
  float f = sky ? 0.0 : 1.0 - exp(-uFogD * (len / (1.0 + max(uCam.y - 250.0, 0.0) / 420.0)) * (0.35 + 1.5 * avg));
  float mu = max(dot(V, uSunDir), 0.0);
  float phase = 0.35 + 1.6 * pow(mu, 6.0);
  vec3 air = uFog * (0.82 + 0.18 * lit) + uSunCol * phase * (lit - 0.55) * uVol * 0.4;
  col = mix(col, max(air, vec3(0.0)), f);
  // near-field beams: visible even where there is little haze
  float beam = (1.0 - exp(-min(len, 700.0) * 0.0022)) * uShaft * phase;
  if (!sky) col += uSunCol * beam * lit * 0.11 - col * beam * (1.0 - lit) * 0.10;
  gl_FragColor = vec4(min(max(col, vec3(0.0)), vec3(14.0)), 1.0);   // one stray highlight must never flood the bloom
}`;

export class CityPass extends Pass {
  constructor(engine, { samples = 4, aoTaps = 14, volSteps = 18, ssrSteps = 34 } = {}) {
    super();
    this.e = engine; this.needsSwap = true;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.half = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    const shared = { tDepth: { value: this.rt.depthTexture }, uInvProj: { value: engine.camera.projectionMatrixInverse }, uCamWorld: { value: engine.camera.matrixWorld }, uCam: { value: engine.camera.position } };
    this.halfMat = new THREE.ShaderMaterial({ defines: { AO_TAPS: aoTaps, VOL_STEPS: volSteps }, glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: HALF, depthTest: false, depthWrite: false,
      uniforms: { ...shared, tShadow: { value: null }, uShadow: { value: new THREE.Matrix4() }, uHasShadow: { value: 0 }, uRes: { value: new THREE.Vector2() }, uProjY: { value: 1 }, uVol: { value: 1 }, uFrame: { value: 0 }, tColor: { value: this.rt.texture }, uProj: { value: engine.camera.projectionMatrix }, uSunV: { value: new THREE.Vector3() } } });
    this.mat = new THREE.ShaderMaterial({ defines: ssrSteps ? { SSR_STEPS: ssrSteps } : {}, vertexShader: VS, fragmentShader: COMPOSITE, depthTest: false, depthWrite: false,
      uniforms: { ...shared, tColor: { value: this.rt.texture }, tHalf: { value: this.half.textures[0] }, tGi: { value: this.half.textures[1] }, uHalfRes: { value: new THREE.Vector2() }, uViewM: { value: engine.camera.matrixWorldInverse }, uProj: { value: engine.camera.projectionMatrix },
        uAO: { value: 1 }, uVol: this.halfMat.uniforms.uVol, uFog: { value: new THREE.Color() }, uFogD: { value: 0 }, uSunDir: { value: engine.sunDir }, uSunCol: { value: new THREE.Color() }, uSkyUp: { value: new THREE.Color() }, uSkyMid: { value: new THREE.Color() }, uTime: { value: 0 }, uRain: { value: 0 }, uShaft: { value: 0.6 } } });
    this.q1 = new FullScreenQuad(this.halfMat); this.q2 = new FullScreenQuad(this.mat);
  }
  get depth() { return this.rt.depthTexture; }
  setSize(w, h) {
    this.rt.setSize(w, h);
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.half.setSize(hw, hh);
    this.halfMat.uniforms.uRes.value.set(hw, hh); this.mat.uniforms.uHalfRes.value.set(hw, hh);
  }
  render(r, writeBuffer) {
    const e = this.e, u = this.halfMat.uniforms;
    r.setRenderTarget(this.rt); r.clear(); r.render(e.scene, e.camera);
    const sh = e.sun.shadow;
    u.uHasShadow.value = sh.map && e.sun.castShadow ? 1 : 0;
    u.tShadow.value = sh.map?.texture || null; u.uShadow.value.copy(sh.matrix);
    u.uProjY.value = 0.5 * e.camera.projectionMatrix.elements[5];
    u.uSunV.value.copy(e.sunDir).transformDirection(e.camera.matrixWorldInverse);
    this.mat.uniforms.uTime.value = e.clock.elapsedTime;
    r.setRenderTarget(this.half); this.q1.render(r);
    r.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.q2.render(r);
  }
  dispose() { this.rt.dispose(); this.half.dispose(); this.halfMat.dispose(); this.mat.dispose(); }
}

export const LensShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 1 }, uFar: { value: 9000 }, uFocus: { value: 300 }, uAmount: { value: 1 }, uReproj: { value: new THREE.Matrix4() }, uShutter: { value: 0 } },
  vertexShader: VS,
  fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform vec2 uRes; uniform float uNear, uFar, uFocus, uAmount, uShutter; uniform mat4 uReproj;
    float lin(vec2 uv){ float z = texture2D(tDepth, uv).x * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
    float coc(float d){ float c = (d - uFocus) / max(d, 1.0); c = c > 0.0 ? max(0.0, c - 0.35) * 0.6 : -max(0.0, -c - 0.34) * 0.7; return clamp(c, -0.8, 0.5) * uAmount * uRes.y * 0.0075; }
    void main(){
      float d0 = lin(vUv), c0 = abs(coc(d0));
      vec4 sum = texture2D(tDiffuse, vUv); float w = 1.0;
      // motion blur: where was this point one frame ago?
      vec4 pv = uReproj * vec4(vec3(vUv, texture2D(tDepth, vUv).x) * 2.0 - 1.0, 1.0); vec2 vel = (vUv - (pv.xy / pv.w * 0.5 + 0.5)) * uShutter; float vl = length(vel * uRes); if (vl > 1.0) { vel *= min(1.0, uRes.y * 0.045 / vl); float jt = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5; for (int i = 0; i < 10; i++) { sum += texture2D(tDiffuse, vUv + vel * ((float(i) + jt) / 9.0 - 0.5)); w += 1.0; } gl_FragColor = sum / w; return; }
      float R = c0;
      if (R > 0.6) for (int i = 1; i <= 28; i++) {
        float fi = float(i), a = fi * 2.399963, r = sqrt(fi / 28.0) * R;
        vec2 uv = vUv + vec2(cos(a), sin(a)) * r / uRes;
        float d = lin(uv), c = abs(coc(d));
        float k = d < d0 - 1.0 ? smoothstep(r * 0.4, r, c) : 1.0;   // sharp foreground never bleeds outward
        vec4 s = texture2D(tDiffuse, uv);
        k *= 1.0 + min(max(s.r, max(s.g, s.b)), 6.0) * 0.5;         // highlights bloom into discs
        sum += s * k; w += k;
      }
      gl_FragColor = sum / w;
    }`,
};

export const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRain: { value: 0 }, uWind: { value: 0.25 }, uFlash: { value: 0 }, uNight: { value: 0 }, uWarm: { value: 0 }, uLens: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: VS,
  fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uTime, uRain, uWind, uFlash, uNight, uWarm, uLens; uniform vec2 uRes;
    ${NOISE}
    // drops that land on the lens, sit, then slide off. Returns a refraction offset.
    vec2 drops(vec2 uv, float t){
      vec2 o = vec2(0.0);
      for (int k = 0; k < 2; k++) {
        float s = k == 0 ? 7.0 : 13.0; vec2 q = uv * vec2(s, s * 0.7); q.y += t * (k == 0 ? 0.02 : 0.0);
        vec2 i = floor(q), f = fract(q) - 0.5; vec2 h = ncH2(i + float(k) * 9.0);
        float life = fract(t * (0.07 + h.x * 0.05) + h.y);
        if (h.x * h.y > 0.34) { vec2 d = f - (h - 0.5) * 0.6; d.y *= 0.8; float r = (0.10 + 0.08 * h.x) * smoothstep(0.0, 0.03, life) * smoothstep(1.0, 0.75, life); float m = smoothstep(r, r * 0.55, length(d)); o += d * m * 1.6 / s * 2.4; }
      }
      return o;
    }
    void main(){
      vec2 uv = vUv; float asp = uRes.x / uRes.y;
      vec2 dr = uLens * uRain > 0.01 ? drops(vec2(uv.x * asp, uv.y), uTime) * uLens * uRain : vec2(0.0);
      vec3 c = texture2D(tDiffuse, clamp(uv - dr, 0.001, 0.999)).rgb;
      c += dot(dr, vec2(0.3, 1.0)) * 0.9 * step(0.0001, dot(dr, dr));
      // rain far beyond the near field: drifting sheets
      if (uRain > 0.01) {
        vec2 p = vec2(uv.x * asp + uv.y * uWind, uv.y);
        float sheet = ncN(vec2(p.x * 9.0 - uTime * 0.7, p.y * 0.9 + uTime * 2.6)) * ncN(vec2(p.x * 150.0, p.y * 3.0 + uTime * 9.0));
        c += vec3(0.62, 0.68, 0.74) * sheet * uRain * 0.17 * smoothstep(0.05, 0.75, uv.y);
      }
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.1 - 0.22 * uRain);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.24);
      c += mix(vec3(-0.008, 0.0, 0.014), vec3(0.016, 0.006, -0.012), smoothstep(0.1, 0.75, l)) * (0.6 + uWarm);
      c += vec3(0.85, 0.9, 1.0) * uFlash * 0.4;
      vec2 v = (vUv - 0.5) * vec2(1.0, 0.86); c *= 1.0 - smoothstep(0.32, 0.95, length(v)) * (0.42 + 0.12 * uNight);
      c += (ncH(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * (0.018 + 0.01 * uNight);
      gl_FragColor = vec4(c, 1.0);
    }`,
};
