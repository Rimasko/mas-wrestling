"""Модель из Meshy → лёгкий боец со скелетом для игры.

pip install bpy numpy pillow scipy
python tools/build_fighter.py исходник.glb apps/web/src/assets/ayaal [треугольников]
Суставы берёт из tools/fighters/ayaal.json (имя по выходному файлу).
С `--mesh рабочий.blend` сетку не упрощает, а берёт готовую (tools/remesh_fighter.py),
число треугольников тогда не действует.
Пишет ayaal.glb (сетка, скелет, веса, без картинок) и ayaal.jpg (цвет).
"""
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree

ARGS = sys.argv[1:]
MESH = None
if '--mesh' in ARGS:
    at = ARGS.index('--mesh')
    MESH = ARGS[at + 1]
    del ARGS[at:at + 2]
SRC, OUT = ARGS[:2]
TRIS = int(ARGS[2]) if len(ARGS) > 2 else 20000
SIZE = 1536

# Суставы правой стороны бойца (x < 0) в осях исходника: x, z. Глубина находится лучом,
# а в depth задана там, где середина между стенками тела не сустав.
SPEC = json.loads((Path(__file__).parent / 'fighters' / (Path(OUT).name + '.json')).read_text())
MID = {k: (0, z) for k, z in SPEC['mid'].items()}
LIMB, FINGERS, DEPTH, SOFT = SPEC['limb'], SPEC['fingers'], SPEC['depth'], SPEC['soft']

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
scene = bpy.context.scene
body = next(o for o in scene.objects if o.type == 'MESH')
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
color = next(n for n in body.data.materials[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].links[0].from_node.image

bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=1e-6)
bpy.ops.object.mode_set(mode='OBJECT')

source = body.copy()
source.data = body.data.copy()
scene.collection.objects.link(source)
source.select_set(False)  # иначе новая развёртка затронет и исходник

tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())


def depth(x, z):
    a = tree.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))[0]
    b = tree.ray_cast(Vector((x, 1, z)), Vector((0, -1, 0)))[0]
    if a is None or b is None:
        raise SystemExit(f'сустав мимо тела: {x}, {z}')
    return (a.y + b.y) / 2


def joint(name, xz, side=1):
    x, z = xz
    y = DEPTH[name] if name in DEPTH else depth(x, z)
    return Vector((x * side, y, z))


old_uv = body.data.uv_layers.active.name
if MESH:
    # Готовая сетка: развёртки у неё ещё нет, цвет и нормали придут с исходника.
    with bpy.data.libraries.load(MESH) as (_, put):
        put.meshes = ['game']
    body.data = put.meshes[0]
    body.data.materials.clear()
else:
    # Упрощение: лицо и кисти берегём, остальное сильнее.
    keep = body.vertex_groups.new(name='thin')
    co = np.empty(len(body.data.vertices) * 3)
    body.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    face = (co[:, 2] > 0.62) & (co[:, 2] < 0.86) & (co[:, 1] < 0)
    hand = np.abs(co[:, 0]) > 0.43
    idx = np.arange(len(co))
    keep.add(idx[~(face | hand)].tolist(), 1.0, 'REPLACE')
    keep.add(idx[face | hand].tolist(), 0.35, 'REPLACE')
    mod = body.modifiers.new('d', 'DECIMATE')
    mod.ratio = TRIS / len(body.data.polygons)
    mod.vertex_group = 'thin'
    mod.vertex_group_factor = 1.0
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='d')
    body.vertex_groups.remove(body.vertex_groups['thin'])
print('треугольников после упрощения:', len(body.data.polygons))

def armpit(side):
    """Верх просвета между рукой и боком: линия от груди к спине."""
    x, _, _ = SPEC['soft']['armpit']
    line = []
    for y in np.arange(-0.1, 0.14, 0.01):
        up = []
        for dx in np.arange(-0.1, 0.1, 0.004):
            hit = tree.ray_cast(Vector((side * (x + dx), y, SPEC['mid']['spine'] - 0.05)), Vector((0, 0, 1)))
            # Луч, начатый внутри тела, выходит через плечо: там нормаль смотрит вверх.
            if hit[0] and hit[1].z < 0:
                up.append(hit[0][:])
        if up:
            line.append(max(up, key=lambda q: q[2]))
    line = np.array(line)
    return line[line[:, 2] > np.median(line[:, 2]) - 0.05]


