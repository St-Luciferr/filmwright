# Designing a world

A world is the folder `world/`: numbers in `world/world.json`, and Blender code (Python) for how things look.
You decide how everything looks. The platform moves it: walking, gestures, eyes, lip-sync, the camera and the light of
the day all work on what you design. Everything here is drawn again for later episodes, so make it worth keeping.

```json
{
  "name": "Lantern Harbour",
  "about": "A foggy harbour of crooked timber houses, teal water and paper lanterns. Everyone who lives here is an animal.",
  "cast": {
    "pim": { "kind": "person", "voice": "af_sky", "about": "A small fox who delivers post and reads the postcards.",
             "look": { "size": 0.95, "skin": "#d9722e", "style": "bald", "wear": "shirt", "cloth": "#24566b", "trim": "#f2d388", "nose": 0, "above": 0.12 } }
  },
  "sets": {
    "harbour": { "about": "The quay, with crates, a boat and the post office.",
      "marks": { "off-left": [-4.6, -0.4], "left": [-1.6, 0], "centre": [0, 0], "right": [1.6, 0], "crates": [2.2, 0.2], "off-right": [4.8, -0.4] },
      "places": { "boat": [-3, 4, 0.6], "crates": [2.9, 0.9, 0.4], "lantern": [0.8, 1.6, 2.1], "sea": [0, 15, 0.5] },
      "tops": { "crates": [2.7, 0.7, 0.62] },
      "bounds": [-5, -0.9, 5, 1.2], "solid": { "the crates": [2.4, 0.5, 3.6, 1.4] }, "back": -9 }
  },
  "things": { "postcard": { "about": "A postcard with a picture of the sea." } },
  "gestures": { "salute": { "hand": [0.23, -0.17, 0.55], "elbow": [1, 0.2, -0.3], "curl": 0, "seconds": 1.2 } }
}
```

Names are short, in small letters. Run `world` often: it says what is wrong, and draws a sheet of each design.

A world that is made one design at a time also has `planned`: who and what is still to come, as `{ "kind": "cast" or "sets", "name", "about" }`.
Nothing in it is drawn, and an entry leaves it once a design has its name. Do not make one unless you are asked.

## The look of it

Decide these before any code, and keep to them in every file:

- **One idea** you can say in a sentence, and that nobody else's series has.
- **A palette**: about five colours. The background is calmer and paler than the people in front of it.
- **One kind of shape**: round and soft, or crooked and tall, or neat blocks. Houses, trees and props share it.
- **Silhouettes**: with the colours gone, you can still tell every character from the others, by size, build, head, ears or hat.

Things in the distance need little detail. Spend it where people stand: a floor with something on it, two or three
objects by the path, something behind each mark. Empty ground and bare walls look unfinished.

## Characters: `cast`

`kind` is `person`: a body on two legs, about 1.3 m tall at `size` 1, that can be anyone: a child, a robot, a fox, a
turnip. (`goat` is a ready-made goat, with colours only.) `look` takes everything in the story guide, and:

| | |
| --- | --- |
| `head` 0.75 to 1.3, `wide`, `tall` 0.85 to 1.25 | the size and shape of the head; the face follows |
| `build` 0.75 to 1.6, `limbs` 0.7 to 1.5 | how broad the body, how thick the arms and legs |
| `eyes` 0.75 to 1.15, `nose` 0 to 2.5 | `nose` 0 for none, when you make your own |
| `iris`, `lip`, `blush` | colours. `skin` can be any colour: fur, metal, leaf |
| `lash` | the lines of lashes and of closed, laughing eyes. Dark; make it light if the face round the eyes is dark |
| `wear` | `dress`, `shirt`, or `robe` to the ankles |
| `above` 0 to 0.6 | how far ears or a hat rise over the hair, so that the camera leaves room |

For anything more, write `world/cast/<name>.py`. It adds to the body, or takes parts away:

