import { createHash } from "node:crypto";
import { WORLD_STYLES, type Planned, type WorldStyle } from "./types";

export { WORLD_STYLES, type WorldStyle };

/**
 * A 3D story's shot list (ADR-0029).
 *
 * The AI writes this as data: who is where, what they do and say, and how it is
 * framed. Everything here is arithmetic on that data, so a shot that would put
 * one character through another is refused before anything is drawn. `story3d.ts`
 * does the drawing.
 */

export const FPS = 12;

type XY = [number, number];
type XYZ = [number, number, number];
type Box = [number, number, number, number];

/** A place: the spots people stand on, what they can look at, and what is in the way. In metres. */
export type Place = {
  about?: string;
  /** The platform's own, for a character without a place (`placeStudio`). */
  plain?: boolean;
  /** Daylight and a sky (the usual), soft light for a room, or its own code lights it. */
  light?: "sky" | "soft" | "own";
  /** Another sky: its colours low, a little higher and overhead, for every time of day or by time. */
  sky?: string[] | Record<string, string[]>;
  marks: Record<string, XY>;
  /** Marks where people can sit. */
  seats?: string[];
  places: Record<string, XYZ>;
  /** Where things can be put down. */
  tops?: Record<string, XYZ>;
  bounds: Box;
  solid?: Record<string, Box>;
  /** What can happen here, such as a flower opening, and what it looks like. A shot says when. */
  events?: Record<string, string>;
  /** How far back the camera can go, along y. */
  back: number;
};
export type Gesture = { hand: XYZ; elbow: XYZ; curl?: number; point?: boolean; twist?: number; both?: boolean; seconds?: number; beat?: { by: XYZ; every: number }; about?: string; /** The face that goes with it, in a picture of it. */ mood?: string };
export type Part = { kind: "person" | "goat"; voice?: string; about?: string; look?: Record<string, unknown> };
export const styleOf = (world: Pick<World, "style">): WorldStyle => world.style ?? "clay";
/** Everything a story is set in: who, where, what they hold and how they move (ADR-0030). */
export type World = {
  name: string;
  about?: string;
  /** How it is drawn (ADR-0037). Without one: clay, the first look there was. */
  style?: WorldStyle;
  cast: Record<string, Part>;
  sets: Record<string, Place>;
  things: Record<string, { about?: string; drink?: boolean }>;
  gestures: Record<string, Gesture>;
  /** What is still to be made, one at a time. */
  planned?: Planned[];
  /** Blender code by what it draws ("sets/harbour"): its file, and a mark that changes when it does. */
  code: Record<string, { file: string; mark: string }>;
};
/** What everywhere has to look at. */
const EVERYWHERE: Record<string, XYZ> = { left: [-8, 0, 0.9], right: [8, 0, 0.9], ground: [0, -0.8, 0] };
export const TIMES = ["morning", "day", "evening", "night"];

const COLOURS: Record<string, string> = {
  light: "#f0c2a0", tan: "#d59a6b", brown: "#b67b57", dark: "#7a4a32",
  black: "#2a2130", grey: "#9a96a0", white: "#efe9df", red: "#b8262c", ginger: "#a8521f",
};
const HAIR = ["short", "plait", "bun", "long", "bald"];
const HATS = ["topi", "straw", "scarf"];
export const THINGS = ["bread", "apple", "ball", "flower", "book", "letter", "cup", "basket", "stick", "lantern"];

/** What an anime figure is made of (`figure.py`), besides what everybody has. */
const ANIME = {
  age: ["child", "teen", "adult"],
  style: ["short", "messy", "spiky", "bob", "long", "ponytail", "twintails", "bun", "braid", "slick", "bald"],
  gaze: ["round", "gentle", "sharp"],
  top: ["tee", "shirt", "hoodie", "jacket", "coat", "robe", "dress", "vest"],
  bottom: ["trousers", "shorts", "skirt", "long skirt"],
};
/** What can be laid over a picture (`anime.py`), and how long it lasts if nobody says. */
const EFFECTS: Record<string, number | null> = { petals: null, leaves: null, snow: null, rain: null, embers: null, sparkles: null, lines: 0.8, speed: 1, flash: 0.35, shake: 0.5, dark: 1.5 };

/** A colour as Blender wants it: linear light, not the screen's numbers. */
export function linear(colour: string): XYZ | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(COLOURS[colour] ?? colour)?.[1];
  if (!hex) return null;
  return [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return Number((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(4));
  }) as XYZ;
}

type Channels = Record<string, number>;
const CALM: Channels = { smile: 0.5, brow: 0, worry: 0, happy: 0, lid: 0.05, eyes: 1, gape: 0, nod: 0, lean: 0, stretch: 0, crouch: 0, head_tilt: 0 };
/** What a face and body do for a feeling. */
export const MOODS: Record<string, Channels> = {
  calm: CALM,
  happy: { ...CALM, smile: 1, brow: 0.3 },
  laughing: { ...CALM, happy: 1, smile: 1, stretch: 0.02, nod: -5, gape: 0.35 },
  proud: { ...CALM, happy: 1, smile: 1, stretch: 0.02, nod: -5, head_tilt: 5 },
  surprised: { ...CALM, eyes: 1.16, brow: 1, smile: 0.2, gape: 0.45 },
  cross: { ...CALM, worry: -1, brow: -0.5, smile: -0.7, lid: 0.4, lean: -5, head_tilt: 4 },
  sad: { ...CALM, worry: 0.9, brow: 0.1, smile: -0.6, lid: 0.35, nod: 9, crouch: 0.012 },
  worried: { ...CALM, worry: 0.9, brow: 0.5, smile: -0.3 },
  curious: { ...CALM, brow: 0.8, smile: 0.45, lean: 5, head_tilt: 8 },
  tired: { ...CALM, worry: 0.5, lid: 0.55, smile: -0.1, nod: 5, crouch: 0.012 },
  asleep: { ...CALM, lid: 1, smile: 0.25, nod: 13, head_tilt: 8 },
};
/** One hand, both hands, or a movement over in a moment. */
const ONE_HAND = ["wave", "show", "heart", "chin"];
const BOTH_HANDS = ["open", "hips", "up", "namaste", "clap", "shrug", "read", "lap", "rest"];
/** Lifting a cup to the mouth, with the hand that holds it. */
const DRINK = "drink";
const MOMENTS = ["nod", "shake", "bow", "jump", "surprise"];
export const PERSON_DO = [...ONE_HAND, ...BOTH_HANDS, ...MOMENTS, DRINK, "sit", "stand"];
const GOAT_DO: Record<string, Channels | "bleat"> = {
  bleat: "bleat",
  chew: { chew: 1 }, still: { chew: 0, wag: 0.25, ears: 0, neck: 36, lid: 0.12, lie: 0, roll: 0 },
  wag: { wag: 1, ears: 0.6 }, listen: { neck: 16, ears: 1, roll: -8 }, look_up: { neck: 10, ears: 0.6 },
  sniff: { neck: 78, reach: 0.4 }, graze: { neck: 128, reach: 1, chew: 1 }, sulk: { neck: 66, ears: -0.7, lid: 0.45 },
  lie: { lie: 1 }, sleep: { lie: 1, lid: 1, neck: 74, ears: -0.5, wag: 0 },
};

/** Gestures that end by themselves, after so many seconds. */
const ENDS: Record<string, number> = { wave: 1.6, clap: 1.8, up: 1.7, shrug: 1.1, namaste: 1.8 };

