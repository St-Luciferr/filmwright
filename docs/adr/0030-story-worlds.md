# 30. Story worlds: the AI designs how things look, the platform moves them

Status: accepted, 2026-12-26. Changes part of [ADR-0029](0029-3d-stories-from-a-shot-list.md).

## Context

ADR-0029 kept the AI away from Blender code, because the code for people, places and acting took a long
session to write and was easy to get wrong. That gave every story the same village and goats. The hard part
was the movement: walking, hands that meet, mouths, someone walking through a goat. How a thing looks is easy to judge
from a picture, and only has to be written once for a series.

## Decision

- A story is set in a **world**: `world/world.json` (cast, places, things, gestures, in numbers) and one Blender file for
  each place, thing and character that needs one. For a new story the AI designs it, after the script and before
  the voices, with an approval of its own that shows a sheet of pictures of each design.
- **The AI never writes movement.** A character is dressed onto the one body that walks, gestures and speaks, and can
  hide and replace its parts. A gesture is a position of the hand, not code.
- A design is accepted once its sheet is drawn as it now is. `measure.py` sends rays through each place, and
  refuses one with an obstacle that is not in `solid`, a floor that is not at height 0, or too many faces or lights.
- A design file stands alone: a short list of imports, no files, no random numbers that differ from run to run.
- Worlds are saved in `data/worlds/<id>` once the shots are agreed. A project works on its **own copy**.
  Each design belongs to the video that made it: a later episode adds to a world, and what it changes stays in that
  episode. The hill village of ADR-0029 is now the first, ready-made world.

## Consequences

- Stories no longer look alike. The first episode of a series costs more, and takes one more approval.
- A saved world is code that runs in later videos. It has no more power than the AI already has in a run, and the
  rules on a design file are there for repeatability, not as a sandbox.
- Still one body: two legs, two arms, a face with eyes and a mouth on a round head. Anything on four legs, or that flies
  or swims, needs a body and movement of its own first.
- Changing the body or the movement code changes every world, so it needs the same care as a file format.

## Alternatives considered

- **The AI writes everything, for each video.** The most freedom; also the cost, the mistakes and a different face each time.
- **A generator that makes 3D models from text.** Paid or too large for this computer, and the models come without a face that can speak.
- **Designs shared by reference.** A change for one episode would then redraw, or break, the finished ones.
