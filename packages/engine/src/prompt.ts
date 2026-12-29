import { ROOT, hyperframes } from "./config";
import { demoSection } from "./demo";
import { blenderSection } from "./blender";
import { kitSection } from "./kits";
import { lengthLine } from "./length";
import { ANIME_GUIDE, EPISODE, FILM_GUIDE, STORY_GUIDE, STORY_TOOL, isDrawn, isFilm } from "./story3d";
import { WORLD_GUIDE } from "./world";
import { workflowGuide } from "./skills";
import { characterSection } from "./expressions";
import { clipsSection } from "./uploads";
import {
  ASPECTS,
  VOICES,
  voiceLabel,
  MEDIA_KINDS,
  findProvider,
  formatLength,
  resolveProviders,
  type MediaKind,
  type MediaProviders,
  type RevisionNote,
  type VideoSpec,
} from "./types";

const yamlString = (s: string) => JSON.stringify(s);

/**
 * The BRIEF.md the workflows read. Writing it up front is what makes an
 * unattended run possible: the HyperFrames router opens with an intent-capture
 * step that would otherwise stop and ask the user to confirm these fields.
 */
export function buildBrief(spec: VideoSpec): string {
  const { width, height } = ASPECTS[spec.aspect];
  const media = effectiveProviders(spec);
  const front = [
    "---",
    `workflow: ${spec.workflow}`,
    "flow: automation",
    "storyboard: yes",
    `destination: ${spec.destination}`,
    `aspect: ${width}x${height}`,
    `language: ${spec.language}`,
    `length: ${formatLength(spec.seconds)}`,
    `narration: ${spec.narration ? "yes" : "no"}`,
    `captions: ${spec.captions ? "yes" : "no"}`,
    `music: ${spec.music ? "yes" : "no"}`,
    spec.audience ? `audience: ${yamlString(spec.audience)}` : null,
    spec.sourceUrl ? `source: ${spec.sourceUrl}` : null,
    "media:",
    `  voice: ${media.voice}${media.voiceId ? ` (${media.voiceId})` : ""}`,
    `  music: ${media.music}`,
    `  image: ${media.image}`,
    `  video: ${media.video}`,
    "---",
  ]
    .filter(Boolean)
    .join("\n");

  const assets = spec.sourceUrl
    ? `Capture ${spec.sourceUrl}. It is the brand's own site: take the colours, fonts and logo from it, ` +
      "and use the product's real visuals for the hero moment. Where the intent or the standing " +
      "instructions name a brand detail, they win."
    : spec.clips?.length
      ? "No source URL was supplied."
      : "No source URL was supplied — design the visuals from the intent above.";
  const clips = clipsSection(spec);
  const brand = kitSection(spec);
  const character = characterSection(spec);
  const demo = spec.demo
    ? `\nRecord the real product at ${spec.demo.url} (${spec.demo.size}) and build the video around it:\n\n${spec.demo.show}\n`
    : "";

  return `${front}

## Intent

${spec.prompt.trim()}

## Assets

${assets}
${clips ? `\n${clips}` : ""}${demo}${brand ? `\n${brand}\n` : ""}${character ? `\n${character}` : ""}
## Customizations

- ${lengthLine(spec.seconds)} Frame is ${width}x${height} for ${spec.destination}.
- Narration: ${spec.narration ? "voiceover required" : "no voiceover — carry the message visually"}.
- Captions: ${spec.captions ? "burned-in captions required, legible muted" : "no burned-in captions"}.
- Music: ${spec.music ? "music bed required, ducked under any narration" : "no music bed"}.
- Media sources are fixed for this run: voice \`${media.voice}\`, music
  \`${media.music}\`, imagery \`${media.image}\`, footage \`${media.video}\`.
  All are free and need no credential. Nothing else may be used — except
  files the person points to in the intent (their own clips, photos, audio),
  which always take precedence over these settings.

## Notes

- This brief was generated from a single prompt submitted to the filmwright platform.
  Treat the frontmatter as confirmed intent; fill in every creative decision it
  does not pin down rather than asking for clarification.
`;
}

