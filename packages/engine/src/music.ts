import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { ROOT } from "./config";
import { SpecError } from "./create";
import { childEnv } from "./env";
import { attachedClips } from "./uploads";

/**
 * Changing the music of a finished video, without the AI.
 *
 * Every project plays its music from one file under `assets/bgm`. A change writes
 * that file again and leaves the composition alone, so the level, the fades and
 * the dips under the voice that were set for the old track hold for the new one.
 * For that to work the new track is first made as loud as the original.
 *
 * The original is kept in `.media/music/`, and every change starts from it, so
 * nothing is lost by trying.
 */
const run = promisify(execFile);
const HELPER = path.join(ROOT, "scripts", "free-media.mjs");

export type Track = { id: string; title: string; seconds: number; feel: string; instruments: string; url: string };

export type Sound = {
  /** What is playing: a title, or null when nobody recorded one. */
  title: string | null;
  /** Decibels from how the video was made. */
  level: number;
  off: boolean;
  /** Whether it is still the track the video was made with. */
  original: boolean;
};

export type SoundChange = {
  /** Absent keeps the track that is there. */
  source?: { track: string } | { upload: string } | "original";
  /** Decibels from how the video was made, or "off". */
  level?: number | "off";
};

type Entry = Record<string, unknown> & { file?: string; title?: string; prompt?: string };
type State = { file: string; sound: Sound; originalEntry: Entry | null; wrote: string };

const STATE = path.join(".media", "music", "state.json");
const LEDGER = path.join(".media", "free-media.jsonl");
/** The track in use before its level is changed, so changing it again loses nothing. */
const BASE = path.join(".media", "music", "base.wav");
const ORIGINAL = path.join(".media", "music", "original.wav");

export const MIN_LEVEL = -18;
export const MAX_LEVEL = 12;

const ffmpeg = (args: string[]) =>
  run("ffmpeg", ["-hide_banner", "-nostdin", "-y", ...args], { maxBuffer: 1 << 24, timeout: 180_000, env: childEnv() });

async function helper(args: string[]): Promise<unknown> {
  try {
    const { stdout } = await run(process.execPath, [HELPER, ...args], { env: childEnv(), timeout: 300_000, maxBuffer: 1 << 24 });
    return JSON.parse(stdout);
  } catch (err) {
    const said = String((err as { stderr?: string }).stderr ?? "").trim().split("\n").at(-1)?.replace(/^free-media: /, "");
    throw new SpecError(said || "The music library did not answer. Try again in a moment.");
  }
}

export const searchMusic = (wanted: string): Promise<Track[]> =>
  helper(["tracks", `--intent=${wanted.slice(0, 200)}`]) as Promise<Track[]>;

/** The file the composition plays as music: the longest one, when an older project has several. */
function musicFile(dir: string): string | null {
  const pages = [path.join(dir, "index.html")];
  try {
    for (const f of fs.readdirSync(path.join(dir, "compositions"), { recursive: true, encoding: "utf8" })) {
      if (f.endsWith(".html")) pages.push(path.join(dir, "compositions", f));
    }
  } catch {
    // Everything may be in index.html.
  }
  const found = new Map<string, number>();
  for (const page of pages) {
    const html = fs.existsSync(page) ? fs.readFileSync(page, "utf8") : "";
    for (const [tag] of html.matchAll(/<audio\b[^>]*>/g)) {
      const src = tag.match(/\bsrc=["'](?:\.\.?\/)*(assets\/(?:bgm|music)\/[^"']+)["']/)?.[1];
      if (!src || src.includes("..")) continue;
      const file = path.join(dir, src);
      // A link could point anywhere, and this file is written to.
      if (fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) found.set(src, fs.statSync(file).size);
    }
  }
  return [...found].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const stamp = (file: string) => {
  const s = fs.statSync(file);
  return `${s.size}:${Math.round(s.mtimeMs)}`;
};

function readState(dir: string, file: string): State | null {
  try {
    const state = JSON.parse(fs.readFileSync(path.join(dir, STATE), "utf8")) as State;
    // A later revision may have made new music, which is then the original.
    return state.file === file && state.wrote === stamp(path.join(dir, file)) ? state : null;
  } catch {
    return null;
  }
}

function lastEntry(dir: string, file: string): Entry | null {
  try {
    const rows = fs.readFileSync(path.join(dir, LEDGER), "utf8").trim().split("\n");
    for (const row of rows.reverse()) {
      try {
        const entry = JSON.parse(row) as Entry;
        if (entry.file === file) return entry;
      } catch {
        // A line cut short by a crash.
      }
    }
  } catch {
    // No ledger.
  }
  return null;
}

/** The music of a video as it is now, or null when it has none. */
export function soundOf(dir: string): Sound | null {
  const file = musicFile(dir);
  if (!file) return null;
  const state = readState(dir, file);
  if (state) return state.sound;
  return { title: lastEntry(dir, file)?.title ?? null, level: 0, off: false, original: true };
}

async function facts(file: string): Promise<{ seconds: number; loud: number | null }> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { env: childEnv() });
  const { stderr } = await ffmpeg(["-i", file, "-af", "ebur128=framelog=quiet", "-f", "null", "-"]);
  const loud = Number(stderr.match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0]);
  // -70 is how it says silence.
  return { seconds: Number(stdout), loud: Number.isFinite(loud) && loud > -69 ? loud : null };
}

