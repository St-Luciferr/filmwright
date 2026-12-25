# 27. One loudness, and a look check

Status: accepted, 2026-12-25

## Context

Both ideas come from reviewing cth9191/animate (ADR-0026); no code was copied.

- 24 finished videos ran from -14.6 to -21.0 LUFS, 13 of them at -18.9 or quieter. YouTube turns loud
  videos down to about -14 and does not turn quiet ones up.
- About 5 of the 18 changes asked for on finished videos were about the look: only text and boxes,
  no characters, pictures that did not fit. The person approved the storyboard as text and first saw
  a picture when every frame had been built.

## Decision

- After a render, the video's sound gets one change of volume to reach -14 LUFS (`loudness.ts`), at
  most 8 dB up, with a limiter for peaks. ffmpeg's `loudnorm` was not used: its one-pass mode
  changes the volume as the video plays, which lifts moments made quiet on purpose. The picture is copied. A failure keeps
  the video as rendered. `keepLoudness` turns it off.
- On a run that asks, the frames stage starts with two frames (`look.ts`). The person sees stills of
  them; notes go into `frame.md` as well as the two frames. Workers for the rest read one
  approved frame.
- Skipped when unattended, under five frames, and for videos made of the person's own footage.

## Consequences

- One more stop on attended runs, and two frames are built before the others start.
- Each remaining worker reads one more frame file.
- Re-rendering or revising an older video changes its loudness.

## Measured

On copies of four quiet videos (-19.4 to -21.0) the result was -14.1 to -14.4, peaks at -1.4 dB or
lower, in 3 to 8 s. The change was the same through each video to within 0.6 dB, and 2.1 dB on the
quietest, where the limiter held peaks. The look check has not been through a paid run.
