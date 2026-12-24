# 0021 — Brand kits as job snapshots, and asking a person about length

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The job history (82 runs) showed the same money being spent more than once:

- Nearly every video was for one brand. The same facts were typed into each prompt,
  and one pronunciation ("MECEE") was corrected by a paid revision three times.
- Many were episodes of a series. Continuity was asked for in prose, once by pasting
  the previous job's URL, which the agent cannot open.
- One project failed the length check on run after run ("30.5s against a 9s brief")
  while the person answered "keep the full episode". The brief still said 9s, so
  their answer could not win.
- `job.json` was read, changed and written by two processes with no lock, so a cancel
  or a note could be lost under a stage update.

## Decision

- **A kit is a file** (`data/kits/<id>.json`): rules, pronunciations, default settings.
  A job takes a **copy** when it is queued, so editing a kit never changes a video
  already made or half made. Requests send only `kitId` and `followsId`; the server
  resolves them, so a request cannot supply a kit body or a project path.
- **Pronunciation is applied by the media script**, not requested in a prompt. The
  project gets `pronunciations.json`, and every voice line passes through it. Captions
  keep the written form.
- **A follow-up points at the previous project's real files.** They are read, never
  changed.
- **Length is the person's to decide.** The storyboard's total is checked before any
  frame is paid for. In an interactive run, a second miss asks the person. Their answer
  changes the job's length and `BRIEF.md`, so every later check agrees with it.
  Unattended runs still fail after the usual attempts.
- **`updateJob` holds a lock** per job, in process and across processes. A lock whose
  owner is dead is taken over.

## Consequences

- A correction can become a rule: a revision note has a button that adds it to the kit.
- Improving a kit does nothing for videos already queued. That is deliberate.
- The lock is a file on a local disk. It would not hold on a network filesystem.

## Alternatives considered

**Reference the kit by id at run time.** Smaller jobs, but a resumed run could change
its rules half way.

**Widen the length tolerance.** It would have hidden this case and let genuinely wrong
cuts through. Of 39 past storyboards only three were outside it, all truly off.

**Move jobs to SQLite.** It would solve the locking, and lose jobs that can be read and
repaired by hand ([ADR-0004](0004-file-based-job-store.md)).
