import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DATA_DIR } from "./config";
import { STUDIED, readStudied, type Studied } from "./creature";
import { MOODS, PERSON_DO, THINGS, TIMES, WORLD_STYLES, linear, readLook, styleOf, type World, type WorldStyle } from "./episode";
import { editSeries, forgetLooks, lastingLooks, readSeries, type EpisodeMemory } from "./series";
import { VILLAGE_WORLD, type Job, type Planned, type StoryWorld } from "./types";

/**
 * Story worlds (ADR-0030): the characters, places, things and gestures a 3D
 * story is made with.
 *
 * A project has its own copy in `world/`: numbers in `world.json`, and Blender
 * code for how things look. The AI designs it for a new story. Finished designs
 * go to the library, so the next episode starts from the same people and places,
 * and a change there never reaches a video that is already made.
 */
const KIT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "story3d");
export const WORLD_GUIDE = path.join(KIT, "WORLD.md");
export const BACKDROP = path.join(KIT, "backdrop.py");
export const READY_MADE = path.join(KIT, "worlds", "village");
const LIBRARY = path.join(DATA_DIR, "worlds");
const ID = /^[0-9a-f-]{36}$/;
const NAME = /^[a-z][a-z0-9_-]{0,30}$/;
const CAST_NAME = /^[a-z][a-z0-9_]{0,30}$/;
export const WORLD_DIR = "world";
/** Pictures of each design, named by what they show and a mark of how it was then. */
export const SHEETS = path.join(".story3d", "sheets");
/** Which saved world this project's copy is. */
const LINK = path.join(".story3d", "world.json");

const KINDS = ["cast", "sets", "things", "gestures"] as const;
type Kind = (typeof KINDS)[number];
type Meta = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** The video that made each design. Only it may change it. */
  by: Record<string, string>;
  /** Projects set in this world, oldest first. */
  episodes: string[];
};

