# 0039 — A story world remembers what happened

Status: accepted, 2026-12-29. Extends [ADR-0030](0030-story-worlds.md).

## Context

A story world kept how everybody looks and sounds. The next episode knew nothing of what they had been through: a secret was told twice, a broken window was whole
again, and the person had to retell the story in each prompt.

## Decision

- Each episode leaves **`memory.json`**: what happened, where everybody is left, what stays true, what is still open, changes of look that last, and ideas for the
  next one. It is written with the shots, checked by the engine, and saved in the world when a person approves them.
- The next episode gets all of it, with the earlier scripts and last pictures, in `series/`. The script is written from that.
- **What an episode is given is fixed when it starts.** Making an old one again gives it only what came before it.
- **A lasting change of look is not a change of design.** It is applied to the copy of a new episode; the library keeps the original, for the episodes before the change.
- **A person can correct it**: the summary of each episode is on the world's page, can be rewritten, and an episode can be left out of the story.
- A story in the ready-made village now gets a world of its own, named after it, because its memory has to be kept somewhere.

## Consequences

- Episodes made before this have left nothing, so a series that had some starts its memory with the next one.
- Two episodes made at the same time do not know of each other. They are numbered in the order they are approved.
- The memory is as good as what the AI writes about its own episode. That is why a person can read and correct it.

## Alternatives considered

- Giving the next episode every old script: long, and it does not say what still matters. The last script is there too, for how people talk.
- One session that goes on for the whole series: it grows with every episode and is lost with the first failure.
