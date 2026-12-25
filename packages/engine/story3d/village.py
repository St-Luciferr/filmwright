"""A hill village, or the open meadow above it. `build()` makes it, `live(t)` moves what lives in it.

The path runs along x at y = 0. Where people can stand is listed in `worlds/village/world.json`.
A world's own places can use what is here: `tree`, `house`, `hen`, `mountains`, `clouds`, `birds`, and `live` to move them.
"""
import math
import random
import bpy
from mathutils import Vector, noise
from clay import Tube, again, ball, blend, box, clay, empty, glow, light, mesh

moving = {}


def ground(x, y):
    """Height of the land: a yard, then terraces cut into a hill."""
    far = max(0, y - 6.2)
    rise = far * 0.26 + 0.9 * math.sin(x * 0.16 + 0.8) * min(1, far / 7) + 0.35 * math.sin(x * 0.43) * min(1, far / 5)
    if rise <= 0 or far == 0:
        return 0.02 * math.sin(x * 1.7) * math.sin(y * 1.3) - max(0, -y - 2.2) * 0.02
    step = 0.42
    n, f = math.floor(rise / step), (rise / step) % 1
    return step * (n + max(0, min(1, (f - 0.78) / 0.22)))


def land():
    xs, ys = [-17 + i * 0.16 for i in range(226)], [-4.5 + 0.16 * j for j in range(172)]
    v = [(x, y, ground(x, y)) for y in ys for x in xs]
    w = len(xs)
    f = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(len(ys) - 1) for i in range(w - 1)]
    mesh("land", v, f, blend("grass", [(0.10, (0.20, 0.145, 0.05)), (0.35, (0.14, 0.23, 0.045)), (0.80, (0.17, 0.36, 0.05)), (1.0, (0.33, 0.54, 0.085))], "slope", noise=0.12, scale=1.6), smooth=False)
    # The path, a hand's breadth above the grass so that its edge is soft clay.
    n, m = 110, 9
    pv = []
    for i in range(n):
        x = -9 + i * 0.16
        half = 0.62 + 0.06 * math.sin(x * 1.9) + 0.05 * math.sin(x * 4.1)
        for j in range(m):
            u = -1 + 2 * j / (m - 1)
            pv.append((x, 0.02 + u * half + 0.06 * math.sin(x * 0.8), 0.030 * (1 - abs(u) ** 5) - 0.012))
    earth = clay("path", (0.66, 0.40, 0.19), 0.95, 0.25, 5)
    mesh("path", pv, [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for i in range(n - 1) for j in range(m - 1)], earth)


def house_path():
    earth = clay("path", (0.66, 0.40, 0.19), 0.95, 0.25, 5)
    pv = [(2.62 + 0.24 * u + 0.12 * math.sin(k * 3), 0.4 + 2.15 * k, 0.022 * (1 - abs(u) ** 5) - 0.008) for k in (i / 14 for i in range(15)) for u in (-1, -0.6, 0, 0.6, 1)]
    mesh("house path", pv, [(i * 5 + j, i * 5 + j + 1, (i + 1) * 5 + j + 1, (i + 1) * 5 + j) for i in range(14) for j in range(4)], earth)


def mountains():
    snow = blend("mountain", [(3.4, (0.13, 0.27, 0.30)), (6.5, (0.16, 0.28, 0.46)), (8.9, (0.24, 0.36, 0.56)), (9.4, (0.93, 0.95, 0.98)), (17, (1.0, 0.99, 0.96))], "height", noise=1.5, scale=0.55)
    for cx, cy, h, w, seed in ((-17, 47, 13.0, 10, 1), (-4.5, 50, 16.4, 12, 2), (9.5, 48, 14.0, 11, 3), (22, 50, 15.0, 12, 4), (-31, 50, 12, 11, 5), (2.5, 41, 9.0, 8, 6), (-11, 40, 8.6, 8, 7), (16.5, 42, 9.2, 9, 8)):
        n, v = 44, []
        for j in range(n + 1):
            for i in range(n + 1):
                x, y = (i / n * 2 - 1), (j / n * 2 - 1)
                d = max(0, 1 - (abs(x) ** 1.25 + abs(y) ** 1.25) ** 0.8)
                k = noise.fractal(Vector((x * 2.1 + seed * 7, y * 2.1, seed)), 1.0, 2.1, 5) * 0.21 * min(1, d * 3)
                v.append((cx + x * w, cy + y * w * 0.8, h * max(0, d ** 1.08 + k * (1.25 - d)) - 0.6))
        mesh("mountain", v, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)], snow, smooth=False)


