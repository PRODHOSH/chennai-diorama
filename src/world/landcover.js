import * as THREE from 'three';
import { smoothOut } from './sea.js';

const BLANK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); BLANK.needsUpdate = true;

/**
 * The map as a picture: water, greenery, buildings and roads rasterised at 2 m per pixel.
 * Shaders read the soft version (shorelines, grass edges, grime at the foot of walls) and
 * the scatterers read the sharp one ("may a tuft of grass stand here?").
 */
export function buildLandcover(city) {
  const { xmin, xmax, zmin, zmax } = city.meta.bounds, M = 40, S = 2;
  const x0 = xmin - M, z0 = zmin - M, W = Math.ceil((xmax - xmin + M * 2) / S), H = Math.ceil((zmax - zmin + M * 2) / S);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const X = (x) => (x - x0) / S, Z = (z) => (z - z0) / S;
  const poly = (r) => { ctx.beginPath(); r.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.closePath(); ctx.fill(); };
  const line = (r, w) => { ctx.lineWidth = w / S; ctx.beginPath(); r.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.stroke(); };
  const layer = (draw) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = ctx.strokeStyle = '#fff'; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; draw();
    const d = ctx.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H); for (let i = 0; i < out.length; i++) out[i] = d[i * 4]; return out;
  };
  const river = layer(() => { city.areas.filter((a) => a.k === 'water').forEach((a) => poly(a.p)); city.waterways.forEach((w) => line(w.p, w.w * 0.8)); });
  const pond = layer(() => city.areas.filter((a) => a.k === 'pond').forEach((a) => poly(a.p)));
  const green = layer(() => city.areas.forEach((a) => { const g = { park: 1, grass: 1, pitch: 0.92, cemetery: 0.85, fort: 0.62, campus: 0.3 }[a.k]; if (!g) return; const v = Math.round(g * 255); ctx.fillStyle = `rgb(${v},${v},${v})`; poly(a.p); }));
  const built = layer(() => city.buildings.forEach((b) => b.k !== 'roof' && poly(b.o)));
  const road = layer(() => { city.roads.forEach((r) => line(r.p, r.w + 3)); city.rails.forEach((r) => line(r.p, 6)); });
  const water = river.map((v, i) => Math.max(v, pond[i]));
  const sWater = smoothOut(water, W, H, 4), sGreen = smoothOut(green, W, H, 1), sBuilt = smoothOut(built, W, H, 2), sRiver = smoothOut(river, W, H, 4);
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = sWater[i]; data[i * 4 + 1] = sGreen[i]; data[i * 4 + 2] = sBuilt[i]; data[i * 4 + 3] = 255; }
  const tex = new THREE.DataTexture(data, W, H); tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
  const at = (arr) => (x, z) => { const i = Math.round(X(x)), j = Math.round(Z(z)); return i < 0 || j < 0 || i >= W || j >= H ? 0 : arr[j * W + i] / 255; };
  const sR = at(sRiver), rd = at(road), bl = at(built);
  /** height of the river bank: a levee that rises 8 m from the water and sinks where a road crosses */
  const bank = (x, z) => { const w = sR(x, z); if (w < 0.01) return 0; let k = 1; for (const [a, b] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) if (rd(x + a, z + b) || bl(x + a, z + b)) k -= 0.35; const up = Math.min(1, w / 0.2), dn = Math.min(1, Math.max(0, (w - 0.24) / 0.3)); return Math.max(0, k) * (up * up * (3 - 2 * up) * (1 - dn * dn * (3 - 2 * dn)) * (1.15 + 0.5 * Math.sin(x * 0.13) * Math.cos(z * 0.17))) - 0.25 * dn; };
  return {
    bank, tex, W, H, S, x0, z0, soft: { river: sRiver }, river: at(river), water: at(water), green: at(green), built: at(built), road: at(road), sRiver: at(sRiver),
    uniforms: { tReg: { value: BLANK }, uReg: { value: new THREE.Vector4(0, 0, 1, 1) }, tLand: { value: tex }, uLand: { value: new THREE.Vector4(x0 - S / 2, z0 - S / 2, 1 / (W * S), 1 / (H * S)) } },
  };
}
export const LAND_GLSL = /* glsl */ `
uniform sampler2D tLand, tReg; uniform vec4 uLand, uReg;
// the whole region: r water, g green, b sand, a how far out to sea (0.5 at the shoreline)
vec4 region(vec2 p){ return texture2D(tReg, clamp((p - uReg.xy) * uReg.zw, 0.001, 0.999)); }
vec3 land(vec2 p){ vec2 u = (p - uLand.xy) * uLand.zw; vec2 e = step(vec2(0.0), u) * step(u, vec2(1.0)); return texture2D(tLand, u).rgb * e.x * e.y; }
`;
