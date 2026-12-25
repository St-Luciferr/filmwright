"""What stands where people walk, found by sending rays through a place."""
import math
import bpy
from mathutils import Vector

CELL = 0.1
KNEE, CHIN = 0.32, 1.15


def place(ask):
    """`ask`: bounds [x1, y1, x2, y2], the boxes already known to be solid, and the marks."""
    scene, graph = bpy.context.scene, bpy.context.evaluated_depsgraph_get()
    x1, y1, x2, y2 = ask["bounds"]
    nx, ny = math.ceil((x2 - x1) / CELL), math.ceil((y2 - y1) / CELL)
    hit = {}

    def cast(at, way, far):
        ok, where, _, _, o, _ = scene.ray_cast(graph, Vector(at), Vector(way), distance=far)
        return (where, o) if ok else None

    def mark(p, o):
        i, j = int((p.x - x1) / CELL), int((p.y - y1) / CELL)
        if 0 <= i < nx and 0 <= j < ny:
            while o.parent:
                o = o.parent
            hit.setdefault((i, j), o.name.split(".")[0])

    def sweep(at, way, far):
        at, way, gone = Vector(at), Vector(way), 0
        while gone < far:
            got = cast(at + way * gone, way, far - gone)
            if not got:
                return
            mark(*got)
            gone = (got[0] - at).dot(way) + 0.01

    for z in (KNEE, 0.62, 0.95):
        for j in range(ny):
            sweep((x1, y1 + (j + 0.5) * CELL, z), (1, 0, 0), x2 - x1)
        for i in range(nx):
            sweep((x1 + (i + 0.5) * CELL, y1, z), (0, 1, 0), y2 - y1)
    for i in range(nx):
        for j in range(ny):
            got = cast((x1 + (i + 0.5) * CELL, y1 + (j + 0.5) * CELL, CHIN), (0, 0, -1), CHIN - KNEE)
            if got:
                mark(*got)
    known = lambda i, j: any(a - 0.06 <= x1 + (i + 0.5) * CELL <= c + 0.06 and b - 0.06 <= y1 + (j + 0.5) * CELL <= d + 0.06 for a, b, c, d in ask["solid"])
    left = {k: o for k, o in hit.items() if not known(*k)}
    blocks = []
    while left:
        k, o = left.popitem()
        group, todo, names = [k], [k], [o]
        while todo:
            i, j = todo.pop()
            for q in [(i + a, j + b) for a in (-1, 0, 1) for b in (-1, 0, 1)]:
                if q in left:
                    names.append(left.pop(q))
                    group.append(q)
                    todo.append(q)
        a, b = min(i for i, _ in group), min(j for _, j in group)
        c, d = max(i for i, _ in group) + 1, max(j for _, j in group) + 1
        blocks.append({"what": max(set(names), key=names.count), "box": [round(v, 2) for v in (x1 + a * CELL - 0.1, y1 + b * CELL - 0.1, x1 + c * CELL + 0.1, y1 + d * CELL + 0.1)]})
    floor = []
    for name, (x, y) in ask["marks"].items():
        got = cast((x, y, KNEE - 0.02), (0, 0, -1), 3)
        if not got or abs(got[0].z) > 0.07:
            floor.append({"mark": name, "z": round(got[0].z, 2) if got else None})
    faces = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH" and not o.hide_render)
    return {"blocks": blocks, "floor": floor, "faces": faces, "lights": sum(o.type == "LIGHT" for o in bpy.data.objects)}