def house(at, turn=0, scale=1, wall=(0.86, 0.66, 0.40), roof=(0.12, 0.13, 0.22), big=False):
    h = empty("house", at=at)
    h.rotation_euler.z, h.scale = math.radians(turn), (scale,) * 3
    key = "".join(f"{c:.2f}" for c in wall)
    plaster, red = clay("plaster" + key, wall, 0.9, 0.16, 5), clay("red earth", (0.42, 0.115, 0.055), 0.95, 0.2, 6)
    wood, dark, warm = clay("wood", (0.20, 0.085, 0.04), 0.7, 0.12, 12), clay("dark", (0.05, 0.03, 0.06), 0.9, 0), glow("window glow", (1.0, 0.60, 0.22), 1.15)
    w, d = 2.05, 1.5
    box("wall", (w, d, 1.16), (0, 0, 0.66), plaster, h, 0.05)
    box("base", (w + 0.09, d + 0.09, 0.42), (0, 0, 0.20), red, h, 0.05)
    door = clay("door", (0.055, 0.27, 0.30), 0.6, 0.1, 12)
    box("frame", (0.50, 0.10, 0.90), (0.05, -d / 2 - 0.035, 0.44), wood, h, 0.02)
    box("door", (0.39, 0.10, 0.81), (0.05, -d / 2 - 0.060, 0.42), door, h, 0.02)
    ball("knob", 0.022, clay("bell", (0.90, 0.55, 0.10), 0.3, 0), h, (0.18, -d / 2 - 0.125, 0.42), seg=12, rings=8)
    box("step", (0.62, 0.26, 0.09), (0.05, -d / 2 - 0.18, 0.05), clay("stone 1", (0.40, 0.36, 0.37), 0.95, 0.25, 6), h, 0.03)
    for x in (-0.66, 0.70):
        box("frame", (0.46, 0.08, 0.46), (x, -d / 2 - 0.02, 0.86), wood, h, 0.02)
        box("glass", (0.35, 0.05, 0.35), (x, -d / 2 - 0.055, 0.86), warm, h, 0.01)
        box("bar", (0.030, 0.03, 0.36), (x, -d / 2 - 0.085, 0.86), wood, h, 0.004)
        box("bar", (0.36, 0.03, 0.030), (x, -d / 2 - 0.085, 0.86), wood, h, 0.004)
        if big:
            box("sill box", (0.50, 0.15, 0.10), (x, -d / 2 - 0.12, 0.585), wood, h, 0.02)
            for i in range(7):
                ball("bloom", 0.045, clay(*(("marigold", (0.95, 0.30, 0.015)) if i % 2 else ("geranium", (0.72, 0.03, 0.07))), 0.7, 0.1, 40), h, (x - 0.20 + i * 0.066, -d / 2 - 0.14 - 0.03 * (i % 2), 0.665 + 0.018 * (i % 3)), seg=12, rings=8)
    # The roof: rows of uneven slates over a prism.
    slate = [clay(f"slate{roof}{i}", tuple(c * k for c in roof), 0.6, 0.18, 7) for i, k in enumerate((0.8, 1.05, 1.35))]
    rnd, e, top = random.Random(5), 0.24, 1.86
    prism = [(sx * (w / 2 + 0.05), y, z) for sx in (-1, 1) for y, z in ((-d / 2 - 0.05, 1.20), (d / 2 + 0.05, 1.20), (0, top - 0.05))]
    mesh("gable", prism, [(0, 1, 2), (3, 5, 4), (0, 2, 5, 3), (1, 4, 5, 2), (0, 3, 4, 1)], plaster, h, smooth=False)
    run, rise = d / 2 + e, top - 1.10
    pitch, length = math.atan2(rise, run), math.hypot(run, rise)
    for side in (-1, 1) if big else (-1,):
        for row in range(6 if big else 4):
            rows = 6 if big else 4
            k, x = (row + 0.5) / rows, -w / 2 - 0.20
            while x < w / 2 + 0.16:
                s = rnd.uniform(0.20, 0.30) * (1 if big else 1.6)
                s = min(s, w / 2 + 0.21 - x)
                box("slate", (s - 0.012, length / rows * 1.30, 0.035), (x + s / 2, side * run * (1 - k), 1.10 + rise * k + 0.02 + rnd.uniform(0, 0.012)), slate[rnd.randrange(3)], h, 0.010, (side * -pitch, 0, rnd.uniform(-0.02, 0.02)))
                x += s
    box("ridge", (w + 0.42, 0.13, 0.07), (0, 0, top + 0.02), slate[0], h, 0.03)
    if big:
        for sx in (-1, 1):
            box("beam", (0.06, 0.07, 0.07), (sx * (w / 2 + 0.05), -d / 2 - 0.1, 1.17), wood, h, 0.01)
        # Marigolds strung along the eaves.
        for i in range(27):
            k = i / 26
            ball("garland", 0.034, clay("marigold" if i % 3 else "geranium", (0.95, 0.30, 0.015) if i % 3 else (0.72, 0.03, 0.07), 0.7, 0.1, 40), h, (-0.92 + 1.84 * k, -d / 2 - 0.10, 1.13 - 0.085 * abs(math.sin(math.pi * 3 * k))), seg=10, rings=8)
        c = empty("chimney", h, (0.62, 0.10, 1.55))
        for i, (s, dx, a) in enumerate(((0.31, 0, 3), (0.29, 0.025, -9), (0.32, -0.020, 7), (0.28, 0.030, -13), (0.30, 0.0, 10))):
            box("brick", (s, s * 0.92, 0.155), (dx, 0, 0.07 + i * 0.160), clay("brick" + str(i % 2), ((0.50, 0.17, 0.09), (0.60, 0.25, 0.13))[i % 2], 0.9, 0.2, 7), c, 0.025, (0, math.radians(a * 0.25), math.radians(a)))
        ball("pot", (0.10, 0.10, 0.09), red, c, (0, 0, 0.90), seg=18, rings=12)
        moving["chimney"] = c
        moving["smoke"] = [ball("smoke", 0.13, clay("cotton", (0.95, 0.93, 0.90), 1, 0.25, 6, emit=0.14), seg=20, rings=14, shape=lump(i)) for i in range(9)]
    return h


