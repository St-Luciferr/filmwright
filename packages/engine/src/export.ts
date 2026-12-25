import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { DATA_DIR } from "./config";
import { childEnv } from "./env";
import { EXPORTS, type Export, type ExportId } from "./types";

/**
 * A finished video in the form another place wants it, made on this computer.
 *
 * A new shape keeps the whole picture and fills the rest with a blurred copy of
 * it. Cropping would cut captions off, and a real re-layout is a new video.
 */
const run = promisify(execFile);

const SMALL_BYTES = 15.5e6;

async function lengthOf(file: string): Promise<number> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { env: childEnv() });
  return Number(stdout) || 1;
}

const X264 = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart"];

async function argsFor(id: ExportId, file: string): Promise<string[]> {
  const { size } = EXPORTS[id] as Export;
  if (size) {
    const [w, h] = size;
    return [
      "-filter_complex",
      // Blurred at a quarter of the size: it looks the same and is many times quicker.
      `[0:v]split[a][b];[a]scale=${w / 4}:${h / 4}:force_original_aspect_ratio=increase,crop=${Math.floor(w / 8) * 2}:${Math.floor(h / 8) * 2},gblur=sigma=12,eq=brightness=-0.08,scale=${w}:${h}[bg];` +
        `[b]scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]`,
      "-map", "[v]", "-map", "0:a?", ...X264, "-crf", "19", "-preset", "veryfast", "-c:a", "aac", "-b:a", "192k",
    ];
  }
  if (id === "gif") {
    return [
      "-t", "10", "-filter_complex",
      "[0:v]fps=12,scale='if(gt(iw,ih),480,-2)':'if(gt(iw,ih),-2,480)':flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4",
    ];
  }
  if (id === "sound") return ["-vn", "-c:a", "libmp3lame", "-b:a", "192k"];
  const total = (SMALL_BYTES * 8) / (await lengthOf(file)) / 1000;
  const video = Math.round(Math.min(2500, Math.max(150, total * 0.94 - 96)));
  return [
    "-vf", "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)'",
    ...X264, "-preset", "medium", "-b:v", `${video}k`, "-maxrate", `${video}k`, "-bufsize", `${video}k`, "-c:a", "aac", "-b:a", "96k",
  ];
}

/** One at a time: each uses every core. */
let turn: Promise<unknown> = Promise.resolve();

/** Make a version of a rendered video, or return the one made before. */
export function exportVideo(jobId: string, file: string, id: ExportId): Promise<{ file: string; bytes: number }> {
  const made = turn.then(async () => {
    const source = await fsp.stat(file);
    const dir = path.join(DATA_DIR, "exports", jobId);
    // Named after the source, so a video rendered again is not served an old copy.
    const out = path.join(dir, `${id}-${Math.round(source.mtimeMs)}-${source.size}.${EXPORTS[id].ext}`);
    if (!fs.existsSync(out)) {
      await fsp.mkdir(dir, { recursive: true });
      const part = path.join(dir, `part-${process.pid}.${EXPORTS[id].ext}`);
      try {
        await run("ffmpeg", ["-hide_banner", "-nostdin", "-v", "error", "-y", "-i", file, ...(await argsFor(id, file)), part], {
          env: childEnv(),
          timeout: 15 * 60_000,
          maxBuffer: 1 << 24,
        });
        await fsp.rename(part, out);
      } finally {
        await fsp.rm(part, { force: true });
      }
    }
    return { file: out, bytes: (await fsp.stat(out)).size };
  });
  turn = made.catch(() => {});
  return made;
}
