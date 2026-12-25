# 26. Video skills only, and captions the phone apps do not cover

Status: accepted, 2026-12-25. Replaces `skills: "all"` in ADR-0001 and the caption band of ADR-0019
for phone videos.

## Context

Seven outside skill packs for making video with Claude were reviewed: LottieFiles motion-design,
text-to-lottie, manim_skill, animate, claude-animation-skills, remotion-dev/skills, and HyperFrames,
which this platform already uses. None of the other six was added. What they do is either already in
the HyperFrames skills, or needs a second renderer whose clips the checks, the caption editor and hand
editing cannot use. manim_skill's ManimGL part is licensed for non-commercial use only, and
remotion-dev/skills has no licence, so neither may be copied here.

The review turned up two faults of our own.

- A run was shown every skill on the machine. On the one measured, 53 skills took 9,131 tokens of
  context, and 39 of them (7,231 tokens) had nothing to do with video.
- Captions went below 83% of the height whatever the video was for. On a 1080x1920 video that is
  under the caption, handle and buttons TikTok, Reels and Shorts draw. `captions.md`, which the same
  instruction said to follow, says to end them at y 1248. 28 of 29 finished vertical videos had them
  at y 1600 or lower. `hyperframes check` warned, and warnings do not fail a run.

## Decision

- A run sees the skills whose text mentions HyperFrames, and any named in `FILMWRIGHT_EXTRA_SKILLS`.
- On a 9:16 video for TikTok, Reels or Shorts, captions sit at y 1040-1248 and frame text at
  y 288-1040. Captions an app would cover fail the check.
- This applies to videos requested from now on. Older ones keep their layout when revised.

## Consequences

- Starting context fell from 20,380 to 13,149 tokens, before the prompt.
- Frame text on phone videos has about 750px of height instead of about 1,590. Pictures and
  backgrounds still fill the canvas.
- The numbers are the strictest of the three apps' advertising guides, as HyperFrames encodes them.
  Ordinary posts are covered somewhat less.

## Not done

Typeset equations. Lessons build notation by hand from `<sup>` and positioned text, which is enough
for the videos made so far. If one needs sums, roots or fractions, render them to inline SVG with
MathJax in the engine, so the model never handles the paths.
