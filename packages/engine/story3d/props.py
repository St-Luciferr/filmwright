"""Small things people hold. Each is built round the place it is held, `long` along x."""
import math
from mathutils import Vector
from clay import Tube, ball, box, clay, empty, glow, light


def make(kind, colour=None, design=None):
    e = empty("prop " + kind)
    if design:
        design.make(e, colour)
        return e
    wood = clay("wood", (0.20, 0.085, 0.04), 0.7, 0.12, 12)
    tint = clay(f"prop {kind} {colour}", colour, 0.6, 0.1, 14) if colour else None
    if kind == "bread":
        ball("bread", (0.095, 0.058, 0.050), clay("crust", (0.62, 0.27, 0.06), 0.7, 0.2, 14), e, seg=28, rings=18)
        for x in (-0.045, 0, 0.045):
            ball("cut", (0.007, 0.036, 0.010), clay("cut", (0.90, 0.62, 0.28), 0.8, 0.1), e, (x, -0.012, 0.044), rot=(0, 0, 0.35), seg=12, rings=8)
    elif kind in ("apple", "ball"):
        r = 0.052 if kind == "apple" else 0.095
        ball(kind, r, tint or clay(kind, (0.70, 0.03, 0.03) if kind == "apple" else (0.05, 0.30, 0.62), 0.45, 0.05), e, seg=28, rings=20)
        if kind == "apple":
            ball("stalk", (0.005, 0.005, 0.020), wood, e, (0, 0, 0.060), seg=8, rings=6)
            ball("leaf", (0.022, 0.010, 0.004), clay("blade1", (0.24, 0.46, 0.07)), e, (0.020, 0, 0.066), seg=10, rings=6)
        else:
            ball("stripe", (0.0965, 0.0965, 0.020), clay("stripe", (0.95, 0.90, 0.80), 0.5, 0.05), e, seg=28, rings=10)
    elif kind == "flower":
        t = Tube("stem", clay("blade0", (0.16, 0.36, 0.05)), 5, 8, e)
        t.along([Vector((0, 0, -0.10 + 0.055 * k)) for k in range(5)], [0.007] * 5)
        for k in range(8):
            a = 2 * math.pi * k / 8
            ball("petal", (0.034, 0.022, 0.012), tint or clay("held petal", (0.92, 0.12, 0.30), 0.7, 0.1), e, (math.cos(a) * 0.040, -0.012, 0.135 + math.sin(a) * 0.040), rot=(math.pi / 2, -a, 0), seg=12, rings=8)
        ball("heart", (0.024, 0.016, 0.024), clay("daisy heart", (0.95, 0.52, 0.04), 0.8, 0.2, 40), e, (0, -0.020, 0.135), seg=14, rings=10)
    elif kind in ("book", "letter"):
        d = 0.034 if kind == "book" else 0.006
        box("cover", (0.20, d, 0.15) if kind == "book" else (0.17, d, 0.11), (0, 0, 0.045), tint or clay(kind, (0.10, 0.22, 0.42) if kind == "book" else (0.93, 0.89, 0.78), 0.8, 0.06), e, 0.006 if kind == "book" else 0.002)
        if kind == "book":
            box("pages", (0.188, d * 0.72, 0.152), (0.008, 0, 0.047), clay("paper", (0.93, 0.89, 0.78), 0.9, 0.03), e, 0.002)
        else:
            ball("seal", (0.013, 0.004, 0.013), clay("seal", (0.66, 0.02, 0.05), 0.4, 0), e, (0, -0.005, 0.040), seg=14, rings=8)
    elif kind == "cup":
        ball("cup", (0.042, 0.042, 0.058), tint or clay("brass", (0.80, 0.46, 0.11), 0.35, 0.05), e, (0, 0, 0.010), lambda x, y, z: (x * (0.85 + 0.15 * z), y * (0.85 + 0.15 * z), max(-0.85, min(0.8, z))), 24, 18)
        ball("tea", (0.036, 0.036, 0.004), clay("tea", (0.42, 0.18, 0.05), 0.2, 0), e, (0, 0, 0.055), seg=20, rings=6)
    elif kind == "basket":
        ball("basket", (0.125, 0.105, 0.085), tint or clay("straw", (0.80, 0.58, 0.24), 0.9, 0.3, 20), e, (0, 0, -0.130), lambda x, y, z: (x, y, min(0.45, z)), 30, 18)
        t = Tube("handle", wood, 12, 8, e)
        t.along([Vector((0.112 * math.cos(math.pi * k / 11), 0, -0.095 + 0.110 * math.sin(math.pi * k / 11))) for k in range(12)], [0.009] * 12)
        for k in range(5):
            ball("fruit", 0.036, clay("fruit", (0.92, 0.36, 0.03), 0.6, 0.1), e, (-0.06 + 0.03 * k, 0.03 * (-1) ** k, -0.088), seg=14, rings=10)
    elif kind == "stick":
        t = Tube("stick", wood, 6, 10, e)
        t.along([Vector((0.008 * (k % 2), 0, -0.55 + 0.22 * k)) for k in range(6)], [0.015] * 6)
    elif kind == "lantern":
        for z, r in ((-0.215, 0.055), (-0.085, 0.050)):
            ball("cap", (r, r, 0.016), clay("iron", (0.07, 0.06, 0.07), 0.55, 0.12), e, (0, 0, z), seg=20, rings=8)
        ball("flame", (0.036, 0.036, 0.058), glow("lantern glow", (1.0, 0.60, 0.20), 6), e, (0, 0, -0.150), seg=18, rings=14)
        light("POINT", "lantern light", (0, 0, -0.150), (0, 0, 0), (1.0, 0.60, 0.25), 9, 0.05).parent = e
        t = Tube("handle", clay("iron", (0.07, 0.06, 0.07), 0.55, 0.12), 10, 8, e)
        t.along([Vector((0.045 * math.cos(math.pi * k / 9), 0, -0.080 + 0.080 * math.sin(math.pi * k / 9))) for k in range(10)], [0.006] * 10)
    return e
