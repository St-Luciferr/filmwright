import fs from "node:fs";
import path from "node:path";
import { listJobs, updateJob } from "./store";

/**
 * What a video is called.
 *
 * The slug is made from the prompt's first words before anything is known
 * about the video ("cut-these-two-clips"), and it names a directory, so it
 * never changes. The script opens with a real title; the person may prefer
 * their own.
 */
export const MAX_TITLE = 80;

const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The title a script gives itself, or null when its heading only repeats the slug. */
export function titleFrom(script: string, slug: string): string | null {
  const heading = script.match(/^#\s+(.+)$/m)?.[1];
  if (!heading) return null;
  const title = heading
    .replace(/[*_`]/g, "")
    .replace(/^script\s*[:—–-]\s*/i, "")
    // "short-tiktok-reel (Two weeks left)": the slug, then what it is about.
    .replace(/^[a-z0-9]+(?:-[a-z0-9]+){2,}\s*/, "")
    .replace(/^\((.*)\)$/, "$1")
    .trim();
  if (letters(title).length < 3 || /^script$/i.test(title) || letters(title) === letters(slug)) return null;
  return title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).trimEnd()}…` : title;
}

export function readTitle(projectDir: string, slug: string): string | null {
  try {
    return titleFrom(fs.readFileSync(path.join(projectDir, "SCRIPT.md"), "utf8"), slug);
  } catch {
    return null;
  }
}

/** Give the videos made before titles existed the one in their script. */
export async function nameOldJobs(root: string): Promise<void> {
  for (const job of await listJobs()) {
    if (job.title || job.status === "running" || job.status === "queued") continue;
    const title = readTitle(path.resolve(root, job.projectDir), job.slug);
    if (title) await updateJob(job.id, (j) => void (j.title ??= title));
  }
}
