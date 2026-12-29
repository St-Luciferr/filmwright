import fs from "node:fs";
import path from "node:path";
import { runCheck } from "./check";
import type { RunClock } from "./clock";
import { ROOT, config, hyperframes } from "./config";
import { normaliseGsap, projectGsap, gsapUrl } from "./gsap";
import { designNotes, designProblems, voiceOverruns } from "./design";
import { runJudge } from "./judge";
import { durationTolerance, offLength } from "./length";
import { renderVideo } from "./logo";
import { readTimeline, isFrame } from "./timeline";
import { captionPlace, textAreaFor } from "./caption-place";
import { castInstruction, castLine, sheetLeftIn, sheetProblem } from "./character";
import { LOOK_FRAMES, approvedLook, hasLookCheck, lookSettled } from "./look";
import { MEMORY, memoryInstruction, seriesBrief, soFar } from "./series";
import { ANIME_GUIDE, FILM_GUIDE, STORY_GUIDE, STORY_TOOL, isDrawn, isFilm, isStory, memoryProblem, prepareStory, readStory, stills, storyProblem, worldProblem } from "./story3d";
import { WORLD_DIR, WORLD_GUIDE, readWorld } from "./world";
import { missingTracks, silentRender, trackInstruction } from "./tracks";
import { ASPECTS, STAGES, VOICES, type Job, type Stage } from "./types";
import {
  FRAME_WORKER,
  PACKETS_DIR,
  assembleScript,
  buildFramePackets,
} from "./workers";

/**
 * The staged workflow, as a contract the engine enforces.
 *
 * Before this file the flow lived in the prompt: the agent was told to run the
 * workflow in order, to call `request_review` "exactly three times", and to run
 * `npm run check` before rendering. Nothing verified any of it. Measured across
 * the first 30 runs, 23 of 66 mandated review gates actually fired, and seven
 * resumed runs rendered a finished video having fired none at all.
 *
 * So the order, the artifacts and the gates moved here. Each stage declares
 * what has to be true before it starts, what it must produce, and what makes
 * that output valid. The pipeline walks this plan; the agent is asked for one
 * stage at a time and cannot skip ahead, because the next instruction is not
 * sent until the current stage's artifact passes its validator.
 */

/** Everything a contract needs to decide about a stage. */
export type StageContext = {
  job: Job;
  projectDir: string;
  /** Aborted on cancellation or timeout; engine-run stages must honour it. */
  signal: AbortSignal;
  log: (message: string) => void;
  /** The run's time limit, stopped while the machine draws a 3D story. */
  clock?: Pick<RunClock, "pause" | "resume">;
};

/** What an engine-run stage did. */
export type StageRun = {
  ok: boolean;
  /** Shown in the log, and handed to the agent when `ok` is false. */
  detail: string;
  /**
   * Model spend the engine incurred running this stage outside the agent
   * session (the visual judge). The session's own total never includes it.
   */
  costUsd?: number;
};

export type StageContract = {
  stage: Stage;
  /**
   * Whether this stage is part of the plan for this job. A job with no
   * narration and no music has nothing for `media` to do.
   */
  applies: (job: Job) => boolean;
  /**
   * What to ask the agent for. Absent on stages the engine performs itself,
   * which is what makes them evidence rather than narration.
   *
   * May be async: a stage that needs something prepared on disk before the
   * agent starts (the frame packets, ADR-0016) does that here.
   */
  instruct?: (ctx: StageContext) => string | Promise<string>;
  /** Performed by the engine instead of the agent. */
  run?: (ctx: StageContext) => Promise<StageRun>;
  /**
   * Why this stage is not finished, or null when it is. This is the gate on
   * advancing — the next stage's instruction is not sent until it returns null.
   */
  validate: (ctx: StageContext) => string | null;
  /** Ask a person to sign this stage off before the plan moves on. */
  gateAfter?: boolean;
  /** The look check (`look.ts`): part of `frames`, with a gate of its own. */
  look?: boolean;
  /** The design of a 3D story's characters and places: part of `storyboard`, with a gate of its own. */
  world?: boolean;
  /** Ask a person to sign off before this stage runs at all. */
  gateBefore?: boolean;
  /** Done by the engine before that question, so that it shows the work as it now is. */
  prepare?: (ctx: StageContext) => Promise<StageRun>;
  /**
   * Ask for this stage even when its artifact already validates. A revision
   * starts from a finished project, where every artifact does.
   */
  always?: boolean;
};

const read = (projectDir: string, file: string): string | null => {
  try {
    return fs.readFileSync(path.join(projectDir, file), "utf8");
  } catch {
    return null;
  }
};

const filesIn = (projectDir: string, dir: string, exts: string[]): string[] => {
  try {
    return fs
      .readdirSync(path.join(projectDir, dir))
      .filter((f) => exts.some((e) => f.endsWith(e)))
      .sort();
  } catch {
    return [];
  }
};

/**
 * A document is only "written" if there is something in it. `existsSync` was
 * the old test, and an empty file passed it.
 */
function requireDocument(
  projectDir: string,
  file: string,
  minChars: number,
): string | null {
  const body = read(projectDir, file);
  if (body === null) return `\`${file}\` does not exist yet.`;
  if (body.trim().length < minChars) {
    return `\`${file}\` exists but is essentially empty (${body.trim().length} characters). Write it properly.`;
  }
  return null;
}

