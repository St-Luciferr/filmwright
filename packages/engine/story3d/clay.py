"""Shapes and materials every set and character is made from."""
import math
import bpy
from mathutils import Vector


def _nodes(m):
    m.use_nodes = True
    return m.node_tree.nodes, m.node_tree.links


def clay(name, colour, rough=0.65, bump=0.1, scale=9, emit=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    n, l = _nodes(m)
    b = next(x for x in n if x.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*colour, 1)
        b.inputs["Emission Strength"].default_value = emit
    if bump:
        co, noise, bp = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeTexNoise"), n.new("ShaderNodeBump")
        noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = scale, 3
        bp.inputs["Strength"].default_value, bp.inputs["Distance"].default_value = min(1, bump * 3), 0.03
        l.new(co.outputs["Object"], noise.inputs["Vector"])
        l.new(noise.outputs[0], bp.inputs["Height"])
        l.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def glow(name, colour, strength=1):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    n, l = _nodes(m)
    n.clear()
    e, out = n.new("ShaderNodeEmission"), n.new("ShaderNodeOutputMaterial")
    e.inputs[0].default_value, e.inputs[1].default_value = (*colour, 1), strength
    l.new(e.outputs[0], out.inputs[0])
    return m


def blend(name, stops, by="height", rough=0.9, noise=0.0, scale=1.0):
    """A material whose colour follows height (world z) or slope (1 is flat), with a ragged edge."""
    m = bpy.data.materials.new(name)
    n, l = _nodes(m)
    b = next(x for x in n if x.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = rough
    geo, sep, ramp, mr = n.new("ShaderNodeNewGeometry"), n.new("ShaderNodeSeparateXYZ"), n.new("ShaderNodeValToRGB"), n.new("ShaderNodeMapRange")
    lo, hi = stops[0][0], stops[-1][0]
    mr.inputs[1].default_value, mr.inputs[2].default_value = lo, hi
    l.new(geo.outputs["Position" if by == "height" else "Normal"], sep.inputs[0])
    value = sep.outputs[2]
    if noise:
        tex, add, mul = n.new("ShaderNodeTexNoise"), n.new("ShaderNodeMath"), n.new("ShaderNodeMath")
        tex.inputs["Scale"].default_value = scale
        mul.operation = "MULTIPLY_ADD"
        mul.inputs[1].default_value, mul.inputs[2].default_value = noise * 2, -noise
        l.new(geo.outputs["Position"], tex.inputs["Vector"])
        l.new(tex.outputs[0], mul.inputs[0])
        l.new(value, add.inputs[0])
        l.new(mul.outputs[0], add.inputs[1])
        value = add.outputs[0]
    l.new(value, mr.inputs[0])
    l.new(mr.outputs[0], ramp.inputs[0])
    el = ramp.color_ramp.elements
    while len(el) < len(stops):
        el.new(0.5)
    for e, (at, colour) in zip(el, stops):
        e.position, e.color = (at - lo) / (hi - lo), (*colour, 1)
    l.new(ramp.outputs[0], b.inputs["Base Color"])
    return m


def mesh(name, verts, faces, mat=None, parent=None, smooth=True):
    d = bpy.data.meshes.new(name)
    d.from_pydata(verts, [], faces)
    d.update()
    if smooth:
        d.polygons.foreach_set("use_smooth", [True] * len(d.polygons))
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    for m in mat if isinstance(mat, (list, tuple)) else [mat]:
        if m:
            d.materials.append(m)
    o.parent = parent
    return o


def ball(name, r, mat, parent=None, at=(0, 0, 0), shape=None, seg=28, rings=18, keep=None, rot=(0, 0, 0)):
    r = (r,) * 3 if isinstance(r, (int, float)) else r
    verts, faces = [], []
    for i in range(rings + 1):
        a = math.pi * i / rings
        for j in range(seg):
            b = 2 * math.pi * j / seg
            p = (math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), math.cos(a))
            p = shape(*p) if shape else p
            verts.append((p[0] * r[0], p[1] * r[1], p[2] * r[2]))
    for i in range(rings):
        if keep and i >= rings * keep:
            break
        for j in range(seg):
            k = (j + 1) % seg
            faces.append((i * seg + j, (i + 1) * seg + j, (i + 1) * seg + k, i * seg + k))
    o = mesh(name, verts, faces, mat, parent)
    o.location, o.rotation_euler = at, rot
    return o


def box(name, size, at, mat, parent=None, bevel=0.03, rot=(0, 0, 0)):
    x, y, z = (s / 2 for s in size)
    v = [(a * x, b * y, c * z) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
    o = mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat, parent, smooth=False)
    o.location, o.rotation_euler = at, rot
    if bevel:
        m = o.modifiers.new("soft", "BEVEL")
        m.width, m.segments = bevel, 3
    return o


def empty(name, parent=None, at=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.parent, o.location = parent, at
    return o


def again(o, at, rot=(0, 0, 0), scale=1, parent=None):
    """The same mesh once more: costs almost nothing."""
    c = o.copy()
    bpy.context.scene.collection.objects.link(c)
    c.parent, c.location, c.rotation_euler = parent, at, rot
    c.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale
    return c


class Tube:
    """A bent, tapered limb whose shape is set anew for each frame."""
    def __init__(self, name, mat, rings=14, seg=16, parent=None):
        self.n, self.seg = rings, seg
        faces = [(i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j) for i in range(rings + 3) for j in range(seg)]
        self.o = mesh(name, [(0, 0, 0)] * ((rings + 4) * seg), faces, mat, parent)

    def through(self, a, b, c, widths, soft=0.4):
        """From a to c by way of the joint b. widths: at the start, the joint and the end."""
        a, b, c = Vector(a), Vector(b), Vector(c)
        m, pts, r = 2 * b - (a + c) / 2, [], []
        for i in range(self.n):
            k = i / (self.n - 1)
            hard = a.lerp(b, k * 2) if k < 0.5 else b.lerp(c, k * 2 - 1)
            pts.append(hard.lerp((1 - k) ** 2 * a + 2 * (1 - k) * k * m + k * k * c, soft))
            r.append(widths[0] + (widths[1] - widths[0]) * k * 2 if k < 0.5 else widths[1] + (widths[2] - widths[1]) * (k * 2 - 1))
        self.along(pts, r)

    def along(self, pts, r):
        first, last = (pts[0] - pts[1]).normalized(), (pts[-1] - pts[-2]).normalized()
        pts = [pts[0] + first * r[0] * 0.7, pts[0] + first * r[0] * 0.5] + list(pts) + [pts[-1] + last * r[-1] * 0.5, pts[-1] + last * r[-1] * 0.7]
        r = [r[0] * 0.02, r[0] * 0.72] + list(r) + [r[-1] * 0.72, r[-1] * 0.02]
        out, side = [], None
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            if side is None:
                side = t.cross(Vector((0.13, 1, 0.21))).normalized()
            side = (side - t * side.dot(t)).normalized()
            up = t.cross(side)
            for j in range(self.seg):
                q = 2 * math.pi * j / self.seg
                out.extend(p + side * math.cos(q) * r[i] + up * math.sin(q) * r[i])
        self.o.data.vertices.foreach_set("co", out)
        self.o.data.update()


def light(kind, name, at, aim, colour, power, size=1.0):
    d = bpy.data.lights.new(name, kind)
    d.color, d.energy = colour, power
    if kind == "AREA":
        d.size = size
    elif kind == "SUN":
        d.angle = math.radians(size)
    else:
        d.shadow_soft_size = size
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    o.location = at
    o.rotation_euler = (Vector(aim) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    return o
