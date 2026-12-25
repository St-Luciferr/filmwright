"""One room of a village house, open towards the camera. The floor is 6 wide and runs from y = -1.6 to 1.7."""
import math
import random
import bpy
from mathutils import Vector
from clay import Tube, ball, box, clay, empty, glow, light, mesh

moving = {}
DAY = {"morning": ((1.0, 0.82, 0.55), (0.62, 0.84, 0.95), 1.4), "day": ((1.0, 0.95, 0.86), (0.60, 0.84, 0.98), 1.6), "evening": ((1.0, 0.52, 0.25), (1.0, 0.55, 0.30), 1.0), "night": ((0.40, 0.56, 1.0), (0.03, 0.06, 0.18), 1.0)}


def pot(at, r, mat, lid=None):
    ball("pot", (r, r, r * 0.86), mat, at=(at[0], at[1], at[2] + r * 0.8), shape=lambda x, y, z: (x * (1 - 0.35 * max(0, z) ** 3), y * (1 - 0.35 * max(0, z) ** 3), max(-0.86, z)), seg=28, rings=20)
    ball("rim", (r * 0.72, r * 0.72, r * 0.10), lid or mat, at=(at[0], at[1], at[2] + r * 1.55), seg=24, rings=10)


def build(time):
    moving.clear()
    rnd = random.Random(8)
    sun, sky, bright = DAY[time]
    wall, red = clay("inner wall", (0.84, 0.62, 0.38), 0.95, 0.14, 4), clay("red earth", (0.42, 0.115, 0.055), 0.95, 0.2, 6)
    wood, dark, brass = clay("wood", (0.20, 0.085, 0.04), 0.7, 0.12, 12), clay("beam", (0.12, 0.055, 0.03), 0.8, 0.15, 10), clay("brass", (0.80, 0.46, 0.11), 0.35, 0.05)
    box("floor", (6.6, 4.4, 0.2), (0, -0.2, -0.10), clay("floor", (0.52, 0.27, 0.13), 0.95, 0.2, 3), bevel=0.01)
    # The back wall, round a window.
    wx, wz, ww, wh = -0.75, 1.18, 0.86, 0.80
    for size, at in (((3.0 + wx - ww / 2, 0.16, 2.7), ((-3.0 + wx - ww / 2) / 2, 1.78, 1.35)), ((3.0 - wx - ww / 2, 0.16, 2.7), ((3.0 + wx + ww / 2) / 2, 1.78, 1.35)), ((ww, 0.16, wz - wh / 2), (wx, 1.78, (wz - wh / 2) / 2)), ((ww, 0.16, 2.7 - wz - wh / 2), (wx, 1.78, (2.7 + wz + wh / 2) / 2))):
        box("wall", size, at, wall, bevel=0.0)
    for x in (-3.08, 3.08):
        box("side wall", (0.16, 4.4, 2.7), (x, -0.2, 1.35), wall, bevel=0.01)
    box("skirting", (6.1, 0.05, 0.44), (0, 1.69, 0.22), red, bevel=0.02)
    for x in (-2.99, 2.99):
        box("skirting", (0.05, 4.4, 0.44), (x, -0.2, 0.22), red, bevel=0.02)
    for i in range(5):
        box("beam", (0.13, 4.4, 0.16), (-2.6 + i * 1.3, -0.2, 2.62), dark, bevel=0.03)
    # The view, the frame and the light that comes in.
    box("view", (3.6, 0.02, 2.6), (wx, 3.4, 1.5), glow("view", sky, bright), bevel=0)
    hill = clay("hill", (0.16, 0.36, 0.07) if time != "night" else (0.02, 0.05, 0.04), 0.9, 0.2, 5, emit=0.25)
    ball("hill", (1.5, 0.2, 0.75), hill, at=(wx - 0.7, 3.2, 0.55))
    ball("hill", (1.3, 0.2, 0.55), hill, at=(wx + 0.9, 3.1, 0.55))
    for dx, dz, sx, sz in ((-ww / 2, 0, 0.09, wh + 0.16), (ww / 2, 0, 0.09, wh + 0.16), (0, wh / 2, ww + 0.16, 0.09), (0, -wh / 2, ww + 0.26, 0.10), (0, 0, 0.045, wh), (0, 0, ww, 0.045)):
        box("window frame", (sx, 0.24, sz), (wx + dx, 1.72, wz + dz), wood, bevel=0.012)
    for i, c in enumerate(("marigold", "geranium", "marigold")):
        ball("sill pot", (0.062, 0.062, 0.060), red, at=(wx - 0.26 + 0.26 * i, 1.57, wz - wh / 2 + 0.105), seg=18, rings=12)
        for k in range(6):
            ball("bloom", 0.036, clay(c, (0.95, 0.30, 0.015) if c == "marigold" else (0.72, 0.03, 0.07), 0.7, 0.1, 40), at=(wx - 0.26 + 0.26 * i + 0.045 * math.cos(k * 1.05), 1.56 + 0.03 * math.sin(k * 1.05), wz - wh / 2 + 0.185 + 0.022 * (k % 2)), seg=12, rings=8)
    # A table with two stools, on the right.
    box("table", (1.05, 0.62, 0.07), (1.55, 0.92, 0.55), wood, bevel=0.025)
    for x in (1.13, 1.97):
        for y in (0.70, 1.14):
            box("table leg", (0.07, 0.07, 0.52), (x, y, 0.26), wood, bevel=0.015)
    for x, y in ((0.72, 0.70), (2.42, 0.62)):
        ball("stool", (0.17, 0.17, 0.055), clay("stool", (0.70, 0.30, 0.10), 0.85, 0.2, 14), at=(x, y, 0.215), seg=28, rings=12)
        for k in range(3):
            box("stool leg", (0.04, 0.04, 0.20), (x + 0.10 * math.cos(k * 2.1), y + 0.10 * math.sin(k * 2.1), 0.10), wood, bevel=0.01)
    pot((1.78, 1.00, 0.585), 0.085, brass)
    ball("bowl", (0.10, 0.10, 0.05), clay("bowl", (0.10, 0.32, 0.36), 0.5, 0.08), at=(1.42, 0.86, 0.625), shape=lambda x, y, z: (x, y, min(0.45, z)), seg=26, rings=16)
    for i in range(4):
        ball("fruit", 0.042, clay("fruit", (0.92, 0.36, 0.03), 0.6, 0.1), at=(1.39 + 0.055 * (i % 2), 0.84 + 0.05 * (i // 2), 0.665 + 0.01 * (i % 3)), seg=16, rings=12)
    # The hearth, on the left.
    box("hearth", (0.92, 0.58, 0.32), (-2.35, 1.25, 0.16), red, bevel=0.06)
    ball("mouth of the hearth", (0.19, 0.05, 0.14), clay("soot", (0.03, 0.015, 0.012), 0.95, 0), at=(-2.35, 0.955, 0.14), seg=24, rings=16)
    moving["fire"] = [ball("flame", (0.045, 0.030, 0.085), glow(f"flame{i % 2}", ((1.0, 0.30, 0.03), (1.0, 0.62, 0.12))[i % 2], 5), at=(-2.45 + 0.05 * i, 0.93, 0.10), seg=14, rings=12, shape=lambda x, y, z: (x * (1 - 0.6 * max(0, z)), y, z)) for i in range(5)]
    pot((-2.35, 1.27, 0.32), 0.17, clay("iron", (0.07, 0.06, 0.07), 0.55, 0.12))
    # Shelves, a rug, a mat rolled in the corner, chillies and maize on the beam.
    for z in (1.30, 1.72):
        box("shelf", (1.35, 0.24, 0.05), (1.65, 1.62, z), wood, bevel=0.012)
        for i in range(5):
            pot((1.12 + i * 0.26, 1.62, z + 0.025), rnd.uniform(0.062, 0.095), (brass, red, clay("bowl", (0.10, 0.32, 0.36), 0.5, 0.08))[(i + int(z * 3)) % 3])
    n = 48
    for r, c, z in ((1.02, (0.60, 0.05, 0.09), 0.012), (0.80, (0.92, 0.60, 0.16), 0.018), (0.62, (0.06, 0.28, 0.32), 0.024), (0.30, (0.92, 0.60, 0.16), 0.030)):
        mesh("rug", [(0, -0.15, z)] + [(math.cos(2 * math.pi * k / n) * r * 1.25, -0.15 + math.sin(2 * math.pi * k / n) * r * 0.72, z) for k in range(n)], [(0, 1 + k, 1 + (k + 1) % n) for k in range(n)], clay(f"rug{r}", c, 0.95, 0.3, 40))
    moving["hanging"] = []
    for i in range(6):
        x, e = -2.3 + 0.17 * i, empty("string", at=(-2.3 + 0.17 * i, 1.55, 2.52))
        for k in range(6):
            ball("chilli" if i % 2 else "maize", (0.020, 0.020, 0.050) if i % 2 else (0.036, 0.036, 0.075), clay("chilli", (0.66, 0.02, 0.02), 0.4, 0.05) if i % 2 else clay("maize", (0.95, 0.58, 0.07), 0.7, 0.3, 60), e, (0.03 * (-1) ** k, 0, -0.10 - 0.075 * k), seg=12, rings=10)
        moving["hanging"].append((e, x))
    # A lamp over the middle, the window, and a soft light from where the camera is.
    lamp = moving["lamp"] = empty("lamp", at=(0.35, 0.45, 2.55))
    t = Tube("cord", dark, 4, 6, lamp)
    t.along([Vector((0, 0, -0.17 * k)) for k in range(4)], [0.007] * 4)
    ball("shade", (0.20, 0.20, 0.13), brass, lamp, (0, 0, -0.58), seg=30, rings=20, keep=0.5)
    ball("bulb", 0.055, glow("bulb", (1.0, 0.72, 0.36), 6 if time in ("night", "evening") else 2), lamp, (0, 0, -0.60), seg=16, rings=12)
    night = time == "night"
    light("POINT", "lamp light", (0.35, 0.30, 1.88), (0, 0, 0), (1.0, 0.70, 0.40), 95 if night else 70 if time == "evening" else 32, 0.12)
    light("POINT", "fire light", (-2.35, 0.72, 0.26), (0, 0, 0), (1.0, 0.40, 0.10), 16, 0.10)
    light("AREA", "window light", (wx, 1.55, wz + 0.25), (wx + 0.4, -0.6, 0.2), sun, 20 if night else 70, 0.8)
    light("AREA", "front", (-1.6, -4.6, 3.0), (0, 0.3, 0.8), (1.0, 0.90, 0.80), 62 if night else 175, 3.4)
    light("AREA", "side", (2.4, -2.6, 2.4), (0, 0.4, 0.9), (0.72, 0.84, 1.0), 22 if night else 45, 2.0)
    w = bpy.data.worlds.new("room")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(k for k in w.node_tree.nodes if k.type == "BACKGROUND")
    bg.inputs[0].default_value, bg.inputs[1].default_value = (1.0, 0.86, 0.74, 1), 0.10 if night else 0.26


def live(t):
    for i, o in enumerate(moving["fire"]):
        o.scale = (1, 1, 0.75 + 0.45 * abs(math.sin(t * 6.3 + i * 1.9)) + 0.2 * math.sin(t * 11 + i))
    moving["lamp"].rotation_euler = (0, math.radians(1.4) * math.sin(t * 1.1), 0)
    for e, x in moving["hanging"]:
        e.rotation_euler = (0, math.radians(1.6) * math.sin(t * 0.9 + x * 3), 0)
