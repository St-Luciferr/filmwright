# HTTP API reference

All routes are Node-runtime, dynamic, and unauthenticated — the studio is built
for localhost ([operations/security.md](../operations/security.md)).

Base: `http://localhost:3100`

## Jobs

### `GET /api/jobs`
All jobs, newest first. → `{ jobs: Job[] }`

### `POST /api/jobs`
Create and queue a job.

```json
{
  "prompt": "A 25s TikTok promo for …",
  "workflow": "product-launch-video",
  "aspect": "9:16",
  "seconds": 25,
  "destination": "tiktok",
  "language": "en",
  "audience": "Busy parents, 30-45",
  "sourceUrl": "https://example.com",
  "narration": true,
  "captions": true,
  "music": true,
  "interactive": true
}
```

Only `prompt` is required. → `201` with the `Job`, or `400 { error }`.

`worldId` sets a 3D story or an anime episode in a saved [story world](#story-worlds), in `village`, or in a `new` one (the default). `400` if that world is drawn in the other style.
`character: { "worldId", "name" }` puts a saved character with drawn expressions in any other type of video; the two kinds of story ignore it. `400` if it has none.
`kitId` attaches a [brand kit](#brand-kits) and `followsId` names an earlier job this
one continues. Both are ids the server looks up; `400` if either no longer exists.

`demo: { url, show, size }` records the product as footage (`size`: `phone`, `desktop` or
`square`), and `threeD: true` allows Blender shots.

`keepLoudness: true` leaves the finished sound as mixed instead of bringing it to about -14 LUFS.

`watermark: true` shows the logo of that kit in the bottom right corner throughout.

`startAfter` (an ISO time, at most two weeks ahead) keeps the job queued until then.

`translate: true` with `followsId` makes that same video in `language`.

`clips: [{ id, note? }]` attaches videos, pictures, sounds and scripts, by the ids `POST /api/uploads` or
`POST /api/uploads/link` gave. `400` if a linked file has moved.

Validation (`parseSpec`): prompt non-empty and ≤ 40,000 chars (`MAX_PROMPT`); `workflow` in
`WORKFLOWS`; `aspect` in `ASPECTS`; `seconds` between 5 and `FILMWRIGHT_MAX_SECONDS` (180), or `"auto"`; `sourceUrl`
`http(s)` if present.

### `GET /api/music?q=calm+piano`
Tracks from the music library that fit. → `{ tracks }`

### `GET|POST /api/jobs/{id}/sound`
The video's music, and changing it: `{ track }`, `{ upload }` or `{ original: true }`, and/or
`{ level }` in dB (-18 to 12) or `"off"`. → `201` with a render-only job. No model call.

### `GET /api/jobs/{id}/voice`
The voices of a video, `{ voices: [{ id, lines }], why? }`. `why` says why they cannot be changed here.

### `POST /api/jobs/{id}/voice`
Have a finished video's voiceover read again, `{ voices: { "am_liam": "am_michael" }, lively? }`, and render
a new version. English on-device voices only. `lively: false` reads without the wider melody.

### `POST /api/jobs/{id}/logo`
Show a kit's logo in the corner of a finished video, `{ kitId }`, or take it off, `{ kitId: null }`.
→ `201` with a render-only job. No model call.

### `GET /api/logos/{id}`
A kit's logo as a PNG. A kit's `logo` is this id; to change it, send a PNG data URL of at most
2 MB as `logo` when saving the kit, or `null` to remove it.

### `POST|GET /api/jobs/{id}/export?as=square`
Make, then download, another form of the video: `vertical`, `portrait`, `square`, `wide`, `small`,
`gif` or `sound`.

### `POST /api/uploads`
Start attaching a file: `{ "name": "clip.mp4", "size": 48211034 }` → `201 { id }`. Up to
2 GB; `.mp4`, `.mov`, `.m4v`, `.webm` or `.mkv`, or a picture, sound or script (`IMAGE_EXTS`, `AUDIO_EXTS`, `DOC_EXTS`).
A script can be 20 MB and 200,000 characters of text. The run reads a plain-text copy of it, and its `clip` has `words`.

### `POST /api/uploads/link`
Use a video where it is, without copying: `{ name, size, modified, sample }`, as the browser
knows it, where `sample` is the SHA-256 of its first and last 64 KB → `201` with the clip.
`204` if no such file is in the home folder or a connected drive, and `403` on a
[hosted](configuration.md) studio.

### `PUT /api/uploads/{id}?offset=0`
The next piece, as raw bytes, at most 8 MB. → `{ received }`, and with the last piece
`clip` (length, size, whether it has sound). `409 { received }` says where to carry on from;
`422` means the file is not a readable video.

### `DELETE /api/uploads/{id}`
Remove an upload, or forget a linked video without touching the file. `422` if a video uses it. Uploads no video uses are cleared after a week.

### `GET /api/jobs/{id}`
→ `Job` or `404`.

### `PATCH /api/jobs/{id}`
`{ "title": "…" }`, up to 80 characters, renames the video in all its versions. → `Job`.

`{ "interactive": false }` switches a run that stops to ask to automatic. Whatever is in
`job.pending` is settled without the person (a review is approved, a question goes back to the
agent, a length keeps to the brief), and a parked run is queued again. → `Job`. `409` when the run
has ended, is automatic already, or designs a story world. It cannot be switched back.

### `POST /api/jobs/{id}/cancel`
`queued` and `awaiting-input` → retired immediately, since neither is held by a
live session. `running` → writes the cancel marker the worker polls. Anything
else → `409`.

### `GET /api/jobs/{id}/retry`

What can be done with a stopped run.

```json
{ "retryable": true,
  "resume": { "mode": "resume", "available": true },
  "fresh":  { "mode": "fresh",  "available": true },
  "recommended": "resume" }
```

`resume.available` is a fact about the filesystem, not about the record — a
project directory deleted since the run failed cannot be continued, and comes
back with a `reason`. `retryable` is `false` for a run that succeeded (revise it
instead), for an adopted example, and while an earlier retry of the same run is
still in flight.

### `POST /api/jobs/{id}/retry`

Queue another attempt.

```json
{ "mode": "resume" }
```

| `mode` | Effect |
|---|---|
| `resume` | Continues in the same project directory, reusing captures, script, voiceover, storyboard and frames. Carries `answered` and `appliedNotes` forward, so nothing is re-asked and a failed revision still applies its notes. |
| `fresh` | Starts over in a new directory from the original prompt. |
| *(omitted)* | Whichever the availability call recommends. |

`settings` (optional) changes the run's settings for this attempt:

```json
{ "mode": "resume", "settings": { "seconds": 30 } }
```

Any of `seconds`, `aspect`, `destination`, `language`, `narration`, `captions`,
`music`, `audience`, `interactive` and `providers`, validated as on create. The
prompt and workflow cannot change, and `aspect` only with `fresh`, because the
frames on disk are built for one canvas. The new job's `settingsChanged` lists
what changed (`"length 9s → 30s"`) and a continuation tells the agent, which
reworks what no longer fits. A re-render takes no settings.

→ `201` with the new `Job`, whose `retryOf` points back at this run; the failed
run's own record is left untouched apart from `retriedBy`, so the history keeps
both. `400` for an unknown mode, `409` when the retry is refused (see above),
`404` when the job does not exist.

### `DELETE /api/jobs/{id}`

Remove one run's record and its activity log. The project's files are left on
disk, so other versions keep working.

`409` if the run is `queued`, `running` or `awaiting-input` — cancel it first.

### `DELETE /api/projects?dir={projectDir}`

Remove every run recorded against a project directory.

| Query | Effect |
|---|---|
| *(none)* | Records only. `projects/<slug>/` stays and can be re-adopted with `npm run seed`. |
| `files=1` | Also deletes `projects/<slug>/` — compositions, assets and renders. Not recoverable. |

```json
{ "ok": true, "jobs": 3, "filesRemoved": false }
```

`409` if any run in the project is live, or if `dir` resolves outside
`projects/`. The path is re-checked server-side rather than trusted from the job
record, because the delete is recursive.

## Live updates

### `GET /api/jobs/{id}/events`
Server-Sent Events. Each message is `{ job, events }`, roughly once a second;
the stream closes when the job reaches a terminal state.

`?once=1` returns the entire history as one JSON response instead — used for
finished jobs.

The server tails `events.ndjson` by byte offset and stops at the last newline, so
a concurrent append is never parsed half-written. That offset is sent as each
message's `id`, and `Last-Event-ID` is honoured, so a dropped connection resumes
where it stopped.

## Interaction

### `POST /api/jobs/{id}/answer`
Answer whatever is in `job.pending`.

```json
{ "answers": ["Recreate the UI"] }
```
```json
{ "decision": "revise", "notes": "- frame `03-…` — logo too small" }
```

Writes the answer file the worker polls. If the job was **parked**, it also
records the decision and re-queues the job as a resumed run —
`{ ok: true, requeued: true }`.

`409` if nothing is pending.

### `POST /api/jobs/{id}/steer`
`{ "text": "make beat 3 land harder" }` → appended to `steer.ndjson` and
delivered at the next turn boundary. `409` unless the job is `running`; max 2000
characters.

## Content

### `GET /api/jobs/{id}/video`
Streams the MP4. Supports `Range` (needed for scrubbing) and returns `206` with
`Content-Range`. `?download=1` sets `Content-Disposition`.

### `GET /api/jobs/{id}/film`
The rough film of a 3D story, to watch before its long drawing. `404` once the timeline has changed since.

### `GET /api/jobs/{id}/artifact?path=SCRIPT.md`
Text file from inside the job's project directory. Confined to that directory —
traversal returns `403`. Files over 512 KB return `413`.

### `GET /api/jobs/{id}/timeline`
→ `{ clips: Clip[] }` parsed from `index.html`, each with `id`, `src`, `start`,
`duration`.

## Storyboard

### `GET /api/jobs/{id}/storyboard`
→ `{ manifest, stale }`. `stale` is true when `index.html` or any frame file has
changed since capture.

### `POST /api/jobs/{id}/storyboard`
Capture a still per frame. **Slow** — launches a browser per frame; `maxDuration`
is 600s. → `{ manifest, stale: false }`.

### `GET /api/jobs/{id}/storyboard/image?file=storyboard/frame-00-at-3.62s.png`
Streams a still. Confined to the project's `storyboard/` directory; anything else,
including `renders/`, returns `403`.

## Captions

### `GET /api/jobs/{id}/captions`

The cues currently burned into the project's caption track.

```json
{ "cues": [{ "id": "caption-group-31", "start": 23.218, "end": 24.565,
             "text": "Acme dot com" }],
  "editable": true }
```

`editable` is false — with a `reason` — when a run in the project is `queued`,
`running` or `awaiting-input`, since that run may rewrite the captions itself.
A project with no caption track returns an empty list and a reason.

### `PUT /api/jobs/{id}/captions`

```json
{ "edits": [{ "id": "caption-group-31", "text": "Acme.com" }] }
```

Rewrites cue text in `compositions/captions.html` — the literal the renderer
actually reads — and mirrors it into `caption_groups.json`. → `{ updated, cues }`.

Cue boundaries never move, so an edit cannot disturb its neighbours. Word
timings are kept one-for-one when the word count is unchanged, and redistributed
across the cue's own span by word length when it is not. The voiceover is not
touched: the narration still says what it said.

`400` for an empty edit list, an emptied caption or one over 300 characters;
`409` for an unknown cue id or while a run in the project is live.

### `POST /api/jobs/{id}/render`

```json
{ "reason": "caption edit" }
```

Queues a **render-only** job on the same project directory: `kind: "render"`,
`version + 1`, no agent session and no model spend. This is what makes an
on-disk edit appear in the mp4, since captions are burned in at render time. The
previous render is archived to `renders/history/` and the job that produced it
is repointed at that file, exactly as for a revision.

→ `201` with the new `Job`. `409` if the project directory is gone or a run in
the project is already live.

## Hand editing

### `GET /api/jobs/{id}/editor`

```json
{ "open": true, "responding": true, "url": "http://localhost:3321/#project/my-video",
  "openedAt": "2026-10-21T14:36:32.024Z",
  "edits": [{ "at": "…", "files": ["index.html"],
              "changes": ["`f02-video` starts 9.01s (was 8s)"] }] }
```

`open` means a session exists. `responding` says whether its editor answered just
now. A missed answer never closes a session: a session that is really gone is
replaced by the next `POST`, which records whatever had been changed. `url` is
the proxy (`scripts/editor-proxy.mjs`), which the studio's `/jobs/{id}/edit` page
frames. When the editor is closed, `refused` says why it cannot be opened now, if
it cannot. `edits` lists the latest ten recorded hand-edit sessions, newest first.

### `POST /api/jobs/{id}/editor`

Starts HyperFrames' Studio (`hyperframes preview`, the pinned version) on the
project, or returns the one already open. → `{ open, url, openedAt }`.

It is allowed at the pre-render gate (`pending.stage === "pre-render"`, status
`running` or `awaiting-input`), or on a `succeeded`, `failed` or `cancelled` run
when no other run in the project is live. Otherwise it returns `409`, as it does
for adopted projects, re-render jobs and a Studio that fails to start.

### `DELETE /api/jobs/{id}/editor`

Stops the Studio and records what changed. → `{ open: false, record }`, where
`record` is `null` if no editor was open. A file whose only change is the
editor's own reformatting is restored byte for byte. Timeline changes to
`index.html` go into `.hyperframes/manual-edits.json`, which
`scripts/assemble.mjs` re-applies after every assembly.

## Revision

### `POST /api/jobs/{id}/notes`
`{ "text": "logo too small", "timeSec": 8.3 }` — `timeSec` optional. The frame on
screen is resolved server-side and stored as `clipId`. → the updated `Job`.

### `DELETE /api/jobs/{id}/notes?note={noteId}`
→ the updated `Job`.

### `POST /api/jobs/{id}/revise`
Queues a revision from the job's collected notes: same project directory,
`resume: true`, `version + 1`, decisions carried forward. Clears the parent's
notes. An optional body `{ "settings": { "seconds": 30 } }` changes settings as
retry does (aspect excluded); the change goes to the agent as one more note, so
a length change alone is a valid revision. → `201` with the new `Job`, or `400`
if there are no notes or settings changes, no render, or an invalid setting.

## Platform

### `GET /api/worker`

Worker heartbeat. Polled by the studio's status pill every 5s.

```json
{ "running": true, "pid": 209282, "startedAt": "…", "beatAt": "…",
  "currentJobId": null, "sinceMs": 401 }
```

`running` is `false` when the heartbeat is missing or older than 15s. A clean
worker shutdown removes the file, so a stopped worker reads as stopped rather
than stale.

### `GET /api/health`

Every toolchain and media-provider check, grouped for the Health page.

```json
{ "checkedAt": "…",
  "checks": [
    { "name": "kokoro", "level": "ok", "detail": "ready (…)", "group": "media" }
  ] }
```

`level` is `ok` · `warn` · `fail`; `warn` means degraded but usable, which
covers the optional parts: MusicGen, the Edge voices and the speech model. Results are
cached for 30s — probing shells a script that pings three endpoints and imports
torch. `?refresh=1` bypasses the cache.

### `GET /api/worker`

Also carries `waiting`: `[{ id, slug }]`, the runs stopped for a decision.

### `GET /api/voices/{id}`
A few seconds of a voice, as MP3. On-device voices ship with theirs in `assets/voices/`. An
Edge voice is recorded the first time and kept in `data/voices/`; `422` says why it could not
be, such as Edge voices not being installed.

## Brand kits

### `GET /api/kits` · `POST /api/kits`
List, or create from `{ name, rules, pronunciations: [{ write, say }], defaults }`.
`defaults` takes the fields of `POST /api/jobs` except `prompt`. → `201` with the kit.

### `PATCH /api/kits/{id}`
Change any of those fields, or send `{ "addRule": "…" }` to add one line to the rules.

### `DELETE /api/kits/{id}`
Videos already made with it keep their copy.

## Story worlds

### `POST /api/worlds`

Design a world without a video, or change one: `{ "prompt": "…", "worldId"?, "add"?, "style"?, "characterOnly"?, "clips"?: [{ id, note? }], "maxUsd"? }`. Without
`worldId` it is a new one. `clips` may be pictures and scripts. → `201` with a `Job` whose `kind` is `world`. It asks for approval like any
other, and then has `savedWorld`. `400` if that world no longer exists, or is being changed already.

With `"add": "character"` or `"place"` it makes exactly one, in a new world or a saved one ([ADR-0036](../adr/0036-one-design-at-a-time.md)). What
the request describes besides is kept as `planned`.

`style` is `clay` (the default) or `anime`, for a new world only ([ADR-0037](../adr/0037-anime-worlds.md)).

With `characterOnly: true` it makes a new character and their expressions, and no places. It asks twice: for the look, then for the expressions.

### `GET /api/worlds/{id}`

`{ "planned": [{ "kind": "cast" | "sets", "name", "about" }] }`: what is still to be made in it. `404` if it does not exist.

### `PATCH /api/worlds/{id}` · `DELETE /api/worlds/{id}`

Rename a story world with `{ "name": "…" }`, or delete it. Videos set in it keep their own copy.
`{ "drop": "cast/tiko" }` takes one off the list of what is still to be made instead.
`{ "episode": "<slug>", "summary": "…" }` corrects what an episode is remembered for, and `{ "episode": "<slug>", "forget": true }` leaves it out of the story
([ADR-0039](../adr/0039-series-memory.md)). The video itself does not change.

### `GET /api/worlds/{id}/image?file=…`

The picture of one character or place, by the file name the Story worlds page lists.

### `POST /api/worlds/{id}/expressions/{name}`

Draw a saved character as cut-out pictures ([ADR-0033](../adr/0033-expression-packs.md)). Uses no AI. → `201` with a `Job`, or `400` if the
character does not exist, has four legs, or its world is being changed.

### `GET /api/worlds/{id}/expressions/{name}`

All of them as a zip. With `?picture=happy&size=waist` (or `size=full`), one PNG. `404` when there is none.

## Publishing

### `GET /api/jobs/{id}/publish?file=srt|vtt|cover|rights|description`
Subtitles from the project's captions, or one frame of the finished video as a JPEG.
`&t=3.5` picks the second; past the end is `404`. `rights` is JSON:
`{ "credits": ["…"], "limits": [{ "what": "The music", "why": "…" }] }`, for the media the
video uses. `description` is `{ "text": "…" }`: the caption, chapters, credits and hashtags in one,
or `404` before the post is written.

### `GET /api/jobs/{id}/thumbnail?layout=beside|colour|scene&words=…&at=…&ground=%23071426&accent=%23ffb81c`
Draw a thumbnail, a JPEG of 1920 × 1080. `at` is the second of the video to use, and `look` an
expression of the video's character. `save=1` sends it as a file. No model call.

### `POST /api/jobs/{id}/publish`
Writes a title, caption and hashtags from the approved script, and returns the job with
`postCopy`. For a YouTube video `postCopy.youtube` has more titles, tags, chapters and thumbnail
ideas. **Costs money** (one short model call), which is added to the job.

## Conventions

- Errors are `{ "error": "human-readable message" }` with a 4xx/5xx status.
- **Every API request must be addressed to a known host.** `proxy.ts` refuses
  anything whose `Host` is not `localhost`, `127.0.0.1`, `[::1]`, `HOST`, or a
  name in `FILMWRIGHT_ALLOWED_HOSTS` — `403`. This is what stops DNS rebinding,
  which defeats an `Origin` check by being genuinely same-origin.
- **Mutating requests must not be cross-site.** `POST`/`PUT`/`PATCH`/`DELETE`
  are refused with a `403` when the browser reports the request as cross-site,
  or when `Origin` does not match the host. Requests carrying neither header —
  curl, scripts, the CLI — are unaffected.
- Request bodies are capped (256 KB for captions, 64 KB for job creation and
  answers, 16 KB elsewhere) and abandoned mid-stream once over; the response is
  a `413`.
- Both `notes` routes return the **whole updated job**, so the client can render
  immediately without a refetch — see
  [the prop-versus-state trap](../developer-guide/04-the-studio.md#the-prop-versus-state-trap).
