"""Shrinks generated PNGs. Opaque images get a dithered 256-colour palette
(no visible banding on gradients); images with transparency are only re-compressed.
Usage: python3 scripts/optimize-png.py src/static/img"""
import os
import sys
from PIL import Image

for root, _, files in os.walk(sys.argv[1]):
    for f in sorted(files):
        if not f.endswith('.png'):
            continue
        p = os.path.join(root, f)
        before = os.path.getsize(p)
        im = Image.open(p).convert('RGBA')
        if im.getchannel('A').getextrema()[0] == 255:
            out = im.convert('RGB').quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
        else:
            out = im
        out.save(p, optimize=True)
        print(f'{f}: {before // 1024} KB -> {os.path.getsize(p) // 1024} KB')
