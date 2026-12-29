"""Acting: turns a shot's cues ("at 1.2 s the right hand points at the chimney") into a pose for any moment.

The cues arrive with names, times and words already worked out by `story3d.ts`.
Nothing is remembered between frames, so any frame can be drawn on its own.
"""
import math
import random
from mathutils import Matrix, Vector
from person import REST

r = math.radians


def smooth(k):
    k = max(0, min(1, k))
    return k * k * (3 - 2 * k)


def back(k):
    """Eases in, goes a little past, and settles."""
    k = max(0, min(1, k))
    return smooth(k) + 0.13 * math.sin(math.pi * k) * k


def mix(a, b, k):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a + (b - a) * k
    if isinstance(a, (list, tuple)):
        return [mix(x, y, k) for x, y in zip(a, b)]
    return a if k < 0.5 else b


def turn_to(a, b, k):
    """Between two directions, the short way round."""
    return a + ((b - a + 180) % 360 - 180) * k


# Hands, in the body's own space for the right hand (x out, y back, z up from the hips):
# where, which way the elbow goes, how curled, pointing, and the wrist's twist.
GESTURE = {
    "rest": ((0.215, -0.030, -0.045), (0.5, 1, 0), 0.45, False, 0),
    "swing": ((0.190, 0.0, -0.040), (0.1, 1, 0), 0.60, False, 0),
    "wave": ((0.360, -0.090, 0.530), (1, 0.3, -1), 0.04, False, 0),
    "open": ((0.430, -0.140, 0.210), (0.3, 0.6, -1), 0.10, False, 50),
    "show": ((0.265, -0.255, 0.165), (0.2, 0.6, -1), 0.60, False, 0),
    "heart": ((0.050, -0.190, 0.165), (1, 0.2, -0.6), 0.25, False, 0),
    "hips": ((0.165, -0.060, 0.020), (1, 0.9, 0.1), 0.95, False, 0),
    "up": ((0.385, -0.120, 0.470), (1, 0.4, -0.6), 0.0, False, 0),
    "namaste": ((0.026, -0.165, 0.265), (0.55, -0.15, -1.6), 0.0, False, 0),
    "clap": ((0.030, -0.235, 0.190), (1, 0.2, -0.8), 0.0, False, 0),
    "chin": ((0.045, -0.235, 0.345), (0.8, 0.1, -1), 0.65, False, 0),
    "shrug": ((0.375, -0.165, 0.120), (0.4, 0.8, -0.8), 0.10, False, 75),
    "lap": ((0.075, -0.235, 0.040), (1, 0.4, -0.2), 0.40, False, 0),
    "read": ((0.085, -0.245, 0.150), (1, 0.3, -0.8), 0.55, False, 0),
}


# Gestures a world adds, with a movement of their own: how far, and seconds for each round.
BEAT = {}


def learn(gestures):
    for name, g in gestures.items():
        GESTURE[name] = (g["hand"], g["elbow"], g["curl"], g["point"], g["twist"])
        if g.get("beat"):
            BEAT[name] = (Vector(g["beat"]["by"]), g["beat"]["every"])


class Channel:
    """One thing that changes over time. It is always on its way to the last cue."""
    def __init__(self, start):
        self.start, self.cues = start, []

    def at(self, t, ease=smooth, blend=mix):
        v = self.start
        for at, over, value in self.cues:
            if t < at:
                break
            v = blend(v, value, ease((t - at) / over))
        return v


