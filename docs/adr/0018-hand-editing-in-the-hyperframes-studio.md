# 0018 — Hand editing in HyperFrames' own Studio, with a ledger the assembler re-applies

- **Status:** Accepted
- **Date:** 2026-10-21

## Context

The only ways to change a video were agent notes (a revision, or "request changes" at a
gate) and the caption text editor. A clip that starts half a second late, music that is too
loud, an end card a beat too long: each cost an agent turn, minutes and money, for a change
a person could make with one drag.

The pinned CLI already ships a full timeline editor: `hyperframes preview` serves the
HyperFrames Studio, with tracks and layers, move, trim, split, ripple, snap, audio gain,
keyframes and undo. It writes straight into the composition files (a dragged clip becomes
`data-start="9.01"` in `index.html`). Measured on a copy of a real project, it starts in 3–4 s.

Two things make it unsafe to just open it:

- **`index.html` is not a source here.** The workflow's assembler rebuilds it from
  `STORYBOARD.md` and the frame files after every frame change, which every agent revision
  makes. The first revision after a hand edit would quietly undo it.
- **Opening the Studio rewrites every composition file it loads.** It adds `data-hf-id`
  attributes and reformats tags, so after any session every file looks edited.

## Decision

The studio starts the pinned Studio on the project (`--background --no-open`, telemetry
off, a free port from 3320) and only when nothing else writes to it: at the pre-render gate,
or on a settled run with no other run live in the project. Every run closes it before
starting.

On close (`packages/engine/src/editor.ts`):

1. A file whose only change is what opening the Studio does is put back byte for byte.
   Changed files keep the edit, minus the editor's ids.
2. `index.html` is diffed before/after into readable changes and into
   `.hyperframes/manual-edits.json`: the timing attributes the person set, the elements
   they deleted, and the ones they added, each with its neighbour.
3. `scripts/assemble.mjs` re-applies that ledger after every assembly, and logs what it
   could not re-apply.

At the pre-render gate, approving after a hand edit runs the platform check on the edits
first. A failure goes to the agent, told to fix what broke and keep the edits. Requesting
changes sends the notes together with a description of the edits. A revision's prompt
carries every recorded hand edit.

## Consequences

- Small fixes cost nothing and take seconds. On a finished video they need a re-render,
  which the editor tab offers.
- Agent edits and hand edits can coexist: the agent is told what was done by hand, and the
  ledger stops an assembly from reverting it. An agent that deliberately changes a pinned
  value has to update the ledger too. The prompt says so.
- Edits inside a frame's own GSAP script, or a frame file a worker later regenerates, are
  not protected by the ledger, only described to the agent.
- The Studio also shows HeyGen's own agent entry points ("Edit with Framey", "Describe a
  change to the agent"). Those go to HeyGen's desktop app and account, outside this
  platform and its free-only rule (ADR-0013). Changes for this platform's agent go
  through the gate's notes or a revision.
- The Studio's server has no authentication. It answers requests with a foreign `Host`
  header, so a DNS-rebinding page could reach it while it is open. Cross-site writes
  without its precondition header are refused (428). It runs only while someone is
  editing.

## Alternatives considered

**Build a timeline editor into the studio.** Weeks of work to reach a fraction of what
the Studio does. It would also have to understand every composition the agent writes,
which the Studio already does because it is the same runtime.

**Make `index.html` a source and stop re-assembling.** That would mean changing the
upstream workflow skill, and the assembler is what keeps frames, voice and captions in
step after a frame changes.

**Read the person's selection from the Studio** (`preview --selection`) to point the
agent at an element. In 0.8.153 it cannot find a background preview, so it was dropped.
