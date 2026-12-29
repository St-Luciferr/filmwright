"""A person drawn the way anime draws them: long legs, a small chin, large painted eyes, hair in locks.

Takes the same poses as `person.Person`, so everything `perform.py` can act works on both. It is about as tall (1.3 at
size 1), and spends that height differently. Colours are flat: `anime.py` gives them their light, shadow and lines.
"""
import math
import random
from mathutils import Euler, Matrix, Vector
import bpy
from clay import Tube, ball, clay, empty, mesh
from person import REST, Person, bend

r = math.radians
AGES = {"child": dict(hip=0.590, torso=0.92, head=1.24), "teen": dict(hip=0.655, torso=1.0, head=1.04), "adult": dict(hip=0.690, torso=1.04, head=0.93)}
HAIRS = ("short", "messy", "spiky", "bob", "long", "ponytail", "twintails", "bun", "braid", "slick", "bald")
TOPS = ("tee", "shirt", "hoodie", "jacket", "coat", "robe", "dress", "vest")
BOTTOMS = ("trousers", "shorts", "skirt", "long skirt")


def curve(points, z):
    """A smooth line through (z, value) pairs."""
    if z <= points[0][0]:
        return points[0][1]
    if z >= points[-1][0]:
        return points[-1][1]
    i = next(k for k in range(len(points) - 1) if points[k + 1][0] >= z)
    (z0, a), (z1, b) = points[i], points[i + 1]
    slope = lambda j: 0 if j <= 0 or j >= len(points) - 1 else (points[j + 1][1] - points[j - 1][1]) / (points[j + 1][0] - points[j - 1][0])
    h, q = z1 - z0, (z - z0) / (z1 - z0)
    return (2 * q ** 3 - 3 * q * q + 1) * a + (q ** 3 - 2 * q * q + q) * h * slope(i) + (3 * q * q - 2 * q ** 3) * b + (q ** 3 - q * q) * h * slope(i + 1)


def ease(k):
    k = max(0.0, min(1.0, k))
    return k * k * (3 - 2 * k)


# The head, round its middle: how wide, how far forward and back at each height.
WIDE = [(-0.1200, 0.004), (-0.1170, 0.0170), (-0.108, 0.0330), (-0.092, 0.0510), (-0.070, 0.0670), (-0.045, 0.0790), (-0.015, 0.0865), (0.025, 0.0905), (0.055, 0.0855), (0.082, 0.0690), (0.102, 0.0450), (0.1130, 0.0230), (0.1180, 0.003)]
FRONT = [(-0.1200, -0.0700), (-0.1170, -0.0765), (-0.108, -0.0805), (-0.092, -0.0820), (-0.070, -0.0835), (-0.045, -0.0850), (-0.015, -0.0855), (0.025, -0.0920), (0.055, -0.0860), (0.082, -0.0680), (0.102, -0.0440), (0.1130, -0.0210), (0.1180, -0.002)]
BACK = [(-0.1200, -0.0580), (-0.1170, -0.0520), (-0.108, -0.0340), (-0.092, -0.0020), (-0.070, 0.0400), (-0.045, 0.0720), (-0.015, 0.0920), (0.025, 0.1010), (0.055, 0.0950), (0.082, 0.0760), (0.102, 0.0490), (0.1130, 0.0250), (0.1180, 0.003)]
MID = [(-0.1200, -0.0640), (-0.108, -0.0480), (-0.092, -0.0280), (-0.070, -0.0060), (-0.045, 0.0040), (0.025, 0.0050), (0.1180, 0.0)]
FLAT = 0.42                                # how flat the front of the face is
EYE_X, EYE_Z, MOUTH_Z = 0.0412, -0.0225, -0.0855


def face(x, z):
    """How far forward the skin is at x, z."""
    w, m, f = curve(WIDE, z), curve(MID, z), curve(FRONT, z)
    y = m + (f - m) * max(0.0, 1 - min(1.0, abs(x) / w) ** 2) ** FLAT
    return y - 0.0120 * math.exp(-(x / 0.0065) ** 2) * (math.exp(-((z + 0.0535) / 0.0085) ** 2) if z < -0.0535 else math.exp(-((z + 0.0535) / 0.026) ** 2))


class Drawn:
    """A shape painted on the face: between two lines, over a stretch of x. Drawn anew for each frame."""
    def __init__(self, name, mat, parent, lift, n=26, rows=4, on=face):
        self.n, self.rows, self.lift, self.on = n, rows, lift, on
        self.o = mesh(name, [(0, 0, 0)] * (n * rows), [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(rows - 1) for j in range(n - 1)], mat, parent)
        self.o["drawn"] = True

    def fill(self, x0, x1, top, bottom):
        out = []
        for i in range(self.rows):
            t = i / (self.rows - 1)
            for j in range(self.n):
                u = -math.cos(math.pi * j / (self.n - 1))
                x = (x0 + x1) / 2 + (x1 - x0) / 2 * u
                a, b = top(u, x), bottom(u, x)
                z = a + (min(a, b) - a) * t
                out += (x, self.on(x, z) - self.lift, z)
        self.o.data.vertices.foreach_set("co", out)
        self.o.data.update()

    def show(self, yes):
        self.o.hide_render = not yes


def lock(name, path, width, mat, parent, thick=0.42, flat=None, rings=12, root=0.72, bulge=0.38, lift=0.0):
    """One lock of hair along a line of points: widest a third of the way down, with a sharp end."""
    pts = [Vector(q) for q in path]
    line = []
    for i in range(rings):
        k = i / (rings - 1) * (len(pts) - 1)
        j = min(len(pts) - 2, int(k))
        f = k - j
        p0, p1, p2, p3 = pts[max(0, j - 1)], pts[j], pts[j + 1], pts[min(len(pts) - 1, j + 2)]
        line.append(0.5 * ((2 * p1) + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3))
    v, faces, seg = [], [], 8
    for i, q in enumerate(line):
        k = i / (rings - 1)
        t = (line[min(i + 1, rings - 1)] - line[max(i - 1, 0)]).normalized()
        out = Vector(flat) if flat else Vector((q.x, q.y, q.z * 0.35))
        out = (out - t * out.dot(t)).normalized()
        side = t.cross(out)
        w = width * ((root + (1 - root) * ease(k / bulge)) if k < bulge else max(0.02, 1 - ((k - bulge) / (1 - bulge)) ** 1.7))
        for j in range(seg):
            a = 2 * math.pi * j / seg
            c, s = math.cos(a), math.sin(a)
            v.append(q + side * c * w + out * (s * w * thick * (1 if s > 0 else 0.55) + lift))
    for i in range(rings - 1):
        for j in range(seg):
            faces.append((i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j))
    faces += [tuple(range(seg)), tuple(range((rings - 1) * seg, rings * seg))[::-1]]
    o = mesh(name, v, faces, mat, parent)
    # The ink thins out towards the tip.
    g = o.vertex_groups.new(name="ink")
    for i in range(rings):
        g.add(list(range(i * seg, (i + 1) * seg)), max(0.04, min(1.0, 1.6 * (1 - i / (rings - 1)))), "REPLACE")
    return o


