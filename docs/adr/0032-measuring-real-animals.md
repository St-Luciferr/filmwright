# 0032 — Measuring 3D models of real animals, never using them

Status: accepted, 2026-12-26. Extends [ADR-0030](0030-story-worlds.md) and [ADR-0031](0031-worlds-without-a-video.md).

## Context

Characters based on animals went wrong in the head: a photograph does not say how long a muzzle is or how fast it narrows. Free 3D models
do. Using one as the character would not work: it has its own skeleton, usually no mouth that moves, another style, and anybody else can have it too.

## Decision

- `story3d creature find` and `creature look` (`creature.ts`, `story3d/creature.py`) find a model, draw it on a grid from four sides, and print its
  width, height and length step by step, for the whole and for the head alone. The design guide has the AI do this before it writes code for an animal.
- **A model is a reference only.** It stays in the project's `reference/` folder. A design's code cannot read files, so it cannot load one.
- **Licences are checked in code, not left to the AI**: CC0 and CC BY only, read from the model's page when it is fetched. NonCommercial and NoDerivatives are
  out, and so is ShareAlike, whose terms could reach what is made from it. The credit is kept in `world/studied.json` and shown on the Story worlds page.
- The search is Sketchfab's public one. The files come from [Objaverse](https://huggingface.co/datasets/allenai/objaverse), a public copy of many of those models. Neither needs an account.
  Only the animal's name is sent.

## Consequences

- The first use downloads a 20 MB index to the media cache. Models are up to 80 MB.
- Some animals have only skulls or toys. The AI chooses by looking, uses a near relative, or goes on with photographs. It is never a reason to stop.
- A licence is only as true as the person who published it. The guide rules out characters from films, games and teams, which are often uploaded by somebody
  who does not own them.
