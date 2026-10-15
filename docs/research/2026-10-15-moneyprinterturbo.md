# MoneyPrinterTurbo — what to borrow

*15 October 2026. Source: [harry0703/MoneyPrinterTurbo](https://github.com/harry0703/MoneyPrinterTurbo) at `4b7b965`, MIT.*

## What it is

A topic-to-short-video pipeline: one LLM call writes the script, another
returns 1–3-word English search terms, stock clips are fetched from Pexels,
Pixabay or Coverr, Edge TTS reads the script, subtitles come from Edge's word
boundaries (or faster-whisper), and MoviePy cuts clips to ~5 s and stitches
them under the voice. Visuals are stock footage plus caption text.

## Against our rules and our quality bar

- **Footage sources need keys.** Pexels, Pixabay and Coverr all require
  registration, so none passes ADR-0013. Its bundled music is ripped from
  YouTube ("if there are copyright issues, please delete"); its bundled fonts
  include proprietary ones.
- **Low ceiling.** Clips are matched by keyword with no check that they fit
  the line; cuts ignore sentences; there is no layout, type or motion design.
  We author every frame and gate it with `check` and the visual judge, so its
  composition approach is a step down, not an upgrade.

## Adopted

| Idea | Where it went |
|---|---|
| Subtitle words corrected against the known script | `scripts/lib/align-words.mjs`: the transcript gives timings, the approved text gives the words. Span alignment in spoken form, so "M E C E B L" → "MECEE-BL", "thirty five thousand" → "35,000", "nepser dot com" → "nepsor.com". `voice --frame N [--caption …]` writes the result into `audio_meta.json`, replacing the hand-patching the 15 Oct run did. |
| Edge TTS (free, no key, word boundaries) | Opt-in `voice --provider edge` (`setup --with-edge`). Worth it for Nepali and Hindi, which Kokoro cannot voice. Unofficial endpoint: `edge-tts` 7.2.0 already gets a 403; 7.3.1 works. Kokoro stays the default. |

## Not adopted

- **Batch variants** (`video_count`): cheap there because a variant is a
  reshuffle of random b-roll. Our frames are authored to a script, so a
  reorder breaks the narrative; a real variant (a new hook) is a revision,
  which the studio already does.
- **A "quick mode"** of stock footage plus captions: a different, lower-quality
  product that would also need keyed footage sources.
- **Search-term derivation and clip round-robin**: our footage path
  (Wikimedia, NASA/Prelinger) is a fallback for animated frames, not the spine
  of the video, so there is little to gain.
