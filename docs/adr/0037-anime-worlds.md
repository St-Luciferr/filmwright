# 0037 — Anime is a style of a story world

Status: accepted, 2026-12-29. Extends [ADR-0029](0029-3d-stories-from-a-shot-list.md) and [ADR-0030](0030-story-worlds.md).

## Context

3D stories have one look: soft, round clay figures. People also want anime. The shot list, voices, lip movement, walking, camera and approvals are the same for
both; the figure, the colours and the light are not.

## Decision

- **`style` in `world.json`**: `anime`, or nothing for clay. A world has one style for good, because a design made for one body does not fit the other.
- **Another video type**, `anime-story`, for people to choose. It uses the same stages and code as `story-3d`; the engine refuses a world of the other style.
- **The figure is new** (`figure.py`): about six and a half heads tall, with a face, hair and clothes of its own, driven by the same pose numbers as the clay one.
  So every gesture, mood and walk works in both.
- **The picture is drawn, not lit** (`anime.py`): two flat tones for each colour, thin ink lines, painted skies, and effects laid over it, such as petals and speed lines.
- **Characters are original.** The guides forbid ones from existing shows.

## Consequences

- The clay look is unchanged, pixel for pixel, and so are the pictures already drawn.
- Characters move in 3D, 12 drawings a second. It looks like a modern 3D anime, not like one drawn by hand.
- Two figures to look after when the pose numbers change.

## Alternatives considered

- A filter over the clay look: the same round dolls with outlines. The body is what makes it anime.
- Pictures or video from an AI service: a face that differs from shot to shot, and a cost for every second.