export type Where = string | number[] | { beside: string; side?: "left" | "right"; gap?: number };
export type When = number | string;
export type Act = {
  who: string;
  at?: When;
  over?: number;
  walk?: Where;
  pace?: "slow" | "normal" | "run";
  mood?: string;
  do?: string;
  hand?: "left" | "right";
  /** How long a wave, a clap or a pointing arm lasts, in seconds. */
  hold?: number;
  look?: string | number[];
  face?: string | number;
  point?: string;
  reach?: string;
  pet?: string;
  eat?: string;
  give?: { thing: string; to: string };
  pick?: string;
  put?: { thing: string; at: Where };
};
export type Shot = {
  id: string;
  title: string;
  /** What the viewer sees, in one sentence. */
  scene: string;
  set: string;
  time?: string;
  seconds?: number;
  stage: Record<string, { at: Where; face?: string | number; mood?: string; look?: string | number[]; do?: string }>;
  things?: Record<string, { kind: string; colour?: string; with?: string; hand?: "left" | "right"; at?: Where; size?: number }>;
  camera?: { frame?: string; on?: string[]; angle?: number; height?: string; move?: string };
  lines?: { id: string; who: string; at?: When }[];
  acting?: Act[];
  sounds?: { file: string; at?: When; volume?: number }[];
  /** What happens in the place itself, and when. Before 0: it has already happened. */
  events?: { what: string; at: When }[];
  /** Laid over the picture: rain, petals, speed lines, a flash. */
  effects?: { what: string; at?: When; hold?: number; much?: number }[];
  /** Words over the picture, such as the title of the episode. */
  card?: { text: string; small?: string; at?: When; hold?: number };
};
export type Episode = {
  title: string;
  /** Changes to the world's cast for this episode, and people only in this one. */
  cast?: Record<string, Partial<Part>>;
  shots: Shot[];
};

export type Word = { text: string; start: number; end: number };
/** A recorded line: how long it runs, and its words. */
export type Voice = { seconds: number; words: Word[] };

export type Compiled = {
  id: string;
  seconds: number;
  /** The shot as `shoot.py` reads it. */
  data: Record<string, unknown>;
  /** Changes when the picture would. */
  print: string;
  lines: { id: string; who: string; at: number; words: Word[]; seconds: number }[];
  /** Set over the clip as text, so changing it draws nothing again. */
  card?: { text: string; small?: string; at: number; hold: number };
  /** The same, beside something in the picture (`film.ts`). */
  labels?: Label[];
  /** Drawn by the shot's own code, with `roll.py`. */
  film?: true;
  sounds: { file: string; at: number; volume: number }[];
};

/** Words beside a point the shot has marked, or at a fixed place: [across, down], from 0 to 1. */
export type Label = { text: string; small?: string; on: string | [number, number]; side: "left" | "right" | "above" | "below"; at: number; hold: number };

type Mouth = (words: Word[], frames: number) => number[][];

const round = (n: number, to = 1000) => Math.round(n * to) / to;
const deg = (r: number) => (r * 180) / Math.PI;
const list = (names: Iterable<string>) => [...names].map((n) => `"${n}"`).join(", ");
const isXY = (v: unknown): v is XY => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n));
const isXYZ = (v: unknown): v is XYZ => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n));
const between = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** How far a point is from a line between two others. */
function fromSegment(p: XY, a: XY, b: XY): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const k = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(p[0] - a[0] - dx * k, p[1] - a[1] - dy * k);
}

type Look = { size: number } & Record<string, unknown>;

/** Proportions a design may change, and how far before the acting no longer fits the body. */
const SHAPE: Record<string, [number, number]> = { head: [0.75, 1.3], wide: [0.85, 1.25], tall: [0.85, 1.25], build: [0.75, 1.6], limbs: [0.7, 1.5], eyes: [0.75, 1.15], nose: [0, 2.5], above: [0, 0.6] };

/** Who is in this episode: the world's people, as this episode dresses them, and its own. */
export function castOf(world: World, episode: Episode): Record<string, Part> {
  const out = { ...world.cast };
  for (const [n, part] of Object.entries(episode.cast ?? {})) {
    const known = world.cast[n];
    out[n] = known ? { ...known, look: { ...known.look, ...part?.look } } : (part as Part);
  }
  return out;
}

/** What a character looks like, in numbers. Unknown words are reported, not guessed. */
export function readLook(name: string, part: Part, say: (p: string) => void, world: WorldStyle = "clay"): Look {
  const raw = part.look ?? {};
  const goat = part.kind === "goat";
  // In an anime world a person is a tall figure, unless they are asked for `small`: the round body, for a mascot or an animal.
  const anime = world === "anime" && !goat && raw.small !== true;
  const known = goat ? ["size", "coat", "patch", "collar", "horns"] : ["size", "skin", "hair", "style", "wear", "cloth", "trim", "legs", "shoes", "hat", "flower", "earrings", "glasses", "beard", "moustache", "iris", "lip", "blush", "lash", ...Object.keys(SHAPE), ...(world === "anime" ? ["small"] : []), ...(anime ? [...Object.keys(ANIME), "under", "socks", "sock", "tie", "scarf", "headband", "part"] : [])];
  for (const k of Object.keys(raw)) if (!known.includes(k)) say(`cast "${name}": \`look.${k}\` is not something that can be set. Use ${list(known)}.`);
  const colour = (key: string, fallback: string): XYZ => {
    const v = raw[key] === undefined ? fallback : String(raw[key]);
    const c = linear(v);
    if (!c) say(`cast "${name}": \`look.${key}\` is "${v}". Use a colour like "#c23a6b"${key === "skin" || key === "hair" ? ` or ${list(Object.keys(COLOURS))}` : ""}.`);
    return c ?? [0.5, 0.5, 0.5];
  };
  const oneOf = (key: string, options: string[], fallback?: string) => {
    const v = raw[key] ?? fallback;
    if (v !== undefined && !options.includes(String(v))) say(`cast "${name}": \`look.${key}\` is "${String(v)}". Use ${list(options)}.`);
    return v;
  };
  const size = typeof raw.size === "number" ? raw.size : 1;
  if (size < 0.6 || size > 1.4) say(`cast "${name}": \`look.size\` is ${size}. Children are about 0.85 to 1, adults 1.2 to 1.35.`);
  if (goat) return { size, coat: colour("coat", "#eee4d5"), patch: colour("patch", "#ab6f44"), collar: colour("collar", "#d93c69"), horns: raw.horns !== false };
  if (anime) {
    const given = (keys: string[]) => Object.fromEntries(keys.filter((k) => raw[k] !== undefined).map((k) => [k, colour(k, "")]));
    const numbers = (of: Record<string, [number, number]>) =>
      Object.fromEntries(Object.entries(of).filter(([k]) => raw[k] !== undefined).map(([k, [lo, hi]]) => {
        const v = Number(raw[k]);
        if (!(v >= lo && v <= hi)) say(`cast "${name}": \`look.${k}\` is ${JSON.stringify(raw[k])}. Use a number from ${lo} to ${hi}.`);
        return [k, v];
      }));
    for (const k of ["wear", "hat", "nose"]) if (raw[k] !== undefined) say(`cast "${name}": \`look.${k}\` is for the round body. An anime figure has \`top\` and \`bottom\`; make a hat in its own code.`);
    return {
      size, skin: colour("skin", "light"), hair: colour("hair", "black"), cloth: colour("cloth", "#34507e"), trim: colour("trim", "#e8e4da"), legs: colour("legs", "#2b2f42"), shoes: colour("shoes", "#4a3226"),
      ...Object.fromEntries(Object.entries(ANIME).filter(([k]) => raw[k] !== undefined || k === "style").map(([k, options]) => [k, oneOf(k, options, k === "style" ? "short" : undefined)])),
      ...given(["iris", "lip", "blush", "lash", "under", "socks", "tie"]), ...numbers({ ...SHAPE, sock: [0, 0.9], part: [-1, 1] }),
      ...Object.fromEntries(["flower", "earrings", "glasses", "beard", "moustache", "scarf", "headband"].filter((k) => raw[k]).map((k) => [k, true])),
      figure: true,
    };
  }
  return {
    ...(raw.small === true ? { small: true } : {}),
    size, skin: colour("skin", "brown"), hair: colour("hair", "black"), cloth: colour("cloth", "#d63c70"), trim: colour("trim", "#f9be44"),
    legs: colour("legs", "#359595"), shoes: colour("shoes", "#8b593b"), style: oneOf("style", HAIR, "short"), wear: oneOf("wear", ["dress", "shirt", "robe"], "shirt"),
    ...(raw.hat ? { hat: oneOf("hat", HATS) } : {}),
    ...Object.fromEntries(["iris", "lip", "blush", "lash"].filter((k) => raw[k] !== undefined).map((k) => [k, colour(k, "")])),
    ...Object.fromEntries(Object.entries(SHAPE).filter(([k]) => raw[k] !== undefined).map(([k, [lo, hi]]) => {
      const v = Number(raw[k]);
      if (!(v >= lo && v <= hi)) say(`cast "${name}": \`look.${k}\` is ${JSON.stringify(raw[k])}. Use a number from ${lo} to ${hi}.`);
      return [k, v];
    })),
    ...Object.fromEntries(["flower", "earrings", "glasses", "beard", "moustache"].filter((k) => raw[k]).map((k) => [k, true])),
  };
}

