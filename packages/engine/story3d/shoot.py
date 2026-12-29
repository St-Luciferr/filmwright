"""Draw one shot, compiled by `story3d.ts`, as a folder of pictures.

  blender -b --factory-startup --python shoot.py -- shot.json <out dir> [--scale 34] [--every 2] [--samples 16] [--only 3,40]

Every frame is a file, and one already drawn is left alone, so a render can be
stopped and started again. Prints FRAME lines, which the engine reads.
"""
import json
import importlib.util
import inspect
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
sys.path.insert(0, HERE)
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector
import measure
import perform
import props
import sky
from clay import ball, clay, empty
from goat import Goat
from perform import GoatActor, PersonActor, mix, smooth
from person import Person

argv = sys.argv[sys.argv.index("--") + 1:]
opt = lambda name, default=None: argv[argv.index(name) + 1] if name in argv else default
shot = json.load(open(argv[0]))
out = argv[1]
os.makedirs(out, exist_ok=True)
FPS, N = shot["fps"], shot["frames"]

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
middle = shot["middle"]


def design(file):
    """A world's own code for a place, a character or a thing."""
    if not file:
        return None
    spec = importlib.util.spec_from_file_location("design_" + os.path.basename(file)[:-3], file)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def live(t):
    """Move what lives in the place. `since(event)` is the seconds since it happened: below 0 when it has not yet."""
    if not hasattr(scenery, "live"):
        return
    if len(inspect.signature(scenery.live).parameters) < 2:
        return scenery.live(t + shot["clock"])
    events = shot.get("events", {})
    scenery.live(t + shot["clock"], lambda what: -1e6 if events[what] is None else t - events[what])


# Another look is another way to light and colour the same things.
look = None
if shot.get("style") == "anime":
    import anime
    from figure import Figure
    look = anime.Look(shot)
    if not shot.get("sky"):
        look.far = anime.TIMES[shot["time"]][5]

scenery = design(shot["set_file"])
scenery.build(shot["time"])
if shot.get("cutout"):
    # Only who is in it, on nothing: what stands round them still has its light.
    for o in bpy.data.objects:
        o.hide_render = o.type == "MESH"
if look and shot["light"] == "sky":
    look.outside(*middle, shot.get("sky"))
elif look and shot["light"] == "soft":
    look.inside()
elif shot["light"] == "sky":
    sky.outside(shot["time"], *middle, shot.get("sky"))
elif shot["light"] == "soft":
    sky.inside(shot["time"])
if opt("--measure"):
    live(0)
    bpy.context.view_layer.update()
    print("MEASURED " + json.dumps(measure.place(json.loads(opt("--measure")))), flush=True)
perform.learn(shot.get("gestures", {}))
place_only = set(bpy.data.objects)

cam = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
scene = bpy.context.scene
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.dof.use_dof = not shot.get("cutout")
cam.data.clip_end = 200

actors, bodies = {}, {}


def places(name, t):
    """Where something is, in the world: a spot in the set, a person's face, a hand, or the lens."""
    if name == "lens":
        return cam.location.copy()
    if isinstance(name, list):
        return Vector(name)
    who, _, part = name.partition(":")
    if who not in actors:
        return Vector(shot["places"][who])
    a, b = actors[who], bodies[who]
    if isinstance(b, Goat):
        # Asked before it is posed this frame, a goat answers with its last pose: they are posed first.
        return b.world((0.012, -0.045, 0.112) if part == "brow" else (0.10, 0, 0.02))
    if part in ("left", "right"):
        return hold_point(who, part)
    return a.where(t) + Vector((0, 0, (b.EYES - 0.17 * a.ch["sit"].at(t)) * a.size))


def hold_point(who, side):
    b = bodies[who]
    hand = b.arms[1 if side == "right" else -1]["hand"]["root"]
    return (Matrix.LocRotScale(hand.location, hand.rotation_euler, None) @ Vector((0, 0, -0.075))) * b.size


for name, part in shot["cast"].items():
    if part["kind"] == "goat":
        bodies[name] = Goat(name, part["look"])
        actors[name] = GoatActor(name, part, shot, places, bodies[name])
    else:
        bodies[name] = (Figure if look and not part["look"].get("small") else Person)(name, part["look"], design(part.get("file")))
        actors[name] = PersonActor(name, part, shot, places, bodies[name])

things = [(props.make(p["kind"], p.get("colour"), design(p.get("file"))), p) for p in shot["props"]]
CRUMBS = {"bread": (0.62, 0.27, 0.06), "apple": (0.88, 0.78, 0.45), "flower": (0.80, 0.12, 0.28), "book": (0.90, 0.86, 0.75), "letter": (0.90, 0.86, 0.75)}
food = next((p["kind"] for p in shot["props"] if any(h["by"] == "mouth" for h in p["track"])), "bread")
crumbs = [ball("crumb", 0.008 + 0.003 * (i % 3), clay("crumbs", CRUMBS.get(food, (0.5, 0.3, 0.1)), 0.7, 0.2, 14), seg=8, rings=6) for i in range(12)]

if look:
    look.finish(set(bpy.data.objects) - place_only)
effects = None
if shot.get("effects"):
    import anime
    effects = anime.Effects(shot["effects"], cam, shot["width"] / shot["height"], middle)


