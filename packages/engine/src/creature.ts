import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { blenderPath } from "./blender";
import { ROOT } from "./config";
import { runCommand } from "./render";

/**
 * 3D models of real creatures, to measure before one is designed (ADR-0032).
 *
 * A model is looked at and measured, and never goes into a world or a picture.
 * Only licences that allow commercial use are offered, and only the creature's
 * licence as it is published today counts. The search is Sketchfab's, which
 * needs no account; the files come from Objaverse, a public copy of the same
 * models, for the same reason.
 */

const SEARCH = "https://api.sketchfab.com/v3";
const OBJAVERSE = "https://huggingface.co/datasets/allenai/objaverse/resolve/main";
const INDEX = path.join(process.env.FILMWRIGHT_MEDIA_CACHE || path.join(os.homedir(), ".cache/filmwright"), "objaverse/object-paths.json.gz");
/** Under a world being designed: whose models its characters were measured from. */
export const STUDIED = "studied.json";
const MODELS = "reference/models";
const MAX_BYTES = 80_000_000;
const OFFERED = 16;
const BONES = /skull|crani|mandib|skelet|\bbones?\b|\bjaws?\b|tracks?\b|footprint|fossil/i;

/** The licences that allow commercial use with nothing more than a credit. ShareAlike would bind what is made from it. */
const LICENCES: Record<string, string> = { "CC0 Public Domain": "CC0", "CC Attribution": "CC BY 4.0" };
export const mayUse = (label: unknown): string | null => (typeof label === "string" && Object.hasOwn(LICENCES, label) ? LICENCES[label]! : null);

export type Creature = { uid: string; name: string; author: string; licence: string; url: string; faces: number };
/** What a world keeps about a model that was measured for one of its designs. */
export type Studied = Record<string, Omit<Creature, "uid" | "faces">[]>;

type Found = {
  uid: string; name: string; faceCount?: number; isAgeRestricted?: boolean; viewerUrl?: string;
  license?: { label?: string } | null; user?: { displayName?: string }; categories?: { name?: string }[];
  thumbnails?: { images?: { url: string; width: number }[] };
};

/** One line, whatever somebody called their model. */
const plain = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

/** A model that may be used, or why not. */
export function creatureOf(m: Found): Creature | null {
  const licence = mayUse(m.license?.label);
  if (!licence || m.isAgeRestricted || !/^[0-9a-f]{32}$/.test(m.uid)) return null;
  return { uid: m.uid, name: plain(m.name), author: plain(m.user?.displayName) || "unknown", licence, url: `https://sketchfab.com/3d-models/${m.uid}`, faces: m.faceCount ?? 0 };
}

async function get(url: string, ms: number, max = MAX_BYTES): Promise<Buffer> {
  const r = await fetch(url, { headers: { "user-agent": "filmwright" }, signal: AbortSignal.timeout(ms) });
  if (!r.ok || !r.body) throw new Error(`${new URL(url).host} answered ${r.status}.`);
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = r.body.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error("That model is too large. Choose another.");
    }
    parts.push(next.value);
  }
  return Buffer.concat(parts);
}

/** Where Objaverse keeps each model. 20 MB, fetched once. */
async function index(): Promise<Record<string, string>> {
  if (!fs.existsSync(INDEX)) {
    const body = await get(`${OBJAVERSE}/object-paths.json.gz`, 120_000);
    fs.mkdirSync(path.dirname(INDEX), { recursive: true });
    fs.writeFileSync(`${INDEX}.${process.pid}`, body);
    fs.renameSync(`${INDEX}.${process.pid}`, INDEX);
  }
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(INDEX)).toString("utf8")) as Record<string, string>;
}

/** Models of `words` that may be used and can be had, and a picture with all of them on it, numbered in the same order. */
export async function findCreatures(dir: string, words: string, signal: AbortSignal): Promise<{ list: Creature[]; picture: string | null }> {
  const ask = async (extra: string): Promise<Found[]> => {
    const q = new URLSearchParams({ type: "models", downloadable: "true", q: words, count: "24" });
    return (JSON.parse((await get(`${SEARCH}/search?${q}&${extra}`, 30_000)).toString("utf8")) as { results?: Found[] }).results ?? [];
  };
  const animals = "categories=animals-pets";
  const [paths, ...pages] = await Promise.all([
    index(),
    ask(`license=cc0&${animals}`), ask(`license=by&${animals}`), ask(`license=by&${animals}&cursor=24`), ask(`license=by&${animals}&cursor=48`),
  ]);
  const seen = new Map<string, Found>();
  for (const m of pages.flat()) if (creatureOf(m) && paths[m.uid] && (m.faceCount ?? 0) >= 800) seen.set(m.uid, seen.get(m.uid) ?? m);
  // Anywhere else on the site only when there is too little: most of that is something with the animal's name.
  if (seen.size < 6) for (const m of await ask("license=by")) if (creatureOf(m) && paths[m.uid] && (m.faceCount ?? 0) >= 800) seen.set(m.uid, seen.get(m.uid) ?? m);
  // Those named after the creature first: a search also finds what only mentions it.
  const named = (m: Found) => words.toLowerCase().split(/\s+/).filter((w) => m.name.toLowerCase().includes(w)).length;
  const ranked = [...seen.values()].sort((a, b) => named(b) - named(a));
  // Museums scan bones. One or two show where the eyes sit and how long the jaw is; the rest would crowd out the animals.
  const bone = (m: Found) => BONES.test(m.name);
  const best = [...ranked.filter((m) => !bone(m)).slice(0, OFFERED - 2), ...ranked.filter(bone).slice(0, 2)];
  if (!best.length) return { list: [], picture: null };

  const work = path.join(dir, MODELS, "search");
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const list: Creature[] = [];
  for (const [m, shot] of await Promise.all(best.map(async (b) => {
    const small = [...(b.thumbnails?.images ?? [])].sort((x, y) => Math.abs(x.width - 480) - Math.abs(y.width - 480))[0];
    return [b, small ? await get(small.url, 20_000, 5_000_000).catch(() => null) : null] as const;
  }))) {
    if (!shot) continue;
    fs.writeFileSync(path.join(work, `${list.length}.jpg`), shot);
    list.push(creatureOf(m)!);
  }
  if (!list.length) return { list, picture: null };
  const picture = path.join(MODELS, "found.png");
  const inputs = list.flatMap((_, i) => ["-i", path.resolve(work, `${i}.jpg`)]);
  const fit = list.map((_, i) => `[${i}]scale=400:300:force_original_aspect_ratio=decrease,pad=406:306:(ow-iw)/2:(oh-ih)/2,setsar=1,format=rgb24[p${i}]`).join(";");
  const { code } = await runCommand("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", `${fit};${list.map((_, i) => `[p${i}]`).join("")}concat=n=${list.length}:v=1,tile=4x${Math.ceil(list.length / 4)}`, "-frames:v", "1", "-update", "1", path.resolve(dir, picture)], dir, () => {}, signal);
  fs.rmSync(work, { recursive: true, force: true });
  return { list, picture: code === 0 ? picture : null };
}