/** Write new music into a project. The video changes when it is next rendered. */
export async function applySound(dir: string, change: SoundChange): Promise<Sound> {
  const file = musicFile(dir);
  if (!file) throw new SpecError("This video has no music to change. Ask for some in a note instead.");
  const { level } = change;
  if (level !== undefined && level !== "off" && !(level >= MIN_LEVEL && level <= MAX_LEVEL)) {
    throw new SpecError("That volume is out of range.");
  }
  const live = path.join(dir, file);
  const at = (rel: string) => path.join(dir, rel);
  await fsp.mkdir(path.dirname(at(STATE)), { recursive: true });

  let state = readState(dir, file);
  if (!state) {
    await ffmpeg(["-v", "error", "-i", live, "-ar", "44100", "-ac", "2", at(ORIGINAL)]);
    await fsp.copyFile(at(ORIGINAL), at(BASE));
    state = { file, sound: soundOf(dir)!, originalEntry: lastEntry(dir, file), wrote: "" };
  }
  const sound: Sound = { ...state.sound };
  let entry: Entry | null = null;

  if (change.source === "original") {
    await fsp.copyFile(at(ORIGINAL), at(BASE));
    sound.title = state.originalEntry?.title ?? null;
    sound.original = true;
    entry = state.originalEntry ?? { license: "unknown" };
  } else if (change.source) {
    let from: string;
    if ("track" in change.source) {
      const got = (await helper(["tracks", `--get=${change.source.track}`])) as { file: string; credit: Entry };
      from = got.file;
      entry = got.credit;
    } else {
      const [own] = await attachedClips([{ id: change.source.upload }]);
      if (own?.kind !== "audio") throw new SpecError("That file is not a sound.");
      from = own.path;
      entry = { license: "own", provider: "own", title: own.name };
    }
    const [was, now] = await Promise.all([facts(at(ORIGINAL)), facts(from)]);
    const gain = was.loud !== null && now.loud !== null ? Math.max(-24, Math.min(24, was.loud - now.loud)) : 0;
    const fade = Math.min(1.5, was.seconds / 8);
    await ffmpeg([
      "-v", "error", "-stream_loop", "-1", "-i", from, "-vn", "-t", String(was.seconds),
      "-af", `asetpts=N/SR/TB,volume=${gain.toFixed(2)}dB,alimiter=limit=0.95:level=false,afade=t=in:d=${Math.min(0.3, fade)},afade=t=out:st=${(was.seconds - fade).toFixed(2)}:d=${fade},apad`,
      "-ar", "44100", "-ac", "2", at(BASE),
    ]);
    sound.title = entry.title ?? null;
    sound.original = false;
  }

  if (level !== undefined) {
    sound.off = level === "off";
    if (level !== "off") sound.level = Math.round(level);
  }
  // Written beside the real one and moved over it, so a failure leaves the old music.
  const part = `${live}.new${path.extname(live)}`;
  try {
    await ffmpeg([
      "-v", "error", "-i", at(BASE),
      "-af", sound.off ? "volume=0" : `volume=${sound.level}dB,alimiter=limit=0.95:level=false`,
      "-ar", "44100", "-ac", "2", part,
    ]);
    await fsp.rename(part, live);
  } finally {
    await fsp.rm(part, { force: true });
  }
  if (entry) {
    await fsp.appendFile(at(LEDGER), `${JSON.stringify({ ...entry, at: new Date().toISOString(), file })}\n`);
    await attribute(dir, file, entry);
  }
  await fsp.writeFile(at(STATE), JSON.stringify({ ...state, sound, wrote: stamp(live) } satisfies State, null, 2));
  return sound;
}

/** Keep the project's credit list true to what is in it. */
async function attribute(dir: string, file: string, entry: Entry): Promise<void> {
  const list = path.join(dir, "ATTRIBUTION.md");
  const text = await fsp.readFile(list, "utf8").catch(() => "# Attribution\n\n");
  const kept = text.split("\n").filter((line) => !line.startsWith(`- \`${file}\``)).join("\n");
  const credited = /^cc/i.test(String(entry.license ?? ""));
  if (!credited && kept === text) return;
  const line = `- \`${file}\` — "${entry.title}" by ${entry.creator ?? "unknown"}, ${String(entry.license).toUpperCase()} (${entry.licenseUrl ?? ""}) · ${entry.source ?? ""}\n`;
  await fsp.writeFile(list, credited ? `${kept.trimEnd()}\n${line}` : kept);
}
