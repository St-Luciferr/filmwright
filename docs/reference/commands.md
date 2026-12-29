# Command reference

All commands run from the repository root.

## Everyday

| Command | What it does |
|---|---|
| `npm run dev` | Studio on `:3100` **and** the worker, with prefixed output and signal forwarding |
| `npm run dev:web` | Studio only — browse and queue, nothing gets built |
| `npm run dev:worker` | Worker only |
| `npm run doctor` | Preflight: Node, auth, skills, `npx`, `ffmpeg`, the `hyperframes` CLI, and every free media provider |
| `npm run setup` | Install the voice model and the Kenney CC0 SFX library. One-off, idempotent. `-- --with-musicgen` adds local music generation (~2 GB); `-- --with-edge` adds the online Edge voices; `-- --only <kokoro\|musicgen\|edge\|sfx>` installs one |
| `npm run seed` | Adopt existing `projects/*` into the library. Safe to re-run |
| `npm run requeue` | List, resume or restart finished jobs |

## Build and checks

| Command | What it does |
|---|---|
| `npm run typecheck` | Typecheck engine and studio |
| `npm run build` | Production build of the studio |
| `npm start` | Production studio + worker |

## `story3d`

For a **3D story**, an **anime episode** or a **3D film**. The run uses it; from the project's folder you can too.

```bash
../../node_modules/.bin/tsx ../../scripts/story3d.ts world                    # check the characters and places, and draw the ones that changed
../../node_modules/.bin/tsx ../../scripts/story3d.ts check                    # what is wrong with episode.json or film.json, if anything
../../node_modules/.bin/tsx ../../scripts/story3d.ts stills                   # a picture of every shot that changed
../../node_modules/.bin/tsx ../../scripts/story3d.ts still shot-03 --at 2.5   # one shot at one moment
```

The format of `episode.json` is in `packages/engine/story3d/STORY.md`, of `world/` in `WORLD.md`, of anime in `ANIME.md`, and of `film.json` in `FILM.md`, all
in the same folder. A film has no `world`.

## `free-media` in detail

Every media asset a run needs, from sources that cost nothing. The agent is
handed these commands directly; you mostly need `setup` and `doctor`.

```bash
node scripts/free-media.mjs setup                 # Kokoro voice + the Kenney SFX library
node scripts/free-media.mjs setup --with-musicgen # also MusicGen (~2 GB of CPU torch)
node scripts/free-media.mjs setup --with-edge     # also the Edge voices (online, opt-in); --all installs everything
node scripts/free-media.mjs setup --only kokoro   # one component: kokoro | musicgen | edge | sfx
node scripts/free-media.mjs setup --only sfx      # Kenney CC0 sound packs (also fetched on first use)
node scripts/free-media.mjs doctor                # probe every provider (--json for machine output)

node scripts/free-media.mjs voice   --text "..."   --out assets/voice/01.wav --voice af_heart [--frame 1 --caption "..."]
node scripts/free-media.mjs voice   --provider edge --voice ne-NP-HemkalaNeural --text "..." --out assets/voice/01.wav --frame 1
node scripts/free-media.mjs music   --intent "..." --out assets/bgm/track.wav --seconds 25 [--provider incompetech|openverse|musicgen]
node scripts/free-media.mjs tracks  --intent "calm piano" [--limit 12]                      # look through the music library, as JSON
node scripts/free-media.mjs image   --intent "..." --out assets/images/f01.jpg [--provider openverse|pollinations]
node scripts/free-media.mjs footage --intent "..." --out assets/video/f01.mp4 --seconds 4 [--provider wikimedia|archive]
node scripts/free-media.mjs sfx     --intent "whoosh" --out assets/sfx/whoosh.wav [--provider kenney|openverse]
node scripts/free-media.mjs import  "~/Videos/my clip.mp4" --out assets/video/clip1.mp4   # your own clip, made seekable
node scripts/free-media.mjs transcribe assets/video/clip1.mp4                              # what is said in it, and when
node scripts/free-media.mjs normalize [--dir assets]   # fix every clip in place that is not seekable
```

Run from inside a project directory — `--out` paths are relative to it, and the
attribution ledger is written there. Requests are seeded from `--intent`, so
re-running the same brief fetches the same asset. Voice lines are also cached by
text, voice and speed under `~/.cache/filmwright` (override with
`FILMWRIGHT_MEDIA_CACHE`; bypass once with `--no-cache`), so an unchanged line is
copied instead of synthesised again.

An English Kokoro line gets a wider melody; `--delivery natural` leaves it as the model reads
it. In such a line `*word*` stresses a word and `[0.4]` pauses for that many seconds. Neither
shows in the captions, and other voices leave them out.

`--frame N` also writes the line's caption word timings into `audio_meta.json`.
Kokoro lines are transcribed locally (~3 s) and Edge lines carry their own word
boundaries; either way the words are aligned to `--caption` (or `--text`), so the
captions read the approved text even when the audio was misheard — "Akme"
shows as "Acme". Use `--caption` when the spoken text is phonetic: say
"thirty-five thousand", show "35,000".

`import` and `normalize` are for footage you supply. Clips saved by cameras and
generators (Google Flow, phones) usually keep their index at the end of the file
and a keyframe only every few seconds; the render freezes frames on those and
the check can stall. Both commands re-encode to h264 with the index first and a
keyframe every second, keeping size, frame rate, length and audio. The engine
runs `normalize` itself before every check and render, so a clip copied in by
hand is fixed too; an already-seekable clip is left untouched. Your original is
only ever read.

## `requeue` in detail

The command-line half of the **Continue** and **Start over** buttons on the job
page — both call the same `retryJob` in the engine, so they cannot drift apart.

```bash
npm run requeue                     # list what can be re-queued
npm run requeue -- <slug|id>        # continue, reusing the work on disk
npm run requeue -- <slug> --fresh   # start over in a new directory
npm run requeue -- --failed         # continue every failed job
```

Continuing is the default ([ADR-0007](../adr/0007-resume-instead-of-restart.md)).
The listing marks each job `resumable` or `fresh only` and names the kind of
failure; `fresh only` means the project directory no longer exists, and asking
to continue one starts it over instead, saying so.

The original job record is kept and a new one is queued, so failed runs stay in
the history. The two are linked by `retryOf` and `retriedBy`, which is also what
stops the same failure being queued twice while an attempt is still running.

## Working inside a generated project

`projects/<slug>/` is an ordinary HyperFrames project with the CLI pinned:

```bash
cd projects/<slug>
npm run check     # lint + runtime + layout + motion + contrast
npm run render    # render to MP4
npm run dev       # foreground preview (blocks)
npx hyperframes preview --background   # agent-safe preview
npx hyperframes preview --stop
```

Anything you render by hand appears on the job page the next time it loads.
