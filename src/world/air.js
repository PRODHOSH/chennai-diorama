import * as THREE from 'three';
import { NOISE } from '../core/glsl.js';

/** Everything that hangs, falls or flies in the air. All motion runs on the GPU. */

function seeds(n, k = 4) { const a = new Float32Array(n * k); for (let i = 0; i < a.length; i++) a[i] = Math.random(); return new THREE.InstancedBufferAttribute(a, k); }
function quads(n) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aS', seeds(n)); g.instanceCount = n;
  return g;
}
const add = (scene, geo, mat, order = 8) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = order; m.visible = false; scene.add(m); return m; };

export class Rain {
  constructor(engine) {
    const q = engine.quality, N = { high: 14000, medium: 8000, low: 2600 }[q], S = { high: 3600, medium: 1800, low: 500 }[q];
    this.u = { uTime: { value: 0 }, uRain: { value: 0 }, uWind: { value: 0.14 }, uCol: { value: new THREE.Color('#c4d0da') }, uC: { value: new THREE.Vector3() }, uT: { value: new THREE.Vector3() }, uPx: { value: 0.001 }, uSpread: { value: 60 } };
    const common = { transparent: true, depthWrite: false, fog: false, uniforms: this.u };
    // streaks: a 44 x 32 x 44 m block of falling water that travels with the camera
    this.streaks = add(engine.scene, quads(N), new THREE.ShaderMaterial({ ...common,
      vertexShader: /* glsl */ `attribute vec4 aS; uniform float uTime, uRain, uWind, uPx; uniform vec3 uC; varying float vA; varying vec2 vQ;
        void main(){
          vec3 B = vec3(44.0, 32.0, 44.0);
          vec3 vel = vec3(uWind * 9.0 + sin(uTime * 0.7) * uWind * 1.6, -(8.2 + aS.w * 2.4), uWind * 3.0);
          vec3 p = mod(aS.xyz * B + vel * uTime - uC + B * 0.5, B) - B * 0.5 + uC;
          vec3 dir = normalize(vel), toCam = p - cameraPosition; float d = length(toCam);
          vec3 side = normalize(cross(dir, toCam));
          float w = max(0.0035 + 0.003 * aS.w, d * uPx * 1.15);
          float len = 0.32 + 0.42 * aS.w;
          vec3 wp = p + side * position.x * w - dir * position.y * len;
          vQ = vec2(position.x * 2.0, position.y);
          vA = step(aS.x * 0.999, uRain) * smoothstep(0.9, 2.6, d) * smoothstep(22.0, 13.0, d) * (0.10 + 0.22 * aS.w) * min(1.0, 0.0065 / w + 0.35);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: /* glsl */ `uniform vec3 uCol; varying float vA; varying vec2 vQ; void main(){ float a = vA * (1.0 - vQ.x * vQ.x) * smoothstep(0.0, 0.25, vQ.y) * smoothstep(1.0, 0.55, vQ.y); if (a < 0.004) discard; gl_FragColor = vec4(uCol * 1.25, a);
        #include <colorspace_fragment>
      }` }));
    // splashes: little crowns that jump where a drop lands, re-rolled every cycle
    this.splash = add(engine.scene, quads(S), new THREE.ShaderMaterial({ ...common,
      vertexShader: /* glsl */ `attribute vec4 aS; uniform float uTime, uRain, uSpread, uPx; uniform vec3 uT; varying float vP; varying vec2 vQ; varying float vA; ${NOISE}
        void main(){
          float ph = uTime * (2.2 + aS.w) + aS.z * 10.0; float k = floor(ph); vP = fract(ph);
          vec2 r = ncH2(vec2(aS.x * 91.0 + k * 1.7, aS.y * 77.0 + k * 0.9));
          vec3 p = vec3(uT.x + (r.x - 0.5) * 2.0 * uSpread, 0.24, uT.z + (r.y - 0.5) * 2.0 * uSpread);
          vec3 toCam = cameraPosition - p; float d = length(toCam);
          vec3 side = normalize(vec3(toCam.z, 0.0, -toCam.x));
          float s = (0.16 + 0.16 * aS.w) * (0.5 + 0.8 * vP) * max(1.0, d / 70.0);
          vec3 wp = p + side * position.x * s * 1.7 + vec3(0.0, position.y * s, 0.0);
          vQ = position.xy; vA = step(aS.x, uRain) * smoothstep(260.0, 90.0, d);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: /* glsl */ `uniform vec3 uCol; varying float vP; varying vec2 vQ; varying float vA; void main(){
          float x = abs(vQ.x) * 2.0, arc = vP * (1.0 - 0.75 * vP) * 2.2;
          float crown = smoothstep(0.17, 0.02, abs(vQ.y - arc * x * (1.7 - x))) * step(x, 0.95);
          float bead = smoothstep(0.13, 0.03, length(vec2(vQ.x * 1.5, vQ.y - arc * 0.95)));
          float a = (crown * 0.55 + bead) * (1.0 - vP) * vA * 0.5; if (a < 0.01) discard; gl_FragColor = vec4(uCol * 1.2, a);
          #include <colorspace_fragment>
        }` }));
    engine.onUpdate((dt, t) => {
      if (this.u.uRain.value < 0.005) return;
      const c = engine.camera, tg = engine.controls.target, u = this.u;
      u.uTime.value = t;
      c.getWorldDirection(u.uC.value).multiplyScalar(15).add(c.position);
      u.uT.value.copy(tg);
      u.uPx.value = (2 * Math.tan(THREE.MathUtils.degToRad(c.fov / 2))) / engine.renderer.domElement.height;
      const d = c.position.distanceTo(tg);
      this.splash.visible = d < 330; u.uSpread.value = THREE.MathUtils.clamp(d * 0.55, 18, 110);
      u.uCol.value.copy(engine.scene.fog.color).multiplyScalar(1.35).addScalar(0.1);
    });
  }
  set(k, wind) { this.u.uRain.value = k; this.u.uWind.value = wind; this.streaks.visible = k > 0.005; if (k <= 0.005) this.splash.visible = false; }
}

/** dust in the sunbeams, crows over the roofs, incense from the temple and smoke from tea stalls */
export class Air {
  constructor(engine, { smoke = [] } = {}) {
    this.e = engine;
    const low = engine.quality === 'low';
    this.u = { uTime: { value: 0 }, uC: { value: new THREE.Vector3() }, uAmt: { value: 0 }, uCol: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uPx: { value: 0.001 } };
    this.dust = add(engine.scene, quads(low ? 300 : 1500), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.u,
      vertexShader: /* glsl */ `attribute vec4 aS; uniform float uTime, uAmt, uPx; uniform vec3 uC, uSun; varying vec2 vQ; varying float vA;
        void main(){ vec3 B = vec3(60.0, 30.0, 60.0);
          vec3 p = aS.xyz * B + vec3(uTime * 0.5 + sin(uTime * 0.4 + aS.w * 30.0) * 0.8, sin(uTime * 0.3 + aS.x * 40.0) * 0.7, uTime * 0.2);
          p = mod(p - uC + B * 0.5, B) - B * 0.5 + uC; vec4 v = viewMatrix * vec4(p, 1.0); float d = -v.z;
          float s = max(0.018 + 0.03 * aS.w * aS.w, d * uPx * 1.4); v.xy += (position.xy - vec2(0.0, 0.5)) * s; vQ = position.xy - vec2(0.0, 0.5);
          float mu = max(dot(normalize(p - cameraPosition), uSun), 0.0);
          vA = uAmt * (0.12 + 1.6 * pow(mu, 4.0)) * smoothstep(1.0, 4.0, d) * smoothstep(34.0, 18.0, d) * (0.4 + 0.6 * sin(uTime * 1.3 + aS.w * 50.0)); gl_Position = projectionMatrix * v; }`,
      fragmentShader: `uniform vec3 uCol; varying vec2 vQ; varying float vA; void main(){ float a = vA * smoothstep(0.5, 0.1, length(vQ)); if (a < 0.004) discard; gl_FragColor = vec4(uCol * a, a); }` }), 7);

