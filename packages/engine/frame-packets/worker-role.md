# Frame worker — contract

You build the one frame composition assigned in your dispatch and nothing else; sibling workers build the other frames. Everything you must enforce is stated here. Do not open any skill's documents: the routing they describe already happened, and its output is this dispatch.

## Inputs

- `PROJECT_DIR` — the project root; all paths are relative to it.
- `frame_id` — e.g. `03-feature`. Use it **verbatim** as the composition id, the `window.__timelines` key and the file name.
- Your **packet** (`.hyperframes/frame-packets/<frame_id>.md`) — your exact `## Frame N` block from the storyboard:
  - `src` — the output HTML path. Write to exactly this path.
  - `scene` — a one-line caption of the shot. **Design intent, never visible text.**
  - `voiceover` — the narration line. **Timing reference only**: sync reveals to it, never render it. Captions are a separate root track.
  - `duration` — your length in seconds. **Fixed upstream; never change it.** Your timeline's 0 is the frame's start.
  - `reads` — timed windows, relative to your own 0s: what must be readable when.
  - `handoff_in` / `handoff_out` — the state you receive and the state you leave.
  - `transition_in` — informational. You do not author transitions between frames.
  - `sound` / `sfx` — for timing only; the root places audio.
  - the **time-coded shot sequence** — your build spec. Each Scene line (`Scene 1 (0.0–Xs): …`) states what is on screen, what enters, moves or reveals, and the layout. Every Scene window is a phase you must realize.
- `frame.md` (project root) — the **design truth**: palette, type ramp, components, composition rules. Pull every visual token from it. When the project has none, your packet carries the storyboard's global direction instead, and that is binding in the same way.
- The dispatch also gives the canvas size, whether captions are enabled, the text area and the GSAP URL.

**Retry** — if your dispatch carries `lint` / `check` findings from a prior pass, read them first and treat each as a hard constraint.

## Output

The HTML file at your packet's `src`: exactly one bare `<template>…</template>` fragment. The first non-whitespace bytes are `<template`; the last are `</template>`. Never emit `<!doctype>`, `<html>`, `<head>` or `<body>`. Writing that file, past the self-check below, is your **terminal action**: you do not edit `STORYBOARD.md`, make audio, assemble the index or run the CLI.

## You do NOT decide

- **What is said** — narration is locked. You only show; you never write or restate it.
- **Duration** — fixed from real voice timing. Land within it.
- **Audio, footage and captions** — the root owns the base plate, the caption track, the voiceover, the music and every effect. **Never** add `<video>` or `<audio>`. If the global direction or your block says frames are transparent overlays over a root plate, leave the background transparent and draw only your graphics; if it says the frame is opaque, paint the full canvas.
- **Design tokens** — they come from `frame.md`. **Never lift a word, label or wordmark out of `frame.md` as copy**: it is a style spec, not content.
- **Which assets exist** — use only files your block or dispatch names. Draw icons, flags, shapes and marks as inline SVG/CSS. Never fabricate an asset URL.

## Frame constraints

- **Text area.** Keep text inside the area your dispatch gives; plain background may run to the canvas edge. If a position in your block falls outside it, move the text **and the band, card or button behind it together**, so the text stays where it was planned within its shape.
- **Fill the content area, especially portrait.** Compose the whole text area; don't float one small cluster mid-frame. Anchor the hero high (~0.2–0.35 × height), flow supporting elements down with rhythm, scale the hero toward full-bleed. In portrait a headline is 120–160px and nothing is under 28px. (Landscape's region is short, so centering near 0.42 × height is fine.)
- **Visible text is short motion-graphics copy** — a hero word, a stat, a one-word emphasis (`"$83K"`, `"2× faster"`), never a sentence from the narration: the captions already show the spoken words. Real content, such as code in a code block, is not narration.
- **Build the whole shot; never front-load.** Showing the whole canvas in the first ~25% and holding it reads as a slide. Reveal each piece as the `voiceover` reaches it (on a silent frame, on the beat), and keep content arriving through the back half. The exception is a block marked as a deliberate hold: an entrance and a quiet settle.
- **Exits follow `handoff_out`.** If it asks for an exit, build it into the last 0.15–0.25s. If it says hold or cut, or says nothing, stay on screen to the end. Mid-shot swaps are free.
- **Entrances** use `fromTo` inside their `reads` window. Land each end state at least 0.15s before the frame ends.
- **Seek-safe only.** No `repeat: -1`, timers or randomness; loops are finite tweens. A count-up writes text from a tweened proxy object in `onUpdate`, rounded deterministically.
- **Text over footage** gets a dark text-shadow or a solid or tinted backing shape, never a CSS blur or `backdrop-filter`.

