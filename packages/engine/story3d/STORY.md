# 3D stories: the shot list

You write `episode.json`. The platform draws it. This page is everything that can be on
screen; anything else is refused, with the reason. Run `check` often and look at `stills`.

```json
{
  "title": "The Letter",
  "shots": [
    {
      "id": "shot-01",
      "title": "A letter from the city",
      "scene": "Maya hurries up to her grandfather with a letter and he takes it.",
      "set": "village", "time": "evening",
      "stage": {
        "maya": { "at": "far-left", "mood": "happy" },
        "baje": { "at": "centre", "face": "maya" }
      },
      "things": { "letter": { "kind": "letter", "with": "maya" } },
      "camera": { "frame": "full", "on": ["maya", "baje"] },
      "lines": [{ "id": "01", "who": "maya", "at": "maya:arrives" }],
      "acting": [
        { "who": "maya", "at": 0, "walk": { "beside": "baje", "side": "left" }, "face": "baje", "look": "baje" },
        { "who": "baje", "at": 0.8, "look": "maya", "do": "wave" },
        { "who": "maya", "at": "01:end+0.5", "give": { "thing": "letter", "to": "baje" } },
        { "who": "baje", "at": "01:city", "mood": "surprised" }
      ],
      "sounds": [{ "file": "assets/sfx/paper.wav", "at": "01:end+0.5", "volume": 0.4 }]
    }
  ]
}
```

## Times

Seconds from the start of **that shot**, or tied to something: `"01"` (line 01 starts),
`"01:city"` (that word is said), `"01:end"`, `"maya:arrives"` (her last walk ends), each with
`+0.3` or `-0.3`. Tie acting to words wherever you can: it then stays right.

Lines follow each other with a short pause unless you give `at`. Leave `seconds` out and the
shot ends just after the last thing in it. Give `seconds` to hold on a silent moment.

## Cast

The story is set in a world, `world/world.json`: its cast, places, things and gestures. Use the names in it. Someone in
the world's cast needs nothing in `episode.json`. Add `"cast": { "maya": { "look": { "hat": "straw" } } }` for different clothes in
this episode only, or a new name with its `kind` and `look` for a passer-by.

`kind` is `person` or `goat`. A character looks the same in every shot.

Person `look` (all optional): `size` (child 0.85 to 1, adult 1.2 to 1.35), `skin` (`light`, `tan`, `brown`,
`dark`), `hair` (`black`, `brown`, `grey`, `white`, `red`, `ginger`), `style` (`short`, `plait`, `bun`, `long`, `bald`),
`wear` (`dress`, `shirt`, `robe`), `cloth`, `trim`, `legs`, `shoes`, `hat` (`topi`, `straw`, `scarf`), and true or
false for `flower`, `earrings`, `glasses`, `beard`, `moustache`. Any colour can be `"#rrggbb"`.
Goat `look`: `size` (0.6 to 1.2), `coat`, `patch`, `collar`, `horns` (false for none).

Make them easy to tell apart in silhouette: different sizes, hair and hats, and clothes in different colours.

## Places

x runs left to right, y away from the camera, in metres. A child is about 1.3 tall.

Each place is an entry in `sets` in `world/world.json`: its `marks` to stand on, its `places` to look or point at, its `tops` to put
things on, and its `seats`, the marks for `"do": "sit"`. All of them also have `left`, `right` and `ground` to look at.
`time` is `morning`, `day`, `evening` or `night`. `at` is a mark, a spot `[x, y]`, or `{ "beside": "baje", "side": "left" }`, which is
the right distance for giving, petting and feeding. Start a walk at `off-left` or `off-right` to come into the picture.

In a vertical video, people who talk stand `beside` each other, or have a shot each: from `left` to `right` is so wide there that both are tiny.

`stage` lists everybody in the shot, where they are when it starts, and how: `at`, `face`, `mood`, `look`, `do`.
`face` turns the body: `camera`, `left`, `right`, `away`, a name, a place, or degrees. `look` turns the eyes and
head: `camera`, `ahead`, a name, a place, or `[x, y, z]`.

A shot can also show a place with nobody in it: leave `stage` empty (`{}`) and point the camera at one of the set's
`places`: `"camera": { "on": ["tower"], "frame": "medium" }`. `events` still happen in it, and a line is then heard from
outside the picture. Something near may stand in the way of something far: look at the still, and change `angle`.

## Acting

Each entry is `who`, `at`, and one or more of:

| | |
| --- | --- |
| `walk` | a place as above. `pace`: `slow`, `normal`, `run`. With `face`, how they end up |
| `mood` | `calm` `happy` `laughing` `proud` `surprised` `cross` `sad` `worried` `curious` `tired` `asleep` |
| `do` | `wave` `show` `heart` `chin` `open` `hips` `up` `namaste` `clap` `shrug` `read` `lap` `rest` `nod` `shake` `bow` `jump` `sit` `stand` `drink` |
| `look`, `face` | as in `stage` |
| `point` | at a name or place. `hold` for how long, in seconds |
| `reach` | a hand to a name or place |
| `pet` | a goat |
| `pick`, `put` | a thing: `"pick": "ball"`, `"put": { "thing": "ball", "at": [1.2, -0.2, 0.1] }` |
| `give` | `{ "thing": "letter", "to": "baje" }`, both standing beside each other |
| `eat` | a thing they hold; a goat eats from the hand of a person beside it, or off the ground in front of it |

`do` also takes the world's own `gestures`. `hand` picks `left` or `right`. A goat can `do`: `bleat` `chew` `still` `wag` `listen` `look_up` `sniff` `graze` `sulk`
`lie` `sleep`, and it has moods. It can have lines too, if the story wants a talking goat.

`things` in a shot: `kind` is `bread` `apple` `ball` `flower` `book` `letter` `cup` `basket` `stick` `lantern`, or one of the world's own; either `with` a
person (and `hand`) or `at` one of the `tops`, or `[x, y, height]`. Things do not
carry over: in the next shot, say again who holds what.

`events` in a shot are what happens in the place itself, if the world has any for it: `"events": [{ "what": "opens", "at": "09:end+0.4" }]`. A later
shot where it is already over says `"at": -60`; a shot that leaves it out shows it not yet begun.

## Camera

`frame`: `wide` (the place), `full` (head to foot), `medium` (waist up), `close` (the face). `on`: who it frames, at the
end of any walk; leave others out and they may be cut off. `move`: `still`, `push`, `pull`, `drift`, `follow` (someone
walking). `angle`: up to 45 degrees round, plus or minus. `height`: `eye`, `low`, `high`.

## Making it a film, not a play

- Open on who and where, then get closer as it matters more. A line that changes something gets a `close`.
- Cut between speakers. Two people talking in one `full` shot for ten seconds is dull; so is the same framing twice in a row.
- People stay on their side: whoever is on the left stays on the left in the next shot, and looks right.
- The listener acts too: a look, a nod, a change of mood on the word that causes it.
- Eyes move first, then the head, then the hand. Give a `look` 0.2 to 0.3 seconds before the `point` or `walk`.
- One clear action at a time. Leave half a second of stillness after a joke or a surprise.
- When someone must pass another, walk at `y` -0.55, in front. `check` refuses people walking through each other.
- Keep it to 4 on stage, and shots under 10 seconds: each finished second takes about two minutes to draw.
