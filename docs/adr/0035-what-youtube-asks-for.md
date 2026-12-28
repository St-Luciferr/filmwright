# 0035 — What YouTube asks for, besides the video

Status: accepted, 2026-12-28. Extends [ADR-0013](0013-free-only-media-providers.md) and [ADR-0033](0033-expression-packs.md).

## Context

A finished video still needed a title, a description, chapters, tags and a thumbnail before it could go up, and the platform wrote a title and a caption.
A set of public YouTube skills was read for ideas. Its scripts score titles and hooks by counting words: a line of nonsense got 88 of 100, and the opening
of a real video 44. Its chapters are guessed from pauses in a transcript.

## Decision

- **One short session writes all the words**, the same one that wrote the post, when the video goes to YouTube. It sees each scene with its time, what it
  shows and what it says.
- **What has a right answer is not left to it.** It names the scene a chapter starts with, and the platform takes the time from the timeline, joins what is too
  short, and leaves the chapters out when YouTube would not show them. The credits come from the media log, and are the last thing to be cut.
- **A thumbnail is a page drawn here** (`scripts/thumbnail.mjs`): up to four words, two colours, and the video's character or a moment of the video. There are
  three layouts, one for each idea. A change to any of them is drawn again for free, and nothing is stored but the first ideas.
- **No scores.** Three titles and three thumbnails are offered, and the person chooses.

## Consequences

- One font, Montserrat Black, is in the repository under the Open Font License, so that a thumbnail looks the same on every computer. Other scripts use the
  computer's Noto fonts.
- The session cannot see the pictures. It picks a moment from the storyboard's words, and the person can change the second.
- The picture is cropped to its top, which leaves out most captions and a corner logo. Text at the top of a scene still shows.

## Alternatives considered

- Installing the skills: they would work beside the platform, not with what it knows of the video.
- Generating the thumbnail with an image model: it misspells words, and the character would not be the same person.
- Letting the session write the page: a paid call for every change of a word.
