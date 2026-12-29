import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Compiled, Episode, Label, Shot, Voice, When } from "./episode";

/**
 * 3D films (ADR-0038): real-looking shots, each built by its own Blender code.
 *
 * `film.json` says what is in the film and when: the lines, the moments the code
 * asks for by name, and the words over the picture. `film/shots/<id>.py` builds a
 * shot, with models that several shots share in `film/parts/`. What comes out has
 * the same shape as a story's shot, so drawing, stills, sound, captions and the
 * final render are the ones 3D stories have.
 */
export const FILM = "film.json";
export const FILM_DIR = "film";
const FPS = 24;
/** Longer than this is dull, and takes hours to draw. */
const LONGEST = 15;

export type FilmShot = {
  id: string;
  title: string;
  /** What is seen and why, for the person who approves it. */
  scene: string;
  seconds?: number;
  lines?: { id: string; who?: string; at?: When }[];
  /** Moments the code asks for: `f.cue("opens")`. */
  cues?: Record<string, When>;
  labels?: { text: string; small?: string; on: string | [number, number]; side?: Label["side"]; at?: When; hold?: number }[];
  card?: { text: string; small?: string; at?: When; hold?: number };
  sounds?: { file: string; at?: When; volume?: number }[];
};

const round = (n: number) => Math.round(n * 1000) / 1000;
const list = (names: Iterable<string>) => [...names].map((n) => `"${n}"`).join(", ") || "none";
const isText = (v: unknown, most: number): v is string => typeof v === "string" && v.trim() !== "" && v.length <= most;
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
const mark = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);

const MAY_IMPORT = ["math", "random", "bpy", "bmesh", "mathutils", "film", "parts", "clay", "functools", "itertools"];