/** How many frames STORYBOARD.md plans. */
export function plannedFrames(projectDir: string): number | null {
  const text = read(projectDir, "STORYBOARD.md");
  if (text === null) return null;
  const matches = text.match(/^#{2,3}\s+(?:frame\s+)?\d+/gim);
  return matches ? matches.length : null;
}

/**
 * The frame blocks as the packet builder will see them.
 *
 * Same split as `frame-packets/build.mjs`: an H2 that starts with `Frame`.
 * Looser headings count for progress (`plannedFrames`) but cannot be fanned
 * out, so the storyboard validator holds them to this shape.
 */
export function storyboardBlocks(
  projectDir: string,
): { heading: string; block: string }[] {
  const text = read(projectDir, "STORYBOARD.md");
  if (text === null) return [];
  const matches = [...text.matchAll(/^## Frame\s+([^\n]+)$/gm)];
  return matches.map((m, i) => ({
    heading: m[1]!.trim(),
    block: text.slice(m.index, matches[i + 1]?.index ?? text.length),
  }));
}

const field = (block: string, key: string): string | undefined =>
  block.match(new RegExp(`^\\s*[-*]?\\s*${key}:\\s*(.+)$`, "mi"))?.[1]?.trim();

/** Each frame's storyboard block, keyed by its `src:`. */
export function blocksBySrc(projectDir: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const { block } of storyboardBlocks(projectDir)) {
    const src = field(block, "src");
    if (src) out.set(src, block);
  }
  return out;
}

/**
 * Why the storyboard cannot be split into frame packets, or null when it can.
 *
 * Every `## Frame` block needs a `src:` pointing into `compositions/frames/`
 * (that is the frame's id, file name and timeline reference, all at once) and
 * a `duration:`. Without `src` the packet builder throws; without `duration`
 * the worker has no shot length to build to.
 */
export function storyboardProblems(projectDir: string): string | null {
  const blocks = storyboardBlocks(projectDir);
  if (!blocks.length) {
    return (
      "`STORYBOARD.md` has no `## Frame NN — Title` headings. The platform splits " +
      "frames on exactly that heading shape (an H2 beginning with `Frame`), so use it " +
      "for every frame."
    );
  }
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const { heading, block } of blocks) {
    const src = field(block, "src");
    const duration = field(block, "duration");
    const wants: string[] = [];
    if (!src) wants.push("`src:`");
    else if (!/^compositions\/frames\/[^\s/]+\.html?$/i.test(src)) {
      wants.push(`a \`src:\` under \`compositions/frames/\` (got \`${src}\`)`);
    } else if (seen.has(src.toLowerCase())) {
      wants.push(`a unique \`src:\` (\`${src}\` is used twice)`);
    } else seen.add(src.toLowerCase());
    if (!duration) wants.push("`duration:`");
    if (wants.length) missing.push(`Frame ${heading} needs ${wants.join(" and ")}`);
  }
  if (!missing.length) return null;
  return (
    `${missing.join("; ")}. Each frame block must carry \`- src: compositions/frames/NN-slug.html\` ` +
    "and `- duration: Ns` as metadata bullets under its heading — the platform builds " +
    "one worker packet per frame from them."
  );
}

/** Authored frame files that `index.html` never places. */
export function orphanFrames(projectDir: string): string[] {
  const authored = filesIn(projectDir, "compositions/frames", [".html"]);
  const placed = new Set(
    readTimeline(projectDir)
      .map((c) => (c.src ? path.basename(c.src) : null))
      .filter(Boolean) as string[],
  );
  return authored.filter((f) => !placed.has(f));
}

/** Total runtime of the wired timeline, or null when nothing is wired. */
export function timelineSeconds(projectDir: string): number | null {
  const frames = readTimeline(projectDir).filter(isFrame);
  if (!frames.length) return null;
  return Math.max(...frames.map((c) => c.start + c.duration));
}

/** What STORYBOARD.md's `duration:` lines add up to, or null when one is not a number. */
export function storyboardSeconds(projectDir: string): number | null {
  const blocks = storyboardBlocks(projectDir);
  if (!blocks.length) return null;
  let total = 0;
  for (const { block } of blocks) {
    const seconds = field(block, "duration")?.match(/^[`*~\s]*(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)?\b/i);
    if (!seconds) return null;
    total += Number(seconds[1]);
  }
  return total;
}

/**
 * The runtime a stage is being held to the brief on, and the complaint, or null.
 *
 * Checked at the storyboard as well as on the finished timeline. It used to be
 * checked only on the timeline, after the voice and every frame had been paid
 * for. Once a timeline is wired it is the truth, and the plan's numbers are not
 * held against it: the voice moves them.
 */
export function lengthProblem(
  stage: Stage,
  job: Job,
  projectDir: string,
): { actual: number; target: number; problem: string } | null {
  const target = job.spec.seconds;
  if (target === "auto") return null;
  const wired = timelineSeconds(projectDir);
  const actual = stage === "storyboard" && wired === null ? storyboardSeconds(projectDir) : stage === "check" ? wired : null;
  if (actual === null || !offLength(actual, target)) return null;
  const what = stage === "storyboard" ? "The storyboard's durations add up to" : "The wired timeline runs";
  return {
    actual,
    target,
    problem:
      `${what} ${actual.toFixed(1)}s against a ${target}s brief ` +
      `(tolerance ±${durationTolerance(target).toFixed(1)}s). Adjust the frame durations to land on target.`,
  };
}

const VOICE_EXTS = [".wav", ".mp3"];

export const textArea = (job: Job): string => textAreaFor(job.spec);

export const WORKFLOW: StageContract[] = [
  // scaffold and brief are produced by the engine before the session opens
  // (`hyperframes init` and `buildBrief`), so they are already deterministic
  // and are not part of the agent-driven plan.
  {
    stage: "script",
    applies: () => true,
    instruct: ({ job }) =>
      `Write \`SCRIPT.md\` for this video — and only that.

Work to the brief: ${
        job.spec.seconds === "auto"
          ? "no fixed length (let the material decide how long it runs)"
          : `${job.spec.seconds}s (the finished timeline must land within
${durationTolerance(job.spec.seconds).toFixed(1)}s of that)`
      }, ${job.spec.workflow}, aimed at ${
        job.spec.audience ?? "the audience named in BRIEF.md"
      }.${
        job.spec.narration
          ? " It is narrated, so the spoken lines are the spine — write them as they will be said aloud."
          : " There is no narration, so write the on-screen beats rather than spoken lines."
      }

${job.spec.clips?.some((c) => c.kind === "document") ? "The person attached a script or a plan: read all of it first, and work from it as BRIEF.md says.\n\n" : ""}Open the file with \`# \` and the video's title: two to eight words a viewer
would recognise it by, not the project's name or its format.

Do not write the storyboard, author frames, or generate any media yet. When the
script is written, reply with a short plain-language summary of what it says and
the through-line it follows — that summary is what a person signs off.`,
    validate: ({ projectDir }) => requireDocument(projectDir, "SCRIPT.md", 200),
    gateAfter: true,
  },
  {
    stage: "storyboard",
    applies: () => true,
    instruct: ({ job }) =>
      `Now write \`STORYBOARD.md\` — and only that.

Break the approved script into frames, in the storyboard format the workflow
skill defines (\`storyboard-format.md\`). Head each frame \`## Frame NN — Title\`
and give it metadata bullets — at least:

- \`src: compositions/frames/NN-slug.html\` (the file a worker will write; unique per frame)
- \`duration: Ns\`
- \`scene:\` (one line, what is on screen) and \`voiceover:\` (the spoken line, or none)
- \`transition_in:\`, \`handoff_out:\`/\`handoff_in:\` where the skill asks for them

${
        job.spec.seconds === "auto"
          ? "The length is open, so size each frame to its content — its spoken line, or the time a viewer needs to read it."
          : `The durations must sum to ${job.spec.seconds}s within
${durationTolerance(job.spec.seconds).toFixed(1)}s — the platform checks this as soon as you reply.`
      }
The platform splits this file on the \`## Frame\` headings to build one worker packet
per frame, so a frame without \`src:\` cannot be built.

${textArea(job)}
Plan every position inside that area. Text on a band, card or button needs the shape
placed there too: a worker that has to move the text will otherwise break the layout.

Do not author frame compositions or generate media yet. When it is written,
reply with a summary of the frame breakdown for sign-off.`,
    validate: ({ projectDir, job }) => {
      const missing = requireDocument(projectDir, "STORYBOARD.md", 200);
      if (missing) return missing;
      return storyboardProblems(projectDir) ?? lengthProblem("storyboard", job, projectDir)?.problem ?? null;
    },
    gateAfter: true,
  },
  {
    stage: "media",
    // Sourcing media before the frames means a frame can be authored against
    // the real asset and its real duration, instead of a guess it has to be
    // rebuilt around later.
    applies: (job) => job.spec.narration || job.spec.music,
    instruct: ({ job }) => {
      const wants = [
        job.spec.narration && "the voiceover for every spoken line",
        job.spec.music && "a music bed",
      ].filter(Boolean);
      return `Now source the media — ${wants.join(" and ")}. Only that.
${
        job.spec.narration && job.spec.music
          ? "\nThe two do not depend on each other: start the music in the same message as the first\nvoice line, so one is not waiting on the other.\n"
          : ""
      }
Use the free providers named in the brief. Do not author frame compositions
yet. When the media is on disk, reply with what you generated.`;
    },
    validate: ({ projectDir, job }) => {
      const problems: string[] = [];
      if (job.spec.narration && !filesIn(projectDir, "assets/voice", VOICE_EXTS).length) {
        problems.push("`assets/voice/` has no audio, but this video is narrated");
      }
      if (job.spec.music && !filesIn(projectDir, "assets/bgm", VOICE_EXTS).length) {
        problems.push("`assets/bgm/` has no music, but the brief asks for it");
      }
      return problems.length ? `${problems.join("; ")}.` : null;
    },
  },
  {
    stage: "frames",
    look: true,
    applies: hasLookCheck,
    instruct: async ({ job, projectDir, signal, log }) => {
      const packets = await buildFramePackets(projectDir, signal, log);
      const { width, height } = ASPECTS[job.spec.aspect];
      return `Before the whole video is built, the person sees what it will look like. Build **${LOOK_FRAMES} frames only**.

${packets.ok ? packets.detail : `The packets could not be built. Fix the storyboard first:\n\n${packets.detail}`}

Choose the frame that best shows what the viewer looks at for most of the video, and the
one that looks least like it. Not a title card or an end card, unless there is nothing else.

${castInstruction(projectDir, job.spec, { sheet: true })}${dispatchInstruction(packets.frames, { projectDir, width, height, captions: textArea(job), assemble: null, look: true, cast: castLine(projectDir, job.spec) })}`;
    },
    validate: ({ job, projectDir }) => {
      if (lookSettled(projectDir, plannedFrames(projectDir))) return null;
      const built = filesIn(projectDir, "compositions/frames", [".html"]).length;
      if (built < LOOK_FRAMES) return `${built} of the ${LOOK_FRAMES} frames for the look check are built.`;
      return sheetProblem(projectDir, job.spec) ?? placementProblem(projectDir);
    },
  },
  {
    stage: "frames",
    applies: () => true,
    // The engine builds the packets before asking (ADR-0016): the orchestrator
    // starts with `.hyperframes/frame-packets/` on disk and is told to dispatch,
    // which is the step the previous instruction left out — and the step every
    // run since 18 September skipped.
    instruct: async ({ job, projectDir, signal, log }) => {
      const packets = await buildFramePackets(projectDir, signal, log);
      const { width, height } = ASPECTS[job.spec.aspect];
      const assemble = assembleScript(job.spec.workflow);
      const captions = textArea(job);
      const tracks = trackInstruction(job.spec);
      const approved = approvedLook(projectDir);
      const cast = castInstruction(projectDir, job.spec);
      const left = packets.frames.filter((id) => !approved.includes(id));

      if (!packets.ok) {
        return `Now the frames. The platform tried to build the per-frame worker packets and could not:

${packets.detail}

Fix that first — it is a storyboard problem, not a frame problem. Then build the
packets with the command above and continue with the dispatch below.

${cast}${dispatchInstruction(left, { projectDir, width, height, captions, assemble, tracks, approved, cast: castLine(projectDir, job.spec) })}`;
      }

      return `Now author the frames — ${approved.length ? `the remaining ${left.length}` : `all ${left.length} of them`} — by **dispatching one worker per frame**. Do not write frame files yourself.

${packets.detail}.

${cast}${dispatchInstruction(left, { projectDir, width, height, captions, assemble, tracks, approved, cast: castLine(projectDir, job.spec) })}`;
    },
    validate: ({ projectDir }) => {
      const planned = plannedFrames(projectDir);
      const authored = filesIn(projectDir, "compositions/frames", [".html"]).length;
      if (!authored) return "No frame compositions have been authored yet.";
      if (planned && authored < planned) {
        return `Only ${authored} of the ${planned} frames in STORYBOARD.md are authored.`;
      }
      const orphans = orphanFrames(projectDir);
      if (orphans.length) {
        return (
          `${orphans.length} frame(s) are authored but not placed on the timeline in ` +
          `index.html: ${orphans.join(", ")}. Wire them up — an unplaced frame does not render.`
        );
      }
      return sheetLeftIn(projectDir);
    },
  },
  {
    stage: "check",
    applies: () => true,
    // Run by the engine, not asked of the agent. This is the stage that was
    // previously inferred from a regex over Bash commands and then set to
    // "done" unconditionally after a successful render — so "check passed"
    // could mean check never ran. Now it means the engine ran it.
    // Run with the flags that catch what agent-authored video gets wrong, and
    // handed back as findings grouped by file (ADR-0017), not a log tail.
    run: async ({ job, projectDir, signal, log }) => {
      const result = await checkProject(job, projectDir, signal, log);
      if (!result.ok) return { ok: false, detail: result.detail };
      // Craft notes that are reported, never failed (see design.ts for the
      // calibration that put them on this side of the line).
      const notes = designNotes(projectDir);
      if (notes) log(`Design notes: ${notes}`);

      // Only once geometry is clean does a model look at the frames: a blind
      // reviewer comparing each still to its storyboard block. A failure goes
      // back to the orchestrator as a per-frame change list; the round cap and
      // "could not run" both fall through to the human gate.
      if (config.judge) {
        const { width, height } = ASPECTS[job.spec.aspect];
        const judged = await runJudge(projectDir, {
          canvas: `${width}x${height}`,
          captions: captionPlace(job.spec),
          blocks: blocksBySrc(projectDir),
          signal,
          log,
        });
        if (!judged.ok) return { ok: false, detail: judged.detail, costUsd: judged.costUsd };
        return { ok: true, detail: result.detail, costUsd: judged.costUsd };
      }
      return { ok: true, detail: result.detail };
    },
    validate: ({ projectDir, job }) => {
      const orphans = orphanFrames(projectDir);
      if (orphans.length) {
        return `Frames authored but never placed on the timeline: ${orphans.join(", ")}.`;
      }
      const runtime = timelineSeconds(projectDir);
      if (runtime === null) return "`index.html` has no frames on its timeline.";
      // Here and not in `frames`, so a resumed run is asked for the missing
      // track instead of being told to build every frame again. Revisions are
      // not held to it: a client may ask for the captions or music to go.
      const tracks = missingTracks(projectDir, job.spec);
      if (tracks) return tracks;
      // Deterministic craft checks, before anything model-based: a voice line
      // longer than its frame, and fonts the design spec does not declare or
      // that do not ship with the project.
      const voice = voiceOverruns(projectDir);
      if (voice) return voice;
      const design = designProblems(projectDir);
      if (design) return design;
      return lengthProblem("check", job, projectDir)?.problem ?? null;
    },
  },
  {
    stage: "render",
    applies: () => true,
    // Performed by the engine's renderer. The gate in front of it is the one
    // the prompt used to ask for and never got.
    gateBefore: true,
    run: async ({ projectDir, job, signal, log, clock }) => {
      const result = await renderVideo(projectDir, job.spec, log, signal, clock);
      if (!result.ok) {
        return { ok: false, detail: result.error ?? "The render produced no mp4." };
      }
      const silent = result.output && silentRender(projectDir, result.output);
      if (silent) return { ok: false, detail: silent };
      return { ok: true, detail: `Rendered ${path.basename(result.output ?? "")}` };
    },
    validate: () => null,
  },
];

/**
 * A 3D story (ADR-0029). The AI writes the words, the voices and a shot list;
 * the engine turns that into the storyboard, the timeline and the pictures. The
 * voices come before the shots, because the acting is timed to them.
 */
export const STORY_WORKFLOW: StageContract[] = [
  {
    ...WORKFLOW.find((c) => c.stage === "script")!,
    instruct: ({ job, projectDir }) => {
      const { seconds } = job.spec;
      const past = seriesBrief(projectDir);
      return `${past ? `${past}\n\n` : ""}Read ${guides(job)} in full first: ${job.spec.workflow === "anime-story" ? "they say" : "it says"} who and what can be on screen, and what they can do. ${worldLine(job)} Then write \`SCRIPT.md\`, and only that.${job.spec.clips?.some((c) => c.kind === "document") ? " The person attached a script or a plan: read all of it first, and tell that story, as BRIEF.md says." : ""}

Open with \`# \` and the title: two to eight words a viewer would recognise. Then the cast, one line
each: who they are, what they want, how they look and sound. Then the story, shot by shot: the place,
what happens, and each spoken line with its speaker${job.spec.narration ? "" : ". Nobody speaks in this one: tell it with what they do"}.

${seconds === "auto" ? "There is no fixed length: let the story decide." : `It runs ${seconds}s, within ${durationTolerance(seconds).toFixed(1)}s. A shot is usually 3 to 7 seconds, and a spoken line takes about a second for every two and a half words.`}
Somebody wants something, something is in the way, and it ends differently from how it began. Write only
what the guide can show. If the brief asks for something it cannot, tell the nearest story it can and say so.

Do not record anything or write shots yet. Reply with a short plain-language summary of the story: that is what a person signs off.`;
    },
  },
  {
    stage: "storyboard",
    world: true,
    applies: () => true,
    instruct: ({ job, projectDir }) => {
      const known = readWorld(path.join(projectDir, WORLD_DIR)).world;
      const anime = job.spec.workflow === "anime-story";
      const how = `Follow \`${WORLD_GUIDE}\`${anime ? ` and \`${ANIME_GUIDE}\`: read both` : ": read it"} in full first. \`${STORY_TOOL} world\` checks the designs and draws a sheet of each;
allow the command ten minutes. Look at every sheet, fix what is wrong and draw it again: two or three rounds is normal.`;
      if (job.spec.world && job.spec.world.id !== "new" && known) {
        return `This story continues in the world **${job.spec.world.name}**, in \`world/world.json\`. Its people and places stay as they are.

Does the script need a character, a place, a thing or a gesture that is not there? Add only that, in the same style. ${how}

If nothing is missing, change nothing and say so in one line. Do not record anything or write shots yet.`;
      }
      return `Now design the world of this story: its characters, its places, and the things and gestures that are its own. Only that.

${how}

Make what the script needs and no more: usually two to four characters, one to three places, a few things. Make them
this story's own: people should know the video from one frame of it.${anime ? `
This is an anime: \`world/world.json\` starts with \`"style": "anime"\`. Every character is original, never one from a show or a film.` : ""}

Reply with a short plain-language summary of who and where: the person approves it beside the pictures, and the
next episodes are made with the same ones.`;
    },
    validate: ({ projectDir }) => worldProblem(projectDir),
    gateAfter: true,
  },
  {
    ...WORKFLOW.find((c) => c.stage === "media")!,
    instruct: ({ job }) => `Now record the sound. Only that.

${[
      job.spec.narration &&
        `- **Voices**: one file for every spoken line, \`assets/voice/01.wav\`, \`02.wav\`… in the order they are said, with ` +
          "`--frame 1`, `--frame 2`… to match and `--caption` for the text as it should be read. Give each character a voice of their own " +
          "with `--voice`, and keep it to them for the whole video. Somebody with a `voice` in `world/world.json` always speaks with that one; write the voice of everybody new there too, so that they sound the same in the next episode." + (job.spec.providers?.voiceId ? ` The main character speaks with \`${job.spec.providers.voiceId}\`, which the person chose.` : "") + (voicesToChoose(job) ? ` The voices: ${voicesToChoose(job)}.` : ""),
      job.spec.music && "- **Music**: one bed for the whole video in `assets/bgm/`. The platform places it and sets its level.",
      "- **Sounds**: the few that matter, in `assets/sfx/`.",
    ].filter(Boolean).join("\n")}

Reply with what you made, and how long each line runs.`,
    validate: (ctx) => {
      const missing = WORKFLOW.find((c) => c.stage === "media")!.validate(ctx);
      if (missing || !ctx.job.spec.narration) return missing;
      const changed = voicesChanged(ctx.projectDir);
      if (changed) return changed;
      const timed = new Set(
        ((JSON.parse(read(ctx.projectDir, "audio_meta.json") ?? "{}") as { voices?: { path?: string; words?: unknown[] }[] }).voices ?? [])
          .filter((v) => v.words?.length)
          .map((v) => path.basename(v.path ?? "")),
      );
      const without = filesIn(ctx.projectDir, "assets/voice", VOICE_EXTS).filter((f) => !timed.has(f));
      return without.length ? `These lines have no word times, which the mouths need: ${without.join(", ")}. Record them again with \`--frame\`, a different number for each.` : null;
    },
  },
  {
    stage: "storyboard",
    applies: () => true,
    instruct: ({ job, projectDir }) => `Now direct it: write \`episode.json\`, in the format of ${guides(job)}. Only that; the platform
writes \`STORYBOARD.md\`, \`index.html\` and the captions from it, and draws every shot.

1. Write the whole shot list, then \`${STORY_TOOL} check\`. It says what does not work, in words.
2. \`${STORY_TOOL} stills\` draws a picture of every shot, about ten seconds each: allow the command ten minutes. Look at each one. Is the
   right person in frame, doing the right thing, with the right face? Is the hand where it should be?
   \`${STORY_TOOL} still shot-03 --at 2.5\` shows another moment: use it for a walk, a handover, a surprise.
3. Fix what is wrong and look again. The platform does not move on until every shot has a current picture.
${soFar(projectDir) ? `\n${memoryInstruction(projectDir)}\n` : ""}
${job.spec.seconds === "auto" ? "" : `The shots must add up to ${job.spec.seconds}s, within ${durationTolerance(job.spec.seconds).toFixed(1)}s; the platform checks.\n\n`}Reply with a summary of the shots for the person who signs off. They see the pictures beside it.`,
    validate: ({ job, projectDir }) => {
      const problem = storyProblem(projectDir, job.spec);
      if (problem) return problem;
      const { story: told } = readStory(projectDir, job.spec);
      const unseen = stills(projectDir, told!).flatMap((s, i) => (s ? [] : [told!.shots[i]!.id]));
      if (unseen.length) return `Nobody has looked at ${unseen.join(", ")} as it is now. Run \`${STORY_TOOL} stills\`, look at each picture, and fix what is wrong.`;
      return (job.appliedNotes?.length ? null : lengthProblem("storyboard", job, projectDir)?.problem) ?? memoryProblem(projectDir);
    },
    gateAfter: true,
  },
  {
    stage: "frames",
    applies: () => true,
    run: async ({ job, projectDir, signal, log, clock }) => prepareStory(projectDir, job.spec, { onLine: log, signal, clock }),
    validate: ({ job, projectDir }) => storyProblem(projectDir, job.spec),
  },
  {
    ...WORKFLOW.find((c) => c.stage === "check")!,
    run: async ({ job, projectDir, signal, log, clock }) => {
      const drawn = await prepareStory(projectDir, job.spec, { onLine: log, signal, clock });
      if (!drawn.ok) return drawn;
      const result = await checkProject(job, projectDir, signal, log);
      return { ok: result.ok, detail: result.detail };
    },
    validate: (ctx) => storyProblem(ctx.projectDir, ctx.job.spec) ?? WORKFLOW.find((c) => c.stage === "check")!.validate(ctx),
  },
  {
    ...WORKFLOW.find((c) => c.stage === "render")!,
    prepare: async ({ job, projectDir, signal, log, clock }) => prepareStory(projectDir, job.spec, { onLine: log, signal, clock }),
  },
];

const story = (stage: Stage): StageContract => STORY_WORKFLOW.find((c) => c.stage === stage && !c.world)!;

/**
 * A 3D film (ADR-0038). The same road as a story, with no world to design first:
 * each shot is built by its own code, and the pictures of the shots are what a
 * person signs off.
 */
export const FILM_WORKFLOW: StageContract[] = [
  {
    ...WORKFLOW.find((c) => c.stage === "script")!,
    instruct: ({ job }) => {
      const { seconds } = job.spec;
      return `Read \`${FILM_GUIDE}\` in full first: it says what a film can be made of here. Then write \`SCRIPT.md\`, and only that.${job.spec.clips?.some((c) => c.kind === "document") ? " The person attached a script or a plan: read all of it first, and film that, as BRIEF.md says." : ""}

Before the first word, think of three different films for this brief: three ways in, not three versions of one. Choose the one that
someone would still remember tomorrow, and that these tools can show well. Open the file with \`# \` and the title, then **The idea**: the one you
chose in two sentences, and the other two in one line each, so that the person can ask for one of them instead.

Then the film, shot by shot: what is seen, what moves, what the camera does${job.spec.narration ? ", and the words spoken over it, if any" : ". Nobody speaks in this one"}, and any words on the screen.
One picture carries each shot. The best image comes in the first three seconds, and the last one is worth stopping on.

${seconds === "auto" ? "There is no fixed length: let the idea decide." : `It runs ${seconds}s, within ${durationTolerance(seconds).toFixed(1)}s. A shot is usually 3 to 6 seconds, and speech takes about a second for every two and a half words.`}

Do not record anything or build shots yet. Reply with a short plain-language summary of the idea and the shots: that is what a person signs off.`;
    },
  },
  {
    ...story("media"),
    instruct: ({ job }) => `Now record the sound. Only that.

${[
      job.spec.narration &&
        `- **Narration**: one file for every line, \`assets/voice/01.wav\`, \`02.wav\`… in the order they are said, with ` +
          "`--frame 1`, `--frame 2`… to match and `--caption` for the text as it should be read. One voice for the whole film." + (job.spec.providers?.voiceId ? ` It is \`${job.spec.providers.voiceId}\`, which the person chose.` : ""),
      job.spec.music && "- **Music**: one bed for the whole video in `assets/bgm/`. The platform places it and sets its level.",
      "- **Sounds**: what the things on screen would sound like, in `assets/sfx/`: a click, a hum, water. They make a picture feel real.",
    ].filter(Boolean).join("\n")}

Reply with what you made, and how long each line runs.`,
  },
  {
    ...story("storyboard"),
    instruct: ({ job }) => `Now film it: write \`film.json\`, and the code of every shot in \`film/shots/\`, as \`${FILM_GUIDE}\` says. Only that; the platform
writes \`STORYBOARD.md\`, \`index.html\` and the captions, and draws every shot.

1. Build the hardest or most important shot first. \`${STORY_TOOL} still shot-02\` draws one picture of it, about half a minute: allow ten.
2. Look at it as if a stranger had sent it as a photograph. **Write down three things that give it away as computer-made**, and fix them: usually light that is
   too even, edges that are too sharp, surfaces that are too clean, nothing in the background, or a size that does not feel right. Do this until you would believe it.
   A photograph of the real thing beside it helps, if you have one.
3. Then the other shots, with the same light and models. \`${STORY_TOOL} check\` says what does not work, \`${STORY_TOOL} stills\` draws every shot that changed, and
   \`${STORY_TOOL} still shot-03 --at 2.5\` another moment: look at the beginning and the end of every move.
4. Fix what is wrong and look again. The platform does not move on until every shot has a current picture.

${job.spec.seconds === "auto" ? "" : `The shots must add up to ${job.spec.seconds}s, within ${durationTolerance(job.spec.seconds).toFixed(1)}s; the platform checks.\n\n`}Reply with a summary of the shots for the person who signs off, and say plainly what still looks less real than you would like. They see the pictures beside it.`,
  },
  story("frames"),
  story("check"),
  story("render"),
];

