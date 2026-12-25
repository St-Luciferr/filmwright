# 28. Characters that move

Status: accepted, 2026-12-25

## Context

The first character video (a 15-second anime-style short) drew well and hardly moved. Its run had
written a rig of its own, 55 KB of it, for a head and two hands: no walk, no full-body gesture. Every
character video paid for that code again, and none of it was tested.

Of the skills reviewed for ADR-0026, two had character code. The stick-figure rig in
artemnovitckii/claude-animation-skills (MIT) has arms that reach a point and named poses;
cth9191/animate has springs. No code was copied from either, and neither has a walk.

## Decision

- A movement kit, `packages/engine/character/puppet.js`: a jointed body, feet that stay planted,
  reaching (with a lean when the target is too far), a walk, a jump, a surprise, springs, blinking,
  and mouth shapes from the words' letters and times. Everything is a function of time, so frames
  can be drawn in any order.
- It has no art. Each film draws its own characters in one file, `assets/rig/cast.js`, which every
  frame uses. `PUPPET.md`, beside it, is the guide the workers read.
- The look check of a character story opens with a character sheet: full body, mid-stride, reaching,
  four faces. The sheet has to be off the timeline before the video can go on.
- Only `character-story` gets any of this. A film that already has its own rig keeps it.

## Consequences

- Other kinds of video carry no extra context. A character story's workers each read one guide of
  about 6 KB in place of an API file the run used to write.
- The mouth follows spelling, not sound, so odd spellings are slightly off, and languages in other
  alphabets get a plain open and close.
- 2D only. It has nothing to do with the Blender plan (`docs/plans/2026-12-25-blender-episodes.md`).

## Measured

Two sample clips were made with it by hand: a boy lighting a street lamp (13 s) and a girl who
speaks in a village (22 s). A paid run has not used the kit yet.