type Slice = { width: number };
export type Measures = { size: [number, number, number]; length: (Slice & { from_front: number; bottom: number; top: number })[]; height: (Slice & { height: number; front: number; back: number })[] };
export type View = { turn?: number; tilt?: number; box?: number[] };

/** Fetch a model if its licence allows it, draw it from four sides on a grid, and measure it. */
export async function studyCreature(dir: string, uid: string, design: string, view: View, signal: AbortSignal): Promise<{ creature: Creature; sheet: string; measures: Measures }> {
  if (!/^[0-9a-f]{32}$/.test(uid)) throw new Error("A model's id is 32 letters and digits. `creature find <animal>` lists them.");
  const bin = blenderPath();
  if (!bin) throw new Error("Blender is not installed.");
  const folder = path.join(dir, MODELS, uid);
  const card = path.join(folder, "creature.json");
  const file = path.join(folder, "model.glb");
  if (!fs.existsSync(card) || !fs.existsSync(file)) {
    const m = JSON.parse((await get(`${SEARCH}/models/${uid}`, 30_000)).toString("utf8")) as Found;
    const may = creatureOf(m);
    if (!may) throw new Error(`"${plain(m.name)}" may not be used: its licence is ${plain(m.license?.label) || "not given"}. Choose one that \`creature find\` lists.`);
    const where = (await index())[uid];
    if (!where) throw new Error("That model cannot be fetched. Choose one that `creature find` lists.");
    const body = await get(`${OBJAVERSE}/${where}`, 180_000);
    if (body.toString("latin1", 0, 4) !== "glTF") throw new Error("That file is not a 3D model. Choose another.");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, body);
    fs.writeFileSync(card, `${JSON.stringify(may, null, 2)}\n`);
  }
  const creature = JSON.parse(fs.readFileSync(card, "utf8")) as Creature;

  const work = path.join(folder, "views");
  fs.rmSync(work, { recursive: true, force: true });
  let measures: Measures | null = null;
  let tail: string[] = [];
  const box = view.box ? ["--box", view.box.join(",")] : [];
  const { code } = await runCommand(
    bin,
    ["-b", "--factory-startup", "--disable-autoexec", "--python-exit-code", "3", "--python", path.join(ROOT, "packages/engine/story3d/creature.py"), "--", path.resolve(file), path.resolve(work), "--turn", String(view.turn ?? 0), "--tilt", String(view.tilt ?? 0), ...box],
    dir,
    (l) => {
      if (l.startsWith("MEASURED ")) measures = JSON.parse(l.slice(9)) as Measures;
      else tail = [...tail, l].slice(-30);
    },
    signal,
  );
  if (code !== 0 || !measures) throw new Error(`The model could not be measured: ${tail.filter((l) => /Error|nothing/.test(l)).slice(-2).join(" ") || `Blender stopped with code ${code}`}`);
  const sheet = path.join(MODELS, `${uid.slice(0, 8)}${view.box ? "-close" : ""}.png`);
  const tiled = await runCommand("ffmpeg", ["-y", "-v", "error", "-i", path.resolve(work, "%d.png"), "-vf", "drawgrid=w=48:h=48:t=1:color=black@0.35,tile=2x2:padding=6", "-frames:v", "1", "-update", "1", path.resolve(dir, sheet)], dir, () => {}, signal);
  if (tiled.code !== 0) throw new Error("The pictures of the model could not be put together.");
  fs.rmSync(work, { recursive: true, force: true });
  credit(dir, design, creature);
  return { creature, sheet, measures };
}

export function readStudied(world: string): Studied {
  try {
    return JSON.parse(fs.readFileSync(path.join(world, STUDIED), "utf8")) as Studied;
  } catch {
    return {};
  }
}

/** Remember whose model a character was measured from. */
function credit(dir: string, design: string, { name, author, licence, url }: Creature): void {
  const world = path.join(dir, "world");
  const all = readStudied(world);
  if (all[design]?.some((c) => c.url === url)) return;
  all[design] = [...(all[design] ?? []), { name, author, licence, url }];
  fs.mkdirSync(world, { recursive: true });
  fs.writeFileSync(path.join(world, STUDIED), `${JSON.stringify(all, null, 2)}\n`);
}