class Actor:
    """What people and animals share: a place, a direction, walks, a voice and somewhere to look."""
    CHANNELS, STEP = {}, 1

    def __init__(self, name, part, shot, places):
        self.name, self.places, self.fps = name, places, shot["fps"]
        self.size = s = part["look"].get("size", 1)
        self.start = [v / s for v in part["at"]]
        self.say = shot["mouths"].get(name, [])
        self.ch = {k: Channel(part["start"].get(k, v)) for k, v in self.CHANNELS.items()}
        self.yaw = Channel(part["yaw"])
        self.look, self.walks, self.events = [(-9, 0.1, part.get("gaze"))], [], []
        for c in part["cues"]:
            at, over = c["at"], c.get("over", 0.35)
            for k, v in c.get("ch", {}).items():
                if k in self.ch:
                    self.ch[k].cues.append((at, over, v))
            if "yaw" in c:
                self.yaw.cues.append((at, over, c["yaw"]))
            if "look" in c:
                self.look.append((at, 0.22, c["look"]))
            if "walk" in c:
                self.walks.append((at, [v / s for v in c["walk"]], c["steps"], c["pace"]))
            if "event" in c:
                self.events.append((at, c["event"]))
            self.cue(at, over, c)

    def cue(self, at, over, c):
        pass

    def doing(self, t):
        """The gesture they are in the middle of, by name, or None."""
        return None

    def mouth(self, t):
        i = min(len(self.say) - 1, max(0, round((t + 0.03) * self.fps)))
        return self.say[i] if self.say else (0, 0, 0, 0)

    def path(self, t):
        """The walk they are on or have finished: where it began, its direction, and how far along they are."""
        a = Vector(self.start)
        now = dict(a=a, d=Vector((0, -1)), s=0, n=0, u=0, along=0, begun=-9, end=-9, speed=0, on=0, yaw=None)
        for at, to, n, pace in self.walks:
            if t < at:
                break
            b = Vector(to)
            d, end = b - a, at + (n + 1) / pace
            s = d.length / n
            u = max(0, min(n + 1, (t - at) * pace))
            along = u * u / 2 if u < 1 else n - (n + 1 - u) ** 2 / 2 if u > n else u - 0.5
            on = (1 if at <= 0.05 else smooth((t - at + 0.06) / 0.26)) * (1 - smooth((t - end + 0.30) / 0.45))
            d = d.normalized()
            now = dict(a=a, d=d, s=s, n=n, u=u, along=along, begun=at, end=end, on=on, speed=0 if u in (0, n + 1) else pace * s * min(1, u, n + 1 - u), yaw=math.degrees(math.atan2(d.x, -d.y)))
            a = b
        now["at"] = now["a"] + now["d"] * now["along"] * now["s"]
        return now

    def where(self, t):
        """In the world."""
        p = self.path(t)["at"] * self.size
        return Vector((p.x, p.y, 0))

    def bearing(self, t, here, facing, high):
        """Degrees sideways and up to what is being looked at, from where the body faces."""
        now = (0, 0)
        for at, over, what in self.look:
            if t < at:
                break
            to = (0, 0)
            if what is not None:
                d = self.places(what, t) / self.size - Vector((here[0], here[1], high))
                to = (((math.degrees(math.atan2(d.x, -d.y)) - facing + 180) % 360) - 180, math.degrees(math.atan2(-d.z, max(0.2, math.hypot(d.x, d.y)))))
                to = (max(-75, min(75, to[0])), to[1])
            now = mix(now, to, smooth((t - at) / over))
        return now

    def shake(self, t, kind, length):
        """Seconds into the last event of a kind, or None."""
        return next((t - at for at, k in reversed(self.events) if k == kind and 0 <= t - at < length), None)


SPRUNG = ("lean", "nod", "head_tilt", "crouch", "stretch", "head_yaw", "tilt")


