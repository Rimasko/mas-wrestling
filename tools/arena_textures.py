"""Картинки из Gemini → лёгкие текстуры арен.

pip install pillow
python tools/arena_textures.py docs/concepts/arena-pro apps/web/src/assets/arena
Берёт из папки те картинки, что в ней есть.
"""
import sys
from pathlib import Path

from PIL import Image

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
# имя: доли обрезки (слева, сверху, справа, снизу), размер, качество
JOBS = {
    'stands': ((0, 0.1, 1, 1), (2048, 1024), 84),
    'mat': ((0.01, 0.01, 0.99, 0.99), (1024, 1024), 90),
    'wood': ((0.01, 0.28, 0.99, 0.62), (1024, 128), 88),
    'panorama': ((0, 0.04, 1, 1), (2048, 1106), 84),
    'grass': ((0, 0, 1, 1), (1024, 1024), 80),
    'wall': ((0, 0, 1, 1), (2048, 1152), 80),
    'windows': ((0, 0, 1, 1), (2048, 1152), 80),
    'parquet': ((0, 0, 1, 1), (1024, 1024), 80),
}
for name, (box, size, quality) in JOBS.items():
    path = SRC / f'{name}.jpeg'
    if not path.exists():
        continue
    im = Image.open(path).convert('RGB')
    w, h = im.size
    im = im.crop((round(box[0] * w), round(box[1] * h), round(box[2] * w), round(box[3] * h))).resize(size, Image.LANCZOS)
    im.save(OUT / f'{name}.webp', quality=quality, method=6)
    print(name, size, (OUT / f'{name}.webp').stat().st_size // 1024, 'КБ')
