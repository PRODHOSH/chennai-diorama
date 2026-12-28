import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * THE BAY OF BENGAL — a real spectral ocean.
 * A Phillips spectrum for a steady onshore breeze is animated in frequency space and brought back
 * with an inverse FFT thirty times a second (Tessendorf, 2001). The result is one tileable texture:
 * xyz displacement plus the folding of the surface, which is where whitecaps form.
 */
export class Ocean {
  constructor(engine) {
    const N = (this.N = engine.quality === 'low' ? 64 : 128), n2 = N * N; this.L = 170;
    this.h0r = new Float32Array(n2); this.h0i = new Float32Array(n2); this.w = new Float32Array(n2); this.kx = new Float32Array(n2); this.kz = new Float32Array(n2); this.k = new Float32Array(n2);
    let s = 1234567; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296), gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.28318 * rnd());
    const V = 9.5, G = 9.81, Lw = (V * V) / G, wd = [-0.94, 0.34];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const q = j * N + i, kx = ((i < N / 2 ? i : i - N) * 2 * Math.PI) / this.L, kz = ((j < N / 2 ? j : j - N) * 2 * Math.PI) / this.L, k = Math.hypot(kx, kz);
      this.kx[q] = kx; this.kz[q] = kz; this.k[q] = k; this.w[q] = Math.sqrt(G * k); if (k < 1e-5) continue;
      const c = (kx * wd[0] + kz * wd[1]) / k, P = (Math.exp(-1 / (k * k * Lw * Lw)) / k ** 4) * c * c * (c < 0 ? 0.12 : 1) * Math.exp(-k * k * 0.16), a = Math.sqrt(P / 2) * 0.034;
      this.h0r[q] = gauss() * a; this.h0i[q] = gauss() * a;
    }
    this.neg = new Uint32Array(n2); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.neg[j * N + i] = ((N - j) % N) * N + ((N - i) % N);
    this.a = [new Float32Array(n2), new Float32Array(n2)]; this.b = [new Float32Array(n2), new Float32Array(n2)];
    const bits = Math.log2(N); this.rev = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r; });
    this.cos = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N)); this.sin = Float32Array.from({ length: N / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N));
    this.data = new Uint16Array(n2 * 4);
    const t = (this.tex = new THREE.DataTexture(this.data, N, N, THREE.RGBAFormat, THREE.HalfFloatType)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
    // scale the spectrum to a set sea state: 0.26 m rms, a metre from trough to crest
    this.step(0); { let v = 0; for (const h of this.a[0]) v += h * h; const f = 0.26 / Math.sqrt(v / n2); for (let i = 0; i < n2; i++) { this.h0r[i] *= f; this.h0i[i] *= f; } } this.step(0); let acc = 0; engine.onUpdate((dt, time) => { acc += dt; if (!this.active || acc < (engine.quality === 'low' ? 0.066 : 0.03)) return; acc = 0; this.step(time); });
    this.active = true;
  }
  line(re, im, o, st) { // in-place radix-2 inverse transform of one row or column
    const { N, rev, cos, sin } = this;
    for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { const p = o + i * st, q = o + j * st; let t = re[p]; re[p] = re[q]; re[q] = t; t = im[p]; im[p] = im[q]; im[q] = t; } }
    for (let len = 2; len <= N; len <<= 1) { const h = len >> 1, s = N / len; for (let i = 0; i < N; i += len) for (let k = 0; k < h; k++) { const c = cos[k * s], d = sin[k * s], p = o + (i + k) * st, q = p + h * st, xr = re[q] * c - im[q] * d, xi = re[q] * d + im[q] * c; re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi; } }
  }
  step(t) {
    const { N, a, b, h0r, h0i, w, neg, kx, kz, k, data, L } = this, n2 = N * N;
    for (let q = 0; q < n2; q++) {
      const c = Math.cos(w[q] * t), s = Math.sin(w[q] * t), m = neg[q], hr = h0r[q] * c - h0i[q] * s + h0r[m] * c - h0i[m] * s, hi = h0r[q] * s + h0i[q] * c - h0r[m] * s - h0i[m] * c, ik = k[q] > 1e-5 ? 1 / k[q] : 0, x = kx[q] * ik, z = kz[q] * ik;
      a[0][q] = hr - hr * x; a[1][q] = hi - hi * x; // height + i·(i k/|k|)·h packs height and x-displacement in one transform
      b[0][q] = hi * z; b[1][q] = -hr * z;
    }
    for (const [re, im] of [a, b]) { for (let j = 0; j < N; j++) this.line(re, im, j * N, 1); for (let i = 0; i < N; i++) this.line(re, im, i, N); }
    const H = THREE.DataUtils.toHalfFloat, e = N / (2 * L), M = N - 1;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const q = j * N + i, r = j * N + ((i + 1) & M), l = j * N + ((i - 1) & M), u = ((j + 1) & M) * N + i, d = ((j - 1) & M) * N + i, lam = 1.15;
      const J = (1 + lam * (a[1][r] - a[1][l]) * e) * (1 + lam * (b[0][u] - b[0][d]) * e) - lam * lam * (a[1][u] - a[1][d]) * e * (b[0][r] - b[0][l]) * e;
      data[q * 4] = H(a[1][q] * lam); data[q * 4 + 1] = H(a[0][q]); data[q * 4 + 2] = H(b[0][q] * lam); data[q * 4 + 3] = H(J);
    }
    this.tex.needsUpdate = true;
  }
}

