import * as THREE from 'three';
import gsap from 'gsap';
import { state } from '../core/state.js';

/**
 * THE FILM — a two-minute guided showreel of everything in Namma Chennai, for visitors who
 * want the whole thing at a glance. Each shot is a camera move plus a change to the city
 * (festival, weather, metro, an interior), with a bilingual subtitle. Letterboxed, skippable,
 * and it restores the city exactly as it was when you leave.
 */
const $ = (s) => document.querySelector(s);
const wait = (ms) => new Promise((r) => setTimeout(r, state.reduceMotion ? Math.min(ms, 1800) : ms));

export class Film {
  constructor(app) {
    this.app = app; // { engine, env, weather, metro, interior, studio, places, setMode, fireworks, story, sound }
    this.el = $('#film');
    $('#film-exit').onclick = () => this.stop();
    $('#film-next').onclick = () => this.skip?.();
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.stop(); if (e.key === 'ArrowRight') this.skip?.(); });
  }

  /** slow orbit around a point — the "establishing shot" move */
  orbit(target, dist, polar, az0, az1, dur) {
    const e = this.app.engine, c = e.controls;
    const p = { az: az0 };
    return new Promise((res) => {
      this.tw = gsap.to(p, { az: az1, duration: state.reduceMotion ? 0.01 : dur, ease: 'sine.inOut',
        onUpdate: () => { c.target.set(target[0], 0, target[1]); e.camera.position.copy(c.target).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(dist, polar, p.az))); e.camera.lookAt(c.target); },
        onComplete: res });
    });
  }
  fly(target, dist, polar, az, dur = 3) { return this.app.engine.flyTo({ target: [target[0], 0, target[1]], dist, polar, azimuth: az, duration: dur }); }
  place(id) { return this.app.places.find((p) => p.id === id); }

  caption(ta, en, kicker = '') {
    const c = $('#film-caption');
    c.classList.remove('show');
    void c.offsetWidth;
    c.innerHTML = `${kicker ? `<span class="k">${kicker}</span>` : ''}<span class="ta">${ta}</span><span class="en">${en}</span>`;
    c.classList.add('show');
  }

  /** Every cut is one line: where, what to say, how the camera moves. */
  shots(S) {
    const A = this.app, P = (id) => this.place(id)?._focus || [0, 0];
    const low = A.engine.quality === 'low', shot = (title, ta, en, at, dist, polar, az0, az1, hold = 5, before, after) => ({ title, run: async () => { await before?.(); if (!S.live()) return; if (ta) S.cap(ta, en); const f = typeof at === 'function' ? at() : at; await S.fly(f, dist, polar, az0, 3); if (S.live()) await S.orbit(f, dist, polar, az0, az1, hold); if (S.live()) await after?.(); } });
    const home = A.houses.find((x) => x.place.id === 'home-pongal'), yard = home ? [home.c[0] + Math.sin(home.ang) * 8, home.c[1] + Math.cos(home.ang) * 8] : [-600, 590];
    return [
      { title: 'Opening', run: async () => { A.setMode('everyday'); A.env.setTime('golden'); $('#film-title').classList.add('show'); await S.orbit(low ? [300, 500] : [600, 1500], low ? 1500 : 3600, 0.98, -1.15, -0.65, 7); $('#film-title').classList.remove('show'); } },
      shot('The Marina', 'மெரினா கடற்கரை', 'The city begins at the water. Every evening it walks back down to it.', [1080, 3000], 150, 1.36, -0.9, -0.35, 6),
      shot('Napier Bridge', 'நேப்பியர் பாலம்', 'Six white arches over the mouth of the Cooum.', () => P('napier'), 210, 1.2, -1.0, -0.4),
      shot('Chennai Central', 'சென்னை சென்ட்ரல்', 'The red-brick terminus. For most people, the first thing they see of the city.', [20, -20], 240, 1.1, 0.25, -0.4, 6, () => A.env.setTime('morning')),
      shot('The metro', 'நகரின் கீழ் மெட்ரோ', 'Two metro lines cross underneath it, exactly where they run.', [-60, 40], 620, 1.12, -0.55, -0.2, 5, () => A.metro.setXray(true), () => A.metro.setXray(false)),
      shot('George Town', 'ஜார்ஜ் டவுன்', 'Lanes that have sold the same things for two hundred years.', [75, -225], 70, 1.24, 1.9, 1.35),
      shot('Mylapore', 'மயிலாப்பூர்', 'The Kapaleeshwarar temple, beside the tank it was built around.', () => P('kapaleeshwarar'), 300, 1.12, 0.9, 1.5, 6, () => A.env.setTime('golden')),
      shot('The airport', 'விமான நிலையம்', 'Planes come in along the real centreline of runway 07/25.', [-12060, 10700], 620, 1.16, 2.7, 3.2, 6),
      shot('Monsoon', 'மழைக்காலம்', 'Then October comes, and it rains.', [60, -40], 460, 1.24, -0.35, 0.05, 7, async () => { A.setMode('monsoon'); A.env.setWeather('storm'); A.sound?.setWeather?.('storm'); for (const t of [3600, 7200]) setTimeout(() => { if (!S.live()) return; const d = A.weather.strike(); A.env.lightning(); A.sound?.thunder?.(Math.min(4000, (d / 343) * 1000)); }, t); }),
      shot('Deepavali', 'தீபாவளி', 'Lamps on the doorsteps, and the whole sky over George Town.', [100, 60], 850, 1.2, -0.3, 0.2, 7, async () => { A.setMode('deepavali'); for (let i = 0; i < 9; i++) setTimeout(() => S.live() && A.fireworks.launch(), 2600 + i * 700); }),
      { title: 'A Deepavali home', run: async () => { S.cap('அதிகாலை நாலரை', 'Half past four in the morning. Oil, new clothes, then sweets.'); A.interior.open('deepavali'); await S.wait(6500); if (S.live()) A.interior.close(); } },
      shot('Margazhi', 'மார்கழி', 'In the cold month, kolams grow as wide as the street.', [-600, 590], 180, 1.0, -0.3, 0.25, 5, () => A.setMode('margazhi')),
      { title: 'A kolam', run: async () => { S.cap('ஒரே கோடு', 'One line that goes round every dot and comes home. You can draw one too.'); A.studio.open('margazhi-9'); await S.wait(9000); if (S.live()) A.studio.close(); } },
      shot('Pongal', 'பொங்கலோ பொங்கல்', 'The pot boils over, and that is the point.', yard, 60, 1.05, (home?.ang || 0) + 0.6, (home?.ang || 0) - 0.4, 5, () => A.setMode('pongal')),
      { title: 'Close', run: async () => { $('#film-caption').classList.remove('show'); $('#film-end').classList.add('show'); await S.orbit(low ? [100, 300] : [400, 1200], low ? 1400 : 3000, 0.95, -0.95, -0.55, 7); $('#film-end').classList.remove('show'); } },
    ];
  }

  async play() {
    if (this.running) return;
    const A = this.app;
    this.running = true;
    this.saved = { mode: A.env.mode, time: A.env.time, weather: A.env.weather, cam: A.engine.cameraState() };
    A.story.close(true);
    document.body.classList.add('filming');
    this.el.hidden = false;
    this.el.focus();
    this.epoch = 0;
    const api = (ep) => {
      const live = () => this.running && this.epoch === ep;
      return {
        live,
        fly: (...a) => (live() ? this.fly(...a) : Promise.resolve()),
        orbit: (...a) => (live() ? this.orbit(...a) : Promise.resolve()),
        cap: (...a) => live() && this.caption(...a),
        wait: (ms) => (live() ? wait(ms) : Promise.resolve()),
      };
    };
    const shotList = this.shots(api(0));
    const bar = $('#film-progress'); bar.innerHTML = shotList.map(() => '<i></i>').join('');
    for (let i = 0; i < shotList.length && this.running; i++) {
      [...bar.children].forEach((x, k) => x.classList.toggle('on', k <= i));
      $('#film-chapter').textContent = shotList[i].title;
      const ep = ++this.epoch;
      const shot = this.shots(api(ep))[i];
      $('#film-title').classList.remove('show');
      // a shot can be skipped: race the shot against the skip button
      await Promise.race([shot.run(), new Promise((r) => (this.skip = () => { this.epoch++; this.tw?.kill(); r(); }))]);
      if (!this.running) break;
    }
    this.stop();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.epoch++;
    this.tw?.kill();
    const A = this.app;
    ['#film-title', '#film-caption', '#film-end'].forEach((s) => $(s).classList.remove('show'));
    if (A.interior.renderer) A.interior.close();
    if (A.studio.isOpen()) A.studio.close();
    if (A.metro.on) A.metro.setXray(false);
    A.env.setWeather(this.saved.weather); A.sound?.setWeather?.(this.saved.weather);
    A.setMode(this.saved.mode);
    if (this.saved.time !== A.env.time) A.env.setTime(this.saved.time);
    A.engine.restoreCamera(this.saved.cam, 2);
    document.body.classList.remove('filming');
    this.el.hidden = true;
  }
}