class Loft:
    """Cloth round the body: rings from the top down, each open at the front by an angle."""
    def __init__(self, name, mats, rings, seg=56, which=None, closed=True):
        self.rings, self.seg, self.closed = rings, seg, closed
        n = seg if closed else seg + 1
        self.n = n
        faces = [(i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n) for i in range(rings - 1) for j in range(seg)]
        self.o = mesh(name, [(0, 0, 0)] * (rings * n), faces, mats)
        if which:
            self.o.data.polygons.foreach_set("material_index", [which(f // seg, f % seg) for f in range(len(faces))])

    def shape(self, ring, place):
        """`ring(v)`: height, half width, half depth, opening in radians, shift of the middle. `place(point)` puts a point on the body."""
        out = []
        for i in range(self.rings):
            z, w, d, gap, y0 = ring(i / (self.rings - 1))
            for j in range(self.n):
                k = j / self.seg
                a = -math.pi / 2 + gap + (2 * math.pi - 2 * gap) * k
                c, s = math.cos(a), math.sin(a)
                # A chest is a rounded box more than a pipe.
                out.extend(place(Vector((math.copysign(abs(c) ** 0.86, c) * w, math.copysign(abs(s) ** 0.92, s) * d + y0, z)), a))
        self.o.data.vertices.foreach_set("co", out)
        self.o.data.update()


class Figure(Person):
    EYES = 1.175
    UP, FORE = 0.200, 0.195

    def __init__(self, name, look, design=None):
        c = self.look = look
        before = set(bpy.data.objects)
        self.size = c.get("size", 1)
        self.age = AGES[c.get("age") or ("child" if self.size < 0.9 else "adult" if self.size >= 1.2 else "teen")]
        self.HIP, self.torso = self.age["hip"], self.age["torso"]
        self.SHIN = (self.HIP - 0.064) / 2 * 1.004
        self.skull = self.age["head"] * c.get("head", 1)
        self.wide, self.tall, self.build, self.limbs = c.get("wide", 1), c.get("tall", 1), c.get("build", 1), c.get("limbs", 1)
        self.shoulder = Vector((0.104 * (0.35 + 0.65 * self.build), 0, 0.308 * self.torso))
        self.top, self.bottom = c.get("top", "tee"), c.get("bottom", "trousers")
        self.EYES = self.HIP + 0.375 * self.torso + 0.150 * self.skull
        self.chest, self.hips = empty("chest"), empty("hips")
        # `cel` names how a material takes the light (`anime.py`).
        def paint(part, colour, kind="cel"):
            m = clay(f"{name} {part}", colour, 0.7, 0)
            m["cel"] = kind
            return m
        self.paint = paint
        self.skin, self.face_skin = paint("skin", c["skin"], "skin"), paint("face", c["skin"], "face")
        self.cloth, self.trim, self.hair = paint("cloth", c["cloth"]), paint("trim", c["trim"]), paint("hair", c["hair"], "swept hair" if c.get("style") == "slick" else "hair")
        self.under, self.lower, self.leather = paint("under", c.get("under", (0.86, 0.86, 0.84))), paint("legs", c["legs"]), paint("shoes", c["shoes"])
        self.sock = paint("socks", c.get("socks", (0.80, 0.80, 0.80)))
        bare = self.top in ("tee", "dress")
        self.arms = {s: dict(arm=Tube("arm", self.skin, 16, 18), sleeve=Tube("sleeve", self.cloth if self.top != "vest" else self.under, 18, 20), cuff=Tube("cuff", self.trim if self.top != "vest" else self.under, 5, 20), hand=self._hand(s)) for s in (-1, 1)}
        self.bare = bare
        self.legs = {s: dict(leg=Tube("leg", self.skin if self.bottom != "trousers" else self.lower, 20, 20), sock=Tube("sock", self.sock, 12, 20), short=Tube("shorts", self.lower, 10, 22), foot=self._foot(s, self.leather)) for s in (-1, 1)}
        self._clothes()
        self.neck = Tube("neck", self.skin, 8, 18)
        self.head = h = empty(name + " head")
        self.face = empty("face", h)
        self._skull(h)
        self._eyes(h, c, paint)
        self._mouth(h, c, paint)
        self.strands, self.swing = [], []
        self.locks = self._hair(h, c.get("style", "short"))
        if c.get("style") in ("bob", "long"):       # hair falls over them
            for o in self.ears:
                o.hide_render = True
        self._worn(h, c)
        arms, feet = self.arms.values(), [q["foot"] for q in self.legs.values()]
        eyes = [d.o for e in self.eyes for d in e.values() if isinstance(d, Drawn)]
        self.parts = {
            "hair": self.locks, "ears": self.ears, "nose": [], "brows": [e["brow"].o for e in self.eyes], "eyes": eyes, "mouth": [d.o for d in (self.mouth, self.teeth, self.tongue, self.lip)],
            "clothes": [l.o for l in self.lofts] + self.details, "sleeves": [a[k].o for a in arms for k in ("sleeve", "cuff")], "bangles": [],
            "arms": [a["arm"].o for a in arms], "legs": [q[k].o for q in self.legs.values() for k in ("leg", "sock", "short")], "shoes": [o for f in feet for o in f.children],
            "hands": [o for a in arms for o in a["hand"]["root"].children_recursive if o.data], "neck": [self.neck.o],
        }
        self.move, self.gone = None, set()
        if design:
            design.dress(self)
            self.move = getattr(design, "move", None)
        self.root = empty(name)
        self.root.scale = (self.size,) * 3
        for o in set(bpy.data.objects) - before - {self.root}:
            if o.parent is None:
                o.parent = self.root

    def hide(self, *names):
        for n in names:
            for o in self.parts[n]:
                o.hide_render = True
                self.gone.add(o.name)

    # ── what perform.py asks ──
    def place(self, v):
        """A hand's place on the clay body, on this one."""
        return Vector((v.x * (0.82 + 0.10 * self.build), v.y * 0.95, v.z * 1.15 * self.torso))

    def frame(self, p):
        root = Matrix.Translation((p["x"], p["y"], p["z"])) @ Matrix.Rotation(r(p["yaw"]), 4, "Z")
        c = p["crouch"]
        # Sitting puts the hips where they are on the clay body; a dip in a walk stays a dip.
        down = c * 0.9 + (self.HIP - 0.225 - 0.158) * ease((c - 0.05) / 0.12)
        # Standing, the legs are almost straight. In a stride the hips sink until both feet reach the ground.
        if p.get("feet"):
            reach = 2 * self.SHIN * 0.997
            for s, (pos, _, _) in p["feet"].items():
                a = root @ Vector((0.043 * s * (0.4 + 0.6 * self.build), 0, 0))
                far = min(reach * 0.9, math.hypot(pos.x - a.x, pos.y - a.y))
                down = max(down, a.z + self.HIP - 0.020 - pos.z - 0.002 - math.sqrt(reach * reach - far * far))
        hip = root @ Matrix.Translation((0, 0, self.HIP - down))
        return root, hip, hip @ Matrix.Rotation(r(p["tilt"]), 4, "Y") @ Matrix.Rotation(r(p["lean"]), 4, "X")

    # ── building ──
    def _skull(self, h):
        n, zs = 72, [-0.120 + 0.238 * (0.5 - 0.5 * math.cos(math.pi * i / 46)) for i in range(47)]
        v = []
        for z in zs:
            w, f, b, m = curve(WIDE, z), curve(FRONT, z), curve(BACK, z), curve(MID, z)
            for j in range(n):
                a = 2 * math.pi * j / n
                s, c = math.sin(a), math.cos(a)
                x = w * s
                v.append((x, face(x, z) if c >= 0 else m + (b - m) * abs(c) ** 0.86, z))
        faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(zs) - 1) for j in range(n)]
        self.bone = mesh("skull", v, faces + [tuple(range(n))[::-1], tuple(range((len(zs) - 1) * n, len(zs) * n))], self.face_skin, h)
        self.ears = []
        for s in (-1, 1):
            e = ball("ear", (0.0085, 0.017, 0.025), self.skin, h, (s * 0.0845, 0.008, -0.030), lambda x, y, z: (x, y * (1 + 0.25 * z), z), 18, 14, rot=(r(-10), r(s * 8), r(s * 16)))
            self.ears.append(e)

    def _eyes(self, h, c, paint):
        ink = paint("lash", c.get("lash", (0.020, 0.012, 0.018)), "flat")
        white, iris = paint("eye white", (0.88, 0.89, 0.92), "flat"), c.get("iris", (0.10, 0.22, 0.42))
        deep, pale = [k * 0.30 for k in iris], [min(1, k * 1.7 + 0.10) for k in iris]
        shade = paint("eye shade", (0.50, 0.53, 0.68), "flat")
        mats = dict(base=paint("iris", iris, "flat"), deep=paint("iris deep", deep, "flat"), pale=paint("iris pale", pale, "flat"), pupil=paint("pupil", [k * 0.10 for k in iris], "flat"), glint=paint("glint", (1, 1, 1), "flat"))
        brow = paint("brow", [k * 0.55 for k in c["hair"]] if sum(c["hair"]) > 0.35 else c["hair"], "flat")
        self.eyes = []
        for s in (-1, 1):
            d = lambda what, m, lift, **k: Drawn(what, m, h, lift, **k)
            self.eyes.append(dict(
                s=s, white=d("eye white", white, 0.0008), base=d("iris", mats["base"], 0.0014), deep=d("iris deep", mats["deep"], 0.0018), pale=d("iris pale", mats["pale"], 0.0018), pupil=d("pupil", mats["pupil"], 0.0022),
                shade=d("eye shade", shade, 0.0011), glint=d("glint", mats["glint"], 0.0030, n=16), spark=d("spark", mats["glint"], 0.0030, n=12),
                lash=d("lash", ink, 0.0034, n=34), under=d("under lash", ink, 0.0026, n=24), fold=d("fold", ink, 0.0010, n=22), smile=d("smile eye", ink, 0.0030, n=30), brow=d("brow", brow, 0.0040 if c.get("style") != "bald" else 0.0015, n=26)))

    def _mouth(self, h, c, paint):
        self.mouth = Drawn("mouth", paint("mouth", (0.20, 0.020, 0.030), "flat"), h, 0.0010, rows=6)
        self.teeth = Drawn("teeth", paint("teeth", (0.90, 0.90, 0.90), "flat"), h, 0.0016)
        self.tongue = Drawn("tongue", paint("tongue", (0.66, 0.14, 0.15), "flat"), h, 0.0016)
        self.lip = Drawn("lip", paint("lip", c.get("lip", (0.17, 0.035, 0.030)), "flat"), h, 0.0012, rows=2, n=30)
        self.nose = Drawn("nose line", paint("nose", [k * q for k, q in zip(c["skin"], (0.62, 0.42, 0.40))], "flat"), h, 0.0012, rows=2, n=8)
        self.nose.fill(-0.0028, 0.0032, lambda u, x: -0.0600 + 0.0006 * u, lambda u, x: -0.0600 - 0.0018 * (1 - u * u))
        blush = paint("blush", c.get("blush", [min(1, k * q) for k, q in zip(c["skin"], (0.99, 0.80, 0.77))]), "flat")
        for s in (-1, 1):
            arc = lambda u: math.sqrt(max(0, 1 - u * u))
            Drawn("cheek", blush, h, 0.0007).fill(s * 0.052 - 0.0155, s * 0.052 + 0.0155, lambda u, x: -0.0520 + 0.0075 * arc(u), lambda u, x: -0.0520 - 0.0075 * arc(u))

    # ── hair ──
    def shell(self, a, z, out=0.012):
        """A point over the skull: `a` in degrees from the front, positive to the right as the camera sees it."""
        z = max(-0.118, min(0.117, z))
        s, c = math.sin(r(a)), math.cos(r(a))
        w, m, f, b = curve(WIDE, z), curve(MID, z), curve(FRONT, z), curve(BACK, z)
        q = Vector((w * s, m + (f - m) * max(0, c) ** 0.84 - (b - m) * -max(0, -c) ** 0.86, z))
        n = Vector((s, -c, max(0, z - 0.03) * 14)).normalized()
        return q + n * out

    def _hair(self, h, style):
        if style == "bald":
            return []
        made, rnd = [], random.Random(self.look.get("part", 0.2) * 100 + 7)
        part = self.look.get("part", 0.2) * 60          # degrees off the middle
        add = lambda path, w, mat=None, **k: made.append(lock("lock", path, w, mat or self.hair, h, **k)) or made[-1]
        # A cap follows the skull: low at the back and over the ears, high over the forehead.
        n, m, v = 72, 30, []
        low = {"bob": -0.075, "long": -0.10, "slick": -0.085}.get(style, -0.088)
        for i in range(m + 1):
            for j in range(n):
                a = -180 + 360 * j / n
                away = abs(a)
                front = 0.074 if style != "slick" else 0.084
                edge = front if away < 38 else front + (-0.012 - front) * ease((away - 38) / 34) if away < 72 else -0.012 + (low + 0.012) * ease((away - 84) / 34)
                z = 0.1175 + (edge - 0.1175) * (i / m) ** 0.72
                v.append(self.shell(a, z, 0.0085 * ease(i / 3) * (1 - 0.55 * ease((i - m + 4) / 4)) + 0.004))
        made.append(mesh("hair cap", v + [Vector((0, 0.002, 0.1225))], [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(m) for j in range(n)][::1] + [(m * n + n, (j + 1) % n, j) for j in range(n)], self.hair, h))
        crown = lambda a, k=1.0: self.shell(a, 0.1165, 0.007 * k) + Vector((0.010 * math.sin(r(part)), 0.018, 0))
        # The fringe: wide and narrow locks from the parting down to the brows, one over the other.
        if style != "slick":
            jag = {"spiky": 0.012, "messy": 0.010}.get(style, 0.004)
            for i, (a, w, end) in enumerate(((-66, 0.0170, -0.034), (-50, 0.0130, -0.010), (-35, 0.0185, 0.002), (-20, 0.0115, 0.018), (-7, 0.0170, 0.005), (8, 0.0120, 0.019), (21, 0.0180, 0.003), (36, 0.0120, 0.012), (51, 0.0165, -0.010), (67, 0.0150, -0.036))):
                way = 1 if a > part else -1
                end += rnd.uniform(-jag, jag) + (0.014 if abs(a - part) < 9 else 0)
                bow = a + way * (5 + 7 * rnd.random())
                up = 0.0035 * (i % 2)
                add([crown(part + (a - part) * 0.30, 1.1), self.shell(part + (a - part) * 0.74, 0.092, 0.013 + up), self.shell(a, 0.050, 0.017 + up), self.shell(bow, end + 0.018, 0.015 + up), self.shell(bow + way * 5, end, 0.010 + up)], w * (1 + 0.12 * rnd.random()), thick=0.42)
        else:
            # Combed back from an uneven hairline, over the head and away from the parting. Some are darker: that is what shows the strands.
            deep = self.paint("hair deep", [x * 0.76 for x in self.look["hair"]], "swept hair")
            for i in range(19):
                a = -72 + 8 * i + rnd.uniform(-1.5, 1.5)
                off, near, way = abs(a) / 72, math.exp(-((a - part) / 30) ** 2), 1 if a > part else -1
                root = 0.068 - 0.038 * ease((off - 0.62) / 0.38) + rnd.uniform(-0.004, 0.004) + 0.007 * math.exp(-((abs(a) - 42) / 12) ** 2) - 0.006 * math.exp(-(a / 10) ** 2)
                high = (0.000, 0.0075, 0.0035)[i % 3]
                up = (0.010 + 0.012 * near) * (1 - 0.6 * off) + high
                lean = r(a + way * 9 * (1 - off))
                x, y = math.sin(lean), math.cos(lean)
                pts = [self.shell(a, root, -0.0015), self.shell(a + way * 1.5, root + 0.012, 0.0045 + high * 0.4), self.shell(a + way * 4, root + 0.030, 0.009 + up * 0.6), Vector((0.072 * x, -0.028 * y, 0.122 - 0.030 * x * x + up)), Vector((0.080 * x, 0.036, 0.120 - 0.030 * x * x + up * 0.5)), self.shell(180 - a * 0.95, 0.070, 0.012 + high * 0.6), self.shell(180 - a * 0.92, 0.022 + 2 * high, 0.013)]
                add(pts, 0.0145 + 0.004 * rnd.random(), deep if i % 3 == 0 else None, thick=0.46, rings=20, root=0.10)
            # The sides go back over the ears.
            for s in (-1, 1):
                for k in range(6):
                    z = 0.050 - 0.0125 * k + rnd.uniform(-0.002, 0.002)
                    a = 66 + 3.2 * k
                    add([self.shell(s * a, z, -0.001), self.shell(s * (a + 12), z + 0.003, 0.009), self.shell(s * (a + 36), z - 0.004, 0.013), self.shell(s * (a + 62), z - 0.020, 0.013), self.shell(s * (a + 80), z - 0.040, 0.008)], 0.0115, thick=0.36, rings=14, root=0.12)
            for a0, a1, end in ((part + 4, part + 13, 0.040), (part + 9, part + 21, 0.030)):    # and a few hairs will not stay
                add([self.shell(a0, 0.090, 0.012), self.shell(a0 + 2, 0.080, 0.019), self.shell((a0 + a1) / 2, 0.062, 0.016), self.shell(a1, end, 0.009)], 0.0048, thick=0.42, root=0.3)
        # In front of the ears.
        side = {"bob": -0.112, "long": -0.150, "twintails": -0.120, "ponytail": -0.105, "bun": -0.085, "braid": -0.115}.get(style, -0.062)
        for s in (-1, 1) if style != "slick" else ():
            for a, w, more in ((72, 0.0150, 0.0), (86, 0.0165, 0.012)):
                end = side + more + rnd.uniform(-0.006, 0.006)
                pts = [self.shell(s * 58, 0.085, 0.018), self.shell(s * (a - 4), 0.030, 0.022), self.shell(s * a, -0.030, 0.023)]
                q = pts[-1]
                pts += [Vector((q.x * 0.985, q.y - 0.002, (end - 0.030) / 2)), Vector((q.x * 0.93, q.y - 0.007, end))]
                o = add(pts, w, thick=0.36)
                if side < -0.10:
                    self.strands.append((o, 0.5))
        # The back.
        if style == "slick":
            for row in range(2):
                for i in range(13):
                    a = 104 + 152 * (i + 0.5 * row) / 12.5 + rnd.uniform(-2, 2)
                    low_ = -0.088 + 0.010 * row + rnd.uniform(-0.005, 0.005) + 0.030 * ease((abs(a - 180) - 52) / 24)
                    add([self.shell(a, 0.095 - 0.030 * row, 0.008), self.shell(a, 0.040, 0.014 - 0.003 * row), self.shell(a, -0.020, 0.013 - 0.003 * row), self.shell(a, low_, 0.003)], 0.0165, deep if (i + row) % 3 == 0 else None, thick=0.32, rings=12, root=0.4)
        if style in ("short", "messy", "spiky"):
            rough = {"messy": 1.0, "spiky": 1.6}.get(style, 0.45)
            for row, (z0, z1, count, w) in enumerate(((0.108, 0.045, 11, 0.023), (0.070, -0.015, 13, 0.022), (0.020, -0.065, 13, 0.020), (-0.030, -0.104, 11, 0.017))):
                for i in range(count):
                    a = 78 + (282 - 78) * (i + 0.5 * (row % 2)) / (count - 0.5) + rnd.uniform(-4, 4)
                    out = 0.018 + rough * (0.012 + 0.010 * rnd.random()) * (1 if row < 3 else 0.5)
                    lean = rnd.uniform(-7, 7) * rough
                    add([self.shell(a, z0, 0.012), self.shell(a + lean * 0.4, (z0 * 0.55 + z1 * 0.45), 0.021), self.shell(a + lean, z1, out)], w, thick=0.40, root=0.8, rings=9)
            if rough >= 1:                       # over the crown, out to every side
                for ring, (n0, z0, z1, far) in enumerate(((11, 0.112, 0.070, 0.026), (9, 0.118, 0.098, 0.022))):
                    for i in range(n0):
                        a = 360 * (i + 0.5 * ring) / n0 + rnd.uniform(-9, 9)
                        if abs((a + 180) % 360 - 180) < (50 if ring == 0 else 75):
                            continue
                        tip = self.shell(a, z1, far + 0.014 * rough * rnd.random()) + Vector((0, 0, 0.010 * rough))
                        add([self.shell(a + 150, 0.114, 0.008), self.shell(a, z0, 0.020), self.shell(a, (z0 + z1) / 2, 0.026), tip], 0.024, thick=0.5, rings=11, root=0.8)
        length = {"bob": -0.118, "long": -0.43, "ponytail": -0.36, "twintails": -0.42, "braid": -0.40}.get(style)
        if style in ("bob", "long"):
            for row in range(2):
                for i in range(12):
                    a = 92 + 176 * (i + 0.5 * row) / 11.5
                    if a > 270:
                        continue
                    end = length * (1 + rnd.uniform(-0.05, 0.05)) + (0.02 if row else 0)
                    top, neck = self.shell(a, 0.1165, 0.004), self.shell(a, -0.045, 0.021 + 0.004 * row)
                    pts = [top, self.shell(a, 0.080, 0.011 + 0.003 * row), self.shell(a, 0.030, 0.018 + 0.004 * row), neck]
                    if style == "bob":
                        pts += [Vector((neck.x * 0.95, neck.y * 0.93 + 0.004, (end - 0.045) / 2)), Vector((neck.x * 0.80, neck.y * 0.80, end))]
                    else:
                        flare = 1 + 0.10 * math.sin(i * 1.9)
                        pts += [Vector((neck.x * 0.98 * flare, neck.y * 0.90 + 0.016, -0.14)), Vector((neck.x * 1.06 * flare, neck.y * 0.80 + 0.030, -0.27)), Vector((neck.x * 0.96, neck.y * 0.75 + 0.034, end))]
                    o = add(pts, 0.0245 if style == "long" else 0.0225, thick=0.36, rings=18 if style == "long" else 12, root=0.5, bulge=0.6)
                    self.strands.append((o, 1.0 if style == "long" else 0.35))
        if style in ("ponytail", "twintails"):
            for s in ((0,) if style == "ponytail" else (-1, 1)):
                base = Vector((s * 0.088, 0.060 if s else 0.118, 0.060 if s else 0.058))
                tie = ball("hair tie", (0.016, 0.016, 0.012), self.trim, h, base, seg=18, rings=12)
                made.append(tie)
                for i in range(7):
                    q = 2 * math.pi * i / 7
                    w = 0.018 * (1 + 0.3 * math.cos(q))
                    go = Vector((s * 0.040, 0.050, 0.012)) if s else Vector((0, 0.062, 0.016))
                    a = base + go + Vector((math.cos(q) * w, math.sin(q) * w * 0.6, 0.006 * math.sin(q)))
                    add([base, a, base + go * 1.35 + Vector((math.cos(q) * w * 1.5, math.sin(q) * w, -0.13)), base + go * 1.15 + Vector((math.cos(q) * w * 1.1, math.sin(q) * w * 0.7, -0.27)), base + go * 0.9 + Vector((math.cos(q) * 0.006, 0, length - 0.03 * (i % 3)))], 0.021, thick=0.6, rings=18, root=0.4, bulge=0.45, flat=(math.cos(q), math.sin(q) + 0.3, 0.1))
                    self.strands.append((made[-1], 1.0))
        if style in ("ponytail", "twintails", "bun", "braid"):      # combed back over the cap
            for i in range(14):
                a = 95 + 170 * i / 13
                to = Vector((0, 0.122, 0.055)) if style != "twintails" else Vector((math.copysign(0.088, math.sin(r(a))), 0.062, 0.058))
                add([self.shell(a, -0.080 if 125 < a < 235 else -0.030, 0.008), self.shell(a + (180 - a) * 0.25, 0.0, 0.018), to], 0.020, thick=0.30, rings=9, root=0.5)
        if style == "bun":
            made.append(ball("bun", (0.050, 0.046, 0.048), self.hair, h, (0, 0.108, 0.088), lambda x, y, z: tuple(k * (1 + 0.05 * math.sin(6 * math.atan2(x, z) + 5 * y)) for k in (x, y, z)), 40, 28))
            made.append(ball("hair tie", (0.030, 0.012, 0.030), self.trim, h, (0, 0.086, 0.070), rot=(0.7, 0, 0)))
        if style == "braid":
            for i in range(9):
                k = i / 8
                q = Vector((0.0, 0.126 - 0.030 * k, 0.020 - 0.40 * k))
                for s in (-1, 1):
                    made.append(ball("braid", (0.021 * (1 - 0.45 * k), 0.019 * (1 - 0.4 * k), 0.034), self.hair, h, q + Vector((s * 0.010 * (1 - 0.4 * k), 0, 0.012 * s)), seg=16, rings=12, rot=(0, r(-34 * s), 0)))
                    self.strands.append((made[-1], 0.9))
            made.append(ball("hair tie", (0.013, 0.013, 0.012), self.trim, h, (0, 0.094, -0.405)))
            self.strands.append((made[-1], 0.9))
        # What hangs keeps its shape at rest, to be bent anew for every frame.
        self.strands = [(o, k, [Vector(q.co) for q in o.data.vertices], o.location.copy()) for o, k in self.strands]
        return made

    def _worn(self, h, c):
        if c.get("glasses"):
            rim = self.paint("rims", (0.03, 0.03, 0.04), "flat")
            for s in (-1, 1):
                t = Tube("rim", rim, 29, 8, h)
                t.along([Vector((s * EYE_X + 0.0300 * math.copysign(abs(math.cos(a)) ** 0.8, math.cos(a)), face(s * EYE_X, EYE_Z) - 0.014, EYE_Z + 0.0265 * math.copysign(abs(math.sin(a)) ** 0.8, math.sin(a)))) for a in (2 * math.pi * k / 28 for k in range(29))], [0.0016] * 29)
                t = Tube("arm of glasses", rim, 4, 6, h)
                t.along([Vector((s * 0.070, face(0.040, EYE_Z) - 0.014, EYE_Z + 0.006)).lerp(Vector((s * 0.092, 0.010, EYE_Z + 0.004)), k / 3) for k in range(4)], [0.0015] * 4)
            t = Tube("bridge", rim, 5, 6, h)
            t.along([Vector((-0.011 + 0.0055 * k, face(0, EYE_Z) - 0.012, EYE_Z + 0.004 + 0.002 * math.sin(math.pi * k / 4))) for k in range(5)], [0.0015] * 5)
        if c.get("beard"):
            for i in range(9):
                a = -76 + 152 * i / 8
                lock("beard", [self.shell(a, -0.055, 0.003), self.shell(a, -0.095, 0.008), self.shell(a * 0.7, -0.122, 0.012) + Vector((0, 0, -0.018))], 0.016, self.hair, h, rings=8)
        if c.get("moustache"):
            for s in (-1, 1):
                Drawn("moustache", self.hair, h, 0.004).fill(min(0, s * 0.026), max(0, s * 0.026), lambda u, x: -0.0700 - 0.20 * abs(x), lambda u, x: -0.0760 - 0.30 * abs(x) + 0.004 * (abs(x) / 0.026) ** 2)
        if c.get("earrings"):
            for s in (-1, 1):
                ball("earring", 0.006, self.trim, h, (s * 0.092, 0.002, -0.060), seg=12, rings=8)
        if c.get("flower"):
            f = empty("hair flower", h, self.shell(58, 0.055, 0.034))
            for k in range(5):
                a = 2 * math.pi * k / 5
                ball("petal", (0.013, 0.006, 0.013), self.trim, f, (math.cos(a) * 0.012, 0, math.sin(a) * 0.012), seg=12, rings=8)
            ball("petal", 0.007, self.under, f, (0, -0.004, 0), seg=12, rings=8)
        if c.get("headband"):
            n = 60
            v = [self.shell(-180 + 360 * j / n, z, 0.0245) for z in (0.034, 0.056) for j in range(n)]
            mesh("headband", v, [(j, (j + 1) % n, n + (j + 1) % n, n + j) for j in range(n)], self.trim, h)

    # ── clothes ──
    def _body(self, z, more=0.0):
        """Half width and half depth of the body at a height over the hips."""
        t, b = self.torso, self.build
        w = curve([(-0.12, 0.062), (-0.05, 0.083), (0.0, 0.080), (0.075, 0.066), (0.14, 0.068), (0.22, 0.081), (0.270, 0.085), (0.300, 0.079), (0.328, 0.056), (0.350, 0.036), (0.375, 0.026)], z / t)
        d = curve([(-0.12, 0.052), (-0.05, 0.064), (0.0, 0.058), (0.075, 0.048), (0.14, 0.051), (0.22, 0.060), (0.275, 0.056), (0.312, 0.046), (0.345, 0.033), (0.375, 0.026)], z / t)
        return w * b + more, d * (0.4 + 0.6 * b) + more

    def _clothes(self):
        c, t = self.look, self.torso
        self.lofts, self.rings, self.details = [], [], []
        T, U, L = self.cloth, self.under, self.lower
        def add(name, mats, ring, rings=26, seg=60, which=None, closed=True, soft=0.0):
            self.lofts.append(Loft(name, mats, rings, seg, which, closed))
            self.rings.append((ring, soft))
        b = self._body
        neck = 0.352 * t
        def shirt(more, bottom, top=neck, flare=0.0):
            def ring(v):
                z = top + (bottom - top) * v
                w, d = b(z, more + flare * ease(v) ** 2)
                return z, w, d, 0, 0
            return ring
        def opened(more, bottom, top, gap, flare=0.0, pinch=0.0):
            """A jacket: its front stands open by `gap(v)` radians either side."""
            def ring(v):
                z = top + (bottom - top) * v
                w, d = b(z, more + flare * max(0, -z / t) ** 1.0 - pinch * math.exp(-((z / t - 0.08) / 0.05) ** 2))
                return z, w, d, gap(v), 0
            return ring
        band = lambda rows, last: (lambda i, j: 1 if i >= last - rows else 0)
        k = self.top
        if k in ("tee", "vest", "hoodie", "shirt"):
            base = U if k == "vest" else T
            add("top", [base, self.trim], shirt(0.007 if k != "hoodie" else 0.014, -0.045 * t), which=band(1, 25) if k in ("tee", "hoodie") else None)
            if k == "vest":
                add("vest", [T, self.trim], opened(0.013, -0.050 * t, 0.335 * t, lambda v: 0.55 * (1 - ease(v / 0.45)) + 0.02), which=lambda i, j: 1 if j in (0, 59) else 0, closed=False)
            if k == "hoodie":
                hood = Tube("hood", T, 15, 14, self.chest)
                hood.along([Vector((0.066 * math.sin(a), 0.010 + 0.050 * -math.cos(a), (0.352 + 0.018 * -math.cos(a)) * t)) for a in (r(34 + 292 * i / 14) for i in range(15))], [0.012 + 0.016 * math.sin(math.pi * i / 14) for i in range(15)])
                self.details.append(hood.o)
                for s in (-1, 1):
                    q = Tube("string", self.trim, 6, 8, self.chest)
                    q.along([Vector((s * (0.020 + 0.001 * i), -0.0715 - 0.0012 * i, (0.312 - 0.017 * i) * t)) for i in range(6)], [0.0028] * 6)
                    self.details.append(q.o)
        elif k in ("jacket", "coat"):
            add("shirt", [U], shirt(0.004, -0.03 * t))
            low = -0.060 * t if k == "jacket" else -0.36 * t
            gap = (lambda v: 0.42 * (1 - ease(v / 0.62)) + 0.05) if k == "jacket" else (lambda v: 0.40 * (1 - ease(v / 0.42)) + 0.05 + 0.32 * ease((v - 0.5) / 0.5))
            add(k, [T, self.trim], opened(0.014, low, 0.340 * t, gap, 0.0 if k == "jacket" else 0.115, 0.004 if k == "coat" else 0), rings=26 if k == "jacket" else 34, which=lambda i, j: 1 if j in (0, 1, 58, 59) and i < 14 else 0, closed=False, soft=0 if k == "jacket" else 1)
        elif k == "robe":
            add("robe", [T, self.trim], shirt(0.012, -(self.HIP - 0.075), flare=0.045), rings=36, which=lambda i, j: 1 if i >= 33 else 0, soft=1)
            add("sash", [self.trim], shirt(0.019, 0.045 * t, 0.115 * t), rings=6)
        elif k == "dress":
            def ring(v):
                z = neck - (neck + 0.215) * v
                w, d = b(max(z, -0.0), 0.006)
                f = max(0, (0.055 * t - z) / 0.27)
                return z, w + 0.080 * f ** 0.8, d + 0.085 * f ** 0.8, 0, 0
            add("dress", [T, self.trim], ring, rings=34, which=lambda i, j: 1 if i >= 32 else 0, soft=2)
            add("belt", [self.trim], shirt(0.011, 0.045 * t, 0.072 * t), rings=4)
        if self.bottom in ("skirt", "long skirt") and k not in ("robe", "dress"):
            low = -0.185 if self.bottom == "skirt" else -0.40
            def ring(v):
                z = 0.075 * t + (low - 0.075 * t) * v
                w, d = b(max(z, 0.0), 0.004)
                f = max(0, (0.06 * t - z) / (0.06 * t - low))
                return z, w + 0.070 * f ** 0.85, d + 0.078 * f ** 0.85, 0, 0
            add("skirt", [L, self.trim], ring, rings=24, seg=96, which=lambda i, j: 1 if i == 20 else 0, soft=3)
        elif k not in ("robe", "dress"):
            def ring(v):
                z = 0.070 * t + (-0.075 - 0.070 * t) * v
                w, d = b(z, 0.002)
                return z, w, d, 0, 0
            add("waist", [L], ring, rings=12)
        if k in ("shirt", "jacket", "coat", "vest"):
            # Two points of a collar, and what hangs from it.
            mat = U if k != "shirt" else T
            for s in (-1, 1):
                a, q = lambda x, y, z: Vector((s * x, y, z * t)), []
                q = [a(0.002, -0.047, 0.340), a(0.030, -0.030, 0.374), a(0.040, 0.004, 0.378), a(0.052, -0.012, 0.346), a(0.044, -0.050, 0.322), a(0.026, -0.069, 0.310)]
                o = mesh("collar", q, [(0, 1, 4, 5), (1, 2, 3, 4)] if s > 0 else [(5, 4, 1, 0), (4, 3, 2, 1)], mat, self.chest, smooth=False)
                m = o.modifiers.new("thick", "SOLIDIFY")
                m.thickness, m.offset = 0.004, 1
                self.details.append(o)
            if c.get("tie"):
                tie = self.paint("tie", c["tie"])
                y = lambda z: -self._body(z * t, 0.013)[1]
                rows = [(0.334, 0.009), (0.318, 0.012), (0.312, 0.007), (0.240, 0.013), (0.150, 0.017), (0.128, 0.001)]
                q = [Vector((s * w, y(z) - 0.004 - 0.003 * (s == 0), z * t)) for z, w in rows for s in (-1, 0, 1)]
                o = mesh("tie", q, [(i * 3 + j, (i + 1) * 3 + j, (i + 1) * 3 + j + 1, i * 3 + j + 1) for i in range(5) for j in range(2)], tie, self.chest, smooth=False)
                self.details.append(o)
        if c.get("scarf"):
            q = Tube("scarf", self.trim, 22, 16, self.chest)
            q.along([Vector((0.053 * math.cos(a), 0.053 * math.sin(a) - 0.002, (0.356 + 0.010 * math.sin(a * 1.5)) * t)) for a in (2 * math.pi * i / 20 for i in range(22))], [0.024 + 0.003 * math.sin(i * 1.7) for i in range(22)])
            self.details.append(q.o)
            self.tail = Tube("scarf end", self.trim, 12, 12, self.root_later())
        else:
            self.tail = None

    def root_later(self):
        return None

    def _hand(self, s):
        h = empty("hand")
        k = 0.86
        ball("palm", (0.0210 * k, 0.0115 * k, 0.0310 * k), self.skin, h, (0, 0, -0.026 * k), lambda x, y, z: (x * (1 - 0.16 * z), y, z), seg=18, rings=12)
        fingers = []
        for i, a in enumerate((-9, -3, 3, 9)):
            f = empty("finger", h, (((i - 1.5) * 0.0098) * k, 0, -0.050 * k))
            f.rotation_euler.y = r(-a)
            long = (0.021, 0.025, 0.026, 0.023)[i] * k if s < 0 else (0.023, 0.026, 0.025, 0.021)[i] * k
            ball("finger", (0.0056 * k, 0.0058 * k, long), self.skin, f, (0, 0, -long * 0.85), lambda x, y, z: (x * (1 + 0.15 * z), y * (1 + 0.15 * z), z), seg=10, rings=10)
            fingers.append(f)
        t = empty("thumb", h, (-s * 0.0165 * k, -0.004, -0.014 * k))
        t.rotation_euler.y = r(s * 38)
        ball("thumb", (0.0066 * k, 0.0066 * k, 0.0215 * k), self.skin, t, (0, 0, -0.018 * k), seg=10, rings=10)
        return dict(root=h, fingers=fingers, thumb=t)

    def _foot(self, s, mat):
        f = empty("foot")
        ball("shoe", (0.0290, 0.0640, 0.0310), mat, f, (0, -0.0300, -0.010), lambda x, y, z: (x * (1 - 0.18 * y), y, max(-0.80, z) * (1 + 0.42 * y)), seg=28, rings=20)
        sole = ball("sole", (0.0305, 0.0660, 0.0100), self.under, f, (0, -0.0300, -0.034), lambda x, y, z: (x * (1 - 0.18 * y), y, max(-0.75, min(0.75, z))), seg=28, rings=10)
        return f

    # ── posing ──
    def pose(self, **given):
        p = {**REST, **given}
        root, hip, torso = self.frame(p)
        st = 1 + p["stretch"]
        up = torso @ Matrix.Scale(st, 4, (0, 0, 1))
        self.chest.matrix_basis, self.hips.matrix_basis = up, hip
        fat, b = self.limbs, self.build
        loose = {"hoodie": 1.35, "coat": 1.25, "jacket": 1.22, "robe": 1.5, "shirt": 1.12, "vest": 1.08}.get(self.top, 1.15)
        self.hands = {}
        for s, key in ((-1, "left"), (1, "right")):
            a = up @ Vector((self.shoulder.x * s, 0, self.shoulder.z))
            want, pole, curl, point, twist = p[key]
            e, w = bend(a, want, self.UP, self.FORE, pole)
            arm, d = self.arms[s], (w - e).normalized()
            if self.bare or arm["sleeve"].o.hide_render:
                arm["arm"].through(a, e, w, (0.0270 * fat, 0.0225 * fat, 0.0145 * fat), 0.28)
            else:                                   # only the wrist shows: the rest would come through the cloth
                arm["arm"].through(e.lerp(w, 0.70), e.lerp(w, 0.85), w, (0.0165 * fat, 0.0155 * fat, 0.0145 * fat), 0)
            far = 0.55 if self.bare else 2.0
            q = a.lerp(e, far * 1.0) if far < 1 else w - d * 0.012
            inside = up @ Vector((self.shoulder.x * 0.62 * s, 0, self.shoulder.z + 0.004))
            if self.bare:
                arm["sleeve"].through(inside, a.lerp(e, 0.12), q, (0.034 * fat, 0.041 * fat, 0.041 * fat), 0.3)
                end, along = q, (e - a).normalized()
            else:
                pts, rad = [], []
                for i in range(18):
                    k = i / 17
                    g = inside.lerp(a, k / 0.12) if k < 0.12 else a.lerp(e, (k - 0.12) / 0.42) if k < 0.54 else e.lerp(q, (k - 0.54) / 0.46)
                    pts.append(g)
                    wide = (0.0300 - 0.002 * ease((k - 0.1) / 0.8)) * loose * fat
                    if self.top == "robe":
                        wide = 0.040 + 0.030 * ease((k - 0.45) / 0.5)
                    rad.append(wide * (0.72 + 0.28 * ease(k / 0.22)))
                # The elbow is a bend, not a corner.
                soft = [pts[0]] + [(pts[i - 1] + pts[i] * 2 + pts[i + 1]) / 4 for i in range(1, 17)] + [pts[-1]]
                arm["sleeve"].along(soft, rad)
                end, along = q, d
            cuff = 0.044 * fat if self.bare else (0.0305 if self.top != "robe" else 0.072) * loose * fat if self.top != "robe" else 0.072
            arm["cuff"].along([end - along * 0.0045 * k for k in (2, 1, 0, -1, -1.6)], [cuff * 0.99] * 5)
            if self.top in ("tee", "vest", "dress", "coat", "jacket", "robe") and "cuff" not in self.gone:
                arm["cuff"].o.hide_render = arm["sleeve"].o.hide_render
            h = arm["hand"]
            h["root"].location = w
            h["root"].rotation_euler = (d.to_track_quat("-Z", "Y") @ Euler((0, 0, r(twist))).to_quaternion()).to_euler()
            for i, f in enumerate(h["fingers"]):
                f.rotation_euler.x = r(-105 * (0 if point and i == (1 if s > 0 else 2) else 1 if point else curl))
            h["thumb"].rotation_euler.y = r(s * (38 - 30 * curl))
            self.hands[s] = w + d * 0.05
        # Legs. The clay body's feet stand wide; these stand under the hips.
        low = ease((p["crouch"] - 0.05) / 0.12)
        turn3 = Matrix.Rotation(r(p["yaw"]), 4, "Z").to_3x3()
        shin = self.SHIN
        for s in (-1, 1):
            a = hip @ Vector((0.043 * s * (0.4 + 0.6 * b), 0, -0.020))
            pos, yaw, pitch = p["feet"][s] if p["feet"] else (root @ Vector((0.080 * s, 0, 0.042)), p["yaw"], 0)
            pos = pos + turn3 @ Vector((-0.028 * s, -0.16 * low, 0.002))
            k, f = bend(a, pos, shin, shin, Matrix.Rotation(r(yaw), 3, "Z") @ Vector((0.05 * s, -1, 0)))
            leg, ankle = self.legs[s], f + Vector((0, 0, 0.004))
            if self.bottom == "trousers":
                leg["leg"].through(a, k, ankle, [q * fat for q in (0.054, 0.0400, 0.0350)], 0.12)
            else:
                leg["leg"].through(a, k, ankle, [q * fat for q in (0.050, 0.0315, 0.0200)], 0.12)
            tall = self.look.get("sock", 0.45)
            top = ankle.lerp(k, min(1, tall * 2)) if tall <= 0.5 else k.lerp(a, tall * 2 - 1)
            leg["sock"].through(top, ankle.lerp(k, min(0.5, tall)) if tall <= 0.5 else k, ankle, [q * fat for q in (0.0325 if tall > 0.3 else 0.026, 0.0310 if tall > 0.3 else 0.0245, 0.0225)], 0.1)
            leg["sock"].o.hide_render = self.bottom == "trousers" or tall <= 0 or leg["sock"].o.name in self.gone
            leg["short"].through(a, a.lerp(k, 0.4), a.lerp(k, 0.78), [q * fat for q in (0.056, 0.055, 0.056)], 0)
            leg["short"].o.hide_render = self.bottom != "shorts" or self.top in ("robe", "dress") or leg["short"].o.name in self.gone
            foot = leg["foot"]
            foot.location, foot.rotation_mode = f, "ZYX"
            foot.rotation_euler = (r(pitch), 0, r(yaw + 8 * s * (1 - min(1, abs(yaw) / 60))))
        # Cloth: fitted above the waist, hanging from the hips below it.
        drift = Vector((p["sway"], p.get("sway_y", 0), 0))
        for loft, (ring, soft) in zip(self.lofts, self.rings):
            def place(q, a):
                if soft and q.z < 0:
                    k = min(1.4, -q.z / 0.22)
                    fold = {1: 0.030 * math.sin(a * 5 + 0.7), 2: 0.050 * math.sin(a * 9 + 0.6), 3: 0.045 * (abs(((a * 24 / (2 * math.pi)) % 1) - 0.5) * 4 - 1)}[soft] * k
                    q = Vector((q.x * (1 + fold), q.y * (1 + fold), q.z))
                    lap = Vector((0, -0.12 * low * k, 0.10 * low * k))
                    low_at = hip @ (q + lap) + drift * k * k
                else:
                    low_at = hip @ q
                k = ease((q.z + 0.02) / 0.12)
                return (up @ q) * k + low_at * (1 - k)
            loft.shape(ring, place)
        if self.tail:
            a = up @ Vector((0.034, 0.050, 0.335 * self.torso))
            back = turn3 @ Vector((0.15, 1, 0))
            blow = Vector((p["trail"], p["trail_side"], 0)) * 0.8 + back * 0.05
            self.tail.along([a + back * 0.035 * min(1, i / 3) + Vector((0, 0, -0.026 * i)) + blow * (i / 11) ** 1.4 for i in range(12)], [0.020 + 0.006 * math.sin(math.pi * i / 11) for i in range(12)])
        # The head.
        base = up @ Vector((0, 0, 0.352 * self.torso))
        hm = Matrix.Rotation(r(p["yaw"] + p["head_yaw"]), 4, "Z") @ Matrix.Rotation(r(p["head_tilt"] + p["tilt"] * 0.5), 4, "Y") @ Matrix.Rotation(r(p["nod"] + p["lean"] * 0.4), 4, "X")
        q = self.skull
        c = base + hm.to_3x3() @ Vector((0, -0.016, 0.150 * self.tall)) * q
        self.neck.through(up @ Vector((0, 0.004, 0.318 * self.torso)), base, base.lerp(c, 0.55) + hm.to_3x3() @ Vector((0, 0.014, 0)), (0.033 * (0.5 + 0.5 * b), 0.0245 * (0.5 + 0.5 * b), 0.0250), 0.3)
        self.head.matrix_basis = Matrix.Translation(c) @ hm @ Matrix.Diagonal((q * self.wide, q, q * self.tall, 1))
        self.eye = c + hm.to_3x3() @ Vector((0, -0.085, EYE_Z)) * q
        self._look(p)
        self._speak(p)
        self._sway(p, hm)

    def _look(self, p):
        """The eyes, drawn: lids, iris, light in it, lashes and brows."""
        big = self.look.get("eyes", 1)
        sharp = {"round": -0.0008, "gentle": -0.0032, "sharp": 0.0040}[self.look.get("gaze", "round")]
        happy, lid, worry, brow = p["happy"] > 0.5, max(0, min(1, p["lid"])), p["worry"], p["brow"]
        wide = max(0.0, p["eyes"] - 1) * 3.2
        for e in self.eyes:
            s = e["s"]
            hw, up, low = 0.0250 * big, 0.0262 * big * (1 + 0.36 * wide), 0.0172 * big * (1 + 0.2 * wide)
            shut = ease((lid - 0.05) / 0.92)
            cx, cz = s * EYE_X, EYE_Z
            out = lambda x: (x - cx) * s / hw                       # -1 at the nose, 1 at the temple
            tilt = lambda k: sharp * k + 0.0018 * k
            line = lambda k: -low * 0.62 * (1 - k * k) + tilt(k)     # where closed lids meet
            def top(x):
                k = max(-1, min(1, out(x)))
                h = up * max(0, 1 - abs(k - 0.08 * (1 - k * k)) ** 2.7) ** 0.62 + tilt(k)
                h -= 0.0062 * max(0, worry) * max(0, k) * 1.2 + 0.0070 * max(0, -worry) * max(0, 0.55 - k)
                return cz + h + (line(k) - h) * shut
            def bottom(x):
                k = max(-1, min(1, out(x)))
                h = -low * max(0, 1 - abs(k) ** 2.5) ** 0.75 + tilt(k) * 0.7
                h += 0.0035 * max(0, p["smile"] - 0.6) * (1 - k * k)
                return cz + min(h + (line(k) - h) * shut * 0.6, top(x) - cz)
            seen = not happy and shut < 0.93
            for n in ("white", "shade", "base", "deep", "pale", "pupil", "glint", "spark"):
                e[n].show(seen)
            e["under"].show(seen)
            e["lash"].show(not happy)
            e["fold"].show(not happy)
            e["smile"].show(happy)
            if seen:
                e["white"].fill(cx - hw, cx + hw, lambda u, x: top(x), lambda u, x: bottom(x))
                e["shade"].fill(cx - hw, cx + hw, lambda u, x: top(x), lambda u, x: max(bottom(x), top(x) - 0.0062))
                gx, gz = cx + p["look"][0] * 0.0088 - s * 0.0010, cz + 0.0036 * big + p["look"][1] * 0.0068
                small = 1 - 0.20 * min(1, wide)
                rx, rz = 0.0166 * big * small, 0.0222 * big * small
                def disc(name, ax, az, dx=0.0, dz=0.0, clip=0.0, cut=None):
                    x0, x1 = max(cx - hw * 0.985, gx + dx - ax), min(cx + hw * 0.985, gx + dx + ax)
                    if x1 <= x0:
                        return e[name].show(False)
                    arc = lambda x: az * math.sqrt(max(0, 1 - ((x - gx - dx) / ax) ** 2))
                    hi = lambda u, x: max(min(gz + dz + arc(x), top(x) - clip, *( [cut(x)] if cut else [])), bottom(x))
                    e[name].fill(x0, x1, hi, lambda u, x: min(hi(u, x), max(gz + dz - arc(x), bottom(x) + clip)))
                disc("base", rx, rz)
                # Dark above, where the lid throws its shade, with an even lower edge.
                ring = lambda x: rz * math.sqrt(max(0, 1 - ((x - gx) / rx) ** 2))
                under = lambda x: max(gz - ring(x), gz + rz * 0.20 - 0.0025 * (1 - ((x - gx) / rx) ** 2))
                x0, x1 = max(cx - hw * 0.985, gx - rx), min(cx + hw * 0.985, gx + rx)
                e["deep"].show(x1 > x0)
                e["deep"].fill(x0, x1, lambda u, x: max(bottom(x), min(top(x), gz + ring(x))), lambda u, x: max(bottom(x), min(top(x), gz + ring(x), under(x))))
                disc("pale", rx * 0.70, rz * 0.34, 0, -rz * 0.52)
                disc("pupil", rx * 0.44, rz * 0.50, 0, rz * 0.02)
                disc("glint", 0.0046 * big, 0.0060 * big, -0.0062 * big, rz * 0.44, 0.0015)
                disc("spark", 0.0024 * big, 0.0028 * big, 0.0064 * big, -rz * 0.46, 0.001)
            if happy:
                e["smile"].fill(cx - hw * 1.05, cx + hw * 1.05, lambda u, x: cz - 0.0040 + 0.0125 * (1 - u * u) + 0.0016 + tilt(u * s) * 0.4, lambda u, x: cz - 0.0040 + 0.0125 * (1 - u * u) - 0.0030 * (1 - 0.6 * u * u) + tilt(u * s) * 0.4)
            else:
                heavy = 0.0078 if self.look.get("lashes", True) else 0.0036
                T = lambda x: heavy * (0.50 + 0.50 * ease((out(x) + 1) / 1.4))
                far = cx + s * hw
                def over(x):
                    f = max(0, min(1, (out(x) - 1) / 0.26))
                    return top(x) + T(x) if f <= 0 else top(far) + T(far) * (1 - f) + 0.0034 * f
                def below(x):
                    f = max(0, min(1, (out(x) - 1) / 0.26))
                    return top(x) - 0.0006 - 0.0030 * ease((out(x) - 0.7) / 0.3) if f <= 0 else top(far) - 0.0036 * (1 - f) + 0.0034 * f
                e["lash"].fill(cx - hw * (1.04 if s > 0 else 1.26), cx + hw * (1.26 if s > 0 else 1.04), lambda u, x: over(x), lambda u, x: below(x))
                e["under"].fill(cx - hw * (0.15 if s > 0 else 0.98), cx + hw * (0.98 if s > 0 else 0.15), lambda u, x: bottom(x) + 0.0002, lambda u, x: bottom(x) - 0.0014 * ease((out(x) + 0.2) / 0.8))
                e["fold"].fill(cx - hw * 0.72, cx + hw * 0.80, lambda u, x: top(x) + (0.0100 - 0.004 * shut) * big, lambda u, x: top(x) + (0.0100 - 0.004 * shut) * big - 0.0011 * (1 - u * u))
            bz = cz + 0.0430 * big + 0.0085 * brow + 0.0060 * wide - (0.0030 if happy else 0)
            slope = lambda k: -0.0075 * worry * (k + 0.15) - 0.0022 * k * k + (0.0010 + sharp * 0.6) * k + 0.0014
            thick = {"round": 0.0030, "gentle": 0.0026, "sharp": 0.0040}[self.look.get("gaze", "round")] * self.look.get("brows", 1)
            pull = s * 0.0030 * max(0, -worry)
            e["brow"].fill(cx - hw * 1.02 - pull, cx + hw * 1.02 - pull, lambda u, x: bz + slope(out(x + pull)) + thick * (0.55 + 0.45 * (1 - ease((out(x + pull) + 0.4) / 1.5))), lambda u, x: bz + slope(out(x + pull)) - thick * 0.5 * (1 - ease((out(x + pull) + 0.1) / 1.15)))

    def _speak(self, p):
        o, wd, sm = p["open"], p["wide"], p["smile"]
        half = (0.0150 + 0.0060 * max(0, sm) + 0.0050 * o) * (1 + wd * (0.42 if wd < 0 else 0.25))
        arc = lambda u: math.sqrt(max(0, 1 - u * u))
        bow = lambda u: sm * 0.0062 * (u * u - 0.45) * (1 + min(0, wd) * 0.7)
        z = MOUTH_Z - 0.001 * o
        show = o > 0.07
        top, low = (lambda u, x: z + bow(u) + (0.0012 + 0.0055 * o) * arc(u) ** 0.7), (lambda u, x: z + bow(u) * 0.8 - (0.0010 + 0.0250 * o) * arc(u) ** 0.75)
        gone = self.mouth.o.name in self.gone
        for d in (self.mouth, self.tongue, self.teeth):
            d.show(show and not gone)
        self.lip.show(not show and not gone)
        if show:
            self.mouth.fill(-half, half, top, low)
            self.teeth.show(not gone and o > 0.16 and wd > -0.4)
            self.teeth.fill(-half * 0.90, half * 0.90, lambda u, x: top(u, x) - 0.0004, lambda u, x: max(low(u, x), top(u, x) - (0.0020 + 0.0030 * p["teeth"] + 0.0020 * o)))
            self.tongue.show(not gone and o > 0.28)
            self.tongue.fill(-half * 0.62, half * 0.62, lambda u, x: low(u, x) + 0.0100 * o * arc(u), lambda u, x: low(u, x) + 0.0006)
        else:
            self.lip.fill(-half, half, lambda u, x: z + bow(u) + 0.0008 * arc(u) + 0.0002, lambda u, x: z + bow(u) - 0.0012 * arc(u) - 0.0002)

    def _sway(self, p, hm):
        """Long hair hangs down whichever way the head turns, and arrives late."""
        if not self.strands:
            return
        back = hm.to_3x3().inverted()
        down = back @ Vector((0, 0, -1))
        push = back @ Vector((p["trail"], p["trail_side"], 0))
        for o, much, rest, at in self.strands:
            out, whole = [], at.length > 0          # a bead of a braid moves as one
            if whole:
                rest, at = [at], Vector()
            for q in rest:
                y = q
                k = max(0.0, (0.02 - y.z)) * much
                f = min(1.0, k * 3.2)
                long = max(0.0, -0.02 - y.z)
                w = y + (Vector((down.x, down.y, 0)) * long * 0.85 * f) + push * (k * k * 6.5 + k * 0.4)
                # Not through the back.
                if y.y > 0.02 and y.z < -0.12:
                    w.y = max(w.y, 0.050)
                out.extend(w)
            if whole:
                o.location = out
            else:
                o.data.vertices.foreach_set("co", out)
                o.data.update()