```python
import math
from clay import ball, clay


def dress(p):
    fur, dark, white = p.skin, clay("fox dark", (0.05, 0.025, 0.02), 0.8), clay("fox white", (0.90, 0.84, 0.74), 0.8)
    p.hide("ears")
    p.ears = []
    for s in (-1, 1):
        e = ball("fox ear", (0.075, 0.035, 0.13), fur, p.head, (s * 0.16, 0.02, 0.27), lambda x, y, z: (x * (1 - 0.75 * max(0, z)), y, z), rot=(0, s * 0.30, 0))
        ball("inner ear", (0.045, 0.02, 0.085), dark, e, (0, -0.026, 0), lambda x, y, z: (x * (1 - 0.75 * max(0, z)), y, z))
        p.ears.append(e)
    ball("nose tip", (0.030, 0.022, 0.022), dark, p.head, (0, -0.262, -0.050))
    p.tail = ball("tail", (0.085, 0.25, 0.085), fur, p.hips, (0, 0.27, -0.02), rot=(0.5, 0, 0))
    ball("tail tip", (0.066, 0.09, 0.066), white, p.tail, (0, 0.18, 0))


def move(p, t, pose):
    p.tail.rotation_euler.z = 0.35 * math.sin(t * 2.4)
```

- Attach everything to one of these, or it stays behind. Faces look along **-y**; `x` is to the side, `z` up.
  - `p.head`: origin in the middle of the head, which is 0.26 across each way. The eyes are at x 0.10 and z 0.01, the
    mouth at z -0.13 on the front (y about -0.24). Keep the front clear between z -0.20 and -0.09, or the mouth is hidden.
  - `p.chest`: origin at the hips, leans with the body. Shoulders at x 0.135, z 0.30; the neck at z 0.35; the chest is about 0.15 deep in x and 0.12 in y.
  - `p.hips`: the same origin, without the lean. For tails, belts and skirts.
  - `p.hand("left")`, `p.foot("right")`: the hand's fingers point along -z.
- `p.hide(...)`: `hair` `ears` `nose` `brows` `clothes` `sleeves` `bangles` `arms` `legs` `shoes` `hands` `neck`. Keep the hands and the eyes.
- `from person import RX, RY, RZ, front`: the size of the head, and `front(x, z)`, how far forward the face is there.
- Materials to share: `p.skin` `p.cloth` `p.trim` `p.hair`.
- `move(p, t, pose)` is optional and runs for every drawing: a tail, an antenna. `t` is in seconds. Set, never add to, what you move.

### A real animal, or anybody real things are the model for

A round head with ears and a nose stuck on looks like a person in a mask. What makes an animal read at once is the **shape of its head**.

1. **Measure a real one before you write code.** `story3d creature find "<animal>"` draws the 3D models that may be used, numbered
   across and down. Choose a true-to-life whole animal, or its nearest relative; a skull only shows how long the jaw is and where the eyes sit. Never one of a
   character from a film, a game or a team, whatever its licence says. Then:
   - `story3d creature look <id> --for cast/<name>` draws it from the front, from its left side, from above and from three-quarters. Turn it until it
     faces you in the first picture and points left in the second: `--turn` degrees, anticlockwise from above, and `--tilt` to lower its nose.
   - Add `--box x0,x1,y0,y1,z0,z1` for the head alone, each from 0 to 1 of the whole: x from left to right in the front picture, y from the nose
     back, z from the ground up. It prints how wide, high and long the head is at each step. The head's width is 1, so multiply by yours.
   - Take the proportions from it: length to height to width, how fast the muzzle narrows, where the eyes, ears and nose sit. Stylize on purpose, in the eyes above
     all, and know what you changed. **The model itself never goes into the world**: do not import it or copy its points.
   - Use no other 3D models. This command only offers those whose licence allows commercial use, and writes the credit in `world/studied.json`. If nothing
     fits, or it cannot be reached, go on with photographs.
2. **Look at photographs too**, for fur, colour and expression: the person's own if there are any, or a few from Wikimedia Commons, saved in `reference/`.
   From the front, the side and three-quarters. Write down what you see: where the head is widest and how it narrows; how long, wide and
   blunt the muzzle is beside the head; the shape of the nose; where the ears sit; where each marking starts, bends and ends. They are only
   to look at: never copy a picture, or a character somebody else made.
