import { Kolam, renderKolam, kolamToSVG, symmetricEdges, symmetricStrokes, simplify, generateSikku, innerEdges, traceCurves } from './engine.js';
import { PRESETS, CATEGORIES, PALETTES, presetKolam } from './presets.js';
import { toast, state } from '../core/state.js';
import { cfg, upload } from '../media/cloudinary.js';
import { postcardUrl, postcardThumb, GREETINGS } from '../media/postcard.js';
import { icon } from '../ui/icons.js';

const $ = (s) => document.querySelector(s);
const press = (list, on) => list.forEach((b) => b.setAttribute('aria-pressed', String(on(b))));

/**
 * KOLAM STUDIO. One rule carries the whole thing: every dot starts with its own loop, and dragging
 * across the gap between two dots ties their loops together. Tie them all into one line and you
 * have made a kambi kolam. Everything else (free drawing, patterns, colour) sits around that.
 */
export class KolamStudio {
  constructor({ onPlace, getSlots, onShare }) {
    Object.assign(this, { onPlace, getSlots, onShare, tool: 'sikku', sym: 'r4', undoStack: [], redoStack: [], progress: 1, playing: false, filter: 'all', built: false, activePreset: null, target: null });
    this.el = $('#studio'); this.canvas = $('#k-canvas'); this.ctx = this.canvas.getContext('2d');
    this.kolam = this.blank(5, 'square');
  }
  /** every gap closed: one small loop round each dot */
  blank(size, shape, style) { const k = new Kolam({ size, shape, style }); k.mirrors = new Set(innerEdges(k.grid).map((e) => e.join(','))); k.sikkuOn = true; return k; }

  open(presetId) {
    if (!this.built) this.build();
    if (presetId) this.loadPreset(presetId);
    this.el.hidden = false; document.body.classList.add('in-studio'); this.prevFocus = document.activeElement;
    this.resize(); this.syncControls(); this.render(); this.canvas.focus({ preventScroll: true });
    if (presetId) this.play(true);
  }
  close() { this.el.hidden = true; document.body.classList.remove('in-studio'); this.pause(); this.pop(null); this.prevFocus?.focus?.(); }
  isOpen() { return !this.el.hidden; }

