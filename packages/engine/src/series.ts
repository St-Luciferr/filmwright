import fs from "node:fs";
import path from "node:path";

/**
 * What a series remembers (ADR-0039).
 *
 * A story world keeps how everybody looks. This keeps what has happened to them:
 * each finished episode leaves a short record, and the next one starts from all of
 * them. It is written by whoever made the episode, checked here, and shown to the
 * person, who can correct it.
 */
export type EpisodeMemory = {
  /** The project it was made in. */
  slug: string;
  number: number;
  title: string;
  /** What happened, for someone who has not seen it. */
  summary: string;
  /** Where it leaves everybody, by their name in the cast. */
  ends: Record<string, string>;
  /** True from now on: a promise, a broken window, who knows what. */
  facts: string[];
  /** Questions the viewer is left with. */
  open: string[];
  /** Changes to how somebody looks that last: a haircut, a new coat. */
  looks: Record<string, Record<string, unknown>>;
};
export type Series = {
  /** What it is about, in a sentence or two. */
  premise: string;
  episodes: EpisodeMemory[];
  /** Ideas for the next episode. */
  next: string[];
};
export const NO_SERIES: Series = { premise: "", episodes: [], next: [] };

/** What the AI writes about the episode it has just made. */
export const MEMORY = "memory.json";
/** What it is given: everything before this episode, and the earlier scripts and last pictures. */
export const SERIES_DIR = "series";
const SO_FAR = path.join(SERIES_DIR, "so-far.json");
/** In a story world's folder in the library. */
const KEPT = "story.json";

const read = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
const save = (file: string, body: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(body, null, 2)}\n`);
  fs.renameSync(`${file}.part`, file);
};
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : []);

/** The story so far of a saved world. */
export function readSeries(world: string): Series {
  const raw = read(path.join(world, KEPT));
  if (!isObject(raw)) return NO_SERIES;
  const episodes = (Array.isArray(raw.episodes) ? (raw.episodes as EpisodeMemory[]) : []).filter((e) => isObject(e) && typeof e.slug === "string" && typeof e.summary === "string");
  return { premise: String(raw.premise ?? ""), episodes: episodes.sort((a, b) => a.number - b.number), next: texts(raw.next) };
}

type Written = Omit<EpisodeMemory, "slug" | "number" | "title"> & { premise: string; next: string[] };

/** Read `memory.json`, and say what is wrong with it in sentences. */
export function readMemory(dir: string, cast: string[]): { memory: Written | null; problems: string[] } {
  const file = path.join(dir, MEMORY);
  if (!fs.existsSync(file)) return { memory: null, problems: [`\`${MEMORY}\` does not exist: the next episode knows only what is in it.`] };
  const raw = read(file);
  if (!isObject(raw)) return { memory: null, problems: [`\`${MEMORY}\` is not valid JSON, or not an object.`] };
  const problems: string[] = [];
  const text = (key: string, least: number, most: number) => {
    const v = typeof raw[key] === "string" ? (raw[key] as string).trim() : "";
    if (v.length < least || v.length > most) problems.push(`\`${MEMORY}\`: \`${key}\` is ${v ? `${v.length} letters long` : "missing"}. Give it ${least} to ${most}.`);
    return v;
  };
  const summary = text("summary", 60, 1200);
  const premise = text("premise", 20, 400);
  const lines = (key: string, most: number) => {
    const v = raw[key] ?? [];
    if (!Array.isArray(v) || v.length > most || v.some((x) => typeof x !== "string" || !x.trim() || x.length > 300)) problems.push(`\`${MEMORY}\`: \`${key}\` is a list of up to ${most} short sentences.`);
    return texts(v);
  };
  const [facts, open, next] = [lines("facts", 12), lines("open", 8), lines("next", 4)];
  if (next.length < 2) problems.push(`\`${MEMORY}\`: \`next\` has two to four ideas for the next episode, a sentence or two each.`);
  const ends: Record<string, string> = {};
  if (!isObject(raw.ends) || !Object.keys(raw.ends).length) problems.push(`\`${MEMORY}\`: \`ends\` says where the episode leaves each character: { "${cast[0] ?? "name"}": "..." }.`);
  else for (const [who, state] of Object.entries(raw.ends)) {
    if (!cast.includes(who)) problems.push(`\`${MEMORY}\`: \`ends\` has "${who}", who is not in the cast. There are ${cast.join(", ")}.`);
    else if (typeof state !== "string" || !state.trim() || state.length > 400) problems.push(`\`${MEMORY}\`: \`ends.${who}\` is a sentence or two.`);
    else ends[who] = state.trim();
  }
  const looks: EpisodeMemory["looks"] = {};
  if (raw.looks !== undefined && !isObject(raw.looks)) problems.push(`\`${MEMORY}\`: \`looks\` is { "name": { "style": "short" } }, for changes that last. Leave it out when there are none.`);
  else for (const [who, look] of Object.entries(raw.looks ?? {})) {
    if (!cast.includes(who) || !isObject(look) || Object.values(look).some((v) => !["string", "number", "boolean"].includes(typeof v))) problems.push(`\`${MEMORY}\`: \`looks.${who}\` must be somebody in the cast, with the look options that changed.`);
    else if (Object.keys(look).length) looks[who] = look;
  }
  return problems.length ? { memory: null, problems } : { memory: { summary, premise, facts, open, next, ends, looks }, problems };
}

