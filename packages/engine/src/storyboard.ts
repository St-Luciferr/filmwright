import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { isSheet } from "./character";
import { hyperframes } from "./config";
import { runCommand } from "./render";
import { isFrame, readTimeline } from "./timeline";
import type { StoryboardFrame, StoryboardManifest } from "./types";

const DIR = "storyboard";

const manifestPath = (projectDir: string) =>
  path.join(projectDir, DIR, "manifest.json");

/**
 * Where to sample a clip for a still.
 *
 * Not the midpoint: most frames animate their content in over the first half,
 * so a midpoint shot catches type sliding through the frame. Two thirds in, the
 * reveal has landed and what you see is what the frame is meant to look like.
 */
export const sampleTime = (start: number, duration: number): number =>
  Math.round((start + Math.min(duration * 0.66, duration - 0.1)) * 100) / 100;

export async function readManifest(
  projectDir: string,
): Promise<StoryboardManifest | null> {
  try {
    return JSON.parse(
      await fsp.readFile(manifestPath(projectDir), "utf8"),
    ) as StoryboardManifest;
  } catch {
    return null;
  }
}

/** Everything under the project that a still is drawn from. */
const INPUT_DIRS = ["compositions", "assets"];
const INPUT_FILE = /\.(html?|css|m?js|json|svg)$/i;

/** True when anything in `dir`, or the directory itself, is newer than `since`. */
function changedSince(dir: string, since: number): boolean {
  let entries: fs.Dirent[];
  try {
    // A deletion or rename leaves no new file behind, only a newer directory.
    if (fs.statSync(dir).mtimeMs > since) return true;
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  return entries.some((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? changedSince(full, since) : fs.statSync(full).mtimeMs > since;
  });
}

/**
 * True when the composition has changed since the storyboard was captured, so
 * the stills on screen no longer show what would render.
 *
 * Covers the whole set of inputs — frames, assets, root-level styles and
 * scripts — because the pre-render gate relies on it to decide whether a person
 * is looking at the real thing. The stills themselves must still be on disk.
 */
export function isStale(
  projectDir: string,
  manifest: StoryboardManifest | null,
): boolean {
  if (!manifest) return true;
  const since = manifest.capturedAtMs;
  try {
    if (fs.statSync(path.join(projectDir, "index.html")).mtimeMs > since) return true;
    for (const frame of manifest.frames) {
      if (frame.src && !fs.existsSync(path.join(projectDir, frame.src))) return true;
      if (frame.image && !fs.existsSync(path.join(projectDir, frame.image))) return true;
    }
    for (const name of fs.readdirSync(projectDir)) {
      if (!INPUT_FILE.test(name)) continue;
      if (fs.statSync(path.join(projectDir, name)).mtimeMs > since) return true;
    }
    return INPUT_DIRS.some((d) => changedSince(path.join(projectDir, d), since));
  } catch {
    return true;
  }
}

/**
 * Capture one still per frame so the composition can be reviewed as a
 * storyboard before it is rendered.
 *
 * Stills come from the same runtime the renderer uses, seeked to a real
 * timestamp — so this is a preview of the actual output, not a mockup of it.
 */
export async function buildStoryboard(
  projectDir: string,
  opts: {
    onLine?: (line: string) => void;
    signal?: AbortSignal;
    /** Capture even when the existing manifest is current. */
    force?: boolean;
  } = {},
): Promise<StoryboardManifest> {
  const existing = await readManifest(projectDir);
  if (!opts.force && existing && !isStale(projectDir, existing)) {
    return existing;
  }

  const clips = readTimeline(projectDir).filter((c) => isFrame(c) || isSheet(c));
  if (!clips.length) {
    throw new Error(
      "No frame compositions found — a storyboard needs compositions/frames/*.html.",
    );
  }

  // Absolute: the CLI runs with cwd = projectDir, so a repo-relative path here
  // would resolve inside the project a second time.
  const outDir = path.resolve(projectDir, DIR);
  await fsp.rm(outDir, { recursive: true, force: true });
  await fsp.mkdir(outDir, { recursive: true });

  // Stamped before the capture: an edit made while it runs must count as newer.
  const capturedAtMs = Date.now();
  const times = clips.map((c) => sampleTime(c.start, c.duration));
  const { code } = await runCommand(
    "npx",
    [
      "--yes", "--prefer-offline",
      hyperframes,
      "snapshot",
      ".",
      "--at",
      times.join(","),
      // Without this the CLI appends an extra end-of-timeline frame that does
      // not correspond to any clip, and the index mapping below breaks.
      "--no-end",
      "-o",
      outDir,
      "--describe",
      "false",
    ],
    projectDir,
    opts.onLine ?? (() => {}),
    opts.signal ?? new AbortController().signal,
  );

  // Snapshots are written as frame-<NN>-at-<t>s.png, numbered in the order the
  // timestamps were passed, so position maps back to the clip.
  const written = (await fsp.readdir(outDir))
    .filter((f) => /^frame-\d+-at-.*\.png$/.test(f))
    .sort();
  if (!written.length) {
    throw new Error(`hyperframes snapshot produced no stills (exit ${code})`);
  }

  const frames: StoryboardFrame[] = clips.map((clip, i) => ({
    clipId: clip.id,
    src: clip.src,
    start: clip.start,
    duration: clip.duration,
    at: times[i]!,
    image: written[i] ? path.posix.join(DIR, written[i]!) : undefined,
  }));

  const manifest: StoryboardManifest = {
    capturedAt: new Date(capturedAtMs).toISOString(),
    capturedAtMs,
    frames,
  };
  await fsp.writeFile(
    manifestPath(projectDir),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
  return manifest;
}
