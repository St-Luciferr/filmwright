"""The light of the day, around whoever the shot is about."""
import math
import bpy
from clay import light

#           sun from, colour, power, softness, face colour, power, rim colour, power, sky bottom, low, top, strength
TIMES = {
    "morning": ((-6, -5.5, 7.4), (1.0, 0.80, 0.55), 4.1, 2.5, (1.0, 0.90, 0.80), 95, (0.70, 0.85, 1.0), 120, (1.0, 0.80, 0.50), (0.44, 0.76, 0.92), (0.07, 0.36, 0.78), 0.80),
    "day": ((-3.5, -6, 10), (1.0, 0.95, 0.86), 3.5, 1.5, (1.0, 0.95, 0.90), 55, (0.75, 0.88, 1.0), 90, (0.80, 0.92, 1.0), (0.42, 0.74, 0.96), (0.05, 0.32, 0.80), 0.85),
    "evening": ((7.5, -5, 4.0), (1.0, 0.50, 0.22), 4.2, 4, (1.0, 0.76, 0.58), 85, (1.0, 0.55, 0.40), 150, (1.0, 0.46, 0.14), (0.95, 0.52, 0.36), (0.16, 0.20, 0.50), 0.62),
    "night": ((-5, -5, 8), (0.42, 0.58, 1.0), 0.9, 3, (1.0, 0.74, 0.50), 105, (0.45, 0.62, 1.0), 120, (0.10, 0.17, 0.36), (0.035, 0.075, 0.22), (0.010, 0.022, 0.085), 0.85),
}


def outside(time, x, y, colours=None):
    """`colours`: the sky low, a little higher and overhead, for a world with another sky."""
    at, colour, power, soft, face, face_power, rim, rim_power, bottom, low, top, strength = TIMES[time]
    if colours:
        bottom, low, top = colours
    light("SUN", "sun", at, (0, 0, 0), colour, power, soft)
    light("AREA", "face light", (x + 1.4, y - 5.4, 2.7), (x, y, 0.9), face, face_power, 3.2)
    light("AREA", "rim", (x + 3.2, y + 3.0, 4.2), (x, y, 0.9), rim, rim_power, 2.5)
    w = bpy.data.worlds.new(time)
    bpy.context.scene.world = w
    w.use_nodes = True
    n, l = w.node_tree.nodes, w.node_tree.links
    bg = next(k for k in n if k.type == "BACKGROUND")
    co, sep, ramp = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeSeparateXYZ"), n.new("ShaderNodeValToRGB")
    l.new(co.outputs["Generated"], sep.inputs[0])
    l.new(sep.outputs[2], ramp.inputs[0])
    l.new(ramp.outputs[0], bg.inputs[0])
    el = ramp.color_ramp.elements
    el[0].position, el[0].color = 0.02, (*bottom, 1)
    el[1].position, el[1].color = 0.55, (*top, 1)
    el.new(0.16).color = (*low, 1)
    bg.inputs[1].default_value = strength
    m = bpy.data.materials.get("window glow")
    if m:
        next(k for k in m.node_tree.nodes if k.type == "EMISSION").inputs[1].default_value = {"night": 3.2, "evening": 1.9}.get(time, 1.05)


def inside(time):
    """Soft light for a room open towards the camera. Its own lamps and windows come on top."""
    night = time == "night"
    light("AREA", "front", (-1.6, -4.6, 3.0), (0, 0.3, 0.8), {"evening": (1.0, 0.80, 0.62), "night": (0.72, 0.80, 1.0)}.get(time, (1.0, 0.92, 0.84)), 75 if night else 190, 3.4)
    light("AREA", "side", (2.4, -2.6, 2.4), (0, 0.4, 0.9), (0.72, 0.84, 1.0), 24 if night else 50, 2.0)
    w = bpy.data.worlds.new("inside")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(k for k in w.node_tree.nodes if k.type == "BACKGROUND")
    bg.inputs[0].default_value, bg.inputs[1].default_value = (1.0, 0.90, 0.80, 1), 0.14 if night else 0.30
