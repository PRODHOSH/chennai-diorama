#!/usr/bin/env node
/**
 * Captures the images in the README from the real app. Needs Google Chrome.
 *   npm run build && npm run screenshots
 * It serves dist/ with `vite preview` and writes JPGs to docs/screenshots/.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 4199, OUT = 'docs/screenshots', URL = `http://localhost:${PORT}/`;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { try { if ((await fetch(URL)).ok) break; } catch { /* not up yet */ } await wait(250); }

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });
async function open(phone) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1600, height: 900 }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const page = await ctx.newPage();
  await page.addInitScript((q) => { localStorage.setItem('nc.onboarded', '1'); localStorage.setItem('nc.quality', q); }, phone ? 'low' : 'high');
  await page.goto(URL); await page.waitForFunction(() => window.__nc && document.querySelector('#loader.done'), null, { timeout: 60000 }); await wait(5000);
  return page;
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 84 });
const story = (page, id) => page.evaluate((i) => __nc.openPlace(__nc.places.find((p) => p.id === i)), id);

try {
  const page = await open(false);
  // name, time of day, [x, z], distance, tilt, heading
  for (const [name, time, at, dist, polar, azimuth] of [
    ['hero', 'golden', [-150, -40], 520, 1.1, -0.42], ['city', 'morning', [300, 1500], 3200, 0.95, -0.9], ['marina', 'golden', [1060, 3000], 160, 1.34, -0.75],
    ['mylapore', 'golden', [-660, 5400], 270, 1.08, 1], ['napier', 'morning', [979, 1520], 230, 1.16, -0.75], ['airport', 'morning', [-12060, 10700], 620, 1.12, 2.8], ['night', 'night', [200, 300], 900, 1.12, -0.5],
  ]) {
    await page.evaluate(([time, at, dist, polar, azimuth]) => { document.body.classList.add('filming'); __nc.env.setTime(time); __nc.env.transition(0.01); return __nc.engine.flyTo({ target: [at[0], 0, at[1]], dist, polar, azimuth, duration: 0.01 }); }, [time, at, dist, polar, azimuth]);
    await wait(1500); await shot(page, name);
  }
  await page.evaluate(() => { document.body.classList.remove('filming'); __nc.env.setTime('morning'); __nc.env.transition(0.01); });
  await story(page, 'kapaleeshwarar'); await wait(4500); await shot(page, 'story'); await page.evaluate(() => __nc.story.close(true));
  for (const id of ['temple', 'deepavali', 'pongal']) { await page.evaluate((i) => __nc.interior.open(i), id); await wait(3200); await shot(page, `in-${id}`); await page.evaluate(() => __nc.interior.close()); await wait(700); }
  await page.evaluate(() => { const s = __nc.studio; s.open(); s.loadPreset('margazhi-9'); s.pause(); s.progress = 1; s.render(); }); await wait(600); await shot(page, 'studio');

  const phone = await open(true);
  await shot(phone, 'm-home'); await story(phone, 'kapaleeshwarar'); await wait(4500); await shot(phone, 'm-story');
  await phone.evaluate(() => { __nc.story.close(true); const s = __nc.studio; s.open(); s.loadPreset('sikku-5-diamond'); s.progress = 1; s.render(); }); await wait(700); await shot(phone, 'm-studio');
  console.log('Saved to', OUT);
} finally { await browser.close(); server.kill(); }
