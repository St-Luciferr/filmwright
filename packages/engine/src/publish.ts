import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CaptionCue } from "./captions";
import { childEnv } from "./env";
import type { StoryboardManifest } from "./types";

/** What a finished video needs to be posted, besides the mp4. */

const run = promisify(execFile);

const stamp = (seconds: number, comma: boolean): string => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return (
    `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:` +
    `${pad(Math.floor(ms / 1000) % 60)}${comma ? "," : "."}${pad(ms % 1000, 3)}`
  );
};

/** One subtitle line: long enough to read, short enough for one row or two. */
const MAX_CHARS = 64;
const MAX_SECONDS = 5;
/** A pause this long is a break in the speech, so a line does not span it. */
const PAUSE = 0.6;

type Line = Pick<CaptionCue, "start" | "end" | "text">;

/**
 * Join the cues into subtitle lines.
 *
 * On screen a cue is two or three words, half a second each, because they are
 * animated one at a time. As a subtitle file that flickers. Lines end where a
 * sentence or a pause does, or when they are full.
 */
function lines(cues: Line[]): Line[] {
  const out: Line[] = [];
  for (const cue of cues) {
    const line = out.at(-1);
    if (
      line &&
      !/[.!?…।]["'”’)]*$/.test(line.text) &&
      cue.start >= line.start &&
      cue.start - line.end < PAUSE &&
      cue.end - line.start <= MAX_SECONDS &&
      line.text.length + 1 + cue.text.length <= MAX_CHARS
    ) {
      line.text += ` ${cue.text}`;
      line.end = Math.max(line.end, cue.end);
    } else out.push({ start: cue.start, end: cue.end, text: cue.text });
  }
  return out;
}

/** The burned-in captions as a subtitle file. */
export function subtitles(cues: CaptionCue[], format: "srt" | "vtt"): string {
  // A blank line ends a cue in both formats, and "-->" ends its text in VTT.
  const clean = (t: string) => t.replace(/\s+/g, " ").replace(/-->/g, "→").trim();
  const spoken = cues
    .map((c) => ({ start: c.start, end: c.end, text: clean(c.text) }))
    .filter((c) => c.text && c.end > c.start);
  const blocks = lines(spoken).map(({ start, end, text }, i) => {
    const at = `${stamp(start, format === "srt")} --> ${stamp(end, format === "srt")}`;
    return format === "srt"
      ? `${i + 1}\n${at}\n${text}\n`
      : `${at}\n${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}\n`;
  });
  return (format === "vtt" ? "WEBVTT\n\n" : "") + blocks.join("\n");
}

/** Where to take the cover when nobody picked a moment: the hook, once it has landed. */
export const coverTime = (manifest: StoryboardManifest | null): number => manifest?.frames[0]?.at ?? 1;

/** One frame of the rendered video, as a JPEG at full size, or null past its end. */
export async function coverFrame(file: string, seconds: number): Promise<Buffer | null> {
  const frame = run(
    "ffmpeg",
    [
      "-v", "error", "-ss", String(Math.max(0, seconds)), "-i", file,
      "-frames:v", "1", "-q:v", "2", "-f", "image2pipe", "-c:v", "mjpeg", "-",
    ],
    { encoding: "buffer", maxBuffer: 1 << 25, timeout: 20_000, env: childEnv() },
  );
  // Seeking past the end writes nothing: some builds of ffmpeg call that a
  // failure and some do not. Not running at all, or timing out, is a real one.
  const { stdout } = await frame.catch((err: { code?: unknown; killed?: boolean }) => {
    if (typeof err.code === "number" && !err.killed) return { stdout: Buffer.alloc(0) };
    throw new Error(err.code === "ENOENT" ? "ffmpeg is not installed." : "ffmpeg did not finish.");
  });
  return stdout.length ? stdout : null;
}