3. **Shape the head itself.** Hide the round one, `next(o for o in p.head.children if o.name.startswith("skull")).hide_render = True`, and draw your
   own: a `ball` of `(RX, RY, RZ)` whose `shape` gives it the right width at each height. Round the eyes, x to 0.18 and z from -0.07 to 0.10, its
   front stays at `front(x, z)`, or the eyes and lids no longer fit.
4. **The muzzle is one `mesh`**: rings of points from inside the forehead and cheeks to the tip, each with its own height and width, so that it
   grows out of the face. It ends above the mouth. The nose sits on its end, the right shape and size, with nostrils.
5. **The mouth goes out with the jaw.** Bring the head forward below the muzzle by up to 0.06, and the mouth by the same:
   `for o in (p.mouth, p.teeth, p.tongue, p.lip.o): o.location.y = -0.05`.
6. **Markings are painted, not stuck on**: `o.data.color_attributes.new("coat", "FLOAT_COLOR", "POINT")`, a colour for each point from where it is, and
   a material that reads it with a `ShaderNodeAttribute`. Head and muzzle get the same rule, so a stripe runs on from one to the other.
   Use 150 or more `seg`, or the edges are ragged.

Then put your sheet beside the model's pictures and the photographs. Compare the side views first: that is where a wrong head shows. The big eyes are the style; everything else should be that animal and no other.

## Places: `sets`

Write `world/sets/<name>.py` with `build(time)`, where time is `morning`, `day`, `evening` or `night`, and `live(t)` for what
moves: leaves, smoke, water, a sign. `live` sets positions from `t` alone, and `t` starts somewhere else in every shot.

- x runs left to right, y away from the camera, z up, in metres. **The floor people walk on is flat, at z = 0.** The camera
  looks from y -5 to -9 towards y 0, up to 45 degrees round either side: leave the front open, and make the back wide enough
  (about 20 m either side at a distance of 15) that no edge shows.
- `bounds`: where people can walk, usually 6 to 10 m wide and 2 deep. `marks`: spots in it to stand on. Always `centre`, near
  [0, 0]; `left` and `right` about 1.6 to the sides; outdoors `off-left` and `off-right` beyond the picture, about 4.6 out; and one by each
  thing worth standing at. `places`: what can be looked and pointed at, at its real height. `tops`: where things can be put
  down. `seats`: marks to sit on: the hips go to about 0.22 high and 0.2 behind the mark, so put a low stool or a rock there.
- `solid`: what nobody can walk through, as boxes. The platform measures the place and tells you which are missing.
- `events`: what can happen here at a moment the story chooses, such as `{ "opens": "the moonflower opens" }`. Then write
  `live(t, since)`: `since("opens")` is the seconds since it happened, below 0 before that, and a very large negative number in a shot
  where it never does. `k = smooth(since("opens") / 1.5)` opens it over a second and a half. Never time a story moment with `t`. The
  platform calls `live` before the first picture; `build` need not.
- `light`: leave it out for daylight and a sky. `soft` is even light for a room; add lamps and windows of your own. With `own`,
  your code makes all of it. `sky`: three colours of your own, low, a little higher, overhead; or by time of day.
- Read `time` where it matters: windows glow at night.

## Things and gestures

`world/things/<name>.py` has `make(e, colour)`. Build round the origin, where the hand holds it, facing -y, and give every part
the parent `e`. `colour` is None unless a shot asks for one. `"drink": true` lets people drink from it. Ready-made: `bread` `apple`
`ball` `flower` `book` `letter` `cup` `basket` `stick` `lantern`.

A gesture is where the **right** hand goes, from the hips: x out to the side, y negative to the front, z up. The shoulder is at
[0.135, 0, 0.30] and an arm is 0.36 long. `elbow` is the way the elbow points. `curl` 0 is an open hand, 1 a fist. `point`, `twist` in
degrees, `both` hands, `mood` the face in a picture of it, `seconds` until it ends by itself, and `beat`: `{ "by": [0, 0, 0.05], "every": 0.5 }` to go to and fro.

