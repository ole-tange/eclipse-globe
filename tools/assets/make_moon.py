#!/usr/bin/env python3
"""Make assets/moon.jpg: orthographic near-side view of the Moon (lunar north up, lunar east = +lon to the
right as seen from Earth) from an equirectangular albedo map (NASA SVS CGI Moon Kit, lroc_color_poles_*).
Usage: python3 -I tools/assets/make_moon.py <equirect.jpg> <out.jpg> [size=512]
Outside the disc is black. Mean libration (sub-Earth point 0°, 0°)."""
import sys
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
src, out = sys.argv[1], sys.argv[2]
N = int(sys.argv[3]) if len(sys.argv) > 3 else 512
im = Image.open(src).convert('RGB')
W, H = im.size
# downsample source first (area filter) to ~4x the target's equator resolution
im = im.resize((N * 4, N * 2), Image.LANCZOS)
a = np.asarray(im).astype(np.float32)
W, H = N * 4, N * 2
ss = 3  # supersampling per output pixel
acc = np.zeros((N, N, 3), np.float32); cov = np.zeros((N, N), np.float32)
for sy in range(ss):
    for sx in range(ss):
        px = (np.arange(N) + (sx + 0.5) / ss) / N * 2 - 1
        py = 1 - (np.arange(N) + (sy + 0.5) / ss) / N * 2
        X, Y = np.meshgrid(px, py)
        r2 = X * X + Y * Y
        inside = r2 <= 1
        Z = np.sqrt(np.clip(1 - r2, 0, 1))
        lat = np.degrees(np.arcsin(np.clip(Y, -1, 1)))
        lon = np.degrees(np.arctan2(X, Z))
        u = ((lon + 180) / 360 * W).astype(int) % W
        v = np.clip(((90 - lat) / 180 * H).astype(int), 0, H - 1)
        col = a[v, u]
        acc += col * inside[..., None]; cov += inside
acc /= ss * ss
img = np.clip(acc, 0, 255).astype(np.uint8)
Image.fromarray(img).save(out, quality=88, optimize=True)
print(out, N, 'px; coverage', cov.max())
