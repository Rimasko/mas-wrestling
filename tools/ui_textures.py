"""Картинки из Gemini → лёгкие детали интерфейса.

pip install pillow
python tools/ui_textures.py docs/concepts/ui apps/web/src/assets/ui
Берёт из папки те файлы detail-*, что в ней есть, и печатает вес и ошибку стыка.
"""
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)


def fade_sides(im, overlap):
    """Правый край растворяем в левом: тогда тайл стыкуется по горизонтали."""
    w, h = im.width - overlap, im.height
    out = im.crop((0, 0, w, h))
    ramp = Image.linear_gradient('L').rotate(90, expand=True).resize((overlap, h))
    if ramp.getpixel((0, 0)) > ramp.getpixel((overlap - 1, 0)):
        ramp = ramp.transpose(Image.FLIP_LEFT_RIGHT)
    head = Image.composite(im.crop((0, 0, overlap, h)), im.crop((w, 0, im.width, h)), ramp)
    out.paste(head, (0, 0))
    return out


def resize_tile(im, size, ny):
    """Уменьшаем вместе с соседями: иначе фильтр «не видит» продолжения за краем и даёт шов."""
    big = Image.new(im.mode, (im.width * 3, im.height * ny))
    for x in range(3):
        for y in range(ny):
            big.paste(im, (x * im.width, y * im.height))
    w, h = size
    big = big.resize((w * 3, h * ny), Image.LANCZOS)
    return big.crop((w, h * (ny // 2), w * 2, h * (ny // 2 + 1)))


def planks(im):
    # на исходнике 10 досок по 102,4 px; берём 8 целых от шва до шва — по вертикали стык точный
    im = im.convert('RGB').resize((1024, 1024), Image.LANCZOS).crop((0, 102, 919, 922))
    return resize_tile(fade_sides(im, 100), (512, 512), 3)


def band(im):
    # мотив повторяется каждые 336 px из 1344: вырезаем ровно один период
    im = im.convert('RGBA').resize((1344, 756), Image.LANCZOS)
    top, bottom = im.getchannel('A').point(lambda a: 255 if a > 128 else 0).getbbox()[1::2]
    return resize_tile(im.crop((0, top - 2, 336, bottom + 2)), (126, 64), 1)


def trimmed(height):
    def job(im):
        im = im.convert('RGBA')
        im = im.crop(im.getchannel('A').point(lambda a: 255 if a > 16 else 0).getbbox())
        return im.resize((round(im.width * height / im.height), height), Image.LANCZOS)
    return job


def plain(mode, size):
    return lambda im: im.convert(mode).resize(size, Image.LANCZOS)


# имя: (исходник, обработка, качество, какие стыки проверять)
JOBS = {
    'birch': ('jpg', planks, 82, 'xy'),
    'panel': ('jpg', planks, 82, 'xy'),
    'corner': ('png', trimmed(256), 85, ''),
    'band': ('png', band, 90, 'x'),
    'frost': ('png', plain('RGBA', (960, 540)), 55, ''),
    'cup': ('png', trimmed(384), 85, ''),
    'splash': ('jpg', plain('RGB', (1344, 756)), 78, ''),
}


def seam(im, axis):
    """Средняя разница на стыке и, для сравнения, между соседними рядами внутри тайла."""
    im = im.convert('RGBA')
    if axis == 'y':
        im = im.transpose(Image.TRANSPOSE)
    w, h = im.size
    col = lambda x: im.crop((x, 0, x + 1, h))
    diff = lambda a, b: sum(ImageStat.Stat(ImageChops.difference(col(a), col(b))).mean) / 4
    return diff(w - 1, 0), sum(diff(x, x + 1) for x in range(w - 1)) / (w - 1)


total = 0
for name, (ext, job, quality, axes) in JOBS.items():
    path = SRC / f'detail-{name}.{ext}'
    if not path.exists():
        continue
    im = job(Image.open(path))
    target = OUT / f'{name}.webp'
    im.save(target, quality=quality, alpha_quality=80, method=6)
    total += target.stat().st_size
    saved = Image.open(target)
    seams = ' '.join('стык %s: %.1f (внутри %.1f)' % (a, *seam(saved, a)) for a in axes)
    print(name, saved.size, saved.mode, target.stat().st_size // 1024, 'КБ', seams)
print('всего', total // 1024, 'КБ')
