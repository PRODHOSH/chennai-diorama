import * as THREE from 'three';
import { NOISE } from '../core/glsl.js';
import { LAND_GLSL } from './landcover.js';

/** separable box blur on a byte raster, run twice ≈ gaussian. Columns are summed a row at a time to stay in cache. */
export function smoothOut(src, W, H, r) {
  let a = src, b = new Uint8Array(src.length), c = new Uint8Array(src.length); const n = 2 * r + 1, k = 1 / n, sum = new Int32Array(W);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) { const o = y * W, e = o + W - 1; let s = a[o] * (r + 1); for (let x = 1; x <= r; x++) s += a[o + x]; for (let x = 0; x < W; x++) { b[o + x] = s * k + 0.5; const i = o + x + r + 1, d = o + x - r; s += a[i > e ? e : i] - a[d < o ? o : d]; } }
    for (let x = 0; x < W; x++) sum[x] = b[x] * (r + 1); for (let y = 1; y <= r; y++) { const o = y * W; for (let x = 0; x < W; x++) sum[x] += b[o + x]; }
    for (let y = 0; y < H; y++) { const o = y * W, i = Math.min(H - 1, y + r + 1) * W, d = Math.max(0, y - r) * W; for (let x = 0; x < W; x++) { c[o + x] = sum[x] * k + 0.5; sum[x] += b[i + x] - b[d + x]; } }
    if (pass === 0) { a = c; c = new Uint8Array(src.length); }
  }
  return c;
}

/**
 * WATER. One lighting model for the Cooum, the canals, the temple tanks and the Bay.
 * Inland: travelling ripples, a live wave simulation, algae in the shallows and scum on the banks.
 * SEA:    the spectral ocean displaces the sheet itself; swell steepens, breaks and runs up the sand.
 * The mirror image is ray-marched in the CityPass: alpha tells it how reflective each pixel is.
 */