/**
 * The change list for a revision run.
 *
 * Each note carries the frame that was on screen at its timestamp, resolved
 * from index.html rather than guessed — that is what turns "the logo at 0:08 is
 * too small" into an instruction pointing at one file.
 */
export function buildRevision(notes: RevisionNote[]): string {
  const lines = notes.map((n) => {
    const where =
      n.timeSec !== undefined
        ? `at **${formatSeconds(n.timeSec)}**${n.clipId ? ` (frame \`${n.clipId}\`)` : ""}`
        : "**overall**";
    return `- ${where} — ${n.text}`;
  });
  return lines.join("\n");
}

const formatSeconds = (seconds: number): string => {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
};

/**
 * The providers this run may actually use.
 *
 * The narration and music toggles win over the provider pickers: a run with
 * "no voiceover" ticked has no voice provider regardless of what was selected,
 * and saying so once here keeps the contradiction out of the prompt.
 */
function effectiveProviders(spec: VideoSpec): MediaProviders {
  const p = resolveProviders(spec.providers);
  const voice = spec.narration ? p.voice : "none";
  return {
    ...p,
    voice,
    music: spec.music ? p.music : "none",
    // A voice id is meaningless without a voice provider, and printing one
    // reads as though narration is still coming.
    voiceId: VOICES[voice] ? p.voiceId : undefined,
  };
}

/**
 * The media section of the agent prompt.
 *
 * This is the load-bearing half of the "free platform" promise. The skills the
 * agent loads default to HeyGen for voice, music, images and avatar video, and
 * a run that follows them spends real turns discovering there is no credential
 * — that is measured behaviour from a previous run, not a hypothetical. So the
 * forbidden paths are named explicitly, and every permitted one is handed over
 * as a command that works.
 */
function describeMedia(spec: VideoSpec): string {
  const p = effectiveProviders(spec);
  const recipe = (kind: MediaKind) => {
    const provider = findProvider(kind, p[kind]);
    if (!provider) return "";
    const body = provider.recipe
      .replaceAll("<ROOT>", ROOT)
      .replaceAll("<voiceId>", p.voiceId ?? VOICES[p.voice]?.fallback ?? "af_heart")
      .replace("--speed 1.0", p.delivery === "natural" ? "--speed 1.0 --delivery natural" : "--speed 1.0");
    const voice =
      kind === "voice" && p.voiceId
        ? ` — ${voiceLabel(p.voiceId)}`
        : "";
    return `### ${kind} — ${provider.label}${voice}\n\n${body}\n${
      provider.attribution ? `\n${provider.attribution}\n` : ""
    }`;
  };

  const ROOT_HELPER = `node ${ROOT}/scripts/free-media.mjs`;
  return `## Media — free sources only

This machine has **no paid media credentials of any kind**, by design. The
person commissioning this video chose the sources below, and they are the only
ones you may use.

**Do not attempt, and do not spend a single turn checking for:** the \`heygen\`
CLI or any HeyGen endpoint (the media-use skill defaults to it — ignore that
default), ElevenLabs, Lyria, \`codex\` image generation, mflux, LTX, or any
provider that wants an API key, login or subscription. There is no credential
to find. Checking for one is wasted budget.

That includes the media-use skill's **local-model ladder** — \`python -m kokoro\`,
\`pip install kokoro\`, fish-speech and friends. Those packages are not installed
here, and the skill's own probe only checks that \`python\` is on PATH, so the
call is made and fails after the turn is spent. The commands below are the
installed path; go straight to them.

Ignore the provider cascade in the \`media-use\` skill. Use these commands
instead. They run from the project directory, write straight into
\`assets/\`, seed themselves from the intent so a re-run is reproducible, and
record Creative Commons attribution automatically.

${(isDrawn(spec) ? (["voice", "music"] as const) : MEDIA_KINDS).map(recipe).join("\n")}
${(isDrawn(spec) ? [] : [demoSection(spec), blenderSection(spec)]).filter(Boolean).join("\n")}
### sfx — Kenney (CC0)

${ROOT_HELPER} sfx --intent "<what it sounds like: whoosh, ding, click, impact, error>" --out assets/sfx/name.wav
Picks from Kenney's CC0 sound packs (no credit needed), downloaded once and
cached; falls back to a Creative Commons search when nothing matches. Do not use
\`media-use resolve --type sfx\` beyond its small bundled library — its catalog
search needs the HeyGen CLI.

### The person's own files

When the brief attaches videos, or the intent points at files or a folder on this machine (a path such as
\`~/Videos/...\`, \`/home/...\` or a \`file://\` URL), those files are the
person's own and are the footage, stills or audio for this video. Use them
without asking — the footage setting above applies only to what you source
yourself, and a clip of the person's is never "footage you may not use".
Read them where they are; never move or edit the originals.

Bring each clip in with:

${ROOT_HELPER} import "<path to their clip>" --out assets/video/clip1.mp4

It copies and re-encodes the clip so the browser can seek it (index at the
front, a keyframe every second; size, frame rate, length and audio kept).
Clips as cameras and generators save them freeze frames in the render and can
stall \`hyperframes check\`; do not \`cp\` a clip into \`assets/\`. The clip's
own audio is kept: when it carries a character's voice, use it rather than
synthesising one. For the words spoken in a clip and when each is said:

${ROOT_HELPER} transcribe assets/video/clip1.mp4

It writes \`assets/video/clip1.words.json\`, timed in seconds from the start of that
clip, and prints the lines. Cut on them and time captions from them; captions show what
was said, never a tidied version. It hears English and most European languages; for
another, ask for the text or leave the captions off that clip. Copy their stills and audio files into \`assets/\` as they are.

If a chosen provider fails, do not reach for a paid one. Retry it, then fall
back within the free set (Pollinations → Openverse for images; MusicGen →
Openverse for music; any footage source → animated stills), and say in your
summary which provider actually produced each asset and why you switched.

Synthesised voice lines are cached by text, voice and speed, so regenerating an
unchanged line is instant — there is no need to work around re-running it.
`;
}

/** What a 3D story's session needs to know in place of frames and workers (ADR-0029). */
const STORY_RULES = `The story is set in \`world/\`: its characters, places and things, with Blender code for how they look
(\`${WORLD_GUIDE}\`). What happens comes from one file you write, \`${EPISODE}\`. The platform writes
\`STORYBOARD.md\`, \`index.html\`, the captions and the frames from it, places the voices and
the music, moves the characters, and draws the shots. Never edit the files it writes: your changes
would be overwritten. Do not run Blender yourself: \`${STORY_TOOL} world\` draws your designs. Do the work yourself, with no sub-agents.

\`${STORY_TOOL} check\` says what is wrong with the shot list, and \`${STORY_TOOL} stills\`
draws a picture of every shot that changed. Look at the pictures: a list that passes can still look wrong.
If there is a \`series/\` folder, \`series/so-far.json\` is what happened in the earlier episodes, and it is true.`;

/** The same, for a 3D film (ADR-0038). */
const FILM_RULES = `The film is \`film.json\`, which says what is in each shot and when, and Blender code that builds each one:
\`film/shots/<id>.py\`, with what several shots share in \`film/parts/\`. The platform writes \`STORYBOARD.md\`, \`index.html\`,
the captions and the frames, places the voices and the music, and draws the shots. Never edit the files it writes: your
changes would be overwritten. Do not run Blender yourself, and do the work yourself, with no sub-agents.

\`${STORY_TOOL} check\` says what is wrong, and \`${STORY_TOOL} stills\` draws a picture of every shot that changed.
Look at the pictures: code that runs can still look wrong.`;

const drawnGuide = (spec: Pick<VideoSpec, "workflow">): string => (isFilm(spec) ? `\`${FILM_GUIDE}\`` : spec.workflow === "anime-story" ? `\`${STORY_GUIDE}\` and \`${ANIME_GUIDE}\`` : `\`${STORY_GUIDE}\``);
const drawnRules = (spec: Pick<VideoSpec, "workflow">): string => (isFilm(spec) ? FILM_RULES : STORY_RULES);
const drawnName = (spec: Pick<VideoSpec, "workflow">): string => (isFilm(spec) ? "a **3D film**" : spec.workflow === "anime-story" ? "an **anime episode**" : "a **3D story**");

/** The instruction that drives the unattended authoring session. */
export function buildAgentPrompt(
  spec: VideoSpec,
  slug: string,
  existing?: string,
  interactive = false,
  decisions?: string,
  revision?: { notes: string; version: number },
): string {
  const { width, height } = ASPECTS[spec.aspect];

  const resume = existing
    ? `

## This is a CONTINUATION — work already exists

A previous run on this project stopped before finishing. Its output is on disk
and is **yours to reuse**:

${existing}

Everything above is established fact, read off the project this run inherits.
**Do not survey the project to confirm it.** A continuation that re-reads every
frame to rebuild the picture spends its budget learning what it was just told;
open a file when you are about to change it, and not before.

Do not regenerate anything listed above — re-running capture, voiceover or music
wastes the budget that ran out last time. Rebuild an artefact only if you open it
and find it genuinely unusable, and say so in the log when you do.

Your priority is to reach a rendered MP4. Go straight to the first step that is
still missing and spend the budget there.`
    : "";

  // A revision replaces the whole "produce a video" framing: the video exists,
  // and the job is to change specific things about it without disturbing the
  // rest. Saying so up front stops the agent re-running the whole workflow.
  if (revision) {
    const brand = kitSection(spec);
    return `You are making a **revision** to a video that is already finished and rendered.

The working directory is the HyperFrames project "${slug}" (${width}x${height}).
It has a complete composition and a rendered MP4 in \`renders/\`. This is
version ${revision.version}.

## What the client wants changed

${revision.notes}
${brand ? `\n${brand}\n` : ""}
## How to do it

${isDrawn(spec) ? `This is ${drawnName(spec)}. Read ${drawnGuide(spec)} first.

${drawnRules(spec)}

A shot you do not change is not drawn again; a full-quality shot takes many minutes, so change only what the notes ask for.

` : ""}1. Read \`STORYBOARD.md\` and \`index.html\` to map each timestamp to the
   frame that is on screen at it. \`index.html\` holds the real timing in
   \`data-start\` / \`data-duration\`; the frame named in each note above was
   resolved from it, so trust it.
2. Make the **smallest change that satisfies each note.** Do not redesign
   anything that was not criticised, do not re-record voiceover that no note
   mentions, and do not re-capture the site.
3. If a note is ambiguous or you believe it would hurt the video, ${
      interactive
        ? "use `mcp__studio__ask_user` rather than guessing"
        : "make the most conservative reading of it and say what you assumed"
    }.
4. If a change alters timing, re-check that the audio still lines up and that
   the root \`data-duration\` still matches the content.
5. Do not run check or render. When you reply, the platform runs both; if check
   finds a problem you will be given it to fix, and then it renders.

Do not regenerate assets that already exist unless a note requires it. If a
note does require new media, source it with the commands below — the same free
providers this video was built from.

${describeMedia(spec)}

When every note is addressed, reply with one line per note saying what you
changed.`;
  }

  const told = isDrawn(spec);
  const opening = interactive
    ? "You are producing a finished video end to end, consulting the person who commissioned it at the points below."
    : "You are producing a finished video end to end, unattended.";

  const settled = decisions
    ? `

## Decisions already settled

These were answered on a previous run. They are final — do not ask them again:

${decisions}`
    : "";

  return `${opening}${resume}${settled}

The working directory is an initialised HyperFrames project named "${slug}"
(${width}x${height}). \`BRIEF.md\` is already written and is the **confirmed
intent** for this run.

## How this run works

The platform drives this video **one stage at a time**. You will be asked for
exactly one stage, and the next instruction arrives only once the platform has
checked that the stage's artifact is really there and really valid.

1. ${
    told
      ? `Read ${drawnGuide(spec)} first, not the HyperFrames skills: this video is ${drawnName(spec)}. ${workflowGuide(spec.workflow)}`
      : `Read the \`/hyperframes\` skill first — it is the mandatory entry point and
   routes to the owning workflow. \`BRIEF.md\` names the workflow to use:
   **${spec.workflow}**. ${workflowGuide(spec.workflow)}`
  }
2. Skip the intent-capture / brief-confirmation step. The brief is already
   confirmed; do not re-ask its questions. Skip the skill's install step too
   (\`npx hyperframes skills update\`): the skills and the CLI are installed
   and pinned for this run, and updating them is refused. Wherever a skill
   writes \`npx hyperframes <command>\`, run \`npx --yes ${hyperframes} <command>\`
   — the version the platform checks and renders with. A bare
   \`npx hyperframes\` installs the newest release, and any other version is refused.
3. **Do the stage you are asked for, and stop.** Do not run ahead into later
   stages — work done out of order is not credited, and a stage you skip past
   will simply be asked for again.
4. End each stage by replying with a short plain-language summary of what you
   produced. At the gated stages that summary is what a person signs off, so
   write it for them, not for a log.

You do not run \`npm run check\` or \`npm run render\` yourself — the platform
runs both, and hands you anything check reports, grouped by file, so you can fix
it. The run is finished when the platform says so.

${told ? drawnRules(spec) : `You are the **orchestrator**, not the frame author. At the frames stage the
platform builds one packet per frame and you dispatch one \`frame-worker\`
sub-agent per frame, in parallel — the instruction for that stage spells it
out. A check finding inside a frame file goes back to a fresh worker for that
frame, with the finding in its dispatch context.`}

To learn what is on the timeline, run \`npx --yes ${hyperframes} timeline --json\` rather
than reading \`index.html\` and every frame file; it costs a fraction of the
tokens and cannot be out of date.

${describeMedia(spec)}
## ${interactive ? "Working with the person who commissioned this" : "Decisions"}
${
  interactive
    ? `
You have two tools for involving them. Use them — a video built on a wrong
assumption wastes far more than a question does.

- \`mcp__studio__ask_user\` — when a decision would **materially change the
  finished video** and the brief does not settle it. Good reasons to ask: the
  visual approach for the hero beat, which of several angles the story takes,
  a factual claim you cannot verify, a tone call the brief leaves open. Offer
  2-4 concrete options with honest trade-offs. Ask early, while a change is
  still cheap. Do **not** ask about things the brief already answers, or about
  small craft decisions that are yours to make.

- \`mcp__studio__propose_length\` — when the material does not fit the brief's
  length and cutting it would hurt. This is the only way to change the length:
  the platform checks the video against its own record, not against BRIEF.md, so
  an answer to \`ask_user\` or an edit to the brief does not move the target.

You do **not** need to ask for the fixed sign-off points. The platform opens
those gates itself — after the script, ${told && !isFilm(spec) ? "after the design of new characters and places, " : ""}after the storyboard,${told ? "" : " after the\nfirst two frames of a longer video,"} and before the render — using your end-of-stage summary as what it puts in front of them. If
they ask for changes, you will be told, and the run stays on that stage until
they are happy.

- \`mcp__studio__request_review\` — available if you want sign-off on something
  the fixed gates do not cover. You will rarely need it.

They may also send you a note mid-run. Treat it as direction from the client:
act on it, and say what you changed.

Budget your questions — aim for at most three \`ask_user\` calls across the run.
`
    : `
- **Never ask the user anything.** There is no human watching. Where the brief
  is silent, make a decisive, well-reasoned choice and note it in the brief's
  Notes section.`
}

## Rules for this run

${told ? "" : `- Write \`SCRIPT.md\` and \`STORYBOARD.md\` before authoring frames — the
  platform reports progress from those files.
- Put frame compositions in \`compositions/frames/\` so each one is tracked.
`}- Do not start a foreground preview server. If you need to inspect the
  composition, use \`npx --yes ${hyperframes} snapshot\` or
  \`npx --yes ${hyperframes} preview --background\` and stop it before you finish.
- Everything must be deterministic: no \`Date.now()\`, no \`Math.random()\`, no
  network fetches at render time.
- Stay inside this project directory. Files the brief points to elsewhere are
  yours to read, never to change.

When the render exists, reply with a two-line summary: the video's through-line,
and the output path.`;
}
