"""What a shot of a 3D film is built with (ADR-0038). `FILM.md` says how to use it.

A shot is a file with `build(f)`. It makes shapes, lights and movement with `f`, or with bpy
directly. Everything that moves is keyframes, so that the camera can blur it.
"""
import math
import random
import bpy
from mathutils import Euler, Matrix, Vector
from clay import mesh

TAU = 2 * math.pi


def rgb(c):
    """A colour as light: "#d8a13a", or three numbers that are light already."""
    if not isinstance(c, str):
        return tuple(c)[:3]
    h = c.lstrip("#")
    if len(h) != 6:
        raise ValueError(f'"{c}" is not a colour. Write it as "#d8a13a".')
    v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v)


def smooth(k):
    k = max(0.0, min(1.0, k))
    return k * k * (3 - 2 * k)


# ── materials ────────────────────────────────────────────────────────────────

class Nodes:
    """A few words for building materials out of nodes."""
    def __init__(self, tree):
        self.n, self.l, self._at = tree.nodes, tree.links, None

    def put(self, socket, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.l.new(v, socket)
        elif isinstance(v, tuple) and len(v) == 3 and socket.type == "RGBA":
            socket.default_value = (*v, 1)
        else:
            socket.default_value = v

    def math(self, op, a, b=0.0, c=None):
        q = self.n.new("ShaderNodeMath")
        q.operation = op
        for i, v in enumerate((a, b) if c is None else (a, b, c)):
            self.put(q.inputs[i], v)
        return q.outputs[0]

    def step(self, v, lo, hi, a=0.0, b=1.0):
        q = self.n.new("ShaderNodeMapRange")
        q.interpolation_type = "SMOOTHSTEP"
        for i, x in enumerate((v, lo, hi, a, b)):
            self.put(q.inputs[i], x)
        return q.outputs[0]

    def mix(self, k, a, b):
        q = self.n.new("ShaderNodeMix")
        q.data_type = "RGBA"
        for i, v in ((0, k), (6, a), (7, b)):
            self.put(q.inputs[i], v)
        return q.outputs[2]

    def noise(self, scale, detail=5, rough=0.6, stretch=None):
        """A pattern in the object's own space, different on every object that has the material."""
        if not self._at:
            co, who, add = self.n.new("ShaderNodeTexCoord"), self.n.new("ShaderNodeObjectInfo"), self.n.new("ShaderNodeVectorMath")
            self.l.new(co.outputs["Object"], add.inputs[0])
            self.l.new(self.math("MULTIPLY", who.outputs["Random"], 37.0), add.inputs[1])
            self._at = add.outputs[0]
        v = self._at
        if stretch:
            m = self.n.new("ShaderNodeVectorMath")
            m.operation = "MULTIPLY"
            m.inputs[1].default_value = stretch
            self.l.new(v, m.inputs[0])
            v = m.outputs[0]
        t = self.n.new("ShaderNodeTexNoise")
        self.l.new(v, t.inputs["Vector"])
        t.inputs["Scale"].default_value, t.inputs["Detail"].default_value, t.inputs["Roughness"].default_value = scale, detail, rough
        return t.outputs[0]

    def bump(self, height, strength, distance):
        q = self.n.new("ShaderNodeBump")
        q.inputs["Strength"].default_value, q.inputs["Distance"].default_value = strength, distance
        self.l.new(height, q.inputs["Height"])
        return q.outputs["Normal"]


def _surface(name):
    """A new material, and its surface; or the one there is by that name."""
    m = bpy.data.materials.get(name)
    if m:
        return m, None, None
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, Nodes(m.node_tree), next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED")


METALS = {"steel": ("#c4c6c8", 0.26), "chrome": ("#dfe1e4", 0.06), "aluminium": ("#d6d7d8", 0.34), "iron": ("#6d6b69", 0.48), "gold": ("#f0bd62", 0.20), "brass": ("#cfa457", 0.26), "copper": ("#dc8f6b", 0.25), "bronze": ("#a3713f", 0.34), "gunmetal": ("#3a3d42", 0.36), "titanium": ("#8d8780", 0.36)}


def metal(kind="steel", colour=None, rough=None, wear=0.35, brushed=0.0, size=1.0):
    """Bare metal. `wear` is how much it has been handled, `brushed` how far it is combed one way."""
    if kind not in METALS:
        raise ValueError(f'There is no metal "{kind}". There are {", ".join(METALS)}.')
    c, r = rgb(colour or METALS[kind][0]), METALS[kind][1] if rough is None else rough
    m, q, b = _surface(f"metal {kind} {c} {r} {wear} {brushed} {size}")
    if not q:
        return m
    b.inputs["Metallic"].default_value = 1
    broad, fine = q.noise(3.2 / size, 5, 0.62), q.noise(46 / size, 3, 0.6)
    q.put(b.inputs["Base Color"], q.mix(q.math("MULTIPLY", q.step(broad, 0.35, 0.72), 0.35 * wear + 0.05), c, tuple(x * 0.62 for x in c)))
    q.put(b.inputs["Roughness"], q.math("ADD", max(0.03, r - 0.10 * wear), q.math("MULTIPLY", q.step(broad, 0.30, 0.74), 0.30 * wear)))
    lines = q.noise(60 / size, 2, 0.5, (1, 1, 0.012)) if brushed else fine
    q.put(b.inputs["Normal"], q.bump(lines, 0.05 * wear + 0.28 * brushed, 0.0016 * size))
    return m


def paint(colour, rough=0.32, coat=0.5, flake=0.0, wear=0.15, size=1.0):
    """Lacquer over a body. `flake` makes it metallic, as on a car."""
    c = rgb(colour)
    m, q, b = _surface(f"paint {c} {rough} {coat} {flake} {wear} {size}")
    if not q:
        return m
    broad = q.noise(4 / size)
    q.put(b.inputs["Base Color"], q.mix(q.step(broad, 0.3, 0.75), c, tuple(x * (1 - 0.25 * wear) for x in c)))
    q.put(b.inputs["Roughness"], q.math("ADD", rough, q.math("MULTIPLY", q.step(broad, 0.35, 0.75), 0.22 * wear)))
    b.inputs["Metallic"].default_value, b.inputs["Coat Weight"].default_value, b.inputs["Coat Roughness"].default_value = 0.75 * flake, coat, 0.05
    if flake:
        q.put(b.inputs["Normal"], q.bump(q.noise(420 / size, 1), 0.12 * flake, 0.0008 * size))
    return m


def plastic(colour, rough=0.42, grain=0.3, size=1.0):
    c = rgb(colour)
    m, q, b = _surface(f"plastic {c} {rough} {grain} {size}")
    if q:
        q.put(b.inputs["Base Color"], c)
        q.put(b.inputs["Roughness"], q.math("ADD", rough - 0.05, q.math("MULTIPLY", q.noise(5 / size), 0.12)))
        q.put(b.inputs["Normal"], q.bump(q.noise(170 / size, 2), 0.20 * grain, 0.0012 * size))
    return m


def rubber(colour="#17181a", size=1.0):
    return plastic(colour, 0.78, 0.9, size)


def glass(colour="#ffffff", rough=0.0, thin=False):
    """Clear glass, which bends what is behind it. `thin` for a pane, a lens cover or a watch glass: it only shines."""
    c = rgb(colour)
    m, q, b = _surface(f"glass {c} {rough} {thin}")
    if not q:
        return m
    if thin:                                    # nothing but what it reflects, more of it at a slant
        out = next(x for x in q.n if x.type == "OUTPUT_MATERIAL")
        shine, clear, both, edge = (q.n.new(x) for x in ("ShaderNodeBsdfAnisotropic", "ShaderNodeBsdfTransparent", "ShaderNodeMixShader", "ShaderNodeFresnel"))
        edge.inputs["IOR"].default_value, shine.inputs["Roughness"].default_value = 1.45, 0.14 + rough
        q.put(clear.inputs[0], c)
        # Coated, as watches and lenses are: a lamp in bare glass is a white patch with a hard edge.
        q.put(both.inputs[0], q.math("MINIMUM", q.math("MULTIPLY", edge.outputs[0], 0.3), 0.2))
        q.l.new(clear.outputs[0], both.inputs[1])
        q.l.new(shine.outputs[0], both.inputs[2])
        q.l.new(both.outputs[0], out.inputs["Surface"])
        m.surface_render_method, m.use_transparent_shadow, m.use_backface_culling = "BLENDED", True, True
        return m
    q.put(b.inputs["Base Color"], c)
    b.inputs["Transmission Weight"].default_value, b.inputs["Roughness"].default_value, b.inputs["IOR"].default_value = 1, rough, 1.45
    m.use_raytrace_refraction = True
    return m


def cloth(colour, weave=1.0, size=1.0):
    c = rgb(colour)
    m, q, b = _surface(f"cloth {c} {weave} {size}")
    if q:
        a, w = q.noise(260 / size, 2, 0.6, (1, 0.06, 1)), q.noise(260 / size, 2, 0.6, (0.06, 1, 1))
        both = q.math("ADD", a, w)
        q.put(b.inputs["Base Color"], q.mix(q.step(both, 0.8, 1.2), tuple(x * 0.72 for x in c), c))
        q.put(b.inputs["Normal"], q.bump(both, 0.45 * weave, 0.002 * size))
        b.inputs["Roughness"].default_value, b.inputs["Sheen Weight"].default_value = 0.88, 0.35
    return m


def wood(colour="#7a4a28", dark="#3b2212", rough=0.45, size=1.0):
    """Grain runs along the object's own x."""
    a, d = rgb(colour), rgb(dark)
    m, q, b = _surface(f"wood {a} {d} {rough} {size}")
    if q:
        grain, fine = q.noise(9 / size, 6, 0.62, (0.10, 1, 1)), q.noise(80 / size, 3, 0.6, (0.03, 1, 1))
        rings = q.math("FRACT", q.math("MULTIPLY", grain, 7.0))
        k = q.math("ADD", q.math("MULTIPLY", q.step(rings, 0.15, 0.9), 0.62), q.math("MULTIPLY", fine, 0.45))
        q.put(b.inputs["Base Color"], q.mix(k, d, a))
        q.put(b.inputs["Roughness"], q.math("ADD", rough - 0.08, q.math("MULTIPLY", fine, 0.25)))
        q.put(b.inputs["Normal"], q.bump(k, 0.16, 0.002 * size))
    return m


def stone(colour="#8b8781", rough=0.86, bumps=1.0, size=1.0):
    """Rock, concrete, plaster, soil: by its colour and how rough it is."""
    c = rgb(colour)
    m, q, b = _surface(f"stone {c} {rough} {bumps} {size}")
    if q:
        broad, fine = q.noise(1.7 / size, 8, 0.66), q.noise(24 / size, 6, 0.7)
        q.put(b.inputs["Base Color"], q.mix(q.step(broad, 0.3, 0.72), tuple(x * 0.52 for x in c), tuple(min(1, x * 1.18) for x in c)))
        b.inputs["Roughness"].default_value = rough
        q.put(b.inputs["Normal"], q.bump(q.math("ADD", broad, q.math("MULTIPLY", fine, 0.35)), 0.55 * bumps, 0.03 * size))
    return m


def soft(colour, depth=0.05, rough=0.5):
    """Wax, skin, fruit, marble, leaves: light goes in and comes out again nearby."""
    c = rgb(colour)
    m, q, b = _surface(f"soft {c} {depth} {rough}")
    if q:
        broad = q.noise(3.5, 6)
        q.put(b.inputs["Base Color"], q.mix(q.step(broad, 0.3, 0.75), c, tuple(x * 0.78 for x in c)))
        b.inputs["Roughness"].default_value, b.inputs["Subsurface Weight"].default_value, b.inputs["Subsurface Scale"].default_value = rough, 1, depth
        q.put(b.inputs["Normal"], q.bump(q.noise(38, 4), 0.10, 0.004))
    return m


def water(colour="#0c3440", waves=0.5, size=1.0):
    c = rgb(colour)
    m, q, b = _surface(f"water {c} {waves} {size}")
    if q:
        q.put(b.inputs["Base Color"], c)
        b.inputs["Roughness"].default_value, b.inputs["IOR"].default_value = 0.05, 1.33
        q.put(b.inputs["Normal"], q.bump(q.math("ADD", q.noise(1.1 / size, 4), q.math("MULTIPLY", q.noise(6 / size, 3), 0.25)), 0.5 * waves, 0.12 * size))
    return m


def glow(colour="#ffd9a0", strength=6.0):
    c = rgb(colour)
    m, q, b = _surface(f"glow {c} {strength}")
    if q:
        q.put(b.inputs["Base Color"], (0.0, 0.0, 0.0))
        q.put(b.inputs["Emission Color"], c)
        b.inputs["Emission Strength"].default_value = strength
    return m


# ── shapes ───────────────────────────────────────────────────────────────────

def tidy(o, at=(0, 0, 0), rot=(0, 0, 0), parent=None, bevel=0.0, sharp=35):
    """Put it in its place, with corners that catch the light. `rot` is in degrees."""
    o.location, o.rotation_euler = at, [math.radians(a) for a in rot]
    if parent:
        o.parent = parent
    if o.type == "MESH":
        o.data.set_sharp_from_angle(angle=math.radians(sharp))
        if bevel:
            m = o.modifiers.new("edges", "BEVEL")
            m.width, m.segments, m.limit_method, m.harden_normals = bevel, 3, "ANGLE", True
    return o


def group(name="group", at=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.location, o.parent = at, parent
    return o


def block(size, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=None, parent=None, name="block"):
    x, y, z = (s / 2 for s in size)
    v = [(a * x, b * y, c * z) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
    o = mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat)
    return tidy(o, at, rot, parent, min(size) * 0.06 if bevel is None else bevel)


def sphere(r, mat, at=(0, 0, 0), squash=(1, 1, 1), parent=None, seg=64, name="sphere"):
    rings = seg // 2
    v = [(0, 0, r)] + [(math.sin(math.pi * i / rings) * math.cos(TAU * j / seg) * r, math.sin(math.pi * i / rings) * math.sin(TAU * j / seg) * r, math.cos(math.pi * i / rings) * r) for i in range(1, rings) for j in range(seg)] + [(0, 0, -r)]
    f = [(0, 1 + j, 1 + (j + 1) % seg) for j in range(seg)]
    f += [(1 + i * seg + j, 1 + (i + 1) * seg + j, 1 + (i + 1) * seg + (j + 1) % seg, 1 + i * seg + (j + 1) % seg) for i in range(rings - 2) for j in range(seg)]
    f += [(len(v) - 1, 1 + (rings - 2) * seg + (j + 1) % seg, 1 + (rings - 2) * seg + j) for j in range(seg)]
    o = mesh(name, v, f, mat)
    o.scale = squash
    return tidy(o, at, parent=parent, sharp=180)


def lathe(profile, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, parent=None, seg=96, sharp=30, name="turned"):
    """Turned round z from (radius, height) pairs, bottom to top: a bottle, a wheel, a lamp, a lens."""
    pts = [(max(0.0, r), z) for r, z in profile]
    v = [(math.cos(TAU * j / seg) * r, math.sin(TAU * j / seg) * r, z) for r, z in pts for j in range(seg)]
    f = [(i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j) for i in range(len(pts) - 1) for j in range(seg)]
    o = mesh(name, v, f, mat)
    import bmesh
    b = bmesh.new()
    b.from_mesh(o.data)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    b.to_mesh(o.data)
    b.free()
    return tidy(o, at, rot, parent, bevel, sharp)


def cylinder(r, height, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=None, parent=None, hole=0.0, seg=96, name="cylinder"):
    """Its middle is at `at`. `hole` is the radius of a hole through it."""
    h = height / 2
    ring = [(hole, -h), (r, -h), (r, h), (hole, h)] + ([(hole, -h)] if hole else [])
    return lathe(ring, mat, at, rot, min(r, height) * 0.05 if bevel is None else bevel, parent, seg, name=name)


def slab(outline, depth, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, parent=None, name="slab"):
    """A flat shape from its (x, y) outline, `depth` thick along z: a gear, a bracket, a leaf, a map."""
    n, h = len(outline), depth / 2
    if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(outline, outline[1:] + outline[:1])) < 0:
        outline = outline[::-1]
    v = [(x, y, z) for z in (-h, h) for x, y in outline]
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return tidy(mesh(name, v, f, mat), at, rot, parent, bevel, 30)


def gear(r, teeth, depth, mat, at=(0, 0, 0), rot=(0, 0, 0), hole=0.25, tooth=None, spokes=0, parent=None, name="gear"):
    """`r` is where it meets the next one. Two gears turn together at speeds that go with 1 / teeth."""
    t = tooth or TAU * r / teeth * 0.36
    out = [((r + (t if k in (1, 2) else -t) * 0.9), (i + (0.02, 0.18, 0.42, 0.58)[k]) / teeth) for i in range(teeth) for k in range(4)]
    n, h = len(out), depth / 2
    inner = [(hole * r, a) for _, a in out]
    p = lambda ra, z: (math.cos(TAU * ra[1]) * ra[0], math.sin(TAU * ra[1]) * ra[0], z)
    v = [p(q, z) for z in (-h, h) for q in out] + [p(q, z) for z in (-h, h) for q in inner]
    f = []
    for i in range(n):
        j = (i + 1) % n
        f += [(i, j, n + j, n + i), (2 * n + j, 2 * n + i, 3 * n + i, 3 * n + j), (n + i, n + j, 3 * n + j, 3 * n + i), (j, i, 2 * n + i, 2 * n + j)]
    o = tidy(mesh(name, v, f, mat), at, rot, parent, min(t, depth) * 0.10, 30)
    if spokes:                                  # a lighter wheel: windows cut out of it
        cut = o.modifiers.new("windows", "BOOLEAN")
        cut.operation = "DIFFERENCE"
        a, b = (hole + 0.14) * r, r - t * 2.4
        many_v, many_f = [], []
        for s in range(spokes):
            half = TAU / spokes * 0.5 - 0.30 / spokes * 1.6
            ring = [(rad, TAU * s / spokes + half * (k / 6 - 1) * (1 if rad == b else 0.72)) for rad in (a, b) for k in range(13)]
            base = len(many_v)
            for z in (-depth, depth):
                many_v += [(math.cos(w) * rad, math.sin(w) * rad, z) for rad, w in ring]
            loop = list(range(13)) + list(range(25, 12, -1))
            many_f += [tuple(base + i for i in loop), tuple(base + 26 + i for i in loop[::-1])]
            many_f += [(base + x, base + 26 + x, base + 26 + y, base + y) for x, y in zip(loop, loop[1:] + loop[:1])]
        k = mesh("windows", many_v, many_f, None, smooth=False)
        k.parent, cut.object = o, k
        # Cut once, now: a cut that stays would be made again for every picture.
        bpy.context.view_layer.update()
        solid = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        o.modifiers.clear()
        o.data = solid
        bpy.data.objects.remove(k)
    return o


def tube(points, r, mat, parent=None, closed=False, seg=16, name="tube"):
    """A round bar, pipe or wire through points. `r` may be a list, one for each point."""
    c = bpy.data.curves.new(name, "CURVE")
    c.dimensions, c.bevel_depth, c.bevel_resolution, c.resolution_u, c.use_fill_caps = "3D", 1, seg // 4, 12, True
    s = c.splines.new("NURBS" if len(points) > 2 else "POLY")
    s.points.add(len(points) - 1)
    for i, p in enumerate(points):
        s.points[i].co, s.points[i].radius = (*p, 1), r[i] if isinstance(r, (list, tuple)) else r
    s.use_endpoint_u, s.order_u, s.use_cyclic_u = not closed, min(4, len(points)), closed
    o = bpy.data.objects.new(name, c)
    bpy.context.scene.collection.objects.link(o)
    c.materials.append(mat)
    o.parent = parent
    return o


def text(words, mat, height=0.2, depth=0.02, at=(0, 0, 0), rot=(90, 0, 0), bevel=0.0, align="CENTER", parent=None):
    """Solid letters, standing up and facing the camera unless turned."""
    c = bpy.data.curves.new("text", "FONT")
    c.body, c.size, c.extrude, c.bevel_depth, c.align_x, c.align_y = words, height, depth / 2, bevel, align, "CENTER"
    o = bpy.data.objects.new("text", c)
    bpy.context.scene.collection.objects.link(o)
    c.materials.append(mat)
    return tidy(o, at, rot, parent)


def again(o, at=None, rot=None, scale=None, parent=None):
    """The same thing once more, with everything that hangs on it. It costs almost nothing."""
    def copy(x, holder):
        c = x.copy()
        bpy.context.scene.collection.objects.link(c)
        c.parent = holder
        for k in x.children:
            copy(k, c).matrix_parent_inverse = k.matrix_parent_inverse.copy()
        return c
    c = copy(o, parent or o.parent)
    if at is not None:
        c.location = at
    if rot is not None:
        c.rotation_euler = [math.radians(a) for a in rot]
    if scale is not None:
        c.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale
    return c


# ── one shot ─────────────────────────────────────────────────────────────────

EASE = {"smooth": ("CUBIC", "EASE_IN_OUT"), "gentle": ("SINE", "EASE_IN_OUT"), "linear": ("LINEAR", "AUTO"), "in": ("CUBIC", "EASE_IN"), "out": ("CUBIC", "EASE_OUT"), "spring": ("BACK", "EASE_OUT"), "drop": ("BOUNCE", "EASE_OUT")}


def curves(o):
    """Every curve of keyframes a thing has."""
    a = o.animation_data and o.animation_data.action
    return [c for layer in a.layers for strip in layer.strips for bag in strip.channelbags for c in bag.fcurves] if a else []


class Film:
    """Given to `build(f)`: how long the shot is, when things are said, the light, the camera and movement."""

    def __init__(self, plan):
        self.seconds, self.fps, self.frames = plan["seconds"], plan["fps"], plan["frames"]
        self.width, self.height, self.tall = plan["width"], plan["height"], plan["height"] > plan["width"]
        self._cues, self.marks, self.filmed = plan["cues"], {}, False
        self.random = random.Random(7)
        self.scene = bpy.context.scene
        self.scene.render.fps = self.fps
        self.scene.frame_start, self.scene.frame_end = 0, self.frames
        self.cam = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        self.scene.collection.objects.link(self.cam)
        self.scene.camera = self.cam
        self.cam.data.clip_start, self.cam.data.clip_end = 0.01, 2000

    def cue(self, name):
        """When something happens, in seconds: from `cues` in film.json."""
        if name not in self._cues:
            raise KeyError(f'There is no cue "{name}" for this shot in film.json. There are: {", ".join(self._cues) or "none"}.')
        return self._cues[name]

    # movement: every one takes [(seconds, value), ...]
    def _keys(self, o, path, keys, ease, index=-1):
        kind, way = EASE[ease] if ease in EASE else (_ for _ in ()).throw(ValueError(f'There is no ease "{ease}". There are {", ".join(EASE)}.'))
        times = [t * self.fps for t, _ in sorted(keys, key=lambda k: k[0])]
        for t, v in keys:
            if index >= 0:
                getattr(o, path)[index] = v
            else:
                setattr(o, path, v)
            o.keyframe_insert(path, index=index, frame=t * self.fps)
        for c in curves(o):
            if c.data_path == path and (index < 0 or c.array_index == index):
                for k in c.keyframe_points:
                    if any(abs(k.co.x - t) < 1e-3 for t in times):
                        k.interpolation, k.easing = kind, way
        return o

    def move(self, o, keys, ease="smooth"):
        """Where it is, beside what it hangs on: [(0, (0, 0, 0)), (2, (0, 0, 1))]."""
        return self._keys(o, "location", keys, ease)

    def turn(self, o, keys, ease="smooth"):
        """How it is turned, in degrees round x, y and z."""
        return self._keys(o, "rotation_euler", [(t, [math.radians(a) for a in v]) for t, v in keys], ease)

    def grow(self, o, keys, ease="smooth"):
        return self._keys(o, "scale", [(t, (v,) * 3 if isinstance(v, (int, float)) else v) for t, v in keys], ease)

    def spin(self, o, per_second, axis="z", start=0.0, stop=None):
        """Turns steadily, `per_second` times each second; minus for the other way."""
        i, end = "xyz".index(axis), self.seconds + 0.5 if stop is None else stop
        from_ = o.rotation_euler[i]
        return self._keys(o, "rotation_euler", [(start, from_), (end, from_ + TAU * per_second * (end - start))], "linear", i)

    def path(self, o, where, turn=None):
        """Anything else: `where(t)` says where it is, and `turn(t)` how it is turned, in degrees."""
        for n in range(-1, self.frames + 2):
            t = n / self.fps
            o.location = where(t)
            o.keyframe_insert("location", frame=n)
            if turn:
                o.rotation_euler = [math.radians(a) for a in turn(t)]
                o.keyframe_insert("rotation_euler", frame=n)
        for c in curves(o):
            for k in c.keyframe_points:
                k.interpolation = "LINEAR"
        return o

    def show(self, o, at=0.0, until=None):
        """In the picture only from `at`, and until `until`: it, and everything that hangs on it."""
        for x in [o, *o.children_recursive]:
            for t, off in ([(0, True)] if at > 0 else []) + [(at, False)] + ([(until, True)] if until is not None else []):
                x.hide_render = off
                x.keyframe_insert("hide_render", frame=round(t * self.fps))
        return o

    def dim(self, thing, keys, ease="smooth"):
        """How bright a light, or a `glow` material, is over time."""
        if isinstance(thing, bpy.types.Material):
            s = next(n for n in thing.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Emission Strength"]
            for t, v in keys:
                s.default_value = v
                s.keyframe_insert("default_value", frame=t * self.fps)
            return thing
        self._keys(thing.data, "energy", keys, ease)
        return thing

    def explode(self, parts, start, end, along=(0, 0, 1), gap=0.3, wait=0.06, back=None):
        """Take something apart: the first part stays, each next one goes further. `back` is (start, end) of putting it together."""
        way = Vector(along).normalized()
        for i, o in enumerate(parts):
            home = o.location.copy()
            away, late = home + way * gap * i, wait * i
            keys = [(start + late, home), (end + late, away)]
            if back:
                keys += [(back[0] + wait * (len(parts) - 1 - i), away), (back[1] + wait * (len(parts) - 1 - i), home)]
            if i:
                self.move(o, keys)

    # what the platform writes beside things
    def mark(self, name, on, at=(0, 0, 0)):
        """A point on something, for a label in film.json to follow. `on` may be a place instead."""
        self.marks[name] = (on, Vector(at)) if isinstance(on, bpy.types.Object) else (None, Vector(on))

    # light
    def look(self, exposure=0.0, contrast="medium", bloom=0.35, vignette=0.25):
        v = self.scene.view_settings
        v.view_transform, v.exposure = "AgX", exposure
        v.look = {"low": "AgX - Base Contrast", "medium": "AgX - Medium High Contrast", "high": "AgX - High Contrast"}[contrast]
        self._lens(bloom, vignette)

    def _lens(self, bloom, vignette):
        t = bpy.data.node_groups.new("lens", "CompositorNodeTree")
        t.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        layers, out = t.nodes.new("CompositorNodeRLayers"), t.nodes.new("NodeGroupOutput")
        image = layers.outputs["Image"]
        if bloom:
            g = t.nodes.new("CompositorNodeGlare")
            g.inputs["Type"].default_value, g.inputs["Quality"].default_value = "Bloom", "Medium"
            g.inputs["Threshold"].default_value, g.inputs["Strength"].default_value, g.inputs["Size"].default_value = 1.2, bloom, 0.55
            t.links.new(image, g.inputs["Image"])
            image = g.outputs["Image"]
        if vignette:
            e, b, m = t.nodes.new("CompositorNodeEllipseMask"), t.nodes.new("CompositorNodeBlur"), t.nodes.new("ShaderNodeMix")
            e.inputs["Size"].default_value = (0.86, 0.86 * (self.height / self.width if self.width > self.height else 1))
            size = 0.24 * max(self.width, self.height) * self.scene.render.resolution_percentage / 100
            b.inputs["Size"].default_value = (size, size)
            m.data_type, m.blend_type = "RGBA", "MULTIPLY"
            t.links.new(e.outputs[0], b.inputs["Image"])
            lift = t.nodes.new("ShaderNodeMapRange")
            lift.inputs[3].default_value = 1 - vignette
            t.links.new(b.outputs[0], lift.inputs[0])
            m.inputs[0].default_value = 1
            t.links.new(image, m.inputs[6])
            t.links.new(lift.outputs[0], m.inputs[7])
            image = m.outputs[2]
        t.links.new(image, out.inputs[0])
        self.scene.compositing_node_group = t

    def lamp(self, at, aim=(0, 0, 0), power=60, size=1.0, colour="#ffffff", kind="soft"):
        """`soft` is a large lamp, `spot` a beam, `point` a bulb, `sun` everywhere from one side. Returns it."""
        d = bpy.data.lights.new("lamp", {"soft": "AREA", "spot": "SPOT", "point": "POINT", "sun": "SUN"}[kind])
        d.color, d.energy = rgb(colour), power
        if kind == "soft":
            d.size = size
        elif kind == "sun":
            d.angle = math.radians(size)
        else:
            d.shadow_soft_size = size * 0.1
        if kind == "spot":
            d.spot_size, d.spot_blend = math.radians(38), 0.6
        o = bpy.data.objects.new("lamp", d)
        self.scene.collection.objects.link(o)
        o.location, o.rotation_euler = at, (Vector(aim) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        return o

    def _around(self, base, boxes, seen):
        """Light from everywhere, with soft boxes painted in it: what shiny things have to reflect."""
        w = bpy.data.worlds.new("around")
        self.scene.world = w
        w.use_nodes = True
        q = Nodes(w.node_tree)
        q.n.clear()
        co = q.n.new("ShaderNodeTexCoord").outputs["Generated"]
        total = None
        up = q.n.new("ShaderNodeSeparateXYZ")
        q.l.new(co, up.inputs[0])
        colour = q.mix(q.step(up.outputs[2], -0.35, 0.75), tuple(x * 0.35 for x in base), base)
        for (turn, high), (wide, tall), tint, power in boxes:
            a, e = math.radians(turn), math.radians(high)
            out = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
            side = Vector((math.cos(a), math.sin(a), 0))
            parts = []
            for axis in (side, out.cross(side), out):
                d = q.n.new("ShaderNodeVectorMath")
                d.operation, d.inputs[1].default_value = "DOT_PRODUCT", axis
                q.l.new(co, d.inputs[0])
                parts.append(d.outputs["Value"])
            k = q.math("MULTIPLY", q.step(q.math("ABSOLUTE", parts[0]), wide, wide * 0.72), q.step(q.math("ABSOLUTE", parts[1]), tall, tall * 0.72))
            k = q.math("MULTIPLY", k, q.math("GREATER_THAN", parts[2], 0.0))
            add = q.n.new("ShaderNodeMix")
            add.data_type, add.blend_type = "RGBA", "ADD"
            add.inputs[0].default_value = 1
            add.clamp_result = False
            q.l.new(colour, add.inputs[6])
            q.l.new(q.mix(k, (0.0, 0.0, 0.0), tuple(x * power for x in rgb(tint))), add.inputs[7])
            colour = add.outputs[2]
        ray, glow_, back, both, end = (q.n.new(x) for x in ("ShaderNodeLightPath", "ShaderNodeBackground", "ShaderNodeBackground", "ShaderNodeMixShader", "ShaderNodeOutputWorld"))
        q.l.new(colour, glow_.inputs[0])
        q.put(back.inputs[0], seen)
        q.l.new(ray.outputs["Is Camera Ray"], both.inputs[0])
        q.l.new(glow_.outputs[0], both.inputs[1])
        q.l.new(back.outputs[0], both.inputs[2])
        q.l.new(both.outputs[0], end.inputs[0])

    def studio(self, back="#101216", floor=None, key=1.0, fill=0.3, rim=1.0, warm=0.0, from_=-42, floor_at=0.0, size=1.0, shine=0.25):
        """
        A dark or light room for one thing: a floor that runs up into the back, a large key lamp to one side,
        a weak one on the other, and a rim behind. `size` is how large the thing is, in metres. `from_` is where the
        key stands, in degrees: minus is left. `floor=False` leaves it out. Returns the three lamps.
        """
        b = rgb(back)
        key, rim = (x * (1 - 0.45 * max(b)) for x in (key, rim))      # a bright room is light enough by itself
        tint, cool = "#fff1df" if warm >= 0 else "#e6efff", "#dfe9ff" if warm >= 0 else "#fff0dc"
        self._around(tuple(0.05 + x * 0.30 for x in b), [((from_, 38), (0.52, 0.42), tint, 5.5 * key), ((-from_ + 18, 12), (0.10, 0.75), cool, 3.6 * rim), ((from_ - 78, 14), (0.07, 0.75), cool, 3.6 * rim), ((0, 84), (0.55, 0.30), tint, 2.6 * key)], b)
        if floor is not False:
            c = rgb(floor) if floor else b
            m, q, s = _surface(f"floor {c} {shine}")
            if q:
                broad = q.noise(0.8 / size, 6)
                q.put(s.inputs["Base Color"], c)
                q.put(s.inputs["Roughness"], q.math("ADD", 0.62 - 0.45 * shine, q.math("MULTIPLY", q.step(broad, 0.3, 0.75), 0.16)))
            line = [(-30, 0)] + [(9 + 6 * math.sin(math.pi / 2 * i / 24), 6 - 6 * math.cos(math.pi / 2 * i / 24)) for i in range(25)] + [(15, 60)]
            v = [(x * size, y * size, floor_at + z * size) for y, z in line for x in (-60, 60)]
            mesh("floor", v, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(line) - 1)], m)
        a, z = math.radians(from_), floor_at + 0.5 * size
        around = lambda turn, far, up: (math.sin(turn) * far * size, -math.cos(turn) * far * size, z + up * size)
        p = size * size
        return (
            self.lamp(around(a, 2.6, 2.1), (0, 0, z), 150 * key * p, 1.7 * size, tint),
            self.lamp(around(-a, 3.2, 0.7), (0, 0, z), 90 * fill * p, 2.6 * size, cool),
            self.lamp(around(a + math.pi * 0.92, 2.8, 1.9), (0, 0, z), 170 * rim * p, 1.1 * size, cool),
        )

    def outside(self, sun=(-50, 22), strength=1.0, haze=1.0, warm=None):
        """Under a real sky. `sun` is where it stands: degrees round from straight ahead of the lens (minus is left), and above the horizon."""
        turn, high = sun
        w = bpy.data.worlds.new("sky")
        self.scene.world = w
        w.use_nodes = True
        back = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
        sky = w.node_tree.nodes.new("ShaderNodeTexSky")
        sky.sky_type, sky.sun_disc, sky.sun_elevation, sky.sun_rotation = "MULTIPLE_SCATTERING", False, math.radians(max(0.5, high)), math.radians(turn)
        sky.aerosol_density = haze
        w.node_tree.links.new(sky.outputs[0], back.inputs[0])
        back.inputs[1].default_value = 0.10 * strength
        k = smooth(high / 35)
        tint = warm or [(1.0, 0.48 + 0.44 * k, 0.20 + 0.64 * k)][0]
        a, e = math.radians(turn), math.radians(high)
        at = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))) * 50
        return self.lamp(at, (0, 0, 0), (2.2 + 2.2 * k) * strength, 0.6, tint, "sun")

    # the camera
    def camera(self, keys, fstop=4.0, handheld=0.0, shutter=0.5):
        """
        [(seconds, at, look, lens?, focus?), ...]: where the camera is, what it looks at, its lens in mm (50) and what is
        sharp (where it looks). It eases out of the first, flows through the ones between, and settles on the last.
        """
        rows = []
        for t, at, look, *rest in sorted(keys, key=lambda k: k[0]):
            lens, focus = (list(rest) + [None, None])[:2]
            at, look = Vector(at), Vector(look)
            rows.append((t, [*at, *look, lens or 50.0, (Vector(focus) if focus is not None else look) - at]))
            v = rows[-1][1]
            v[7] = v[7].length
        times, values = [r[0] for r in rows], [r[1] for r in rows]

        def pose(t):
            if len(rows) == 1 or t <= times[0]:
                return values[0]
            if t >= times[-1]:
                return values[-1]
            i = next(n for n in range(len(times) - 1) if t < times[n + 1])
            h = times[i + 1] - times[i]
            slope = lambda n, c: 0.0 if n in (0, len(times) - 1) else (values[n + 1][c] - values[n - 1][c]) / (times[n + 1] - times[n - 1])
            k = (t - times[i]) / h
            return [(2 * k ** 3 - 3 * k * k + 1) * values[i][c] + (k ** 3 - 2 * k * k + k) * h * slope(i, c) + (3 * k * k - 2 * k ** 3) * values[i + 1][c] + (k ** 3 - k * k) * h * slope(i + 1, c) for c in range(8)]

        was = None
        d = self.cam.data
        d.dof.use_dof, d.dof.aperture_fstop, d.sensor_fit = fstop is not None, fstop or 4.0, "AUTO"
        for n in range(-1, self.frames + 2):
            t = n / self.fps
            v = pose(t)
            at, look = Vector(v[:3]), Vector(v[3:6])
            if handheld:
                far = (look - at).length * 0.006 * handheld
                look = look + Vector([far * sum(math.sin(t * w * (1 + 0.17 * i) + p * (i + 1)) / (j + 1) for j, (w, p) in enumerate(((1.1, 0.4), (2.3, 1.7), (4.7, 2.9)))) for i in range(3)])
            self.cam.location = at
            e = (look - at).to_track_quat("-Z", "Y").to_euler()
            if was:
                e.make_compatible(was)
            was = e.copy()
            self.cam.rotation_euler, d.lens, d.dof.focus_distance = e, v[6], max(0.02, v[7])
            for o, path in ((self.cam, "location"), (self.cam, "rotation_euler"), (d, "lens"), (d.dof, "focus_distance")):
                o.keyframe_insert(path, frame=n)
        for o in (self.cam, d):
            for c in curves(o):
                for k in c.keyframe_points:
                    k.interpolation = "LINEAR"
        self.scene.render.motion_blur_shutter, self.filmed = shutter, True
        return self.cam
