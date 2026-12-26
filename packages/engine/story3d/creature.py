"""Look at a 3D model of a real creature, and measure it. Nothing of the model goes into a world.

blender -b --factory-startup -P creature.py -- model.glb out [--turn degrees] [--tilt degrees] [--box x0,x1,y0,y1,z0,z1]

--turn turns it to face the front (-y), anticlockwise from above; --tilt then lowers its nose. --box is the part to look at closely, such as the head, each number 0 to 1
of the whole: x from its right to its left, y from the front to the back, z from the ground up.
"""
import json
import math
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
opt = lambda name, default: argv[argv.index(name) + 1] if name in argv else default
model, out = argv[0], argv[1]
SIZE = 480

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
bpy.ops.import_scene.gltf(filepath=model)
turn = Matrix.Rotation(math.radians(float(opt("--tilt", 0))), 4, "X") @ Matrix.Rotation(math.radians(float(opt("--turn", 0))), 4, "Z")
deps = bpy.context.evaluated_depsgraph_get()

# One still copy of everything, as it stands now, turned to the front.
tris, still = [], []
for o in list(bpy.context.scene.objects):
    if o.type != "MESH" or o.hide_render:
        continue
    m = bpy.data.meshes.new_from_object(o.evaluated_get(deps), preserve_all_data_layers=True, depsgraph=deps)
    m.transform(turn @ o.matrix_world)
    m.calc_loop_triangles()
    if not len(m.loop_triangles):
        continue
    co = np.empty(len(m.vertices) * 3); m.vertices.foreach_get("co", co)
    ix = np.empty(len(m.loop_triangles) * 3, dtype=int); m.loop_triangles.foreach_get("vertices", ix)
    tris.append(co.reshape(-1, 3)[ix.reshape(-1, 3)])
    still.append(m)
if not tris:
    sys.exit("There is nothing to measure in this model.")
for o in list(bpy.context.scene.objects):
    bpy.data.objects.remove(o)
tris = np.concatenate(tris)
area = np.linalg.norm(np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]), axis=1)
rng = np.random.default_rng(7)
pick = tris[rng.choice(len(tris), 400_000, p=area / area.sum())]
a, b = np.sqrt(rng.random((2, len(pick), 1)))
b = b * b
pts = pick[:, 0] * (1 - a) + pick[:, 1] * a * (1 - b) + pick[:, 2] * a * b
lo, hi = pts.min(0), pts.max(0)
whole = hi - lo
box = [float(v) for v in opt("--box", "0,1,0,1,0,1").split(",")]
a, b = lo + whole * box[0::2], lo + whole * box[1::2]
near = pts[((pts >= a) & (pts <= b)).all(1)]
if len(near) < 500:
    sys.exit("There is almost nothing of the model in that box.")
a, b = near.min(0), near.max(0)
mid, span = (a + b) / 2, (b - a).max() * 1.04

for m in still:
    o = bpy.data.objects.new("model", m)
    bpy.context.collection.objects.link(o)
s = bpy.context.scene
s.render.engine = "CYCLES"
s.cycles.samples = 12
s.cycles.use_denoising = False
s.cycles.max_bounces = 2
s.render.resolution_x = s.render.resolution_y = SIZE
s.view_settings.view_transform = "Standard"
s.world = bpy.data.worlds.new("w")
s.world.use_nodes = True
s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.36, 0.37, 0.40, 1)
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 1.5
sun.rotation_euler = (math.radians(50), 0, math.radians(-30)); bpy.context.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); bpy.context.collection.objects.link(cam)
cam.data.type = "ORTHO"; cam.data.ortho_scale = span
far = float(whole.max()) * 3
cam.data.clip_end = far * 4
s.camera = cam
for i, way in enumerate([(0, -1, 0), (1, 0, 0), (0, 0, 1), (0.7, -0.7, 0.25)]):
    way = Vector(way).normalized()
    # Start just outside the part, so that the body in front of it or behind it is not in the way.
    cam.data.clip_start = 0.001 if i == 3 else max(0.001, far - (Vector(b - a) * 0.5).length * 1.02)
    cam.location = Vector(mid) + way * far
    cam.rotation_euler = (-way).to_track_quat("-Z", "Y").to_euler() if i != 2 else (0, 0, 0)
    s.render.filepath = f"{out}/{i}.png"
    bpy.ops.render.render(write_still=True)

W = b[0] - a[0]
r = lambda v: round(float(v), 2)
def spread(p, axis):
    return np.percentile(p[:, axis], [0.5, 99.5]) if len(p) > 40 else (np.nan, np.nan)
edges = np.linspace(0, 1, 11)
length, height = [], []
for f, g in zip(edges, edges[1:]):
    p = near[(near[:, 1] >= a[1] + (b[1] - a[1]) * f) & (near[:, 1] <= a[1] + (b[1] - a[1]) * g)]
    (x0, x1), (z0, z1) = spread(p, 0), spread(p, 2)
    length.append({"from_front": r((f + g) / 2 * (b[1] - a[1]) / W), "width": r((x1 - x0) / W), "bottom": r((z0 - a[2]) / W), "top": r((z1 - a[2]) / W)})
    p = near[(near[:, 2] >= a[2] + (b[2] - a[2]) * f) & (near[:, 2] <= a[2] + (b[2] - a[2]) * g)]
    (x0, x1), (y0, y1) = spread(p, 0), spread(p, 1)
    height.append({"height": r((f + g) / 2 * (b[2] - a[2]) / W), "width": r((x1 - x0) / W), "front": r((y0 - a[1]) / W), "back": r((y1 - a[1]) / W)})
print("MEASURED " + json.dumps({"size": [1.0, r((b[1] - a[1]) / W), r((b[2] - a[2]) / W)], "length": length, "height": height}))
