#!/usr/bin/env python3
"""Source paintings -> game textures.   python3 scripts/build-textures.py <folder of source PNGs>

facades / rooms / ground   grids become vertical strips, one square per layer (texture arrays)
foliage                    black background becomes alpha, with colour bled outward so edges stay green
gopuram / brick / white    made to tile sideways, plus a normal map read from their own shading
"""
import sys, numpy as np
from PIL import Image, ImageFilter
SRC, OUT = sys.argv[1], 'public/textures/'
op = lambda n: Image.open(f'{SRC}/nc-{n}.png').convert('RGB')
def seam(im, axis, k=0.12):
    a = np.asarray(im, np.float32); n = a.shape[axis]; w = int(n * k); a = np.moveaxis(a, axis, 0)
    t = np.linspace(0, 1, w)[:, None, None]; t = t * t * (3 - 2 * t); b = a[:n - w].copy(); b[:w] = a[:w] * t + a[n - w:] * (1 - t)
    return Image.fromarray(np.moveaxis(b, 0, axis).clip(0, 255).astype(np.uint8))
def normal(im, k):
    g = np.asarray(im.convert('L'), np.float32) / 255; big = np.asarray(im.convert('L').filter(ImageFilter.GaussianBlur(24)), np.float32) / 255
    h = np.asarray(Image.fromarray(((g - big * .6 + .3).clip(0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.1)), np.float32) / 255
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    n = np.dstack([-dx, dy, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True); return Image.fromarray(((n * .5 + .5) * 255).astype(np.uint8))
def strip(name, cols, rows, size, inset=2, tile=False, q=80):
    im = op(name); cw, ch = im.width / cols, im.height / rows; s = Image.new('RGB', (size, size * cols * rows))
    for i in range(cols * rows):
        x, y = (i % cols) * cw, (i // cols) * ch; c = im.crop((round(x) + inset, round(y) + inset, round(x + cw) - inset, round(y + ch) - inset))
        if tile:
            c = seam(seam(c, 0, .16), 1, .16); a = np.asarray(c, np.float32); low = np.asarray(c.filter(ImageFilter.GaussianBlur(70)), np.float32); c = Image.fromarray((a - low * .75 + a.mean((0, 1)) * .75).clip(0, 255).astype(np.uint8))
        s.paste(c.resize((size, size), Image.LANCZOS), (0, size * i))
    s.save(OUT + name + '.webp', quality=q, method=6)
strip('facades', 4, 4, 384); strip('rooms', 4, 2, 256, q=76); strip('ground', 2, 2, 512, 6, True, 76)
f = np.asarray(op('foliage').resize((1024, 1024), Image.LANCZOS), np.float32); m = f.max(2); a = ((m - 14) / 34).clip(0, 1)
c = f.copy(); w = (a > .8).astype(np.float32); acc = c * w[..., None]
for r in (3, 9, 27):
    def bl(ch, r=r):
        k = np.ones(2 * r + 1) / (2 * r + 1); return np.apply_along_axis(np.convolve, 0, np.apply_along_axis(np.convolve, 1, ch, k, 'same'), k, 'same')
    ww = bl(w); col = np.dstack([bl(acc[..., i]) for i in range(3)]) / np.maximum(ww, 1e-3)[..., None]; hole = (w < .5) & (ww > 1e-3); acc[hole] = col[hole]; w[hole] = 1
Image.fromarray(np.dstack([acc.clip(0, 255), a * 255]).astype(np.uint8), 'RGBA').save(OUT + 'foliage.webp', quality=82, method=6, exact=True)
g = seam(op('gopuram'), 1, .02).resize((1024, 768), Image.LANCZOS); g.save(OUT + 'gopuram.webp', quality=82, method=6); normal(g, 3).save(OUT + 'gopuram-n.webp', quality=80)
b = seam(op('brick'), 1, .04).resize((768, 768), Image.LANCZOS); b.save(OUT + 'brick.webp', quality=82, method=6); normal(b, 2.4).save(OUT + 'brick-n.webp', quality=80)
wh = op('white'); 
for i, n in enumerate(('ripon', 'gothic')):
    h = wh.width // 2; t = seam(wh.crop((h * i + 3, 0, h * i + h - 3, wh.height)), 1, .04).resize((768, 768), Image.LANCZOS); t.save(OUT + n + '.webp', quality=82, method=6); normal(t, 2.4).save(OUT + n + '-n.webp', quality=80)
fl = seam(seam(op('floor'), 0), 1).resize((1024, 1024), Image.LANCZOS); fl.save(OUT + 'floor.webp', quality=78, method=6)