def lump(seed, amount=0.28, scale=1.9):
    def shape(x, y, z):
        k = 1 + amount * noise.noise(Vector((x, y, z)) * scale + Vector((seed * 9.1, 0, 0)))
        return x * k, y * k, z * k
    return shape


def tree(at, scale=1, colour=(0.10, 0.30, 0.06), seed=1):
    t, rnd = empty("tree", at=at), random.Random(seed)
    t.scale = (scale,) * 3
    trunk = Tube("trunk", clay("bark", (0.23, 0.11, 0.06), 0.95, 0.35, 8), 12, 14, t)
    trunk.through((0, 0, -0.05), (0.05, 0, 0.5), (0, 0, 1.15), (0.12, 0.085, 0.07), 0.6)
    crown = empty("crown", t, (0, 0, 1.05))
    for i in range(9):
        a, r = i * 2.4, 0.36 if i else 0
        c = tuple(min(1, v * (0.85 + 0.12 * (i % 4))) for v in colour)
        ball("leaves", rnd.uniform(0.34, 0.46) if i else 0.56, clay(f"leaves{seed}{i % 4}", c, 0.9, 0.35, 11), crown, (math.cos(a) * r, math.sin(a) * r * 0.8, 0.28 + 0.36 * ((i * 0.37) % 1) + (0.25 if not i else 0)), lump(seed * 10 + i, 0.40, 2.6), 36, 24)
    moving.setdefault("crowns", []).append((crown, at[0]))
    return t


