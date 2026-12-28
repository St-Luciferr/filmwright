# 0034 — The voice is directed between its plan and its sound

Status: accepted, 2026-12-28. Extends [ADR-0013](0013-free-only-media-providers.md).

## Context

Narration sounded flat. Kokoro has no SSML and one control, speed, and runs had used it to slow whole videos to 0.85. Chatterbox, which clones voices and
has an emotion setting, was measured on a laptop with two cores: 5 to 20 seconds of work for each second of speech against 0.7, up to 7 GB of memory, and no
maintainer since August 2026. In a blind test the listener preferred Kokoro with a wider melody, and Kokoro as it was, to Chatterbox.

## Decision

- **The Kokoro model is cut in two**, between the plan of a line (how long each sound lasts, its pitch, its loudness) and the sound made from it. The plan is
  changed on the way (`scripts/kokoro.py`). With nothing changed, the audio is the same as before.
- **English lines get a melody 1.3 times as wide** by default, and slower voices are brought to the pace of the others. "Natural" turns both off.
- **A line may carry two marks**, `*word*` for a stress and `[0.4]` for a pause. The agent is asked to use them rarely: in the same test, a line with a
  stress in every sentence lost to the plain one.
- **A finished video can change its voice for free.** The ledger has the words of every line, so they are read again with each sentence starting where the old
  one did, in files as long as the old ones. Only the captions are moved. It is a `render` job with `revoice`.

## Consequences

- The two halves are 320 MB in `~/.cache/filmwright/kokoro`, made on the first line.
- `onnx` joins the voice environment. Without it a line is read the old way, with a note that says how to fix it.
- A changed voice keeps the old length, so it cannot make a video quicker. Something timed to one word may be off by a moment.
- Character stories are left out, because their mouths follow the old voice.
- The names of the model's inner parts are fixed in the script. A Kokoro built differently is read the old way.

## Alternatives considered

- Stretching the pitch of the finished sound: it adds artefacts the model does not.
- Running Chatterbox in a smaller number format to make it fast: it slurred words in nearly every take.
- Setting the length of a sentence with speed alone: the model rounds each sound to steps of 25 ms, so small changes did nothing and lines ran over.