export function makeWaterMaterial(landUniforms, { sea = false, share = null } = {}) {
  const uniforms = share || { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...landUniforms, tOcean: { value: null }, tRip: { value: null }, uRip: { value: new THREE.Vector3() },
    uTime: { value: 0 }, uRain: { value: 0 }, uDeep: { value: new THREE.Color('#16302c') }, uShallow: { value: new THREE.Color('#55603f') }, uSea: { value: new THREE.Color('#0b4a5c') },
    uSky: { value: new THREE.Color('#c9d8e0') }, uNight: { value: 0 }, uGlow: { value: new THREE.Color('#ffb35c') }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color('#ffffff') } };
  const m = new THREE.ShaderMaterial({
    fog: true, uniforms, defines: sea ? { SEA: 1 } : {},
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      ${NOISE}
      ${LAND_GLSL}
      varying vec3 vW; varying float vLift; uniform float uTime; uniform sampler2D tOcean;
      ${SURF}
      void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vLift = 0.0;
      #ifdef SEA
        vec4 R = region(wp.xz); float d = distance(wp.xz, cameraPosition.xz), deep = smoothstep(0.52, 0.86, R.a);
        vec3 o = textureLod(tOcean, wp.xz / 170.0, clamp(log2(d / 130.0), 0.0, 6.0)).xyz * deep * smoothstep(2600.0, 500.0, d);
        vec2 s = surf(wp.xz, R.a, uTime); vLift = o.y + s.x; wp.xyz += vec3(o.x, 0.0, o.z);
        wp.y = 0.05 + deep * 1.1 + vLift + smoothstep(0.5, 0.56, R.a) * 0.12;
      #endif
      vW = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      ${NOISE}
      ${LAND_GLSL}
      uniform float uTime, uNight, uRain; uniform vec3 uDeep, uShallow, uSky, uGlow, uSunDir, uSunCol, uSea; varying vec3 vW; varying float vLift; uniform sampler2D tOcean, tRip; uniform vec3 uRip;
      ${SURF}
      float hgt(vec2 p){ return ncN(p * 0.32 + vec2(uTime * 0.35, uTime * 0.12)) * 0.6 + ncN(p * 0.95 - vec2(uTime * 0.28, -uTime * 0.4)) * 0.28 + ncN(p * 2.7 + uTime * 0.6) * 0.12; }
      vec2 live(vec2 p){ vec2 u = (p - uRip.xy) * uRip.z; if (uRip.z == 0.0 || u.x < 0.01 || u.y < 0.01 || u.x > 0.99 || u.y > 0.99) return vec2(0.0); float e = 1.0 / 256.0; vec2 ed = smoothstep(vec2(0.0), vec2(0.1), u) * smoothstep(vec2(0.0), vec2(0.1), 1.0 - u); return vec2(texture2D(tRip, u + vec2(e, 0.0)).r - texture2D(tRip, u - vec2(e, 0.0)).r, texture2D(tRip, u + vec2(0.0, e)).r - texture2D(tRip, u - vec2(0.0, e)).r) * ed.x * ed.y; }
      void main(){
        vec2 p = vW.xz; vec3 V = normalize(cameraPosition - vW); float dist = length(cameraPosition - vW); vec2 lv = live(p); vec3 col, N; float f, mirror = 0.95;
        #ifdef SEA
          vec4 R = region(p); float run = (ncN(p * 0.05) - 0.5) * 0.02 + 0.012 * sin(uTime * 0.45 + ncN(p * 0.012) * 9.0);
          if (R.a + run < 0.503 || R.r < 0.3) discard;
          float deep = smoothstep(0.52, 0.86, R.a), e = 1.4; vec2 q = p / 170.0, q2 = mat2(0.83, 0.55, -0.55, 0.83) * p / 47.0; float du = e / 170.0, d2 = e / 47.0;
          float fade = 1.0 - smoothstep(300.0, 5200.0, dist) * 0.82;
          vec2 sl = vec2(texture2D(tOcean, q + vec2(du, 0.0)).g - texture2D(tOcean, q - vec2(du, 0.0)).g, texture2D(tOcean, q + vec2(0.0, du)).g - texture2D(tOcean, q - vec2(0.0, du)).g) / (2.0 * e) * (0.25 + 0.75 * deep);
          vec2 s2 = vec2(texture2D(tOcean, q2 + vec2(d2, 0.0)).g - texture2D(tOcean, q2 - vec2(d2, 0.0)).g, texture2D(tOcean, q2 + vec2(0.0, d2)).g - texture2D(tOcean, q2 - vec2(0.0, d2)).g) * 0.16;
          N = normalize(vec3(-(sl + s2 * mat2(0.83, 0.55, -0.55, 0.83)) * fade - lv * 0.4, 1.0).xzy);
          vec2 sf = surf(p, R.a, uTime); float J = texture2D(tOcean, q).a;
          vec3 sand = vec3(0.40, 0.33, 0.22), teal = vec3(0.10, 0.36, 0.36);
          col = mix(mix(sand, teal, smoothstep(0.503, 0.58, R.a)), uSea * vec3(0.55, 0.62, 0.72), smoothstep(0.55, 0.9, R.a)); col *= 0.72 + 0.35 * ncFbm(p * 0.006);
          // light through the back of a steep wave
          float thin = clamp(vLift * 0.7, 0.0, 1.0) * pow(1.0 - max(V.y, 0.0), 2.0); col += vec3(0.03, 0.22, 0.18) * thin * uSunCol * (0.35 + 0.65 * max(dot(-V, uSunDir), 0.0));
          float lace = smoothstep(0.42, 0.62, ncFbm(p * 0.55 + uTime * 0.08) * 0.65 + (1.0 - smoothstep(0.0, 0.35, ncCrack(p * 0.42 + 0.3 * ncN(p * 0.8 + uTime * 0.2)))) * 0.45);
          float caps = smoothstep(0.62, 0.25, J) * deep * smoothstep(0.35, 0.7, ncFbm(p * 0.3)) * smoothstep(1800.0, 200.0, dist);
          float edge = smoothstep(0.522, 0.503, R.a + run);
          f = clamp(sf.y * mix(lace, 1.0, smoothstep(0.6, 1.0, sf.y)) + caps * 0.7 + edge * lace * 0.9, 0.0, 1.0); mirror = mix(0.55, 0.93, smoothstep(0.503, 0.56, R.a));
        #else
          float e = 0.25, h0 = hgt(p), k = 1.0 - smoothstep(150.0, 1200.0, dist) * 0.8;
          N = normalize(vec3((h0 - hgt(p + vec2(e, 0.0))) * 0.55 * k - lv.x * 0.5, 0.6, (h0 - hgt(p + vec2(0.0, e))) * 0.55 * k - lv.y * 0.5));
          float w = max(land(p).r, region(p).r), shore = 1.0 - smoothstep(0.45, 0.92, w);
          col = mix(uDeep, uShallow, clamp(shore * 0.9 + (h0 - 0.5) * 0.35 + ncFbm(p * 0.03) * 0.25, 0.0, 1.0));
          float lap = 0.5 + 0.5 * sin(uTime * 0.9 + w * 26.0 + ncN(p * 0.2) * 5.0);
          f = smoothstep(0.56, 0.72, ncFbm(p * 1.3 + uTime * 0.07)) * smoothstep(0.62, 0.95, shore) * (0.35 + 0.65 * lap) * 0.55 + smoothstep(0.12, 0.4, length(lv)) * 0.25;
        #endif
        col *= mix(1.0, 0.16, uNight);
        float F = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        #ifdef SEA
        col = mix(col, uSky * 0.72, F * 0.42); mirror *= 0.62;
        #else
        col = mix(col, uSky, F * 0.62 + 0.03);
        #endif
        vec3 Hh = normalize(V + uSunDir); float nh = max(dot(N, Hh), 0.0);
        col += uSunCol * (pow(nh, 420.0) * 4.5 + pow(nh, 60.0) * 0.10);
        col = mix(col, (uSky * 0.55 + uSunCol * 0.10 + 0.22) * mix(1.0, 0.2, uNight), f);
        gl_FragColor = vec4(col, 1.0 - mirror * (1.0 - f));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  if (share) m.uniforms = share;
  return m;
}
/** breakers: x = extra height, y = foam. d is 0.5 at the waterline and rises out to sea */
const SURF = /* glsl */ `
vec2 surf(vec2 p, float d, float t){ float z = clamp((d - 0.5) * 7.0, 0.0, 1.0); float ph = z * 3.2 + t * 0.085 + ncN(p * 0.008) * 0.75; float c = fract(ph); float env = smoothstep(0.02, 0.18, z) * smoothstep(1.0, 0.55, z) * (0.45 + 0.75 * ncN(p * 0.017 + floor(ph) * 7.0));
  float crest = smoothstep(0.72, 0.97, c) * smoothstep(1.0, 0.975, c); float wash = smoothstep(0.12, 0.98, c) * step(c, 0.98); return vec2(crest * 1.25 * env, env * (crest * 1.2 + (1.0 - wash) * 0.0 + smoothstep(0.35, 0.0, c) * 0.85)); }
`;