# Новая развёртка и перенос цвета с исходника: после упрощения старая рвётся на швах.
body.data.uv_layers.active = body.data.uv_layers.new(name='game')
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(80), island_margin=0.003, area_weight=0.3)
if 'armhole' in SPEC:
    # Под мышкой грани стоят к общей проекции круто и сплющиваются: край проймы вышел бы лохматым.
    # Разворачиваем это место отдельно и крупнее.
    bpy.ops.mesh.select_mode(type='FACE')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    middle = np.array([p.center[:] for p in body.data.polygons])
    pits = cKDTree(np.concatenate([armpit(s) for s in (1, -1)])).query(middle)[0] < SPEC['armhole']['radius'] * 0.8
    body.data.polygons.foreach_set('select', pits)
    print('граней под мышками:', pits.sum())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(45), island_margin=0.003, area_weight=0.3)
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    layer = body.data.uv_layers['game'].data
    flat = np.empty(len(layer) * 2, 'f4')
    layer.foreach_get('uv', flat)
    flat = flat.reshape(-1, 3, 2)
    flat[pits] *= 1.6
    layer.foreach_set('uv', flat.ravel())
    bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.pack_islands(rotate=True, margin=0.003)
bpy.ops.object.mode_set(mode='OBJECT')


def tri_uvs(mesh, layer):
    """UV углов каждого треугольника: (n, 3, 2)."""
    raw = np.empty(len(mesh.loops) * 2, 'f4')
    mesh.uv_layers[layer].data.foreach_get('uv', raw)
    return raw.reshape(-1, 2).reshape(-1, 3, 2)


def tri_points(mesh):
    v = np.empty(len(mesh.vertices) * 3, 'f4')
    mesh.vertices.foreach_get('co', v)
    i = np.empty(len(mesh.loops), 'i4')
    mesh.loops.foreach_get('vertex_index', i)
    return v.reshape(-1, 3)[i].reshape(-1, 3, 3)


def bary(p, t):
    """Барицентрические координаты точек p в треугольниках t (последняя ось — координаты)."""
    e0, e1, d = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0], p - t[:, 0]
    d00, d01, d11 = (e0 * e0).sum(1), (e0 * e1).sum(1), (e1 * e1).sum(1)
    d20, d21 = (d * e0).sum(1), (d * e1).sum(1)
    k = np.maximum(d00 * d11 - d01 * d01, 1e-20)
    v, w = (d11 * d20 - d01 * d21) / k, (d00 * d21 - d01 * d20) / k
    return np.stack([1 - v - w, v, w], 1)


new_uv = tri_uvs(body.data, 'game')
new_uv *= (1 - 8 / SIZE) / new_uv.max()
new_uv += 4 / SIZE
body.data.uv_layers['game'].data.foreach_set('uv', new_uv.ravel())
low = tri_points(body.data)
cells, points, owner, share = [], [], [], []
for t, uv in enumerate(new_uv * SIZE):
    lo, hi = np.floor(uv.min(0)).astype(int), np.ceil(uv.max(0)).astype(int) + 1
    gx, gy = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]))
    c = np.stack([gx.ravel(), gy.ravel()], 1)
    w = bary(c + 0.5, np.repeat(uv[None], len(c), 0))
    ok = (w > -0.02).all(1)
    if 'armhole' in SPEC and not ok.any():
        # Грань мельче точки текстуры: отдаём ей ближайшую, иначе туда попал бы цвет соседнего островка.
        ok[np.abs(c + 0.5 - uv.mean(0)).sum(1).argmin()] = True
        w = w.clip(0, 1) / np.maximum(w.clip(0, 1).sum(1, keepdims=True), 1e-6)
    cells.append(c[ok])
    points.append(w[ok] @ low[t])
    owner.append(np.full(ok.sum(), t))
    share.append(w[ok])
