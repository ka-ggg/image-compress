#!/usr/bin/env python3
"""生成 tests/browser.e2e.js 需要的测试图片（需要 Pillow）。
用法：python3 tests/make_fixtures.py /tmp/ic-fixtures
HEIC 样张不进仓库：可把任意公开 HEIC 样张放到 <dir>/heic-sample.heic（缺省时 E2E 跳过 HEIC 子用例）。
"""
import os, shutil, sys
from PIL import Image, ImageDraw

out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/ic-fixtures'
os.makedirs(os.path.join(out, 'a'), exist_ok=True)
os.makedirs(os.path.join(out, 'b'), exist_ok=True)

def grad(w, h, c1, c2):
    im = Image.new('RGB', (w, h), c1)
    dr = ImageDraw.Draw(im)
    step = max(1, w // 64)
    for y in range(h):
        for x in range(0, w, step):
            t = (x + y) / (w + h)
            dr.rectangle([x, y, x + step, y + 1], fill=tuple(int(c1[i] * (1 - t) + c2[i] * t) for i in range(3)))
    dr.ellipse([w * 0.25, h * 0.2, w * 0.75, h * 0.8], fill=(240, 220, 200))
    dr.text((20, 20), 'SAMPLE IMAGE', fill=(255, 255, 255))
    return im

grad(2000, 1500, (40, 90, 200), (220, 120, 40)).save(os.path.join(out, 'photo-2000x1500.jpg'), quality=92)
im = Image.new('RGB', (200, 100), (255, 255, 255))
dr = ImageDraw.Draw(im)
dr.rectangle([0, 0, 99, 99], fill=(220, 30, 30))
dr.rectangle([100, 0, 199, 99], fill=(30, 60, 220))
dr.text((10, 10), 'EXIF6', fill=(255, 255, 255))
ex = Image.Exif(); ex[0x0112] = 6
im.save(os.path.join(out, 'exif-6.jpg'), quality=95, exif=ex.tobytes())
im = Image.new('RGBA', (300, 200), (0, 0, 0, 0))
ImageDraw.Draw(im).ellipse([50, 30, 250, 170], fill=(30, 160, 90, 255))
im.save(os.path.join(out, 'alpha-300x200.png'))
Image.new('RGB', (50, 50), (200, 200, 30)).save(os.path.join(out, 'small-50x50.png'))
grad(6000, 4000, (10, 30, 90), (200, 80, 60)).save(os.path.join(out, 'huge-6000x4000.jpg'), quality=85)
shutil.copy(os.path.join(out, 'photo-2000x1500.jpg'), os.path.join(out, 'a', 'photo.jpg'))
Image.new('RGB', (640, 480), (80, 180, 220)).save(os.path.join(out, 'b', 'photo.jpg'), quality=90)
open(os.path.join(out, 'corrupt.jpg'), 'wb').write(b'not an image at all')
open(os.path.join(out, 'notes.txt'), 'w').write('hello')
print('fixtures written to', out)
