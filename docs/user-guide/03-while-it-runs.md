# 3. While it runs

## Progress

The bar at the top says what is happening now, how long it has taken, and how long videos
of that length usually take. **Progress** on the right lists the steps:

```
✔ Set-up   ✔ Brief   ✔ Script   ✔ Storyboard   ✔ Voice, music and pictures
▸ Making the scenes  4 of 7     ○ Quality check  ○ Final video
```

Each one is marked done only when its artifact actually exists on disk — the
script file is written, four of seven frame compositions exist, the render is
there. It is a description of the project directory, not a claim by the agent,
so it cannot get ahead of the real work. The voice, music and pictures, and the scenes, also
stay open until the run has moved on from them, because a first pick may still be replaced.

You can close the page. The video keeps going while filmwright runs on your computer.

## The story

**Story** is the video as a conversation: your prompt and the videos you attached, what the
AI says as it works, its questions and your answers, and one line for each finished step
with its time and cost. On a later version, the earlier ones and what you asked of them
come first. Long messages are folded; press **Show all**.

**Everything** is the full record, with every file read and command run. Use it when
something has gone wrong.

## When it pauses by itself

If your Claude usage limit runs out, the video **waits for the reset and carries on** from
the same place. The page says until when. It does the same when the internet drops. If the
reset is more than eight hours away it stops instead, with **Continue where it stopped**.

## Questions

With **Check with me along the way** on, the agent asks when a choice would
materially change the video and your brief does not settle it. The run stops and
the page shows a card:

```
┌─ needs your call ───────────────────────────────┐
│ [Hero visual]                                   │
│ The site has no product photography. Which      │
│ visual approach for the hero beat?              │
│                                                 │
│  ○ Recreate the UI                              │
│    Vector rebuild in brand teal. Always crisp.  │
│  ○ Captured screens                             │
│    Real, but small text at phone size.          │
│  ○ Typographic only                             │
│  ○ Something else…  ______________________      │
└─────────────────────────────────────────────────┘
```

Pick an option or write your own. The run continues immediately.

**You do not have to be watching.** If nobody answers within ten minutes the job
**parks**: it goes to `needs you`, everything built so far is saved, and the
worker moves on to the next job. Answer whenever you get back and it picks up
from where it stopped. Nothing is lost and the queue never stalls.

## Review gates

The run also pauses at fixed points:

1. **after the script** — you read `SCRIPT.md` inline
2. **after the storyboard** — you read `STORYBOARD.md` inline
3. **the look** — two very different frames are built first and you see the pictures. Say what
   should change about colours, characters or style, and the rest are built to match. A character
   story also shows a sheet of your character: standing, walking, reaching, and four faces. Videos under
   five frames, and those made from your own footage, skip this
4. **before rendering** — you review the actual frames, covered in
   [chapter 4](04-reviewing-frames.md)

Each offers **Approve** or **Request changes**. Changes go back as instructions
the agent must act on before it can move past that gate.

**Approve** is off while there is anything in the notes box, because approving moves on
without them. Clear the box, or choose **Request changes**.

When a run stops for you, you get a desktop notification, the browser tab says
**Needs you**, and the studio's sidebar links to it.

**If the length does not fit**, the run tries once to fix it and then asks whether to
keep the cut or trim it. Whatever you choose becomes the brief.

## Leaving it to finish by itself

If you started with **Check with me along the way** and have to go, press **Switch to
automatic** at the top of the page. The run stops asking and makes the final video by itself:

- What is waiting for your review at that moment is approved as it is, and an open question
  goes back to the agent to decide.
- If the length does not fit, it keeps to the length you asked for.
- A run that had already parked goes back in the queue and continues.

You can still send it notes, and ask for changes when it is done. A run cannot be switched
back, and one that designs a story world always waits for you, because your approval is what
saves it. Keep your computer and filmwright running.

## Sending a note

Under the story there is a box to write in. Anything you type reaches a running
job as ordinary direction — no need to wait for it to ask:

> make beat 3 land harder

Notes are non-blocking; they arrive at the next turn boundary, so expect a short
delay before the agent acts. Use them for steering. Use a review gate when you
want the run to actually stop.

## Stopping

**⋯ → Stop** ends the run promptly. The project directory keeps everything
built so far, and the job can be re-queued later — see
[chapter 6](06-troubleshooting.md).