/** A shot is drawn over several runs, in any order, so its code depends on nothing but itself and `parts/`. */
function codeProblems(file: string, body: string): string[] {
  const out: string[] = [];
  const plain = body.replace(/#.*$/gm, "");
  for (const m of plain.matchAll(/^\s*(?:from\s+([\w.]+)\s+import|import\s+(.+))/gm)) {
    for (const name of (m[1] ?? m[2]!).split(",").map((x) => x.trim().split(/[\s.]/)[0]!)) if (name && !MAY_IMPORT.includes(name)) out.push(`\`${file}\` imports \`${name}\`. A shot may use only ${MAY_IMPORT.join(", ")}.`);
  }
  if (/\brandom\.(?!Random\b)\w+\s*\(/.test(plain.replace(/\bf\.random\.\w+\s*\(/g, "")) || /(?<!f\.)\bRandom\(\s*\)/.test(plain)) out.push(`\`${file}\` uses random numbers that differ every time. Use \`f.random\`, or \`random.Random(7)\`.`);
  if (/\b(open|exec|eval|compile|__import__)\s*\(|bpy\.ops\.(wm|render|export\w*|import\w*)|bpy\.app|bpy\.data\.libraries|images\.load/.test(plain)) out.push(`\`${file}\` reads or writes files, or changes how Blender runs. A shot only builds what is in it.`);
  return out;
}

/** The parts a file uses, and the parts those use. */
function partsOf(dir: string, body: string, found = new Map<string, string>()): Map<string, string> {
  for (const m of body.matchAll(/^\s*(?:from\s+parts\.(\w+)\s+import|import\s+parts\.(\w+)|from\s+parts\s+import\s+([\w, ]+))/gm)) {
    for (const name of (m[1] ?? m[2] ?? m[3]!).split(",").map((x) => x.trim().split(/\s/)[0]!)) {
      if (!name || found.has(name)) continue;
      const file = path.join(dir, FILM_DIR, "parts", `${name}.py`);
      const code = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
      found.set(name, code ?? "");
      if (code) partsOf(dir, code, found);
    }
  }
  return found;
}

type Options = { dir: string; width: number; height: number; voices: Map<string, Voice> };

/** Check the shot list and its code. Problems are sentences for whoever wrote them. */
export function compileFilm(data: unknown, opts: Options): { episode: Episode | null; shots: Compiled[]; problems: string[] } {
  const raw = (data ?? {}) as { title?: unknown; shots?: unknown };
  const problems: string[] = [];
  if (!isText(raw.title, 90)) problems.push("`title` is missing: two to eight words a viewer would recognise.");
  if (!Array.isArray(raw.shots) || !raw.shots.length) return { episode: null, shots: [], problems: [...problems, "`shots` is a list with every shot in it."] };
  const ids = new Set<string>();
  const spoken = new Set<string>();
  const shots: Compiled[] = [];
  for (const shot of raw.shots as FilmShot[]) {
    const id = String(shot?.id ?? "");
    const say = (p: string) => void problems.push(`${id || "a shot"}: ${p}`);
    if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(id)) {
      say("`id` is a short name in small letters, like \"shot-01\".");
      continue;
    }
    if (ids.has(id)) say("two shots have this id.");
    ids.add(id);
    if (!isText(shot.title, 90)) say("`title` is missing.");
    if (!isText(shot.scene, 1000)) say("`scene` is missing: what is seen, and what it is for.");
    for (const l of shot.lines ?? []) {
      if (spoken.has(String(l.id))) say(`line ${l.id} is spoken twice in the film.`);
      spoken.add(String(l.id));
    }
    const got = compileFilmShot(shot, opts, say);
    if (got) shots.push(got);
  }
  for (const id of opts.voices.keys()) if (!spoken.has(id)) problems.push(`Line ${id} is recorded and no shot has it in \`lines\`.`);
  const episode = { title: String(raw.title ?? ""), shots: raw.shots as Shot[] } as Episode;
  return problems.length ? { episode: null, shots: [], problems } : { episode, shots, problems };
}

function compileFilmShot(shot: FilmShot, { dir, width, height, voices }: Options, tell: (p: string) => void): Compiled | null {
  let bad = 0;
  const say = (p: string) => (bad++, tell(p));
  const lines = (Array.isArray(shot.lines) ? shot.lines : []).map((l) => ({ ...l, id: String(l.id) }));
  const starts = new Map<string, number>();
  const busy = new Set<string>();
  const start = (id: string): number => {
    const known = starts.get(id);
    if (known !== undefined) return known;
    if (busy.has(id)) return (say(`the time of line ${id} depends on itself.`), 0);
    busy.add(id);
    const i = lines.findIndex((l) => l.id === id);
    const before = lines[i - 1];
    const at = lines[i]!.at !== undefined ? when(lines[i]!.at!, `line ${id}`) : before ? start(before.id) + (voices.get(before.id)?.seconds ?? 1) + 0.35 : 0.4;
    starts.set(id, round(at));
    return at;
  };
  function when(w: When, what: string): number {
    if (typeof w === "number" && Number.isFinite(w)) return w;
    // A cue may be called "part-2", which would otherwise read as two seconds before "part".
    const cue = typeof w === "string" && shot.cues && Object.hasOwn(shot.cues, w.trim());
    const m = cue ? [w, (w as string).trim()] : typeof w === "string" ? /^(.+?)(?::(.+?))?([+-]\d*\.?\d+)?$/.exec(w.trim()) : null;
    const plus = Number(m?.[3] ?? 0);
    if (m && lines.some((l) => l.id === m[1])) {
      const from = start(m[1]!);
      const voice = voices.get(m[1]!);
      if (!m[2]) return from + plus;
      if (m[2] === "end") return from + (voice?.seconds ?? 1) + plus;
      const word = voice?.words.find((x) => bare(x.text) === bare(m[2]!));
      if (word) return from + word.start + plus;
      say(`${what} is at the word "${m[2]}" of line ${m[1]}, which has the words: ${voice?.words.map((x) => x.text).join(" ") ?? "(none)"}`);
      return from;
    }
    if (m && !m[2] && m[1] !== undefined && shot.cues && Object.hasOwn(shot.cues, m[1])) {
      if (busy.has(`cue ${m[1]}`)) return (say(`the cue "${m[1]}" depends on itself.`), 0);
      busy.add(`cue ${m[1]}`);
      const at = when(shot.cues[m[1]]!, `the cue "${m[1]}"`);
      busy.delete(`cue ${m[1]}`);
      return at + plus;
    }
    say(`${what} has the time ${JSON.stringify(w)}. Use seconds, a line ("01"), a word in it ("01:glass"), its end ("01:end") or a cue, with +0.3 or -0.3 if needed.`);
    return 0;
  }
  for (const l of lines) {
    if (!voices.has(l.id)) say(`line ${l.id} has no recording: \`assets/voice/${l.id}.wav\` is missing.`);
    start(l.id);
  }
  const cues = Object.fromEntries(Object.entries(shot.cues ?? {}).map(([n, w]) => [n, round(when(w, `the cue "${n}"`))]));
  const talk = Math.max(0, ...lines.map((l) => start(l.id) + (voices.get(l.id)?.seconds ?? 0)));
  if (shot.seconds === undefined && !lines.length) say("`seconds` is missing: how long it lasts. A shot with a line in it can leave it out.");
  const seconds = Math.ceil((typeof shot.seconds === "number" ? shot.seconds : Math.max(1.5, talk + 0.6, ...Object.values(cues).map((c) => c + 0.8))) * FPS - 1e-6) / FPS;
  if (seconds < Math.max(0.5, talk ? talk + 0.1 : 0)) say(`it lasts ${round(seconds)} s, but its lines end at ${round(talk)} s.`);
  if (seconds > LONGEST) say(`it lasts ${round(seconds)} s. Keep a shot under ${LONGEST} s: cut to another view.`);
  for (const [n, at] of Object.entries(cues)) if (at < 0 || at > seconds) say(`the cue "${n}" is at ${at} s, outside the shot, which lasts ${round(seconds)} s.`);

  const file = path.join(FILM_DIR, "shots", `${shot.id}.py`);
  const body = fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), "utf8") : null;
  const parts = body === null ? new Map<string, string>() : partsOf(dir, body);
  if (body === null) say(`\`${file}\` does not exist: it builds the shot, with \`def build(f):\`.`);
  else {
    if (!/^def build\s*\(\s*f\s*\)/m.test(body)) say(`\`${file}\` needs \`def build(f):\`.`);
    codeProblems(file, body).forEach(say);
    const named = Object.keys(cues).concat(lines.flatMap((l) => [l.id, `${l.id}:end`]));
    for (const m of body.matchAll(/\bf\.cue\(\s*(["'])(.+?)\1\s*\)/g)) if (!named.includes(m[2]!)) say(`\`${file}\` asks for the cue "${m[2]}". There are ${list(named)}: add it to \`cues\`.`);
    for (const [name, code] of parts) {
      const at = path.join(FILM_DIR, "parts", `${name}.py`);
      if (!code) say(`\`${file}\` uses \`${at}\`, which does not exist or is empty.`);
      else codeProblems(at, code).forEach(say);
    }
  }
  const marks = new Set([body ?? "", ...parts.values()].flatMap((c) => [...c.matchAll(/\bf\.mark\(\s*(["'])(.+?)\1/g)].map((m) => m[2]!)));
  const labels: Label[] = (Array.isArray(shot.labels) ? shot.labels : []).flatMap((l) => {
    const fixed = Array.isArray(l?.on) && l.on.length === 2 && l.on.every((n) => n >= 0 && n <= 1);
    if (!isText(l?.text, 60) || (l.small !== undefined && !isText(l.small, 80))) return say("a label is `text`, up to 60 letters, with `small` under it if needed."), [];
    // A name put together in the code cannot be seen here: the drawing says if it is missing.
    if (!fixed && typeof l.on !== "string") return say(`the label "${l.text}" needs \`on\`: a point marked with \`f.mark("lens", ...)\`, or [across, down] from 0 to 1.`), [];
    if (typeof l.on === "string" && marks.size && !marks.has(l.on) && !/\bf\.mark\(\s*[^"'\s]/.test([body, ...parts.values()].join("\n"))) return say(`the label "${l.text}" is on "${l.on}". The shot marks ${list(marks)}.`), [];
    if (l.side !== undefined && !["left", "right", "above", "below"].includes(l.side)) say(`the label "${l.text}": \`side\` is "left", "right", "above" or "below".`);
    const at = round(l.at === undefined ? 0.5 : when(l.at, `the label "${l.text}"`));
    if (at < 0 || at > seconds - 0.5) say(`the label "${l.text}" comes at ${at} s, too late in a shot of ${round(seconds)} s.`);
    return [{ text: l.text.trim(), ...(l.small ? { small: l.small.trim() } : {}), on: l.on, side: l.side ?? "right", at, hold: round(Math.min(l.hold ?? seconds, seconds - at)) }];
  });
  const card = shot.card;
  if (card !== undefined && (!isText(card?.text, 80) || (card.small !== undefined && !isText(card.small, 80)))) say('`card` is words over the picture: { "text": "The Lens", "small": "How light is bent", "at": 0.5, "hold": 3 }, 80 letters at most.');
  const cardAt = card?.at === undefined ? 0.4 : round(when(card.at, "the card"));
  const sounds = (Array.isArray(shot.sounds) ? shot.sounds : []).map((s) => {
    const at = round(when(s.at ?? 0, `the sound \`${s.file}\``));
    if (at < 0 || at >= seconds) say(`the sound \`${s.file}\` is at ${at} s, outside the shot.`);
    return { file: String(s.file), at, volume: Math.max(0.05, Math.min(1, Number(s.volume ?? 0.6))) };
  });
  if (bad) return null;

  const said = Object.fromEntries(lines.flatMap((l) => [[l.id, start(l.id)], [`${l.id}:end`, round(start(l.id) + voices.get(l.id)!.seconds)]]));
  const times = { ...said, ...cues };
  const frames = Math.round(seconds * FPS);
  return {
    id: shot.id, seconds, film: true,
    data: { id: shot.id, file: path.resolve(dir, file), seconds, fps: FPS, frames, width, height, cues: times },
    print: mark(JSON.stringify([frames, times, body, [...parts].sort(), width, height])),
    lines: lines.map((l) => ({ id: l.id, who: l.who ?? "Narrator", at: start(l.id), words: voices.get(l.id)!.words, seconds: voices.get(l.id)!.seconds })),
    sounds,
    ...(labels.length ? { labels } : {}),
    ...(card ? { card: { text: card.text.trim(), ...(card.small ? { small: card.small.trim() } : {}), at: cardAt, hold: round(Math.min(card.hold ?? 3, seconds - cardAt)) } } : {}),
  };
}
