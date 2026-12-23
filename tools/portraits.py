"""Портреты бойцов с рисунков-концептов: вырезает фон, кадрирует голову и плечи.

    pip install pillow
    python tools/portraits.py <папка docs/concepts> [id ...]

Рисунки (<папка>/<id>/front.jpeg) в git не лежат. Результат — apps/web/src/assets/portrait/<id>.webp.
"""
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / 'apps/web/src/assets/portrait'
# Дьулуур в концептах лежит под прежним именем.
FOLDERS = {'dyuluur': 'champion'}
FIGHTERS = ['ayaal', 'dyuluur', 'aisen', 'keskil', 'ivan', 'sandal', 'tuyaara', 'sardaana']
SIZE = 512
# Сторона кадра и отступ над головой в долях высоты рисунка: масштаб общий, поэтому крупный боец крупнее.
FRAME, ABOVE = 0.29, 0.01
KEY = (255, 0, 255)


def cut(image):
    """Маска бойца. Заливка идёт от краёв, поэтому белая одежда внутри контура не пропадает."""
    filled = image.copy()
    w, h = image.size
    for corner in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
        if filled.getpixel(corner) != KEY:
            ImageDraw.floodfill(filled, corner, KEY, thresh=40)
    r, g, b = ImageChops.difference(filled, Image.new('RGB', image.size, KEY)).split()
    mask = ImageChops.lighter(ImageChops.lighter(r, g), b).point(lambda v: 255 if v else 0)
    # Срезаем кромку, куда подмешан серый фон: на тёмных экранах она светилась бы.
    return mask.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1))


def portrait(source):
    image = Image.open(source).convert('RGB')
    mask = cut(image)
    w, h = image.size
    side = round(h * FRAME)
    solid = mask.point(lambda v: 255 if v > 128 else 0)
    top = solid.getbbox()[1]
    # Середина головы, а не всей фигуры.
    left, _, right, _ = solid.crop((0, top, w, top + round(h * 0.12))).getbbox()
    x, y = (left + right - side) // 2, top - round(h * ABOVE)
    image.putalpha(mask)
    return image.crop((x, y, x + side, y + side)).resize((SIZE, SIZE), Image.LANCZOS)


if __name__ == '__main__':
    root = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[2:] or FIGHTERS:
        out = OUT / f'{name}.webp'
        portrait(root / FOLDERS.get(name, name) / 'front.jpeg').save(out, quality=88, method=6)
        print(name, out.stat().st_size)
