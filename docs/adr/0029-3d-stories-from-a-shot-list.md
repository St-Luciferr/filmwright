# 29. 3D stories from a shot list

Status: accepted, 2026-12-26. [ADR-0030](0030-story-worlds.md) lets the AI design the characters and places.

## Context

A 22-second village scene was made by hand with Blender. It took one long session to write the
people, the goat, the village and the acting, and that code was the expensive part. Asking a run to
write Blender code for each video would pay for it again every time, and look different every time.
The same scene also showed what goes wrong: a girl walked through a goat, which was only seen by
looking at the frames one after another.

## Decision

- A video type, `story-3d`. The AI writes the script, the voices and one file, `episode.json`: who is
  where, what they say and do, and how it is framed. It writes no HTML and no Blender code.
- `packages/engine/story3d` holds the characters, sets, things and acting, in Python, for Blender.
  `src/episode.ts` turns names, words and moods into numbers and refuses what cannot work, in plain
  words: an unknown gesture, a hand that cannot reach, someone off the set, two bodies in one place.
- The voices are recorded **before** the shot list, because acting is tied to words (`"01:chimney"`).
- Each shot is an ordinary HyperFrames frame holding one clip. The engine writes the storyboard, the
  timeline and the captions. So stills, notes, the caption editor, the Music tab and exports are unchanged.
- Every shot must have a current picture before the shot list is accepted, so the AI has drawn it as it is.
- Shots are drawn twice: small, with every second drawing, for review; then at full quality when the video
  is rendered. A shot is redrawn only when what can be seen in it changes. Unfinished drawings are kept
  as files, so a stopped run goes on.
- Drawing does not count towards the run's time limit. That limit is for an agent that is stuck.
- No look check, frame workers or visual judge for this type.

## Consequences

- Consistent characters, at the price of a small world: people and goats, three places, ten things.
  Each addition is code, written and tested once.
- About two hours of drawing for each finished minute here (integrated graphics, 1920x1080, 12
  drawings a second). It holds up the one queue meanwhile.
- The mouth has the limits of the 2D kit (ADR-0028), whose rules it shares.
- Two bodies are kept apart on the ground, but a hand can still pass through a table.

## Alternatives considered

- **The AI writes Blender code per episode.** Flexible, but slow, dear and untested each time.
- **Bought or downloaded characters.** Better looking, with licences to track and no matching gestures.
- **Encoding straight into the finished video.** Loses captions, music changes and per-shot notes.
