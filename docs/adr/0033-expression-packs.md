# 0033 — A saved character as cut-out expressions, for every type of video

Status: accepted, 2026-12-27. Extends [ADR-0030](0030-story-worlds.md) and [ADR-0031](0031-worlds-without-a-video.md).

## Context

Characters from story worlds could only act in 3D stories. People want the same character in explainers and talking videos, where a presenter reacts
to what is said. Asked for this in words, the AI built a whole world and improvised the pictures, at half size and in frames of its own.

## Decision

- **An expression is a mood, a gesture, or both**, so a pack is drawn from the character as it is, by the platform and with no AI: 21 that everybody has,
  and one for each gesture of the world. A gesture can name its `mood`, and code can read `p.doing` to add marks in the air (`expressions.ts`).
- **All of one pack is a single Blender run**: one long shot of which only some moments are drawn, over nothing. Every picture is cut to the same frame, so
  that swapping two never makes the character jump.
- **Drawing the pack of a saved character is a job** of kind `world` with a `pack`, so it has the queue, the progress and the Stop button. No session is opened.
- **Making only a character** is a world build with `characterOnly`. It has two approvals, the look and then the expressions. A world needs a place, so
  the platform puts in a plain one, marked `plain`, which is never shown.
- **A video gets a copy of the pictures** and a part in its brief that names each one and what it means. The AI chooses. It may not redraw them.

## Consequences

- A pack is kept beside its world, with a mark of what it was drawn from. When the character or any gesture changes, the page says it is old.
- Characters on four legs have no moods or hands, and so no pack.
- The pictures are still: a mouth does not follow the voice. That needs a 3D story.

## Alternatives considered

- Generating the pictures with an image model: the face changes from one to the next, and it costs money each time.
- A switch that adds expressions to a whole world build: the person who wants a presenter would pay for places nobody sees.
