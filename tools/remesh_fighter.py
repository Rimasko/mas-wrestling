"""Модель из Meshy → новая сетка бойца: рабочий .blend, который можно править руками.

pip install bpy numpy pillow scipy
python tools/remesh_fighter.py исходник.glb ayaal рабочий.blend
Суставы берёт из tools/fighters/ayaal.json. В .blend два объекта: source (исходник) и game (сетка для игры).
Дальше: python tools/build_fighter.py исходник.glb …/ayaal --mesh рабочий.blend
"""
import json
import math
import sys
from pathlib import Path

import bpy
import bmesh  # появляется только после bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.spatial import cKDTree

SRC, NAME, OUT = sys.argv[1:4]
SPEC = json.loads((Path(__file__).parent / 'fighters' / f'{NAME}.json').read_text())
MID, LIMB, DEPTH = SPEC['mid'], SPEC['limb'], SPEC['depth']

# Сколько треугольников достаётся частям тела; hand и foot — на обе стороны сразу.
# arm и leg — (точек в кольце, колец): конечности строятся заново.
BUDGET = {'face': 2600, 'hair': 2430, 'hand': 4600, 'shoulder': 2700, 'pelvis': 2200, 'trunk': 1700, 'foot': 900, 'arm': (18, 20), 'leg': (22, 20)}
# Какую долю кости занимают кольца: выше — плечо и таз, ниже — кисть и стопа.
SPAN = {'arm': (0.56, 0.86), 'leg': (0.5, 0.86), **{k: tuple(v) for k, v in SPEC.get('span', {}).items()}}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
scene = bpy.context.scene
source = next(o for o in scene.objects if o.type == 'MESH')
bpy.context.view_layer.objects.active = source
source.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=1e-6)
bpy.ops.object.mode_set(mode='OBJECT')
source.name = 'source'
tree = BVHTree.FromObject(source, bpy.context.evaluated_depsgraph_get())


def joint(name, side):
    x, z = LIMB[name]
    if name in DEPTH:
        return Vector((x * side, DEPTH[name], z))
    a = tree.ray_cast(Vector((x * side, -1, z)), Vector((0, 1, 0)))[0]
    b = tree.ray_cast(Vector((x * side, 1, z)), Vector((0, -1, 0)))[0]
    return Vector((x * side, (a.y + b.y) / 2, z))


class Limb:
    """Ось конечности из двух костей: точка и направление по длине от верхнего сустава."""

    def __init__(self, names, span, side):
        self.a, self.b, self.c = (joint(n, side) for n in names)
        self.len = (self.b - self.a).length, (self.c - self.b).length
        self.start, self.stop = span[0] * self.len[0], self.len[0] + span[1] * self.len[1]

    def at(self, t):
        u, v = (self.b - self.a).normalized(), (self.c - self.b).normalized()
        p = self.a + u * t if t < self.len[0] else self.b + v * (t - self.len[0])
        # У сустава плоскость кольца плавно поворачивает: рёбра идут поперёк сгиба.
        k = min(1, max(0, (t - self.len[0]) / 0.12 + 0.5))
        return p, u.lerp(v, k * k * (3 - 2 * k)).normalized()

    def rings(self, count, points):
        """Кольца по поверхности исходника, у сустава втрое чаще."""
        # До кромок оставляем около ширины кольца: в узкой щели шов состоял бы из игл, а игла даёт лишний контур.
        gap = 0.4 / points
        t = np.linspace(self.start + gap, self.stop - gap, 2000)
        dense = np.cumsum(1 + 2.2 * np.exp(-((t - self.len[0]) / 0.05) ** 2))
        out = []
        for want in np.linspace(dense[0], dense[-1], count):
            p, d = self.at(float(np.interp(want, dense, t)))
            # Ось кости проходит не посередине мяса: центр кольца уточняем.
            for _ in range(3):
                ring = self.ring(p, d, points)
                p = sum(ring, Vector()) / points
            out.append(ring)
        return out

    @staticmethod
    def ring(p, d, points):
        s = d.cross(Vector((0, 1, 0))).normalized()
        n = s.cross(d)
        out = []
        for i in range(points):
            a = 2 * math.pi * i / points
            hit = tree.ray_cast(p, s * math.cos(a) + n * math.sin(a), 0.2)[0]
            if hit is None:
                raise SystemExit(f'кольцо не нашло поверхность у {p[:]}')
            out.append(hit)
        return out