cells, points = np.concatenate(cells).clip(0, SIZE - 1), np.concatenate(points)
print('точек текстуры:', len(cells))
hits = [tree.find_nearest(Vector(q)) for q in points]
where = np.array([h[2] for h in hits])
near = np.array([h[0][:] for h in hits], 'f4')
w = bary(near, tri_points(source.data)[where]).clip(0, 1)
old = (w[:, :, None] * tri_uvs(source.data, old_uv)[where]).sum(1)
cw, ch = color.size
pix = np.empty(cw * ch * 4, 'f4')
color.pixels.foreach_get(pix)
pix = pix.reshape(ch, cw, 4)[:, :, :3]
fx, fy = (old[:, 0] * cw - 0.5).clip(0, cw - 1.01), (old[:, 1] * ch - 0.5).clip(0, ch - 1.01)
x0, y0 = fx.astype(int), fy.astype(int)
fx, fy = (fx - x0)[:, None], (fy - y0)[:, None]
got = (pix[y0, x0] * (1 - fx) + pix[y0, x0 + 1] * fx) * (1 - fy) + (pix[y0 + 1, x0] * (1 - fx) + pix[y0 + 1, x0 + 1] * fx) * fy


def rgb(code):
    return np.array([int(code[i:i + 2], 16) for i in (1, 3, 5)], 'f4') / 255


# Правки цвета из разметки: точки, похожие на `from`, сдвигаются к `to` и сохраняют свои тени,
# а с `fill` — закрашиваются. `tint` и `light` — насколько далеко по оттенку и яркости ещё похоже,
# `box` — где на теле: [|x| от, до, z от, z до].
for rule in SPEC.get('color', []):
    a, b = rgb(rule['from']), rgb(rule['to'])
    total = np.maximum(got.sum(1), 1e-3)
    off = np.maximum(np.abs(got / total[:, None] - a / a.sum()).sum(1) / rule.get('tint', 0.12), np.abs(np.log(total / a.sum())) / rule.get('light', 0.6))
    much = np.clip((1 - off) / 0.4, 0, 1)
    if 'box' in rule:
        x0_, x1_, z0_, z1_ = rule['box']
        u, v = np.abs(points[:, 0]), points[:, 2]
        much *= np.clip(np.minimum.reduce([u - x0_, x1_ - u, v - z0_, z1_ - v]) / 0.015 + 1, 0, 1)
    much = much[:, None]
    got = (got * (1 - much) + much * (b if rule.get('fill') else got * b / a)).clip(0, 1)


