/**
 * Footage the browser can seek.
 *
 * Every run that cut the person's own clips hit the same two properties of how
 * those clips were saved (Google Flow exports, phone recordings): the `moov`
 * index sits after the media data, and keyframes are up to 10 s apart. The
 * render warned "sparse keyframes … causes seek failures and frame freezing" on
 * all of them, and on the 21 Oct run `hyperframes check` 0.8.153 never finished
 * its runtime pass — 25 minutes of check turns before the agent found the cause
 * and re-encoded by hand. Doing that re-encode here, once, for every clip in
 * `assets/`, takes the whole class off the agent's plate.
 *
 * The threshold is the CLI's own: it flags a clip whose keyframes are more than
 * `PROBLEMATIC_KEYFRAME_INTERVAL_SECONDS` = 2 apart.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const VIDEO_EXTS = new Set([".mp4", ".m4v", ".mov", ".webm", ".mkv"]);
/** The CLI's limit, in seconds, on the gap between two keyframes. */
export const MAX_KEYFRAME_GAP = 2;

/**
 * Whether an MP4/MOV file has its `moov` box before `mdat` — what a browser
 * needs to start decoding without reading to the end of the file. Reads box
 * headers only. Non-ISO containers (webm, mkv) answer true: they have no moov.
 */
export function moovFirst(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const head = Buffer.alloc(16);
    let pos = 0;
    while (pos + 8 <= size) {
      fs.readSync(fd, head, 0, 16, pos);
      let box = head.readUInt32BE(0);
      const type = head.toString("latin1", 4, 8);
      if (box === 1) box = Number(head.readBigUInt64BE(8));
      else if (box === 0) box = size - pos;
      if (type === "moov") return true;
      if (type === "mdat") return false;
      if (pos === 0 && type !== "ftyp") return true;
      if (box < 8) return true;
      pos += box;
    }
    return true;
  } finally {
    fs.closeSync(fd);
  }
}

/** The longest gap between keyframes, in seconds, read from packet flags (no decoding). */
export async function keyframeGap(file) {
  const { stdout } = await run(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time,flags",
      "-of", "csv=p=0", file],
    { maxBuffer: 1 << 26, timeout: 120_000 },
  );
  const keys = [];
  let last = null;
  for (const line of stdout.split("\n")) {
    const [t, flags] = line.split(",");
    const time = Number(t);
    if (!Number.isFinite(time)) continue;
    last = Math.max(last ?? time, time);
    if (flags?.includes("K")) keys.push(time);
  }
  if (!keys.length) return Infinity;
  keys.sort((a, b) => a - b);
  let gap = 0;
  for (let i = 1; i < keys.length; i++) gap = Math.max(gap, keys[i] - keys[i - 1]);
  // A single trailing GOP counts too: one keyframe at 0 in a 10 s clip is a 10 s gap.
  if (last !== null) gap = Math.max(gap, last - keys[keys.length - 1]);
  return Math.round(gap * 100) / 100;
}

async function frameRate(file) {
  const { stdout } = await run(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate",
      "-of", "default=nw=1:nk=1", file],
    { timeout: 60_000 },
  );
  const [n, d] = stdout.trim().split("/").map(Number);
  const fps = d ? n / d : n;
  return Number.isFinite(fps) && fps > 0 ? Math.min(60, Math.round(fps)) : 30;
}

/** What, if anything, makes this clip hard to seek. Empty when it is fine. */
export async function seekProblems(file) {
  const problems = [];
  if (!moovFirst(file)) problems.push("index at end of file");
  const gap = await keyframeGap(file);
  if (gap > MAX_KEYFRAME_GAP) problems.push(`keyframes up to ${gap}s apart`);
  return problems;
}

/**
 * Re-encode `src` to a seekable h264 mp4 at `dest`: index first, a keyframe
 * every second, same size, frame rate and length, audio kept (it may be the
 * character's own voice). Written beside `dest` and renamed, so a clip the
 * composition already points at is never half-written.
 */
export async function normalizeClip(src, dest) {
  const fps = await frameRate(src);
  const tmp = path.join(path.dirname(path.resolve(dest)), `.${path.basename(dest, path.extname(dest))}.normalizing.mp4`);
  await fsp.mkdir(path.dirname(path.resolve(dest)), { recursive: true });
  await run(
    "ffmpeg",
    ["-v", "error", "-y", "-i", src, "-map", "0:v:0", "-map", "0:a:0?",
      "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
      "-g", String(fps), "-keyint_min", String(fps), "-sc_threshold", "0",
      "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", tmp],
    { maxBuffer: 1 << 24, timeout: 15 * 60_000 },
  );
  await fsp.rename(tmp, dest);
}

function videosUnder(dir) {
  const out = [];
  const walk = (d) => {
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (VIDEO_EXTS.has(path.extname(e.name).toLowerCase())) out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

/**
 * Normalize every clip under `dir` that needs it, in place. A clip that is
 * already seekable is left byte-for-byte alone, so this is cheap to repeat.
 * Only `.mp4`/`.m4v`/`.mov` are rewritten in place — renaming a webm would
 * break the composition's reference to it — and a webm is reported instead.
 */
export async function normalizeDir(dir, log = console.log) {
  const fixed = [];
  const left = [];
  for (const file of videosUnder(dir)) {
    let problems;
    try {
      problems = await seekProblems(file);
    } catch (err) {
      left.push(`${file}: could not probe (${err.message.split("\n")[0]})`);
      continue;
    }
    if (!problems.length) continue;
    const ext = path.extname(file).toLowerCase();
    if (![".mp4", ".m4v", ".mov"].includes(ext)) {
      left.push(`${file}: ${problems.join(", ")} — re-encode it to .mp4 with \`free-media import\``);
      continue;
    }
    const started = Date.now();
    await normalizeClip(file, file);
    const secs = ((Date.now() - started) / 1000).toFixed(0);
    fixed.push(file);
    log(`normalized ${file} (${problems.join(", ")}) in ${secs}s`);
  }
  return { fixed, left };
}
