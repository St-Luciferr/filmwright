# 0031 — Building a story world without a video

Status: accepted, 2026-12-26. Extends [ADR-0030](0030-story-worlds.md).

## Context

A world could only be designed inside a story, between its script and its voices. Getting one character right took several
rounds with the person, by hand, after the film was finished. Characters are what a series is remembered by, and
every later episode shows them, so they deserve a run of their own, before anything is spent on a script or a film.

## Decision

- A **world job** (`kind: "world"`, `worldbuild.ts`) makes a world, or changes a saved one. It uses the same queue, approval,
  notes, limits and Continue as a video. Its plan is one stage, `world`, and it ends in the library of worlds.
- It always asks. Pictures existing is not the same as somebody liking them, so only an approval finishes it. An answer
  given after the run stopped waiting is acted on by the next session.
- It has **its own model setting**, `FILMWRIGHT_WORLD_MODEL`, Claude Opus unless changed. A cheaper `FILMWRIGHT_MODEL` for videos does not reach it.
- ADR-0030 lets only the video that made a design change it. Here the change is what was asked for, so whatever is different is
  saved, whoever made it. Everything else is left alone, and the build owns what it saved: a video cannot put the old one back.
- The person can attach pictures. `WORLD.md` now says how to work from photographs of a real animal, and to shape the head, the muzzle and
  the markings rather than stick parts on a ball. The sheet of a character has a close-up turned to the side.

## Consequences

- Finished videos keep their own copy, so they do not change. Making one again with the new design is a separate choice.
- `Stage` has a value, `world`, that no video has and that is not in `STAGES`.
- World jobs are left out of the library and of the video statistics, but their cost counts.