/** What to read before writing for this kind of story. */
const guides = (job: Job): string => (job.spec.workflow === "anime-story" ? `\`${STORY_GUIDE}\` and \`${ANIME_GUIDE}\`` : `\`${STORY_GUIDE}\``);

/** Somebody who sounds different from the last episode, or null. */
function voicesChanged(projectDir: string): string | null {
  const { world } = readWorld(path.join(projectDir, WORLD_DIR));
  const want = Object.entries(world?.cast ?? {}).filter(([, c]) => c.voice);
  if (!soFar(projectDir)?.episodes.length || !want.length) return null;
  const used = new Set(((JSON.parse(read(projectDir, "audio_meta.json") ?? "{}") as { voices?: { voice?: string }[] }).voices ?? []).flatMap((v) => v.voice ?? []));
  const known = new Set(want.map(([, c]) => c.voice!));
  const strange = [...used].filter((v) => !known.has(v));
  return strange.length ? `Nobody in \`world/world.json\` speaks with ${strange.map((v) => `\`${v}\``).join(", ")}. The cast's voices are ${want.map(([n, c]) => `${n}: \`${c.voice}\``).join(", ")}. Record the lines again with the right voice, or write a new character's \`voice\` there.` : null;
}

/** Where the story is set, for whoever writes its script. */
const worldLine = (job: Job): string =>
  job.spec.world && job.spec.world.id !== "new"
    ? `It is set in the world **${job.spec.world.name}**: read \`world/world.json\` for its people and places. Use them, and add someone or somewhere only if the story needs it. A place marked \`plain\` there is a stand-in, not a place: design a real one.`
    : "Its characters and places are yours to invent: you design them next, in 3D. ";

