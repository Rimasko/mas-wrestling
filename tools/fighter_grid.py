"""Снимки модели с сеткой координат: по ним размечают суставы в tools/fighters/<имя>.json.

python tools/fighter_grid.py исходник.glb папка [tools/fighters/имя.json]
Печатает размеры модели и пишет front, hand, torso, foot, side .png.
Если дать разметку, рисует её поверх: сразу видно, попали ли суставы в тело.
Зависимости те же, что у build_fighter.py.
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image, ImageDraw

SRC, OUT = sys.argv[1], Path(sys.argv[2])
SPEC = json.loads(Path(sys.argv[3]).read_text()) if len(sys.argv) > 3 else None
OUT.mkdir(parents=True, exist_ok=True)
SIZE = 1000

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
body = meshes[0]
bpy.context.view_layer.objects.active = body
body.select_set(True)
# Те же оси, что в build_fighter.py: x вправо от зрителя, z вверх, лицо смотрит в −y.
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
co = np.empty(len(body.data.vertices) * 3)
body.data.vertices.foreach_get('co', co)
co = co.reshape(-1, 3)
print('сеток:', len(meshes), 'треугольников:', len(body.data.polygons))
for i, axis in enumerate('xyz'):
    print(f'{axis}: {co[:, i].min():.3f} … {co[:, i].max():.3f}')
tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())


def joints():
    """Точки разметки: имя, x, y или None, z."""
    if not SPEC:
        return
    depth = SPEC['depth']
    for k, z in SPEC['mid'].items():
        yield k, 0, depth.get(k), z
    for k, (x, z) in SPEC['limb'].items():
        yield k, x, depth.get(k), z
    for k, points in SPEC['fingers'].items():
        for i, (x, z) in enumerate(points):
            yield f'{k}{i + 1}', x, None, z


def shot(name, left, right, low, high, step, side=False):
    """side: вид сбоку, по горизонтали y (лицо слева)."""
    scale = SIZE / max(right - left, high - low)
    w, h = round((right - left) * scale), round((high - low) * scale)
    px = np.full((h, w, 3), 245, 'u1')
    ray = Vector((1, 0, 0)) if side else Vector((0, 1, 0))
    light = Vector((-0.8, -0.4, 0.45)) if side else Vector((-0.4, -0.8, 0.45))
    for row in range(h):
        z = high - (row + 0.5) / scale
        for col in range(w):
            u = left + (col + 0.5) / scale
            hit = tree.ray_cast(Vector((-5, u, z)) if side else Vector((u, -5, z)), ray)
            if hit[0] is not None:
                px[row, col] = round(90 + 120 * max(0, hit[1].dot(light)))
    im = Image.fromarray(px)
    draw = ImageDraw.Draw(im)
    for i in range(int(np.ceil(left / step)), int(right / step) + 1):
        x = (i * step - left) * scale
        draw.line((x, 0, x, h), fill=(200, 60, 60) if i == 0 else (120, 160, 220))
        draw.text((x + 2, 2), f'{i * step:.2f}', fill=(0, 0, 0))
    for i in range(int(np.ceil(low / step)), int(high / step) + 1):
        y = (high - i * step) * scale
        draw.line((0, y, w, y), fill=(200, 60, 60) if i == 0 else (120, 160, 220))
        draw.text((2, y + 1), f'{i * step:.2f}', fill=(0, 0, 0))
    for label, x, y, z in joints():
        u = y if side else x
        if u is None or not (left < u < right and low < z < high):
            continue
        cx, cy = (u - left) * scale, (high - z) * scale
        draw.ellipse((cx - 5, cy - 5, cx + 5, cy + 5), fill=(230, 30, 30), outline=(255, 255, 255))
        draw.text((cx + 8, cy - 5), label, fill=(170, 0, 0))
    im.save(OUT / f'{name}.png')
    print('записал', OUT / f'{name}.png')


shot('front', -0.7, 0.7, -1, 1, 0.1)
shot('hand', -0.68, -0.4, -0.22, 0.08, 0.02)
shot('torso', -0.4, 0.1, 0.15, 0.7, 0.05)
shot('foot', -0.35, 0, -0.98, -0.75, 0.02)
shot('side', -0.35, 0.35, -1, 1, 0.1, side=True)