def hen(at, turn, colour):
    h = empty("hen", at=at)
    h.rotation_euler.z = math.radians(turn)
    f, red, beak = clay(f"hen{colour}", colour, 0.85, 0.25, 22), clay("comb", (0.70, 0.03, 0.03), 0.6, 0.1), clay("beak", (0.90, 0.42, 0.05), 0.5, 0)
    ball("hen body", (0.135, 0.088, 0.095), f, h, (0, 0, 0.155), lambda x, y, z: (x, y, z + 0.35 * max(0, -x) ** 2), 26, 18)
    ball("tail", (0.055, 0.028, 0.080), f, h, (-0.135, 0, 0.225), rot=(0, -0.6, 0), seg=16, rings=12)
    for y in (-1, 1):
        ball("wing", (0.080, 0.020, 0.050), f, h, (-0.015, y * 0.080, 0.165), rot=(0, 0.25, 0), seg=16, rings=12)
        t = Tube("hen leg", beak, 4, 8, h)
        t.along([Vector((0.01, y * 0.035, 0.09 - 0.03 * k)) for k in range(4)], [0.009] * 4)
    n = empty("hen neck", h, (0.085, 0, 0.185))
    ball("neck", (0.045, 0.040, 0.085), f, n, (0.020, 0, 0.050), rot=(0, 0.35, 0), seg=16, rings=12)
    ball("hen head", 0.045, f, n, (0.045, 0, 0.120), seg=18, rings=12)
    ball("beak", (0.026, 0.012, 0.011), beak, n, (0.095, 0, 0.114), seg=10, rings=8)
    for i in range(3):
        ball("comb", 0.016, red, n, (0.022 + i * 0.022, 0, 0.166 - abs(i - 1) * 0.006), seg=10, rings=8)
    ball("wattle", (0.010, 0.010, 0.017), red, n, (0.078, 0, 0.088), seg=8, rings=6)
    for y in (-1, 1):
        ball("eye", 0.0075, clay("ink", (0.03, 0.012, 0.018), 0.16, 0), n, (0.066, y * 0.038, 0.128), seg=8, rings=6)
    return h, n


def yard(rnd):
    """The wall, the washing line and the hens."""
    # Dry stone wall
    stones = [ball("stone", (0.17, 0.12, 0.092), clay(f"stone {i}", c, 0.95, 0.25, 6), at=(0, -60, 0), shape=lambda x, y, z, i=i: tuple(math.copysign(abs(v) ** 0.72, v) * (1 + 0.12 * noise.noise(Vector((x, y, z)) + Vector((i * 5, 0, 0)))) for v in (x, y, z)), seg=22, rings=14) for i, c in enumerate(((0.36, 0.33, 0.36), (0.44, 0.40, 0.39), (0.30, 0.28, 0.33), (0.48, 0.43, 0.38)))]
    for row in range(3):
        x = -7.2 + 0.13 * (row % 2)
        while x < 0.62 - row * 0.1:
            k = rnd.uniform(0.82, 1.10)
            again(stones[rnd.randrange(4)], (x, 1.42 + rnd.uniform(-0.02, 0.02), 0.075 + row * 0.150), (rnd.uniform(-0.1, 0.1), rnd.uniform(-0.08, 0.08), rnd.uniform(-0.15, 0.15)), (k, 1, 1))
            x += 0.315 * k
    # Washing
    wood = clay("wood", (0.20, 0.085, 0.04), 0.7, 0.12, 12)
    for x in (4.35, 6.25):
        p = Tube("pole", wood, 4, 12)
        p.along([Vector((x, 2.9, z)) for z in (-0.05, 0.5, 1.0, 1.52)], [0.034] * 4)
    line = Tube("line", clay("rope", (0.70, 0.58, 0.40), 0.9, 0), 12, 6)
    line.along([Vector((4.35 + 1.9 * k, 2.9, 1.48 - 0.16 * math.sin(math.pi * k))) for k in (i / 11 for i in range(12))], [0.008] * 12)
    n, m, cloths = 9, 11, []
    for i, c in enumerate(((0.72, 0.045, 0.09), (0.90, 0.84, 0.70), (0.95, 0.52, 0.06), (0.05, 0.34, 0.38))):
        o = mesh("cloth", [(0, 0, 0)] * (n * m), [(j * n + k, j * n + k + 1, (j + 1) * n + k + 1, (j + 1) * n + k) for j in range(m - 1) for k in range(n - 1)], clay(f"cloth{i}", c, 0.9, 0.1, 30))
        q = o.modifiers.new("thick", "SOLIDIFY")
        q.thickness = 0.012
        cloths.append((o, 4.35 + 0.24 + i * 0.41, i))
    moving["cloths"] = (cloths, n, m)
    moving["hens"] = [(*hen((1.75, 0.78, 0.02), 200, (0.52, 0.13, 0.04)), 0.0, 1.75), (*hen((3.45, 1.0, 0.02), -28, (0.88, 0.78, 0.62)), 2.2, 3.45)]
    chick = clay("chick", (0.98, 0.66, 0.06), 0.9, 0.25, 40)
    moving["chicks"] = []
    for i in range(3):
        k = empty("chick", at=(3.8 + i * 0.17, 0.72 - 0.06 * (i % 2), 0.03))
        ball("chick body", (0.043, 0.036, 0.036), chick, k, (0, 0, 0.040), seg=16, rings=12)
        ball("chick head", 0.028, chick, k, (0.030, 0, 0.083), seg=14, rings=10)
        ball("beak", (0.013, 0.007, 0.006), clay("beak", (0.90, 0.42, 0.05), 0.5, 0), k, (0.060, 0, 0.081), seg=8, rings=6)
        for y in (-1, 1):
            ball("eye", 0.0048, clay("ink", (0.03, 0.012, 0.018), 0.16, 0), k, (0.046, y * 0.022, 0.090), seg=8, rings=6)
        moving["chicks"].append(k)


