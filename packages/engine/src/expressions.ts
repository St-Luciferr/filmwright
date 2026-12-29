import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { crc32 } from "node:zlib";
import { SpecError } from "./create";
import { childEnv } from "./env";
import { FPS, compileShot, type Act, type Shot, type World } from "./episode";
import { runCommand } from "./render";
import { drawCutouts } from "./story3d";
import type { CharacterRef, Expression, VideoSpec } from "./types";
import { BACKDROP, designs, extrasOf, libraryOf, readWorld } from "./world";

/**
 * Expression packs (ADR-0033): a saved character as cut-out pictures, for any
 * kind of video and any editor.
 *
 * An expression is a mood, a gesture or both, so a pack is drawn from the
 * character as it is, without a model. Every picture in one is cut to the same
 * frame: changing one for another never makes the character jump.
 */
const run = promisify(execFile);

type Drawn = Expression & { mood: string; do?: string };

/** What anybody can show, before their world adds anything. */
const STANDARD: Drawn[] = [
  { name: "calm", about: "Listening, or saying something plain", mood: "calm" },
  { name: "happy", about: "Pleased, friendly", mood: "happy" },
  { name: "laughing", about: "That is funny", mood: "laughing" },
  { name: "proud", about: "Pleased with the result", mood: "proud" },
  { name: "surprised", about: "I did not expect that", mood: "surprised" },
  { name: "cross", about: "Annoyed; this is wrong", mood: "cross" },
  { name: "sad", about: "It did not work out", mood: "sad" },
  { name: "worried", about: "Something may go wrong", mood: "worried" },
  { name: "curious", about: "Wants to know more", mood: "curious" },
  { name: "tired", about: "This is taking for ever", mood: "tired" },
  { name: "asleep", about: "Bored to sleep, or waiting for a long time", mood: "asleep" },
  { name: "hello", about: "Waves hello or goodbye", mood: "happy", do: "wave" },
  { name: "explaining", about: "Explains with open hands", mood: "happy", do: "open" },
  { name: "thinking", about: "Thinks it over, a hand to the chin", mood: "curious", do: "chin" },
  { name: "unsure", about: "Shrugs: who knows?", mood: "worried", do: "shrug" },
  { name: "celebrating", about: "Both arms up: it worked", mood: "laughing", do: "up" },
  { name: "clapping", about: "Well done", mood: "happy", do: "clap" },
  { name: "thankful", about: "Thanks the viewer", mood: "happy", do: "namaste" },
  { name: "confident", about: "Hands on hips: ready", mood: "proud", do: "hips" },
  { name: "touched", about: "A hand on the heart", mood: "happy", do: "heart" },
  { name: "displeased", about: "Hands on hips: really?", mood: "cross", do: "hips" },
];

/** Everything a character can show: the usual ones, and each gesture of its world. Null for one that cannot have a pack. */
export function expressionsOf(world: World, who: string): Drawn[] | null {
  if (world.cast[who]?.kind !== "person") return null;
  const own = Object.entries(world.gestures).map(([name, g]) => ({ name, about: g.about ?? name.replace(/[_-]/g, " "), mood: g.mood ?? "calm", do: name }));
  return [...STANDARD.filter((s) => !own.some((o) => o.name === s.name)), ...own];
}

/** Changes when the pictures would. */
export function packPrint(world: World, who: string): string {
  const look = designs(world).find((d) => d.key === `cast/${who}`)?.print;
  return createHash("sha1").update(JSON.stringify([1, look, expressionsOf(world, who), world.gestures])).digest("hex").slice(0, 16);
}

/** Long enough to put both hands down, take up the next one, and come to rest in it. */
const EACH = 2.5;
const SETTLED = 2.2;
const WIDTH = 1600;
const HEIGHT = 2700;
/** How many times further away than in a shot the camera stands. */
const FAR = 3;

export type Quality = "draft" | "full";
export type Pack = { print: string; quality: Quality; madeAt: string; list: Expression[] };
const PACK = "pack.json";

