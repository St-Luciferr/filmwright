# Drawing and moving a character

`puppet.js` moves characters and has no art. `cast.js` draws the ones in this film. Frames load
GSAP, then `assets/rig/puppet.js`, then `assets/rig/cast.js`. Never edit `puppet.js`, and never
redraw a character inside a frame.

## A frame

```js
var tl = gsap.timeline({ paused: true });
Puppet.mount({ canvas: document.getElementById("<prefix>-canvas"), tl: tl, duration: D, draw: function (ctx, t) {
  // Paint everything from t alone: background, character, foreground. No state, Math.random or Date.
  var w = Puppet.walk(t, { from: -150, to: 900, start: 0.2, height: 640 });
  var pose = Puppet.add(w.pose, Puppet.idle(t, 1));
  var joints = Cast.name.draw(ctx, { x: w.x, y: 900, facing: 1, pose: pose, face: { blink: Puppet.blink(t, 1) } });
} });
window.__timelines = window.__timelines || {}; window.__timelines["<frame_id>"] = tl;
```

`x, y` is the ground between the feet, in canvas pixels. `facing` is 1 (right) or -1. `draw` returns
every joint (`handR`, `elbowR`, `headBase`, …) in canvas pixels, to hang props on; `solve` returns
them without drawing. Shadow on the ground, props and the world are yours to draw.

## A pose

Angles are degrees; lengths are shares of the character's height. Leave out what is at rest.

| Field | |
|---|---|
| `turn` | 0 facing us, 1 side on |
| `lean`, `head` | + is forward |
| `hip: [x, y]` | + y crouches; the feet stay down and the knees bend |
| `stretch` | 0.1 taller, -0.1 squashed |
| `y` | lifts the whole body, - is up |
| `armL`, `armR` | `{ swing, elbow }`: 0 hangs, + swings forward. Or `{ to: {x, y}, reach: 0..1 }`: the hand goes to that canvas point, and the body leans if it must |
| `legL`, `legR` | `{ foot: [x, y], pitch }` away from standing |

L is the far side. In front view, out to the side is - for `armL` and + for `armR`. Draw state options:
`armOverHead` (near arm in front of the face), `farArmInFront`. After drawing, `joints.missed` over 0
means a hand falls short of its target by that many pixels: move the character or the target.

## Movements

Each returns a pose; `Puppet.add(…)` puts several together.

- `walk(t, { from, to, start, height, stride: 0.3, pace: 1.9, energy: 1 })` → `{ x, pose, facing, done, end }`. Feet are planted; never slide a character with GSAP.
- `idle(t, seed)`, `jump(t, { at, height: 0.2, air: 0.5 })`, `take(t, { at, size: 1 })` (surprise; change the face at `at + 0.12`).
- `key(t, [[time, value, ease], …])` for numbers, lists or whole poses. Eases: `linear in out inout back hold`.
- `spring(t, [[time, value], …], { bounce: 0.45, speed: 2.2 })` overshoots and settles. For heads, ears, tails, hats, hair.
- `blink(t, seed)` 0..1, `look(from, at, facing)` → `[x, y]` for pupils, `twos(t)` for a hand-drawn 12 a second.
- `speak(t, words)` → `{ open, wide, teeth }`, `stress(t, words)` → small head beats. `words` is `[{ text, start, end }]` in **this frame's** seconds, from the voice's word times.

## Art, in `cast.js`

```js
window.Cast = { name: Puppet.make({ height: 640, build: { head: 0.35, leg: 0.36, torso: 0.26, arm: 0.34 }, art: {
  leg: function (ctx, J, side, state) {},  // canvas space: Puppet.limb(ctx, J["hip"+side], J["knee"+side], J["foot"+side], { w: [36, 32, 28], fill, ink, line: 7, soft: 0.3 })
  arm: function (ctx, J, side, state) {},  // canvas space, shoulder → elbow → hand
  hand: function (ctx, J, side, state) {}, // origin at the wrist, +y along the forearm
  foot: function (ctx, J, side, state) {}, // origin at the ankle, +x to the toes, sole near +19
  body: function (ctx, J, state) {},       // origin at the hips, neck at y = -J.torso
  head: function (ctx, J, state) {},       // origin at the base of the head, top at y = -J.head * J.stretch
  back: function (ctx, J, state) {},       // origin at the neck, drawn first: hair, cape, bag, tail
} }) };
```

- `height` fits the shot; `Puppet.blob(ctx, points)` makes a smooth closed shape. `ctx.scale` around `draw` gives other sizes.
- Read `state.face` for everything the face does: `{ eyes, look, blink, brow, worry, smile, mouth: { open, wide, teeth } }`, so one head serves every expression. Slide the features about 0.12 of the head's width as `J.turn` goes to 1.
- One outline weight, one hard shadow side, and a silhouette that is recognisable in solid black: head shape, hair or hat, one oversized thing. Original: no resemblance to an existing character.
- Loose things (scarf, hair, coat hem) read `state` values the frame springs, so they arrive late and swing past.

## Acting

- Every action is prepared for and followed through: crouch before a jump, look before a reach, settle after a stop.
- Eyes move first, then the head, then the body. Offset the arms from each other.
- Actions are fast, reactions are held. One action at a time.
- Someone speaking also blinks, shifts, looks at whom they talk to, and gestures once or twice a sentence, on the word that matters. Someone listening looks at the speaker and reacts.

## Worlds

- Three or four layers (sky, far, near, foreground) that move at different speeds when the camera does; overscan every layer by 300 px.
- Something in the background lives: smoke, washing, leaves, water, a cat. Quieter and paler than the character.
- The character stands on the ground line, with a shadow, and is lit from the side the world is.
