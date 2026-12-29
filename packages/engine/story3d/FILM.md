# 3D films

You film things that do not exist, so that they look as if they did: a commercial, a documentary insert, how something works
inside. The platform draws what you build with Blender, puts the sound to it and joins the shots. This page is what you have.

## What makes one worth watching

Start from **one picture nobody has seen before**, and build the film round it. Three ways to find one:

- **Go where a camera cannot.** Between the gears, inside the seed while it opens, under the ice, down the needle's groove.
- **Change the size.** A watch as large as a town square. A city on a workbench. A raindrop that takes ten seconds to land.
- **Show what is hidden, in order.** Take it apart in the air and put it back; cut it open; follow the water, the light or the heat all the way through.

Then: **one thing in a shot**, doing one thing. The camera moves for a reason, and mostly slowly. Get closer than feels comfortable. Dark round
the subject hides what you have no time to build. Change size at every cut: a detail, then the whole, then a detail.

People and faces look wrong: leave them out, or show a hand's work without the hand. Never put a real brand's logo or a product you could mistake
for a real one in the film, unless the person who asked owns it.

## The files

- `film.json`: the shots, in order.
- `film/shots/<id>.py`: builds one shot, with `def build(f):`.
- `film/parts/<name>.py`: models, light or a camera that several shots share. `from parts.watch import movement`.

```json
{
  "title": "Sixty Ticks",
  "shots": [
    {
      "id": "shot-01", "title": "The balance wheel",
      "scene": "Out of the dark, a brass wheel swings to and fro, larger than a house.",
      "lines": [{ "id": "01" }],
      "cues": { "opens": "01:end+0.3" },
      "labels": [{ "text": "Balance wheel", "small": "swings 28,800 times an hour", "on": "wheel", "side": "right", "at": "01:wheel" }],
      "sounds": [{ "file": "assets/sfx/tick.wav", "at": 0.4, "volume": 0.5 }]
    }
  ]
}
```

Times are seconds from the start of the shot, or tied to a line: `"01"` (it starts), `"01:wheel"` (that word), `"01:end"`, or a cue, each with `+0.3` or
`-0.3`. A shot with a line ends just after it; give `seconds` for the others. 3 to 6 seconds is usual, 15 the most. Every recorded line is in one shot.

`labels` are words with a thin line to a point: `on` is a point the code marks, which they follow, or `[across, down]` from 0 to 1. `side`: `left`, `right`, `above`, `below`.
Leave room there. Two at a time at most, and none where the caption is, in the lowest fifth. `card` is a title over the picture: `{ "text", "small", "at", "hold" }`.
The platform draws both, so never build words that must be read out of 3D letters.

## A shot

```python
from film import *
from parts.watch import movement


def build(f):
    f.studio(back="#0b0d12", key=0.7, rim=1.3, floor=False)
    watch, wheels = movement()
    for w, teeth in wheels:
        f.spin(w, 6 / teeth)
    cover = cylinder(1.05, 0.05, glass(thin=True), (0, 0, 0.4), parent=watch)
    f.move(cover, [(f.cue("opens"), (0, 0, 0.4)), (f.cue("opens") + 1.6, (0, 0, 1.5))])
    f.mark("wheel", wheels[0][0], (0.2, 0, 0.05))
    f.camera([(0, (-1.5, -2.2, 1.0), (0.1, -0.1, 0.15), 70),
              (f.seconds, (0.4, -1.7, 1.3), (0.2, -0.2, 0.15), 85)], fstop=1.8)
```

x runs to the right, y away from the camera, z up. Build at a size that is easy to think in, about 1 to 3 across, whatever it is in life.

`f.seconds` is how long the shot lasts, `f.cue("opens")` a moment from `film.json`, also `f.cue("01")` and `f.cue("01:end")`. `f.tall` is true for a vertical
video: frame it for that. `f.random` gives numbers that are the same every time.

**The camera**: `f.camera([(seconds, at, look, lens, focus), ...], fstop=4, handheld=0, shutter=0.5)`. It eases out of the first, flows through the rest and settles on the
last. `lens` in mm: 24 is wide and makes things huge, 50 is natural, 85 to 135 is calm and flat, for details. `focus` is the point that is sharp, if not where it looks:
move it from one thing to another for a change of attention. Small `fstop` (1.4 to 2.8) blurs the rest and makes things look small and precious; large (8)
keeps a landscape sharp. `handheld` 0.3 to 1 for something seen by a person.