export function readPack(dir: string): Pack | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, PACK), "utf8")) as Pack;
  } catch {
    return null;
  }
}

async function fourAtATime<T, R>(items: T[], work: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += 4) out.push(...(await Promise.all(items.slice(i, i + 4).map((item, k) => work(item, i + k)))));
  return out;
}

type Box = { left: number; top: number; right: number; bottom: number };

/** The part of a picture that has anything in it. */
async function filled(file: string, width: number): Promise<Box> {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-i", file, "-vf", "alphaextract,format=gray", "-f", "rawvideo", "-"], { encoding: "buffer", maxBuffer: 1 << 26, env: childEnv() });
  const box = { left: width, top: Infinity, right: -1, bottom: -1 };
  for (let i = 0; i < stdout.length; i++) {
    if (stdout[i]! < 10) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (x < box.left) box.left = x;
    if (x > box.right) box.right = x;
    if (y < box.top) box.top = y;
    box.bottom = y;
  }
  return box;
}

/**
 * Draw a character's pack into `out`: `waist/` and `full/`, a see-through PNG for each, `sheet.png` with all of them in order,
 * and `pack.json`. It is put there whole or not at all. Returns what is wrong with the pictures, in words for whoever designs them.
 */
export async function drawPack(
  dir: string,
  world: World,
  who: string,
  out: string,
  quality: Quality,
  opts: { signal: AbortSignal; onPicture?: (done: number, of: number) => void; only?: string[] },
): Promise<{ list: Expression[]; problems: string[] }> {
  const all = expressionsOf(world, who);
  if (!all) throw new Error(`"${who}" cannot have expressions: only characters on two legs can.`);
  const list = opts.only ? all.filter((e) => opts.only!.includes(e.name)) : all;
  if (!list.length) throw new Error(`There are ${all.map((e) => e.name).join(", ")}.`);
  const acting = list.flatMap((e, i): Act[] => [
    { who, at: i * EACH, mood: e.mood, do: "rest" },
    ...(e.do ? [{ who, at: i * EACH + 0.4, do: e.do, hold: EACH }] : []),
  ]);
  const shot: Shot = { id: `expressions-${who}`, title: who, scene: "", set: "_backdrop", seconds: list.length * EACH, stage: { [who]: { at: "centre", face: "camera", look: "camera" } }, camera: { frame: "full", move: "still" }, acting };
  const seen: World = {
    ...world,
    sets: { _backdrop: { light: "soft", marks: { centre: [0, 0] }, places: {}, bounds: [-4, -2, 4, 1], back: -9 } },
    code: { ...world.code, "sets/_backdrop": { file: BACKDROP, mark: "" } },
  };
  const got = compileShot({ title: "", shots: [] }, shot, { width: WIDTH, height: HEIGHT, captions: false, voices: new Map(), mouth: () => [], world: seen, moments: true });
  if (!got.shot) throw new Error(got.problems.join(" "));
  // Wider than a shot would be, for raised arms and what floats over a head, and not moving. And from further away with a longer
  // lens: from close by, a nose and a raised hand come out too large, and a cut-out does not look like the character's drawing.
  const camera = got.shot.data.camera as { lens: number; at: number[]; at_to: number[]; aim: number[] };
  const away = camera.at.map((v, i) => camera.aim[i]! + (v - camera.aim[i]!) * FAR);
  Object.assign(got.shot.data, { posed: true, cutout: true, camera: { ...camera, lens: camera.lens * 0.72 * FAR, at: away, at_to: away } });

  const work = `${out}.part`;
  fs.rmSync(work, { recursive: true, force: true });
  for (const d of ["raw", "waist", "full"]) fs.mkdirSync(path.join(work, d), { recursive: true });
  try {
    const frames = list.map((_, i) => Math.round((i * EACH + SETTLED) * FPS));
    const scale = quality === "full" ? 100 : 34;
    const waist = await drawCutouts(dir, got.shot, path.join(work, "raw"), frames, { scale, samples: quality === "full" ? 32 : 8 }, opts);
    const raw = frames.map((f) => path.join(work, "raw", `${String(f).padStart(5, "0")}.png`));
    // As they were drawn: a PNG says its size in its first bytes.
    const head = fs.readFileSync(raw[0]!).subarray(16, 24);
    const [width, height] = [head.readUInt32BE(0), head.readUInt32BE(4)];
    const boxes = await fourAtATime(raw, (file) => filled(file, width));
    const problems = boxes.flatMap((b, i) =>
      b.right < 0 ? [`"${list[i]!.name}" is empty.`] : b.left <= 1 || b.top <= 1 || b.right >= width - 2 ? [`"${list[i]!.name}" goes out of the picture. Bring the hands, or what floats round the head, closer.`] : [],
    );
    const pad = Math.round(height * 0.006);
    // The same distance on both sides, so that the character stands in the middle.
    const half = Math.min(width / 2, Math.max(...boxes.flatMap((b) => [width / 2 - b.left, b.right - width / 2])) + pad);
    const top = Math.max(0, Math.min(...boxes.map((b) => b.top)) - pad);
    const cut = (bottom: number) => {
      const h = Math.min(height, Math.round(bottom)) - top;
      return `crop=${2 * Math.floor(half)}:${2 * Math.floor(h / 2)}:${Math.floor(width / 2 - Math.floor(half))}:${top}`;
    };
    const cuts = { waist: cut(waist * height), full: cut(Math.max(...boxes.map((b) => b.bottom)) + pad) };
    await fourAtATime(list, async (e, i) => {
      await run("ffmpeg", ["-v", "error", "-i", raw[i]!, "-filter_complex", `split[a][b];[a]${cuts.waist}[w];[b]${cuts.full}[f]`, "-map", "[w]", path.join(work, "waist", `${e.name}.png`), "-map", "[f]", path.join(work, "full", `${e.name}.png`)], { env: childEnv() });
      fs.renameSync(raw[i]!, path.join(work, "raw", `${String(i).padStart(3, "0")}.png`));
    });
    const across = Math.min(7, list.length);
    const { code } = await runCommand("ffmpeg", [
      "-v", "error", "-i", path.join(work, "raw", "%03d.png"),
      "-filter_complex", `[0]${cuts.waist},scale=300:-2[c];color=0xb9c4cc:s=300x1000[bg];[bg][c]scale2ref[g][c2];[g][c2]overlay=shortest=1,tile=${across}x${Math.ceil(list.length / across)}:padding=6:color=0x20242c`,
      "-frames:v", "1", "-update", "1", path.join(work, "sheet.png"),
    ], dir, () => {}, opts.signal);
    if (code !== 0) throw new Error("The sheet of expressions could not be put together.");
    fs.rmSync(path.join(work, "raw"), { recursive: true, force: true });
    const plain = list.map(({ name, about }) => ({ name, about }));
    fs.writeFileSync(path.join(work, PACK), `${JSON.stringify({ print: packPrint(world, who), quality, madeAt: new Date().toISOString(), list: plain } satisfies Pack, null, 2)}\n`);
    fs.rmSync(out, { recursive: true, force: true });
    fs.renameSync(work, out);
    return { list: plain, problems };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// ── in the library ──────────────────────────────────────────────────────────

const NAME = /^[a-z][a-z0-9_-]{0,30}$/;

/** Where a saved character's pack is kept, or null when there is no such character. */
export function packDir(worldId: string, who: string): string | null {
  const home = NAME.test(who) ? extrasOf(worldId) : null;
  return home && path.join(home, "expressions", who);
}

/** One picture of a pack. The names come from a URL. */
export function packPicture(worldId: string, who: string, size: string, name: string): string | null {
  const dir = packDir(worldId, who);
  if (!dir || !["waist", "full"].includes(size) || !NAME.test(name)) return null;
  const file = path.join(dir, size, `${name}.png`);
  return fs.existsSync(file) ? file : null;
}

/** A pack in one file. PNGs do not get smaller, so they are stored as they are. */
export function packZip(worldId: string, who: string): Buffer | null {
  const dir = packDir(worldId, who);
  const pack = dir && readPack(dir);
  if (!pack) return null;
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const name of ["waist", "full"].flatMap((size) => pack.list.map((e) => `${size}/${e.name}.png`))) {
    const body = fs.readFileSync(path.join(dir, name));
    const file = Buffer.from(`${who}/${name}`);
    // Version, flags, method, time, date (1 January 1980), then what is in it.
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(0x21, 8);
    facts.writeUInt32LE(crc32(body), 10);
    facts.writeUInt32LE(body.length, 14);
    facts.writeUInt32LE(body.length, 18);
    facts.writeUInt16LE(file.length, 22);
    const entry = Buffer.alloc(20);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    index.push(entry.subarray(0, 6), facts, Buffer.alloc(10), u32(at), file);
    parts.push(u32(0x04034b50), facts, file, body);
    at += 30 + file.length + body.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  const count = pack.list.length * 2;
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}
const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};

export type SavedPack = { list: Expression[]; madeAt: string; /** The character or its gestures have changed since. */ old: boolean };

export function savedPack(worldId: string, who: string): SavedPack | null {
  const dir = packDir(worldId, who);
  const pack = dir && readPack(dir);
  if (!pack) return null;
  const { world } = readWorld(libraryOf(worldId)!);
  return { list: pack.list, madeAt: pack.madeAt, old: !world || packPrint(world, who) !== pack.print };
}

// ── in a video ──────────────────────────────────────────────────────────────

/** A character as a request names them, with what they can show. Looked up here: a request only gives names. */
export function characterFor(raw: unknown): NonNullable<VideoSpec["character"]> {
  const { worldId, name } = (raw ?? {}) as Partial<CharacterRef>;
  const from = typeof worldId === "string" && typeof name === "string" ? libraryOf(worldId) : null;
  const part = from && readWorld(from).world?.cast[name!];
  if (!part) throw new SpecError("That character no longer exists.");
  const pack = savedPack(worldId!, name!);
  if (!pack) throw new SpecError("That character has no expressions yet. Make them in Story worlds.");
  return { worldId: worldId!, name: name!, about: part.about ?? "", list: pack.list };
}

const PLACE = (name: string) => path.join("assets", "character", name);

/** Copy the pictures into the project, so that a later change to the character does not reach a finished video. */
export function placeCharacter(projectDir: string, { character }: Pick<VideoSpec, "character">): void {
  if (!character) return;
  const to = path.join(projectDir, PLACE(character.name));
  if (fs.existsSync(to)) return;
  const from = packDir(character.worldId, character.name);
  if (!from || !readPack(from)) throw new Error(`The expressions of ${character.name} are no longer there. Make them again in Story worlds, then continue.`);
  for (const size of ["waist", "full"]) fs.cpSync(path.join(from, size), path.join(to, size), { recursive: true });
}

/** The character as the brief tells of them, or an empty string. */
export function characterSection({ character }: Pick<VideoSpec, "character">): string {
  if (!character) return "";
  const at = PLACE(character.name);
  return `## Character: ${character.name}

${character.about ? `${character.about}\n\n` : ""}This character presents the video. They are ready-made pictures, see-through PNGs: \`${at}/waist/<expression>.png\`, from the
waist up, and \`${at}/full/<expression>.png\`, head to foot. Every picture in a folder is the same size with the character in the same place.

${character.list.map((e) => `- \`${e.name}\`: ${e.about}`).join("\n")}

- Show them in most scenes, beside what the scene is about: large enough to read the face, and clear of the text and the captions.
- Choose the expression that fits the words being said then, and change it when the feeling changes. Swap one picture for another in the same place and size,
  with a small quick pop. Between changes, let them move a little: a slow breath, a small tilt, sliding in and out.
- The waist picture ends in a straight cut: put that edge at the bottom of the frame, or behind something.
- Never redraw, recolour, stretch or mirror them, and draw no other version of them. Put them on a ground they stand out from.
- Write the file for each scene in \`STORYBOARD.md\`, so that whoever builds the scene uses that one. In the script, give them things to react to.
`;
}
