import * as THREE from 'three';
import gsap from 'gsap';
import { Rain } from './air.js';

/**
 * WEATHER — a monsoon you can stand in.
 *
 *  SKY      the clouds live in the sky shader (sky.js); coverage and darkness close in here, and
 *           lightning lights them from inside.
 *  RAIN     thousands of GPU streaks in a volume of air around the camera, each falling at 9 m/s
 *           and stretched by the shutter, with splash crowns where they land (air.js).
 *           Distant rain arrives as drifting sheets, and a few drops sit on the lens (postfx.js).
 *  STREETS  asphalt darkens, puddles gather in the low noise of the ground, and everything wet
 *           mirrors the city through ray-marched reflections rippled by the drops.
 *  Thunderstorms strike real tall structures: the gopuram, Central's clock tower, the tallest
 *  buildings, with the thunder delayed by distance.
 */

/** branching lightning bolt from the cloud base to a strike point */
function boltGeometry(from, to) {
  const pts = [from.clone()];
  const segs = 18;
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const p = from.clone().lerp(to, t);
    const j = (1 - Math.abs(t - 0.5) * 1.4) * 38;
    p.x += (Math.random() - 0.5) * j; p.z += (Math.random() - 0.5) * j;
    pts.push(p);
  }
  pts.push(to.clone());
  const geos = [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), 80, 0.9, 5, false)];
  for (let b = 0; b < 2 + Math.floor(Math.random() * 2); b++) {
    const start = pts[3 + Math.floor(Math.random() * 8)].clone();
    const bp = [start];
    let cur = start.clone();
    const dir = new THREE.Vector3((Math.random() - 0.5) * 2, -1.2, (Math.random() - 0.5) * 2).normalize();
    for (let k = 0; k < 6; k++) { cur = cur.clone().addScaledVector(dir, 18 + Math.random() * 12); cur.x += (Math.random() - 0.5) * 14; cur.z += (Math.random() - 0.5) * 14; bp.push(cur); }
    geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bp), 30, 0.45, 4, false));
  }
  return geos;
}

export class Weather {
  constructor(engine, { strikeTargets = [], sky = null } = {}) {
    this.e = engine;
    this.strikeTargets = strikeTargets;
    this.sky = sky;
    this.pass = engine.rainPass || null;
    this.rain = new Rain(engine);
    this.bolts = new THREE.Group(); engine.scene.add(this.bolts);
    this.kind = 'clear';
    this.state = { rain: 0, wind: 0.12 };
    this.boltLight = new THREE.PointLight('#cdd8ff', 0, 900, 1.1);
    engine.scene.add(this.boltLight);
  }

  set(kind, dur = 2.4) {
    this.kind = kind;
    const target = { clear: { rain: 0, wind: 0.12 }, haze: { rain: 0, wind: 0.08 }, rain: { rain: 0.75, wind: 0.14 }, storm: { rain: 1.0, wind: 0.34 } }[kind] || { rain: 0, wind: 0.12 };
    gsap.to(this.state, { ...target, duration: dur, ease: 'sine.inOut', overwrite: true, onUpdate: () => this.apply(), onComplete: () => this.apply() });
  }
  apply() {
    const s = this.state;
    this.rain.set(s.rain, s.wind);
    if (this.pass) { this.pass.uniforms.uRain.value = s.rain; this.pass.uniforms.uWind.value = s.wind; this.pass.uniforms.uLens.value = 1; }
    if (this.e.city) this.e.city.mat.uniforms.uRain.value = s.rain;
  }

  /** one strike: bolt + cloud glow + screen flash. Returns metres to the strike for thunder delay */
  strike() {
    const tg = this.e.controls.target;
    const cands = this.strikeTargets.filter((p) => Math.hypot(p.x - tg.x, p.z - tg.z) < 1400);
    const to = cands.length && Math.random() < 0.6 ? cands[Math.floor(Math.random() * cands.length)].clone()
      : new THREE.Vector3(tg.x + (Math.random() - 0.5) * 1400, 0, tg.z + (Math.random() - 0.5) * 1400);
    const from = new THREE.Vector3(to.x + (Math.random() - 0.5) * 200, 410, to.z + (Math.random() - 0.5) * 200);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 10, 14), transparent: true, opacity: 1, fog: false });
    const meshes = boltGeometry(from, to).map((g) => new THREE.Mesh(g, mat));
    meshes.forEach((m) => this.bolts.add(m));
    const flash = { k: 1 };
    const su = this.sky?.u; if (su) su.flashDir.value.copy(from).setY(420).sub(this.e.camera.position).normalize();
    this.boltLight.position.copy(to).setY(to.y + 60);
    const tl = gsap.timeline({ onComplete: () => { meshes.forEach((m) => { this.bolts.remove(m); m.geometry.dispose(); }); mat.dispose(); if (su) su.flash.value = 0; this.boltLight.intensity = 0; if (this.pass) this.pass.uniforms.uFlash.value = 0; } });
    tl.to(flash, { k: 0.15, duration: 0.07 }).to(flash, { k: 1, duration: 0.05 }).to(flash, { k: 0.3, duration: 0.09 }).to(flash, { k: 0.9, duration: 0.04 }).to(flash, { k: 0, duration: 0.5, ease: 'expo.out' });
    tl.eventCallback('onUpdate', () => {
      mat.opacity = flash.k; if (su) su.flash.value = flash.k; this.boltLight.intensity = flash.k * 900;
      if (this.pass) this.pass.uniforms.uFlash.value = flash.k * 0.35;
    });
    return Math.hypot(to.x - tg.x, to.z - tg.z);
  }
}