  build() {
    this.built = true;
    const tools = this.el.querySelectorAll('[data-tool]'); tools.forEach((b) => (b.onclick = () => this.setTool(b.dataset.tool)));
    $('#k-undo').onclick = () => this.undo(); $('#k-redo').onclick = () => this.redo(); $('#studio-close').onclick = () => this.close();
    const over = () => { this.pop(null); this.start(this.kolam.size, this.kolam.shape); }; $('#k-clear').onclick = over; $('#k-clear2').onclick = over;
    this.el.querySelectorAll('[data-pop]').forEach((b) => { b.setAttribute('aria-expanded', 'false'); b.onclick = () => this.pop($('#' + b.dataset.pop).hidden ? b.dataset.pop : null); });
    this.el.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop-wrap')) this.pop(null); if (!e.target.closest('.studio-book, #k-book-open')) $('#k-book').classList.remove('open'); });
    $('#k-book-open').onclick = () => $('#k-book').classList.toggle('open'); $('#k-book-close').onclick = () => $('#k-book').classList.remove('open');
    const size = (d) => this.start(Math.max(2, Math.min(15, this.kolam.size + (this.kolam.shape === 'diamond' ? d * 2 : d))), this.kolam.shape); $('#g-less').onclick = () => size(-1); $('#g-more').onclick = () => size(1);
    this.el.querySelectorAll('[data-shape]').forEach((b) => (b.onclick = () => this.start(b.dataset.shape === 'diamond' ? this.kolam.size | 1 : this.kolam.size, b.dataset.shape)));
    $('#g-show').onchange = (e) => { this.kolam.style.dots = e.target.checked; this.render(); };
    $('#g-generate').onclick = () => {
      this.snapshot(); const { mirrors } = generateSikku(this.kolam.grid, { sym: 'r4', seed: (Math.random() * 1e6) | 0, density: 0.3 + Math.random() * 0.2 });
      this.kolam.mirrors = mirrors; this.kolam.strokes = []; this.kolam.sikkuOn = true; this.target = null; this.activePreset = null; this.card(null); this.renderPresets(); this.setTool('sikku'); this.play(true);
    };
    this.el.querySelectorAll('[data-sym]').forEach((b) => (b.onclick = () => { this.sym = b.dataset.sym; this.syncControls(); this.render(); }));
    for (const p of PALETTES) { const b = document.createElement('button'); b.innerHTML = `<i style="--bgc:${p.bg};--fg:${p.multicolor ? p.colors[0] : p.line}"></i>${p.name}`; b.dataset.pal = p.id; b.onclick = () => { Object.assign(this.kolam.style, { line: p.line, bg: p.bg, multicolor: !!p.multicolor, colors: p.colors || null }); this.syncControls(); this.render(); }; $('#palettes').appendChild(b); }
    $('#c-width').oninput = (e) => { this.kolam.style.width = +e.target.value; this.render(); };
    $('#d-flowers').onchange = (e) => { this.kolam.style.flowers = e.target.checked; this.render(); }; $('#d-diyas').onchange = (e) => { this.kolam.style.diyas = e.target.checked; this.render(); };
    $('#pb-play').onclick = () => (this.playing ? this.pause() : this.play()); $('#pb-progress').oninput = (e) => { this.pause(); this.progress = e.target.value / 1000; this.render(); };
    $('#k-save').onclick = () => { this.pop(null); this.save(); }; $('#k-postcard').onclick = () => { this.pop(null); this.postcardFlow(); }; $('#k-place').onclick = () => this.placeFlow();
    this.el.querySelectorAll('[data-export]').forEach((b) => (b.onclick = () => { this.pop(null); this.export(b.dataset.export); }));
    const pf = $('#preset-filter');
    for (const c of CATEGORIES) { const b = document.createElement('button'); b.textContent = c.label; b.setAttribute('aria-pressed', String(c.id === 'all')); b.onclick = () => { this.filter = c.id; press(pf.querySelectorAll('button'), (x) => x === b); this.renderPresets(); }; pf.appendChild(b); }
    this.floor = new Image(); this.floor.src = '/textures/floor.webp';
    this.renderPresets(); this.renderSaved(); this.bindCanvas();
    new ResizeObserver(() => this.isOpen() && (this.resize(), this.render())).observe($('#k-frame'));
    this.el.addEventListener('keydown', (e) => this.keys(e));
  }
  pop(id) { this.el.querySelectorAll('.popover').forEach((p) => (p.hidden = p.id !== id)); this.el.querySelectorAll('[data-pop]').forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.pop === id))); }

  keys(e) {
    if (e.target.matches('input, select, textarea')) return; const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
    if (e.metaKey || e.ctrlKey) return;
    if (k === 'escape') { if (this.el.querySelector('.popover:not([hidden])')) this.pop(null); else this.close(); return; }
    const t = { w: 'sikku', d: 'free', j: 'line', e: 'erase' }[k]; if (t) this.setTool(t);
    // weaving without a pointer: arrows move between gaps, Enter ties or parts
    if (this.tool === 'sikku' && e.target === this.canvas) {
      const E = innerEdges(this.kolam.grid); this.cur ||= E[0]; const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
      if (d) { e.preventDefault(); let b = null; for (const c of E) { const x = c[0] - this.cur[0], y = c[1] - this.cur[1], f = x * d[0] + y * d[1]; if (f <= 0) continue; const w = f + 3 * Math.abs(x * d[1] + y * d[0]); if (!b || w < b.w) b = { c, w }; } if (b) this.cur = b.c; this.render({ highlightEdge: [this.cur] }); }
      if (k === 'enter' || k === ' ') { e.preventDefault(); this.snapshot(); this.tie(this.cur, this.kolam.mirrors.has(this.cur.join(','))); this.render({ highlightEdge: [this.cur] }); this.judge(); }
    } else if (k === ' ' && e.target === this.canvas) { e.preventDefault(); this.playing ? this.pause() : this.play(); }
  }
  setTool(t) { this.tool = t; if (t !== 'sikku' && this.kolam.sikkuOn && !this.kolam.strokes.length && this.untouched()) { this.kolam.sikkuOn = false; } if (t === 'sikku' && !this.kolam.strokes.length) this.kolam.sikkuOn = true; this.syncControls(); this.render(); }
  untouched() { return this.kolam.mirrors.size === innerEdges(this.kolam.grid).length; }

  /** the goal line above the floor always says what to do next */
  say(loops) {
    const goal = $('#k-goal'), hint = $('#k-hint'); let g = '', h = '';
    if (this.playing) { g = PRESETS.find((p) => p.id === this.activePreset)?.name || 'Your kolam'; h = 'Watch where the line turns'; }
    else if (this.target) { const n = [...this.wanted].filter((k) => this.kolam.mirrors.has(k)).length; g = n ? `${n} ${n === 1 ? 'gap' : 'gaps'} to go` : 'You drew it'; h = n ? 'Drag through the rings to follow the faint line' : 'Put it on a doorstep, or make it your own'; }
    else if (this.tool === 'sikku') { g = !this.kolam.sikkuOn ? 'Weave' : loops === 1 ? 'One unbroken line' : this.untouched() ? 'Tie the loops into one line' : `${loops} loops left to tie`; h = loops === 1 ? 'This is a kambi kolam. Put it on a doorstep' : 'Drag across the gap between two dots. Drag again to part them'; }
    else if (this.tool === 'free') { g = 'Draw with your finger'; h = this.sym === 'none' ? 'Turn on Mirror to repeat each stroke' : 'Every stroke is repeated around the centre'; }
    else if (this.tool === 'line') { g = 'Join the dots'; h = 'Drag from one dot to another'; } else { g = 'Erase'; h = 'Tap a line to remove it'; }
    if (goal.textContent !== g) goal.textContent = g; if (hint.textContent !== h) hint.textContent = h;
  }

  resize() { const f = $('#k-frame').getBoundingClientRect(), small = f.width < 700, S = Math.max(220, Math.floor(Math.min(f.width - (small ? 0 : 32), f.height - (small ? 128 : 96)))); this.S = S; this.dpr = Math.min(devicePixelRatio || 1, 2); this.canvas.style.width = this.canvas.style.height = S + 'px'; this.canvas.width = this.canvas.height = S * this.dpr; }
  /** draws are folded into one per frame, however fast the finger moves */
  render(extra = {}) { this.extra = extra; if (!this.queued) { this.queued = true; requestAnimationFrame(() => { this.queued = false; this.draw(this.extra); }); } }
  draw(extra) {
    if (!this.S || !this.isOpen()) return;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.paths = this.kolam.paths(); const st = this.kolam.style;
    this.geom = renderKolam(this.ctx, this.kolam, { size: this.S, progress: this.progress, transparent: true, showMirrors: this.tool === 'sikku' && this.progress >= 1 && this.kolam.sikkuOn, wanted: this.target ? this.wanted : null, ghost: this.target ? this.ghost : null, paths: this.paths, ...extra });
    if (this.live?.length > 1) { const { unit, ox, oy } = this.geom, c = this.ctx; c.strokeStyle = st.line; c.lineWidth = (st.width / 5) * unit * 0.098; c.lineCap = c.lineJoin = 'round'; for (const pts of symmetricStrokes(this.live, this.kolam.grid, this.sym)) { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(ox + x * unit, oy + y * unit) : c.moveTo(ox + x * unit, oy + y * unit))); c.stroke(); } }
    $('#k-frame').style.backgroundColor = st.bg; $('#pb-progress').value = Math.round(this.progress * 1000);
    this.say(this.paths.filter((p) => p.kind === 'sikku').length);
    if (this.icon !== this.playing) { this.icon = this.playing; $('#pb-play').innerHTML = icon(this.playing ? 'pause' : 'play'); $('#pb-play').setAttribute('aria-label', this.playing ? 'Pause' : 'Watch it being drawn'); }
    $('#k-undo').disabled = !this.undoStack.length; $('#k-redo').disabled = !this.redoStack.length;
  }

  toGrid(e) { const r = this.canvas.getBoundingClientRect(), { unit, ox, oy } = this.geom; return [(e.clientX - r.left - ox) / unit, (e.clientY - r.top - oy) / unit]; }
  nearestEdge([gx, gy], reach) {
    let best = null; const x2 = gx * 2, y2 = gy * 2, g = this.kolam.grid;
    for (const [x, y] of [[Math.round(x2 / 2) * 2, Math.floor(y2 / 2) * 2 + 1], [Math.floor(x2 / 2) * 2 + 1, Math.round(y2 / 2) * 2]]) { const d = Math.hypot(x2 - x, y2 - y); if (!best || d < best.d) best = { x, y, d }; }
    if (best.d > reach) return null; const { x, y } = best, [a, b] = x % 2 === 0 ? [[x / 2 - 1, (y - 1) / 2], [x / 2, (y - 1) / 2]] : [[(x - 1) / 2, y / 2 - 1], [(x - 1) / 2, y / 2]];
    return g.has(...a) && g.has(...b) ? [x, y] : null;
  }
  nearestDot([gx, gy], maxD = 0.38) { let best = null; for (const [i, j] of this.kolam.grid.dots) { const d = Math.hypot(gx - i - 0.5, gy - j - 0.5); if (d < maxD && (!best || d < best.d)) best = { p: [i + 0.5, j + 0.5], d }; } return best?.p || null; }
  images(edge) { return symmetricEdges(edge, this.kolam.grid, this.sym === 'r8' ? 'r4' : this.sym).filter(([x, y]) => this.nearestEdge([x / 2, y / 2], 0.1)); }
  tie(edge, join) { for (const e of this.images(edge)) { const k = e.join(','); if (join) this.kolam.mirrors.delete(k); else this.kolam.mirrors.add(k); } navigator.vibrate?.(6); }
  /** finished? let the line run once, start to end */
  judge() { const one = traceCurves(this.kolam.grid, this.kolam.mirrors).length === 1, done = this.target ? [...this.wanted].every((k) => !this.kolam.mirrors.has(k)) : one && !this.kolam.strokes.length; if (done && !this.wasDone) { navigator.vibrate?.([12, 40, 12]); if (!state.reduceMotion) this.play(true); } this.wasDone = done; }

  bindCanvas() {
    const c = this.canvas; let drag = null;
    c.addEventListener('pointerdown', (e) => {
      if (!this.geom || !e.isPrimary) return; c.setPointerCapture(e.pointerId); this.pause(); this.progress = 1; const g = this.toGrid(e);
      if (this.tool === 'sikku') { this.kolam.sikkuOn = true; const edge = this.nearestEdge(g, 0.72); this.snapshot(); drag = { join: null, seen: new Set(), last: g }; if (edge) { drag.join = this.kolam.mirrors.has(edge.join(',')); drag.seen.add(edge.join(',')); this.tie(edge, drag.join); } this.render(); }
      else if (this.tool === 'free') { drag = {}; this.live = [this.nearestDot(g, 0.2) || g]; }
      else if (this.tool === 'line') { const d = this.nearestDot(g, 0.5); if (d) { drag = {}; this.live = [d, d]; } }
      else this.eraseAt(g);
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.geom) return; const g = this.toGrid(e);
      if (!drag) { if (this.tool === 'sikku' && e.pointerType === 'mouse' && this.progress >= 1) { const edge = this.nearestEdge(g, 0.72); this.render({ highlightEdge: edge ? this.images(edge) : null }); } return; }
      if (this.tool === 'sikku') {
        // sample along the swipe so a quick one never skips a gap
        const n = Math.max(1, Math.ceil(Math.hypot(g[0] - drag.last[0], g[1] - drag.last[1]) / 0.12));
        for (let i = 1; i <= n; i++) { const p = [drag.last[0] + ((g[0] - drag.last[0]) * i) / n, drag.last[1] + ((g[1] - drag.last[1]) * i) / n], edge = this.nearestEdge(p, 0.5); if (!edge) continue; const k = edge.join(','); if (drag.seen.has(k)) continue; drag.join ??= this.kolam.mirrors.has(k); drag.seen.add(k); if (this.kolam.mirrors.has(k) === drag.join) this.tie(edge, drag.join); }
        drag.last = g;
      } else if (this.tool === 'free') { for (const q of e.getCoalescedEvents?.() || [e]) { const p = this.toGrid(q), l = this.live.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.03) this.live.push(p); } } else this.live[1] = this.nearestDot(g, 0.42) || g;
      this.render();
    });
    const end = () => {
      if (!drag) return; const d = drag; drag = null;
      if (this.tool === 'sikku') { if (!d.seen.size) this.undoStack.pop(); this.render(); this.judge(); return; }
      let pts = this.live; this.live = null; if (!pts || pts.length < 2) { this.render(); return; }
      if (this.tool === 'line') { if (!this.nearestDot(pts[1], 0.01) || (pts[0][0] === pts[1][0] && pts[0][1] === pts[1][1])) { this.render(); return; } } else { pts = simplify(pts, 0.025); const t = this.nearestDot(pts.at(-1), 0.2); if (t) pts[pts.length - 1] = t; }
      this.snapshot(); const group = Date.now() + Math.random();
      for (const sp of symmetricStrokes(pts, this.kolam.grid, this.sym)) this.kolam.strokes.push({ type: this.tool === 'line' ? 'line' : 'free', pts: sp.map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]), group });
      this.render();
    };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end); c.addEventListener('pointerleave', () => { if (!drag) this.render(); });
  }
  eraseAt(g) {
    let best = null; const seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
    this.kolam.strokes.forEach((s, i) => { for (let k = 1; k < s.pts.length; k++) { const d = seg(g, s.pts[k - 1], s.pts[k]); if (d < 0.3 && (!best || d < best.d)) best = { i, d, group: s.group }; } });
    this.snapshot(); if (best) this.kolam.strokes = this.kolam.strokes.filter((s, i) => (best.group ? s.group !== best.group : i !== best.i));
    else { const e = this.nearestEdge(g, 0.8); if (e && !this.kolam.mirrors.has(e.join(','))) this.tie(e, false); else this.undoStack.pop(); }
    this.render();
  }

  snapshot() { this.undoStack.push(JSON.stringify(this.kolam.toJSON())); if (this.undoStack.length > 120) this.undoStack.shift(); this.redoStack = []; }
  swap(from, to) { if (!from.length) return; this.pause(); to.push(JSON.stringify(this.kolam.toJSON())); this.kolam = Kolam.fromJSON(JSON.parse(from.pop())); this.progress = 1; this.syncControls(); this.render(); }
  undo() { this.swap(this.undoStack, this.redoStack); } redo() { this.swap(this.redoStack, this.undoStack); }

  start(size, shape) { this.pause(); this.snapshot(); this.kolam = this.blank(size, shape, { ...this.kolam.style, flowers: false }); this.target = null; this.activePreset = null; this.wasDone = false; this.progress = 1; if (this.tool !== 'sikku') this.kolam.sikkuOn = this.tool === 'erase'; this.card(null); this.syncControls(); this.renderPresets(); this.render(); }
  loadPreset(id) { this.pause(); this.snapshot(); const style = this.activePreset || this.undoStack.length > 1 ? this.kolam.style : null; this.kolam = presetKolam(id, style ? { line: style.line, bg: style.bg, multicolor: style.multicolor, colors: style.colors } : {}); this.target = null; this.activePreset = id; this.progress = 0; this.wasDone = true; const p = PRESETS.find((x) => x.id === id); this.card(p); this.syncControls(); this.renderPresets(); this.render(); $('#k-book').classList.remove('open'); }
  /** learn a pattern by hand: keep it as a faint line and ring the gaps it needs */
  trace() { const k = this.kolam, all = innerEdges(k.grid).map((e) => e.join(',')); this.pause(); this.snapshot(); this.ghost = k.paths(); this.wanted = new Set(all.filter((e) => !k.mirrors.has(e))); this.target = this.activePreset; k.style.flowers = false; k.mirrors = new Set(all); this.wasDone = false; this.progress = 1; this.card(null); this.setTool('sikku'); }
  card(p) { const el = $('#about-pattern'); el.hidden = !p; if (!p) return; const sikku = !this.kolam.strokes.length; el.innerHTML = `${sikku ? '<button class="btn" id="k-trace">Try drawing it</button>' : ''}<button class="btn" id="k-about">About it</button>`; el.querySelector('#k-trace')?.addEventListener('click', () => this.trace()); el.querySelector('#k-about').onclick = () => { const m = $('#modal'), c = $('#modal-card'); c.className = 'modal-card'; c.innerHTML = `<button class="btn square quiet close" aria-label="Close">${icon('close')}</button><h2 id="modal-title">${p.name}</h2><p class="ta sub">${p.ta}</p><p>${escapeHtml(p.about)}</p><p class="credit">${p.auth}</p>`; m.hidden = false; c.querySelector('.close').onclick = () => (m.hidden = true); c.querySelector('.close').focus(); }; }

  syncControls() {
    const k = this.kolam, st = k.style; press(this.el.querySelectorAll('[data-tool]'), (b) => b.dataset.tool === this.tool); press(this.el.querySelectorAll('[data-sym]'), (b) => b.dataset.sym === this.sym); press(this.el.querySelectorAll('[data-shape]'), (b) => b.dataset.shape === k.shape);
    $('#g-size').textContent = k.size; $('#g-show').checked = st.dots !== false; $('#c-width').value = st.width; $('#d-flowers').checked = !!st.flowers; $('#d-diyas').checked = !!st.diyas;
    press(this.el.querySelectorAll('#palettes button'), (b) => { const p = PALETTES.find((x) => x.id === b.dataset.pal); return p.bg === st.bg && p.line === st.line; });
  }
  renderPresets() {
    const list = $('#preset-list'); list.innerHTML = '';
    for (const p of PRESETS.filter((x) => this.filter === 'all' || x.cat === this.filter)) {
      const b = document.createElement('button'); b.className = 'preset' + (p.id === this.activePreset ? ' active' : ''); b.innerHTML = `<canvas width="240" height="240"></canvas><b>${p.name}</b><small>${['', 'Easy', 'Takes a while', 'Hard'][p.level]}</small>`;
      b.onclick = () => { this.loadPreset(p.id); this.play(true); }; list.appendChild(b);
      const draw = () => renderKolam(b.firstChild.getContext('2d'), presetKolam(p.id), { size: 240 }); (window.requestIdleCallback || setTimeout)(draw);
    }
  }

  // ---------- playback
  play(fromStart) {
    if (fromStart || this.progress >= 1) this.progress = 0;
    this.playing = true; const L = this.kolam.paths().reduce((s, p) => s + p.length, 0) || 1, secs = state.reduceMotion ? 0.05 : Math.min(9, Math.max(2.5, L / 9)); let last = performance.now();
    const tick = (now) => { if (!this.playing) return; this.progress = Math.min(1, this.progress + Math.min(0.05, (now - last) / 1000) / secs); last = now; if (this.progress >= 1) this.playing = false; this.render(); if (this.playing) this.raf = requestAnimationFrame(tick); };
    cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(tick); this.render();
  }
  pause() { this.playing = false; cancelAnimationFrame(this.raf); if (this.S) this.render(); }

  // ---------- save / export
  thumb(size = 256) {
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    renderKolam(cv.getContext('2d'), this.kolam, { size, floor: this.floor?.complete ? this.floor : null });
    return cv;
  }
  savedList() { try { return JSON.parse(localStorage.getItem('nc.kolams') || '[]'); } catch { return []; } }
  save() {
    const list = this.savedList();
    const item = { id: 'k' + Date.now().toString(36), created: new Date().toISOString(), name: this.kolam.meta?.name ? `${this.kolam.meta.name} ` : `Kolam ${list.length + 1}`, json: this.kolam.toJSON(), thumb: this.thumb(160).toDataURL('image/png') };
    list.unshift(item);
    try { localStorage.setItem('nc.kolams', JSON.stringify(list.slice(0, 30))); } catch { toast('Storage is full, export instead.'); return null; }
    this.renderSaved();
    toast('Saved in the pattern book on this device');
    return item;
  }
  renderSaved() {
    const el = $('#saved-list');
    const list = this.savedList();
    if (!list.length) { el.innerHTML = '<p class="empty">Kolams you save will be kept here</p>'; return; }
    el.innerHTML = '';
    for (const it of list) {
      const b = document.createElement('button'); b.className = 'preset';
      b.innerHTML = `<img src="${it.thumb}" alt="" ><b>${escapeHtml(it.name)}</b><small>${new Date(it.created).toLocaleDateString()}</small>`;
      b.onclick = () => { this.snapshot(); this.kolam = Kolam.fromJSON(it.json); this.activePreset = null; this.syncControls(); this.target = null; this.card(null); $('#k-book').classList.remove('open'); this.progress = 0; this.play(true); };
      el.appendChild(b);
    }
  }
  export(kind) {
    const name = 'namma-chennai-kolam';
    if (kind === 'png') {
      const cv = this.thumb(2048);
      cv.toBlob((blob) => download(blob, name + '.png'), 'image/png');
    } else if (kind === 'svg') {
      download(new Blob([kolamToSVG(this.kolam, 1024)], { type: 'image/svg+xml' }), name + '.svg');
    } else {
      download(new Blob([JSON.stringify(this.kolam.toJSON(), null, 1)], { type: 'application/json' }), name + '.json');
    }
  }

  /** Upload the kolam once; Cloudinary composes the postcard from transformations on its URL. */
  postcardFlow() {
    const modal = document.getElementById('modal');
    const card = document.getElementById('modal-card');
    card.className = 'modal-card';
    const preview = this.thumb(360).toDataURL('image/png');
    card.innerHTML = `<button class="btn square quiet close" aria-label="Close">${icon('close')}</button>
      <h2 id="modal-title">Send it as a postcard</h2>
      <p class="sub">Cloudinary lays out the card with a Tamil greeting, your name and a Chennai postmark, then gives you a link to share.</p>
      ${cfg.canUpload ? '' : '<p class="note warn">Postcards need Cloudinary (a cloud name and an unsigned upload preset). Open Menu → Cloudinary settings.</p>'}
      <div class="pc-form">
        <img src="${preview}" alt="Your kolam" class="pc-kolam">
        <div class="form">
          <label>Greeting<select id="pc-greet">${Object.entries(GREETINGS).map(([k, g]) => `<option value="${k}">${g.ta}, ${escapeHtml(g.en)}</option>`).join('')}</select></label>
          <label>Your name (optional)<input type="text" id="pc-from" maxlength="32" placeholder="e.g. Meena, Mylapore"></label>
          <div class="story-actions"><button class="btn solid" id="pc-make" ${cfg.canUpload ? '' : 'disabled'}>Make the postcard</button></div>
          <p class="note" id="pc-status" hidden></p>
        </div>
      </div>
      <div id="pc-result" hidden></div>`;
    modal.hidden = false;
    card.querySelector('.close').onclick = () => { modal.hidden = true; };
    const greet = card.querySelector('#pc-greet');
    greet.value = state.mode in GREETINGS ? state.mode : 'everyday';
    card.querySelector('#pc-make').onclick = async () => {
      const st = card.querySelector('#pc-status'); st.hidden = false; st.textContent = 'Uploading your kolam to Cloudinary…';
      const btn = card.querySelector('#pc-make'); btn.disabled = true;
      try {
        const blob = await new Promise((r) => { const cv = document.createElement('canvas'); cv.width = cv.height = 1024; renderKolam(cv.getContext('2d'), this.kolam, { size: 1024, transparent: true }); cv.toBlob(r, 'image/png'); });
        const from = card.querySelector('#pc-from').value.trim();
        const res = await upload(blob, { tags: ['kolam', 'postcard'], folder: cfg.folder + '/postcards', context: { caption: 'Kolam postcard', by: from, greeting: greet.value, pattern: this.kolam.meta?.name || 'original' } });
        const url = postcardUrl(res.public_id, { greeting: greet.value, from, bg: this.kolam.style.bg, fg: '#f7f7f2' });
        st.textContent = 'Cloudinary is composing your card…';
        await new Promise((ok, bad) => { const im = new Image(); im.onload = ok; im.onerror = () => bad(new Error('Cloudinary could not render the card.')); im.src = postcardThumb(url); });
        st.hidden = true;
        const out = card.querySelector('#pc-result'); out.hidden = false;
        out.innerHTML = `<img class="pc-card" src="${postcardThumb(url)}" alt="Your Namma Chennai postcard">
          <div class="story-actions">
            <button class="btn solid" id="pc-share">Share</button>
            <a class="btn light" href="https://wa.me/?text=${encodeURIComponent('A kolam from Namma Chennai ' + url)}" target="_blank" rel="noopener">WhatsApp</a>
            <button class="btn light" id="pc-copy">Copy link</button>
            <a class="btn light" href="${url.replace('/f_jpg,q_auto/', '/f_jpg,q_auto,fl_attachment:namma-chennai-postcard/')}">Download</a>
          </div>
          <p class="credit">Composed by Cloudinary from one upload, using text layers and transformations on its URL.</p>`;
        out.querySelector('#pc-copy').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Postcard link copied.'); } catch { prompt('Copy this link', url); } };
        out.querySelector('#pc-share').onclick = async () => {
          if (navigator.share) { try { await navigator.share({ title: 'Greetings from Namma Chennai', text: 'A kolam I drew in Namma Chennai', url }); } catch {} }
          else { try { await navigator.clipboard.writeText(url); toast('Link copied, paste it anywhere.'); } catch {} }
        };
        try { const list = JSON.parse(localStorage.getItem('nc.postcards') || '[]'); list.unshift({ url, at: Date.now() }); localStorage.setItem('nc.postcards', JSON.stringify(list.slice(0, 20))); } catch {}
      } catch (e) { st.textContent = e.message; btn.disabled = false; }
    };
  }

  placeFlow() {
    const slots = this.getSlots();
    const modal = document.getElementById('modal');
    const card = document.getElementById('modal-card');
    card.className = 'modal-card';
    card.innerHTML = `<button class="btn square quiet close" aria-label="Close">${icon('close')}</button>
      <h2 id="modal-title">Choose a doorstep</h2>
      <p class="sub">Your kolam is drawn on the threshold in the 3D city, and stays there when you come back. The lanes are real, the doorsteps are illustrative.</p>
      <div class="slot-grid">${slots.map((s) => `<button class="slot ${s.kolam ? 'taken' : ''}" data-slot="${s.id}"><b>${s.label}</b><small>${s.street}${s.kolam ? ', replace your kolam' : ''}</small></button>`).join('')}</div>
      ${this.onShare ? `<label class="toggle" ><input type="checkbox" id="share-cloud"> <span>Also share it with other visitors (uploads a PNG to Cloudinary)</span></label>` : ''}`;
    modal.hidden = false;
    const close = () => { modal.hidden = true; };
    card.querySelector('.close').onclick = close;
    card.querySelectorAll('[data-slot]').forEach((b) => b.onclick = async () => {
      const json = this.kolam.toJSON();
      const share = card.querySelector('#share-cloud')?.checked;
      close();
      this.close();
      this.onPlace(json, b.dataset.slot);
      if (share) {
        const blob = await new Promise((r) => this.thumb(1024).toBlob(r, 'image/png'));
        this.onShare(blob, json, b.dataset.slot);
      }
    });
  }
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function toHex(c) { if (/^#[0-9a-f]{6}$/i.test(c)) return c; const cv = document.createElement('canvas').getContext('2d'); cv.fillStyle = c; return cv.fillStyle; }
export function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
