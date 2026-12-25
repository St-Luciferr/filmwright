# 0024 — Wait out the usage limit, and record who is speaking

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

The SDK reports a used-up Claude limit as ordinary text in a finished turn. A run read that
as work done: it skipped its own last review, rendered, and reported success. Separately,
every line of a run was a `log` event, so the page could not tell the AI's words from a
tool's output, and showed both.

## Decision

- `limit.ts` recognises the limit message and its reset time. The stage waits with the
  clock stopped, `job.waiting` says for what and until when, then the same stage goes on.
  Past eight hours it fails as `limit`, resumable, and is never retried automatically.
- Events have two more kinds: `say`, the AI's words, and `note`, a message from filmwright
  to the person. The Story is built from these; runs from before are read by recognising
  tool output (`apps/studio/lib/story.ts`).

## Consequences

- One long wait holds the worker, so the queue behind it waits too. It would hit the same
  limit.
- The message is matched by its wording. If the wording changes, the run behaves as before.
- Old runs are filtered by pattern, so an odd line can still show up in their story.

## Alternatives considered

Failing at once and leaving the person to continue: simpler, but it needs someone there at
the reset, often at night.