LIMBS = [(kind, Limb(names, SPAN[kind], side))
         for kind, names in (('arm', ('upper', 'fore', 'hand')), ('leg', ('thigh', 'shin', 'foot')))
         for side in (1, -1)]


def cut(bm, limb):
    """Вырезает середину конечности и возвращает две кромки: верхнюю и нижнюю."""
    edges = set()
    for t in (limb.start, limb.stop):
        p, d = limb.at(t)
        got = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=p, plane_no=d, dist=1e-7)
        edges |= {e for e in got['geom_cut'] if isinstance(e, bmesh.types.BMEdge)}
    bm.faces.ensure_lookup_table()
    mid = limb.b
    todo = [min(bm.faces, key=lambda f: (f.calc_center_median() - mid).length)]
    seen = set(todo)
    while todo:
        for e in todo.pop().edges:
            if e in edges:
                continue
            for f in e.link_faces:
                if f not in seen:
                    seen.add(f)
                    todo.append(f)
    if len(seen) > len(bm.faces) * 0.4:
        raise SystemExit('вырез конечности ушёл в тело: поправь span в разметке')
    bmesh.ops.delete(bm, geom=list(seen), context='FACES')


def holes(bm):
    """Кромки сетки, каждая — список рёбер."""
    left, out = {e for e in bm.edges if e.is_boundary}, []
    while left:
        loop, todo = [], [left.pop()]
        while todo:
            e = todo.pop()
            loop.append(e)
            for v in e.verts:
                for n in v.link_edges:
                    if n in left:
                        left.remove(n)
                        todo.append(n)
        out.append(loop)
    return out


def ends(*loops):
    return {v for loop in loops for e in loop for v in e.verts}


def region(p):
    """Часть тела по положению точки."""
    x, y, z = abs(p[0]), p[1], p[2]
    if x > abs(LIMB['hand'][0]) - 0.07 and z < LIMB['fore'][1]:
        return 'hand'
    if z < LIMB['shin'][1]:
        return 'foot'
    if z > MID['neck'] + 0.02:
        return 'face' if y < 0.0 and z < MID['head'] + 0.18 else 'hair'
    if x > abs(LIMB['upper'][0]) - 0.1 and z > MID['chest'] - 0.02:
        return 'shoulder'
    return 'pelvis' if z < MID['spine'] - 0.02 else 'trunk'


def simplify(o, budget):
    """Упрощает части тела по очереди: у каждой свой запас, остальные в это время не трогаются."""
    for name in ('hair', 'face', 'hand', 'shoulder', 'pelvis', 'trunk', 'foot'):
        me = o.data
        tag = np.array([region(v.co) == name for v in me.vertices])
        has = sum(1 for p in me.polygons if sum(tag[v] for v in p.vertices) >= 2)
        if has <= budget[name]:
            continue
        g = o.vertex_groups.new(name='part')
        g.add(np.where(tag)[0].tolist(), 1.0, 'REPLACE')
        mod = o.modifiers.new('d', 'DECIMATE')
        mod.vertex_group = 'part'
        mod.vertex_group_factor = 1.0
        mod.ratio = 1 - (has - budget[name]) / len(me.polygons)
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier='d')
        o.vertex_groups.remove(o.vertex_groups['part'])


