"""A goat. Faces +x in its own space, where it is about 0.95 tall at the horns."""
import math
from mathutils import Matrix, Vector
from clay import Tube, ball, clay, empty

SHOULDER = Vector((0.235, 0, 0.545))


class Goat:
    def __init__(self, name, look):
        coat, patch = clay(name + " coat", look["coat"], 0.85, 0.22, 30), clay(name + " patch", look["patch"], 0.85, 0.22, 30)
        self.size = look.get("size", 1)
        hoof, horn, ink = clay("hoof", (0.09, 0.05, 0.05), 0.5, 0.05), clay("horn", (0.27, 0.19, 0.15), 0.55, 0.15, 40), clay("ink", (0.03, 0.012, 0.018), 0.16, 0)
        pink = clay("goat nose", (0.80, 0.34, 0.30), 0.5, 0.05)
        self.root = empty(name)
        self.root.scale = (self.size,) * 3
        ball("belly", (0.335, 0.165, 0.180), coat, self.root, (0, 0, 0.455), lambda x, y, z: (x, y * (1 + 0.10 * x), z * (1 + 0.05 * math.cos(3 * x))), 48, 32)
        # The brown saddle: the same body a hair larger, sunk everywhere else.
        def saddle(x, y, z):
            k = max(0, min(1, (0.62 - math.hypot((x + 0.34) * 1.1, y * 0.62)) / 0.09)) if z > -0.2 else 0
            j = 0.93 + 0.085 * k
            return x * j, y * (1 + 0.10 * x) * j, z * (1 + 0.05 * math.cos(3 * x)) * j
        ball("saddle", (0.335, 0.165, 0.180), patch, self.root, (0, 0, 0.455), saddle, 80, 56)
        self.legs = []
        for x in (-0.215, 0.205):
            for y in (-0.085, 0.085):
                h = ball("hoof", (0.038, 0.036, 0.040), hoof, self.root, shape=lambda a, b, c: (a, b, max(-0.72, c)), seg=16, rings=12)
                # Diagonal pairs move together.
                self.legs.append((Tube("goat leg", coat, 10, 14, self.root), h, x, y, 0 if (x > 0) == (y > 0) else 0.5))
        self.tail = empty("tail", self.root, (-0.318, 0, 0.545))
        ball("tail", (0.070, 0.026, 0.034), coat, self.tail, (-0.045, 0, 0.022), rot=(0, 0.6, 0))
        self.neck, self.collar = Tube("goat neck", coat, 14, 24, self.root), Tube("collar", clay(name + " collar", look.get("collar", (0.70, 0.045, 0.14)), 0.6, 0.1), 4, 24, self.root)
        self.bell = ball("bell", (0.030, 0.030, 0.034), clay("bell", (0.90, 0.55, 0.10), 0.3, 0), self.root)
        h = self.head = empty("goat head", self.root)
        ball("goat skull", (0.112, 0.080, 0.092), coat, h, (0.015, 0, 0.012), seg=36, rings=24)
        ball("muzzle", (0.112, 0.056, 0.054), coat, h, (0.112, 0, -0.022), lambda x, y, z: (x, y * (1 - 0.14 * x), z * (1 - 0.10 * x)), 32, 20)
        ball("nose", (0.020, 0.036, 0.022), pink, h, (0.212, 0, -0.006), seg=18, rings=12)
        for y in (-1, 1):
            ball("nostril", 0.0055, ink, h, (0.230, y * 0.016, -0.005), seg=8, rings=6)
        self.jaw = empty("jaw", h, (0.030, 0, -0.050))
        ball("jaw", (0.090, 0.043, 0.024), coat, self.jaw, (0.085, 0, -0.016))
        ball("goat tongue", (0.055, 0.026, 0.010), clay("tongue", (0.72, 0.13, 0.14), 0.4, 0), self.jaw, (0.095, 0, 0.006))
        ball("beard", (0.020, 0.018, 0.052), coat, self.jaw, (0.115, 0, -0.070), lambda x, y, z: (x * (0.7 + 0.5 * z), y * (0.7 + 0.5 * z), z), 14, 12)
        self.ears, self.lids = [], []
        for y in (-1, 1):
            e = empty("ear", h, (-0.040, y * 0.070, 0.045))
            ball("ear", (0.034, 0.088, 0.016), patch, e, (0, y * 0.074, 0), seg=20, rings=14)
            self.ears.append((e, y))
            s = empty("goat eye", h, (0.062, y * 0.066, 0.042))
            s.rotation_euler.z = math.radians(y * 24)
            ball("goat eyeball", (0.031, 0.026, 0.033), clay("goat iris", (0.95, 0.62, 0.16), 0.2, 0), s)
            ball("bar", (0.018, 0.010, 0.0075), ink, s, (0.003, y * 0.0195, 0.001), seg=14, rings=8)
            ball("glint", 0.0045, clay("glint", (1, 1, 1), 0.3, 0, emit=1.6), s, (0.009, y * 0.027, 0.010), seg=8, rings=6)
            self.lids.append((ball("goat lid", (0.0345, 0.0300, 0.0365), coat, s, keep=0.5), y))
            if look.get("horns") is False:
                continue
            t = Tube("horn", horn, 12, 12, h)
            pts = [Vector((-0.010 - 0.150 * k ** 1.4, y * (0.034 + 0.030 * k), 0.085 + 0.165 * k - 0.055 * k * k)) for k in (i / 11 for i in range(12))]
            t.along(pts, [0.021 * (1 - 0.72 * i / 11) for i in range(12)])

    @staticmethod
    def mouth(neck, reach):
        """Where the mouth is, in its own space, looking straight ahead."""
        a, l, b = math.radians(neck), 0.235 + 0.11 * reach, math.radians(neck * 0.35)
        x, z = SHOULDER.x + math.sin(a) * l + 0.020, SHOULDER.z + math.cos(a) * l + 0.010
        return x + 0.205 * math.cos(b) - 0.045 * math.sin(b), z - 0.205 * math.sin(b) - 0.045 * math.cos(b)

    def aim(self, x, z):
        """The neck that brings the mouth nearest to a point."""
        def miss(n, q):
            mx, mz = self.mouth(n, q)
            return (mx - x) ** 2 + (mz - z) ** 2 + 0.0004 * q
        return min(((n, q / 5) for n in range(0, 150, 3) for q in range(6)), key=lambda k: miss(*k))

    def pose(self, neck=35, reach=0, jaw=0, ears=0, wag=0, lid=0.1, nod=0, yaw=0, roll=0, lean=0, stride=0, going=0, lie=0):
        """`neck` degrees forward of upright, `reach` 0..1 longer, `yaw` turns the head to the camera (+)."""
        r = math.radians
        for t, hoof, x, y, late in self.legs:
            k = (stride + late) % 1
            # On the ground for 0.6 of the stride, going back as fast as the body goes on.
            along, up = (0.13 - 0.26 * k / 0.6, 0) if k < 0.6 else (-0.13 + 0.26 * (k - 0.6) / 0.4, math.sin(math.pi * (k - 0.6) / 0.4) * 0.07)
            fx, fz = x + along * going + 0.10 * lie * (1 if x > 0 else -1), up * going
            t.through((x, y, 0.40), (x + 0.012 + (0.05 if x > 0 else -0.03) * going * min(1, up * 14) + 0.10 * lie, y * (1 + 0.5 * lie), 0.22 + fz * 0.6), (fx, y, 0.07 + fz), (0.056, 0.036, 0.031), 0.4)
            hoof.location = (fx + 0.004, y, 0.030 + fz)
        a, l = r(neck), 0.235 + 0.11 * reach
        s = SHOULDER + Vector((lean * 0.05, 0, 0))
        end = s + Vector((math.sin(a), -0.10 * math.sin(r(yaw)), math.cos(a))) * l
        mid = s.lerp(end, 0.5) + Vector((0.030, 0, -0.012))
        self.neck.through(s + Vector((-0.055, 0, -0.065)), mid, end, (0.128, 0.086, 0.070), 0.7)
        d = (end - s).normalized()
        c = s.lerp(end, 0.56) + Vector((0.012, 0, -0.008))
        self.collar.along([c + d * k for k in (-0.012, -0.004, 0.004, 0.012)], [0.087] * 4)
        self.bell.location = c + d * 0.02 + Vector((0.088, 0, -0.062))
        self.head.location = end + Vector((0.020, 0, 0.010))
        self.head.rotation_euler = (r(roll), r(neck * 0.35 + nod), r(-yaw))
        self.jaw.rotation_euler.y = r(24 * jaw)
        for e, y in self.ears:
            e.rotation_euler = (r(y * (-20 + 38 * ears)), 0, r(y * 16))
        for o, y in self.lids:
            o.rotation_euler.x = r(-y * (-70 + 105 * max(0, min(1, lid))))
        self.tail.rotation_euler = (0, r(18), r(wag * 34))
        self.head.rotation_mode = "XYZ"

    def world(self, point):
        """A point given in the head's space."""
        m = Matrix.LocRotScale(self.root.location, self.root.rotation_euler, self.root.scale) @ Matrix.LocRotScale(self.head.location, self.head.rotation_euler, None)
        return m @ Vector(point)