const voicesToChoose = (job: Job): string =>
  (VOICES[job.spec.providers?.voice ?? "kokoro"]?.voices ?? []).map((v) => `\`${v.id}\` (${v.label})`).join(", ");

/**
 * How the orchestrator fans the frames out — the harness-specific half of
 * `hyperframes/references/subagent-dispatch.md`, written for the Agent SDK.
 */
export function dispatchInstruction(
  frames: string[],
  opts: {
    projectDir: string;
    width: number;
    height: number;
    captions: string;
    assemble: string | null;
    /** What goes on the timeline besides the frames (`trackInstruction`). */
    tracks?: string;
    /** Frames the person has approved the look of: kept, and shown to the other workers. */
    approved?: string[];
    /** Only the frames for the look check. */
    look?: boolean;
    /** Where the characters come from (`character.ts`). */
    cast?: string;
  },
): string {
  const list = frames.length
    ? frames.map((id) => `- \`${id}\` → \`${PACKETS_DIR}/${id}.md\` → writes \`compositions/frames/${id}.html\``).join("\n")
    : "- (one per `## Frame` block in STORYBOARD.md, once the packets exist)";
  const [model] = opts.approved ?? [];
  const assemble = opts.look
    ? "Place just these in `index.html`, one after the other from 0, each for its storyboard duration, on the " +
      "background the finished video will have. It is a preview: leave out the voice, music and captions, and run no " +
      "assembler. You build the real timeline later."
    : opts.assemble
    ? `Then assemble the timeline with the workflow's assembler, through the platform's wrapper:\n\n` +
      `\`node ${path.join(ROOT, "scripts", "assemble.mjs")} ${opts.assemble} --storyboard STORYBOARD.md --hyperframes .\`\n\n` +
      "It writes `index.html` from STORYBOARD.md, the frame files and `audio_meta.json`. " +
      "Always assemble with this exact command, and re-run it after any frame changes: the " +
      "wrapper puts back the clips the assembler moves out of frame files, so re-assembling " +
      "never loses footage, and it layers full-frame clips under the frames. Do not restore " +
      "frames from copies or hand-place clips in `index.html`. " +
      `Read \`npx --yes ${hyperframes} timeline --json\` to confirm every frame is placed — do not ` +
      "read `index.html` and every frame file by hand, it costs far more tokens."
    : "Then place every frame on the timeline in `index.html` with its `data-start` and " +
      `\`data-duration\`, and confirm with \`npx --yes ${hyperframes} timeline --json\`.`;

  return `## Dispatch

${model ? `The person approved the look of ${opts.approved!.map((id) => `\`${id}\``).join(" and ")}. Those are finished: do not rebuild them, and make the rest match.\n\n` : ""}Use the \`Agent\` tool with \`subagent_type: "${FRAME_WORKER}"\` — **one call per frame,
all in the same message so they run in parallel**. The platform caps concurrency;
if it queues some, that is fine. Never merge two frames into one worker, and never
author a frame yourself. Each worker's prompt is this dispatch context, filled in:

\`\`\`
PROJECT_DIR: ${opts.projectDir}
frame_id: <id>
Role file: ${PACKETS_DIR}/_role.md   (read first, in full)
Packet:    ${PACKETS_DIR}/<id>.md
Design truth: frame.md (if present)
Canvas: ${opts.width}x${opts.height}
${opts.captions}
GSAP: <script src="${gsapUrl(projectGsap(opts.projectDir))}"></script>
Confirmed sketch: none — build from the packet.
${model ? `Approved look: compositions/frames/${model}.html — read it, and match its type, colours, drawing style and level of detail. Do not copy its layout.\n` : ""}${opts.cast ?? ""}Write exactly one file: compositions/frames/<id>.html
\`\`\`

${opts.look ? "Choose from:" : "Frames to dispatch:"}
${list}

## Wait and verify

Run workers in the **foreground** — never with \`run_in_background\` — and reply only after every one has returned. Your reply ends the stage: the platform runs check the moment you send it, so a reply sent while workers are still writing gets checked against the old frames.

A worker is done when its file exists on disk — check \`compositions/frames/\`,
not the worker's reply. If a file is missing or is not a bare \`<template>\`
fragment, re-dispatch that one frame once with the same context. Install any
registry block the storyboard names **before** dispatching (\`npx --yes ${hyperframes} add\`),
because parallel workers race the registry.

## Assemble

${assemble}${opts.tracks ? `\n\n${opts.tracks}` : ""}

${opts.look ? "Reply when they are in place. Say in two or three plain sentences what the look is, for the person who decides on it." : "Reply when every frame and track is in place, with one line per frame."}`;
}

