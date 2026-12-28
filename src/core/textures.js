import * as THREE from 'three';
import { retry } from './fetch.js';

/** Painted source material for the city, loaded once before anything is built. */
export const TEX = {};
const image = (n) => new Promise((ok, no) => { const i = new Image(); i.decoding = 'async'; i.onload = () => i.decode().then(() => ok(i), () => ok(i)); i.onerror = () => no(new Error('texture ' + n)); i.src = `/textures/${n}.webp`; });
/** Stands in for a texture that never arrived, so one lost file cannot keep the city from opening. */
function plain(n) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64 * 32;
  const x = c.getContext('2d'); x.fillStyle = n.endsWith('-n') ? '#8080ff' : '#b3a893'; x.fillRect(0, 0, c.width, c.height);
  return c;
}
const load = (n) => retry(() => image(n)).catch((e) => { console.warn(e.message, 'did not load, using a plain colour'); return plain(n); });

function layers(img, size, n, aniso) {
  const cv = document.createElement('canvas'); cv.width = size; cv.height = size;
  const c = cv.getContext('2d', { willReadFrequently: true }), data = new Uint8Array(size * size * 4 * n);
  // rows are flipped so v runs upward like every other texture here
  for (let i = 0; i < n; i++) { c.save(); c.translate(0, size); c.scale(1, -1); c.drawImage(img, 0, i * img.width, img.width, img.width, 0, 0, size, size); c.restore(); data.set(c.getImageData(0, 0, size, size).data, i * size * size * 4); }
  const t = new THREE.DataArrayTexture(data, size, size, n);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}

const NAMES = ['facades', 'rooms', 'ground', 'foliage', 'gopuram', 'gopuram-n', 'brick', 'brick-n', 'ripon', 'ripon-n', 'gothic', 'gothic-n'];
/** start the downloads early; decode off the main thread */
export const preloadTextures = () => Promise.all(NAMES.map(async (n) => [n, await load(n)]));
export async function loadTextures(engine, pending = preloadTextures()) {
  const low = engine.quality === 'low', an = low ? 2 : 8, imgs = Object.fromEntries(await pending);
  TEX.facades = layers(imgs.facades, low ? 256 : 384, 16, an);
  TEX.rooms = layers(imgs.rooms, low ? 128 : 256, 8, 2);
  TEX.ground = layers(imgs.ground, low ? 256 : 512, 4, an);
  for (const n of NAMES.slice(3)) {
    const t = new THREE.Texture(imgs[n]); t.wrapS = t.wrapT = n === 'foliage' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = an; t.colorSpace = n.endsWith('-n') ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.needsUpdate = true;
    TEX[n] = t;
  }
  return TEX;
}

/** a wall material from a painted bay and the relief read out of it */
export const bayMaterial = (n, o = {}) => new THREE.MeshStandardMaterial({ map: TEX[n], normalMap: TEX[n + '-n'], normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.82, ...o });