    // incense and stove smoke: soft puffs that rise, widen and lean with the wind
    const per = low ? 7 : 16, pts = smoke.slice(0, low ? 6 : 24);
    if (pts.length) {
      const g = quads(per * pts.length), o = new Float32Array(per * pts.length * 4);
      pts.forEach((p, i) => { for (let k = 0; k < per; k++) o.set([p[0], p[1], p[2], p[3] ?? 1], (i * per + k) * 4); });
      g.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 4));
      this.su = { uTime: this.u.uTime, uLit: { value: new THREE.Color('#cfc8bf') } };
      this.smoke = add(engine.scene, g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.su,
        vertexShader: /* glsl */ `attribute vec4 aS, aO; uniform float uTime; varying vec2 vQ; varying float vA; varying float vR;
          void main(){ float life = fract(uTime * (0.07 + 0.03 * aS.w) + aS.x); float s = (0.35 + life * 2.6) * aO.w; vR = aS.y * 6.28 + life * 1.5;
            vec3 p = aO.xyz + vec3(life * life * 3.4 + sin(life * 7.0 + aS.z * 6.0) * 0.35, life * 6.5, life * 1.1) * aO.w; vec4 v = viewMatrix * vec4(p, 1.0);
            v.xy += (position.xy - vec2(0.0, 0.5)) * s; vQ = position.xy - vec2(0.0, 0.5); vA = smoothstep(0.0, 0.12, life) * (1.0 - life) * smoothstep(420.0, 120.0, -v.z); gl_Position = projectionMatrix * v; }`,
        fragmentShader: /* glsl */ `uniform vec3 uLit; varying vec2 vQ; varying float vA; varying float vR; ${NOISE}
          void main(){ float r = length(vQ); vec2 q = mat2(cos(vR), -sin(vR), sin(vR), cos(vR)) * vQ; float n = ncFbm(q * 5.0 + vR); float a = vA * smoothstep(0.5, 0.05, r) * smoothstep(0.25, 0.75, n) * 0.4; if (a < 0.004) discard; gl_FragColor = vec4(uLit, a); }` }), 6);
      this.smoke.visible = true;
    }

    // crows: a few loose flocks, wings beating in the vertex shader
    const n = low ? 24 : 90;
    const bg = new THREE.InstancedBufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.45, -0.09, 0, -0.1, 0.09, 0, -0.1, -0.09, 0, -0.1, 0, 0, -0.5, 0.09, 0, -0.1, 0, 0, 0.18, 0, 0, -0.16, -0.75, 0, -0.12, 0, 0, 0.18, 0.75, 0, -0.12, 0, 0, -0.16], 3));
    bg.setAttribute('aS', seeds(n)); bg.instanceCount = n;
    this.bu = { uTime: this.u.uTime, uT: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color('#15161a') } };
    this.birds = add(engine.scene, bg, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: this.bu,
      vertexShader: /* glsl */ `attribute vec4 aS; uniform float uTime; uniform vec3 uT;
        void main(){ float f = floor(aS.x * 4.0); vec2 c = vec2(sin(f * 2.4 + 0.7), cos(f * 3.1)) * (120.0 + f * 90.0);
          float R = 45.0 + f * 28.0 + aS.y * 26.0, w = 7.5 / R * (mod(f, 2.0) < 0.5 ? 1.0 : -1.0), a = uTime * w + aS.z * 2.2 + f;
          vec3 p = vec3(c.x + cos(a) * R, 34.0 + f * 9.0 + aS.w * 14.0 + sin(uTime * 0.6 + aS.z * 9.0) * 2.0, c.y + sin(a) * R);
          vec3 fw = normalize(vec3(-sin(a), 0.0, cos(a)) * sign(w)), rt = vec3(fw.z, 0.0, -fw.x);
          float glide = smoothstep(0.2, 0.7, sin(uTime * 0.5 + aS.y * 20.0));
          vec3 q = position; q.y += abs(q.x) * (sin(uTime * 13.0 + aS.w * 20.0) * 0.8 * (1.0 - glide) + 0.18); q *= 1.15;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + rt * q.x + vec3(0.0, q.y, 0.0) + fw * q.z, 1.0); }`,
      fragmentShader: `uniform vec3 uCol; void main(){ gl_FragColor = vec4(uCol, 1.0);\n#include <colorspace_fragment>\n}` }), 3);
    engine.onUpdate((dt, t) => {
      const c = engine.camera; this.u.uTime.value = t;
      c.getWorldDirection(this.u.uC.value).multiplyScalar(16).add(c.position); this.u.uSun.value.copy(engine.sunDir);
      this.u.uPx.value = (2 * Math.tan(THREE.MathUtils.degToRad(c.fov / 2))) / engine.renderer.domElement.height;
    });
  }
  set(p) {
    const wet = p.wet || 0;
    this.u.uAmt.value = p.shaft * (1 - p.night * 0.7) * (1 - wet); this.dust.visible = this.u.uAmt.value > 0.12;
    this.u.uCol.value.copy(p.sun).multiplyScalar(0.8);
    this.birds.visible = p.night < 0.7 && wet < 0.5;
    this.bu.uCol.value.copy(p.fog).multiplyScalar(0.1);
    if (this.su) this.su.uLit.value.copy(p.fog).lerp(p.sun, 0.25).multiplyScalar(1.1 - 0.72 * p.night);
  }
}
