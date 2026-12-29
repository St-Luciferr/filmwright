"""A clay person: built once from a description, then posed by numbers for each frame.

Posed in its own units, where everybody is about 1.3 tall: positions in the world
are divided by `size` first (perform.py does this).

Faces -y (the camera) at yaw 0 and +x at yaw 90. Measures are for a height of
about 1.3; `left` and `right` are as seen by the camera when facing it.
"""
import math
from mathutils import Euler, Matrix, Vector
import bpy
from clay import Tube, ball, clay, empty, mesh

RX, RY, RZ = 0.262, 0.245, 0.262          # the head
INK = (0.030, 0.012, 0.018)


def skull(x, y, z):
    k = 1 + 0.07 * z - 0.09 * z * z       # a little narrower at the chin
    return x * k, y * k, z


def front(x, z):
    """How far forward the face is at x, z (from the middle of the head)."""
    zn = max(-0.999, min(0.999, z / RZ))
    k = (1 + 0.07 * zn - 0.09 * zn * zn) * math.sqrt(1 - zn * zn)
    return -RY * k * math.sqrt(max(0, 1 - (x / (RX * k)) ** 2))


def bend(a, c, l1, l2, pole):
    """The joint between a and c, on the side of `pole`; and c, pulled in if out of reach."""
    d = c - a
    r = max(1e-4, d.length)
    u = d / r
    if r > (l1 + l2) * 0.999:
        r = (l1 + l2) * 0.999
        c = a + u * r
    q = (l1 * l1 - l2 * l2 + r * r) / (2 * r)
    side = pole - u * pole.dot(u)
    return a + u * q + side.normalized() * math.sqrt(max(0, l1 * l1 - q * q)), c


REST = dict(x=0, y=0, z=0, yaw=0, lean=0, tilt=0, crouch=0, stretch=0, head_yaw=0, nod=0, head_tilt=0, look=(0, 0), lid=0.06, happy=0, eyes=1,
            brow=0, worry=0, smile=0.5, open=0, wide=0, teeth=0, sway=0, trail=0, trail_side=0, left=None, right=None, feet=None)
UPPER, FORE, SHOULDER = 0.180, 0.185, Vector((0.135, 0, 0.300))
HIP = 0.40


