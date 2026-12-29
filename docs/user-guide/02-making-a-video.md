# 2. Making a video

Open <http://localhost:3100>. Say what you want on the home page, or pick a
starting point and fill in the parts in `[brackets]`, then press **Continue**. Nothing
starts, or costs anything, until you press **Make the video**. An unfinished form is kept
in your browser.

## The prompt

This is the brief. Everything the form does not pin down, the agent decides
alone — so say what matters and leave the rest.

A weak prompt:

> a tiktok video for my website

A strong one:

> A 30s promo for a meal-planning app. One idea: dinner is decided before you get
> home. Start on the 6pm fridge stare, end on a calm kitchen. Warm, quick and a
> little funny. It must make sense with the sound off.

The difference is a **through-line**, a **tone**, and a **constraint**. Those are
the three things a prompt can give that the form cannot.

## The fields

| Field | What it does |
|---|---|
| **Type of video** | What the video *is*, not its subject. See [below](#choosing-a-type). |
| **What should it be?** | Your description, up to 40,000 characters. |
| **Add a script or plan file** | Optional. Text, Markdown, Fountain, Word (`.docx`) or PDF, up to 200,000 characters of text. See [below](#a-script-or-plan-of-your-own). |
| **Your files** | Optional. Up to 20 of your own videos, pictures, sounds and scripts. See [below](#your-own-videos). |
| **Shape** | `9:16` (1080×1920), `16:9` (1920×1080) or `1:1` (1080×1080). Sets the canvas at scaffold time. |
| **Length** | **Auto** lets the content decide; **Fixed** is a target in seconds, 5–180 (raise the limit with `FILMWRIGHT_MAX_SECONDS`). A target, not a contract — the finished cut usually lands within a second or two. |
| **Where will you post it?** | Sets the pace, and keeps text clear of the app's own buttons. |
| **Language** | For the voice and the captions. The voice changes to one that speaks it; the form says so when none does. |
| **Brand website** | Optional. The video takes its colours, fonts, logo and pictures from this page. Use your own site: a link to a shared chat or document would bring in that service's branding. To film the site being used, tick **Record a demo**. |
| **Who is it for?** | Optional but high value. "Busy parents, 30–45, who cook on weeknights" changes the writing far more than the type does. |
| **Voiceover / Captions / Music** | Which audio layers to build. Captions matter for feeds watched muted. |
| **More options** | Where voice, music, pictures and footage come from. See [Media sources](#media-sources). |
| **Stop if it costs more than** | Optional spending limit for this video, from $1. The work done is kept and can be continued. A step already under way can go slightly over. |
| **Check with me along the way** | Interactive mode. On by default — see [chapter 3](03-while-it-runs.md). |

## A script or plan of your own

Add the file under the description, or drop it with your other files. The words are read when you add it, and
the form shows how many there are and how long they take to say. With a file attached, the description can stay empty.

- **A script** is kept: its words, their order and who says them. Lines change only to fit the length or to be easier to say, and the
  summary you approve says which. For a long script, set **Length** to **Auto**.
- **A plan, outline or shot list** is followed, and the gaps are filled in.
- Say otherwise in the box below the file, such as "only the first chapter".

A PDF made of scanned pages has no text in it to read; attach the text instead. Reading a PDF needs `pdftotext` (Poppler).
A script also works under **Build a world**: the people and places are taken from it.

## Brand kits

If you make more than one video for the same brand, make a kit under **Brand kits**, or
from a video you like with **⋯ → Save as a brand kit**. It holds:

- **Standing instructions** — facts, wording, the call to action. Every run is told them.
- **Pronunciation** — `SQLite` said as `S Q L ite`. Applied to every voice line;
  captions keep the written form.
- **Logo** — PNG, SVG, JPG or WebP; a see-through background looks best. Videos can use it in
  their scenes, and in the corner (below).
- **Settings** — length, voice, destination and the rest, filled in for you.

A video keeps the copy of the kit it was queued with.

**Logo in the corner**, under the prompt, shows the kit's logo at the bottom right for the whole
video. The kit decides whether it starts ticked. It is laid over the finished render, so scenes
cannot cover it and a revision keeps it. On a finished video, **⋯ → Logo in the corner…** adds,
changes or removes it for free. TikTok, Reels and Shorts may cover part of that corner with their own buttons.

**Loudness** is evened out after every render, to about -14 LUFS, which is where YouTube plays videos.
The whole video gets one change of volume, so a moment made quieter on purpose stays as much quieter.
Tick **Keep the original loudness** under Sound for a video that is meant to be quiet throughout.

## The next episode

**⋯ → Make a follow-up** on a finished video opens this form with its settings, and gives
the new run its script, storyboard and design. Describe only what is new. **New video,
same settings** copies the settings and nothing else.

## Media sources

Every option is free and needs no account, key or subscription — that is the
entry requirement, not a tier. The run is told this catalog is the only thing
that exists, so it will not wander off to a paid provider.

| Slot | Options |
|---|---|
| **Voiceover** | **Kokoro** — a speech model running on your machine. Thirty-six voices, grouped by language: US and UK English, Hindi, Spanish, French, Japanese and Mandarin. Press play to hear each one, and the one you pick is used for the whole piece. English voices read with a **lively delivery**, a wider melody at a steady pace; untick it for a calmer reading. Offline, and the first line of the first run is slow while the model downloads. **Edge voices** (opt-in, `npm run setup -- --with-edge`) add Nepali and Indian English, and more Hindi; they need the network and use an unofficial Microsoft endpoint that can stop working without notice. Microsoft has not clearly allowed them in ads or other commercial videos, so use Kokoro for those. |
| **Music** | **Kevin MacLeod’s library** (the default) — about 1,400 real tracks, free for commercial use with a credit, which is written for you. **MusicGen** writes an original bed on your CPU — minutes, not seconds, nothing to credit, but **not for commercial use**. **Openverse** pulls a real Creative Commons track instead: fast, and credited automatically. |
| **Imagery** | **Pollinations** generates images from a description — you get exactly the shot you asked for, but the people in it are not real and the images are not licensed stock. **Openverse** finds genuine Creative Commons photographs — real, credited, but you take what exists rather than what you described. |
| **Footage** | **Animated stills** (the default) sources a still and moves the camera over it. **Wikimedia Commons** downloads real Creative Commons clips — genuinely live action, but documentary-grade and thin outside common subjects. |

**On "live action".** There is no free live-action video generator; every one of
them needs a subscription. So live action here means real Creative Commons
footage, or a camera move over a still. If you ask for live action and the run
cannot find footage that fits, it falls back to a moved still and says so rather
than pretending.

**A demo of your product.** In the Format section, tick **Record a demo** and say what to show: "search for
a product, open the first result, add it to the basket". The run opens the site in a browser,
does that, and films it with a visible pointer. Loading and waiting are cut out.

- It opens only the site you name. It will not press anything labelled buy, pay, delete,
  subscribe or sign out, and is told to do nothing you did not describe.
- If the demo needs an account, run `npm run demo:login -- https://your-site` once and sign
  in yourself. Use a demo account if you can. The sign-in stays in `data/sessions/`, out of
  git. Email addresses are blurred; ask for anything else to be hidden in the description.
  Some sign-in pages, Google's among them, refuse a browser opened this way.
- When the site changes, **⋯ → Record the demo again** on the finished video films the same
  steps and renders the same cut. It costs nothing.

**3D shots.** With Blender installed (`npm run setup -- --only blender`, about 1.5 GB), tick
**3D shots** to allow up to two short ones, such as a logo reveal or a turning phone. They
render on this computer, on the graphics card where it can. A shot is at most 6 seconds and
is refused if it would take more than 20 minutes.

**A 3D story.** With Blender installed, choose **3D story** under Type of video. Clay-like characters
walk, talk, hand things over and react, at any time of day. You describe the story; the AI writes the
script, designs the characters and places, gives each character a voice and directs the shots. The
studio moves the characters and draws the film.

- **Characters and places** says where it is set. *Design new ones* makes them for this story. Or choose a world from an
  earlier story, or the ready-made hill village; someone or somewhere new is added if the story needs it.
- You approve the script, then pictures of the new characters and places, then a picture of every shot,
  then a quick, rough version of the whole story, which you watch on the page with its sound and captions. The rough version takes
  about 12 minutes for each finished minute.
- Approving that starts the drawing at full quality: about two hours for each finished minute on
  an ordinary computer. It costs nothing, does not count towards the run's time limit, and goes on from
  where it was if the computer is switched off: open the video and press
  **Continue where it stopped**. Other videos wait until it is done.
- A note on a finished story redraws only the shots it changes. Captions and music change
  without drawing anything.
- **Story worlds** in the menu shows every world you have. A new one is saved there once you approve the shots of its first
  story. **New story here**, or **Make a follow-up** on the video, starts the next episode with the same characters, clothes
  and voices. A costume for one episode stays in that episode.
- **Build a world** on that page designs characters and places by themselves, with no script and no video. Describe them, and add
  photos or sketches to go by if you have any. You see pictures of each one, ask for changes as often as you like, and it is saved when you
  approve. **Change** under a character or place, or **Change or add to it**, does the same to a world you have. Videos already
  made stay as they are. This always uses Claude Opus, whatever model your videos use.
- **One at a time** is how a new world starts: one character or place, which you get right and approve before the next begins. If your text or
  script describes more, they are kept on the world's card as *Still to make*. **Make it** starts one with everything you said about it,
  and the cross takes it off the list. **Add a character** and **Add a place** make one that is not on it. Choose *Everything at once* to have them
  all designed together, for one approval: quicker, but each gets less care.
- **Real animals** are measured before they are designed: it finds a free 3D model of one and takes the proportions of the head and body from it.
  The model itself is never in your world or your videos. Only models that allow commercial use are looked at, and each world lists the ones it
  studied. If there is none, it works from photographs.
- Characters have two legs, two arms and a face: a child, a fox, a robot. There is also a goat. Nothing flies, swims or
  walks on four legs yet; it can be part of the scenery, but not act. The script says so when a story asks for it.

**An anime episode.** Works like a 3D story, with tall anime characters, drawn faces, ink lines and painted skies. Choose **Anime episode**
under Type of video. The characters are always original. An anime world and a clay world cannot be mixed: under **Characters and places** you
only see the ones that fit, and **Build a world** asks which one to make.

**A series.** Both kinds of story remember what happened, so you can go on episode by episode:

- When you approve the shots of an episode, its characters, voices, places and story are saved in its world.
- **Make episode 2** on the **Story worlds** page starts the next one. It shows what happened last time and ideas for what could happen next.
  Choose one, write your own, or let the AI decide.
- The next episode knows everything before it: who knows which secret, what is broken, what was promised, and that somebody cut their hair.
- **The story so far** on the world's card lists the episodes. If one is remembered wrongly, press the pencil and correct it. The bin leaves an episode
  out of the story and keeps the video.
- Make them one after the other. Two at the same time do not know of each other.

**A 3D film.** Choose **3D film** for real-looking shots of a thing, a machine, a place, or how something works: real light and materials, a camera with
focus, and names that follow the parts. The script begins with the idea it chose and two others, so you can ask for one of those instead. You approve the
script, a picture of every shot and a rough film, as with a story. The drawing takes about ten hours for each finished minute, so 20 to 30 seconds is a good length. It cannot show people or animals.

**A character with expressions.** One of your own characters can appear in any type of video, as cut-out pictures: happy, thinking,
shrugging and so on. They come from the **Story worlds** page:

- **Make expressions**, under a character you have, draws 21 usual ones and one for each gesture of its world. It takes up to a quarter of an hour on this
  computer and costs nothing.
- **Make a character** designs a new one and nothing else: no places, no story. You approve the look, then the expressions, and can ask for
  others by name. This uses Claude Opus.
- The button then says how many there are. Open it to look at them, save one, or **Download all** for another editor. Each is a PNG with nothing
  behind it, from the waist up and head to foot, and the character is in the same place in all of them.
- On the **New video** page, choose one under **Character**. The AI picks an expression for each moment.
- After a change to a character, the page says the pictures are out of date and offers to draw them again. Videos already made keep theirs.
- Only characters on two legs can have them.

Creative Commons assets carry a credit condition. Anything downloaded under one
is listed in the project's `ATTRIBUTION.md` — keep that file with the video.

## Your own videos, pictures and sounds

Use **Add videos, photos, a logo or music** under the prompt, or drop the files there: up to 20.
Pictures can be PNG, JPG, WebP or SVG. Say what each is for, such as "our logo" or "use this as
the background music". They are used where they are:
nothing is copied and there is no size limit. Leave them there until the video is made. If one
has moved, the studio says so when you press **Generate** and again when the run starts, before
anything is spent.

A browser does not say where a file is, so the studio looks for it in your home folder and
connected drives. If it cannot find it within a few seconds, it copies the file, up to 2 GB,
and says so. A copy no video uses is cleared after a week.

Your own files are never changed. A note on each ("the part where she opens the box") saves
the run guessing. A hosted studio offers uploading only.

You can also give a path in the prompt, such as `~/Videos/spring launch` or a `file://`
URL. Use that for a whole folder. Either way the run uses your clips
whatever the **Footage** setting says; that covers only footage it finds itself.

If people speak in a clip, the run works out what is said and when, on this machine, and can
cut and caption from it. That covers English and most European languages.

## Starting later

**When to start** offers now, in five hours, two times in the night, or a time you choose up to
two weeks ahead. Leave the computer on and filmwright running. A run that checks with you
stops after the script, so for an overnight video let it decide by itself. **Start it now** on
the video's page skips the wait.

## Choosing a type

| Type | Use it for |
|---|---|
| **Product launch / promo** | A product, feature or company. The right choice for most commercial sites. |
| **Product demo** | One real task done in your product, start to finish. Goes well with Record a demo. |
| **Social ad** | A short paid ad: a hook in the first second, one benefit, one call to action. |
| **Event / announcement** | A date, an offer, an opening or news. What, when, where and what to do. |
| **Explainer** | Explains a topic from text, with no site to capture. |
| **Tutorial / how-to** | Numbered steps the viewer can follow, ending on the finished result. |
| **Quiz / question** | Asks a question, gives time to think, then reveals and explains the answer. |
| **Tips / top list** | Three to seven short points, counted, with the best one last. |
| **Data story** | Your numbers as charts that make one point. Put the figures in the prompt. |
| **Edit my footage** | Cuts the videos you attach into one: a highlight reel, a recap, a montage. |
| **Talking head** | A person speaking to camera, tightened, with captions and graphics added. |
| **Testimonial** | A customer in their own words: the problem, the change, the result. |
| **Motion graphic** | Short and design-led: a logo sting, a stat, moving type. |
| **Music / beat-synced** | A track sets the pace and the cuts. |
| **Character story** | A drawn character or mascot acts out a short story. |
| **Slideshow / deck** | A sequence of slides to present. |
| **General video** | Anything the others do not describe, at any length. |

The three types made **from your footage** turn the voiceover off, because the people in the
clips speak for themselves. Turn it back on if you want a narrator as well.

## What happens next

Pressing **Generate** queues the job and takes you to its page. If the worker is
idle it starts within a couple of seconds; if it is busy, the job waits — the
queue is strictly one at a time.

The first thing the worker does is scaffold a real HyperFrames project in
`projects/<slug>/` and write `BRIEF.md` from your form. That file is the
confirmed intent for the run, and you can read it at any time.
