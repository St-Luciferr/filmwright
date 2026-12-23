# 0018 — Spend run time only on what changed

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

We read the event logs of 12 jobs to see where their time went. Model work was not the
largest part of the slow runs. Repeating things, waiting on things, and investigating
things that were not wrong were.

| Where | Measured |
|---|---|
| Check missed its own deadline and reported it as a composition error | 3 times in 2 jobs; one job spent 37.5 of its 72.8 minutes in check |
| A person's reading time counted against the run's limit | One run stopped at 90 minutes, 31.8 of them waiting at gates |
| A media host that accepted a request and never answered | Stalls of 301 s and 602 s |
| Second visual review re-judged every frame | $3.24 over four runs, to re-check 10 failing frames of 61 |
| Stills captured again at the gate, minutes after the judge captured them | 36–80 s |
| `hyperframes init` re-cloned the skills | 73 s before the first token |
| Render progress written to the job log, twice per update | 69–80% of the log's bytes |

The check failure is the instructive one. The orchestrator was told `index.html` had a
runtime error, and bisected a sound composition for 25 minutes. Re-running that project,
unchanged, on three CLI versions:

| CLI | Result | Time |
|---|---|---|
| 0.8.153 (our pin) | Missed its deadline; layout, motion and contrast never ran | 149 s |
| 0.9.85 | All passes ran; found one real text overflow in frame 02 | 98 s |
| 0.10.64 | The same one overflow | 114 s |

## Decision

- **A missed deadline is not a finding.** `check.ts` recognises it, retries once with
  lighter sampling, and only then tells the agent, naming the likely cause and saying not
  to bisect.
- **The CLI pin moves to 0.10.64.** A 10 s, 300-frame project rendered in 81 s against
  103 s on 0.8.153 and 122 s on 0.9.85 (one run each), with practically the same picture
  (SSIM 0.99). `--workers 6`, `--gpu` and `--experimental-fast-capture` came in at 74–78 s,
  inside the noise for single runs, so none is passed.
- **The run limit counts work.** `clock.ts` pauses while a question is open. The answer
  grace still bounds how long an unwatched run waits.
- **Every media request has a ceiling**, and a stalled search result is skipped for the next.
- **The judge looks at a frame again only if it failed or its picture changed.** The key is
  a hash of the still's bytes and its storyboard block, which is all the judge ever sees.
  Long videos are split into parallel sessions of at most six frames.
- **The gate reuses current stills.** `isStale` now covers assets, shared styles, every
  sub-composition and deletions, because a person signs off on what it says.
- **Sessions load only the platform's own MCP servers.** A signed-in user's claude.ai
  connectors loaded by default. Two review sessions each wrote about 134,000 tokens to
  cache with those descriptions in them, and the orchestrator, which runs with permission
  prompts off, could have called them.
- **Skills are installed when missing, not compared on every run.**
- **Revisions walk a plan too**: the agent makes the changes, the engine checks and renders.
- **Eight frame workers at once**, up from four.

## Consequences

- Old projects render with the new CLI on their next revision. Their own `package.json`
  keeps the version they were made with.
- An installed set of skills no longer updates itself. Run `npx hyperframes skills update`
  on purpose.
- A run can be open for longer than `FILMWRIGHT_TIMEOUT_MINUTES` when a person is slow.
- A revision that used to skip check now has to pass it.
- The judge's budget grows with the video: at least $0.12 a frame, about twice the
  measured cost. The flat $1.50 would have silently skipped the review past ~27 frames.
- Eight workers at once is more likely to meet a rate limit on a small account.

## Alternatives considered

**Have the agent merge footage plates whenever there are several.** It is what fixed the
measured run, but it works around a CLI version. It remains the advice if check still
cannot finish.

**Capture stills while check is running.** It would save about a minute, but most first
checks fail, which throws the stills away, and it puts a second browser next to the pass
that was already missing its deadline.

**Lower the orchestrator's effort to `medium`.** That is where Anthropic suggests starting
with Opus 5.6. We have no paid comparison on the same briefs, so the default stays `high`.