class PersonActor(Actor):
    CHANNELS = dict(lean=0, tilt=0, crouch=0, stretch=0, nod=0, head_tilt=0, head_yaw=0, smile=0.6, brow=0, worry=0, happy=0, lid=0.05, eyes=1, gape=0, sit=0)

    def __init__(self, name, part, shot, places, person):
        self.person = person
        self.hand = {k: [(-9, 0.1, part.get(k, "rest"))] for k in ("left", "right")}
        super().__init__(name, part, shot, places)
        rnd, at, self.blinks = random.Random(name), 0.7, []
        while at < shot["seconds"] and not shot.get("posed"):
            self.blinks.append(at)
            at += rnd.uniform(1.7, 3.6)

    def cue(self, at, over, c):
        for k in ("left", "right"):
            if k in c:
                self.hand[k].append((at, over, c[k]))

    def doing(self, t):
        now = [max((h for h in self.hand[k] if h[0] <= t), key=lambda h: h[0], default=(0, 0, None)) for k in ("left", "right")]
        return next((g for _, _, g in sorted(now, key=lambda h: -h[0]) if isinstance(g, str) and g not in ("rest", "swing")), None)

    def feet(self, w):
        """Each foot of a walk: planted until it lifts."""
        k, f, n, out = int(w["u"]), w["u"] % 1, w["n"], {}
        side_way = Vector((-w["d"].y, w["d"].x))
        def stands(foot, i):
            last = i - 1
            if last % 2 != foot:
                last -= 1
            return 0 if last < 0 else min(last + 1, n)
        for foot, side in ((0, -1), (1, 1)):
            px, up, pitch = stands(foot, k), 0, 0
            if foot == k % 2 and k <= n:
                px = mix(px, stands(foot, k + 1), smooth(f))
                up = math.sin(math.pi * f ** 0.8) * 0.085
                pitch = 42 * math.sin(math.pi * f / 0.45) if f < 0.45 else -24 * math.sin(math.pi * (f - 0.45) / 0.55)
            p = w["a"] + w["d"] * px * w["s"] + side_way * side * 0.055
            out[side] = (Vector((p.x, p.y, 0.042 + up)), pitch)
        return out

    def start_of_surprise(self, t):
        out, s = dict(stretch=0, crouch=0, lean=0, nod=0, fly=0), self.shake(t, "surprise", 1.4)
        if s is not None:
            key = lambda *k: next((mix(a[1], b[1], smooth((s - a[0]) / (b[0] - a[0]))) for a, b in zip(k, k[1:]) if s < b[0]), k[-1][1])
            wob = math.sin((s - 0.26) * 20) * 0.025 * math.exp(-(s - 0.26) * 5) if s > 0.26 else 0
            out = dict(stretch=key((0, 0), (0.12, -0.10), (0.26, 0.12), (0.9, 0)) + wob, crouch=key((0, 0), (0.12, 0.05), (0.26, -0.004), (1, 0)),
                       lean=key((0, 0), (0.12, 6), (0.3, -8), (1.4, 0)), nod=key((0, 0), (0.14, 6), (0.36, -8), (1.4, 0)), fly=key((0, 0), (0.16, -0.2), (0.34, 1), (0.75, 0.7), (1.4, 0)))
        return out

    def pose(self, t):
        w, take = self.path(t), self.start_of_surprise(t)
        late = sum(self.path(max(0, t - 0.034 * i))["speed"] for i in range(1, 11)) / 10
        p = {k: c.at(t, back if k in SPRUNG else smooth) for k, c in self.ch.items()}
        stand, on, sit = self.yaw.at(t, blend=turn_to), w["on"], p.pop("sit")
        going = w["yaw"] if w["yaw"] is not None else stand
        # A walk is shown a little open to the camera.
        going = turn_to(going, 0, 0.09) if abs((going + 180) % 360 - 180) < 120 else going
        p["yaw"] = turn_to(stand, going, on)
        x, y = w["at"]
        p.update(x=x, y=y, z=0)
        beat_of_step = math.cos(math.pi * w["u"]) * on
        breath, shift = math.sin(t * 2.1 + self.size * 9), math.sin(t * 0.9 + 1 + self.size * 5)
        p["lean"] += 3 * on - 0.6 * breath + take["lean"] - 3 * sit
        p["tilt"] += 0.9 * shift * (1 - on)
        p["crouch"] += on * (0.020 * math.cos(math.pi * w["u"]) ** 2 + 0.004) + 0.002 * breath + 0.004 + take["crouch"] + 0.175 * sit
        p["stretch"] += 0.004 * breath + take["stretch"]
        p["nod"] += take["nod"] + 1.6 * on * math.sin(2 * math.pi * w["u"] + 0.9)
        p["head_tilt"] += 1.2 * math.sin(t * 0.9 + 2.2)
        s = self.shake(t, "nod", 1.0)
        if s is not None:
            p["nod"] += 11 * math.sin(s * 4 * math.pi) * (1 - s) + 3 * math.sin(math.pi * s)
        s = self.shake(t, "shake", 1.1)
        if s is not None:
            p["head_yaw"] += 17 * math.sin(s * 4 * math.pi / 1.1) * (1 - s / 1.1) ** 0.5
        s = self.shake(t, "bow", 1.3)
        if s is not None:
            bow = math.sin(math.pi * s / 1.3) ** 0.8
            p["lean"], p["nod"] = p["lean"] + 15 * bow, p["nod"] + 13 * bow
        s, air = self.shake(t, "jump", 0.95), 0
        if s is not None:
            air = max(0, 1 - ((s - 0.42) / 0.24) ** 2) * 0.17 if 0.18 < s < 0.66 else 0
            p["crouch"] += 0.075 * (math.sin(math.pi * s / 0.18) if s < 0.18 else math.sin(math.pi * (s - 0.66) / 0.29) * 0.8 if s > 0.66 else 0)
            p["z"] = air

        # Speech
        o, wide, teeth, beat = self.mouth(t)
        p.update(open=max(o, p.pop("gape")), wide=wide if o > 0.02 else (-0.7 if p["eyes"] > 1.1 else 0), teeth=teeth)
        p["nod"] += 3.6 * beat
        p["brow"] += 0.55 * max(0, beat)

        # Feet: from the walk to standing under the body, with a small step to turn.
        root = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(r(stand), 4, "Z")
        p["feet"] = {}
        walking = self.feet(w) if w["n"] else None
        for s in (-1, 1):
            under = root @ Vector((0.082 * s, -0.012 * s - 0.215 * sit, 0.042))
            under.z += air
            if walking:
                pos, pitch = walking[s]
                q = max(1 - (1 if w["begun"] <= 0.05 else smooth((t - w["begun"]) / 0.14)), smooth((t - w["end"] + 0.12 - (0.12 if s > 0 else 0)) / 0.30))
                lift = 0.035 * math.sin(math.pi * q) if t > w["begun"] + 0.3 else 0
                p["feet"][s] = (pos.lerp(under, q) + Vector((0, 0, lift)), turn_to(going, stand, q), pitch * (1 - q))
            else:
                p["feet"][s] = (under, stand, 0)

        # Hands
        frame = self.person.frame({**REST, **p})[2]
        for s, key in ((-1, "left"), (1, "right")):
            now = None
            for at, over, g in self.hand[key]:
                if t < at:
                    break
                to = self.reach(g, s, frame, t, at, on, beat_of_step, take["fly"], sit)
                if now is None:
                    now = to
                else:
                    k = back((t - at) / over)
                    c = min(1, max(0, k))
                    now = (Vector(now[0]).lerp(Vector(to[0]), k), Vector(now[1]).lerp(Vector(to[1]), c), mix(now[2], to[2], c), to[3] if k > 0.5 else now[3], mix(now[4], to[4], c))
            p[key] = now

        # Eyes first, then the head.
        high = self.person.EYES - 0.17 * sit
        (ex, ez), (hx, hz) = self.bearing(t, (x, y), p["yaw"], high), self.bearing(t - 0.10, (x, y), p["yaw"], high)
        p["head_yaw"] += max(-46, min(46, hx * 0.62))
        p["nod"] += max(-16, min(16, hz * 0.45))
        # Played to the camera: the face never turns further from it than we can read, unless they are facing away.
        lens = self.places("lens", t) / self.size
        toward = math.degrees(math.atan2(lens.x - x, -(lens.y - y)))
        if abs((p["yaw"] - toward + 180) % 360 - 180) < 100:
            away = ((p["yaw"] + p["head_yaw"] - toward + 180) % 360) - 180
            limit = mix(36, 66, on)
            p["head_yaw"] -= away - max(-limit, min(limit, away))
        p["look"] = (max(-1, min(1, (ex - hx * 0.55) / 24)), max(-1, min(1, (ez - hz * 0.45) / -20)))
        for at in self.blinks:
            if 0 <= t - at < 0.25 and p["eyes"] < 1.1:
                p["lid"] = max(p["lid"], (0.72, 1.0, 0.45)[int((t - at) * 12) % 3])

        # What hangs from them arrives late.
        dx, dy = w["d"]
        p["sway"], p["sway_y"] = -late * 0.045 * dx + 0.018 * math.sin(math.pi * w["u"]) * on * dx, -late * 0.045 * dy
        s = self.shake(t, "surprise", 2)
        shock = math.sin(s * 14) * math.exp(-s * 3.4) if s is not None else 0
        p["trail"] = (-late * 0.20 + (w["speed"] - late) * -0.10) * dx + 0.05 * shock
        p["trail_side"] = 0.05 * shock + 0.012 * math.sin(math.pi * w["u"]) * on
        return p

    def reach(self, g, s, frame, t, at, on, beat, fly, sit):
        turn = frame.to_3x3()
        if isinstance(g, dict) and "point" in g:
            a = frame @ self.person.place(Vector((0.135 * s, 0, 0.300)))
            d = (self.places(g["point"], t) / self.size - a).normalized()
            return a + d * 0.345, turn @ Vector((0.4 * s, 0.2, -1)), 1.0, True, 0
        if isinstance(g, dict):
            q = self.places(g["to"], t) / self.size
            if g.get("stroke"):
                q = q + Vector((0.040 * math.sin((t - at) * 5.4), -0.010, 0.012 * math.cos((t - at) * 10.8)))
            return q, turn @ Vector((0.5 * s, 0.7, -0.6)), g.get("curl", 0.15), False, 0
        (x, y, z), (px, py, pz), curl, point, twist = GESTURE[g]
        v = Vector((x, y, z))
        if g == "rest":
            v = v.lerp(Vector(GESTURE["swing"][0]), on).lerp(Vector((0.115, -0.215, 0.045)), sit * (1 - on))
            a = s * 0.62 * beat                         # against the leg on the same side
            v += Vector((0, -math.sin(a) * 0.27 - 0.045 * on, (1 - math.cos(a)) * 0.30 + 0.03 * on))
            v += Vector((0, 0, 0.004 * math.sin(t * 2.1 + s)))
        if g in ("rest", "swing", "hips"):
            v.x += 0.09 * (self.person.build - 1)      # past a wider body
        if g in BEAT:
            by, every = BEAT[g]
            v += by * math.sin(2 * math.pi * (t - at) / every)
        if g == "wave":
            v += Vector((0.075 * math.sin((t - at) * 12.5), 0, -0.012 * abs(math.sin((t - at) * 12.5))))
            twist += 18 * math.sin((t - at) * 12.5 - 0.8)
        if g == "clap":
            v.x += 0.085 * abs(math.sin((t - at) * 9.4))
        if g == "up":
            v.z += 0.025 * math.sin((t - at) * 11)
        v += Vector((0.20 * fly, -0.03 * fly, 0.27 * fly))
        return frame @ self.person.place(Vector((v.x * s, v.y, v.z))), turn @ Vector((px * s, py, pz)), mix(curl, 0, max(0, min(1, fly))), point, twist * s


