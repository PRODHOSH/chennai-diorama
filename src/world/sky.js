import * as THREE from 'three';
import { NOISE } from '../core/glsl.js';

/**
 * THE SKY — one shader for the dome you see and for the light it gives.
 * Scattering gradient, a sun with a Mie glow, sun-lit procedural clouds, stars and a moon.
 * The same function is baked into the environment map whenever the light changes, so every
 * window, puddle and car roof reflects the weather that is actually overhead.
 */
const FRAG = /* glsl */ `
uniform vec3 top, mid, bot, sunDir, sunCol; uniform float stars, time, cover, dark, flash, sunGain; uniform vec3 flashDir;
varying vec3 vD;
${NOISE}
#ifdef MARCH
precision highp sampler3D; uniform sampler3D tVol;
float dens(vec3 p, float lo){ float hh = clamp((p.y - 1.15) / 0.95, 0.0, 1.0); vec3 q = p * 0.115 + vec3(time * 0.0009, 0.0, time * 0.0004); float b = texture(tVol, q).r, dt = texture(tVol, q * 4.3 + 0.37).g; float shape = smoothstep(0.0, 0.18, hh) * smoothstep(1.0, 0.35, hh); return clamp((b - lo - (1.0 - shape) * 0.32) * 4.2 - dt * 0.85, 0.0, 1.0); }
vec4 march(vec3 d, float mu){
  float t0 = 1.15 / d.y, t1 = min(2.1 / d.y, t0 + 6.0), st = (t1 - t0) / float(MARCH), j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); vec3 acc = vec3(0.0); float T = 1.0, lo = mix(0.60, 0.30, cover);
  float phase = 0.55 + 1.5 * pow(mu, 8.0) + 0.35 * pow(mu, 2.0); vec3 amb = mix(mid, top, 0.4);
  for (int i = 0; i < MARCH; i++) { if (T < 0.03) break; vec3 p = d * (t0 + (float(i) + j) * st); float r = dens(p, lo); if (r < 0.01) continue;
    float s = 0.0; for (int k = 1; k <= 3; k++) s += dens(p + sunDir * float(k) * 0.13, lo); float beer = exp(-s * 1.5), powder = 1.0 - exp(-r * 5.0), hh = clamp((p.y - 1.15) / 0.95, 0.0, 1.0);
    vec3 L = sunCol * sunGain * beer * phase * mix(0.55, 1.0, powder) * 0.85 + amb * (0.38 + 0.5 * hh); L = mix(L, amb * (0.16 + 0.42 * hh), dark); L += vec3(0.75, 0.82, 1.0) * flash * 2.6 * exp(-distance(d, flashDir) * 2.2);
    float a = 1.0 - exp(-r * st * 7.5); acc += L * a * T; T *= 1.0 - a; }
  return vec4(acc, 1.0 - T);
}
#endif
float cloudD(vec2 p){ float d = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { d += a * ncN(p); p = mat2(1.7, 1.1, -1.1, 1.7) * p + 3.1; a *= 0.5; } return d; }
void main(){
  vec3 d = normalize(vD); float y = d.y; float mu = max(dot(d, sunDir), 0.0);
  float h = max(y, 0.0);
  vec3 c = mix(mid, top, 1.0 - exp(-h * 3.4));
  c += sunCol * (0.30 * pow(mu, 5.0) * exp(-h * 4.0) + 0.10 * pow(mu, 32.0)) * sunGain;
  c = mix(c, mix(mid, bot, 0.6), smoothstep(0.0, -0.12, y));
  float cl = 0.0;
  #ifdef MARCH
  if (y > 0.02) { vec4 m = march(d, mu); float hz = smoothstep(0.02, 0.16, y); cl = m.a * hz; c = mix(c, m.rgb / max(m.a, 1e-3), cl); }
  #else
  if (y > 0.012) {
    vec2 p = d.xz / (y + 0.16) * 1.25 + vec2(time * 0.0035, time * 0.0012);
    float n = cloudD(p + 0.35 * ncN(p * 1.7));
    float lo = mix(0.66, 0.12, cover);
    cl = smoothstep(lo, lo + mix(0.2, 0.34, cover), n) * smoothstep(0.012, 0.10, y);
    float toward = cloudD(p + normalize(sunDir.xz + 1e-4) * 0.16 + 0.35 * ncN(p * 1.7));
    float light = clamp(0.62 + (n - toward) * 3.2 - (n - lo) * 0.55, 0.0, 1.0);
    vec3 litC = mid * 0.55 + sunCol * sunGain * (0.42 + 0.5 * pow(mu, 6.0));
    vec3 shC = mix(mid, top, 0.35) * 0.72;
    vec3 cc = mix(shC, litC, light);
    cc = mix(cc, mix(top, mid, 0.35) * mix(0.35, 1.05, n), dark);
    cc += vec3(0.75, 0.82, 1.0) * flash * 2.6 * exp(-distance(d, flashDir) * 2.2) * (0.4 + n);
    c = mix(c, cc, cl * mix(0.86, 0.985, cover));
  }
  #endif
  #ifndef BAKE
  float open = 1.0 - cl;
  c += sunCol * sunGain * open * (smoothstep(0.99990, 0.99996, mu) * 22.0 + pow(mu, 900.0) * 1.6) * step(stars, 0.6);
  if (stars > 0.01 && y > 0.03) {
    vec2 g = vec2(atan(d.z, d.x) * 90.0, y * 150.0); vec2 id = floor(g); vec2 r = ncH2(id);
    float s = step(0.965, r.x) * smoothstep(0.16, 0.0, length(fract(g) - 0.5 - (r - 0.5) * 0.5));
    c += vec3(0.85, 0.9, 1.0) * s * (0.5 + 0.5 * sin(time * (1.0 + r.y * 2.0) + r.y * 40.0)) * stars * open * smoothstep(0.03, 0.3, y) * 1.3;
    float m = smoothstep(0.99978, 0.99984, mu);           // the moon stands where the night light comes from
    c += vec3(1.0, 0.97, 0.9) * (m * (1.7 - 0.6 * ncN(d.xy * 260.0)) + pow(mu, 700.0) * 0.35) * open * step(0.6, stars);
  }
  #endif
  gl_FragColor = vec4(max(c, 0.0), 1.0);
  #ifndef BAKE
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #endif
}`;

