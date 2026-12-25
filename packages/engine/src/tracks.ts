import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { hyperframes } from "./config";
import { childEnv } from "./env";
import { captionPosition } from "./caption-place";
import type { VideoSpec } from "./types";

/**
 * The tracks `index.html` carries besides the frames: voice, music, captions.
 *
 * HyperFrames' retired assembler used to add them. Without it the agent was
 * told only to place the frames, so one run rendered 45 silent, uncaptioned
 * seconds with every voice line on disk, and passed every check. Two earlier
 * videos that asked for captions had also been delivered without any.
 */

type Track = "voice" | "music" | "captions";
type Wants = Pick<VideoSpec, "narration" | "music" | "captions" | "aspect" | "destination" | "phoneSafe">;

const wanted = (spec: Wants): Track[] => [
  ...(spec.narration ? (["voice"] as const) : []),
  ...(spec.music ? (["music"] as const) : []),
  ...(spec.captions ? (["captions"] as const) : []),
];

const HOW: Record<Track, (spec: Wants) => string> = {
  voice: () =>
    "**Voice** — one `<audio>` for every file in `assets/voice/`, each with its own `id`, " +
    "`data-start` (its frame's start plus the offset the storyboard gives) and `data-duration`. " +
    "An `<audio>` without an `id` is left out of the mix.",
  music: () =>
    "**Music** — the bed from `assets/bgm/` as an `<audio>` with an `id`, for the whole video, " +
    "quiet enough under the voice that every word stays clear.",
  captions: (spec) =>
    "**Captions** — `compositions/captions.html`, placed for the whole video on a clip with " +
    '`id="captions"`, `data-composition-id="captions"` and `data-track-kind="captions"`, above the frames. ' +
    "Take the wording from SCRIPT.md and the timing from the `words` in `audio_meta.json`, or for speech in the " +
    "person's own clip from its `assets/video/*.words.json` moved to where the clip plays, or for a line that has neither, " +
    `from its voice file (\`npx --yes ${hyperframes} transcribe\`), ` +
    `and ${captionPosition(spec)}. ` +
    "Follow `references/captions.md` in the hyperframes skill. Hold every cue in one inline " +
    "`var GROUPS = [...]` literal that is valid JSON, because the studio's caption editor rewrites it: " +
    '`{"id":"caption-group-0","start":0.3,"end":1.9,"text":"…","words":[{"id":"caption-word-0-0","text":"…","start":0.3,"end":0.5}]}`, ' +
    "in seconds from the start of the video.",
};

/** What the agent has to add to the timeline besides the frames, or "". */
export function trackInstruction(spec: Wants): string {
  const tracks = wanted(spec);
  if (!tracks.length) return "";
  return (
    "The timeline also needs these. Nothing else adds them, and the platform will not render without them:\n\n" +
    tracks.map((t) => `- ${HOW[t](spec)}`).join("\n") +
    "\n\nAdd the sound effects the storyboard names in the same way."
  );
}

const readIndex = (projectDir: string): string => {
  try {
    return fs
      .readFileSync(path.join(projectDir, "index.html"), "utf8")
      .replace(/<!--[\s\S]*?-->/g, "");
  } catch {
    return "";
  }
};

/** `src` of every `<audio>` the mix will include. */
const audioSources = (html: string): string[] =>
  (html.match(/<audio\b[^>]*>/gi) ?? [])
    .filter((tag) => /\sid=["'][^"']+["']/i.test(tag))
    .flatMap((tag) => tag.match(/\ssrc=["']([^"']+)["']/i)?.[1] ?? []);

const voiceFiles = (projectDir: string): string[] => {
  try {
    return fs
      .readdirSync(path.join(projectDir, "assets", "voice"))
      .filter((f) => /\.(wav|mp3)$/i.test(f))
      .sort();
  } catch {
    return [];
  }
};

/**
 * Which tracks the brief asked for and `index.html` lacks, with how to add
 * them, or null when all are there.
 *
 * Matched on names loosely enough for every finished project on disk: some
 * place edited copies (`assets/audio/voice-01.wav`) and some put the captions
 * inline in the root.
 */
export function missingTracks(projectDir: string, spec: Wants): string | null {
  const html = readIndex(projectDir);
  const audio = audioSources(html);
  const problems: string[] = [];
  const missing = new Set<Track>();

  if (spec.narration) {
    const placed = new Set(audio.filter((s) => s.includes("assets/voice/")).map((s) => path.basename(s)));
    const unplaced = voiceFiles(projectDir).filter((f) => !placed.has(f));
    if (!audio.some((s) => /voice|narrat/i.test(s))) {
      missing.add("voice");
      problems.push("no voiceover is on the timeline, but this video is narrated");
    } else if (placed.size && unplaced.length) {
      missing.add("voice");
      problems.push(`voice line(s) recorded but not on the timeline: ${unplaced.join(", ")}`);
    }
  }
  if (spec.music && !audio.some((s) => /bgm|music/i.test(s))) {
    missing.add("music");
    problems.push("no music is on the timeline, but the brief asks for it");
  }
  if (spec.captions && !/\s(?:id|data-composition-id|data-track-kind)=["']captions?["']/i.test(html)) {
    missing.add("captions");
    problems.push("there is no captions track, but the brief asks for burned-in captions");
  }

  if (!problems.length) return null;
  return (
    `\`index.html\` is incomplete: ${problems.join("; ")}. The frames are fine; do not rebuild them. Add:\n\n` +
    [...missing].map((t) => `- ${HOW[t](spec)}`).join("\n")
  );
}

/**
 * Why a finished file is silent when its timeline has sound, or null.
 *
 * The render exits 0 either way. A probe that cannot run says nothing.
 */
export function silentRender(projectDir: string, video: string): string | null {
  if (!audioSources(readIndex(projectDir)).length) return null;
  const probe = spawnSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_type", "-of", "csv=p=0", video],
    { encoding: "utf8", env: childEnv(), timeout: 30_000 },
  );
  if (probe.status !== 0 || probe.stdout.trim()) return null;
  return (
    `The render has no audio track, although \`index.html\` places audio. Check that every \`<audio>\` ` +
    "sits directly in the root, has an `id`, `data-start` and `data-duration`, and points at a file that exists."
  );
}