def rims():
    """Резкие края исходника (кромка одежды, складки): точки, где соседние грани расходятся больше чем на 35°."""
    me = source.data
    normal = np.empty(len(me.polygons) * 3, 'f4')
    me.polygons.foreach_get('normal', normal)
    edge = np.empty(len(me.loops), 'i4')
    me.loops.foreach_get('edge_index', edge)
    order = np.argsort(edge, kind='stable')
    same = np.where(edge[order][:-1] == edge[order][1:])[0]
    normal = normal.reshape(-1, 3)
    a, b = normal[order[same] // 3], normal[order[same + 1] // 3]
    sharp = edge[order[same]][(a * b).sum(1) < math.cos(math.radians(35))]
    ends_ = np.empty(len(me.edges) * 2, 'i4')
    me.edges.foreach_get('vertices', ends_)
    co = np.empty(len(me.vertices) * 3, 'f4')
    me.vertices.foreach_get('co', co)
    return cKDTree(co.reshape(-1, 3)[ends_.reshape(-1, 2)[sharp, 0]])


def relax(bm, parts):
    """Расправляет узкие и сложенные треугольники: точки расходятся ровнее и садятся обратно на исходник."""
    rim = rims()
    free = [v for v in bm.verts if region(v.co) in parts and not v.is_boundary and rim.query(v.co)[0] > 0.012]
    print('выравниваем точек:', len(free), 'у кромок закреплено рядом с', rim.n)
    inside = set(free)
    for _ in range(12):
        faces = [f for f in bm.faces if all(v in inside for v in f.verts)]
        edges = {e for f in faces for e in f.edges if all(n in inside for n in e.verts)}
        bmesh.ops.beautify_fill(bm, faces=faces, edges=list(edges), method='ANGLE')
        bm.normal_update()
        moved = []
        for v in free:
            to = v.co.lerp(sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges), 0.5)
            at, normal, _, _ = tree.find_nearest(to)
            # У подмышки ближайшей бывает стенка руки: туда не прыгаем.
            if normal.dot(v.normal) > 0.3:
                moved.append((v, at))
        for v, at in moved:
            v.co = at


base = bmesh.new()
base.from_mesh(source.data)
for _, limb in LIMBS:
    cut(base, limb)
# Мелкие осколки внутри тела и между пальцами кости не нужны.
for f in base.faces:
    f.tag = False
base.verts.ensure_lookup_table()
seen = set()
for v in base.verts:
    if v in seen:
        continue
    part, todo = {v}, [v]
    while todo:
        for e in todo.pop().link_edges:
            for w in e.verts:
                if w not in part:
                    part.add(w)
                    todo.append(w)
    seen |= part
    if len(part) < 2000:
        for w in part:
            w.tag = True
    else:
        for w in part:
            w.tag = False
scrap = [v for v in base.verts if v.tag]
print('осколков, точек:', len(scrap))
bmesh.ops.delete(base, geom=scrap, context='VERTS')

me = bpy.data.meshes.new('game')
base.to_mesh(me)
o = bpy.data.objects.new('game', me)
scene.collection.objects.link(o)
simplify(o, BUDGET)
bm = bmesh.new()
bm.from_mesh(me)
relax(bm, {'shoulder', 'pelvis', 'trunk'})
edge = [(l, sum((v.co for e in l for v in e.verts), Vector()) / (2 * len(l))) for l in holes(bm)]
print('кромок:', len(edge), [len(l) for l, _ in edge])
for kind, limb in LIMBS:
    points, count = BUDGET[kind]
    rings = [[bm.verts.new(p) for p in r] for r in limb.rings(count, points)]
    for a, b in zip(rings, rings[1:]):
        for i in range(points):
            j = (i + 1) % points
            bm.faces.new((a[i], a[j], b[j], b[i]))
    for ring, t in ((rings[0], limb.start), (rings[-1], limb.stop)):
        mine = min(edge, key=lambda e: (e[1] - limb.at(t)[0]).length)[0]
        loop = [bm.edges.get((ring[i], ring[(i + 1) % points])) for i in range(points)]
        seam = bmesh.ops.bridge_loops(bm, edges=mine + loop)['faces']
        bmesh.ops.triangulate(bm, faces=[f for f in seam if len(f.verts) > 3])
        rim = ends(mine, loop)
        seam = [f for f in bm.faces if f.is_valid and rim.issuperset(f.verts)]
        inner = {e for f in seam for e in f.edges} - set(mine) - set(loop)
        bmesh.ops.beautify_fill(bm, faces=seam, edges=list(inner), method='ANGLE')
# Остались только дырки самого исходника.
rest = [e for e in bm.edges if e.is_boundary]
if rest:
    bmesh.ops.holes_fill(bm, edges=rest, sides=0)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3], quad_method='SHORT_EDGE')
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
print('треугольников:', len(bm.faces), 'открытых рёбер:', sum(e.is_boundary for e in bm.edges), 'лишних граней на ребре:', sum(len(e.link_faces) > 2 for e in bm.edges))
bm.to_mesh(me)
bm.free()
me.materials.clear()
me.shade_smooth()

bpy.ops.wm.save_as_mainfile(filepath=str(Path(OUT).resolve()), compress=True)
