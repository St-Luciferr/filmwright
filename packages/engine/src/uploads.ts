import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { DATA_DIR, config } from "./config";
import { SpecError } from "./create";
import { childEnv } from "./env";
import { isClip, readable, requireLocal } from "./files";
import { listJobs } from "./store";
import { CLIP_EXTS, MAX_CLIPS, MAX_CLIP_BYTES, UPLOAD_CHUNK, type AttachedClip, type Job, type VideoSpec } from "./types";

/**
 * Videos attached to a prompt.
 *
 * They arrive in pieces: the studio's request guard buffers a body and cuts it
 * off at 10 MB without failing the request, so one large body would be saved
 * short. Pieces also let a dropped upload carry on from where it stopped.
 *
 * `data/uploads/<id>/` holds `clip.<ext>` and `meta.json`. The run reads the
 * copy there and re-encodes it into its project; the person's file is untouched.
 *
 * On a local studio a video can instead be used where it is (`linkClip`). Its
 * folder here then holds only `meta.json`, so removing it never touches the file.
 */
const run = promisify(execFile);
const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const KEEP_FREE = 2e9;
const ORPHAN_MS = 7 * 24 * 60 * 60_000;

type Meta = { name: string; size: number; file: string; clip?: AttachedClip };

/** The next piece must start where the last one ended. */
export class UploadOffset extends Error {
  constructor(readonly received: number) {
    super(`The upload is at byte ${received}.`);
  }
}

const dirOf = (id: string): string => {
  if (!ID.test(id)) throw new SpecError("Unknown upload.");
  return path.join(UPLOADS_DIR, id);
};

async function readMeta(id: string): Promise<Meta> {
  try {
    return JSON.parse(await fsp.readFile(path.join(dirOf(id), "meta.json"), "utf8")) as Meta;
  } catch {
    throw new SpecError("That attached video is no longer here. Attach it again.");
  }
}

const writeMeta = (id: string, meta: Meta) =>
  fsp.writeFile(path.join(dirOf(id), "meta.json"), JSON.stringify(meta, null, 2));

/** The name is shown to the agent, so nothing in it may read as markup or a new line. */
const cleanName = (raw: string): string =>
  path.basename(raw.replaceAll("\\", "/")).replace(/[\p{C}`<>]/gu, "_").slice(-120);

export async function beginUpload(raw: unknown): Promise<{ id: string }> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const name = typeof b.name === "string" ? cleanName(b.name) : "";
  const ext = path.extname(name).toLowerCase();
  const size = Number(b.size);
  if (!(CLIP_EXTS as readonly string[]).includes(ext)) {
    throw new SpecError(`"${name || "That file"}" is not a video this can use (${CLIP_EXTS.join(", ")}).`);
  }
  if (!Number.isSafeInteger(size) || size <= 0) throw new SpecError(`"${name}" is empty.`);
  if (size > MAX_CLIP_BYTES) {
    throw new SpecError(
      `"${name}" is over ${MAX_CLIP_BYTES / 1e9} GB.` +
        (config.attachByPath ? " It was not found in your home folder or drives to be used where it is. Give its location in the prompt instead." : ""),
    );
  }
  await fsp.mkdir(UPLOADS_DIR, { recursive: true });
  await sweepUploads();
  const { bavail, bsize } = await fsp.statfs(UPLOADS_DIR);
  if (bavail * bsize < size + KEEP_FREE) throw new SpecError(`There is not enough disk space for "${name}".`);

  const id = randomUUID();
  await fsp.mkdir(dirOf(id));
  const file = `clip${ext}`;
  await fsp.writeFile(path.join(dirOf(id), file), "");
  await writeMeta(id, { name, size, file });
  return { id };
}

/** Attach a video by its location. Nothing is copied. */
export async function linkClip(asked: string): Promise<AttachedClip> {
  requireLocal();
  const file = await fsp.realpath(asked).catch(() => {
    throw new SpecError(`There is no file at ${asked}`);
  });
  const name = cleanName(asked);
  if (!isClip(file)) throw new SpecError(`"${name}" is not a video this can use (${CLIP_EXTS.join(", ")}).`);
  // The path is quoted in the brief, so it may not break out of the quotes.
  if (/[\p{C}`]/u.test(file)) throw new SpecError(`Rename "${name}" first: its location has a character this cannot use.`);
  if (!readable(file)) throw new SpecError(`"${name}" cannot be opened.`);
  const facts = await probe(file).catch(() => {
    throw new SpecError(`"${name}" could not be read as a video.`);
  });
  const { size } = await fsp.stat(file);
  await sweepUploads();
  const id = randomUUID();
  await fsp.mkdir(dirOf(id), { recursive: true });
  const clip: AttachedClip = { id, name, path: file, linked: true, ...facts };
  await writeMeta(id, { name, size, file, clip });
  return clip;
}