/**
 * Give a new episode everything that came before it. Once only: an episode that
 * is already being made keeps the past it was written for. `from` is the folder of
 * the saved world, and `before` the project, which may have an episode in it already.
 */
export function placeSeries(dir: string, from: string | null, before?: string): void {
  if (fs.existsSync(path.join(dir, SO_FAR))) return;
  const kept = from ? readSeries(from) : NO_SERIES;
  // Making an episode again: what came after it has not happened yet.
  const own = kept.episodes.find((e) => e.slug === before);
  const episodes = kept.episodes.filter((e) => e.slug !== before && (!own || e.number < own.number));
  const number = own?.number ?? Math.max(0, ...episodes.map((e) => e.number)) + 1;
  save(path.join(dir, SO_FAR), { number, ...kept, episodes });
  for (const e of from ? episodes : []) {
    for (const file of [`${e.slug}.md`, `${e.slug}.jpg`, `${e.slug}.png`]) {
      const was = path.join(from!, "episodes", file);
      if (fs.existsSync(was)) fs.copyFileSync(was, path.join(dir, SERIES_DIR, `episode-${e.number}${path.extname(file)}`));
    }
  }
}

/** The past this project was given, with its own number. Null for a video from before there was one. */
export function soFar(dir: string): (Series & { number: number }) | null {
  const raw = read(path.join(dir, SO_FAR));
  return isObject(raw) && Array.isArray(raw.episodes) ? (raw as unknown as Series & { number: number }) : null;
}

/** Everybody's look, with what has changed for good. */
export function lastingLooks(series: Series): EpisodeMemory["looks"] {
  const out: EpisodeMemory["looks"] = {};
  for (const e of series.episodes) for (const [who, look] of Object.entries(e.looks ?? {})) out[who] = { ...out[who], ...look };
  return out;
}

/** These look as their design says again, whatever happened to them. */
export function forgetLooks(world: string, who: string[]): void {
  const kept = readSeries(world);
  if (!kept.episodes.some((e) => who.some((n) => e.looks?.[n]))) return;
  const episodes = kept.episodes.map((e) => ({ ...e, looks: Object.fromEntries(Object.entries(e.looks ?? {}).filter(([n]) => !who.includes(n))) }));
  save(path.join(world, KEPT), { ...kept, episodes });
}

