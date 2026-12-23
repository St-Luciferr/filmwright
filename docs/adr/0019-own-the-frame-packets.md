# 0019 — Own the frame packet builder

- **Status:** Accepted. Replaces where ADR-0016 gets its packet builder.
- **Date:** 2026-12-23

## Context

ADR-0016 ran the packet builder that shipped in HyperFrames' workflow skills. On
2026-10-21 HyperFrames retired those skills
([#5651](https://github.com/heygen-com/hyperframes/pull/5651)): 21 became 7, and the
builder, the worker contract and 48 motion recipes (377 KB) went with them. This platform
kept working only because one machine had a copy restored by hand under
`~/.claude/skills/general-video`. A new machine had none, and the error it got suggested
`skills update`, which cannot bring it back.

The recipes were already missing. The packets kept from five projects, 66 frames, contain
none, and every one of those frames says `blueprint: compose`. Workers also never saw
`motion.md`, the guide HyperFrames replaced the recipes with.

HyperFrames' evaluation of the change (19 cases, twice, Sonnet 5.5) found tools used
correctly in 79% of runs against 13%, and no clear visual difference: 8 wins, 7 losses, 19
ties. It changed the whole skill pack at once, and its agents could look at their own
frames, which our workers cannot.

## Decision

- The builder and the worker contract live in `packages/engine/frame-packets/`, adapted
  from HyperFrames 0.8.153 under Apache-2.0. A copy in the skills folder is ignored.
- Workers do not get HyperFrames' motion guide, and the storyboard step is not told to use
  it. Both were tested (below). The orchestrator can still open it by itself.
- The recipes are not kept. `blueprint:` is no longer asked for, and is dropped from the
  packet when an older storyboard has it.
- The contract lost its contradictions. It used to forbid exits in one half and require
  them in the other; exits now follow `handoff_out`.
- The bottom 17% is reserved only when the video has captions, and the storyboard step is
  told the text area as well as the workers. Before, only workers knew it, and it applied
  to every video: on a test end card without captions, a line planned for the middle of a
  green band was pushed up against the band's top edge.

## Consequences

- A fresh clone can build frames with no particular skill version installed.
- The contract is ours to maintain, including when HyperFrames changes its lint codes.

## Measured on 2026-12-23

Four frames from two real storyboards, built by the default worker (Sonnet 5.6, `medium`)
three ways; two of the frames built twice. Eighteen builds, all passing check. Opus 5.6
ranked each trio blind from 20 stills, twice with the labels shuffled (12 rankings).

| | No guide | Guide | Guide + matching old recipes |
|---|---|---|---|
| Motion, 1-10 | 7.1 | 6.8 | 6.8 |
| Follows the brief | 7.5 | 7.6 | 7.3 |
| Polish | 7.2 | 6.9 | 7.0 |
| Ranked first / last | 3 / 5 | 2 / 2 | 7 / 5 |

**No version is better.** The guide ranked above no guide 7 times out of 12 but scored
slightly lower on motion and polish. The recipes helped the counting cards and the logo
card, and gave the worst result of the test on another frame. The differences are smaller
than those between two builds of the same version. Four frames is a small sample, and stills
show timing less well than playback.

The likely reason is that these storyboards already state eases, distances and timings, so
workers execute motion rather than choose it. So a second test gave the guide to the
storyboard step instead, where motion is decided.

### The guide at the storyboard step

Two short scripts (10 s vertical, 16 s widescreen), two storyboards each with and without the
guide, by the real storyboard instruction (Opus 5.6, `high`). The guide file was blocked for
the "without" group. Workers got no guide in either group. Eight silent films, 16 blind
pairwise judgements from stills.

| | Without | With |
|---|---|---|
| Motion, 1-10 | 6.8 | 7.6 |
| Rhythm | 6.8 | 6.8 |
| Follows the script | 8.8 | 8.3 |
| Polish | 6.6 | 6.5 |
| Preferred | 6 | 10 |

A modest gain in motion, mostly on the vertical script (preferred 6 of 8, against 4 of 8 on
the widescreen one), and a small loss in following the script. 13 of the 16 margins were
"slight". It adds about $0.18 to a storyboard. The orchestrator tried to open the guide
unprompted in 4 of the 5 sessions not told to, but in none of three earlier real runs. Every
film had hard cuts and no sound, so this says nothing about overlapping transitions or
narration.

**Playback disagreed with the stills.** Watching the vertical films, the person who
commissioned the test found the flag's climb smoother in both films made without the guide.
There it hopped up the ridge in arcs over 0.85-1.0 s, leaning, and its cloth rippled for
half a second. With the guide it was one straight slide of 0.63-0.7 s, which fits the
guide's "one move is one tween" and 0.3-0.6 s moves. That is the film's main action, so the
10 to 6 result is not taken as a win. A future test should judge playback.

## Alternatives considered

**Maintain the recipes ourselves.** 377 KB that upstream dropped, with no evidence yet that
our frames need it.

**Append the guide to the worker contract.** Built and measured, then removed: about 13 KB
per worker for no visible gain.

**Tell the storyboard step to read the guide.** See the second test.
