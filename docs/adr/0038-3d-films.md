# 0038 — 3D films are built shot by shot in code

Status: accepted, 2026-12-29. Follows [ADR-0029](0029-3d-stories-from-a-shot-list.md).

## Context

A story is a list of who does what, and the engine draws it. That does not work for a film of a watch movement or a lighthouse: every subject is different, and no list
of options covers them. The best 3D videos made with current models are written directly as Blender code.

## Decision

- A video type of its own, `film-3d`. `film.json` has the shots, lines, timing, labels and cards. **`film/shots/<id>.py` builds each shot**, and
  models used in several shots are in `film/parts/`.
- A kit (`film.py`) does what is easy to get wrong: materials with small flaws, bevelled shapes, real skies, a studio, lens and focus, and moves that start and stop slowly.
- **The code never contains times from the voice.** It asks for a moment by name, `f.cue("opens")`, and `film.json` ties that to a word. New voices move the picture with them.
- Labels follow a point on the model: the drawing says where it is in each frame, and the text is ordinary HTML over the clip, so it stays sharp and can be corrected.
- The script starts with three different ideas, and the guide has a list of what makes a picture look fake, to go down for each still.
- The rest is what stories have: stills to approve, a rough film, then the long drawing.

## Consequences

- Shots run code written by the AI, as designs in story worlds do. Imports and file access are checked, which keeps honest code simple and is not a sandbox.
- Real light takes longer: 24 pictures a second, 20 to 25 seconds each on a laptop, so about ten hours for each finished minute.
- People and animals look wrong this way, so films have none.

## Alternatives considered

- One Blender script for the whole film: any change draws everything again.
- Letting the general video type use more 3D shots: those are 6-second inserts, without a look, sound and approval of the whole.