export class Sky {
  constructor(engine) {
    this.e = engine;
    const v3 = () => ({ value: new THREE.Color() });
    this.u = { top: v3(), mid: v3(), bot: v3(), sunCol: v3(), sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunGain: { value: 1 }, stars: { value: 0 }, time: { value: 0 }, cover: { value: 0.3 }, dark: { value: 0 }, flash: { value: 0 }, flashDir: { value: new THREE.Vector3(0, 0.3, -1) } };
    const steps = { high: 30, medium: 18, low: 0 }[engine.quality]; if (steps) this.u.tVol = { value: noiseVolume() };
    const geo = new THREE.SphereGeometry(5000, 48, 24);
    const mk = (bake) => new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.u, defines: bake ? { BAKE: 1 } : steps ? { MARCH: steps } : {}, fragmentShader: FRAG,
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(${bake ? 'viewMatrix' : 'modelViewMatrix'}) * position, 1.0); gl_Position = p; ${bake ? '' : 'gl_Position.z = p.w * 0.999999;'} }`,
    });
    this.mesh = new THREE.Mesh(geo, mk(false));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 50; // after all opaque geometry: only visible sky is shaded
    this.pm = new THREE.PMREMGenerator(engine.renderer);
    this.bakeScene = new THREE.Scene();
    const bk = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), mk(true)); bk.frustumCulled = false;
    this.bakeScene.add(bk);
    this.dirty = true; this.last = -1;
    engine.onUpdate((dt, t) => {
      this.u.time.value = t;
      if (this.dirty && t - this.last > 0.22) { this.bake(); this.last = t; }
    });
  }
  bake() {
    this.dirty = false;
    const rt = this.pm.fromScene(this.bakeScene, 0.02, 1, 100);
    this.e.scene.environment = rt.texture;
    this.rt?.dispose(); this.rt = rt;
  }
}

/** 48³ tiling noise: r billowy cloud shapes, g the wisps that erode them */
function noiseVolume() {
  const n = 48, d = new Uint8Array(n * n * n * 2), H = (x, y, z, s) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 19.3) * 43758.5453; return v - Math.floor(v); }, grid = (f, s) => { const g = new Float32Array(f * f * f); for (let i = 0; i < g.length; i++) g[i] = H(i % f, Math.floor(i / f) % f, Math.floor(i / f / f), s); return g; };
  const oct = [4, 8, 16, 24].map((f, i) => [f, grid(f, i + 1)]), at = ([f, g], x, y, z) => { x *= f; y *= f; z *= f; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w); const G = (a, b, c) => g[((c % f) * f + (b % f)) * f + (a % f)], L = (a, b, t) => a + (b - a) * t; return L(L(L(G(i, j, k), G(i + 1, j, k), u), L(G(i, j + 1, k), G(i + 1, j + 1, k), u), v), L(L(G(i, j, k + 1), G(i + 1, j, k + 1), u), L(G(i, j + 1, k + 1), G(i + 1, j + 1, k + 1), u), v), w); };
  for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const p = [x / n, y / n, z / n], a = at(oct[0], ...p), b = at(oct[1], ...p), c = at(oct[2], ...p), e = at(oct[3], ...p); d[o++] = 255 * (a * 0.55 + b * 0.28 + c * 0.17); d[o++] = 255 * (c * 0.6 + e * 0.4); }
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RGFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
