import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { childEnv } from "./env";

/**
 * Every finished video at about the same loudness.
 *
 * Measured on 24 finished videos: -14.6 to -21.0 LUFS, 13 of them at -18.9 or
 * quieter. YouTube turns a loud video down to about -14 and leaves a quiet one
 * quiet, so those play softer than whatever came before them.
 *
 * One volume change for the whole video, never one that follows the sound: a
 * moment made quieter on purpose stays exactly as much quieter. Only peaks
 * that would distort are held down.
 */
const run = promisify(execFile);

export const TARGET_LUFS = -14;
/** Nearer than this is not worth encoding the sound again for. */
const CLOSE_ENOUGH = 1;
/** Any more would lean on the limiter hard enough to flatten the sound. */
const MAX_BOOST = 8;
/** About -1.5 dB, which leaves room for what AAC adds. */
const PEAK = 0.84;

/** Integrated loudness, or null when there is no sound to speak of. */
export async function loudness(file: string, signal?: AbortSignal): Promise<number | null> {
  const { stderr } = await run(
    "ffmpeg",
    ["-hide_banner", "-nostdin", "-nostats", "-i", file, "-map", "0:a:0?", "-af", "ebur128", "-f", "null", "-"],
    { env: childEnv(), signal, maxBuffer: 1 << 26 },
  );
  const last = stderr.match(/\bI:\s+(-?[\d.]+) LUFS/g)?.at(-1);
  const value = Number(last?.match(/-?[\d.]+/)?.[0] ?? NaN);
  return Number.isFinite(value) && value > -69 ? value : null;
}

/** How much to turn a video of this loudness up (or down), in dB. */
export function gainFor(lufs: number | null): number {
  if (lufs === null) return 0;
  const gain = Math.min(MAX_BOOST, TARGET_LUFS - lufs);
  return Math.abs(gain) < CLOSE_ENOUGH ? 0 : Math.round(gain * 10) / 10;
}

/** Bring a video to the target, in place. Returns the change in dB. The picture is copied untouched. */
export async function evenLoudness(video: string, signal?: AbortSignal): Promise<number> {
  const gain = gainFor(await loudness(video, signal).catch((err: unknown) => {
    // A video without a sound track is not an error.
    if (signal?.aborted) throw err;
    return null;
  }));
  if (!gain) return 0;
  // Not named .mp4, which would be read as the newest cut.
  const part = path.join(path.dirname(video), ".loudness.part");
  try {
    await run(
      "ffmpeg",
      [
        "-hide_banner", "-nostdin", "-v", "error", "-y", "-i", video,
        "-map", "0:v", "-map", "0:a:0", "-c:v", "copy",
        // Limited at four times the rate, so peaks between samples count too.
        "-af", `volume=${gain}dB,aresample=192000,alimiter=limit=${PEAK}:level=false:latency=true,aresample=48000`,
        "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", "-f", "mp4", part,
      ],
      { env: childEnv(), signal, timeout: 20 * 60_000, maxBuffer: 1 << 24 },
    );
    await fsp.rename(part, video);
  } finally {
    await fsp.rm(part, { force: true });
  }
  return gain;
}