/** Compile one shot. Problems are sentences for whoever wrote it. */
export function compileShot(
  episode: Episode,
  shot: Shot,
  opts: { width: number; height: number; captions: false | "bottom" | "phone"; voices: Map<string, Voice>; mouth: Mouth; world: World; /** Only moments of it are drawn, so it may last as long as it likes. */ moments?: boolean },
): { shot: Compiled | null; problems: string[] } {
  const problems: string[] = [];
  const say = (p: string) => void problems.push(p);
  const { world } = opts;
  const people = castOf(world, episode);
  const found = Object.hasOwn(world.sets, String(shot.set)) ? world.sets[shot.set] : undefined;
  if (!found) return { shot: null, problems: [`\`set\` is "${shot.set}". The sets are ${list(Object.keys(world.sets))}.`] };
  const set = { ...found, places: { ...EVERYWHERE, ...found.places }, solid: found.solid ?? {} };
  const kinds = [...THINGS, ...Object.keys(world.things)];
  const time = shot.time ?? "morning";
  if (!TIMES.includes(time)) say(`\`time\` is "${time}". Use ${list(TIMES)}.`);
  const stage = shot.stage && typeof shot.stage === "object" ? shot.stage : {};
  const here = Object.keys(stage);
  // A picture of a place alone: a clock that stops, an empty street. The camera is on something in it.
  const sight = here.length ? undefined : set.places[String(shot.camera?.on?.[0])];
  if (!here.length && !sight) say(`nobody is on \`stage\`. That is allowed when the camera shows something in the place: "camera": { "on": ["name"], "frame": "close" }. There is ${list(Object.keys(set.places))}.`);
  if (here.length > 4) say("more than 4 characters are on stage, which is too slow to draw here. Split the shot.");
  for (const n of here) if (!people[n]) say(`"${n}" is on stage but not in the cast.`);
  if (here.some((n) => !people[n])) return { shot: null, problems };

  const looks = Object.fromEntries(here.map((n) => [n, readLook(n, people[n]!, () => {}, styleOf(world))]));
  const size = (n: string) => looks[n]!.size;
  const isGoat = (n: string) => people[n]!.kind === "goat";
  const acting = Array.isArray(shot.acting) ? shot.acting : [];

  // ── places ────────────────────────────────────────────────────────────────
  type Leg = { at: number; from: XY; to: XY; steps: number; pace: number; end: number };
  const starts = new Map<string, XY>();
  const legs = new Map<string, Leg[]>(here.map((n) => [n, []]));
  /** Where someone's feet are, at a time. */
  const spot = (n: string, t: number): XY => {
    let p = starts.get(n) ?? [0, 0];
    for (const l of legs.get(n) ?? []) {
      if (t < l.at) break;
      const u = clamp((t - l.at) * l.pace, 0, l.steps + 1);
      const k = (u < 1 ? (u * u) / 2 : u > l.steps ? l.steps - (l.steps + 1 - u) ** 2 / 2 : u - 0.5) / l.steps;
      p = [l.from[0] + (l.to[0] - l.from[0]) * k, l.from[1] + (l.to[1] - l.from[1]) * k];
    }
    return p;
  };
  /** Near enough to touch: a goat needs room for its neck. */
  const besideGap = (a: string, b: string) =>
    isGoat(a) && isGoat(b) ? 1.35 : isGoat(a) || isGoat(b) ? 0.72 * size(isGoat(a) ? a : b) + 0.4 * size(isGoat(a) ? b : a) : 0.4 * (size(a) + size(b));
  const seen = new Set<string>();
  const find = (n: string, w: Where | undefined, t: number, what: string): XY => {
    if (isXY(w)) return [w[0], w[1]];
    if (typeof w === "string" && set.marks[w]) return [...set.marks[w]] as XY;
    if (w && typeof w === "object" && !Array.isArray(w) && here.includes(w.beside) && w.beside !== n) {
      if (!starts.has(w.beside)) place(w.beside);
      const [x, y] = spot(w.beside, t);
      return [round(x + (w.side === "right" ? 1 : -1) * (w.gap ?? besideGap(n, w.beside))), round(y)];
    }
    say(`${what} is ${JSON.stringify(w)}. Use a mark (${list(Object.keys(set.marks))}), a spot [x, y], or {"beside": "<name>", "side": "left"}.`);
    return [0, 0];
  };
  const place = (n: string) => {
    if (starts.has(n)) return;
    if (seen.has(n)) return void say(`"${n}" is placed beside someone who is placed beside them.`);
    seen.add(n);
    starts.set(n, find(n, stage[n]!.at, 0, `the place of "${n}"`));
  };
  here.forEach(place);

  // ── times: a number, or "<line>", "<line>:<word>", "<line>:end", "<name>:arrives", each with +0.2 or -0.2 ──
  const lines = (Array.isArray(shot.lines) ? shot.lines : []).map((l) => ({ ...l, id: String(l.id) }));
  for (const l of lines) {
    // In a picture of a place, a voice may come from outside it.
    if (!here.includes(l.who) && !(sight && people[l.who])) say(`line ${l.id} is spoken by "${l.who}", who is not on stage.`);
    if (!opts.voices.has(l.id)) say(`line ${l.id} has no recording: \`assets/voice/${l.id}.wav\` is missing.`);
  }
  const lineAt = new Map<string, number>();
  const busy = new Set<string>();
  const walkActs = new Map<string, Act[]>();
  for (const a of acting) if (a.walk !== undefined && here.includes(a.who)) walkActs.set(a.who, [...(walkActs.get(a.who) ?? []), a]);
  const startOf = (id: string): number => {
    const known = lineAt.get(id);
    if (known !== undefined) return known;
    if (busy.has(id)) return (say(`the time of line ${id} depends on itself.`), 0);
    busy.add(id);
    const i = lines.findIndex((l) => l.id === id);
    const l = lines[i]!;
    const before = lines[i - 1];
    const at = l.at !== undefined ? when(l.at, `line ${id}`) : before ? startOf(before.id) + (opts.voices.get(before.id)?.seconds ?? 1) + 0.35 : 0.4;
    lineAt.set(id, round(at));
    return at;
  };
  const walked = new Set<string>();
  /** Work out someone's walks, in order. */
  const walk = (n: string) => {
    if (walked.has(n)) return;
    walked.add(n);
    for (const a of walkActs.get(n) ?? []) {
      const own = legs.get(n)!;
      const at = Math.max(0, when(a.at ?? 0, `the walk of "${n}"`));
      const from = own.at(-1)?.to ?? starts.get(n)!;
      if (own.length && at < own.at(-1)!.end - 0.05) say(`"${n}" starts another walk at ${round(at, 10)} s, before arriving at ${round(own.at(-1)!.end, 10)} s.`);
      const to = find(n, a.walk, at, `where "${n}" walks to`);
      const d = between(from, to);
      if (d < 0.15) {
        say(`"${n}" is already where the walk at ${round(at, 10)} s goes.`);
        continue;
      }
      const goat = isGoat(n);
      const [step, speed] = goat ? [0.433 / 2, { slow: 2.6, normal: 4, run: 6.6 }] : [0.42, { slow: 2.1, normal: 2.9, run: 4.4 }];
      const pace = speed[a.pace ?? "normal"] ?? speed.normal;
      const steps = Math.max(1, Math.round(d / (step * size(n) * (a.pace === "run" ? 1.25 : 1))));
      own.push({ at: round(at), from, to, steps, pace, end: round(at + (steps + 1) / pace) });
    }
  };
  const when = (w: When | undefined, what: string): number => {
    if (w === undefined) return 0;
    if (typeof w === "number" && Number.isFinite(w)) return w;
    const m = /^([^:+]+?)(?::(.+?))?\s*([+-]\s*\d*\.?\d+)?$/.exec(String(w).trim());
    const plus = m?.[3] ? Number(m[3].replace(/\s/g, "")) : 0;
    if (m && here.includes(m[1]!) && m[2] === "arrives") {
      walk(m[1]!);
      const l = legs.get(m[1]!)!.at(-1);
      if (l) return l.end + plus;
      say(`${what} waits for "${m[1]}" to arrive, but "${m[1]}" does not walk in this shot.`);
      return 0;
    }
    const id = m && lines.some((l) => l.id === m[1]) ? m[1]! : null;
    if (id) {
      const at = startOf(id);
      const voice = opts.voices.get(id);
      if (!m![2]) return at + plus;
      if (m![2] === "end") return at + (voice?.seconds ?? 1) + plus;
      const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
      const word = voice?.words.find((x) => bare(x.text) === bare(m![2]!));
      if (word) return at + word.start + plus;
      say(`${what} is at the word "${m![2]}" of line ${id}, which has the words: ${voice?.words.map((x) => x.text).join(" ") ?? "(none)"}`);
      return at;
    }
    say(`${what} has the time ${JSON.stringify(w)}. Use seconds, "<line>", "<line>:<word>", "<line>:end" or "<name>:arrives", with +0.3 or -0.3 if needed.`);
    return 0;
  };
  lines.forEach((l) => startOf(l.id));
  here.forEach(walk);

  // ── how long ──────────────────────────────────────────────────────────────
  const timed = acting.map((a) => ({ a, at: round(Math.max(0, a.walk !== undefined && legs.get(a.who)?.length ? when(a.at ?? 0, "a walk") : when(a.at, `what "${a.who}" does`))) }));
  const events = new Map<string, number>();
  for (const e of Array.isArray(shot.events) ? shot.events : []) {
    if (!Object.hasOwn(set.events ?? {}, String(e.what))) say(`\`events\` has "${e.what}". ${Object.keys(set.events ?? {}).length ? `In the ${shot.set}, what can happen is ${list(Object.keys(set.events!))}.` : `Nothing is set up to happen in the ${shot.set}.`}`);
    else if (e.at === undefined) say(`the event "${e.what}" needs \`at\`, the time it happens.`);
    else if (events.has(e.what)) say(`the event "${e.what}" is there twice. It can happen once in a shot.`);
    else events.set(e.what, round(when(e.at, `the event "${e.what}"`)));
  }
  const talkEnd = Math.max(0, ...lines.map((l) => startOf(l.id) + (opts.voices.get(l.id)?.seconds ?? 0)));
  const walkEnd = Math.max(0, ...[...legs.values()].flat().map((l) => l.end));
  const least = Math.max(1, talkEnd + 0.15);
  const seconds = Math.ceil((typeof shot.seconds === "number" ? shot.seconds : Math.max(1.5, talkEnd + 0.5, walkEnd + 0.4, ...timed.map((x) => x.at + 0.9), ...[...events.values()].map((x) => x + 0.9))) * FPS - 1e-6) / FPS;
  if (seconds < least) say(`it lasts ${round(seconds, 100)} s, but its lines end at ${round(talkEnd, 100)} s. Leave \`seconds\` out, or give it at least ${round(least, 100)}.`);
  if (seconds > 30 && !opts.moments) say(`it lasts ${round(seconds, 10)} s. Keep a shot under 30 s: cut to another view.`);
  for (const [what, at] of events) if (at > seconds) say(`"${what}" happens at ${round(at, 100)} s, after the shot ends at ${round(seconds, 100)} s.`);
  for (const { a, at } of timed) if (at > seconds) say(`"${a.who}" does something at ${round(at, 100)} s, after the shot ends at ${round(seconds, 100)} s.`);

  // ── the camera, whose angle "facing the camera" depends on ─────────────────
  const c = shot.camera ?? {};
  const FRAMES = ["wide", "full", "medium", "close"];
  const frame = c.frame ?? "full";
  if (!FRAMES.includes(frame)) say(`\`camera.frame\` is "${frame}". Use ${list(FRAMES)}.`);
  const angle = c.angle ?? 0;
  if (Math.abs(angle) > 45) say(`\`camera.angle\` is ${angle}. Keep it between -45 and 45: the sets have no back.`);
  const move = c.move ?? "still";
  const MOVES = ["still", "push", "pull", "follow", "drift"];
  if (!MOVES.includes(move)) say(`\`camera.move\` is "${move}". Use ${list(MOVES)}.`);
  const height = c.height ?? "eye";
  if (!["eye", "low", "high"].includes(height)) say(`\`camera.height\` is "${height}". Use "eye", "low" or "high".`);
  const on = c.on?.length ? c.on : here;
  if (!sight) for (const n of on) if (!here.includes(n)) say(`the camera is on "${n}", who is not on stage.`);
  if (move === "follow" && !legs.get(on[0]!)?.length) say(`the camera follows "${on[0]}", who does not walk in this shot.`);

  // ── who faces and looks where ─────────────────────────────────────────────
  const target = (n: string, what: unknown, label: string): string | number[] | null => {
    if (what === "ahead") return null;
    if (what === "camera") return "lens";
    if (isXYZ(what)) return what;
    if (typeof what === "string" && (what in set.places || (here.includes(what) && what !== n))) return what;
    say(`"${n}" ${label} ${JSON.stringify(what)}. Use "camera", someone on stage, or ${list(Object.keys(set.places))}.`);
    return null;
  };
  const pointOf = (what: string | number[], t: number): XY =>
    typeof what === "string" ? (here.includes(what) ? spot(what, t) : what === "lens" ? camera0 : [set.places[what]![0], set.places[what]![1]]) : [what[0]!, what[1]!];
  const facing = (n: string, what: string | number | undefined, t: number): number => {
    const goat = isGoat(n);
    if (typeof what === "number") return what;
    if (what === undefined || what === "camera") return goat && what === undefined ? 90 : goat ? angle + 25 : angle;
    if (what === "left" || what === "right") return (what === "left" ? -1 : 1) * (goat ? 90 : 60);
    if (what === "away") return 180;
    const to = target(n, what, "faces");
    if (to === null) return 0;
    const [a, b] = [spot(n, t), pointOf(to, t)];
    const yaw = deg(Math.atan2(b[0] - a[0], -(b[1] - a[1])));
    // People turn towards each other, but stay open to the camera.
    return goat || Math.abs(yaw) > 125 ? round(yaw, 10) : round(clamp(yaw, -60, 60), 10);
  };

  /** Everyone's outline at a time, for the camera and for bumping into things. */
  const yawAt = new Map<string, { at: number; yaw: number }[]>(here.map((n) => [n, []]));
  const heading = (n: string, t: number): number => {
    const l = legs.get(n)!.find((x) => t >= x.at && t < x.end);
    if (l) return deg(Math.atan2(l.to[0] - l.from[0], -(l.to[1] - l.from[1])));
    return yawAt.get(n)!.filter((y) => y.at <= t).at(-1)?.yaw ?? 0;
  };
  const front = (n: string, t: number, far: number): XY => {
    const [x, y] = spot(n, t);
    const a = (heading(n, t) * Math.PI) / 180;
    return [x + Math.sin(a) * far, y - Math.cos(a) * far];
  };

  const camera0: XY = [0, -5];
  const settle = move === "follow" ? 0 : seconds;
  for (const n of here) yawAt.get(n)!.push({ at: 0, yaw: facing(n, stage[n]!.face, 0) });

  // ── cues ──────────────────────────────────────────────────────────────────
  type Cue = Record<string, unknown> & { at: number; over?: number };
  type Hold = { t: number; by: "hand" | "mouth" | "place" | "gone"; who?: string; hand?: string; at?: number[] };
  const cues = new Map<string, Cue[]>(here.map((n) => [n, []]));
  const add = (n: string, cue: Cue) => void cues.get(n)!.push({ ...cue, at: round(cue.at) });
  const resting: { n: string; h: string; from: number; at: number }[] = [];
  const things = new Map<string, { kind: string; colour?: XYZ; size: number; track: Hold[] }>();
  const nearHand = (n: string, to: XY, t: number): "left" | "right" => {
    const [x, y] = spot(n, t);
    const a = (heading(n, t) * Math.PI) / 180;
    return (to[0] - x) * Math.cos(a) + (to[1] - y) * Math.sin(a) >= 0 ? "right" : "left";
  };
  for (const [id, th] of Object.entries(shot.things ?? {})) {
    if (!kinds.includes(th.kind)) say(`thing "${id}" is a "${th.kind}". The things are ${list(kinds)}.`);
    const colour = th.colour ? linear(th.colour) : undefined;
    if (colour === null) say(`thing "${id}": \`colour\` is "${th.colour}". Use one like "#c23a6b".`);
    let first: Hold;
    if (th.with) {
      if (!here.includes(th.with) || isGoat(th.with)) say(`thing "${id}" is with "${th.with}", who is not a person on stage.`);
      first = { t: -1, by: "hand", who: th.with, hand: th.hand ?? "right" };
    } else {
      first = { t: -1, by: "place", at: spotFor(id, th.at) };
    }
    things.set(id, { kind: th.kind, ...(colour ? { colour } : {}), size: th.size ?? 1, track: [first] });
  }
  function spotFor(id: string, at: Where | undefined): XYZ {
    if (typeof at === "string" && set.tops && Object.hasOwn(set.tops, at)) return set.tops[at]!;
    if (isXYZ(at)) return at;
    const [x, y] = find("", at, 0, `the place of thing "${id}"`);
    return [x, y, 0.05];
  }
  const holder = (id: string, t: number, what: string): Hold | null => {
    const th = things.get(id);
    if (!th) return (say(`${what} "${id}", which is not in this shot's \`things\`.`), null);
    return th.track.filter((h) => h.t <= t).at(-1) ?? th.track[0]!;
  };
  /** The hand with nothing in it, the right one if both are free. */
  const freeHand = (n: string, t: number): "left" | "right" => {
    const full = new Set([...things.values()].map((th) => th.track.filter((h) => h.t <= t).at(-1)!).filter((h) => h.by === "hand" && h.who === n).map((h) => h.hand));
    return full.has("right") && !full.has("left") ? "left" : "right";
  };
  const reachable = (a: string, b: string, t: number, what: string): boolean => {
    const d = between(spot(a, t), spot(b, t));
    const good = besideGap(a, b);
    if (d >= good * 0.72 && d <= good * 1.22) return true;
    say(`"${a}" ${what} "${b}" from ${round(d, 100)} m away; about ${round(good, 100)} m is right. Place one with {"beside": "${b}", "side": "left"} or walk there first.`);
    return false;
  };

  for (const { a, at } of timed) {
    const n = a.who;
    if (!here.includes(n)) {
      say(`"${n}" acts but is not on stage.`);
      continue;
    }
    const goat = isGoat(n);
    const over = a.over ?? 0.35;
    const only = (key: string) => (goat ? (say(`"${n}" is a goat and cannot \`${key}\`.`), false) : true);
    const leg = a.walk !== undefined ? legs.get(n)!.find((l) => Math.abs(l.at - at) < 0.01) : undefined;
    if (leg) {
      add(n, { at, walk: leg.to, steps: leg.steps, pace: leg.pace });
      const yaw = a.face !== undefined ? facing(n, a.face, leg.end) : goat ? heading(n, at + 0.01) : clamp(heading(n, at + 0.01), -60, 60);
      add(n, { at: Math.max(0, leg.end - 0.3), over: 0.3, yaw });
      yawAt.get(n)!.push({ at: leg.end, yaw });
      if (a.look === undefined && !goat) add(n, { at, look: null });
    } else if (a.face !== undefined) {
      const yaw = facing(n, a.face, at);
      add(n, { at, over: Math.max(over, 0.4), yaw });
      yawAt.get(n)!.push({ at, yaw });
    }
    if (a.look !== undefined) add(n, { at, look: target(n, a.look, "looks at") });
    if (a.mood !== undefined) {
      if (!MOODS[a.mood]) say(`"${n}" is "${a.mood}". The moods are ${list(Object.keys(MOODS))}.`);
      else if (goat) add(n, { at, over, ch: a.mood === "asleep" ? { lid: 1 } : { lid: a.mood === "cross" || a.mood === "tired" ? 0.45 : 0.1, ears: ["sad", "cross", "worried", "tired"].includes(a.mood) ? -0.6 : ["happy", "surprised", "curious", "laughing"].includes(a.mood) ? 0.8 : 0.1, wag: a.mood === "happy" ? 1 : 0.25 } });
      else {
        add(n, { at, over: a.mood === "surprised" ? 0.14 : over, ch: MOODS[a.mood]! });
        if (a.mood === "surprised") add(n, { at, event: "surprise" });
      }
    }
    if (a.do !== undefined) {
      if (goat) {
        const does = GOAT_DO[a.do];
        if (!does) say(`"${n}" does "${a.do}". A goat can ${list(Object.keys(GOAT_DO))}.`);
        else if (does === "bleat") add(n, { at, event: "bleat" });
        else add(n, { at, over: Math.max(over, 0.4), ch: does });
      } else if (Object.hasOwn(world.gestures, a.do)) {
        const g = world.gestures[a.do]!;
        gesture(n, at, over, a.hand ? [a.hand] : g.both ? ["left", "right"] : [freeHand(n, at)], a.do, a.hold ?? g.seconds);
      } else if (!PERSON_DO.includes(a.do)) say(`"${n}" does "${a.do}". People can ${list([...PERSON_DO, ...Object.keys(world.gestures)])}.`);
      else if (MOMENTS.includes(a.do)) add(n, { at, event: a.do });
      else if (a.do === "sit" || a.do === "stand") add(n, { at, over: 0.6, ch: { sit: a.do === "sit" ? 1 : 0 } });
      else if (a.do === DRINK) {
        const cup = [...things.values()].map((th) => ({ kind: th.kind, h: th.track.filter((h) => h.t <= at).at(-1)! })).find((x) => (x.kind === "cup" || world.things[x.kind]?.drink) && x.h.by === "hand" && x.h.who === n);
        if (!cup) say(`"${n}" drinks without holding a cup.`);
        else {
          gesture(n, at, 0.5, [cup.h.hand!], "chin", a.hold ?? 1.1);
          add(n, { at: at + 0.35, over: 0.3, ch: { nod: -9 } });
          add(n, { at: at + 1.1, over: 0.4, ch: { nod: 0 } });
        }
      }
      else gesture(n, at, over, a.hand ? [a.hand] : ONE_HAND.includes(a.do) ? [freeHand(n, at)] : ["left", "right"], a.do, a.hold ?? ENDS[a.do]);
    }
    if (a.point !== undefined && only("point")) {
      const to = target(n, a.point, "points at");
      if (to !== null) gesture(n, at, over, [a.hand ?? nearHand(n, pointOf(to, at), at)], { point: to }, a.hold);
    }
    if (a.reach !== undefined && only("reach")) {
      const to = target(n, a.reach, "reaches for");
      if (to !== null) add(n, { at, over: Math.max(over, 0.4), [a.hand ?? nearHand(n, pointOf(to, at), at)]: { to } });
    }
    if (a.pet !== undefined && only("pet")) {
      if (!here.includes(a.pet) || !isGoat(a.pet)) say(`"${n}" pets "${a.pet}", who is not an animal on stage.`);
      else if (reachable(n, a.pet, at, "pets")) {
        const to = spot(a.pet, at);
        add(n, { at, over: 0.55, [a.hand ?? nearHand(n, to, at)]: { to: `${a.pet}:brow`, stroke: true }, ch: { tilt: to[0] < spot(n, at)[0] ? -13 : 13, crouch: 0.03 } });
        add(a.pet, { at: Math.max(0, at - 0.1), over: 0.6, ch: { neck: 54, reach: 0.9, ears: -0.4 } });
        add(a.pet, { at: at + 0.7, over: 0.3, ch: { lid: 1, wag: 1, roll: 6 } });
      }
    }
    if (a.eat !== undefined) {
      const h = holder(a.eat, at, `"${n}" eats`);
      if (h && h.by === "gone") say(`"${n}" eats "${a.eat}", which has already been eaten.`);
      else if (h && goat && h.by === "hand" && reachable(n, h.who!, at, "eats out of the hand of")) {
        const [g, p] = [spot(n, at), spot(h.who!, at)];
        const d = between(g, p);
        const far = 0.71 * size(n);
        add(h.who!, { at: at + 0.9, over: 0.45, [h.hand!]: "rest" });
        add(h.who!, { at: Math.max(0, at - 1.1), over: 0.5, [h.hand!]: { to: [round(g[0] + ((p[0] - g[0]) / d) * far), round(g[1] + ((p[1] - g[1]) / d) * far), round(0.655 * size(n))], curl: 0.8 } });
        bite(n, `${h.who}:${h.hand}`, at);
      } else if (h && goat && h.by === "place") {
        if (Math.abs(between(spot(n, at), [h.at![0]!, h.at![1]!]) - 0.68 * size(n)) > 0.35) say(`"${n}" eats "${a.eat}" from ${round(between(spot(n, at), [h.at![0]!, h.at![1]!]), 100)} m away; stand about ${round(0.68 * size(n), 100)} m from it, facing it.`);
        bite(n, h.at!, at);
      } else if (h && !goat) {
        if (h.by !== "hand" || h.who !== n) say(`"${n}" eats "${a.eat}" without holding it.`);
        else {
          add(n, { at: Math.max(0, at - 0.45), over: 0.4, [h.hand!]: "chin", ch: { gape: 0.55 } });
          add(n, { at: at + 0.12, over: 0.15, ch: { gape: 0 } });
          add(n, { at: at + 0.5, over: 0.4, [h.hand!]: "rest" });
        }
      }
      if (h) things.get(a.eat)!.track.push({ t: round(at), by: "mouth", who: n }, { t: round(at + 0.42), by: "gone" });
    }
    if (a.give !== undefined && only("give")) {
      const { thing, to } = a.give;
      const h = holder(thing, at, `"${n}" gives`);
      if (h && (h.by !== "hand" || h.who !== n)) say(`"${n}" gives "${thing}" without holding it.`);
      else if (!here.includes(to) || isGoat(to)) say(`"${n}" gives "${thing}" to "${to}", who is not a person on stage.`);
      else if (h && reachable(n, to, at, "gives something to")) {
        const [p, q] = [spot(n, at), spot(to, at)];
        const meet = [round((p[0] + q[0]) / 2), round((p[1] + q[1]) / 2 - 0.1), round(0.62 * Math.min(size(n), size(to)))];
        const take = nearHand(to, p, at);
        add(n, { at: Math.max(0, at - 0.55), over: 0.45, [h.hand!]: { to: meet, curl: 0.7 } });
        add(to, { at: Math.max(0, at - 0.45), over: 0.4, [take]: { to: meet, curl: 0.4 } });
        add(n, { at: at + 0.3, over: 0.4, [h.hand!]: "rest" });
        add(to, { at: at + 0.4, over: 0.4, [take]: "read" });
        things.get(thing)!.track.push({ t: round(at), by: "hand", who: to, hand: take });
      }
    }
    if (a.pick !== undefined && only("pick")) {
      const h = holder(a.pick, at, `"${n}" picks up`);
      if (h && h.by !== "place") say(`"${n}" picks up "${a.pick}", which is not lying anywhere.`);
      else if (h) {
        const hand = a.hand ?? nearHand(n, [h.at![0]!, h.at![1]!], at);
        if (between(spot(n, at), [h.at![0]!, h.at![1]!]) > 0.62 * size(n)) say(`"${n}" picks up "${a.pick}" from ${round(between(spot(n, at), [h.at![0]!, h.at![1]!]), 100)} m away. Walk within ${round(0.55 * size(n), 100)} m first.`);
        const low = h.at![2]! < 0.3;
        add(n, { at: Math.max(0, at - 0.5), over: 0.45, [hand]: { to: h.at!, curl: 0.3 }, ...(low ? { ch: { crouch: 0.2, lean: 34 } } : {}) });
        add(n, { at: at + 0.12, over: 0.45, [hand]: "show", ...(low ? { ch: { crouch: 0, lean: 0 } } : {}) });
        things.get(a.pick)!.track.push({ t: round(at), by: "hand", who: n, hand });
      }
    }
    if (a.put !== undefined && only("put")) {
      const h = holder(a.put.thing, at, `"${n}" puts down`);
      if (h && (h.by !== "hand" || h.who !== n)) say(`"${n}" puts down "${a.put.thing}" without holding it.`);
      else if (h) {
        const to = spotFor(a.put.thing, a.put.at);
        if (between(spot(n, at), [to[0], to[1]]) > 0.68 * size(n)) say(`"${n}" puts "${a.put.thing}" down ${round(between(spot(n, at), [to[0], to[1]]), 100)} m away. Walk within ${round(0.6 * size(n), 100)} m first.`);
        const low = to[2] < 0.3;
        add(n, { at: Math.max(0, at - 0.5), over: 0.45, [h.hand!]: { to, curl: 0.5 }, ...(low ? { ch: { crouch: 0.2, lean: 34 } } : {}) });
        add(n, { at: at + 0.12, over: 0.45, [h.hand!]: "rest", ...(low ? { ch: { crouch: 0, lean: 0 } } : {}) });
        things.get(a.put.thing)!.track.push({ t: round(at), by: "place", at: to });
      }
    }
  }
  /** A gesture, and the way back from it unless something else follows first. */
  function gesture(n: string, at: number, over: number, hands: string[], what: unknown, hold?: number) {
    add(n, { at, over, ...Object.fromEntries(hands.map((h) => [h, what])) });
    if (hold) for (const h of hands) resting.push({ n, h, from: round(at), at: round(at + hold) });
  }
  for (const x of resting) {
    if (!cues.get(x.n)!.some((k) => k[x.h] !== undefined && k.at > x.from && k.at <= x.at + 0.4)) add(x.n, { at: x.at, over: 0.45, [x.h]: "rest" });
  }
  function bite(n: string, what: string | number[], at: number) {
    add(n, { at: Math.max(0, at - 0.45), over: 0.42, find: what });
    add(n, { at: Math.max(0, at - 0.22), event: "bite" });
    add(n, { at: at + 0.12, over: 0.45, find: null, ch: { chew: 1, neck: 24 } });
    add(n, { at: at + 3.2, over: 0.3, ch: { chew: 0 } });
  }

  // ── bumping into things ───────────────────────────────────────────────────
  const outline = (n: string, t: number): { a: XY; b: XY; r: number } =>
    isGoat(n) ? { a: front(n, t, -0.32 * size(n)), b: front(n, t, 0.30 * size(n)), r: 0.17 * size(n) } : { a: spot(n, t), b: spot(n, t), r: 0.19 * size(n) * Math.max(1, Number(looks[n]!.build ?? 1)) };
  const [x1, y1, x2, y2] = set.bounds;
  const told = new Set<string>();
  const once = (key: string, p: string) => {
    if (!told.has(key)) (told.add(key), say(p));
  };
  for (let t = 0; t <= seconds; t += 1 / FPS) {
    here.forEach((n, i) => {
      const [x, y] = spot(n, t);
      if (x < x1 || x > x2 || y < y1 || y > y2) once(`out ${n}`, `"${n}" stands at [${round(x, 10)}, ${round(y, 10)}], outside the ${shot.set}. Stay within x ${x1} to ${x2} and y ${y1} to ${y2}.`);
      for (const [what, b] of Object.entries(set.solid)) if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) once(`in ${n} ${what}`, `"${n}" is inside ${what} at ${round(t, 10)} s.`);
      const mine = outline(n, t);
      for (const other of here.slice(i + 1)) {
        const o = outline(other, t);
        const gap = Math.min(fromSegment(mine.a, o.a, o.b), fromSegment(mine.b, o.a, o.b), fromSegment(o.a, mine.a, mine.b), fromSegment(o.b, mine.a, mine.b));
        if (gap < mine.r + o.r) {
          once(`hit ${n} ${other}`, `"${n}" and "${other}" are in the same place at ${round(t, 10)} s. If one walks past the other, let them pass in front: start and end that walk at y = -0.55.`);
        }
      }
    });
  }

  // ── the camera's place ────────────────────────────────────────────────────
  const wide = opts.width >= opts.height;
  let lens = frame === "wide" ? 32 : 40;
  const [fitW, fitH] = wide ? [36, (36 * opts.height) / opts.width] : [(36 * opts.width) / opts.height, 36];
  const subjects = on.filter((n) => here.includes(n));
  const big = Math.max(...subjects.map((n) => size(n) * (isGoat(n) ? 0.8 : 1)), 0.6);
  const goats = subjects.length > 0 && subjects.every(isGoat);
  // An anime figure has its face higher, and a smaller one: closer in for the same picture of it.
  const figures = subjects.length > 0 && subjects.every((n) => looks[n]!.figure);
  const faceAt = figures ? Math.max(...subjects.map((n) => ({ child: 1.08, teen: 1.15, adult: 1.18 })[String(looks[n]!.age ?? (size(n) < 0.9 ? "child" : size(n) >= 1.2 ? "adult" : "teen"))]! * size(n))) : 0;
  const tall = { wide: 2.9, full: (figures ? 1.72 : 1.95) * big, medium: (figures ? 0.86 : 1.16) * big, close: (figures ? 0.47 : 0.8) * big }[frame] ?? 1.95;
  const middleZ = { wide: 1.12, full: (figures ? 0.72 : 0.74) * big, medium: figures ? faceAt - 0.13 * big : 0.86 * big, close: figures ? faceAt : (goats ? 0.98 : 0.96) * big }[frame] ?? 0.74;
  const rad = (angle * Math.PI) / 180;
  const across = (p: XY) => p[0] * Math.cos(rad) + p[1] * Math.sin(rad);
  // Everybody's edges, seen from the camera. A goat is long, and its face is at one end.
  const num = (n: string, key: string, usual: number) => (typeof looks[n]![key] === "number" ? (looks[n]![key] as number) : usual);
  const top = Math.max(0.6, ...subjects.map((n) => size(n) * (isGoat(n) ? 1.02 : (looks[n]!.hat ? 1.38 : 1.3) - (size(n) >= 1.1 ? 0.1 : 0) + 0.5 * (num(n, "head", 1) * num(n, "tall", 1) - 1) + num(n, "above", 0))));
  const edges = subjects.flatMap((n) => {
    const s = size(n);
    if (!isGoat(n)) {
      const half = (looks[n]!.figure ? (frame === "close" ? 0.17 : 0.27) : 0.33) * s * Math.max(1, num(n, "build", 1) * 0.85, num(n, "head", 1) * num(n, "wide", 1));
      return [across(spot(n, settle)) - half, across(spot(n, settle)) + half];
    }
    const ends = [front(n, settle, frame === "close" ? 0.25 * s : -0.42 * s), front(n, settle, 0.78 * s)].map(across);
    return [Math.min(...ends) - 0.12 * s, Math.max(...ends) + 0.12 * s];
  });
  const [left, right] = edges.length ? [Math.min(...edges), Math.max(...edges)] : [-1, 1];
  const distance = Math.max((tall * lens) / fitH, ((right - left) * (frame === "wide" ? 1.25 : 1.1) * lens) / fitW);
  const depth = subjects.length ? subjects.reduce((sum, n) => sum + -spot(n, settle)[0] * Math.sin(rad) + spot(n, settle)[1] * Math.cos(rad), 0) / subjects.length : 0;
  const mid = (left + right) / 2;
  const cx = mid * Math.cos(rad) - depth * Math.sin(rad);
  const cy = mid * Math.sin(rad) + depth * Math.cos(rad);
  const seenTall = (distance * fitH) / lens;
  // Room for the captions: in the lower part of a wide picture, and across the middle of a phone one.
  const nice = frame === "wide" ? middleZ + (seenTall - tall) * 0.25 : middleZ + (seenTall - tall) * 0.12 - (opts.captions === "phone" ? 0.13 : opts.captions ? 0.05 : 0) * Math.min(seenTall, 2.2);
  // Whatever else, the heads are in the picture.
  const aimZ = Math.max(nice, top - seenTall * 0.45);
  const eye = { eye: aimZ + 0.10, low: Math.max(0.3, aimZ - 0.45), high: aimZ + 0.75 }[height] ?? aimZ;
  let far = distance;
  if (cy - Math.cos(rad) * far < set.back) far = (cy - set.back) / Math.cos(rad);
  let aim: XYZ = [round(cx), round(cy), round(aimZ)];
  let stand = (k: number, side = 0): XYZ => [round(cx + Math.sin(rad) * far * k + Math.cos(rad) * side), round(cy - Math.cos(rad) * far * k + Math.sin(rad) * side), round(aimZ + (eye - aimZ) * k)];
  if (sight) {
    // From where people walk, never out over the sea: something far off is brought near by the lens.
    const [x, y, z] = sight;
    const close = { wide: 3.4, full: 2.1, medium: 1.3, close: 0.7 }[frame] ?? 2.1;
    far = (close * lens) / fitH;
    // Beyond where people walk there may be a wall in between: stand well back from it, and look over it.
    const beyond = y - set.bounds[3] > far;
    if (beyond) far = (y - set.bounds[1]) / Math.cos(rad);
    lens = round(clamp((far * fitH) / (close * Math.max(1, far / 5)), 24, 90), 10);
    const up = { eye: z > 1.5 ? 1.2 : z + 0.12, low: beyond ? 1.1 : Math.min(0.35, z), high: z + 0.8 }[height] ?? z;
    aim = [round(x), round(y), round(z)];
    stand = (k, side = 0) => [round(x + Math.sin(rad) * far * k + Math.cos(rad) * side), round(y - Math.cos(rad) * far * k + Math.sin(rad) * side), round(z + (up - z) * k)];
  }
  const [from, to] = { still: [stand(1), stand(0.97)], follow: [stand(1), stand(1)], push: [stand(1.04), stand(0.84)], pull: [stand(0.84), stand(1.04)], drift: [stand(1, -0.16 * far * 0.4), stand(1, 0.16 * far * 0.4)] }[move] ?? [stand(1), stand(1)];

  if (problems.length) return { shot: null, problems };

  const frames = Math.round(seconds * FPS);
  const spoken = lines.map((l) => ({ id: l.id, who: l.who, at: round(startOf(l.id)), words: opts.voices.get(l.id)!.words, seconds: opts.voices.get(l.id)!.seconds }));
  const cast = Object.fromEntries(
    here.map((n) => {
      const s = stage[n]!;
      const mood = MOODS[s.mood ?? "calm"];
      if (!mood) say(`"${n}" is "${s.mood}". The moods are ${list(Object.keys(MOODS))}.`);
      const start: Channels = isGoat(n) ? {} : { ...(mood ?? CALM) };
      const hands: Record<string, string> = {};
      if (s.do !== undefined) {
        const does = isGoat(n) ? GOAT_DO[s.do] : undefined;
        if (does && does !== "bleat") Object.assign(start, does);
        else if (!isGoat(n) && (s.do === "sit" || s.do === "stand")) start.sit = s.do === "sit" ? 1 : 0;
        else if (!isGoat(n) && BOTH_HANDS.includes(s.do)) Object.assign(hands, { left: s.do, right: s.do });
        else if (!isGoat(n) && world.gestures[s.do]?.both) Object.assign(hands, { left: s.do, right: s.do });
        else if (!isGoat(n) && (ONE_HAND.includes(s.do) || world.gestures[s.do])) hands[freeHand(n, 0)] = s.do;
        else say(`"${n}" starts with "${s.do}". Start with ${isGoat(n) ? list(Object.keys(GOAT_DO).filter((k) => k !== "bleat")) : list(["sit", ...ONE_HAND, ...BOTH_HANDS, ...Object.keys(world.gestures)])}.`);
      }
      const look = s.look !== undefined ? target(n, s.look, "looks at") : null;
      return [n, { kind: people[n]!.kind, look: looks[n]!, ...(world.code[`cast/${n}`] ? { file: world.code[`cast/${n}`]!.file } : {}), at: starts.get(n)!, yaw: facing(n, s.face, 0), start, ...hands, ...(look !== null ? { gaze: look } : {}), cues: cues.get(n)!.sort((a, b) => a.at - b.at) }];
    }),
  );
  const sounds = (shot.sounds ?? []).map((s) => ({ file: String(s.file), at: round(Math.max(0, when(s.at, "a sound"))), volume: clamp(s.volume ?? 0.4, 0, 1) }));
  const effects = (Array.isArray(shot.effects) ? shot.effects : []).flatMap((e) => {
    if (!e || !Object.hasOwn(EFFECTS, String(e.what))) return say(`the effect "${e?.what}" is not one there is. Use ${list(Object.keys(EFFECTS))}.`), [];
    const usual = EFFECTS[e.what]!;
    const from = e.at === undefined ? 0 : when(e.at, `the effect "${e.what}"`);
    // What falls goes on to the end of the shot, and was falling before it began.
    return [{ what: e.what, at: round(from), hold: round(e.hold ?? usual ?? seconds - from + 1), ...(e.much !== undefined ? { much: clamp(Number(e.much) || 1, 0.2, 3) } : {}) }];
  });
  const card = shot.card;
  if (card !== undefined && (!card || typeof card.text !== "string" || !card.text.trim() || card.text.length > 80 || (card.small !== undefined && (typeof card.small !== "string" || card.small.length > 80)))) say('`card` is words over the picture: { "text": "The Letter", "small": "Episode 2", "at": 0.5, "hold": 3 }, 80 letters at most.');
  if (problems.length) return { shot: null, problems };
  const cardAt = card ? round(clamp(card.at === undefined ? 0.4 : when(card.at, "the card"), 0, seconds)) : 0;

  const sky = Array.isArray(set.sky) ? set.sky : set.sky?.[time];
  const usesGesture = Object.entries(world.gestures).filter(([g]) => Object.values(stage).some((s) => s.do === g) || acting.some((a) => a.do === g));
  const data = {
    set: shot.set, set_file: world.code[`sets/${shot.set}`]?.file, light: set.light ?? "sky", ...(sky ? { sky: sky.map(linear) } : {}),
    gestures: Object.fromEntries(usesGesture.map(([g, how]) => [g, { hand: how.hand, elbow: how.elbow, curl: how.curl ?? 0.3, point: how.point ?? false, twist: how.twist ?? 0, ...(how.beat ? { beat: how.beat } : {}) }])),
    ...(set.events ? { events: Object.fromEntries(Object.keys(set.events).map((e) => [e, events.get(e) ?? null])) } : {}),
    ...(styleOf(world) === "clay" ? {} : { style: styleOf(world) }), ...(effects.length ? { effects } : {}),
    time, fps: FPS, frames, seconds, width: opts.width, height: opts.height,
    middle: sight ? [clamp(aim[0], set.bounds[0], set.bounds[2]), clamp(aim[1], set.bounds[1], set.bounds[3])] : [aim[0], aim[1]], places: set.places, cast,
    props: [...things.values()].map((th) => ({ ...th, ...(world.code[`things/${th.kind}`] ? { file: world.code[`things/${th.kind}`]!.file } : {}), track: th.track.sort((a, b) => a.t - b.t) })),
    mouths: Object.fromEntries(here.flatMap((n) => {
      const words = spoken.filter((l) => l.who === n).flatMap((l) => l.words.map((w) => ({ text: w.text, start: l.at + w.start, end: l.at + w.end })));
      return words.length ? [[n, opts.mouth(words, frames)]] : [];
    })),
    camera: { at: from, at_to: to, aim, aim_to: aim, lens, fstop: { wide: 2.4, full: 2, medium: 1.6, close: 1.4 }[frame] ?? 2, on: subjects, ...(move === "follow" ? { follow: on[0] } : {}) },
    // Clouds and smoke start somewhere different in each shot, but the same every time it is drawn.
    clock: parseInt(createHash("sha1").update(shot.id).digest("hex").slice(0, 4), 16) % 40,
  };
  return { shot: { id: shot.id, seconds, data, print: fingerprint(episode, shot, opts), lines: spoken, sounds, ...(card ? { card: { text: card.text.trim(), ...(card.small ? { small: card.small.trim() } : {}), at: cardAt, hold: round(Math.min(card.hold ?? 3, seconds - cardAt)) } } : {}) }, problems: [] };
}

