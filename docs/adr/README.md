# Architecture Decision Records

An ADR records **one decision**, the forces that shaped it, and what it cost.
They are written when a choice was not obvious — when a reasonable engineer
would have picked differently, or when we tried the other thing first and it
failed.

They are immutable. When a decision changes, add a new ADR that supersedes the
old one and update the status line; do not rewrite history.

## Index

| # | Decision | Status |
|---|---|---|
| [0001](0001-claude-agent-sdk-with-user-skills.md) | Generate via the Claude Agent SDK loading the user's real skills | Accepted |
| [0002](0002-pre-written-brief.md) | Write `BRIEF.md` before the session starts | Accepted |
| [0003](0003-filesystem-derived-progress.md) | Derive pipeline progress from artifacts on disk | Accepted |
| [0004](0004-file-based-job-store.md) | Store jobs as files, not in a database | Accepted |
| [0005](0005-bypass-permissions.md) | Run the authoring session with permissions bypassed | Accepted |
| [0006](0006-renderer-behind-an-interface.md) | Render locally, behind a driver interface | Accepted |
| [0007](0007-resume-instead-of-restart.md) | Resume a failed run instead of restarting it | Accepted |
| [0008](0008-mcp-tools-for-human-input.md) | Ask for human input through MCP tools, not the permission hook | Accepted |
| [0009](0009-park-on-unanswered-question.md) | Park a run that nobody answers | Accepted |
| [0010](0010-streaming-input-for-steering.md) | Use streaming input so notes can reach a live run | Accepted |
| [0011](0011-storyboard-from-real-stills.md) | Build the storyboard from real snapshots, sampled late in each clip | Accepted |
| [0012](0012-revision-as-a-fresh-session.md) | Run a revision as a fresh session against the same project | Accepted |
| [0013](0013-free-only-media-providers.md) | Source all media from free providers, chosen per job | Accepted |
| [0014](0014-tailwind-and-component-primitives.md) | Rebuild the studio on Tailwind and a shared primitive layer | Accepted |
| [0015](0015-engine-driven-stage-machine.md) | The engine drives the stages, not the prompt | Accepted |
| [0016](0016-engine-defined-frame-workers.md) | Frame workers are defined by the engine, with their own model | Accepted |
| [0017](0017-check-findings-as-evidence.md) | Check findings are structured evidence, not log tails | Accepted |
| [0018](0018-spend-time-only-on-what-changed.md) | Spend run time only on what changed | Accepted |
| [0019](0019-own-the-frame-packets.md) | Own the frame packet builder | Accepted |
| [0020](0020-hand-editing-in-the-hyperframes-studio.md) | Hand editing in HyperFrames' own Studio, with a ledger the assembler re-applies | Accepted |
| [0021](0021-brand-kits-and-asking-about-length.md) | Brand kits as job snapshots, and asking a person about length | Accepted |
| [0022](0022-product-demos-and-3d-shots.md) | Product demos from step files, and bounded 3D shots | Accepted |
| [0023](0023-local-or-hosted.md) | One setting for local or hosted, read in one place | Accepted |
| [0024](0024-wait-out-the-usage-limit.md) | Wait out the usage limit, and record who is speaking | Accepted |
| [0025](0025-a-music-library-and-free-sound-changes.md) | A music library, and sound changes without a model | Accepted |
| [0026](0026-video-skills-only-and-captions-clear-of-the-apps.md) | Show runs only the video skills; keep phone captions clear of the apps | Accepted |
| [0027](0027-one-loudness-and-a-look-check.md) | Give every video one loudness; show two frames before building the rest | Accepted |
| [0028](0028-characters-that-move.md) | A movement kit and a character sheet for character stories | Accepted |
| [0029](0029-3d-stories-from-a-shot-list.md) | 3D stories: the AI writes a shot list, the engine draws it | Accepted |
| [0030](0030-story-worlds.md) | Story worlds: the AI designs how things look, the platform moves them | Accepted |
| [0031](0031-worlds-without-a-video.md) | Building a story world without a video, on a model of its own | Accepted |
| [0032](0032-measuring-real-animals.md) | Measuring 3D models of real animals, never using them | Accepted |
| [0033](0033-expression-packs.md) | A saved character as cut-out expressions, for every type of video | Accepted |
| [0034](0034-directing-the-voice.md) | The voice is directed between its plan and its sound | Accepted |
| [0035](0035-what-youtube-asks-for.md) | What YouTube asks for, besides the video | Accepted |
| [0036](0036-one-design-at-a-time.md) | Building a world one character or place at a time | Accepted |
| [0037](0037-anime-worlds.md) | Anime is a style of a story world | Accepted |
| [0038](0038-3d-films.md) | 3D films are built shot by shot in code | Accepted |
| [0039](0039-series-memory.md) | A story world remembers what happened | Accepted |

## Template

```markdown
# NNNN — Title

- **Status:** Proposed | Accepted | Superseded by ADR-NNNN
- **Date:** YYYY-MM-DD

## Context
What forced a decision. Include what we measured or observed.

## Decision
What we chose, stated plainly.

## Consequences
What this makes easy, what it makes hard, and what we gave up.

## Alternatives considered
What else was on the table and why it lost.
```
