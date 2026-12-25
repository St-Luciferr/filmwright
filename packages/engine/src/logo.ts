import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { DATA_DIR } from "./config";
import type { RunClock } from "./clock";
import { childEnv } from "./env";
import { evenLoudness } from "./loudness";
import { getRenderer, type RenderResult } from "./render";
import { finishStory } from "./story3d";
import { ASPECTS, type Aspect, type VideoSpec } from "./types";

/**
 * Brand logos, and a logo in the corner of a whole video.
 *
 * A logo is stored under its own hash and never changed, so a video keeps the
 * one it was made with when its kit is edited or deleted.
 *
 * The corner logo is laid over the finished render rather than authored: it is
 * then in the same place in every frame, no scene can cover it, and turning it
 * on or off needs no model.
 */
const run = promisify(execFile);
const LOGOS_DIR = path.join(DATA_DIR, "logos");
const HASH = /^[0-9a-f]{64}$/;
const DATA_URL = "data:image/png;base64,";

export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const MAX_SIDE = 4096;
const OPACITY = 0.85;

/** Where a run finds the logo inside its project. */
export const PROJECT_LOGO = "assets/brand/logo.png";

export class LogoError extends Error {}

/** The stored file, or null when there is none by that name. */
export function logoFile(id: string | undefined): string | null {
  // The id can come from a URL.
  if (!id || !HASH.test(id)) return null;
  const file = path.join(LOGOS_DIR, `${id}.png`);
  return fs.existsSync(file) ? file : null;
}

/** Keep a PNG sent by the kit form. Returns its id. */
export async function saveLogo(dataUrl: string): Promise<string> {
  if (!dataUrl.startsWith(DATA_URL)) throw new LogoError("The logo must be a PNG picture.");
  const bytes = Buffer.from(dataUrl.slice(DATA_URL.length), "base64");
  if (bytes.length > MAX_LOGO_BYTES) throw new LogoError("That logo is too large (max 2 MB).");
  if (bytes.length < 33 || bytes.toString("latin1", 1, 4) !== "PNG") throw new LogoError("The logo must be a PNG picture.");
  const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) {
    throw new LogoError(`That logo is too large (max ${MAX_SIDE} pixels a side).`);
  }
  const id = createHash("sha256").update(bytes).digest("hex");
  if (logoFile(id)) return id;
  await fsp.mkdir(LOGOS_DIR, { recursive: true });
  const part = path.join(LOGOS_DIR, `${id}.${process.pid}.part.png`);
  try {
    await fsp.writeFile(part, bytes);
    // A broken picture must be found now, not after a video has been paid for.
    await run("ffmpeg", ["-v", "error", "-xerror", "-i", part, "-f", "null", "-"], { env: childEnv(), timeout: 30_000 }).catch(() => {
      throw new LogoError("That picture could not be read. Save it again as a PNG.");
    });
    await fsp.rename(part, path.join(LOGOS_DIR, `${id}.png`));
  } finally {
    await fsp.rm(part, { force: true });
  }
  return id;
}

/** The largest the corner logo may be, and its distance from the edges. */
export function cornerBox(width: number, height: number): { width: number; height: number; margin: number } {
  const short = Math.min(width, height);
  return { width: Math.round(short * 0.2), height: Math.round(short * 0.09), margin: Math.round(short * 0.04) };
}

/** The part of the picture the corner logo needs, as the run is told it. */
export function cornerRule(aspect: Aspect): string {
  const { width, height } = ASPECTS[aspect];
  const box = cornerBox(width, height);
  return (
    "The platform lays the logo over the bottom right corner of the whole finished video. Do not draw it there yourself. " +
    `Keep text, captions and anything important out of the last ${box.width + box.margin * 2}px of the width in the bottom ${box.height + box.margin * 2}px.`
  );
}

/** Put the logo where the run can use it in a scene. */
export function placeLogo(projectDir: string, id: string | undefined): void {
  const file = logoFile(id);
  if (!file) return;
  const to = path.join(projectDir, PROJECT_LOGO);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(file, to);
}

/** Lay the logo over every frame of a video, in place. The sound is untouched. */
export async function stampLogo(video: string, logo: string, signal?: AbortSignal): Promise<void> {
  const env = childEnv();
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", video], { env });
  const [width, height] = stdout.trim().split(",").map(Number) as [number, number];
  const box = cornerBox(width, height);
  // Not named .mp4, which would be read as the newest cut. A copy cut short is overwritten next time.
  const part = path.join(path.dirname(video), ".logo.part");
  try {
    await run(
      "ffmpeg",
      [
        "-hide_banner", "-nostdin", "-v", "error", "-y", "-i", video, "-i", logo,
        "-filter_complex",
        `[1:v]format=rgba,scale=${box.width}:${box.height}:force_original_aspect_ratio=decrease:flags=lanczos,colorchannelmixer=aa=${OPACITY}[l];` +
          `[0:v][l]overlay=W-w-${box.margin}:H-h-${box.margin},format=yuv420p[v]`,
        "-map", "[v]", "-map", "0:a?", "-c:a", "copy", "-c:v", "libx264", "-crf", "17", "-preset", "veryfast",
        "-color_range", "tv", "-colorspace", "bt709", "-color_trc", "bt709", "-color_primaries", "bt709",
        "-movflags", "+faststart", "-f", "mp4", part,
      ],
      { env, signal, timeout: 60 * 60_000, maxBuffer: 1 << 24 },
    );
    await fsp.rename(part, video);
  } finally {
    await fsp.rm(part, { force: true });
  }
}

/** Render a project, with the corner logo when the video has one, at the usual loudness. */
export async function renderVideo(
  projectDir: string,
  spec: VideoSpec,
  onLine: (line: string) => void,
  signal: AbortSignal,
  clock?: Pick<RunClock, "pause" | "resume">,
): Promise<RenderResult> {
  try {
    await finishStory(projectDir, spec, { onLine, signal, clock });
  } catch (err) {
    if (signal.aborted) throw err;
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const result = await getRenderer().render(projectDir, onLine, signal);
  if (!result.ok || !result.output) return result;
  if (spec.watermark) await addLogo(result.output, spec.watermark, onLine, signal);
  if (!spec.keepLoudness) {
    try {
      const gain = await evenLoudness(result.output, signal);
      if (gain) onLine(`Turned the sound ${gain > 0 ? "up" : "down"} ${Math.abs(gain)} dB, to the loudness of your other videos`);
    } catch (err) {
      if (signal.aborted) throw err;
      onLine(`The loudness could not be evened out (${err instanceof Error ? err.message : String(err)}). The video keeps its own.`);
    }
  }
  return result;
}

async function addLogo(video: string, id: string, onLine: (line: string) => void, signal: AbortSignal): Promise<void> {
  const logo = logoFile(id);
  try {
    if (!logo) throw new Error("its file is missing");
    await stampLogo(video, logo, signal);
    onLine("Added the logo to the bottom right corner");
  } catch (err) {
    if (signal.aborted) throw err;
    // The video itself is fine, and the logo can be added again for free.
    onLine(`The logo could not be added (${err instanceof Error ? err.message : String(err)}). Add it from the video's menu.`);
  }
}