/**
 * What the picture depends on, as its author wrote it. Not the compiled numbers:
 * an update to Filmwright would then redraw, for hours, a story nobody changed.
 */
function fingerprint(episode: Episode, shot: Shot, opts: Parameters<typeof compileShot>[2]): string {
  const { title: _t, scene: _s, sounds: _n, card: _c, ...seen } = shot;
  const { world } = opts;
  const people = castOf(world, episode);
  const here = Object.keys(shot.stage).sort();
  const cast = here.map((n) => [n, people[n]!.kind, people[n]!.look ?? {}]);
  const { about: _a, ...set } = world.sets[shot.set]!;
  const done = [...Object.values(shot.stage), ...(shot.acting ?? [])].map((a) => a.do);
  const kinds = [...new Set(Object.values(shot.things ?? {}).map((t) => t.kind))].sort();
  const drawn = [`sets/${shot.set}`, ...here.map((n) => `cast/${n}`), ...kinds.map((k) => `things/${k}`)].map((k) => world.code[k]?.mark ?? "");
  const gestures = Object.entries(world.gestures).filter(([g]) => done.includes(g));
  const said = (shot.lines ?? []).map((l) => opts.voices.get(String(l.id)));
  return createHash("sha1").update(JSON.stringify([seen, cast, set, drawn, gestures, said, opts.width, opts.height, opts.captions, ...(styleOf(world) === "clay" ? [] : [styleOf(world)])])).digest("hex").slice(0, 16);
}

