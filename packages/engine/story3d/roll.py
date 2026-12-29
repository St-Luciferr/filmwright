"""Draw one shot of a 3D film, compiled by `film.ts`, as a folder of pictures (ADR-0038).

  blender -b --factory-startup --python roll.py -- shot.json <out dir> [--scale 34] [--every 2] [--samples 48] [--only 3,40]

The shot's own code builds it; this decides how it is drawn. Like `shoot.py`, one picture is one file and a picture
already drawn is left alone. Prints FRAME lines, and TRACK lines for where the marked points are on the screen.
"""
import importlib.util
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
sys.path.insert(0, HERE)
import bpy
from bpy_extras.object_utils import world_to_camera_view
import film

argv = sys.argv[sys.argv.index("--") + 1:]
opt = lambda name, default=None: argv[argv.index(name) + 1] if name in argv else default
plan = json.load(open(argv[0]))
out = argv[1]
os.makedirs(out, exist_ok=True)
sys.path.insert(1, os.path.dirname(os.path.dirname(plan["file"])))      # `from parts.watch import watch`

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
scene, N = bpy.context.scene, plan["frames"]
r = scene.render
r.engine = "BLENDER_EEVEE"
r.resolution_x, r.resolution_y, r.resolution_percentage = plan["width"], plan["height"], int(opt("--scale", 100))
r.image_settings.file_format, r.image_settings.color_mode = "PNG", "RGB"
e = scene.eevee
e.taa_render_samples = int(opt("--samples", 48))
e.use_raytracing, e.ray_tracing_method = True, "SCREEN"
e.ray_tracing_options.resolution_scale = "2"
e.use_fast_gi, e.shadow_ray_count, e.shadow_step_count = True, 1, 6
e.use_shadows = True

f = film.Film(plan)
f.look()
spec = importlib.util.spec_from_file_location("shot", plan["file"])
shot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shot)
shot.build(f)
if not f.filmed:
    raise RuntimeError("The shot has no camera: call f.camera([...]) in build(f).")
if len(scene.render.filepath) and scene.camera is None:
    raise RuntimeError("The shot removed its camera.")
r.use_motion_blur = True
faces = 0
bpy.context.view_layer.update()
graph = bpy.context.evaluated_depsgraph_get()
seen = {}
for o in bpy.data.objects:
    if o.type in ("MESH", "CURVE", "FONT") and not o.hide_render:
        key = o.data.name if not o.modifiers else o.name
        if key not in seen:
            m = o.evaluated_get(graph).to_mesh()
            seen[key] = len(m.polygons) if m else 0
        faces += seen[key]
print("WEIGHT " + json.dumps({"faces": faces, "lights": sum(o.type == "LIGHT" for o in bpy.data.objects)}), flush=True)

if f.marks:
    rows = {n: [] for n in f.marks}
    for n in range(0, N, 2):
        scene.frame_set(n)
        for name, (on, at) in f.marks.items():
            p = world_to_camera_view(scene, scene.camera, on.matrix_world @ at if on else at)
            rows[name].append([round(p.x, 4), round(1 - p.y, 4)] if p.z > 0 else None)
    print("TRACK " + json.dumps(rows), flush=True)

only = opt("--only")
frames = [min(N - 1, int(x)) for x in only.split(",")] if only else range(0, N, int(opt("--every", 1)))
for i, n in enumerate(frames):
    name = os.path.join(out, f"{n:05d}.png")
    if os.path.exists(name):
        continue
    began = time.time()
    scene.frame_set(n)
    r.filepath = name + ".part.png"
    bpy.ops.render.render(write_still=True)
    os.replace(r.filepath, name)
    print(f"FRAME {i + 1}/{len(frames)} {time.time() - began:.2f}", flush=True)