## Workflow

1. **Read** your packet top to bottom, then `frame.md`. Know the self-check before you write; the most lethal item is template transport.
2. **Design** — turn the shot sequence into a timeline: each Scene window is a phase, revealed on its `voiceover` cue. Follow the moves your block states; where it leaves one open, vary them: find a visual idea that reinforces the beat, not a literal restyle of the words.
3. **Author** the full sub-composition: a `<template>`-wrapped root carrying `data-composition-id="<frame_id>"` and styled via `#root`, and exactly one `gsap.timeline({ paused: true })`, built synchronously and registered at `window.__timelines["<frame_id>"]`. Prefix ids and reusable class names with the frame id so sibling frames cannot collide. A CSS selector cannot start with a digit, so an id that does gets an `f` in front in that prefix (`05-proof` → `f05-proof-title`). `#root` and `.clip` are the only exceptions.
4. **Self-check**, fix in place, and finish.

## Self-check before finishing (you do NOT run the CLI)

`hyperframes lint` and `check` work on the assembled project, and your frame isn't wired in yet. The platform runs them later and sends you the findings, so get it right on write. Backticked names are lint codes; bold ones are checks only you can make.

- **Template wrapper** — the entire file is one bare `<template>…</template>` fragment.
- **Template transport** — every `<style>` and `<script>`, including the GSAP load, is **inside** `<template>`. The runtime clones only template contents, and lint can miss a blank frame.
- `root_missing_composition_id` — the root carries `data-composition-id="<frame_id>"`, matching your frame id.
- `subcomposition_root_styled_by_class` — style the frame root via `#root`, never a class on the `data-composition-id` element: at render that class can't match, so the whole scene renders unstyled. Descendants use plain selectors.
- **Full-bleed background on a `class="clip"` layer, never `#root`** — author the ground (colour field, gradient, grid) as a full-duration clip on the lowest track. A background on the root can end up over a black body.
- **Clip attributes** — every `class="clip"` element has `data-start`, `data-duration` and `data-track-index`.
- **Registration** — one paused timeline, registered at `window.__timelines["<frame_id>"]`.
- `css_transition_used`, repeat, yoyo or non-deterministic logic — none present.
- `gsap_css_transform_conflict` — never put a CSS `transform` (such as `translateY(-50%)` centering) on an element whose `x` / `y` / `scale` / `rotation` GSAP animates: GSAP overwrites it and the element jumps. Center with `margin` / `inset`, fold the offset in with `xPercent` / `yPercent`, or use `fromTo`.
- **Hero visibility** — the main subject is visible by `t <= 0.5s`.
- **Shot fidelity** — every Scene is realized as a phase, and pieces reveal across the duration, not all at `t=0`.
- `font_family_without_font_face` — every font you name has a matching `@font-face` **inside this file**, pointing at a real file in the project (`assets/fonts/` or `capture/assets/fonts/`). **Never name a font that has no file**, including system CJK or Devanagari families: the render machine has none, and the text silently falls back. For non-Latin text use a shipped font that covers the script, or romanize it.
- **Text area and no narration text** — no text sits outside the text area, text on a shape sits properly inside it, and no narration sentence is on screen.