### Expressions

A character's gestures are also pictures: a pack of cut-outs, for any kind of video. `story3d expressions <name>` draws the 21 that everybody has and
one for each gesture of this world. A gesture's `mood` is the face it is drawn with, one of the platform's moods, and `about` says in a few words
what it means: whoever makes a video chooses by it.

For more than that, `move(p, t, pose)` in the character's own file runs last and can change anything. `p.doing` is the name of the gesture they are in
the middle of, or None, so `if p.doing == "facepalm":` can turn the head (`p.head.rotation_euler`), close the eyes, or shape the fingers. Make marks in the air
in `dress`, such as a light bulb, question marks, drops, stars, an exclamation mark, parented to `p.head`, and show each only with its own gesture: set `hide_render`
of every one of its parts, on and off, each time. They stay within 0.35 of the head to the sides and 0.3 above the hair.

- The picture is seen small. Exaggerate: tilt the whole body, open the eyes wide, bring the hands up beside the face.
- A hand near the face covers neither the mouth nor both eyes, unless that is the joke.
- The two hands and both sides of the face are not mirror images, except when shocked or delighted.
- Two expressions that look alike in the sheet are one too many: make them different or drop one.

## Shapes: `from clay import ...`

Colours in code are linear light, darker than they look on a screen: `(0.05, 0.30, 0.38)` is a clear teal, and `#rrggbb` values do not carry over.

| | |
| --- | --- |
| `clay(name, colour, rough=0.65, bump=0.1, scale=9, emit=0)` | the usual material. One name is one material |
| `glow(name, colour, strength=1)` | lit from inside |
| `blend(name, [(height, colour), ...], "height" or "slope", noise=0, scale=1)` | colours by height or steepness, for land and cliffs |
| `ball(name, r, mat, parent=None, at=(0,0,0), shape=None, seg=28, rings=18, keep=None, rot=(0,0,0))` | `r` is a number or three. `shape(x, y, z)` moves each point of a unit ball: the way to make almost anything. `keep=0.5` is the upper half |
| `box(name, size, at, mat, parent=None, bevel=0.03, rot=(0,0,0))` | a block with soft edges |
| `mesh(name, points, faces, mat, parent=None, smooth=True)` | anything else |
| `Tube(name, mat, rings=14, seg=16, parent=None)` | then `.along(points, radii)`, or `.through(a, bend, c, (r1, r2, r3))`; with `rings` points |
| `empty(name, parent=None, at=(0,0,0))` | to group and turn things |
| `again(thing, at, rot=(0,0,0), scale=1, parent=None)` | a copy that costs almost nothing. Use it for anything there are many of |
| `light("POINT" or "AREA" or "SUN", name, at, aim, colour, power, size)` | a few at most. A lamp is about 10 to 90 |

Ready-made in `village`: `tree(at, scale, colour, seed)`, `house(at, turn, scale, wall, roof)`, `hen(at, turn, colour)`, `mountains()`,
`clouds()`, `birds()`; call `village.live(t)` from your `live` to move them. In `room`: `pot(at, r, mat)`. They look like the hill
village: use them for something far away, not as the face of your world. `bpy` itself is there for the rest. Each
file stands alone: it cannot import another of yours, read files, or use `random` without `random.Random(7)`.

## Looking at the sheets

A character: front, side, back, happy, then close up: laughing from the front, cross and turned aside. A place: from the front, from both sides, at night with its `events` over. Ask:

- Is anything floating, sunk into something, or cutting through the face, the arms or the clothes? From the back too?
- Would somebody name the creature from its head alone, from the front and from the side?
- Is the mouth clear in the close-ups? Do both eyes show, and when they are closed in a laugh?
- Do the people stand out from what is behind them, by day and at night? Does the edge of the world show?
- Beside each other, do the sheets look like one place?

If someone already in a world changes, every episode after this one would show them changed: leave them, unless you are asked.