def build(houses=True):
    moving.clear()
    rnd = random.Random(3)
    land()
    mountains()
    if houses:
        house((2.62, 3.35, 0), -7, 1.12, (0.90, 0.72, 0.44), (0.115, 0.12, 0.22), True)
        house_path()
    for x, y, turn, s, w, r in ((-6.6, 9.4, 12, 0.92, (0.86, 0.62, 0.38), (0.17, 0.11, 0.17)), (-2.3, 11.6, -8, 0.88, (0.88, 0.74, 0.52), (0.115, 0.12, 0.22)), (6.9, 10.6, -14, 0.92, (0.80, 0.50, 0.30), (0.17, 0.11, 0.17)), (-10.8, 13.6, 14, 0.9, (0.88, 0.74, 0.52), (0.115, 0.12, 0.22)), (2.2, 14.8, 4, 0.9, (0.86, 0.62, 0.38), (0.17, 0.11, 0.17)), (11.2, 14.5, -16, 0.95, (0.88, 0.74, 0.52), (0.115, 0.12, 0.22))):
        house((x, y, ground(x, y) - 0.03), turn, s, w, r)
    tree((0.72, 3.0, 0), 1.12, (0.115, 0.33, 0.05), 1)
    for x, y, s, c, k in ((-4.6, 5.6, 1.0, (0.085, 0.27, 0.075), 2), (-8.6, 7.6, 1.15, (0.13, 0.33, 0.05), 3), (5.6, 6.7, 1.1, (0.085, 0.27, 0.075), 4), (-0.6, 9.2, 0.95, (0.13, 0.33, 0.05), 5), (9.0, 8.8, 1.2, (0.115, 0.33, 0.05), 6), (4.4, 12.8, 1.0, (0.085, 0.27, 0.075), 7), (-5.0, 14.4, 1.0, (0.115, 0.33, 0.05), 8)):
        tree((x, y, ground(x, y)), s, c, k)
    if houses:
        yard(rnd)
    else:
        # The meadow has a rock to sit on instead.
        ball("rock", (0.46, 0.34, 0.30), clay("stone 1", (0.44, 0.40, 0.39), 0.95, 0.25, 6), at=(1.9, 0.95, 0.10), shape=lump(4, 0.30, 1.6), seg=40, rings=28)
        ball("rock", (0.22, 0.20, 0.13), clay("stone 0", (0.36, 0.33, 0.36), 0.95, 0.25, 6), at=(2.42, 0.75, 0.04), shape=lump(7, 0.30, 1.6), seg=30, rings=20)
        tree((-2.5, 2.5, 0), 1.35, (0.115, 0.33, 0.05), 9)
    # Grass and flowers, thick in front of the camera, thin by the wall.
    blade = [ball("tuft", (0.020, 0.008, 0.13), clay(f"blade{i}", c, 0.8, 0.1), at=(0, -60, 0), shape=lambda x, y, z: (x * (0.75 - 0.6 * z) + 0.55 * (z + 1) ** 2, y, z + 1), seg=8, rings=8) for i, c in enumerate(((0.16, 0.36, 0.05), (0.24, 0.46, 0.07), (0.11, 0.28, 0.05)))]
    def tuft(x, y, s):
        for _ in range(5):
            again(blade[rnd.randrange(3)], (x + rnd.uniform(-0.05, 0.05), y + rnd.uniform(-0.03, 0.03), ground(x, y) - 0.01), (0, rnd.uniform(-0.2, 0.2), rnd.uniform(0, 6.3)), s * rnd.uniform(0.6, 1.1))
    for _ in range(95):
        tuft(rnd.uniform(-5.5, 6), rnd.choice((rnd.uniform(-1.9, -0.78), rnd.uniform(0.75, 1.25))), 0.62)
    for _ in range(45):
        tuft(rnd.uniform(-8, 7), rnd.uniform(1.7, 5.5), 0.8)
    heads = []
    for name, c, heart in (("marigold", (0.95, 0.30, 0.015), (0.98, 0.52, 0.04)), ("geranium", (0.72, 0.03, 0.07), (0.98, 0.52, 0.04)), ("daisy", (0.92, 0.90, 0.84), (0.95, 0.52, 0.04))):
        f = [ball("petal", (0.030, 0.022, 0.010), clay(name, c, 0.7, 0.1, 40), at=(0, -60, 0), seg=10, rings=8), ball("heart", (0.021, 0.021, 0.016), clay(name + " heart", heart, 0.8, 0.2, 40), at=(0, -60, 0), seg=12, rings=8)]
        heads.append(f)
    moving["flowers"] = []
    for i in range(46):
        x, y, z = rnd.uniform(-5, 5.6), rnd.uniform(-1.75, -0.82) if i % 3 else rnd.uniform(0.80, 1.22), rnd.uniform(0.13, 0.26)
        e = empty("flower", at=(x, y, 0))
        t = Tube("stem", clay("blade0", (0.16, 0.36, 0.05)), 5, 6, e)
        t.along([Vector((0, 0, z * k / 4)) for k in range(5)], [0.0065] * 5)
        top = empty("bloom", e, (0, 0, z))
        top.rotation_euler = (0.65, rnd.uniform(-0.3, 0.3), 0)
        p, h = heads[i % 3]
        for k in range(7):
            a = 2 * math.pi * k / 7
            again(p, (math.cos(a) * 0.034, math.sin(a) * 0.034, 0), (0, 0, a), parent=top)
        again(h, (0, 0, 0.006), parent=top)
        moving["flowers"].append((e, x))
    # Somebody at work on the terraces, a long way off.
    wood = clay("wood", (0.20, 0.085, 0.04), 0.7, 0.12, 12)
    wx, wy = -4.0, 8.9
    w = empty("worker", at=(wx, wy, ground(wx, wy)))
    ball("legs", (0.09, 0.08, 0.24), clay("indigo", (0.05, 0.07, 0.18), 0.9, 0.1), w, (0, 0, 0.22), seg=14, rings=10)
    b = empty("worker body", w, (0, 0, 0.42))
    ball("coat", (0.12, 0.10, 0.20), clay("cloth0", (0.72, 0.045, 0.09)), b, (0, 0, 0.17), seg=16, rings=12)
    ball("face", 0.085, clay("worker skin", (0.40, 0.19, 0.09), 0.6, 0), b, (0, 0, 0.42), seg=16, rings=12)
    ball("hat", (0.17, 0.17, 0.050), clay("straw", (0.80, 0.58, 0.24), 0.9, 0.2, 20), b, (0, 0, 0.49), seg=20, rings=10)
    t = Tube("hoe", wood, 4, 8, b)
    t.along([Vector((0.05 + 0.18 * k, -0.02, 0.18 + 0.03 * k)) for k in range(4)], [0.014] * 4)
    moving["worker"] = b
    clouds()
    birds()