/** Keep what this episode did, for the next one. A finished episode that changes replaces its own record. */
export function keepMemory(dir: string, to: string, { slug, title, cast, picture }: { slug: string; title: string; cast: string[]; picture?: string | null }): boolean {
  const past = soFar(dir);
  const { memory } = readMemory(dir, cast);
  if (!past || !memory) return false;
  const { premise, next, ...rest } = memory;
  const kept = readSeries(to);
  const had = kept.episodes.find((e) => e.slug === slug);
  // Two episodes made at the same time would otherwise both be, say, the third.
  const number = had?.number ?? (kept.episodes.some((e) => e.number === past.number) ? Math.max(...kept.episodes.map((e) => e.number)) + 1 : past.number);
  const episodes = [...kept.episodes.filter((e) => e.slug !== slug), { slug, number, title, ...rest }].sort((a, b) => a.number - b.number);
  // Ideas for what comes next come from the latest episode, not from one that was corrected later.
  const latest = episodes.at(-1)!.slug === slug;
  save(path.join(to, KEPT), { premise: latest ? premise : kept.premise || premise, episodes, next: latest ? next : kept.next } satisfies Series);
  const papers = path.join(to, "episodes");
  fs.mkdirSync(papers, { recursive: true });
  if (fs.existsSync(path.join(dir, "SCRIPT.md"))) fs.copyFileSync(path.join(dir, "SCRIPT.md"), path.join(papers, `${slug}.md`));
  if (picture && fs.existsSync(path.join(dir, picture))) fs.copyFileSync(path.join(dir, picture), path.join(papers, `${slug}${path.extname(picture)}`));
  return true;
}

/** A person's correction: another summary, or an episode that should not count. False when it is not there. */
export function editSeries(world: string, slug: string, change: { summary?: string; remove?: boolean }): boolean {
  const kept = readSeries(world);
  const at = kept.episodes.findIndex((e) => e.slug === slug);
  if (at < 0) return false;
  const episodes = [...kept.episodes];
  if (change.remove) {
    episodes.splice(at, 1);
    for (const ext of ["md", "jpg", "png"]) fs.rmSync(path.join(world, "episodes", `${slug}.${ext}`), { force: true });
  } else if (change.summary?.trim()) episodes[at] = { ...episodes[at]!, summary: change.summary.trim().slice(0, 1200) };
  else return false;
  // Ideas that follow from an episode that is gone make no sense any more.
  save(path.join(world, KEPT), { ...kept, episodes, next: change.remove && at === kept.episodes.length - 1 ? [] : kept.next });
  return true;
}

/** The story so far, for whoever writes the next script. Empty for a first episode. */
export function seriesBrief(dir: string): string {
  const past = soFar(dir);
  if (!past?.episodes.length) return "";
  const last = past.episodes.at(-1)!;
  const ends = Object.entries(last.ends).map(([who, state]) => `- ${who}: ${state}`).join("\n");
  const facts = past.episodes.flatMap((e) => e.facts.map((f) => `- ${f} (episode ${e.number})`)).join("\n");
  const open = last.open.map((o) => `- ${o}`).join("\n");
  return `## The story so far

This is **episode ${past.number}** of a series. ${past.premise}

${past.episodes.map((e) => `**Episode ${e.number}, ${e.title}.** ${e.summary}`).join("\n\n")}

Where episode ${last.number} left everybody:
${ends}
${facts ? `\nTrue from now on:\n${facts}\n` : ""}${open ? `\nStill open:\n${open}\n` : ""}
\`${SERIES_DIR}/episode-${last.number}.md\` is the last script: read it for how each of them talks. Its last picture is beside it.
Everything above has happened. Do not contradict it, do not tell it again, and let what people have been through show in how they act.
Someone who has not seen the earlier episodes must still be able to follow: one line or one look is enough to remind them.`;
}

/** What to write about the episode that has just been made. */
export const memoryInstruction = (dir: string): string => {
  const past = soFar(dir);
  if (!past) return "";
  return `Then write \`${MEMORY}\`: what the next episode has to know, about **this** episode only, number ${past.number}. It is all the next one will know, so be exact.

\`\`\`json
{
  "premise": "what the whole series is about, in a sentence or two",
  "summary": "what happens in this episode, from beginning to end, in three to six sentences",
  "ends": { "name in the cast": "where they are, what they feel, what they have or know now" },
  "facts": ["what stays true: a promise, a thing that broke, who found out what"],
  "open": ["questions the viewer is left with"],
  "looks": { "name": { "style": "short" } },
  "next": ["two to four ideas for the next episode, each a sentence or two that follow from this one"]
}
\`\`\`

\`looks\` is only for a change of look that lasts beyond this episode; leave it out otherwise.`;
};