/** The locations of a video's clips that can no longer be read. */
export const missingClips = (spec: VideoSpec): string[] =>
  (spec.clips ?? []).filter((c) => !readable(c.path)).map((c) => c.path);

/** The files `free-media import` has brought into a project, by where they came from. */
function importedFrom(projectDir: string): Set<string> {
  try {
    const rows = fs.readFileSync(path.join(projectDir, ".media", "imported.jsonl"), "utf8").trim().split("\n");
    return new Set(
      rows
        .map((row) => JSON.parse(row) as { source: string; file: string })
        .filter((row) => fs.existsSync(path.join(projectDir, row.file)))
        .map((row) => row.source),
    );
  } catch {
    return new Set();
  }
}

/**
 * Missing clips a run cannot do without. A continued run has its own version of
 * what it already imported, and a revision starts from a finished video.
 */
export function neededClips(job: Pick<Job, "spec" | "resume" | "revisionOf" | "appliedNotes">, projectDir: string): string[] {
  const gone = missingClips(job.spec);
  if (!gone.length || !job.resume) return gone;
  if (job.revisionOf || job.appliedNotes?.length) return [];
  const have = importedFrom(projectDir);
  return gone.filter((file) => !have.has(file));
}

/** Pieces of one upload are taken one at a time, or two sent at once would both be added. */
const turns = new Map<string, Promise<unknown>>();

/** Add one piece. The last one also checks that the file really is a video. */
export function appendUpload(
  id: string,
  offset: number,
  bytes: Uint8Array,
): Promise<{ received: number; clip?: AttachedClip }> {
  const turn = (turns.get(id) ?? Promise.resolve()).then(() => append(id, offset, bytes));
  const settled = turn.catch(() => undefined).finally(() => {
    if (turns.get(id) === settled) turns.delete(id);
  });
  turns.set(id, settled);
  return turn;
}

async function append(
  id: string,
  offset: number,
  bytes: Uint8Array,
): Promise<{ received: number; clip?: AttachedClip }> {
  const meta = await readMeta(id);
  if (meta.clip) return { received: meta.size, clip: meta.clip };
  const file = path.join(dirOf(id), meta.file);
  const at = (await fsp.stat(file)).size;
  // Every byte is here but it was never checked: the studio stopped in between.
  if (at === meta.size) return finish(id, meta, file);
  // A piece whose reply was lost is sent again; saying where we are is enough.
  if (offset !== at) throw new UploadOffset(at);
  if (bytes.byteLength > UPLOAD_CHUNK || at + bytes.byteLength > meta.size) {
    throw new SpecError("That piece is larger than expected.");
  }
  await fsp.appendFile(file, bytes);
  const received = at + bytes.byteLength;
  return received < meta.size ? { received } : finish(id, meta, file);
}

async function finish(id: string, meta: Meta, file: string): Promise<{ received: number; clip: AttachedClip }> {
  let facts: Pick<AttachedClip, "seconds" | "width" | "height" | "audio">;
  try {
    facts = await probe(file);
  } catch {
    await fsp.rm(dirOf(id), { recursive: true, force: true });
    throw new SpecError(`"${meta.name}" could not be read as a video.`);
  }
  const clip: AttachedClip = { id, name: meta.name, path: file, ...facts };
  await writeMeta(id, { ...meta, clip });
  return { received: meta.size, clip };
}