class Person:
    EYES = 0.98                               # how high the eyes are, for whoever looks at them

    def place(self, v):
        """Where a gesture's hand goes on this body. Another body has other proportions."""
        return v

    def __init__(self, name, look, design=None):
        c = self.look = look
        before = set(bpy.data.objects)
        self.size = c.get("size", 1)
        self.shirt = c.get("wear") == "shirt"
        # Grown-ups are taller, but their heads are not that much bigger.
        self.skull = (1 if self.size < 1.1 else max(0.76, 1 - (self.size - 1) * 0.72)) * c.get("head", 1)
        self.wide, self.tall, self.build, self.limbs = c.get("wide", 1), c.get("tall", 1), c.get("build", 1), c.get("limbs", 1)
        self.shoulder = Vector((SHOULDER.x * (0.45 + 0.55 * self.build), 0, SHOULDER.z))
        # What a design hangs things on. `chest` and `hips` have their origin at the hips.
        self.chest, self.hips = empty("chest"), empty("hips")
        self.skin, self.cloth = clay(name + " skin", c["skin"], 0.55, 0.05), clay(name + " cloth", c["cloth"], 0.8, 0.07, 30)
        self.trim, self.hair = clay(name + " trim", c["trim"], 0.5, 0.08), clay(name + " hair", c["hair"], 0.55, 0.10, 16)
        legs, shoes = clay(name + " legs", c["legs"], 0.8, 0.12, 26), clay(name + " shoes", c["shoes"], 0.6, 0.08)
        ink, lash, white = clay("ink", INK, 0.16, 0), clay(name + " lash", c.get("lash", INK), 0.16, 0), clay("eye white", (0.93, 0.91, 0.87), 0.2, 0)
        self.arms = {s: dict(arm=Tube("arm", self.skin), sleeve=Tube("sleeve", self.cloth, 10), cuff=Tube("cuff", self.trim, 5), bangle=Tube("bangle", self.trim, 4), hand=self._hand(s)) for s in (-1, 1)}
        self.legs = {s: dict(leg=Tube("leg", legs), foot=self._foot(s, shoes)) for s in (-1, 1)}
        self._dress()
        self.neck = Tube("neck", self.skin, 6)

        self.head = h = empty(name + " head")
        self.face = empty("face", h)
        ball("skull", (RX, RY, RZ), self.skin, h, shape=skull, seg=56, rings=40)
        # Hair is a slightly larger skull, sunk below the skin wherever the face is.
        part = c.get("part", 0.18)
        def locks(x, y, z):
            px, py, pz = skull(x, y, z)
            line = 0.52 - 0.62 * abs(x - part) ** 1.25 - 0.35 * max(0, y + 0.35)   # the hairline, with a parting
            down = (z - line) / 0.10 if y < 0.42 else 1
            k = 0.90 + 0.175 * max(0, min(1, down)) ** 0.6
            strand = 1 + 0.008 * math.sin(26 * math.atan2(x - part, max(0.05, z + 0.5)))
            if z < -0.35:
                k = min(k, 1.075 - 0.30 * (-z - 0.35))
            return px * k * strand, py * k * strand, pz * k
        hair = ball("hair", (RX, RY, RZ), self.hair, h, shape=locks, seg=120, rings=80)
        hair.hide_render = c.get("style") == "bald"
        self._extras(h, c)
        ears = [ball("ear", (0.030, 0.034, 0.048), self.skin, h, (s * 0.258, -0.010, -0.040)) for s in (-1, 1)]
        for s in (-1, 1):
            if c.get("earrings"):
                ball("earring", 0.017, self.trim, h, (s * 0.268, -0.030, -0.100), seg=14, rings=10)
        k = c.get("nose", 1)
        nose = ball("nose", (0.021 * k, 0.022 * k, 0.018 * k), self.skin, h, (0, front(0, -0.060) - 0.008, -0.060), seg=18, rings=12)
        self.eyes = []
        for s in (-1, 1):
            x, z = s * 0.098, 0.012
            socket = empty("eye", h, (x, front(x, z) + 0.021, z))
            socket.rotation_euler.z = math.radians(s * 13)
            ew = ball("eyeball", (0.063, 0.036, 0.081), white, socket)
            g = empty("gaze", socket)
            iris = ball("iris", (0.050, 0.013, 0.065), clay(name + " iris", c.get("iris", (0.13, 0.045, 0.02)), 0.15, 0), g, (0, -0.0242, 0))
            pup = ball("pupil", (0.036, 0.0095, 0.050), ink, g, (0, -0.0300, 0))
            glint = [ball("glint", (r, 0.004, r * 1.2), clay("glint", (1, 1, 1), 0.3, 0, emit=1.6), g, (gx, -0.0375, gz), seg=12, rings=8) for r, gx, gz in ((0.0115, -0.015, 0.022), (0.005, 0.013, -0.017))]
            shell = empty("shell", socket)
            shell.scale = (0.0700, 0.0440, 0.0890)
            lid = ball("lid", 1, self.skin, shell, seg=40, rings=28, keep=0.5)
            n = 40
            edge = [(math.cos(2 * math.pi * k / n) * r, math.sin(2 * math.pi * k / n) * r, dz) for r, dz in ((1.0, 0.07), (1.075, -0.02), (1.0, -0.11)) for k in range(n)]
            mesh("lash", edge, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(2) for k in range(n)], lash, lid)
            smile = Tube("smile eye", lash, 12, 10, h)
            pts = [Vector((x + 0.052 * math.cos(a), front(x + 0.052 * math.cos(a), z - 0.018 + 0.045 * math.sin(a)) - 0.004, z - 0.018 + 0.045 * math.sin(a))) for a in (math.pi * (0.06 + 0.88 * k / 11) for k in range(12))]
            smile.along(pts, [0.0045 + 0.0055 * math.sin(math.pi * k / 11) for k in range(12)])
            brow = ball("brow", (0.046, 0.013, 0.011), self.hair, h)
            self.eyes.append(dict(s=s, x=x, z=z, socket=socket, parts=[ew, iris, pup, lid, *lid.children], glint=glint, gaze=g, lid=lid, smile=smile.o, brow=brow))
        self.mouth, self.teeth, self.tongue = self._decal("mouth", clay("mouth", (0.16, 0.012, 0.022), 0.5, 0), 0.0025), self._decal("teeth", white, 0.0045), self._decal("tongue", clay("tongue", (0.72, 0.13, 0.14), 0.4, 0), 0.0040)
        self.lip = Tube("lip", clay(name + " lip", c.get("lip", (0.24, 0.05, 0.04)), 0.5, 0), 16, 8, h)
        for s in (-1, 1):
            o = self._decal("cheek", clay(name + " blush", c.get("blush", (0.60, 0.13, 0.075)), 0.8, 0), 0.0018)
            self._fill(o, s * 0.158, -0.085, 0.030, lambda u: 0.017 * math.sqrt(1 - u * u), lambda u: -0.017 * math.sqrt(1 - u * u))
        if c.get("flower"):
            f = empty("flower", h, (0.175, -0.120, 0.190))
            f.rotation_euler = Vector((0.175, -0.120, 0.190)).to_track_quat("Z", "Y").to_euler()
            for ring, (n, r, size, lift) in enumerate(((11, 0.043, 0.021, 0.0), (8, 0.026, 0.019, 0.014), (1, 0, 0.018, 0.026))):
                for k in range(n):
                    a = 2 * math.pi * (k + ring * 0.5) / n
                    ball("petal", (size, size, size * 0.7), clay("marigold" if ring < 2 else "marigold heart", (0.95, 0.30, 0.015) if ring < 2 else (0.98, 0.52, 0.04), 0.7, 0.1, 40), f, (math.cos(a) * r, math.sin(a) * r, lift), seg=12, rings=8)
        self.plait = [ball("plait", (0.047 - i * 0.0032, 0.043 - i * 0.003, 0.043), self.hair if i != 7 else self.trim, seg=18, rings=12) for i in range(9)] if c.get("style") == "plait" else []
        arms, feet = self.arms.values(), [q["foot"] for q in self.legs.values()]
        self.parts = {
            "hair": [hair, *self.plait], "ears": ears, "nose": [nose], "brows": [e["brow"] for e in self.eyes], "clothes": [self.dress],
            "sleeves": [a[k].o for a in arms for k in ("sleeve", "cuff")], "bangles": [a["bangle"].o for a in arms],
            "arms": [a["arm"].o for a in arms], "legs": [q["leg"].o for q in self.legs.values()], "shoes": [o for f in feet for o in f.children],
            "hands": [o for a in arms for o in a["hand"]["root"].children_recursive if o.data], "neck": [self.neck.o],
        }
        self.move = None
        if design:
            design.dress(self)
            self.move = getattr(design, "move", None)
        # Everything is built and posed at one size; this makes it another.
        self.root = empty(name)
        self.root.scale = (self.size,) * 3
        for o in set(bpy.data.objects) - before - {self.root}:
            if o.parent is None:
                o.parent = self.root

    def hide(self, *names):
        """Take away parts of the usual body, for a design that has its own."""
        for n in names:
            for o in self.parts[n]:
                o.hide_render = True

    def hand(self, side):
        """What moves with a hand: its origin is the wrist, and the fingers point down its z."""
        return self.arms[1 if side == "right" else -1]["hand"]["root"]

    def foot(self, side):
        return self.legs[1 if side == "right" else -1]["foot"]

    def _extras(self, h, c):
        """What sits on the head: hair at the back, hats, glasses, a beard."""
        if c.get("style") == "bun":
            ball("bun", (0.105, 0.095, 0.095), self.hair, h, (0.02, 0.165, 0.215), seg=30, rings=20)
        if c.get("style") == "long":
            ball("long hair", (0.235, 0.115, 0.300), self.hair, h, (0, 0.150, -0.165), lambda x, y, z: (x * (1 - 0.10 * z), y, z), 40, 26)
        hat, band = c.get("hat"), clay("hat band", (0.10, 0.09, 0.12), 0.7, 0.1)
        if hat == "topi":
            top = clay("topi " + str(c["trim"]), c["trim"], 0.85, 0.16, 26)
            t = empty("topi", h, (0, 0.02, 0.165))
            t.rotation_euler = (math.radians(-9), math.radians(5), 0)
            n = 40
            v = [(math.cos(2 * math.pi * k / n) * r, math.sin(2 * math.pi * k / n) * r * 0.95, z + 0.022 * math.cos(2 * math.pi * k / n)) for r, z in ((0.226, 0), (0.232, 0.035), (0.205, 0.140), (0.185, 0.160), (0.02, 0.150)) for k in range(n)]
            mesh("topi", v, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(4) for k in range(n)], top, t)
        if hat == "straw":
            straw = clay("straw", (0.80, 0.58, 0.24), 0.9, 0.2, 20)
            ball("crown", (0.225, 0.220, 0.130), straw, h, (0, 0.02, 0.185), seg=36, rings=22)
            ball("brim", (0.400, 0.390, 0.024), straw, h, (0, 0.01, 0.160), lambda x, y, z: (x, y, z - 1.6 * (x * x + y * y) * 0.8), 44, 14)
            ball("band", (0.232, 0.227, 0.026), band, h, (0, 0.02, 0.182), seg=36, rings=10)
        if hat == "scarf":
            ball("scarf", (0.287, 0.272, 0.287), self.trim, h, (0, 0.022, 0.012), lambda x, y, z: tuple(q * (0.86 if y < -0.25 - 0.45 * z else 1) for q in (x, y, z)), 80, 56)
        if c.get("glasses"):
            for s in (-1, 1):
                t = Tube("rim", band, 25, 8, h)
                t.along([Vector((s * 0.098 + 0.088 * math.cos(a), front(s * 0.098, 0.012) - 0.040, 0.012 + 0.098 * math.sin(a))) for a in (2 * math.pi * k / 24 for k in range(25))], [0.006] * 25)
            t = Tube("bridge", band, 4, 8, h)
            t.along([Vector((-0.012 + 0.008 * k, front(0, 0.03) - 0.034, 0.03)) for k in range(4)], [0.006] * 4)
        if c.get("beard"):
            def beard(x, y, z):
                px, py, pz = skull(x, y, z)
                edge = -0.44 - 0.10 * math.cos(min(1.5, abs(x) * 2.4) * 2)
                k = 0.90 + 0.19 * max(0, min(1, (edge - z) / 0.12)) ** 0.7 if y < 0.25 else 0.85
                return px * k, py * k, pz * (k + (0.10 if y < 0 and z < -0.7 else 0))
            ball("beard", (RX, RY, RZ), self.hair, h, shape=beard, seg=90, rings=60)
        if c.get("moustache") or c.get("beard"):
            for s in (-1, 1):
                ball("moustache", (0.044, 0.014, 0.014), self.hair, h, (s * 0.036, front(s * 0.036, -0.092) - 0.004, -0.092), rot=(0, s * 0.28, s * 0.15), seg=18, rings=12)

    def _hand(self, s):
        h = empty("hand")
        ball("palm", (0.036, 0.024, 0.042), self.skin, h, (0, 0, -0.026), seg=20, rings=14)
        fingers = []
        for i, a in enumerate((-19, -6, 7, 20)):
            f = empty("finger", h, (math.sin(math.radians(a)) * 0.040 + (i - 1.5) * 0.004, 0, -0.052))
            f.rotation_euler.y = math.radians(-a * 0.9)
            ball("finger", (0.0105, 0.0105, 0.026 if i in (1, 2) else 0.022), self.skin, f, (0, 0, -0.018), seg=12, rings=10)
            fingers.append(f)
        t = empty("thumb", h, (-s * 0.030, -0.006, -0.018))
        t.rotation_euler.y = math.radians(s * 52)
        ball("thumb", (0.011, 0.011, 0.024), self.skin, t, (0, 0, -0.017), seg=12, rings=10)
        return dict(root=h, fingers=fingers, thumb=t)

    def _foot(self, s, mat):
        f = empty("foot")
        ball("shoe", (0.050, 0.088, 0.036), mat, f, (0, -0.036, -0.004), shape=lambda x, y, z: (x * (1 - 0.16 * y), y, max(-0.75, z) * (1 + 0.25 * y)), seg=26, rings=18)
        ball("ankle", (0.030, 0.034, 0.030), self.skin, f, (0, 0.004, 0.022), seg=16, rings=12)
        return f

    N, R = 40, 24

    def _dress(self):
        n = self.N
        faces = [(i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n) for i in range(self.R - 1) for j in range(n)]
        self.dress = mesh("dress", [(0, 0, 0)] * (self.R * n), faces, [self.cloth, self.trim])
        band = [1 if f // n in (0, 1, 19, 20) else 0 for f in range(len(faces))]
        self.dress.data.polygons.foreach_set("material_index", band)

    def _decal(self, name, mat, lift):
        c, r = 30, 7
        o = mesh(name, [(0, 0, 0)] * (c * r), [(i * c + j, i * c + j + 1, (i + 1) * c + j + 1, (i + 1) * c + j) for i in range(r - 1) for j in range(c - 1)], mat, self.head)
        o["lift"] = lift
        return o

    def _fill(self, o, cx, cz, half, top, bottom):
        out = []
        for i in range(7):
            for j in range(30):
                u, t = -math.cos(math.pi * j / 29), i / 6
                x, z = cx + half * u, cz + top(u) * (1 - t) + bottom(u) * t
                out += (x, front(x, z) - o["lift"], z)
        o.data.vertices.foreach_set("co", out)
        o.data.update()

    def frame(self, p):
        """The body's own space, and the shoulders, for a pose. Used to place hands before posing."""
        r = math.radians
        root = Matrix.Translation((p["x"], p["y"], p["z"])) @ Matrix.Rotation(r(p["yaw"]), 4, "Z")
        hip = root @ Matrix.Translation((0, 0, HIP - p["crouch"]))
        torso = hip @ Matrix.Rotation(r(p["tilt"]), 4, "Y") @ Matrix.Rotation(r(p["lean"]), 4, "X")
        return root, hip, torso

    def pose(self, **given):
        """`left`/`right`: (hand position, elbow pole, curl 0..1, point, twist in degrees) — see gestures in `perform.py`."""
        p = {**REST, **given}
        r = math.radians
        root, hip, torso = self.frame(p)
        st = 1 + p["stretch"]
        up = torso @ Matrix.Scale(st, 4, (0, 0, 1))
        self.chest.matrix_basis, self.hips.matrix_basis = up, hip
        fat = self.limbs
        self.hands = {}
        for s, key in ((-1, "left"), (1, "right")):
            a = up @ Vector((self.shoulder.x * s, 0, self.shoulder.z))
            want, pole, curl, point, twist = p[key]
            e, w = bend(a, want, UPPER, FORE, pole)
            arm, d = self.arms[s], (w - e).normalized()
            arm["arm"].through(a, e, w, (0.040 * fat, 0.034 * fat, 0.027 * fat), 0.5)
            q = a.lerp(e, 0.86)
            arm["sleeve"].through(a, a.lerp(q, 0.5), q, (0.056 * fat, 0.063 * fat, 0.062 * fat), 0)
            arm["cuff"].along([q - (e - a).normalized() * 0.006 * k for k in (2, 1, 0, -1, -2)], [0.064 * fat] * 5)
            arm["bangle"].along([w - d * (0.030 + 0.005 * k) for k in (1.5, 0.5, -0.5, -1.5)], [0.034 * fat] * 4)
            h = arm["hand"]
            h["root"].location = w
            h["root"].rotation_euler = (d.to_track_quat("-Z", "Y") @ Euler((0, 0, r(twist))).to_quaternion()).to_euler()
            for i, f in enumerate(h["fingers"]):
                f.rotation_euler.x = r(-105 * (0 if point and i == (1 if s > 0 else 2) else 1 if point else curl))
            h["thumb"].rotation_euler.y = r(s * (52 - 40 * curl))
            self.hands[s] = w + d * 0.05
        for s in (-1, 1):
            a = hip @ Vector((0.066 * s, 0, 0))
            pos, yaw, pitch = p["feet"][s] if p["feet"] else (root @ Vector((0.080 * s, 0, 0.042)), p["yaw"], 0)
            k, f = bend(a, pos, 0.185, 0.185, Matrix.Rotation(r(yaw), 3, "Z") @ Vector((0.12 * s, -1, 0)))
            self.legs[s]["leg"].through(a, k, f + Vector((0, 0, 0.012)), [q * fat for q in ((0.076, 0.064, 0.052) if self.shirt else (0.062, 0.052, 0.040))], 0.3)
            foot = self.legs[s]["foot"]
            foot.location, foot.rotation_mode = f, "ZYX"
            foot.rotation_euler = (r(pitch), 0, r(yaw + 10 * s * (1 - min(1, abs(yaw) / 60))))
        # The dress: fitted to the torso above, hanging from the hips below.
        out, turn = [], Matrix.Rotation(r(p["yaw"]), 4, "Z").to_3x3()
        drift = Vector((p["sway"], p.get("sway_y", 0), 0))
        hem, flare = {"shirt": (0.050, 0.10), "robe": (0.300, 0.75)}.get(self.look.get("wear"), (0.148, 1))
        for i in range(self.R):
            v = i / (self.R - 1)
            z = 0.352 - (0.352 + hem) * min(1, v / 0.87) if v < 0.88 else -hem + (v - 0.87) * 0.42
            zz = max(0, -z / hem)
            wide = 0.058 + 0.096 * min(1, max(0, (0.352 - z) / 0.085)) ** 0.55 if z > 0 else 0.154
            wide += 0.012 * max(0, 1 - abs(z - 0.27) / 0.08) - 0.020 * max(0, 1 - abs(z - 0.13) / 0.11) + 0.075 * flare * zz ** 1.2
            if v >= 0.88:
                wide -= 0.035 * (v - 0.87) / 0.13
            wide *= 1 + (self.build - 1) * min(1, max(0, (0.352 - z) / 0.10))
            for j in range(self.N):
                a = 2 * math.pi * j / self.N
                fold = 1 + 0.045 * flare * zz * math.sin(a * 7 + 0.6)
                q = Vector((math.cos(a) * wide * fold, math.sin(a) * wide * 0.80 * fold, z))
                high = up @ q
                low = hip.translation + turn @ q + drift * zz * zz
                k = min(1, max(0, (z + 0.02) / 0.16))
                out.extend(low.lerp(high, k * k * (3 - 2 * k)))
        self.dress.data.vertices.foreach_set("co", out)
        self.dress.data.update()
        # Head
        base = up @ Vector((0, 0, 0.345))
        hm = Matrix.Rotation(r(p["yaw"] + p["head_yaw"]), 4, "Z") @ Matrix.Rotation(r(p["head_tilt"] + p["tilt"] * 0.5), 4, "Y") @ Matrix.Rotation(r(p["nod"] + p["lean"] * 0.4), 4, "X")
        q = self.skull
        c = base + hm.to_3x3() @ Vector((0, -0.012, 0.268 * self.tall)) * q
        self.neck.through(up @ Vector((0, 0, 0.30)), base, base.lerp(c, 0.4), (0.050, 0.043, 0.044), 0.3)
        self.head.matrix_basis = Matrix.Translation(c) @ hm @ Matrix.Diagonal((q * self.wide * (1 - p["stretch"] * 0.4), q * (1 - p["stretch"] * 0.4), q * self.tall * (1 + p["stretch"] * 0.8), 1))
        self.eye = c + hm.to_3x3() @ Vector((0, -RY, 0.01)) * q
        for e in self.eyes:
            s, big = e["s"], p["eyes"] * self.look.get("eyes", 1)
            for o in e["parts"]:
                o.hide_render = p["happy"] > 0.5
            for o in e["glint"]:
                o.hide_render = p["happy"] > 0.5 or p["lid"] > 0.8
            e["smile"].hide_render = p["happy"] <= 0.5
            e["socket"].scale = (big,) * 3
            gx, gz = p["look"][0] * 0.017, p["look"][1] * 0.021
            e["gaze"].location = (gx, 0.036 * (1 - math.sqrt(1 - (gx / 0.063) ** 2 - (gz / 0.081) ** 2)), gz)
            e["gaze"].rotation_euler = (r(p["look"][1] * -9), 0, r(p["look"][0] * 11))
            e["lid"].rotation_euler.x = r(-64 + 104 * max(0, min(1, p["lid"])))
            e["lid"].rotation_euler.y = r(s * p["worry"] * 17)      # slanted lids do more than brows
            z = 0.124 + 0.024 * p["brow"] + 0.03 * (big - 1) + 0.030 * min(0, p["worry"])
            e["brow"].location = (e["x"] * 1.02, front(e["x"], z) - 0.007 + 0.007 * min(0, p["worry"]), z)
            e["brow"].rotation_euler = (0, r(s * (p["worry"] * 19 + 5)), r(s * 16))
        # Mouth
        o, wd, sm = p["open"], p["wide"], p["smile"]
        half = (0.050 + 0.014 * max(0, sm)) * (1 + wd * (0.48 if wd < 0 else 0.22))
        arc = lambda u: math.sqrt(max(0, 1 - u * u))
        curve = lambda u: sm * 0.026 * (u * u - 0.5) * (1 + min(0, wd) * 0.7)
        top, bottom = lambda u: curve(u) + (0.002 + o * (0.014 - 0.012 * wd * (wd < 0))) * arc(u), lambda u: curve(u) - (0.002 + o * 0.074) * arc(u) ** 0.8
        cz = -0.128 + o * 0.010
        self._fill(self.mouth, 0, cz, half, top, bottom)
        show = o > 0.10
        for q in (self.mouth, self.teeth, self.tongue):
            q.hide_render = not show
        self.teeth.hide_render = not show or wd < -0.35
        deep = min(0.85, 0.24 + p["teeth"] * 0.4)
        self._fill(self.teeth, 0, cz, half * 0.93, lambda u: top(u) * 0.97 + bottom(u) * 0.03, lambda u: top(u) * (1 - deep) + bottom(u) * deep)
        self._fill(self.tongue, 0, cz, half * 0.68, lambda u: bottom(u) + 0.030 * o * arc(u), lambda u: bottom(u) * 0.97 + 0.001)
        self.tongue.hide_render = o < 0.3
        us = [-math.cos(math.pi * k / 15) for k in range(16)]
        self.lip.o.hide_render = show
        self.lip.along([Vector((half * u, front(half * u, cz + curve(u)) - 0.001, cz + curve(u))) for u in us], [0.0035 + 0.003 * math.sin(math.pi * k / 15) for k in range(16)])
        # The plait hangs from the back of the head and arrives late.
        if self.plait:
            a, m = c + hm.to_3x3() @ Vector((-0.205, 0.085, -0.095)), torso
            for i, b in enumerate(self.plait):
                k = i / 8
                swing = Vector((p["trail"], p["trail_side"], 0)) * k ** 1.5
                q = max(0, min(1, k / 0.45))
                b.location = a.lerp(m @ Vector((-0.120, -0.150, 0.255)), q * q * (3 - 2 * q)) if k <= 0.45 else m @ Vector((-0.120 + 0.012 * (k - 0.45), -0.150 - 0.035 * (k - 0.45), 0.255 - 0.50 * (k - 0.45)))
                b.location += swing * 0.6 + Vector((0, 0, 0.3 * swing.length * k))
                b.rotation_euler = (0, r(24 if i % 2 else -24), r(p["yaw"]))