**Movement**, all with `[(seconds, value), ...]`: `f.move(o, …)` places it, `f.turn(o, …)` in degrees, `f.grow(o, …)`, `f.dim(lamp or glow, …)`. `ease` is `smooth`, `gentle`, `linear`, `in`,
`out`, `spring` or `drop`. `f.spin(o, turns_per_second, axis="z")`. `f.path(o, where, turn)` for anything else: functions of the time. `f.show(o, at, until)`.
`f.explode(parts, start, end, along=(0, 0, 1), gap=0.3, back=(5, 6.5))` takes something apart along a line, and puts it together again.
Things of weight start and stop slowly, and nothing real starts at the same moment as everything else.

**Light**: one of these, then `f.lamp(at, aim, power, size, colour, kind)` for more; `kind` is `soft`, `spot`, `point` or `sun`.

- `f.studio(back, floor, key, fill, rim, warm, from_, size)`: a room for one thing, with a large lamp to one side and soft boxes that metal and glass reflect. `size` is how
  large the thing is. `floor=False` lets it float. `back="#e9e6e1"` is a bright one: use `key=0.6`.
- `f.outside(sun=(-50, 20), strength, haze)`: a real sky. The sun is degrees round from straight ahead, minus to the left, and above the horizon. Below 15 is golden, and
  shows shapes best. Over 100 round is behind the camera, and flat.
- `f.look(exposure=0, contrast="medium", bloom=0.35, vignette=0.25)`: how it is developed.

**Materials**, each with small flaws, because nothing real is even. Colours are `"#rrggbb"`, as you see them:

| | |
| --- | --- |
| `metal(kind, colour, rough, wear, brushed, size)` | `steel` `chrome` `aluminium` `iron` `gold` `brass` `copper` `bronze` `gunmetal` `titanium` |
| `paint(colour, rough, coat, flake, wear)` | lacquer; `flake=1` for a car |
| `plastic(colour, rough, grain)`, `rubber()` | |
| `glass(colour, rough, thin)` | `thin=True` for panes and covers: much faster, and clear |
| `cloth(colour, weave)`, `wood(colour, dark, rough)`, `stone(colour, rough, bumps)` | `stone` for rock, concrete, plaster and soil too |
| `soft(colour, depth)` | light goes in: wax, fruit, leaves, marble, skin of a peach |
| `water(colour, waves)`, `glow(colour, strength)` | `glow` for lamps, screens, embers; from 2, and 20 is blinding |

`size` is how large the thing is beside a metre: a pattern made for a house looks wrong on a ring.

**Shapes**, with `at`, `rot` in degrees, `parent` and `bevel`: `block(size, mat)`, `sphere(r, mat, at, squash)`, `cylinder(r, height, mat, hole=0)`, `lathe([(radius, height), …], mat)` for
anything turned, `slab([(x, y), …], depth, mat)`, `gear(r, teeth, depth, mat, spokes=5)`, `tube(points, r, mat)`, `text(words, mat, height, depth)`, `group(name, at)` to hang things on, and `again(o, at, rot, scale)`
for copies, which cost almost nothing: use it for screws, bricks, trees, drops. `mesh(name, points, faces, mat)` and `bpy` itself are there for the rest: modifiers, curves,
geometry nodes, particles. Each file may use only `math`, `random`, `bpy`, `bmesh`, `mathutils`, `film`, `parts`; it cannot read files.

`f.mark("lens", object, (0, 0, 0.1))` is a point for a label to follow, on that object.

## Why it looks computer-made, and what to do

Draw a still, look at it as a stranger would, and go down this list:

1. **Edges.** Nothing has a perfectly sharp corner. A `bevel` of a hundredth of its size catches the light. This matters most.
2. **Too clean, too even.** More `wear`; dust, a scratch, a fingerprint, one part turned a degree, one stone out of line.
3. **Light from everywhere.** One strong side, one dark side. Half of the subject may be in shadow. If in doubt, take light away.
4. **The wrong size.** Real things have small details at a known size: screws, seams, stitches, a label's edge. Add the ones it would have. Large things
   have haze and a deep focus; small ones a shallow one.
5. **Nothing behind it.** Even a dark room has a wall, a lamp out of focus, a line where the floor begins.
6. **Plain shapes.** Look at a photograph of the real thing and count the parts. A bolt has a washer, a door a frame, a leaf a thick middle.
7. **Movement without weight.** Slower, with an ease, and something that settles after it.
8. **Metal that looks like grey plastic** has nothing to reflect: `f.studio`, a lamp to the side, or something bright beside it.

## Time

A full picture takes 20 to 60 seconds to draw and a film has 24 each second, so 30 seconds take most of a night. Do not make shots longer than they need. What is slow:
clear `glass` that is not `thin`, millions of faces, modifiers that move, and more than six lamps.
