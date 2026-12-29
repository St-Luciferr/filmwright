"""The look of anime: flat colour in two tones, a clean edge between them, ink lines, painted skies, and effects.

`finish()` runs once everything in a shot is built. It keeps every design's own colours and changes how they take the light, so
one design works in either look. What a design wants different it says on the material: `m["cel"]` is `cel` (the usual), `soft`
(scenery), `skin`, `face`, `hair`, `metal`, `flat` (no light at all) or `veil` (flat, and half see-through).
"""
import math
import random
import bpy
from mathutils import Matrix, Vector
from clay import empty, light, mesh

#            sun from, sun, lit, shadow, sky bottom, low, top, what far things fade to
TIMES = {
    "morning": ((-6, -7.0, 6.5), 3.2, (1.04, 0.98, 0.90), (0.66, 0.62, 0.82), (1.0, 0.86, 0.66), (0.60, 0.82, 0.94), (0.13, 0.42, 0.80)),
    "day": ((-4.5, -7.5, 9), 3.4, (1.04, 1.02, 0.98), (0.60, 0.63, 0.86), (0.78, 0.91, 1.0), (0.36, 0.68, 0.95), (0.035, 0.24, 0.74)),
    "evening": ((7.5, -5.5, 4.2), 3.2, (1.12, 0.84, 0.62), (0.60, 0.42, 0.62), (1.0, 0.56, 0.22), (0.94, 0.40, 0.32), (0.17, 0.15, 0.44)),
    "night": ((-5, -7, 8), 2.6, (0.46, 0.58, 0.98), (0.20, 0.23, 0.50), (0.10, 0.20, 0.44), (0.030, 0.075, 0.25), (0.008, 0.016, 0.075)),
}
INK = (0.016, 0.008, 0.016)


