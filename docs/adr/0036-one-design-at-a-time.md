# 0036 — Building a world one character or place at a time

Status: accepted, 2026-12-29. Extends [ADR-0031](0031-worlds-without-a-video.md).

## Context

A world build designed every character and place in one go and asked for one approval. With five characters and six places, the person had to judge
eleven designs together, each got a fraction of the attention, and a note on one meant waiting for all of them. People want to get one right, then begin the next.

## Decision

- A world build can carry **`add`**: `character` or `place`. It makes exactly one, in a new world or a saved one. The platform checks this: none, or a second
  one, goes back to the session, and so does a world that lost somebody.
- **Each is a job of its own**, saved when it is approved. So every design has its own pictures, notes, limit and Continue, and the next can wait a week.
- **What the request describes besides is kept**, as `planned` in `world.json`: kind, name, and everything that was said about it. The person does not paste a
  long concept again. An entry leaves the list when a design has its name, or when the person removes it.
- The first one is made in the plain studio of [ADR-0033](0033-expression-packs.md). **A world may have no characters** while it is being built: a place is then drawn with a
  plain stand-in, for its size. A story still needs somebody in it.
- It is the usual choice for a new world. Everything at once stays, for a world where that is good enough.

## Consequences

- Each session reads the guide and the designs that are there again, so a whole world costs somewhat more this way than in one go.
- A gesture made for one character can be used by all, so the expression pictures of the others are then marked as out of date.

## Alternatives considered

- One long job that pauses after each design: a week of open questions in one session, and one failure or spending limit stops all of it.
- Asking the person for the list first: one more step before the first picture, for something the text already says.