def clouds():
    """Cotton on nothing, far away."""
    moving["clouds"] = []
    puff = [ball("puff", 1, clay("cloud", (0.96, 0.95, 0.95), 1, 0.12, 2, emit=0.22), at=(0, -80, 0), shape=lump(i + 50, 0.30, 2.2), seg=36, rings=24) for i in range(3)]
    for x, y, z, s in ((-15, 36, 14.6, 1.25), (4.5, 38, 16.6, 1.5), (17, 36, 13.6, 1.2), (-27, 38, 16, 1.4), (28, 38, 16.4, 1.3)):
        c = empty("cloud", at=(x, y, z))
        for i, (dx, dz, r) in enumerate(((0, 0, 1.25), (1.5, -0.2, 0.95), (-1.5, -0.25, 1.0), (0.75, 0.55, 0.85), (-0.7, 0.45, 0.8), (2.5, -0.45, 0.55), (-2.5, -0.45, 0.6))):
            again(puff[i % 3], (dx * s, (i % 2) * 0.3, dz * s), (i, i * 2, 0), (r * s, r * s * 0.7, r * s * 0.78), c)
        moving["clouds"].append((c, x))


def birds():
    bird, moving["birds"] = clay("bird", (0.10, 0.12, 0.20), 0.9, 0), []
    for i in range(5):
        e = empty("bird")
        ball("bird body", (0.16, 0.05, 0.05), bird, e, seg=12, rings=8)
        wings = []
        for y in (-1, 1):
            q = empty("wing", e)
            ball("wing", (0.09, 0.24, 0.018), bird, q, (0, y * 0.23, 0), seg=12, rings=8)
            wings.append((q, y))
        moving["birds"].append((e, wings, i))