class GoatActor(Actor):
    CHANNELS = dict(neck=36, reach=0, ears=0, wag=0.25, lid=0.12, nod=0, roll=0, chew=0, to=0, lie=0)

    def __init__(self, name, part, shot, places, goat):
        self.goat, self.finds = goat, []
        super().__init__(name, part, shot, places)

    def cue(self, at, over, c):
        if "find" in c:
            self.finds.append((at, over, c["find"]))

    def pose(self, t):
        w = self.path(t)
        p = {k: c.at(t, back if k in ("neck", "ears", "nod", "roll") else smooth) for k, c in self.ch.items()}
        x, y = w["at"]
        stand = self.yaw.at(t, blend=turn_to)
        yaw = turn_to(stand, w["yaw"], w["on"]) if w["yaw"] is not None else stand
        self.goat.root.location = (x * self.size, y * self.size, 0.012)
        self.goat.root.rotation_euler.z = r(yaw - 90)
        # Its mouth goes to what it is after.
        for at, over, what in self.finds:
            if t < at:
                break
            k = smooth((t - at) / over)
            if what is None:
                p["to"] = 0
            else:
                q = self.goat.root.matrix_basis.to_3x3().inverted() @ (self.places(what, t) - self.goat.root.location)
                p["neck"], p["reach"] = mix((p["neck"], p["reach"]), self.goat.aim(q.x, q.z), k)
        p.pop("to")
        chew, wag, o = p.pop("chew"), p["wag"], self.mouth(t)
        p["jaw"] = max(o[0] * 0.85, chew * max(0, math.sin(t * 2 * math.pi / 0.33)) * 0.6)
        s = self.shake(t, "bleat", 0.7)
        if s is not None:
            k = min(1, s / 0.10, (0.7 - s) / 0.15)
            p["jaw"], p["neck"], p["nod"], p["lid"] = 0.95 * k, mix(p["neck"], 8, k), p["nod"] - 14 * k, max(p["lid"], 0.5 * k)
        s = self.shake(t, "bite", 0.45)
        if s is not None:
            p["jaw"] = max(p["jaw"], 1 - abs(s - 0.2) / 0.22)
        p["nod"] += 3 * o[3] + 2.5 * w["on"] * math.sin(2 * math.pi * w["u"])
        p["roll"] += chew * 3 * math.sin(t * math.pi / 0.33)
        p["wag"] = math.sin(t * (4 + 13 * wag)) * (0.35 + 0.65 * wag)
        p["ears"] += 0.06 * math.sin(t * 2.0)
        if (t + 0.4 + self.size) % 3.7 < 0.17:
            p["lid"] = 1
        side, _ = self.bearing(t - 0.05, (x, y), yaw, 0.8)
        p["yaw"] = max(-62, min(62, -side))
        stride = w["along"] * w["s"] / 0.433
        lie = p["lie"]
        self.goat.root.location.z = 0.012 - 0.215 * lie * self.size
        return {**p, "stride": stride, "going": w["on"]}
