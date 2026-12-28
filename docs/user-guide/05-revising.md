# 5. Changing a finished video

A finished render is not the end. Open a succeeded job and you get a player, a
clickable frame strip, and a feedback panel.

## Pin a note to a moment

Scrub to what you want changed and describe it. The note pins to the playhead
and is resolved to the frame that was on screen — using the composition's real
timing, not a guess.

```
0:08.3  →  frame 03-this-is-iom-mock
```

The frame strip under the player is the fast way to navigate: each segment is a
frame, clicking it seeks to that frame's start. Pinned notes show as markers.

Untick **Pin to** for a note about the whole video.

## Apply the changes

Adding notes only records feedback. Nothing runs until you press:

```
[ Apply 2 changes → v2 ]
```

That queues a revision: the same project directory, the same decisions you
already made, and your notes as a change list. The revision is framed as a
**change, not a rebuild** — the agent is told to make the smallest edit that
satisfies each note, not to re-record voiceover or re-capture the site.

Scale your expectations to the note. "Make the logo bigger at 0:08" is a small
edit. "Add a human character to every frame" is close to a re-illustration and
will cost like one.

If a note should hold for every later video, press the palette icon beside it to add it
to the brand kit (shown when the video was made with one).

## Versions

Every render is kept. When a revision re-renders, the previous MP4 moves into
`renders/history/` and the job that produced it is repointed at that file — so
each version still plays from its own page.

A **Versions** panel lists them, and the [story](03-while-it-runs.md#the-story) shows what
each was asked for:

```
Version 1   Aug 25, 02:13   The first one
Version 2   Aug 25, 21:40   Make the logo bigger
Version 3   Aug 25, 23:07   At 4.0s: slower    ← current
```

Nothing is overwritten and nothing is lost, so you can always go back and
compare.

## Naming it

A video takes its name from its script. Press the pencil beside the name to change it; all
its versions follow.

## Fixing a caption

A misheard brand name does not need a revision. Open the **Captions** tab on the
job page: every cue is listed with its timestamp, and the text is editable in
place.

Two things worth knowing before you type:

- **The voiceover does not change.** The narration still says what it said —
  which is what makes this right for a spelling, a brand name or punctuation,
  and wrong for a rewrite. For that, pin a note and revise.
- **The video does not change until it is re-rendered.** Captions are burned
  into the mp4. Saving writes them into the composition; the banner that appears
  offers **Re-render the video**, which queues a run that only renders — no
  model, no spend, and usually a minute or two.

Cue timings hold still. Edit the same number of words and each keeps its
original timing, so the highlight still lands on the word being spoken; add or
remove words and they are spread across that cue's own span, leaving every other
cue exactly where it was.

The re-render appears as the next version, so the cut you had keeps playing on
its own page.

## Edit the timeline by hand

The **Edit** tab opens the same timeline editor as the pre-render gate (see
[chapter 4](04-reviewing-frames.md#fixing-it-yourself)). Move, trim and split
clips, change layers and volume, or fix a word on screen, then press **Done
editing**. The tab then offers **Re-render the video**, a run that only renders
and costs nothing.

Hand edits and notes combine. A revision you ask for afterwards is told what you
changed by hand and keeps it. If a note asks for something you already set by
hand, the note wins.

## Changing the music

The **Music** tab changes the track or its volume and renders a new version. It uses no AI and
costs nothing. Search by mood, listen, and choose, or press **Use my own**. The new track is
matched to the loudness of the old one, fades where it faded, and gets quieter under the voice in
the same places. The first track is kept, so you can go back.

## Another voice

**Change the voice…**, in the menu of a finished video, has the same words read again by another
English voice and renders a new version. It uses no AI and costs nothing. Every sentence starts
where it did, so the pictures and captions still fit and the video is as long as before. To make a
video quicker or slower, ask for that in a note.

Pick the voice it already has to give an older video the livelier delivery. Character stories
cannot change voice this way, because their mouths follow the old one.

## Comparing versions

With two or more versions, **Compare** plays any two side by side and in step. You choose which
one you hear.

## Another language

**Make it in another language…**, in the menu of a finished video, opens the form filled in for
the same video with its words and voice in that language. It is a new video and costs like one.
Where there is no voice for the language, the words are on screen only.

## Publishing it

The **Publish** tab on a finished video has what goes out with it:

- **Before you post** — shown when something in the video needs a credit, ready to copy, or
  has a licence that limits its use, such as MusicGen music.
- **Save it for somewhere else** — another shape, a file small enough to send in a chat, a GIF
  of the first ten seconds, or the sound alone. Another shape keeps the whole picture and fills
  the sides with a soft blur of it. Free, made on this computer.
- **Cover** — a frame of the video at full size. Type a second to choose another.
- **Post** — a title, caption and hashtags written from the script. A model call of a few cents,
  made only when you press the button. When the video was made for YouTube or YouTube Shorts, it
  writes three titles to choose from, tags, and a description with the credits in it. A wide video
  also gets chapters, with the real times of its scenes.
- **Thumbnail** — three ideas, for a wide YouTube video, once the post is written. Change the words,
  the character's expression, the moment of the video or the two colours, and the picture is drawn
  again for free. **Save** gives you a 1920 × 1080 JPEG to upload. For a
  Short, take a frame under **Cover**.
- **Subtitles** — SRT or VTT, joined into readable lines, for YouTube and other players.
