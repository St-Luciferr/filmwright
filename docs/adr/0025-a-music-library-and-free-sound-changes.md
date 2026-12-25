# 25. A music library, and sound changes without a model

Status: accepted, 2026-12-25

## Context

Openverse was the default for music. Its anonymous daily quota ran out, and runs then fell back
to MusicGen, whose weights are for non-commercial use. A promo could end with music its owner may
not promote with, and replacing it took a paid revision.

## Decision

- The default is Kevin MacLeod's library (incompetech.com): CC BY 4.0, one catalogue file, cached
  for a week and searched on this machine. Openverse stays available, and falls back to it.
- Changing the music replaces the sound file and leaves the composition alone (`music.ts`). The new
  track is cut to the same length and matched to the same loudness, so the fades and ducking still
  fit. The original is kept in `.media/music`, and every change starts from it.
- The result is a render-only job, as with hand edits. The credit ledger is updated with it.

## Consequences

All library music has one composer and needs a credit, which the studio writes. A project whose
music is not one file in `assets/bgm` cannot use this.