const json = <T>(file: string): T | null => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
};
const save = (file: string, body: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(body, null, 2)}\n`);
  fs.renameSync(`${file}.part`, file);
};
const mark = (body: unknown) => createHash("sha1").update(typeof body === "string" ? body : JSON.stringify(body)).digest("hex").slice(0, 16);
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Read a world folder. Says what is wrong with it in sentences. */
export function readWorld(dir: string): { world: World | null; problems: string[] } {
  const file = path.join(dir, "world.json");
  if (!fs.existsSync(file)) return { world: null, problems: ["`world/world.json` does not exist yet."] };
  let raw: Partial<World>;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<World>;
  } catch (err) {
    return { world: null, problems: [`\`world/world.json\` is not valid JSON: ${err instanceof Error ? err.message : String(err)}`] };
  }
  const problems: string[] = [];
  const say = (p: string) => void problems.push(p);
  if (!isObject(raw)) return { world: null, problems: ["`world/world.json` must be an object with `name`, `cast` and `sets`."] };
  if (raw.style !== undefined && !WORLD_STYLES.includes(raw.style)) say(`\`style\` is ${JSON.stringify(raw.style)}. A world is drawn as ${WORLD_STYLES.map((s) => `"${s}"`).join(" or ")}.`);
  if (typeof raw.name !== "string" || !raw.name.trim() || raw.name.length > 60) say("`name` is missing, or longer than 60 letters: what this world is called.");
  const code: World["code"] = {};
  for (const kind of KINDS) {
    if (raw[kind] !== undefined && !isObject(raw[kind])) {
      say(`\`${kind}\` must be an object, with a name for each entry.`);
      raw[kind] = {};
    }
    for (const n of Object.keys(raw[kind] ?? {})) {
      if (!(kind === "cast" ? CAST_NAME : NAME).test(n)) say(`${kind} "${n}": use a short name in small letters, like "harbour".`);
      else if (!isObject(raw[kind]![n])) say(`${kind} "${n}" must be an object.`);
      else if (kind !== "gestures") {
        const py = path.join(dir, kind, `${n}.py`);
        if (fs.existsSync(py)) {
          const body = fs.readFileSync(py, "utf8");
          code[`${kind}/${n}`] = { file: path.resolve(py), mark: mark(body) };
          problems.push(...codeProblems(`world/${kind}/${n}.py`, kind, body));
        } else if (kind !== "cast") say(`${kind} "${n}" has no code: write \`world/${kind}/${n}.py\`.`);
      }
    }
  }
  const world = { ...raw, cast: raw.cast ?? {}, sets: raw.sets ?? {}, things: raw.things ?? {}, gestures: raw.gestures ?? {}, code } as World;
  if (problems.length) return { world: null, problems };
  const planned = readPlanned(raw.planned, say).filter((p) => !Object.hasOwn(world[p.kind], p.name));
  if (planned.length) world.planned = planned;
  else delete world.planned;
  if (!Object.keys(world.sets).length) say("`sets` has no place in it.");

  for (const [n, part] of Object.entries(world.cast)) {
    if (part.kind !== "person" && part.kind !== "goat") say(`cast "${n}": \`kind\` is ${JSON.stringify(part.kind)}. There are "person", which can be any creature on two legs, and "goat".`);
    else readLook(n, part, say, styleOf(world));
    if (part.kind === "goat" && code[`cast/${n}`]) say(`cast "${n}": a goat has colours but no code of its own. Remove \`world/cast/${n}.py\`.`);
  }
  for (const n of Object.keys(world.things)) if (THINGS.includes(n)) say(`thing "${n}" is ready-made. Use it, or give yours another name.`);

  const numbers = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x));
  for (const [n, set] of Object.entries(world.sets)) {
    const wrong = (what: string) => say(`sets "${n}": ${what}`);
    if (!numbers(set.bounds, 4) || set.bounds[2] - set.bounds[0] < 2 || set.bounds[3] <= set.bounds[1]) {
      wrong("`bounds` is [x1, y1, x2, y2], where people can walk, at least 2 m wide.");
      continue;
    }
    if (set.bounds[2] - set.bounds[0] > 16 || set.bounds[3] - set.bounds[1] > 8) wrong("`bounds` is larger than 16 by 8 m. Only the part people walk in counts; the scenery can be larger.");
    if (!(Number(set.back) <= -4)) wrong("`back` is how far the camera can go back along y: -4 or less.");
    if (set.light !== undefined && !["sky", "soft", "own"].includes(set.light)) wrong('`light` is "sky", "soft" or "own".');
    const skies = set.sky === undefined ? [] : Array.isArray(set.sky) ? [set.sky] : Object.values(set.sky);
    if (skies.some((s) => !Array.isArray(s) || s.length !== 3 || s.some((c) => !linear(String(c)))) || (isObject(set.sky) && Object.keys(set.sky).some((t) => !TIMES.includes(t)))) wrong('`sky` is three colours like "#ffcc88": low, a little higher, overhead. Or one such list for each time of day.');
    const pairs = (key: "marks" | "places" | "tops" | "solid", size: number, need: boolean): boolean => {
      const all = set[key];
      if (all === undefined && !need) return true;
      if (isObject(all) && Object.values(all).every((v) => numbers(v, size))) return true;
      wrong(`every entry in \`${key}\` is ${size} numbers${key === "solid" ? ": [x1, y1, x2, y2]" : ""}.`);
      return false;
    };
    if (![pairs("marks", 2, true), pairs("places", 3, true), pairs("tops", 3, false), pairs("solid", 4, false)].every(Boolean)) continue;
    if (Object.keys(set.marks).length < 3) wrong("give it at least three `marks` to stand on, with `centre` among them.");
    else if (!set.marks.centre) wrong("one of the `marks` must be `centre`.");
    const [x1, y1, x2, y2] = set.bounds;
    for (const [m, [x, y]] of Object.entries(set.marks)) {
      if (x < x1 || x > x2 || y < y1 || y > y2) wrong(`the mark "${m}" is outside \`bounds\`.`);
      for (const [what, b] of Object.entries(set.solid ?? {})) if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) wrong(`the mark "${m}" is inside ${what}.`);
    }
    if (set.events !== undefined && (!isObject(set.events) || Object.values(set.events).some((v) => typeof v !== "string"))) wrong('`events` is what can happen here, each with a few words: { "opens": "the flower opens" }.');
    else for (const e of Object.keys(set.events ?? {})) if (!fs.readFileSync(code[`sets/${n}`]!.file, "utf8").includes(`since("${e}")`)) wrong(`the event "${e}" is not in \`world/sets/${n}.py\`. Use \`since("${e}")\` in \`live(t, since)\`.`);
    if (set.seats !== undefined && (!Array.isArray(set.seats) || set.seats.some((s) => !set.marks[s]))) wrong("`seats` lists marks where people can sit.");
  }
  for (const [n, g] of Object.entries(world.gestures)) {
    if (PERSON_DO.includes(n)) say(`gesture "${n}" is ready-made. Use it, or give yours another name.`);
    if (!numbers(g.hand, 3) || !numbers(g.elbow, 3)) say(`gesture "${n}": \`hand\` and \`elbow\` are three numbers each.`);
    else {
      const [x, y, z] = g.hand;
      const reach = Math.hypot(x - 0.135, y, z - 0.3);
      if (reach > 0.362) say(`gesture "${n}": the hand is ${reach.toFixed(2)} from the shoulder at [0.135, 0, 0.3]. An arm is 0.36 long.`);
    }
    if (g.mood !== undefined && !Object.hasOwn(MOODS, g.mood)) say(`gesture "${n}": \`mood\` is "${g.mood}". The moods are ${Object.keys(MOODS).join(", ")}.`);
    if (g.beat && (!numbers(g.beat.by, 3) || !(g.beat.every >= 0.2))) say(`gesture "${n}": \`beat\` is { "by": [x, y, z], "every": seconds }, at least 0.2 s.`);
  }
  return problems.length ? { world: null, problems } : { world, problems };
}