/** a radial sheet that follows the camera: fine underfoot, coarse at the horizon */
export function seaSheet(low) {
  const S = low ? 90 : 210, K = low ? 90 : 180, g = (24000 / 1.6) ** (1 / (K - 1)), pos = [0, 0, 0], idx = []; for (let i = 0, r = 1.6; i < K; i++, r = r * g) for (let s = 0; s < S; s++) { const a = ((s + (i % 2) * 0.5) / S) * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); }
  for (let s = 0; s < S; s++) idx.push(0, 1 + ((s + 1) % S), 1 + s); for (let i = 0; i < K - 1; i++) for (let s = 0; s < S; s++) { const a = 1 + i * S + s, b = 1 + i * S + ((s + 1) % S), c = a + S, d = b + S; if (i % 2) idx.push(a, b, d, a, d, c); else idx.push(a, b, c, b, d, c); }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setIndex(idx); return G;
}

/**
 * A live water surface: the wave equation solved on a 256 x 256 grid that travels with you.
 * The pointer pushes it, rain pits it, and every river, tank and shore reads the result.
 */
export class Ripples {
  constructor(engine) {
    this.e = engine; const n = 256, o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
    this.rt = [new THREE.WebGLRenderTarget(n, n, o), new THREE.WebGLRenderTarget(n, n, o)];
    this.size = 90; this.c = new THREE.Vector2(1e6, 0); this.uniforms = { tRip: { value: this.rt[0].texture }, uRip: { value: new THREE.Vector3(0, 0, 0) } };
    this.u = { tP: { value: null }, uShift: { value: new THREE.Vector2() }, uPx: { value: 1 / n }, uDrop: { value: new THREE.Vector4(0, 0, 0, 0.02) }, uRain: { value: 0 }, uT: { value: 0 } };
    this.q = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.u, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: /* glsl */ `
      varying vec2 v; uniform sampler2D tP; uniform vec2 uShift; uniform float uPx, uRain, uT; uniform vec4 uDrop; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float g(vec2 p){ return p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0 ? 0.0 : texture2D(tP, p).r; }
      void main(){ vec2 p = v + uShift; vec2 s = p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0 ? vec2(0.0) : texture2D(tP, p).rg;
        float av = (g(p + vec2(uPx, 0.0)) + g(p - vec2(uPx, 0.0)) + g(p + vec2(0.0, uPx)) + g(p - vec2(0.0, uPx))) * 0.25;
        float n = (av * 2.0 - s.g) * 0.984; n += uDrop.z * smoothstep(uDrop.w, 0.0, distance(v, uDrop.xy));
        vec2 c = floor(v * 40.0); if (h(c + floor(uT * 60.0) * 0.37) > 1.0 - 0.012 * uRain) n -= 0.35 * smoothstep(0.3, 0.0, distance(fract(v * 40.0), vec2(0.5)));
        gl_FragColor = vec4(clamp(n, -2.0, 2.0), s.r, 0.0, 1.0); }` }));
    this.push = 0; const el = engine.renderer.domElement; el.addEventListener('pointermove', (ev) => { if (engine.camera.position.distanceTo(engine.controls.target) > 420) return; const p = engine.groundPoint(ev.clientX, ev.clientY); if (p) { this.at = p; this.push = ev.buttons ? 0.9 : 0.5; } });
    engine.onUpdate((dt, t) => this.step(t));
  }
  step(t) {
    const e = this.e, r = e.renderer, d = e.camera.position.distanceTo(e.controls.target); this.uniforms.uRip.value.z = 0; if (d > 480) return;
    const S = (this.size = 110), px = S / 256, cx = Math.round(e.controls.target.x / px) * px, cz = Math.round(e.controls.target.z / px) * px, u = this.u;
    u.uShift.value.set((cx - this.c.x) / S, (cz - this.c.y) / S); this.c.set(cx, cz); u.uT.value = t;
    const old = r.getRenderTarget(); for (let k = 0; k < 2; k++) { if (this.at && this.push > 0.01 && k === 0) { u.uDrop.value.set((this.at.x - cx) / S + 0.5, (this.at.z - cz) / S + 0.5, this.push * 0.5, 0.012); this.push = 0; } else u.uDrop.value.z = 0; u.tP.value = this.rt[0].texture; r.setRenderTarget(this.rt[1]); this.q.render(r); this.rt.reverse(); u.uShift.value.set(0, 0); }
    r.setRenderTarget(old); this.uniforms.tRip.value = this.rt[0].texture; this.uniforms.uRip.value.set(cx - S / 2, cz - S / 2, 1 / S);
  }
}
