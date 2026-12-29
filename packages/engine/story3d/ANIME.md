# Anime: what is different

An anime story is made like any other 3D story: `STORY.md` for the shot list and `WORLD.md` for the designs. This page is what
is different. `world/world.json` says `"style": "anime"` at the top, beside `name`; everything in it is then drawn with flat colours in two
tones, ink lines and painted skies. You choose the colours and shapes as always. The light and the lines are made for you.

## Characters

Everybody is original. Never design, name or describe one after a character from a show, a film, a manga or a game, and never in the
style of a named studio or artist: people recognise it, and the video cannot be used.

A `person` is a tall figure with long legs, a small chin and large eyes, about 1.3 m at `size` 1. `look` takes:

| | |
| --- | --- |
| `size`, `age` | child 0.78 to 0.88, teen 0.95 to 1.12, adult 1.15 to 1.3. `age` is `child`, `teen` or `adult`; left out, it follows the size |
| `style` | hair: `short` `messy` `spiky` `bob` `long` `ponytail` `twintails` `bun` `braid` `slick` `bald`. `part` -1 to 1 moves the parting |
| `gaze` | the shape of the eyes: `round` (young, open), `gentle` (kind, tired), `sharp` (proud, dangerous) |
| `top` | `tee` `shirt` `hoodie` `jacket` `coat` `robe` `dress` `vest`. `jacket`, `coat`, `robe` and `vest` are open over a shirt; the shirt under a `vest` has long sleeves |
| `bottom` | `trousers` `shorts` `skirt` `long skirt`. A `dress` and a `robe` have none |
| `skin` `hair` `iris` `cloth` `under` `trim` `legs` `socks` `shoes` | colours. `cloth` is the top, `under` the shirt under it, `legs` the trousers or skirt |
| `sock` 0 to 0.9 | how far up the leg the socks go, with shorts or a skirt |
| `tie` | a colour, for a tie or ribbon at the collar of `shirt`, `jacket`, `vest` |
| `scarf` `headband` `glasses` `earrings` `flower` `beard` `moustache` | true to wear one |
| `head` `wide` `tall` `build` `limbs` `eyes` `lip` `blush` `lash` `above` | as in the world guide |

`"small": true` gives the short, round body instead, with the world guide's options: for an animal, a robot, a mascot.
Its head, code and proportions are the ones that guide describes.

What makes an anime character is remembered in one glance:

- **Hair first.** Its shape and colour tell people apart from behind and far away. No two main characters have the same `style`, and the colours are
  far apart: dark blue, rust, silver, warm black. Natural colours for people in the background.
- **One accent.** A calm outfit in two colours, and one small thing that is brighter: a scarf, a tie, an earring, the irises.
- **Eyes say who they are.** `gaze` and `iris` differ for each. Someone who hides something has `sharp` or `gentle` eyes, not `round` ones.
- Skin and clothes keep away from the darkest tenth: a black coat is `#1f2a38`, or no line shows on it.

`world/cast/<name>.py` with `dress(p)` adds what is theirs alone: a badge, a bag, a sword at the hip, ears. As in the world guide, and:

- `p.head` is smaller here: 0.12 up and down from its middle, 0.09 to each side. The front of the face is at `from figure import face`: `face(x, z)`, a
  negative y. The eyes are at x 0.041, z -0.022; the mouth at z -0.085. `p.shell(a, z, out)` is a point over the hair: `a` degrees from the front, 0.022 out.
- `p.chest` starts at the hips: shoulders at `p.shoulder`, the neck 0.35 up. `p.hips`, `p.hand("left")` and `p.foot("right")` as always.
- `p.paint("name", (r, g, b), kind)` makes a material that belongs to them. `kind` is `cel`, `metal`, `hair`, or `flat`, which takes no light.
- `p.hide(...)` takes the same names. `clothes` hides the top and the skirt, for your own.

## Places

The same `build(time)`. A painted background is large shapes and little noise:

- **Think of the sky as half the picture**: towers of cloud, power lines, a ridge, a train bridge. Put something tall at the back and something close by at
  the edge of the frame.
- Colours a little cleaner and lighter than life, with shadows that go to blue or violet by themselves. No textures: `bump` and `rough` hardly show.
- What is far away fades into the sky by itself. Real places work best: a classroom at five, a level crossing, a convenience store at night, a shrine
  in the rain, a rooftop.
- `glow` for windows, signs and lanterns. Lamps of your own only indoors, and only one or two: every lamp cuts the shadows up.

## In the shot list

`effects` lie over a shot. Each has `what`, and if needed `at` (a time, as everywhere), `hold` in seconds and `much` (0.2 to 3):

| | |
| --- | --- |
| `petals` `leaves` `snow` `rain` `embers` `sparkles` | fall through the whole shot. They are the weather and the mood of a scene, so all shots of that scene have them |
| `lines` | rays towards the middle: a shock, a decision |
| `speed` | streaks across, behind somebody who runs |
| `flash` `shake` `dark` | a blow or a thought. `dark` dims all but the middle |

`card` is words over the picture: `"card": { "text": "The Last Train", "small": "Episode 2", "at": 0.6, "hold": 3 }`. One on a wide shot near the start is the
title. Another may say `Three days later`.

```json
{ "id": "shot-04", "title": "She sees the letter", "scene": "Mio finds the letter on the bench and freezes.", "set": "platform", "time": "evening",
  "stage": { "mio": { "at": "centre", "face": "left", "mood": "calm" } },
  "camera": { "frame": "close", "on": ["mio"], "move": "push" },
  "acting": [{ "who": "mio", "at": 0.8, "look": "bench" }, { "who": "mio", "at": 1.4, "mood": "surprised" }],
  "effects": [{ "what": "petals" }, { "what": "lines", "at": 1.4, "hold": 0.6 }] }
```

## Directing it

- **Hold still.** Anime is made of held pictures: somebody stands, their hair moves, and one thing happens. Stillness before a line gives it weight.
- **Cut on size, not on angle.** Wide, then very close. A hand, an empty platform, the sky: one shot without anybody in every scene lets it breathe
  (`"stage": {}` with the camera `on` a place).
- **`low` for strength, `high` for being alone**, and `angle` 25 to 40 for two people who do not agree.
- **Let the light tell it.** Move the story to evening when it turns, to night when it is lost. `time` is the cheapest drama there is.
- `lines`, `flash` and `shake` once or twice in an episode. Used all the time they mean nothing.
- An episode opens on a question or a moment in the middle of things, then the title card. It ends on a face, a decision, or something the next episode
  has to answer.
- Keep looks steady: the same clothes until the story gives a reason. A change that lasts goes in `memory.json`, under `looks`.
