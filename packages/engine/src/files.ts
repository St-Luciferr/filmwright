import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { config } from "./config";
import { CLIP_EXTS, PICK_SAMPLE, type PickedFile } from "./types";

/**
 * Using a video that is already on this computer, where it is.
 *
 * Only when the studio is local: on a server this would be the server's disk.
 */
export class NotLocal extends Error {
  constructor() {
    super("This studio is hosted, so it cannot use files by their location. Upload the video instead.");
  }
}

export function requireLocal(): void {
  if (!config.attachByPath) throw new NotLocal();
}

export const isClip = (name: string): boolean =>
  (CLIP_EXTS as readonly string[]).includes(path.extname(name).toLowerCase());

/** Drives the system has mounted where people's drives go. */
async function drives(): Promise<string[]> {
  if (process.platform === "darwin") {
    return (await fsp.readdir("/Volumes").catch(() => [])).map((v) => path.join("/Volumes", v));
  }
  const mounts = await fsp.readFile("/proc/mounts", "utf8").catch(() => "");
  return mounts
    .split("\n")
    .map((line) => (line.split(" ")[1] ?? "").replace(/\\([0-7]{3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8))))
    .filter((m) => /^\/(media|mnt|run\/media)\/./.test(m));
}

/** Where a person's files are: the home folder and connected drives. */
async function roots(): Promise<string[]> {
  const all = [os.homedir(), ...(await drives())].map((dir) => fsp.realpath(dir).catch(() => null));
  return [...new Set((await Promise.all(all)).filter((dir) => dir !== null))];
}

/** The same fingerprint the form takes of a chosen file: its first and last bytes. */
async function sampleOf(file: string, size: number): Promise<string> {
  const handle = await fsp.open(file, "r");
  try {
    const hash = createHash("sha256");
    for (const at of [0, Math.max(0, size - PICK_SAMPLE)]) {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(PICK_SAMPLE), 0, PICK_SAMPLE, at);
      hash.update(buffer.subarray(0, bytesRead));
    }
    return hash.digest("hex");
  } finally {
    await handle.close();
  }
}

/**
 * Find where a file chosen or dropped in the form is.
 *
 * A browser hides its location, but gives its name, size, date
 * and contents. All four have to match. Shallow folders are searched first, and
 * the search gives up after a few seconds; the file is then copied instead. A large
 * file is searched for longer, because copying it costs more.
 */
export async function findPicked(raw: PickedFile, budgetMs = raw?.size > 2e8 ? 15_000 : 4000): Promise<string | null> {
  requireLocal();
  // A drive that has stopped answering must not hold up the form past the limit.
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), budgetMs);
  });
  return Promise.race([search(raw, budgetMs), late]).finally(() => clearTimeout(timer));
}

async function search(raw: PickedFile, budgetMs: number): Promise<string | null> {
  const { name, size, modified, sample } = raw ?? {};
  if (typeof name !== "string" || !isClip(name) || !(size > 0) || !Number.isFinite(modified)) return null;
  const until = Date.now() + budgetMs;
  const seen = new Set<string>();
  let level = await roots();
  while (level.length) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 32) {
      if (Date.now() > until) return null;
      const found = await Promise.all(
        level.slice(i, i + 32).map(async (dir) => {
          if (seen.has(dir)) return null;
          seen.add(dir);
          let hit: string | null = null;
          for (const d of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
            const full = path.join(dir, d.name);
            if (d.isDirectory()) {
              if (!d.name.startsWith(".") && d.name !== "node_modules") next.push(full);
            } else if (d.name === name) {
              const stat = await fsp.stat(full).catch(() => null);
              if (
                stat?.isFile() && stat.size === size && Math.abs(stat.mtimeMs - modified) < 1000 &&
                (await sampleOf(full, size).catch(() => "")) === sample
              ) hit = full;
            }
          }
          return hit;
        }),
      );
      const hit = found.find((f) => f !== null);
      if (hit) return hit;
    }
    level = next;
  }
  return null;
}

/** Whether a video is still there to be read. */
export function readable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.R_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}
