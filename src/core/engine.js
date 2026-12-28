import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import gsap from 'gsap';
import { state } from './state.js';
import { CityPass, LensShader, GradeShader } from './postfx.js';

export class Engine {
  constructor(container) {
    this.container = container;
    this.clock = new THREE.Clock();
    this.updaters = new Set();
    this.quality = detectQuality();

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: this.quality === 'low', powerPreference: 'high-performance', logarithmicDepthBuffer: false }));
    this.scale = 1; // adaptive resolution, see tune()
    r.setPixelRatio(this.pixelRatio());
    r.setSize(container.clientWidth, container.clientHeight);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.scene.environmentIntensity = 0.5; // the sky itself is baked into the environment map (world/sky.js)
    this.camera = new THREE.PerspectiveCamera(32, container.clientWidth / container.clientHeight, 2, 30000);
    this.camera.position.set(-520, 820, 1080);

    const c = (this.controls = new MapControls(this.camera, r.domElement));
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.screenSpacePanning = false;
    c.minDistance = 16;
    c.maxDistance = 6500;
    c.minPolarAngle = 0.12;
    c.maxPolarAngle = 1.5;
    c.zoomSpeed = 1.1;
    c.rotateSpeed = 0.55;
    c.target.set(-60, 0, 20);
    c.zoomToCursor = true;
    c.update();

    this.bounds = { xmin: -1030, xmax: 1030, zmin: -830, zmax: 885 };
    c.addEventListener('change', () => this.clampTarget());

    // ---- lights -------------------------------------------------------
    this.hemi = new THREE.HemisphereLight(0xdfe8ff, 0x6b5a48, 0.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    this.sun.castShadow = r.shadowMap.enabled;
    const sm = { high: 4096, medium: 2048, low: 1024 }[this.quality];
    this.sun.shadow.mapSize.set(sm, sm);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.5;
    this.sun.shadow.radius = 1.6;
    this.sunDir = new THREE.Vector3(-0.55, 0.62, 0.42).normalize();
    this.scene.add(this.sun, this.sun.target);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.0);
    this.scene.add(this.ambient);

    // ---- post ----------------------------------------------------------
    this.usePost = this.quality !== 'low';
    if (this.usePost) {
      const hi = this.quality === 'high';
      const size = r.getDrawingBufferSize(new THREE.Vector2());
      this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false }));
      this.city = new CityPass(this, hi ? { samples: 4, aoTaps: 14, volSteps: 18, ssrSteps: 34 } : { samples: 2, aoTaps: 9, volSteps: 10, ssrSteps: 20 });
      this.composer.addPass(this.city);
      this.lens = new ShaderPass(LensShader);
      this.lens.uniforms.tDepth.value = this.city.depth;
      this.composer.addPass(this.lens);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.0, 0.55, 0.88);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass()); // ACES filmic
      this.rainPass = new ShaderPass(GradeShader);
      this.composer.addPass(this.rainPass);
      this.setTiltShift(true);
    }

    this.raycaster = new THREE.Raycaster();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  setTiltShift(on) {
    if (!this.usePost) return;
    this.tiltOn = on;
    this.lens.uniforms.uAmount.value = on ? 1 : 0;
  }

  setBloom(strength, threshold = 0.85, radius = 0.55) {
    if (!this.bloom) return;
    gsap.to(this.bloom, { strength, threshold, radius, duration: state.reduceMotion ? 0 : 2.2, ease: 'sine.inOut' });
  }

  clampTarget() {
    const t = this.controls.target, b = this.bounds;
    const cx = THREE.MathUtils.clamp(t.x, b.xmin + 40, b.xmax - 40);
    const cz = THREE.MathUtils.clamp(t.z, b.zmin + 40, b.zmax - 40);
    if (cx !== t.x || cz !== t.z || t.y !== 0) {
      const dx = cx - t.x, dz = cz - t.z;
      t.set(cx, 0, cz);
      this.camera.position.x += dx; this.camera.position.z += dz;
    }
  }

  /** device pixels we are willing to shade, by quality tier, times the adaptive scale */
  pixelRatio() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    const budget = { high: 2.7e6, medium: 1.5e6, low: 1.1e6 }[this.quality];
    return Math.max(0.6, Math.min(window.devicePixelRatio, Math.sqrt(budget / (w * h))) * this.scale);
  }

  /** hold the frame rate by trading resolution, a step at a time, never oscillating */
  tune() {
    if (this.lockScale || document.hidden) return;
    const now = performance.now();
    this._tn ??= { t: now + 4000, n: 0, cool: 0 };
    const k = this._tn;
    if (now < k.t) { k.n = 0; k.t0 = now; return; }
    k.t0 ??= now; k.n++;
    if (now - k.t0 < 2500) return;
    const fps = (k.n * 1000) / (now - k.t0);
    k.n = 0; k.t0 = now;
    const next = fps < 27 && this.scale > 0.55 ? this.scale - 0.15 : this.scale;
    if (next !== this.scale) { this.scale = next; this.resize(); k.t = now + 1500; }
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
      const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.lens.uniforms.uRes.value.copy(s);
      this.rainPass?.uniforms.uRes.value.copy(s);
    }
  }

  /** Cinematic camera move. `to` = { target:[x,y,z], dist, polar, azimuth } */
  flyTo({ target, dist = 260, polar = 0.95, azimuth = null, duration = 2.2 }) {
    const c = this.controls;
    const tgt = new THREE.Vector3(...target);
    const cur = new THREE.Vector3().subVectors(this.camera.position, c.target);
    const sph = new THREE.Spherical().setFromVector3(cur);
    const az = azimuth ?? sph.theta;
    // take the shorter way round
    let dAz = az - sph.theta;
    dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
    const from = { tx: c.target.x, ty: c.target.y, tz: c.target.z, r: sph.radius, phi: sph.phi, theta: sph.theta };
    const to = { tx: tgt.x, ty: tgt.y, tz: tgt.z, r: dist, phi: polar, theta: sph.theta + dAz };
    if (this._fly) this._fly.kill();
    const far = Math.hypot(tgt.x - c.target.x, tgt.z - c.target.z), d = state.reduceMotion ? 0.001 : Math.max(duration, duration > 0.1 ? Math.min(6, 1.6 + far / 1700) : 0);
    // lift the camera mid-flight for long hops so the move reads as a "glide" over the city
    const hop = Math.hypot(to.tx - from.tx, to.tz - from.tz);
    const lift = Math.min(1.0, hop / 900) * 0.6 * Math.min(1, 1800 / hop);
    const p = { k: 0 };
    return new Promise((resolve) => {
      this._fly = gsap.to(p, {
        k: 1, duration: d, ease: 'power3.inOut',
        onUpdate: () => {
          const k = p.k;
          const tx = from.tx + (to.tx - from.tx) * k, ty = from.ty + (to.ty - from.ty) * k, tz = from.tz + (to.tz - from.tz) * k;
          const bump = Math.sin(Math.PI * k) * lift;
          const r = from.r + (to.r - from.r) * k + bump * hop * 0.5;
          const phi = from.phi + (to.phi - from.phi) * k - bump * 0.25;
          const th = from.theta + (to.theta - from.theta) * k;
          c.target.set(tx, ty, tz);
          const off = new THREE.Vector3().setFromSpherical(new THREE.Spherical(r, phi, th));
          this.camera.position.copy(c.target).add(off);
          this.camera.lookAt(c.target);
        },
        onComplete: () => { this._fly = null; c.update(); resolve(); },
      });
    });
  }

  cameraState() {
    return { target: this.controls.target.toArray(), pos: this.camera.position.toArray() };
  }

  restoreCamera(s, duration = 1.6) {
    const off = new THREE.Vector3().fromArray(s.pos).sub(new THREE.Vector3().fromArray(s.target));
    const sph = new THREE.Spherical().setFromVector3(off);
    return this.flyTo({ target: s.target, dist: sph.radius, polar: sph.phi, azimuth: sph.theta, duration });
  }

  onUpdate(fn) { this.updaters.add(fn); return () => this.updaters.delete(fn); }

  start() {
    const loop = () => {
      this._raf = requestAnimationFrame(loop);
      const dt = Math.min(this.clock.getDelta(), 0.05);
      const t = this.clock.elapsedTime;
      this.controls.update();
      this.updateShadowFrustum();
      for (const fn of this.updaters) fn(dt, t);
      if (this.composer) {
        const lu = this.lens.uniforms;
        lu.uNear.value = this.camera.near; lu.uFar.value = this.camera.far;
        // shutter: 180 degrees, and never on a cut
        const vp = (this._vp ||= new THREE.Matrix4()), cam = this.camera; cam.updateMatrixWorld(); vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        if (this._pvp) { this._ivp ||= new THREE.Matrix4(); lu.uReproj.value.multiplyMatrices(this._pvp, this._ivp.copy(vp).invert()); lu.uShutter.value = state.reduceMotion || dt < 0.002 ? 0 : 0.55; } else this._pvp = new THREE.Matrix4(); this._pvp.copy(vp);
        lu.uFocus.value = this.camera.position.distanceTo(this.controls.target);
        this.rainPass.uniforms.uTime.value = t;
        this.composer.render(dt);
      } else {
        // materials keep reflectivity in alpha for the post pass; with no post pass, close it so the page does not show through
        this.renderer.render(this.scene, this.camera); const gl = this.renderer.getContext(); gl.colorMask(false, false, false, true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.colorMask(true, true, true, true); this.renderer.state.reset();
      }
      this.tune();
    };
    loop();
  }

  updateShadowFrustum() {
    const t = this.controls.target;
    const dist = this.camera.position.distanceTo(t);
    // depth precision: scale the near plane with distance so a 2 km overview doesn't
    // z-fight (the flicker between ground, parks and roads that sit centimetres apart)
    const near = THREE.MathUtils.clamp(dist * 0.02, 0.5, 60);
    if (Math.abs(this.camera.near - near) / near > 0.15) { this.camera.near = near; this.camera.far = 30000; this.camera.updateProjectionMatrix(); }
    // shadow frustum in coarse steps — resizing it every frame makes shadows shimmer
    const half = dist < 90 ? 75 : THREE.MathUtils.clamp(Math.ceil((dist * 0.62) / 150) * 150, 150, 1800);
    const cam = this.sun.shadow.camera;
    if (cam.right !== half) {
      cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
      cam.near = 10; cam.far = 5200;
      cam.updateProjectionMatrix();
    }
    // snap to texel grid to avoid shimmering while panning
    const texel = (half * 2) / this.sun.shadow.mapSize.x;
    const sx = Math.round(t.x / texel) * texel, sz = Math.round(t.z / texel) * texel;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + this.sunDir.x * 2400, this.sunDir.y * 2400, sz + this.sunDir.z * 2400);
  }

  pick(clientX, clientY, objects) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(v, this.camera);
    return this.raycaster.intersectObjects(objects, false)[0] || null;
  }

  groundPoint(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(v, this.camera);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : null;
  }
}

export function detectQuality() {
  const saved = localStorage.getItem('nc.quality');
  if (saved && saved !== 'auto') return saved;
  const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || Math.min(screen.width, screen.height) < 600;
  if (mobile) return 'low';
  const cores = navigator.hardwareConcurrency || 4;
  return cores >= 8 ? 'high' : 'medium';
}