/** What is still to be made. Whatever exists by now is left out by the caller. */
function readPlanned(raw: unknown, say: (p: string) => void): Planned[] {
  if (raw === undefined) return [];
  const form = "`planned` is a list of what is still to be made: { \"kind\": \"cast\" or \"sets\", \"name\", \"about\" }.";
  if (!Array.isArray(raw) || raw.length > 40) return say(Array.isArray(raw) ? "`planned` has more than 40 entries. Keep the ones that matter." : form), [];
  const out = new Map<string, Planned>();
  for (const p of raw as Partial<Planned>[]) {
    const { kind, name, about } = isObject(p) ? p : {};
    if ((kind !== "cast" && kind !== "sets") || typeof name !== "string" || typeof about !== "string" || !about.trim()) say(form);
    else if (!(kind === "cast" ? CAST_NAME : NAME).test(name)) say(`planned "${name}": use a short name in small letters, like "harbour".`);
    else if (about.length > 2000) say(`planned "${name}": \`about\` is longer than 2000 letters.`);
    else out.set(`${kind}/${name}`, { kind, name, about: about.trim() });
  }
  return [...out.values()];
}

const MAIN: Record<string, string> = { sets: "build(time)", cast: "dress(p)", things: "make(e, colour)" };
const MAY_IMPORT = ["math", "random", "bpy", "bmesh", "mathutils", "clay", "village", "room", "props", "person", "figure"];

