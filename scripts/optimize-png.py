"""Shrinks generated PNGs with palette quantization (keeps alpha). Usage: python3 scripts/optimize-png.py src/static/img"""
import sys, os
from PIL import Image

for root, _, files in os.walk(sys.argv[1]):
    for f in files:
        if not f.endswith('.png'):
            continue
        p = os.path.join(root, f)
        before = os.path.getsize(p)
        im = Image.open(p).convert('RGBA')
        q = im.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
        q.save(p, optimize=True)
        print(f'{f}: {before // 1024} KB -> {os.path.getsize(p) // 1024} KB')