def armhole(rule):
    """
    Край проймы под мышкой. На исходнике это место спрятано под прижатой рукой, и цвет там размазан,
    а с поднятыми руками оно на виду. Берём край там, где он виден, спереди и сзади, плавно ведём его
    через подмышку и красим заново: с одной стороны кожа, с другой кайма и ткань.
    """
    mesh = body.data
    v = np.empty(len(mesh.vertices) * 3, 'f4')
    mesh.vertices.foreach_get('co', v)
    v = v.reshape(-1, 3)
    corners = np.empty(len(mesh.loops), 'i4')
    mesh.loops.foreach_get('vertex_index', corners)
    corners = corners.reshape(-1, 3)
    skin, cloth = rgb(rule['skin']), rgb(rule['cloth'])
    total = np.maximum(got.sum(1), 1e-3)
    bare = (np.abs(got / total[:, None] - skin / skin.sum()).sum(1) < 0.1) & (total > 0.55 * skin.sum())
    # Кожа или ткань в вершине — по большинству ближайших к ней точек текстуры.
    votes, all_ = np.zeros(len(v)), np.zeros(len(v))
    top = share_.argmax(1)
    close = share_.max(1) > 0.6
    who = corners[owner_, top][close]
    np.add.at(votes, who, bare[close])
    np.add.at(all_, who, 1)
    is_skin = votes > all_ / 2
    links = np.array([e.vertices[:] for e in mesh.edges])
    size = np.linalg.norm(v[links[:, 0]] - v[links[:, 1]], axis=1)
    n_ = len(v)
    # Складки, нарисованные на коже, — не край одежды: мелкие пятна сливаем с тем, что вокруг.
    same = is_skin[links[:, 0]] == is_skin[links[:, 1]]
    _, island = connected_components(coo_matrix((np.ones(same.sum()), links[same].T), (n_, n_)), directed=False)
    is_skin ^= np.bincount(island)[island] < 40
    graph = coo_matrix((size, links.T), (n_, n_)).tocsr()
    for side in (1, -1):
        pit = armpit(side)
        far = cKDTree(pit).query(v)[0]
        hidden = far < rule['radius']
        rim = links[(is_skin[links[:, 0]] != is_skin[links[:, 1]]) & ~hidden[links].any(1)]
        rim = np.unique(rim[(far[rim] < rule['radius'] + 0.15).all(1)])
        # Расстояние до края вдоль поверхности: плюс на коже, минус на ткани.
        way = dijkstra(graph, directed=False, indices=rim, min_only=True, limit=0.4)
        way = np.where(np.isfinite(way), way, 0.4) * np.where(is_skin, 1, -1)
        # Внутри зоны поле натягиваем по соседям, как мыльную плёнку: его нуль и есть новый край.
        # Чем меньше `pull`, тем ближе край к ткани: видимые концы при этом остаются на месте.
        way[(way < 0) & ~hidden] *= rule.get('pull', 1)
        k = coo_matrix((np.tile(1 / np.maximum(size, 1e-4), 2), (np.r_[links[:, 0], links[:, 1]], np.r_[links[:, 1], links[:, 0]])), (n_, n_)).tocsr()
        lap = diags(np.asarray(k.sum(1)).ravel()) - k
        way[hidden] = spsolve(lap[hidden][:, hidden].tocsc(), -lap[hidden][:, ~hidden] @ way[~hidden])
        # Приводим поле к метрам: иначе ширина каймы гуляла бы вместе с его крутизной.
        a_, b_, c_ = (v[corners[:, i]] for i in range(3))
        fa, fb, fc = (way[corners[:, i]] for i in range(3))
        up = np.cross(b_ - a_, c_ - a_)
        area = np.maximum((up * up).sum(1), 1e-14)
        steep = np.linalg.norm(np.cross(up, (c_ - b_) * fa[:, None] + (a_ - c_) * fb[:, None] + (b_ - a_) * fc[:, None]), axis=1) / area
        weight = np.sqrt(area)
        grade, whole = np.zeros(n_), np.full(n_, 1e-12)
        for i in range(3):
            np.add.at(grade, corners[:, i], np.minimum(steep, 4) * weight)
            np.add.at(whole, corners[:, i], weight)
        grade /= whole
        for _ in range(40):
            grade = k @ grade / np.asarray(k.sum(1)).ravel()
        way /= np.maximum(grade, 0.1)
        at_ = cKDTree(pit).query(points)[0]
        inside = np.where(at_ < rule['radius'])[0]
        f = (way[corners[owner_[inside]]] * share_[inside]).sum(1)
        old_, new = got[inside], got[inside].copy()
        much = np.clip((rule['radius'] - at_[inside]) / 0.02, 0, 1)[:, None]
        paint = lambda mask, c: new.__setitem__(slice(None), new * (1 - mask[:, None]) + c * mask[:, None])
        soft_ = lambda d: np.clip(d / 0.0016 + 0.5, 0, 1)
        width = rule.get('width', 0)
        # На ткани чиним только чужое — кожу и расплывшуюся кайму: складки и полоса на боку остаются.
        paint(((f < 0) & (bare[inside] | (f > -width - rule.get('clear', 0)))).astype('f4'), cloth)
        if width:
            paint(soft_(f + width) * (f < 0.002), rgb(rule['trim']))
        paint(soft_(f), skin)
        got[inside] = old_ * (1 - much) + new * much
        print('пройма:', side, 'подмышка', pit.min(0).round(2), pit.max(0).round(2), 'точек края', len(rim))


if 'armhole' in SPEC:
    owner_, share_ = np.concatenate(owner), np.concatenate(share)
    armhole(SPEC['armhole'])
sheet = np.zeros((SIZE, SIZE, 3), 'f4')
filled = np.zeros((SIZE, SIZE), bool)
sheet[cells[:, 1], cells[:, 0]] = got
filled[cells[:, 1], cells[:, 0]] = True
# Пустоту между островками заливаем ближайшим цветом, чтобы на швах не было полос.
near_y, near_x = distance_transform_edt(~filled, return_distances=False, return_indices=True)
sheet = sheet[near_y, near_x]
Image.fromarray((sheet[::-1] * 255).round().astype('u1')).save(OUT + '.jpg', quality=88)
if MESH:
    smooth = np.array([v.normal[:] for v in source.data.vertices], 'f4')
    corner = np.empty(len(source.data.loops), 'i4')
    source.data.loops.foreach_get('vertex_index', corner)
    walls = tri_points(source.data)