async function probe(file: string) {
  const { stdout } = await run(
    "ffprobe",
    ["-v", "error", "-show_entries",
      "format=duration:stream=codec_type,width,height:stream_disposition=attached_pic:stream_side_data=rotation",
      "-of", "json", `file:${file}`],
    { timeout: 60_000, maxBuffer: 1 << 24, env: childEnv() },
  );
  const { streams = [], format = {} } = JSON.parse(stdout) as {
    streams?: {
      codec_type?: string; width?: number; height?: number;
      disposition?: { attached_pic?: number }; side_data_list?: { rotation?: number }[];
    }[];
    format?: { duration?: string };
  };
  const video = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const seconds = Number(format.duration);
  if (!video?.width || !video.height || !(seconds > 0)) throw new Error("no video");
  // Phones film sideways and say so in a tag; report the picture as it is seen.
  const turned = video.side_data_list?.some((d) => Math.abs(d.rotation ?? 0) % 180 === 90);
  return {
    seconds: Math.round(seconds * 100) / 100,
    width: turned ? video.height : video.width,
    height: turned ? video.width : video.height,
    audio: streams.some((s) => s.codec_type === "audio"),
  };
}

const inUse = async (): Promise<Set<string>> =>
  new Set((await listJobs()).flatMap((j) => (j.spec.clips ?? []).map((c) => c.id)));

/** Remove an upload no video was made with. */
export async function dropUpload(id: string): Promise<void> {
  const dir = dirOf(id);
  if ((await inUse()).has(id)) throw new SpecError("A video uses that clip.");
  await fsp.rm(dir, { recursive: true, force: true });
}

/** Clear copies attached to a form that was never sent, after a week. */
export async function sweepUploads(now = Date.now()): Promise<void> {
  const ids = (await fsp.readdir(UPLOADS_DIR).catch(() => [])).filter((d) => ID.test(d));
  if (!ids.length) return;
  const used = await inUse();
  for (const id of ids) {
    if (used.has(id)) continue;
    const at = await fsp.stat(path.join(UPLOADS_DIR, id)).then((s) => s.mtimeMs, () => now);
    if (now - at > ORPHAN_MS) await fsp.rm(path.join(UPLOADS_DIR, id), { recursive: true, force: true });
  }
}

/** The clips a request names, by id. Everything but the note comes from our own record. */
export async function attachedClips(raw: unknown): Promise<AttachedClip[]> {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new SpecError("Attached videos must be a list.");
  if (raw.length > MAX_CLIPS) throw new SpecError(`Attach up to ${MAX_CLIPS} videos.`);
  const out: AttachedClip[] = [];
  for (const row of raw as Record<string, unknown>[]) {
    const id = String(row?.id ?? "");
    if (out.some((c) => c.id === id)) continue;
    const meta = await readMeta(id);
    const { name } = meta;
    let { clip } = meta;
    if (clip?.linked) {
      requireLocal();
      const { path: file } = clip;
      if (!readable(file)) {
        throw new SpecError(`"${name}" is no longer at ${file}. Put it back, or remove it and choose it again.`);
      }
      // The file is the person's, so it may have been re-exported since.
      const facts = await probe(file).catch(() => {
        throw new SpecError(`"${name}" could not be read as a video.`);
      });
      clip = { ...clip, ...facts };
    }
    if (!clip || !fs.existsSync(clip.path)) throw new SpecError(`"${name}" has not finished uploading.`);
    const note = typeof row.note === "string" ? row.note.replace(/\s+/g, " ").trim().slice(0, 500) : "";
    out.push({ ...clip, ...(note ? { note } : {}) });
  }
  return out;
}

/** The attached videos as the brief lists them, or an empty string. */
export function clipsSection(spec: VideoSpec): string {
  if (!spec.clips?.length) return "";
  const list = spec.clips.map((c, i) => {
    const facts = `${c.seconds}s, ${c.width}x${c.height}, ${c.audio ? "with sound" : "no sound"}`;
    return `${i + 1}. \`${c.path}\` — "${c.name}", ${facts}${c.note ? `\n   What the person says about it: ${c.note}` : ""}`;
  });
  return `The person attached ${spec.clips.length === 1 ? "this video" : "these videos"} for you to use:

${list.join("\n")}

These are the person's own files. Only read them: never change, move or delete one.
This is their own footage, and the video is to be made with it. Before writing the
script, bring each one in with \`free-media import\` and look at a contact sheet of
it, so that the script is written to what was really filmed. If people speak in one,
\`free-media transcribe\` gives the words and their times. Leave a clip out only if it
cannot serve the intent, and say so in your summary.
`;
}