/** The stages this job will actually run, in order. */
export function planFor(job: Job): StageContract[] {
  return (isStory(job.spec) ? STORY_WORKFLOW : isFilm(job.spec) ? FILM_WORKFLOW : WORKFLOW).filter((c) => c.applies(job));
}

/**
 * The plan for a revision: make the changes, then check, then render.
 *
 * Revisions used to be one prompt that ended "run check, then render", which
 * put them back where ADR-0015 found the main flow: two of six measured
 * revisions rendered with no check at all, the render showed no progress for
 * its whole 5-10 minutes, and nothing was attributed to a stage. The two
 * mechanical steps are the engine's here too.
 *
 * What it leaves out is deliberate. The brief's target length does not bind a
 * client asking for a longer ending, the visual judge would re-open frames
 * nobody criticised, and there is no fixed gate because the notes *are* the
 * sign-off — the agent can still ask for a review.
 */
export function revisionPlan(job?: Job): StageContract[] {
  if (job && isDrawn(job.spec)) return drawnRevision();
  return [
    {
      stage: "frames",
      applies: () => true,
      always: true,
      instruct: () =>
        "Make the changes now. Reply when every note is addressed, with one line per note " +
        "saying what you changed.",
      validate: ({ projectDir }) => placementProblem(projectDir),
    },
    {
      stage: "check",
      applies: () => true,
      run: async ({ job, projectDir, signal, log }) =>
        checkProject(job, projectDir, signal, log),
      validate: ({ projectDir }) => placementProblem(projectDir),
    },
    { ...contractFor("render")!, gateBefore: false },
  ];
}