bpy.data.objects.remove(source)
if old_uv in body.data.uv_layers:
    body.data.uv_layers.remove(body.data.uv_layers[old_uv])

# Скелет.
arm = bpy.data.armatures.new('rig')
rig = bpy.data.objects.new('rig', arm)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')


def bone(name, head, tail, parent=None):
    b = arm.edit_bones.new(name)
    b.head, b.tail = head, tail
    if parent:
        b.parent = arm.edit_bones[parent]


m = {k: joint(k, v) for k, v in MID.items()}
for a, b, p in (('hips', 'spine', None), ('spine', 'chest', 'hips'), ('chest', 'neck', 'spine'), ('neck', 'head', 'chest'), ('head', 'top', 'neck')):
    bone(a, m[a], m[b], p)
for tag, side in (('R', 1), ('L', -1)):
    j = {k: joint(k, v, side) for k, v in LIMB.items()}
    f = {k: [joint(k, p, side) for p in v] for k, v in FINGERS.items()}
    bone(f'clav{tag}', j['clav'], j['upper'], 'chest')
    bone(f'upper{tag}', j['upper'], j['fore'], f'clav{tag}')
    bone(f'fore{tag}', j['fore'], j['hand'], f'upper{tag}')
    bone(f'hand{tag}', j['hand'], (f['middle'][0] + f['ring'][0]) / 2, f'fore{tag}')
    bone(f'thigh{tag}', j['thigh'], j['shin'], 'hips')
    bone(f'shin{tag}', j['shin'], j['foot'], f'thigh{tag}')
    bone(f'foot{tag}', j['foot'], j['toe'], f'shin{tag}')
    for k, pts in f.items():
        parent = f'hand{tag}'
        for i in range(len(pts) - 1):
            bone(f'{k}{i + 1}{tag}', pts[i], pts[i + 1], parent)
            parent = f'{k}{i + 1}{tag}'
bpy.ops.object.mode_set(mode='OBJECT')

bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
bare = [v.index for v in body.data.vertices if not v.groups]
print('вершин без веса:', len(bare))

# Таз и подмышки гнутся сильно: там веса размываем по соседям, чтобы сгиб был круглым.
n = len(body.data.vertices)
W = np.zeros((n, len(body.vertex_groups)), 'f4')
for v in body.data.vertices:
    for g in v.groups:
        W[v.index, g.group] = g.weight
edges = np.array([e.vertices[:] for e in body.data.edges])
at = np.array([v.co[:] for v in body.data.vertices])
hx, h0, h1 = SOFT['hip']
ax, a0, a1 = SOFT['armpit']
side = np.abs(at[:, 0])
soft = ((side < hx) & (at[:, 2] > h0) & (at[:, 2] < h1)) | ((np.abs(side - ax) < 0.06) & (at[:, 2] > a0) & (at[:, 2] < a1))
count = np.bincount(edges.ravel(), minlength=n)[:, None]
rounds = 14
if MESH:
    # На частой сетке жёсткий край размытой области виден изломом, а то же число проходов размывает уже.
    def fade(v, lo, hi, w=0.05):
        return np.clip(np.minimum(v - lo, hi - v) / w + 1, 0, 1)

    hip = fade(side, -1, hx) * fade(at[:, 2], h0, h1)
    arm_pit = fade(side, ax - 0.06, ax + 0.06) * fade(at[:, 2], a0, a1)
    force = 0.6 * np.maximum(hip, arm_pit)[:, None]
    soft = force[:, 0] > 0
    step = np.median(np.linalg.norm(at[edges[:, 0]] - at[edges[:, 1]], axis=1)[soft[edges].all(1)])
    rounds = int(np.clip(14 * (0.025 / step) ** 2, 14, 150))
    print('размытие весов, проходов:', rounds)
for _ in range(rounds):
    near_sum = np.zeros_like(W)
    np.add.at(near_sum, edges[:, 0], W[edges[:, 1]])
    np.add.at(near_sum, edges[:, 1], W[edges[:, 0]])
    W[soft] = ((1 - force) * W + force * near_sum / count if MESH else 0.4 * W + 0.6 * near_sum / count)[soft]
for i in np.where(soft)[0]:
    for g in np.where(W[i] > 0.004)[0]:
        body.vertex_groups[int(g)].add([int(i)], float(W[i, g]), 'REPLACE')

