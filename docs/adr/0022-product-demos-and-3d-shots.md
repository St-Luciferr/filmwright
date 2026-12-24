# 0022 — Product demos from step files, and bounded 3D shots

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Runs could capture stills of a site but not film it in use, so product screens were
redrawn by hand in HTML. And nothing could make a real 3D shot.

## Decision

**A demo is a list of steps, not a script.** The agent writes `demo/<name>.json` (tap,
type, scroll, wait for) and `scripts/demo.mjs` performs it with Playwright. Data can be
checked, bounded and replayed: the same file films the same demo after the site changes.

- Frames come from Chrome's screencast at a real scale factor of 3, giving 1080x1920 from a
  360 px phone layout at 30-60 fps. Playwright's own recorder is low bitrate, and an
  emulated scale factor yields a 360 px picture.
- Waiting is cut from the timeline, and each step's time and position is written beside the
  clip, so narration and zooms can be aimed at it.
- Text to hide is blurred from inside the page as it is added. Blurring after the page had
  loaded left an email address readable for several frames.

**Blender renders what a scene script builds, with settings the script cannot change.**
EEVEE on the graphics card, 16 samples, full size, every frame. Where that fails or is too
slow, Cycles on the CPU at two thirds size and every second frame, shown twice. A frame is
timed first and a shot over the limit is refused. Colours use the Standard view: Blender's
default turned a white app screen grey.

## Consequences

- A demo that needs a gesture the steps do not have cannot be filmed until it is added.
- On an integrated Intel GPU a phone shot takes about 5 s a frame, so 2 s of video took
  5 minutes. On the CPU fallback motion is 15 fps.

## Alternatives considered

**Let the agent write Playwright code.** More flexible, but nothing could bound or replay it.

**Cycles only, with interpolated frames.** Tried first. The same shot took 13 minutes, and
the made-up frames smeared text while the app on the screen scrolled.