def held(h, t, kind):
    """The place and turn of a thing, given who has it."""
    if h["by"] == "place":
        return Vector(h["at"]), (0, 0, 0)
    b = bodies[h["who"]]
    if h["by"] == "mouth":
        if isinstance(b, Goat):
            return b.world((0.205, 0, -0.045)), (0, 0.3, b.root.rotation_euler.z + math.pi / 2)
        m = b.head.matrix_basis
        return (m @ Vector((0, -0.27, -0.13))) * b.size, (0, 0, m.to_euler().z)
    hand = b.arms[1 if h["hand"] == "right" else -1]["hand"]["root"]
    at = hold_point(h["who"], h["hand"])
    yaw = actors[h["who"]].yaw.at(t)
    if kind in ("bread",):
        # Along the arm when it is held out, across the hand when it hangs.
        d = hand.rotation_euler.to_matrix() @ Vector((0, 0, -1))
        flat = Vector((d.x, d.y, d.z * 0.3)) - Vector((math.cos(math.radians(yaw)), math.sin(math.radians(yaw)), 0)) * (1 - math.hypot(d.x, d.y))
        return at + d * 0.03 * b.size, flat.to_track_quat("X", "Z").to_euler()
    return at, (0, 0, math.radians(yaw))


def put_things(t):
    eaten = None
    for o, p in things:
        now, was = p["track"][0], None
        for h in p["track"][1:]:
            if t >= h["t"]:
                was, now = now, h
        size = p.get("size", 1)
        if now["by"] == "gone":
            o.scale = (0.001,) * 3
            continue
        at, rot = held(now, t, p["kind"])
        if was and was["by"] not in ("gone", "mouth") and t - now["t"] < 0.25:
            k = smooth((t - now["t"]) / 0.25)
            at = held(was, t, p["kind"])[0].lerp(at, k)
        if now["by"] == "mouth":
            eaten = (t - now["t"], at)
            size *= 1 if t - now["t"] < 0.17 else 0.55
        o.location, o.rotation_euler, o.scale = at, rot, (size,) * 3
    bites = [(h["t"], h["who"]) for _, p in things for h in p["track"] if h["by"] == "mouth" and 0 < t - h["t"] < 0.85]
    for i, o in enumerate(crumbs):
        o.hide_render = not bites
        if bites:
            s, a = t - bites[0][0], i * 2.4
            b = bodies[bites[0][1]]
            at = b.world((0.20, 0, -0.05)) if isinstance(b, Goat) else (b.head.matrix_basis @ Vector((0, -0.27, -0.13))) * b.size
            o.location = at + Vector((math.cos(a) * 0.28 * s, math.sin(a) * 0.16 * s, 0.55 * s * (0.5 + (i % 4) * 0.2) - 1.9 * s * s))
            o.location.z = max(0.04, o.location.z)


def aim_camera(t):
    c, k = shot["camera"], smooth(t / shot["seconds"])
    at, aim = Vector(c["at"]).lerp(Vector(c["at_to"]), k), Vector(c["aim"]).lerp(Vector(c["aim_to"]), k)
    if c.get("follow"):
        a = actors[c["follow"]]
        # Averaged over most of a second, so that the camera does not step with the feet.
        go = sum((a.where(t + (i - 4) * 0.1) for i in range(9)), Vector()) / 9 - a.where(0)
        at, aim = at + go, aim + go
    cam.location = at
    cam.rotation_euler = (aim - at).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens, cam.data.dof.aperture_fstop = c["lens"], c["fstop"] * (4 if look else 1)
    near = min(((actors[n].where(t) + Vector((0, 0, 0.9)) - at).dot((aim - at).normalized()) for n in c["on"]), default=(aim - at).length)
    cam.data.dof.focus_distance = max(0.4, near - 0.12)
    return at, aim


def at_time(t):
    aim_camera(t)
    live(t)
    for want in (Goat, Person):
        for n, b in bodies.items():
            if isinstance(b, want):
                p = actors[n].pose(t)
                b.doing = actors[n].doing(t)
                b.pose(**p)
                if getattr(b, "move", None):
                    b.move(b, t, p)
    put_things(t)
    if look:
        cam_tall = (36 if shot["height"] > shot["width"] else 36 * shot["height"] / shot["width"]) / cam.data.lens
        look.draw_lines(cam.location, cam_tall)
    if effects:
        effects.at(t, round(t * FPS))


r = scene.render
r.engine = "BLENDER_EEVEE"
scene.eevee.taa_render_samples = int(opt("--samples", 16))
scene.view_settings.view_transform = "Standard"
r.resolution_x, r.resolution_y = shot["width"], shot["height"]
r.resolution_percentage = int(opt("--scale", 100))
r.image_settings.file_format, r.image_settings.color_mode = "PNG", "RGBA" if shot.get("cutout") else "RGB"
r.film_transparent = bool(shot.get("cutout"))
aim_camera(0)
if hasattr(scenery, "clear_view"):
    bpy.context.view_layer.update()
    scenery.clear_view(*aim_camera(0))
only = opt("--only")
frames = [min(N - 1, int(x)) for x in only.split(",")] if only else range(0, N, int(opt("--every", 1)))
for i, f in enumerate(frames):
    name = os.path.join(out, f"{f:05d}.png")
    if os.path.exists(name):
        continue
    began = time.time()
    # Twice: hands reach for hands and for things, which have to be where they are this frame.
    at_time(f / FPS)
    at_time(f / FPS)
    r.filepath = name + ".part.png"
    bpy.ops.render.render(write_still=True)
    os.replace(r.filepath, name)
    if shot.get("cutout"):
        for b in bodies.values():
            print(f"WAIST {1 - world_to_camera_view(scene, cam, b.hips.matrix_world.translation).y:.4f}", flush=True)
    print(f"FRAME {i + 1}/{len(frames)} {time.time() - began:.2f}", flush=True)