/** Compile the whole list, or say everything that is wrong with it. */
export function compileEpisode(raw: unknown, opts: Parameters<typeof compileShot>[2]): { episode: Episode | null; shots: Compiled[]; problems: string[] } {
  const e = raw as Episode;
  const problems: string[] = [];
  if (!e || typeof e !== "object" || !Array.isArray(e.shots) || !e.shots.length) {
    return { episode: null, shots: [], problems: ["`episode.json` needs `title` and a list of `shots`."] };
  }
  if (typeof e.title !== "string" || !e.title.trim()) problems.push("`title` is missing.");
  for (const [n, part] of Object.entries(e.cast ?? {})) {
    if (Object.hasOwn(opts.world.cast, n)) {
      if (part?.kind && part.kind !== opts.world.cast[n]!.kind) problems.push(`cast "${n}" is a ${opts.world.cast[n]!.kind} in this world. Only the \`look\` can change for an episode.`);
      readLook(n, castOf(opts.world, e)[n]!, (p) => problems.push(p), styleOf(opts.world));
      continue;
    }
    if (!/^[a-z][a-z0-9_]*$/.test(n)) problems.push(`cast "${n}": use a short name in small letters, like "suri".`);
    if (part?.kind !== "person" && part?.kind !== "goat") problems.push(`cast "${n}": \`kind\` is ${JSON.stringify(part?.kind)}. There are "person" and "goat".`);
    else readLook(n, part as Part, (p) => problems.push(p), styleOf(opts.world));
  }
  const shots: Compiled[] = [];
  const ids = new Set<string>();
  const used = new Set<string>();
  for (const [i, shot] of e.shots.entries()) {
    const want = `shot-${String(i + 1).padStart(2, "0")}`;
    const label = `Shot ${i + 1}${shot?.title ? ` (${shot.title})` : ""}`;
    if (!shot || !/^shot-[a-z0-9-]+$/.test(String(shot.id)) || ids.has(shot.id)) {
      problems.push(`${label}: \`id\` must be its own, like "${want}".`);
      continue;
    }
    ids.add(shot.id);
    if (!shot.title || !shot.scene) problems.push(`${label}: give it a \`title\`, and a \`scene\`: one sentence on what the viewer sees.`);
    for (const l of shot.lines ?? []) {
      if (used.has(String(l.id))) problems.push(`${label}: line ${l.id} is already spoken in an earlier shot.`);
      used.add(String(l.id));
    }
    const got = compileShot(e, shot, opts);
    problems.push(...got.problems.map((p) => `${label}: ${p}`));
    if (got.shot) shots.push(got.shot);
  }
  for (const id of opts.voices.keys()) if (!used.has(id)) problems.push(`Line ${id} is recorded but no shot has it. Use it, or delete \`assets/voice/${id}.wav\`.`);
  return { episode: e, shots, problems };
}
