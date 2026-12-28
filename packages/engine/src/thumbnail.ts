import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PROJECTS_DIR, ROOT } from "./config";
import { childEnv } from "./env";
import { coverFrame } from "./publish";
import { confinedPath } from "./store";
import { THUMBNAIL_LAYOUTS, THUMBNAIL_WORDS, type Job, type ThumbnailLayout } from "./types";

/**
 * Thumbnails (ADR-0035): a few big words, a character or a moment of the video,
 * and two colours. Drawn here by `scripts/thumbnail.mjs`, so changing one is free.
 */
const HELPER = path.join(ROOT, "scripts", "thumbnail.mjs");
const HEX = /^#[0-9a-f]{6}$/i;

export type ThumbnailPlan = { layout: ThumbnailLayout; words: string; at: number; look?: string; ground: string; accent: string };

export class ThumbnailError extends Error {}

/** Check what came in a link. */
export function parseThumbnail(q: URLSearchParams): ThumbnailPlan {
  const text = (name: string) => (q.get(name) ?? "").trim();
  const layout = THUMBNAIL_LAYOUTS.find((l) => l === text("layout"));
  if (!layout) throw new ThumbnailError(`\`layout\` must be one of ${THUMBNAIL_LAYOUTS.join(", ")}.`);
  const words = text("words").replace(/\s+/g, " ");
  if (!words) throw new ThumbnailError("Write a word or two for it.");
  if (words.split(" ").length > THUMBNAIL_WORDS || words.length > 40) throw new ThumbnailError(`Use at most ${THUMBNAIL_WORDS} words and 40 letters.`);
  const at = Number(text("at"));
  if (!Number.isFinite(at) || at < 0) throw new ThumbnailError("`at` must be a time in seconds.");
  const [ground, accent] = [text("ground"), text("accent")];
  if (!HEX.test(ground) || !HEX.test(accent)) throw new ThumbnailError("Colours look like `#1a2b3c`.");
  return { layout, words, at, ground, accent, ...(text("look") ? { look: text("look") } : {}) };
}

/** The picture of the video's character with this expression, when it has one. */
export function lookPicture(projectDir: string, { spec }: Pick<Job, "spec">, look: string | undefined): string | null {
  const known = spec.character?.list.some((e) => e.name === look);
  const file = known ? path.join(projectDir, "assets", "character", spec.character!.name, "waist", `${look}.png`) : null;
  return file && fs.existsSync(file) ? file : null;
}

/** One at a time: each starts a browser, and a page asks for three. */
let turn: Promise<unknown> = Promise.resolve();
const KEPT = 24;
const drawn = new Map<string, Buffer>();

export async function drawThumbnail(job: Job, projectDir: string, plan: ThumbnailPlan): Promise<Buffer> {
  if (!job.videoPath) throw new ThumbnailError("There is no finished video yet.");
  const key = JSON.stringify([job.videoPath, plan]);
  const mine = turn.then(async () => {
    const kept = drawn.get(key);
    if (kept) return kept;
    const picture = await draw(job, projectDir, plan);
    drawn.set(key, picture);
    if (drawn.size > KEPT) drawn.delete(drawn.keys().next().value!);
    return picture;
  });
  turn = mine.catch(() => {});
  return mine;
}

async function draw(job: Job, projectDir: string, { layout, words, at, look, ground, accent }: ThumbnailPlan): Promise<Buffer> {
  const video = await confinedPath(PROJECTS_DIR, path.relative(PROJECTS_DIR, path.resolve(ROOT, job.videoPath!)));
  if (!video.ok) throw new ThumbnailError("The video file is not there.");
  const frame = await coverFrame(video.file, at);
  if (!frame) throw new ThumbnailError("The video has no picture at that moment. Try an earlier one.");
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-thumbnail-"));
  try {
    const [picture, out] = [path.join(dir, "frame.jpg"), path.join(dir, "thumbnail.jpg")];
    await fsp.writeFile(picture, frame);
    await run({ out, layout, words, picture, person: lookPicture(projectDir, job, look), ground, accent });
    return await fsp.readFile(out);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

function run(plan: object): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [HELPER], { env: childEnv(), stdio: ["pipe", "ignore", "pipe"], timeout: 60_000 });
    let wrong = "";
    child.stderr.on("data", (d: Buffer) => (wrong += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(wrong.trim().split("\n")[0] || "The browser stopped."))));
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(plan));
  });
}