def _socket(m, name):
    b = next((x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED"), None)
    return b, (b.inputs[name] if b and name in b.inputs else None)


class Look:
    def __init__(self, shot, rnd=7):
        self.time, self.kind = shot["time"], shot["light"]
        self.lit, self.shade = TIMES[self.time][2:4]
        if self.kind != "sky":                     # indoors, the hour shows less
            k = 0.55
            day = TIMES["day"]
            dim = 0.62 if self.time == "night" else 1
            self.lit = [(a * k + b * (1 - k)) * dim * w for a, b, w in zip(self.lit, day[2], (1.02, 0.97, 0.90))]
            self.shade = [(a * k + b * (1 - k)) * dim * w for a, b, w in zip(self.shade, day[3], (1.06, 0.92, 0.88))]
        self.far = (shot.get("sky") or [TIMES[self.time][5]])[0]
        self.lines = []

    def outside(self, x, y, colours=None):
        """One sun, a sky, and nothing else: every other lamp would break up the shadows."""
        at, power, _, _, bottom, low, top = TIMES[self.time]
        if colours:
            bottom, low, top = colours
        light("SUN", "sun", at, (0, 0, 0), (1, 1, 1), power, 0.6)
        w = bpy.data.worlds.new(self.time)
        bpy.context.scene.world = w
        w.use_nodes = True
        n, l = w.node_tree.nodes, w.node_tree.links
        bg = next(k for k in n if k.type == "BACKGROUND")
        co, sep, ramp = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeSeparateXYZ"), n.new("ShaderNodeValToRGB")
        l.new(co.outputs["Generated"], sep.inputs[0])
        l.new(sep.outputs[2], ramp.inputs[0])
        el = ramp.color_ramp.elements
        el[0].position, el[0].color = 0.0, (*bottom, 1)
        el[1].position, el[1].color = 0.62, (*top, 1)
        el.new(0.15).color = (*low, 1)
        # The camera sees the sky; the scene gets an even, colourless light from it.
        path, mix, plain = n.new("ShaderNodeLightPath"), n.new("ShaderNodeMix"), n.new("ShaderNodeRGB")
        mix.data_type = "RGBA"
        plain.outputs[0].default_value = (0.32, 0.32, 0.32, 1)
        l.new(path.outputs["Is Camera Ray"], mix.inputs[0])
        l.new(plain.outputs[0], mix.inputs[6])
        l.new(ramp.outputs[0], mix.inputs[7])
        l.new(mix.outputs[2], bg.inputs[0])
        bg.inputs[1].default_value = 1

    def inside(self):
        light("AREA", "front", (-2.6, -5.0, 4.2), (0, 0.3, 0.7), (1, 1, 1), 420, 0.9)
        w = bpy.data.worlds.new("inside")
        bpy.context.scene.world = w
        w.use_nodes = True
        bg = next(k for k in w.node_tree.nodes if k.type == "BACKGROUND")
        bg.inputs[0].default_value, bg.inputs[1].default_value = (1, 1, 1, 1), 0.30

    # ── materials ──
    def ink(self, colour=INK):
        name = "ink line %.3f %.3f %.3f" % tuple(colour)
        m = bpy.data.materials.get(name)
        if m:
            return m
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        n, l = m.node_tree.nodes, m.node_tree.links
        n.clear()
        e, out = n.new("ShaderNodeEmission"), n.new("ShaderNodeOutputMaterial")
        e.inputs[0].default_value = (*colour, 1)
        l.new(e.outputs[0], out.inputs[0])
        m.use_backface_culling = m.use_backface_culling_shadow = True
        m["cel"] = "done"
        return m

    def material(self, m, scenery):
        kind = m.get("cel", "soft" if scenery else "cel")
        if kind == "done" or not m.use_nodes:
            return
        b, base = _socket(m, "Base Color")
        n, l = m.node_tree.nodes, m.node_tree.links
        out = next((x for x in n if x.type == "OUTPUT_MATERIAL"), None)
        if not b or not out:
            m["cel"] = "done"                       # lit from inside, or somebody's own idea
            return
        emit = b.inputs["Emission Strength"]
        if emit.default_value > 0.02 or emit.is_linked:
            kind = "lamp"
        metal = b.inputs["Metallic"].default_value > 0.5 and not b.inputs["Metallic"].is_linked
        if metal and kind in ("cel", "soft"):
            kind = "metal"
        # The colour: a plain one, or whatever made it.
        if base.is_linked:
            colour = base.links[0].from_socket
        else:
            rgb = n.new("ShaderNodeRGB")
            rgb.outputs[0].default_value = base.default_value
            colour = rgb.outputs[0]
        alpha = b.inputs["Alpha"]
        see = alpha.links[0].from_socket if alpha.is_linked else alpha.default_value
        def tint(what, by):
            x = n.new("ShaderNodeMix")
            x.data_type, x.blend_type = "RGBA", "MULTIPLY"
            x.inputs[0].default_value = 1
            l.new(what, x.inputs[6])
            if hasattr(by, "links"):
                l.new(by, x.inputs[7])
            else:
                x.inputs[7].default_value = (*by, 1)
            x.clamp_result = False
            return x.outputs[2]
        def mix(k, a, c):
            x = n.new("ShaderNodeMix")
            x.data_type = "RGBA"
            l.new(k, x.inputs[0])
            l.new(a, x.inputs[6])
            l.new(c, x.inputs[7])
            return x.outputs[2]
        def number(op, a, c):
            x = n.new("ShaderNodeMath")
            x.operation = op
            for i, v in enumerate((a, c)):
                if hasattr(v, "links"):
                    l.new(v, x.inputs[i])
                else:
                    x.inputs[i].default_value = v
            return x.outputs[0]
        def step(v, lo, hi):
            x = n.new("ShaderNodeMapRange")
            x.interpolation_type = "SMOOTHSTEP"
            l.new(v, x.inputs[0])
            x.inputs[1].default_value, x.inputs[2].default_value = lo, hi
            return x.outputs[0]
        if kind in ("flat", "veil"):
            # Paint takes the hour, not the light on it.
            done = tint(colour, [0.25 * s + 0.75 * a for s, a in zip(self.shade, self.lit)])
        elif kind == "lamp":
            done = colour if not base.is_linked and max(base.default_value[:3]) > 0.01 else (b.inputs["Emission Color"].links[0].from_socket if b.inputs["Emission Color"].is_linked else colour)
            done = tint(done, [1.0 + 0.25 * min(1.5, emit.default_value)] * 3)
        else:
            d, rgb = n.new("ShaderNodeBsdfDiffuse"), n.new("ShaderNodeShaderToRGB")
            d.inputs[0].default_value = (1, 1, 1, 1)
            if kind == "face":
                # A face shaded as the simple shape under it: one clean edge, never the hollows round the eyes.
                co, sep, turn = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeVectorMath"), n.new("ShaderNodeVectorTransform")
                sep.operation = "MULTIPLY_ADD"
                sep.inputs[1].default_value, sep.inputs[2].default_value = (1.0, 1.0, 0.55), (0, -0.035, 0.012)
                l.new(co.outputs["Object"], sep.inputs[0])
                turn.vector_type, turn.convert_from, turn.convert_to = "NORMAL", "OBJECT", "WORLD"
                l.new(sep.outputs[0], turn.inputs[0])
                l.new(turn.outputs[0], d.inputs["Normal"])
            elif kind == "soft" and b.inputs["Normal"].is_linked and m.get("grain"):
                l.new(b.inputs["Normal"].links[0].from_socket, d.inputs["Normal"])
            l.new(d.outputs[0], rgb.inputs[0])
            bw = n.new("ShaderNodeRGBToBW")
            l.new(rgb.outputs[0], bw.inputs[0])
            lum = bw.outputs[0]
            edge = 0.62 if self.kind == "sky" else 0.52
            if kind == "soft":
                # Two broad strokes rather than one hard edge, with the brush in it.
                tex = n.new("ShaderNodeTexNoise")
                co = n.new("ShaderNodeNewGeometry")
                l.new(co.outputs["Position"], tex.inputs["Vector"])
                tex.inputs["Scale"].default_value, tex.inputs["Detail"].default_value = 1.7, 4
                rough = number("ADD", lum, number("MULTIPLY", number("SUBTRACT", tex.outputs[0], 0.5), 0.30))
                k = number("ADD", number("MULTIPLY", step(rough, edge - 0.16, edge - 0.02), 0.62), number("MULTIPLY", step(rough, edge + 0.16, edge + 0.34), 0.38))
                colour = tint(colour, _grey(n, l, number("ADD", 0.93, number("MULTIPLY", tex.outputs[0], 0.14))))
            else:
                k = step(lum, edge - 0.015, edge + 0.035)
            # A coloured lamp colours what it lights.
            sat = n.new("ShaderNodeHueSaturation")
            sat.inputs["Saturation"].default_value = 0.7
            level = n.new("ShaderNodeVectorMath")
            level.operation = "DIVIDE"
            most = n.new("ShaderNodeSeparateColor")
            l.new(rgb.outputs[0], most.inputs[0])
            top = number("MAXIMUM", number("MAXIMUM", most.outputs[0], most.outputs[1]), number("MAXIMUM", most.outputs[2], 0.05))
            l.new(rgb.outputs[0], level.inputs[0])
            l.new(_grey(n, l, top), level.inputs[1])
            l.new(level.outputs[0], sat.inputs["Color"])
            lit = tint(tint(colour, self.lit), sat.outputs[0])
            shade = self.shade
            if kind in ("skin", "face"):            # blood under it, so its shadow is warm
                shade = [min(1.1, s * w) for s, w in zip(self.shade, (1.40, 1.10, 0.98))]
            done = mix(k, tint(colour, shade), lit)
            if kind == "soft":                      # nothing dark goes to black
                pass
            if kind in ("hair", "swept hair"):
                # The ring of light round the crown, broken into strokes.
                co, sep = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeSeparateXYZ")
                l.new(co.outputs["Object"], sep.inputs[0])
                turn, wave = number("ARCTAN2", sep.outputs[0], number("MULTIPLY", sep.outputs[1], -1.0)), n.new("ShaderNodeTexNoise")
                comb = n.new("ShaderNodeCombineXYZ")
                l.new(number("MULTIPLY", turn, 9.0), comb.inputs[0])
                l.new(comb.outputs[0], wave.inputs["Vector"])
                wave.inputs["Detail"].default_value = 1.0
                off = number("ABSOLUTE", number("SUBTRACT", number("ADD", sep.outputs[2], number("MULTIPLY", number("SUBTRACT", wave.outputs[0], 0.5), 0.060)), 0.064 if kind == "hair" else 0.112), 0.0)
                ring = number("MULTIPLY", number("SUBTRACT", 1.0, step(off, 0.0035, 0.0055)), number("MULTIPLY", k, number("MULTIPLY", step(wave.outputs[0], 0.44, 0.48), number("SUBTRACT", 1.0, step(number("ABSOLUTE", number("ADD", turn, 0.35), 0.0), 1.05, 1.15)))))
                bright = n.new("ShaderNodeMix")
                bright.data_type = "RGBA"
                bright.inputs[0].default_value = 0.22
                l.new(lit, bright.inputs[6])
                bright.inputs[7].default_value = (*[a * 0.95 for a in self.lit], 1)
                done = mix(ring, done, bright.outputs[2])
            if kind == "metal":
                g, r2, w2 = n.new("ShaderNodeBsdfGlossy"), n.new("ShaderNodeShaderToRGB"), n.new("ShaderNodeRGBToBW")
                g.inputs["Roughness"].default_value = 0.22
                l.new(g.outputs[0], r2.inputs[0])
                l.new(r2.outputs[0], w2.inputs[0])
                done = mix(step(w2.outputs[0], 0.62, 0.72), done, tint(colour, [a * 1.9 for a in self.lit]))
        if scenery and self.kind == "sky" and kind != "lamp":
            # Air: the further off, the more of the sky.
            cam = n.new("ShaderNodeCameraData")
            air = n.new("ShaderNodeRGB")
            air.outputs[0].default_value = (*self.far, 1)
            done = mix(number("MULTIPLY", step(cam.outputs["View Distance"], 13, 85), 0.72), done, air.outputs[0])
        e = n.new("ShaderNodeEmission")
        l.new(done, e.inputs[0])
        last = e.outputs[0]
        if kind == "veil" or hasattr(see, "links") or see < 0.99:
            t, x = n.new("ShaderNodeBsdfTransparent"), n.new("ShaderNodeMixShader")
            if hasattr(see, "links"):
                l.new(see, x.inputs[0])
            else:
                x.inputs[0].default_value = 0.45 if kind == "veil" else see
            l.new(t.outputs[0], x.inputs[1])
            l.new(last, x.inputs[2])
            last = x.outputs[0]
        for old in list(out.inputs[0].links):
            l.remove(old)
        l.new(last, out.inputs[0])
        m["cel"] = "done"

    def finish(self, people):
        """`people`: the objects of everybody and everything they hold. The rest is scenery."""
        near = set(people)
        used, seen = {}, [o for o in bpy.context.scene.objects if o.type == "MESH"]
        for o in seen:
            for s in o.material_slots:
                if s.material:
                    used[s.material] = used.get(s.material, False) or o in near
        for m, person in used.items():
            self.material(m, not person)
        for o in seen:
            self.outline(o, o in near)

    def outline(self, o, near):
        if o.get("drawn") or o.get("no line") or o.hide_render or not o.data.materials:
            return
        first = o.data.materials[0]
        if first and first.get("cel") == "done" and any(x.type == "EMISSION" for x in first.node_tree.nodes) and first.name.startswith("ink line"):
            return
        if not near and (len(o.data.polygons) > 60_000 or len(o.data.polygons) < 5):
            return
        if near:
            # Ink takes a little of the colour it runs round.
            _, base = _socket(first, "Base Color") if first else (None, None)
            c = base.default_value[:3] if base and not base.is_linked else (0.1, 0.1, 0.1)
            ink = self.ink([round(a * 0.35 + b * 0.10, 2) for a, b in zip(INK, c)])
        else:
            ink = self.ink([round(0.5 * a, 2) for a in (0.10, 0.08, 0.14)])
        if o.data.users == 1 or ink.name not in o.data.materials:
            o.data.materials.append(ink)
        m = o.modifiers.new("ink", "SOLIDIFY")
        m.use_flip_normals, m.use_rim, m.offset, m.material_offset = True, False, 1, 100
        m.use_quality_normals = False
        m.thickness = 0.002
        if "ink" in o.vertex_groups:
            m.vertex_group = "ink"
        self.lines.append((o, m, near))

    def draw_lines(self, eye, seen_tall):
        """Lines as wide on the screen near and far. `seen_tall`: metres from top to bottom of the picture at 1 m."""
        for o, m, near in self.lines:
            at = o.matrix_world.translation
            far = max(0.5, (at - eye).length)
            size = max(1e-4, sum(o.matrix_world.to_scale()) / 3)
            m.thickness = (0.00155 if near else 0.00115) * far * seen_tall / size
            if not near:
                m.show_render = far < 30


def _grey(n, l, v):
    c = n.new("ShaderNodeCombineColor")
    for i in range(3):
        l.new(v, c.inputs[i])
    return c.outputs[0]


# ── effects ─────────────────────────────────────────────────────────────────
FALLING = {
    #          how many, size, colour, down m/s, sideways, sway, spin, stretch
    "petals": (90, 0.030, (1.0, 0.50, 0.62), 0.55, 0.45, 0.25, 2.0, 1.0),
    "leaves": (60, 0.040, (0.90, 0.36, 0.06), 0.60, 0.50, 0.30, 1.6, 1.0),
    "snow": (240, 0.016, (0.95, 0.97, 1.0), 0.45, 0.12, 0.10, 0.0, 1.0),
    "rain": (420, 0.004, (0.70, 0.82, 1.0), 9.0, 0.8, 0.0, 0.0, 60.0),
    "embers": (110, 0.011, (1.0, 0.36, 0.05), -0.75, 0.25, 0.22, 0.0, 1.0),
    "sparkles": (70, 0.020, (1.0, 0.93, 0.62), -0.10, 0.05, 0.10, 0.0, 1.0),
}
FLASHES = ("lines", "speed", "flash", "shake", "dark")


def _paint(name, colour, see=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    e, out, t, x = n.new("ShaderNodeEmission"), n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeBsdfTransparent"), n.new("ShaderNodeMixShader")
    e.inputs[0].default_value = (*colour, 1)
    x.inputs[0].default_value = see
    l.new(t.outputs[0], x.inputs[1])
    l.new(e.outputs[0], x.inputs[2])
    l.new(x.outputs[0], out.inputs[0])
    m["cel"] = "done"
    m["see"] = True
    return m


def _see(m, v):
    next(x for x in m.node_tree.nodes if x.type == "MIX_SHADER").inputs[0].default_value = v


class Effects:
    """What anime puts over a picture: things that fall, lines that rush, a flash, a shake. Each is a function of time alone."""
    def __init__(self, wanted, camera, wide, middle):
        self.cam, self.wide = camera, wide
        self.falling, self.over = [], []
        for i, w in enumerate(wanted):
            what, rnd = w["what"], random.Random(i * 31 + 5)
            if what in FALLING:
                n, size, colour, *_ = FALLING[what]
                n = max(4, int(n * w.get("much", 1)))
                m = _paint(what, colour, 0.55 if what == "rain" else 1)
                shape = [(-1, 0, 0), (0, 0, 1), (1, 0, 0), (0, 0, -1)] if what in ("sparkles", "rain") else [(-0.9, 0, 0), (-0.45, 0, 0.72), (0.5, 0, 0.62), (1, 0, 0), (0.5, 0, -0.62), (-0.45, 0, -0.72)]
                seeds = [(rnd.uniform(-5.5, 5.5), rnd.uniform(-4.5, 4.0), rnd.random(), rnd.uniform(0.6, 1.25), rnd.uniform(0, 6.28)) for _ in range(n)]
                o = mesh(what, [(0, 0, 0)] * (n * len(shape)), [tuple(range(k * len(shape), (k + 1) * len(shape))) for k in range(n)], m, smooth=False)
                o["drawn"] = True
                self.falling.append((o, w, what, shape, seeds, middle))
            elif what in ("lines", "speed"):
                m = _paint(what, w.get("colour") or ((1, 1, 1) if what == "speed" else (0.02, 0.01, 0.03)), 0.9)
                o = mesh(what, [(0, 0, 0)] * 3 * 90, [(3 * k, 3 * k + 1, 3 * k + 2) for k in range(90)], m, camera, smooth=False)
                o["drawn"] = True
                self.over.append((o, w, what, m))
            elif what in ("flash", "dark"):
                m = _paint(what, (1, 1, 1) if what == "flash" else (0.004, 0.003, 0.012), 0)
                o = mesh(what, [(-2, -2, -0.21), (2, -2, -0.21), (2, 2, -0.21), (-2, 2, -0.21)], [(0, 1, 2, 3)], m, camera, smooth=False)
                o["drawn"] = True
                self.over.append((o, w, what, m))
            else:
                self.over.append((None, w, what, None))

    def at(self, t, drawing):
        cam = self.cam
        half = 0.2 * 18 / cam.data.lens                 # the long side of the picture, at 0.2 m
        w2, h2 = (half, half / self.wide) if self.wide >= 1 else (half * self.wide, half)
        for o, w, what, m in self.over:
            s, hold = t - w["at"], w["hold"]
            on = 0 <= s < hold
            if what == "shake":
                if on:
                    k = 0.035 * w.get("much", 1) * (1 - s / hold)
                    rnd = random.Random(drawing * 7 + 3)
                    cam.location = cam.location + cam.rotation_euler.to_matrix() @ Vector((rnd.uniform(-k, k), rnd.uniform(-k, k), 0))
                continue
            o.hide_render = not on
            if not on:
                continue
            if what == "flash":
                _see(m, max(0.0, 1 - s / hold) ** 1.5)
            elif what == "dark":
                _see(m, 0.72 * min(1, s / 0.15, (hold - s) / 0.15 + 0.01))
            else:
                # Drawn again for every drawing: that is what makes them rush.
                rnd, out = random.Random(drawing * 13 + 1), []
                for k in range(90):
                    if what == "lines":
                        a = 2 * math.pi * (k + rnd.random()) / 90
                        d, side = Vector((math.cos(a) * w2, math.sin(a) * h2)), Vector((-math.sin(a), math.cos(a)))
                        far, thin = rnd.uniform(0.62, 0.95), rnd.uniform(0.002, 0.010) * h2 * 4
                        pts = [d * far, d * 1.6 + side * thin, d * 1.6 - side * thin]
                    else:
                        y = rnd.uniform(-1.05, 1.05) * h2
                        x, long, thin = rnd.uniform(-1.3, 1.3) * w2, rnd.uniform(0.3, 1.1) * w2, rnd.uniform(0.001, 0.0055) * h2
                        if abs(y) < 0.55 * h2:      # where the runner's face is
                            y = math.copysign(h2 * rnd.uniform(0.6, 1.05), y)
                        pts = [Vector((x - long, y)), Vector((x + long, y + thin)), Vector((x + long, y - thin))]
                    out += [c for q in pts for c in (q.x, q.y, -0.2)]
                o.data.vertices.foreach_set("co", out)
                o.data.update()
        for o, w, what, shape, seeds, middle in self.falling:
            s = t - w["at"]
            o.hide_render = not 0 <= s < w["hold"]
            if o.hide_render:
                continue
            _, size, _, down, side, sway, spin, long = FALLING[what]
            out, high = [], 4.2
            fade = min(1, w["hold"] - s + 0.05) if w["at"] <= 0 else min(1, s / 0.8, w["hold"] - s + 0.05)
            for x, y, z0, big, ph in seeds:
                t2 = t + 20
                z = (z0 * high - t2 * down * big) % high
                px = middle[0] + ((x + side * t2 * big + 5.5) % 11) - 5.5 + sway * math.sin(t2 * 1.7 + ph)
                a, b = spin * t2 + ph, spin * 0.7 * t2 + ph * 2
                k = size * big * fade * (0.35 + 0.65 * abs(math.sin(t2 * 3 + ph)) if what == "sparkles" else 1)
                turn = Matrix.Rotation(a, 3, "Y") @ Matrix.Rotation(b, 3, "X") if spin else Matrix.Rotation(math.atan2(side, down) if what == "rain" else 0, 3, "Y")
                for q in shape:
                    v = turn @ Vector((q[0] * k, q[1] * k, q[2] * k * (long if what == "rain" else 1.6 if what == "sparkles" else 1)))
                    out += (px + v.x, middle[1] + y + v.y, z + v.z)
            o.data.vertices.foreach_set("co", out)
            o.data.update()