/** A design is drawn again for years, on its own and in any order, so it depends on nothing else. */
function codeProblems(file: string, kind: string, body: string): string[] {
  const out: string[] = [];
  const main = MAIN[kind]!;
  const plain = body.replace(/#.*$/gm, "");
  if (!new RegExp(`^(def ${main.split("(")[0]}\\s*\\(|from \\w+ import .*\\b${main.split("(")[0]}\\b)`, "m").test(plain)) out.push(`\`${file}\` needs \`def ${main}:\`.`);
  for (const m of plain.matchAll(/^\s*(?:from\s+([\w.]+)\s+import|import\s+(.+))/gm)) {
    for (const name of (m[1] ?? m[2]!).split(",").map((x) => x.trim().split(/[\s.]/)[0]!)) {
      if (name && !MAY_IMPORT.includes(name)) out.push(`\`${file}\` imports \`${name}\`. A design may use only ${MAY_IMPORT.join(", ")}.`);
    }
  }
  if (/\brandom\.(?!Random\b)\w+\s*\(/.test(plain) || /\bRandom\(\s*\)/.test(plain)) out.push(`\`${file}\` uses random numbers that differ every time. Use \`random.Random(7)\` and draw from that.`);
  if (/\b(open|exec|eval|__import__)\s*\(|bpy\.ops\.(wm|render|export\w*|import\w*)|bpy\.app|bpy\.data\.libraries/.test(plain)) out.push(`\`${file}\` reads or writes files, or changes how Blender runs. A design only builds shapes.`);
  return out;
}

// ── pictures of each design ─────────────────────────────────────────────────

export type Design = { kind: "cast" | "sets" | "things" | "gestures"; name: string; key: string; print: string; sheet: string };

/** Every design in a world, and the picture that shows it as it is now. */
export function designs(world: World): Design[] {
  return KINDS.flatMap((kind) =>
    Object.entries(world[kind]).map(([name, entry]) => {
      const { about: _a, voice: _v, ...seen } = entry as Record<string, unknown>;
      const print = mark([kind, seen, world.code[`${kind}/${name}`]?.mark ?? "", ...(styleOf(world) === "clay" ? [] : [styleOf(world)])]);
      return { kind, name, key: `${kind}/${name}`, print, sheet: path.join(SHEETS, `${kind}-${name}-${print}.png`) };
    }),
  );
}

// ── the library ─────────────────────────────────────────────────────────────

const home = (id: string) => path.join(LIBRARY, id);
const readMeta = (id: string): Meta | null => (ID.test(id) ? json<Meta>(path.join(home(id), "meta.json")) : null);

/** Where what is made from a world is kept. Nothing is ever written beside the ready-made one's code. */
export const extrasOf = (id: string): string | null => (id === VILLAGE_WORLD.id || readMeta(id) ? home(id) : null);

/** The folder of a saved or ready-made world, or null. */
export const libraryOf = (id: string): string | null => (id === VILLAGE_WORLD.id ? READY_MADE : readMeta(id) ? home(id) : null);

/** The saved world a project belongs to, if its designs were saved. */
export function worldOfProject(slug: string): StoryWorld | null {
  const meta = all().find((m) => m.episodes.includes(slug));
  return meta ? { id: meta.id, name: meta.name } : null;
}

const all = (): Meta[] =>
  (fs.existsSync(LIBRARY) ? fs.readdirSync(LIBRARY) : []).map(readMeta).filter((m): m is Meta => m !== null).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/** How a saved world is drawn, or null when there is none by that id. */
export function worldStyle(id: string): WorldStyle | null {
  const dir = libraryOf(id);
  const world = dir && readWorld(dir).world;
  return world ? styleOf(world) : null;
}

/** A world to choose for a story, or null when there is none by that id. */
export function getWorld(id: string): StoryWorld | null {
  if (id === VILLAGE_WORLD.id) return VILLAGE_WORLD;
  const meta = readMeta(id);
  return meta ? { id: meta.id, name: meta.name } : null;
}

export type SavedWorld = StoryWorld & {
  style: WorldStyle;
  /** What has happened in it so far, oldest first, and what might happen next. */
  story: { premise: string; episodes: Pick<EpisodeMemory, "slug" | "number" | "title" | "summary">[]; next: string[] };
  about: string;
  ready: boolean;
  episodes: number;
  updatedAt: string;
  /** `person`: on two legs, so they can have expressions. */
  cast: { name: string; about: string; picture: string | null; person: boolean }[];
  sets: { name: string; about: string; picture: string | null }[];
  things: string[];
  gestures: string[];
  /** What it is meant to have besides, and nobody has made yet. */
  planned: Planned[];
  /** 3D models of real animals its characters were measured from. */
  studied: Studied[string];
};

function describe(id: string, name: string, dir: string, episodes: number, updatedAt: string): SavedWorld | null {
  const { world } = readWorld(dir);
  if (!world) return null;
  const pictures = fs.existsSync(path.join(dir, "pictures")) ? fs.readdirSync(path.join(dir, "pictures")) : [];
  const shown = (kind: Kind) =>
    designs(world).filter((d) => d.kind === kind && !isPlain(world, d)).map((d) => ({
      name: d.name,
      about: String((world[kind][d.name] as { about?: string }).about ?? ""),
      picture: pictures.find((f) => path.parse(f).name === path.parse(d.sheet).name) ?? null,
    }));
  const studied = [...new Map(Object.values(readStudied(dir)).flat().map((c) => [c.url, c])).values()];
  const { premise, episodes: past, next } = readSeries(dir);
  const story = { premise, next, episodes: past.map(({ slug, number, title, summary }) => ({ slug, number, title, summary })) };
  return { id, name, style: styleOf(world), story, studied, about: world.about ?? "", ready: id === VILLAGE_WORLD.id, episodes, updatedAt, cast: shown("cast").map((c) => ({ ...c, person: world.cast[c.name]!.kind === "person" })), sets: shown("sets"), things: Object.keys(world.things), gestures: Object.keys(world.gestures), planned: world.planned ?? [] };
}

/** Every world a story can be set in: the person's own, newest first, then the ready-made one. */
export function listWorlds(): SavedWorld[] {
  return [
    ...all().map((m) => describe(m.id, m.name, home(m.id), m.episodes.length, m.updatedAt)),
    describe(VILLAGE_WORLD.id, VILLAGE_WORLD.name, READY_MADE, 0, ""),
  ].filter((w): w is SavedWorld => w !== null);
}

/** A picture in a saved world. The names come from a URL. */
export function worldPicture(id: string, file: string): string | null {
  if (!/^[a-z]+-[a-z0-9_-]+-[0-9a-f]{16}\.(png|jpg)$/.test(file)) return null;
  const dir = id === VILLAGE_WORLD.id ? READY_MADE : readMeta(id) ? home(id) : null;
  const at = dir && path.join(dir, "pictures", file);
  return at && fs.existsSync(at) ? at : null;
}

export function renameWorld(id: string, name: string): boolean {
  const meta = readMeta(id);
  const next = name.trim().slice(0, 60);
  if (!meta || !next) return false;
  save(path.join(home(id), "meta.json"), { ...meta, name: next });
  return true;
}

/** What a world is still meant to have, or null when there is no such world. */
export function plannedIn(id: string): Planned[] | null {
  const dir = libraryOf(id);
  return dir ? (readWorld(dir).world?.planned ?? []) : null;
}

/** Take something off that list. False when it is not on it. */
export function dropPlanned(id: string, key: string): boolean {
  const file = readMeta(id) && path.join(home(id), "world.json");
  const kept = file ? json<World>(file) : null;
  if (!file || !kept || !Array.isArray(kept.planned)) return false;
  const planned = kept.planned.filter((p) => `${p.kind}/${p.name}` !== key);
  if (planned.length === kept.planned.length) return false;
  save(file, { ...kept, planned });
  return true;
}

/** Correct what an episode is remembered for, or leave it out of the story. The video stays as it is. */
export const editEpisode = (id: string, slug: string, change: { summary?: string; remove?: boolean }): boolean => readMeta(id) !== null && editSeries(home(id), slug, change);

/** Videos made in it keep their own copy. */
export function deleteWorld(id: string): boolean {
  if (!readMeta(id)) return false;
  fs.rmSync(home(id), { recursive: true, force: true });
  return true;
}

// ── a project's copy ────────────────────────────────────────────────────────

/** Where a character stands until somebody designs a place: a world needs one, and this one is not theirs to look at. */
export const isPlain = (world: World, d: Design): boolean => d.kind === "sets" && world.sets[d.name]?.plain === true;

/** Start a world that only needs its characters. */
export function placeStudio(dir: string, style: WorldStyle = "clay"): void {
  const to = path.join(dir, WORLD_DIR);
  if (fs.existsSync(path.join(to, "world.json"))) return;
  const code = fs.readFileSync(path.join(KIT, "studio.py"), "utf8");
  const studio = {
    about: "A plain studio.", plain: true, light: "soft" as const, back: -9,
    marks: { "off-left": [-4.6, 0], left: [-1.6, 0], centre: [0, 0], right: [1.6, 0], "off-right": [4.6, 0] } as Record<string, [number, number]>,
    places: { up: [0, 0, 2.4] } as Record<string, [number, number, number]>, bounds: [-5, -1, 5, 1] as [number, number, number, number],
  };
  fs.mkdirSync(path.join(to, "sets"), { recursive: true });
  fs.writeFileSync(path.join(to, "sets", "studio.py"), code);
  const world = { name: "", about: "", ...(style === "clay" ? {} : { style }), cast: {}, sets: { studio }, things: {}, gestures: {} };
  save(path.join(to, "world.json"), world);
  const given = designs({ ...world, code: { "sets/studio": { file: "", mark: mark(code) } } } as World).map((d) => `${d.key} ${d.print}`);
  save(path.join(dir, LINK), { id: "new", given } satisfies Link);
}

/** Copy the chosen world into a project. A new story starts with none: the AI designs it. */
export function placeWorld(dir: string, spec: Pick<Job["spec"], "world">): void {
  const id = spec.world?.id ?? "new";
  const to = path.join(dir, WORLD_DIR);
  if (id === "new" || fs.existsSync(path.join(to, "world.json"))) return;
  const from = id === VILLAGE_WORLD.id ? READY_MADE : readMeta(id) ? home(id) : null;
  if (!from) throw new Error(`The story world “${spec.world!.name}” no longer exists. Start a new video and choose another.`);
  for (const part of ["world.json", "cast", "sets", "things", STUDIED]) {
    if (fs.existsSync(path.join(from, part))) fs.cpSync(path.join(from, part), path.join(to, part), { recursive: true, filter: (f) => !f.includes("__pycache__") });
  }
  // Somebody has looked at these already, so they need not be drawn again.
  if (fs.existsSync(path.join(from, "pictures"))) fs.cpSync(path.join(from, "pictures"), path.join(dir, SHEETS), { recursive: true });
  if (id !== VILLAGE_WORLD.id) carryLooks(from, to, path.basename(path.resolve(dir)));
  const world = readWorld(to).world!;
  save(path.join(dir, LINK), {
    id,
    given: designs(world).map((d) => `${d.key} ${d.print}`),
    was: { name: world.name, about: world.about, entries: Object.fromEntries(designs(world).map((d) => [d.key, entryMark(world, d)])) },
  } satisfies Link);
}

/** A haircut two episodes ago is still a haircut: the copy starts with it. The library keeps how they first looked. */
function carryLooks(from: string, to: string, slug: string): void {
  const kept = readSeries(from);
  const own = kept.episodes.find((e) => e.slug === slug);
  const looks = lastingLooks({ ...kept, episodes: kept.episodes.filter((e) => e.slug !== slug && (!own || e.number < own.number)) });
  const file = path.join(to, "world.json");
  const world = json<World>(file);
  const who = Object.keys(looks).filter((n) => world?.cast[n]);
  if (!world || !who.length) return;
  const was = JSON.stringify(world);
  for (const n of who) world.cast[n] = { ...world.cast[n]!, look: { ...world.cast[n]!.look, ...looks[n] } as World["cast"][string]["look"] };
  save(file, world);
  // An option that no longer exists must not stop every episode after it.
  if (!readWorld(to).world) save(file, JSON.parse(was));
}

type Link = {
  id: string;
  /** The designs it was given, as they looked. */
  given?: string[];
  /** The same, with what does not show in a picture: names, descriptions, voices. */
  was?: { name: string; about?: string; entries: Record<string, string> };
};
const entryMark = (world: World, d: Design) => mark(world[d.kind][d.name]);
const link = (dir: string) => json<Link>(path.join(dir, LINK));

/** What this project added to, or changed in, the world it was given. */
export function ownDesigns(dir: string, world: World): Design[] {
  const given = new Set(link(dir)?.given ?? []);
  return designs(world).filter((d) => !given.has(`${d.key} ${d.print}`));
}

/** The characters and places that were not in the world this project was given. */
export function addedDesigns(dir: string): Design[] {
  const { world } = readWorld(path.join(dir, WORLD_DIR));
  const given = new Set((link(dir)?.given ?? []).map((g) => g.split(" ")[0]));
  return world ? designs(world).filter((d) => (d.kind === "cast" || d.kind === "sets") && !given.has(d.key)) : [];
}

/** Everything in this project's world that is not as it was given: for a job that is there to change it. */
export function changedDesigns(dir: string): { set: Design[]; gone: string[]; named: boolean; any: boolean } {
  const { world } = readWorld(path.join(dir, WORLD_DIR));
  if (!world) return { set: [], gone: [], named: false, any: false };
  const was = link(dir)?.was;
  const own = new Set(ownDesigns(dir, world).map((d) => d.key));
  const every = designs(world);
  const set = every.filter((d) => own.has(d.key) || (was && was.entries[d.key] !== entryMark(world, d)));
  const gone = Object.keys(was?.entries ?? {}).filter((key) => !every.some((d) => d.key === key));
  const named = was !== undefined && was.name !== world.name;
  return { set, gone, named, any: set.length + gone.length > 0 || named || (was !== undefined && was.about !== world.about) };
}

/**
 * Keep this project's designs for the next episode.
 *
 * A design belongs to the video that made it, and only that video changes it:
 * a costume for one episode must not become what everybody wears from then on.
 *
 * With `edit`, changing the world is what the person asked for: whatever is
 * different is saved, whoever made it, and it does not count as an episode.
 *
 * With `always`, a story in the ready-made world gets a world of its own even
 * when it designed nothing: what happened in it has to be kept somewhere. It is
 * called `name` then, because "the village" is what they all would be called.
 */
export function saveWorld(dir: string, { edit = false, always = false, name: called = "" } = {}): StoryWorld | null {
  const from = path.join(dir, WORLD_DIR);
  const { world } = readWorld(from);
  if (!world) return null;
  const slug = path.basename(path.resolve(dir));
  const was = link(dir);
  const mine = ownDesigns(dir, world);
  const base = was && was.id !== VILLAGE_WORLD.id ? readMeta(was.id) : null;
  const changes = edit && base ? changedDesigns(dir) : null;
  if (!edit && !always && !base && was?.id === VILLAGE_WORLD.id && !mine.length) return VILLAGE_WORLD;
  const now = new Date().toISOString();
  const id = base?.id ?? randomUUID();
  const own = was?.id === VILLAGE_WORLD.id && called.trim() ? called.trim().slice(0, 60) : world.name.trim();
  const names = new Set(all().filter((m) => m.id !== id).map((m) => m.name).concat(VILLAGE_WORLD.name));
  const naming = !base || changes?.named;
  let name = naming ? own : base.name;
  for (let n = 2; naming && names.has(name); n++) name = `${own} ${n}`;
  const meta: Meta = base ? { ...base, name } : { id, name, createdAt: now, updatedAt: now, by: {}, episodes: [] };
  const to = home(id);
  const kept = json<World>(path.join(to, "world.json")) ?? ({ name, about: world.about, ...(styleOf(world) === "clay" ? {} : { style: styleOf(world) }), cast: {}, sets: {}, things: {}, gestures: {} } as unknown as World);
  if (changes) kept.about = world.about;
  if (edit) kept.planned = world.planned;
  // What the person has now asked for wins over a haircut from an earlier episode.
  if (changes) forgetLooks(to, changes.set.filter((d) => d.kind === "cast").map((d) => d.name));
  for (const d of changes?.set ?? designs(world)) {
    const owner = meta.by[d.key];
    if (!edit && owner !== undefined && owner !== slug) continue;
    meta.by[d.key] = slug;
    (kept[d.kind] as Record<string, unknown>)[d.name] = world[d.kind][d.name];
    const py = path.join(to, d.kind, `${d.name}.py`);
    const src = world.code[d.key]?.file;
    if (src) {
      fs.mkdirSync(path.dirname(py), { recursive: true });
      fs.copyFileSync(src, py);
    } else fs.rmSync(py, { force: true });
    const pictures = path.join(to, "pictures");
    fs.mkdirSync(pictures, { recursive: true });
    const old = new RegExp(`^${d.kind}-${d.name}-[0-9a-f]{16}\\.(png|jpg)$`);
    // The ready-made world's pictures are JPEGs.
    const seen = [d.sheet, d.sheet.replace(/png$/, "jpg")].find((f) => fs.existsSync(path.join(dir, f)));
    for (const f of fs.readdirSync(pictures)) if (old.test(f) && path.parse(f).name !== path.parse(d.sheet).name) fs.rmSync(path.join(pictures, f));
    if (seen) fs.copyFileSync(path.join(dir, seen), path.join(pictures, path.basename(seen)));
  }
  // Something its maker took out again.
  for (const [key, owner] of Object.entries(meta.by)) {
    const [kind, name] = key.split("/") as [Kind, string];
    if (world[kind][name] || (changes ? !changes.gone.includes(key) : owner !== slug)) continue;
    delete meta.by[key];
    delete (kept[kind] as Record<string, unknown>)[name];
    fs.rmSync(path.join(to, kind, `${name}.py`), { force: true });
  }
  if (!edit && !meta.episodes.includes(slug)) meta.episodes.push(slug);
  save(path.join(to, "world.json"), kept);
  // Whose models its characters were measured from. A design that was not saved keeps the credit it had.
  const credits = readStudied(from);
  const studied = Object.fromEntries(Object.entries({ ...readStudied(to), ...Object.fromEntries(Object.entries(credits).filter(([key]) => meta.by[key] === slug)) }).filter(([key]) => meta.by[key]));
  if (Object.keys(studied).length) save(path.join(to, STUDIED), studied);
  else fs.rmSync(path.join(to, STUDIED), { force: true });
  save(path.join(to, "meta.json"), { ...meta, updatedAt: now });
  if (was?.id !== id) save(path.join(dir, LINK), { ...was, id });
  return { id, name: meta.name };
}