const drawnRevision = (): StageContract[] => [
  {
    ...story("storyboard"),
    always: true,
    gateAfter: false,
    instruct: ({ job, projectDir }) =>
      (isFilm(job.spec) ? "Make the changes now, in `film.json` and `film/`. " : `Make the changes now, in \`episode.json\`, or in \`world/\` for how someone or somewhere looks (\`${WORLD_GUIDE}\`; draw it with \`${STORY_TOOL} world\`). ${soFar(projectDir) ? `If something else happens now, \`${MEMORY}\` has to say so too: the next episode goes by it. ` : ""}`) + `Look at each shot you changed (\`${STORY_TOOL} stills\`). ` +
      "Reply when every note is addressed, with one line per note saying what you changed.",
  },
  // The brief's length does not bind someone asking for a longer ending.
  { ...story("check"), validate: ({ job, projectDir }) => storyProblem(projectDir, job.spec) },
  { ...story("render"), gateBefore: false },
];

/** Put the project's GSAP URLs in order, then run the CLI's check. */
async function checkProject(
  job: Job,
  projectDir: string,
  signal: AbortSignal,
  log: (message: string) => void,
) {
  const fixed = normaliseGsap(projectDir);
  if (fixed.length) {
    log(`Pointed ${fixed.length} file(s) at the project's own GSAP version: ${fixed.join(", ")}`);
  }
  return runCheck(projectDir, { captions: captionPlace(job.spec), signal, log });
}

/** Why the timeline cannot be rendered as wired, or null. */
function placementProblem(projectDir: string): string | null {
  const orphans = orphanFrames(projectDir);
  if (orphans.length) {
    return `Frames authored but never placed on the timeline: ${orphans.join(", ")}.`;
  }
  return null;
}

/** Look a contract up by stage. */
export function contractFor(stage: Stage): StageContract | undefined {
  return WORKFLOW.find((c) => c.stage === stage && !c.look);
}

/**
 * Where a resumed or retried run should pick the plan up.
 *
 * The first stage in the plan whose validator is not already satisfied — so a
 * run that died authoring frames resumes at `frames`, and one that died at the
 * render gate resumes at `render` without re-doing anything.
 */
export function firstUnsatisfied(
  job: Job,
  projectDir: string,
): StageContract | undefined {
  const ctx: StageContext = {
    job,
    projectDir,
    signal: new AbortController().signal,
    log: () => {},
  };
  return planFor(job).find((c) => c.validate(ctx) !== null);
}

/** Order of a stage within the full stage list, for comparisons. */
export const stageIndex = (stage: Stage): number => (STAGES as readonly Stage[]).indexOf(stage);