def live(t):
    r = math.radians
    if "chimney" in moving:
        yard_lives(t)
    for o, x in moving.get("crowns", ()):
        o.rotation_euler = (r(1.0) * math.sin(t * 0.9 + x), r(1.6) * math.sin(t * 1.25 + x), 0)
    for e, x in moving.get("flowers", ()):
        e.rotation_euler = (0, r(5.5) * math.sin(t * 1.7 + x * 1.3), 0)
    if "worker" in moving:
        moving["worker"].rotation_euler = (0, r(32 + 16 * math.sin(t * 2.6)), 0)
    for c, x in moving.get("clouds", ()):
        c.location.x = x + t * 0.07
    for e, wings, i in moving.get("birds", ()):
        e.location = (-9 + t * 0.95 + abs(i - 2) * -0.55, 17 + i * 0.3, 7.7 + (i - 2) * 0.42 + 0.12 * math.sin(t + i))
        for q, y in wings:
            q.rotation_euler = (r(y * (12 + 34 * math.sin(t * 8.5 + i))), 0, 0)


def yard_lives(t):
    r = math.radians
    lean = math.sin(t * 3.4) * 3.2
    c = moving["chimney"]
    c.rotation_euler = (0, r(5 + lean), 0)
    m = c.parent.matrix_basis @ c.matrix_basis
    top = m @ Vector((0, 0, 0.98))
    for i, o in enumerate(moving["smoke"]):
        a = (t * 0.17 + i / 9) % 1
        o.location = top + Vector((0.75 * a * a + 0.07 * math.sin(a * 9 + i), 0.1 * a, 1.75 * a))
        o.scale = (max(0.001, (0.45 + 1.7 * a) * min(1, a * 8) * min(1, (1 - a) * 3)),) * 3
        o.rotation_euler = (a * 2, a + i, 0)
    cloths, n, m = moving["cloths"]
    for o, x, i in cloths:
        out = []
        for j in range(m):
            v = j / (m - 1)
            for k in range(n):
                u = k / (n - 1)
                z = 1.48 - 0.16 * math.sin(math.pi * min(1, max(0, (x + u * 0.34 - 4.35) / 1.9)))
                out += (x + u * 0.34 + 0.05 * v * math.sin(t * 2.4 - i * 0.8), 2.9 + v * (0.11 * math.sin(t * 2.6 - i * 0.7 + v * 2.2) + 0.035 * math.sin(u * 7 + t * 3.2 + i)) - 0.05 * v, z - v * (0.60 if i % 2 else 0.50))
        o.data.vertices.foreach_set("co", out)
        o.data.update()
    for h, neck, seed, x in moving["hens"]:
        peck = max(0, math.sin(t * 2.1 + seed)) ** 5
        neck.rotation_euler = (0, r(112 * peck * (0.85 + 0.15 * math.sin(t * 22))), 0)
        h.location.x = x + 0.12 * math.sin(t * 0.45 + seed)
    for i, k in enumerate(moving["chicks"]):
        k.location.z = 0.03 + abs(math.sin(t * 5 + i)) * 0.022
        k.location.x = 3.8 + i * 0.17 + 0.07 * math.sin(t * 0.8 + i * 1.7)
        k.rotation_euler.z = r(150 + 40 * math.sin(t * 0.7 + i * 2))


def clear_view(camera, aim):
    """Hide the flowers and grass that stand right in front of the lens."""
    for o in bpy.data.objects:
        if o.name.startswith(("flower", "tuft", "petal", "heart", "stem")):
            at = o.matrix_world.translation
            along = (at - camera).dot((aim - camera).normalized())
            o.hide_render = -0.2 < along < min(1.15, (aim - camera).length * 0.6)