# Узел пояса Айаала: в исходнике его нет, а камера смотрит в спину.
uv = body.data.uv_layers.active.data
white = min(body.data.polygons, key=lambda p: (p.center - Vector((0, 0.11, 0.11))).length)
spot = sum((uv[l].uv for l in white.loop_indices), Vector((0, 0))) / 3
back = tree.ray_cast(Vector((0, 1, 0.105)), Vector((0, -1, 0)))[0].y


def strip(path, width, thick):
    """Лента вдоль пути: замкнутая коробочка из колец по четыре точки."""
    vs, fs = [], []
    for i, (p, w) in enumerate(zip(path, width)):
        p = Vector(p)
        d = (Vector(path[min(i + 1, len(path) - 1)]) - Vector(path[max(i - 1, 0)])).normalized()
        n = Vector((0, 1, 0))
        s = d.cross(n).normalized() * w / 2
        n = s.cross(d).normalized() * thick / 2
        vs += [p - s - n, p + s - n, p + s + n, p - s + n]
        if i:
            o = (i - 1) * 4
            fs += [(o + k, o + (k + 1) % 4, o + 4 + (k + 1) % 4, o + 4 + k) for k in range(4)]
    e = len(vs) - 4
    return vs, fs + [(3, 2, 1, 0), (e, e + 1, e + 2, e + 3)]


extra = []
for s in (1, -1) if SPEC['sash_knot'] else ():
    path = [(0.0, back + 0.012, 0.105), (s * 0.03, back + 0.022, 0.082), (s * 0.052, back + 0.034, 0.035), (s * 0.066, back + 0.046, -0.02), (s * 0.072, back + 0.05, -0.06)]
    v, f = strip(path, [0.026, 0.036, 0.046, 0.052, 0.05], 0.009)
    me = bpy.data.meshes.new('tail')
    me.from_pydata(v, [], f)
    extra.append(bpy.data.objects.new('tail', me))
knot = None
if SPEC['sash_knot']:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=1, location=(0, back + 0.012, 0.105))
    knot = bpy.context.object
    knot.scale = (0.03, 0.02, 0.029)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    extra.append(knot)
for o in extra:
    if o.name not in scene.collection.objects:
        scene.collection.objects.link(o)
    for layer in list(o.data.uv_layers):
        o.data.uv_layers.remove(layer)
    layer = o.data.uv_layers.new(name=body.data.uv_layers.active.name)
    for l in layer.data:
        l.uv = spot
    o.vertex_groups.new(name='hips').add(range(len(o.data.vertices)), 1.0, 'REPLACE')
    if o is not knot:
        bpy.context.view_layer.objects.active = o
        bev = o.modifiers.new('b', 'BEVEL')
        bev.width = 0.003
        bpy.ops.object.modifier_apply(modifier='b')
        for l in o.data.uv_layers.active.data:
            l.uv = spot
bpy.ops.object.select_all(action='DESELECT')
for o in (*extra, body):
    o.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()
if 'custom_normal' in body.data.attributes:
    body.data.attributes.remove(body.data.attributes['custom_normal'])
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)

if MESH:
    # Нормали с подробного исходника: граница света и тени ровная, сколько бы треугольников ни осталось.
    normals = []
    for v in body.data.vertices:
        at, _, face, far = tree.find_nearest(v.co)
        k = bary(np.array([at[:]]), walls[face][None])[0].clip(0, 1)
        n = Vector((k[:, None] * smooth[corner[face * 3:face * 3 + 3]]).sum(0))
        # Узла пояса в исходнике нет, а в щелях ближайшей бывает чужая стенка: там остаётся своя нормаль.
        normals.append(n.normalized() if far < 0.006 and n.dot(v.normal) > 0.2 * n.length > 0 else v.normal.copy())
    body.data.normals_split_custom_set_from_vertices(normals)

mat = bpy.data.materials.new('body')
body.data.materials.clear()
body.data.materials.append(mat)
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
rig.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT + '.glb', export_format='GLB', use_selection=True, export_animations=False,
    export_skins=True, export_def_bones=False, export_image_format='NONE', export_tangents=False,
)
print('готово:', len(body.data.polygons), 'полигонов,', len(arm.bones), 'костей')
