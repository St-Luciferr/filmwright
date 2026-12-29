import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { blenderPath } from "./blender";
import { PHONE, captionPlace } from "./caption-place";
import type { RunClock } from "./clock";
import { ROOT } from "./config";
import { FPS, compileEpisode, compileShot, styleOf, type Compiled, type Episode, type Label, type Shot, type Voice, type Word, type World } from "./episode";
import { FILM, FILM_DIR, compileFilm } from "./film";
import { gsapUrl, projectGsap } from "./gsap";
import { runCommand } from "./render";
import { keepMemory, placeSeries, readMemory, soFar } from "./series";
import { ASPECTS, STORY_STYLE, VILLAGE_WORLD, isDrawn, isFilm, isStory, type StoryboardManifest, type VideoSpec } from "./types";
import { BACKDROP, SHEETS, WORLD_DIR, designs, libraryOf, ownDesigns, placeWorld, readWorld, saveWorld, type Design } from "./world";

export { isDrawn, isFilm, isStory };

/**
 * 3D stories (ADR-0029): from `episode.json` to a HyperFrames project. 3D films
 * (ADR-0038) have `film.json` instead, and go the same way from there.
 *
 * Each shot becomes an ordinary frame holding one clip, so stills, notes, the
 * caption editor, the Music tab and exports work as they do for any video. The
 * storyboard, timeline and captions are written from the shot list and never by
 * the AI. Shots are drawn small and quickly for review, and at full quality when
 * the video is rendered.
 */
const KIT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "story3d");
const PUPPET = path.join(KIT, "..", "character", "puppet.js");
export const EPISODE = "episode.json";
/** The shot list of this kind of video. */
export const listFile = (spec: Pick<VideoSpec, "workflow">): string => (isFilm(spec) ? FILM : EPISODE);
/** Everything the platform keeps about a story: unfinished drawings, stills, what each clip shows. */
const DIR = ".story3d";
const ROUGH = `${DIR}/rough.mp4`;
/** There once the shots are agreed (`stages.ts`). */
const AGREED = `${DIR}/agreed`;
const TOOL = `${ROOT}/node_modules/.bin/tsx ${ROOT}/scripts/story3d.ts`;

type Spec = Pick<VideoSpec, "workflow" | "aspect" | "destination" | "phoneSafe" | "captions" | "music" | "language">;

/** Leave the settings where `scripts/story3d.ts` finds them. */
export function placeStory(dir: string, spec: VideoSpec): void {
  if (!isDrawn(spec)) return;
  const { workflow, aspect, destination, phoneSafe, captions, music, language } = spec;
  save(at(dir, DIR, "spec.json"), JSON.stringify({ workflow, aspect, destination, phoneSafe, captions, music, language } satisfies Spec));
  if (isStory(spec)) return placeWorld(dir, spec);
  // The next film has the same machine, bottle or building in it.
  const models = spec.follows && path.join(ROOT, spec.follows.projectDir, FILM_DIR, "parts");
  if (models && fs.existsSync(models) && !fs.existsSync(at(dir, FILM_DIR))) fs.cpSync(models, at(dir, FILM_DIR, "parts"), { recursive: true, filter: (f) => !f.includes("__pycache__") });
}
/** What has happened in this world so far. Not for a video whose shots were written before there was a memory. */
export function placePast(dir: string, spec: VideoSpec): void {
  if (!isStory(spec) || fs.existsSync(at(dir, EPISODE))) return;
  const id = spec.world?.id ?? "new";
  placeSeries(dir, id === "new" || id === VILLAGE_WORLD.id ? null : libraryOf(id), path.basename(path.resolve(dir)));
}
export const storySpec = (dir: string): Spec | null => json<Spec | null>(at(dir, DIR, "spec.json"), null);

export const NO_BLENDER = "This kind of video needs Blender. Run: npm run setup -- --only blender";

type Quality = "rough" | "full";
/** How each is drawn: percent of full size, samples, and how many of the 12 drawings a second. */
type How = { scale: number; samples: number; every: number };
const HOW: Record<Quality, How> = {
  rough: { scale: 34, samples: 6, every: 2 },
  full: { scale: 100, samples: 16, every: 1 },
};
/** Real light has more to work out, and 24 pictures a second to do it for. */
const FILM_HOW: Record<Quality, How> = {
  rough: { scale: 25, samples: 8, every: 3 },
  full: { scale: 100, samples: 32, every: 1 },
};
const howTo = (c: Compiled, q: Quality): How => (c.film ? FILM_HOW : HOW)[q];
const fpsOf = (c: Compiled): number => Number(c.data.fps ?? FPS);
/** Seconds one full picture takes before any has been timed. */
const USUAL = { story: 11, film: 25 };
const usualFor = (c: Compiled, state: State): number => (c.film ? state.filmEach ?? USUAL.film : state.each ?? USUAL.story);
type State = {
  /** What each finished clip shows, and how well. */
  clips: Record<string, { print: string; quality: Quality }>;
  /** Seconds one full-quality drawing takes here. */
  each?: number;
  /** The same, for a 3D film. */
  filmEach?: number;
  /** What was last written to each file, so a person's change to one is kept until the story changes it. */
  wrote: Record<string, string>;
};

const at = (dir: string, ...rest: string[]) => path.join(dir, ...rest);
const text = (file: string): string | null => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
};
const json = <T>(file: string, otherwise: T): T => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return otherwise;
  }
};
const save = (file: string, body: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, body);
  fs.renameSync(`${file}.part`, file);
};
const readState = (dir: string): State => ({ clips: {}, wrote: {}, ...json<Partial<State>>(at(dir, DIR, "state.json"), {}) });
const writeState = (dir: string, s: State) => save(at(dir, DIR, "state.json"), `${JSON.stringify(s, null, 2)}\n`);

const CLIP = (id: string) => `assets/video/${id}.mp4`;
const s3 = (n: number) => Math.round(n * 1000) / 1000;

/** Every recorded line, by its file name, with the words that have times. */
function voices(dir: string): Map<string, Voice> {
  const meta = json<{ voices?: { path?: string; duration_s?: number; words?: Word[] }[] }>(at(dir, "audio_meta.json"), {});
  const out = new Map<string, Voice>();
  for (const v of meta.voices ?? []) {
    if (!v.path || !v.duration_s || !fs.existsSync(at(dir, v.path))) continue;
    out.set(path.parse(v.path).name, { seconds: v.duration_s, words: v.words ?? [] });
  }
  return out;
}

const voiceFile = (dir: string, id: string): string =>
  [".wav", ".mp3"].map((e) => `assets/voice/${id}${e}`).find((f) => fs.existsSync(at(dir, f))) ?? `assets/voice/${id}.wav`;

type Puppet = { speak(t: number, w: Word[]): { open: number; wide: number; teeth: number }; stress(t: number, w: Word[]): number };
let puppet: Puppet | undefined;
/** The mouth for every drawing, with the same rules as the drawn characters' (`puppet.js`). */
function mouth(words: Word[], frames: number): number[][] {
  if (!puppet) {
    const box: { window: { Puppet?: Puppet }; Puppet?: Puppet } = { window: {} };
    vm.runInNewContext(fs.readFileSync(PUPPET, "utf8"), box);
    puppet = (box.window.Puppet ?? box.Puppet)!;
  }
  return Array.from({ length: frames }, (_, i) => {
    const m = puppet!.speak(i / FPS, words);
    return [m.open, m.wide, m.teeth, puppet!.stress(i / FPS, words)].map(s3);
  });
}

export type Story = { episode: Episode; shots: Compiled[] };

/** Why this world cannot be used for this kind of video, or null. */
const styleProblem = (world: World, spec: Pick<Spec, "workflow">): string | null => {
  const want = STORY_STYLE[spec.workflow];
  return !want || styleOf(world) === want ? null : want === "clay" ? '`world/world.json` has a `style`. This story is drawn in clay: leave it out.' : `\`world/world.json\` needs \`"style": "${want}"\` at the top, beside \`name\`.`;
};

/** Why the next episode could not go on from this one, or null. */
export function memoryProblem(dir: string): string | null {
  if (!soFar(dir)) return null;
  const { world } = readWorld(at(dir, WORLD_DIR));
  const { problems } = readMemory(dir, Object.keys(world?.cast ?? {}));
  return problems.length > 1 ? `What the next episode is told has these problems:\n\n${problems.map((p) => `- ${p}`).join("\n")}` : problems[0] ?? null;
}

/** Read and check the shot list. Problems are sentences for whoever wrote it. */
export function readStory(dir: string, spec: Spec): { story: Story | null; problems: string[] } {
  const file = listFile(spec);
  const { world, problems: broken } = isFilm(spec) ? { world: null, problems: [] } : readWorld(at(dir, WORLD_DIR));
  if (!world && !isFilm(spec)) return { story: null, problems: broken };
  const wrong = world && styleProblem(world, spec);
  if (wrong) return { story: null, problems: [wrong] };
  const raw = text(at(dir, file));
  if (raw === null) return { story: null, problems: [`\`${file}\` does not exist yet.`] };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    return { story: null, problems: [`\`${file}\` is not valid JSON: ${err instanceof Error ? err.message : String(err)}`] };
  }
  const { width, height } = ASPECTS[spec.aspect];
  // Framed with room for captions either way: turning them on or off must not redraw every shot.
  const got = world
    ? compileEpisode(data, { width, height, captions: captionPlace({ ...spec, captions: true }), voices: voices(dir), mouth, world })
    : compileFilm(data, { dir, width, height, voices: voices(dir) });
  const problems = [...got.problems];
  for (const shot of got.shots) {
    for (const s of shot.sounds) if (!/^assets\/sfx\/[\w.-]+$/.test(s.file) || !fs.existsSync(at(dir, s.file))) problems.push(`${shot.id}: the sound \`${s.file}\` is not in \`assets/sfx/\`.`);
  }
  return problems.length || !got.episode ? { story: null, problems } : { story: { episode: got.episode, shots: got.shots }, problems };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Text that is safe on one line of Markdown. */
const line = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

function storyboard({ episode, shots }: Story): string {
  let t = 0;
  const blocks = shots.map((c, i) => {
    const shot = episode.shots.find((s) => s.id === c.id)!;
    const said = c.lines.map((l) => `${l.who}: “${l.words.map((w) => w.text).join(" ")}”`);
    const block = [
      `## Frame ${String(i + 1).padStart(2, "0")} — ${line(shot.title)}`,
      "",
      `- src: compositions/frames/${c.id}.html`,
      `- duration: ${s3(c.seconds)}s`,
      `- starts: ${t.toFixed(1)}s`,
      ...(c.film ? [] : [`- place: ${shot.set}, ${shot.time ?? "morning"}`]),
      `- scene: ${line(shot.scene)}`,
      ...(c.card ? [`- on screen: ${line(c.card.text)}${c.card.small ? `, ${line(c.card.small)}` : ""}`] : []),
      ...(c.labels ?? []).map((l) => `- label: ${line(l.text)}${l.small ? `, ${line(l.small)}` : ""}`),
      `- voiceover: ${said.length ? said.join(" ") : "none"}`,
    ].join("\n");
    t += c.seconds;
    return block;
  });
  return `# ${line(episode.title)}\n\nWritten by the platform from \`${shots[0]?.film ? FILM : EPISODE}\`. Change that file, not this one.\n\n${blocks.join("\n\n")}\n`;
}

type Track = Record<string, ([number, number] | null)[]>;
const trackFile = (dir: string, c: Compiled) => at(dir, DIR, "tracks", `${c.id}-${c.print}.json`);

/** Words over a shot: a title, and labels that stay beside what they name. */
function overlay(c: Compiled, width: number, height: number, tracks: Track, font: boolean): { css: string; html: string; js: string } {
  if (!c.card && !c.labels?.length) return { css: "", html: "", js: "" };
  const unit = Math.min(width, height) / 1080;
  const px = (n: number) => `${Math.round(n * unit)}px`;
  const js: string[] = [];
  const html: string[] = [];
  const show = (id: string, from: number, hold: number, rise = 0) => {
    const end = s3(from + hold);
    js.push(`tl.fromTo("#${id}", { opacity: 0${rise ? `, y: ${rise}` : ""} }, { opacity: 1${rise ? ", y: 0" : ""}, duration: 0.4, ease: "power2.out" }, ${from});`);
    if (end < c.seconds - 0.05) js.push(`tl.to("#${id}", { opacity: 0, duration: 0.3, ease: "power1.in" }, ${s3(Math.max(from + 0.4, end - 0.3))});`);
  };
  if (c.card) {
    // White words have to be readable on a bright sky too, so the whole picture dims for them, as in a film.
    html.push(`<div id="${c.id}-shade" class="shade"></div>`);
    show(`${c.id}-shade`, c.card.at, c.card.hold);
    html.push(`<div id="${c.id}-card" class="card"><div class="big">${esc(c.card.text)}</div>${c.card.small ? `<div class="small">${esc(c.card.small)}</div>` : ""}</div>`);
    show(`${c.id}-card`, c.card.at, c.card.hold, Math.round(18 * unit));
  }
  const line = 74 * unit;
  for (const [i, l] of (c.labels ?? []).entries()) {
    const id = `${c.id}-label-${i + 1}`;
    const spots = typeof l.on === "string" ? tracks[l.on] : [l.on];
    if (!spots?.length) continue;
    // Where it cannot be seen, it stays where it was last.
    let last = spots.find((p) => p !== null) ?? [0.5, 0.5];
    const all = spots.map((p) => (last = p ?? last)).map(([x, y]) => [Math.round(x * width * 10) / 10, Math.round(y * height * 10) / 10] as const);
    html.push(`<div id="${id}" class="label ${l.side}"><i class="dot"></i><i class="line"></i><div class="words"><b>${esc(l.text)}</b>${l.small ? `<span>${esc(l.small)}</span>` : ""}</div></div>`);
    js.push(`tl.set("#${id}", { x: ${all[0]![0]}, y: ${all[0]![1]} }, 0);`);
    const still = all.every(([x, y]) => Math.hypot(x - all[0]![0], y - all[0]![1]) < 1.5);
    if (!still) js.push(`tl.to("#${id}", { keyframes: { x: ${JSON.stringify(all.map((p) => p[0]))}, y: ${JSON.stringify(all.map((p) => p[1]))}, ease: "none" }, duration: ${s3(c.seconds)}, ease: "none" }, 0);`);
    show(id, l.at, l.hold);
    js.push(`tl.fromTo("#${id} .line", { ${l.side === "left" || l.side === "right" ? "scaleX" : "scaleY"}: 0 }, { ${l.side === "left" || l.side === "right" ? "scaleX" : "scaleY"}: 1, duration: 0.45, ease: "power3.out" }, ${l.at});`);
  }
  const family = `${font ? '"Captions", ' : ""}sans-serif`;
  const away = Math.round(line + 14 * unit);
  return {
    html: html.join("\n    "), js: js.join("\n      "),
    css: `${font ? `@font-face { font-family: "Captions"; font-weight: 100 900; src: url("${FONT}"); }` : ""}
      #root .card { position: absolute; left: 8%; right: 8%; top: ${height > width ? 38 : 40}%; text-align: center; color: #fff; font-family: ${family}; text-shadow: 0 0 ${px(26)} rgba(8, 8, 14, 0.75), 0 ${px(2)} ${px(6)} rgba(8, 8, 14, 0.7); }
      #root .shade { position: absolute; inset: 0; background: rgba(8, 8, 14, 0.44); }
      #root .card .big { font-size: ${px(c.card && c.card.text.length > 26 ? 84 : 112)}; line-height: 1.08; font-weight: 800; letter-spacing: -0.015em; }
      #root .card .small { margin-top: ${px(20)}; font-size: ${px(40)}; line-height: 1.25; font-weight: 500; letter-spacing: 0.04em; }
      #root .label { position: absolute; left: 0; top: 0; width: 0; height: 0; color: #fff; font-family: ${family}; }
      #root .label i { position: absolute; background: #fff; }
      #root .label .dot { width: ${px(12)}; height: ${px(12)}; left: -${px(6)}; top: -${px(6)}; border-radius: 50%; box-shadow: 0 0 0 ${px(6)} rgba(255, 255, 255, 0.22); }
      #root .label .words { position: absolute; width: max-content; max-width: ${Math.round(width * 0.36)}px; padding: ${px(6)} ${px(12)}; border-radius: ${px(18)}; background: rgba(8, 8, 14, 0.46); box-shadow: 0 0 ${px(22)} ${px(10)} rgba(8, 8, 14, 0.46); text-shadow: 0 0 ${px(14)} rgba(8, 8, 14, 0.85), 0 ${px(1)} ${px(3)} rgba(8, 8, 14, 0.8); }
      #root .label b { display: block; font-size: ${px(42)}; line-height: 1.15; font-weight: 700; }
      #root .label span { display: block; margin-top: ${px(4)}; font-size: ${px(30)}; line-height: 1.25; font-weight: 500; opacity: 0.88; }
      #root .right .line, #root .left .line { width: ${Math.round(line)}px; height: ${px(2)}; top: -${px(1)}; }
      #root .right .line { left: 0; transform-origin: 0 50%; }
      #root .left .line { right: 0; transform-origin: 100% 50%; }
      #root .right .words { left: ${away}px; transform: translateY(-50%); }
      #root .left .words { right: ${away}px; transform: translateY(-50%); text-align: right; }
      #root .above .line, #root .below .line { width: ${px(2)}; height: ${Math.round(line)}px; left: -${px(1)}; }
      #root .above .line { bottom: 0; transform-origin: 50% 100%; }
      #root .below .line { top: 0; transform-origin: 50% 0; }
      #root .above .words { bottom: ${away}px; transform: translateX(-50%); text-align: center; }
      #root .below .words { top: ${away}px; transform: translateX(-50%); text-align: center; }`,
  };
}

const frame = (c: Compiled, width: number, height: number, gsap: string, over: { css: string; html: string; js: string }) => `<template>
  <div id="root" data-composition-id="${c.id}" data-start="0" data-duration="${s3(c.seconds)}" data-width="${width}" data-height="${height}">
    <style>
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: #000; }
      #root video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }${over.css && `\n      ${over.css}`}
    </style>
    <video id="${c.id}-clip" class="clip" src="${CLIP(c.id)}" data-start="0" data-duration="${s3(c.seconds)}" data-track-index="0" muted playsinline></video>${over.html && `\n    ${over.html}`}
    <script src="${gsap}"></script>
    <script>
      window.__timelines = window.__timelines || {};
      ${over.js ? `var tl = gsap.timeline({ paused: true });\n      ${over.js}\n      window.__timelines["${c.id}"] = tl;` : `window.__timelines["${c.id}"] = gsap.timeline({ paused: true });`}
    </script>
  </div>
</template>
`;

/** How long a sound runs, or a second when it cannot be told. */
function soundSeconds(file: string): number {
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8", timeout: 20_000 });
  return Number(probe.stdout) || 1;
}

const MUSIC_UNDER_VOICES = 0.16;
const MUSIC_ALONE = 0.4;

function index(dir: string, { episode, shots }: Story, spec: Spec): string {
  const { width, height } = ASPECTS[spec.aspect];
  const total = s3(shots.reduce((n, c) => n + c.seconds, 0));
  const rows: string[] = [];
  const sound: string[] = [];
  let t = 0;
  let spoken = 0;
  let effects = 0;
  for (const c of shots) {
    rows.push(`<div id="el-${c.id}" class="clip" data-composition-id="${c.id}" data-composition-src="compositions/frames/${c.id}.html" data-start="${s3(t)}" data-duration="${s3(c.seconds)}" data-track-index="1"></div>`);
    for (const l of c.lines) {
      sound.push(`<audio id="voice-${esc(l.id)}" src="${voiceFile(dir, l.id)}" data-start="${s3(t + l.at)}" data-duration="${s3(l.seconds)}" data-track-index="${4 + (spoken++ % 2)}" data-volume="1"></audio>`);
    }
    for (const s of c.sounds) {
      sound.push(`<audio id="sound-${effects + 1}" src="${esc(s.file)}" data-start="${s3(t + s.at)}" data-duration="${s3(Math.min(soundSeconds(at(dir, s.file)), total - t - s.at))}" data-track-index="${6 + (effects++ % 3)}" data-volume="${s.volume}"></audio>`);
    }
    t += c.seconds;
  }
  const bed = spec.music ? (fs.existsSync(at(dir, "assets/bgm")) ? fs.readdirSync(at(dir, "assets/bgm")) : []).filter((f) => /\.(wav|mp3)$/i.test(f)).sort()[0] : undefined;
  if (bed) sound.push(`<audio id="music" src="assets/bgm/${esc(bed)}" data-start="0" data-duration="${total}" data-track-index="3" data-volume="${spoken ? MUSIC_UNDER_VOICES : MUSIC_ALONE}"></audio>`);
  if (spec.captions && spoken) rows.push(`<div id="captions" class="clip" data-composition-id="captions" data-track-kind="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${total}" data-track-index="2"></div>`);
  return `<!doctype html>
<html lang="${esc(spec.language)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <title>${esc(line(episode.title))}</title>
    <script src="${gsapUrl(projectGsap(dir))}"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: #000; }
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
      .clip { position: absolute; inset: 0; }
      #captions { z-index: 5; }
    </style>
  </head>
  <body>
    ${shots[0]?.film ? "<!-- Filmed at 24 pictures a second. -->" : "<!-- Drawn 12 times a second; at 24 frames a second every drawing is held for exactly two. -->"}
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-fps="24" data-width="${width}" data-height="${height}">
      ${[...rows, ...sound].join("\n      ")}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`;
}

/** The caption font for a language, from the ones that come with Blender (all under the SIL Open Font License). */
const FONT_FOR: Record<string, string> = {
  ne: "NotoSansDevanagari-Regular", hi: "NotoSansDevanagari-Regular", mr: "NotoSansDevanagari-Regular", ja: "Noto Sans CJK Regular", zh: "Noto Sans CJK Regular", ko: "Noto Sans CJK Regular",
  bn: "NotoSansBengali-VariableFont_wdth,wght", ta: "NotoSansTamil-VariableFont_wdth,wght", te: "NotoSansTelugu-VariableFont_wdth,wght", ar: "NotoSansArabic-VariableFont_wdth,wght", ur: "NotoSansArabic-VariableFont_wdth,wght",
  he: "NotoSansHebrew-Regular", th: "NotoSansThai-VariableFont_wdth,wght", gu: "NotoSansGujarati-Regular", kn: "NotoSansKannada-VariableFont_wdth,wght", ml: "NotoSansMalayalam-VariableFont_wdth,wght", pa: "NotoSansGurmukhi-VariableFont_wdth,wght",
};
const FONT = "assets/fonts/captions.woff2";

/** Copies the font in. False when this Blender came without it. */
function placeFont(dir: string, language: string): boolean {
  if (fs.existsSync(at(dir, FONT))) return true;
  const home = blenderPath();
  if (!home) return false;
  const root = path.dirname(fs.realpathSync(home));
  const version = fs.readdirSync(root).find((d) => fs.existsSync(at(root, d, "datafiles", "fonts")));
  const file = version && at(root, version, "datafiles", "fonts", `${FONT_FOR[language.slice(0, 2).toLowerCase()] ?? "Inter"}.woff2`);
  if (!file || !fs.existsSync(file)) return false;
  fs.mkdirSync(path.dirname(at(dir, FONT)), { recursive: true });
  fs.copyFileSync(file, at(dir, FONT));
  return true;
}

const ENDS = /[.!?…।]$/;
/** Lines cut into cues short enough to read, at a pause or a comma where there is one. */
export function cues(words: Word[], longest: number): Word[][] {
  const out: Word[][] = [];
  let now: Word[] = [];
  for (const [i, w] of words.entries()) {
    const long = [...now, w].reduce((n, x) => n + x.text.length + 1, 0) > longest;
    if (now.length && long) {
      out.push(now);
      now = [];
    }
    now.push(w);
    const left = words.slice(i + 1).reduce((n, x) => n + x.text.length + 1, 0);
    // "That's a moonflower, Drip." stays whole: a comma is no place to stop when the sentence is about to end.
    const end = words.findIndex((x, k) => k > i && ENDS.test(x.text));
    const rest = words.slice(i + 1, end + 1);
    const nearly = /[,;:]$/.test(w.text) && end > 0 && rest.length <= 2 && [...now, ...rest].reduce((n, x) => n + x.text.length + 1, 0) <= longest;
    if (/[.!?…।,;:]$/.test(w.text) && now.length > 2 && left > 8 && !nearly) {
      out.push(now);
      now = [];
    }
  }
  if (now.length) out.push(now);
  return out;
}

function captions({ shots }: Story, spec: Spec, gsap: string, font: boolean): string {
  const { width, height } = ASPECTS[spec.aspect];
  const phone = captionPlace(spec) === "phone";
  const tall = height > width;
  const size = tall ? 58 : width === height ? 46 : 50;
  const wide = phone ? 2 * (PHONE.right - 540) : Math.round(width * 0.84);
  const longest = Math.floor(wide / (size * 0.54));
  const total = s3(shots.reduce((n, c) => n + c.seconds, 0));
  let t = 0;
  const all = shots.flatMap((c) => {
    const from = t;
    t += c.seconds;
    return c.lines.flatMap((l) => cues(l.words, longest).map((words) => words.map((w) => ({ text: w.text, start: s3(from + l.at + w.start), end: s3(from + l.at + w.end) }))));
  });
  const groups = all.map((words, i) => ({
    id: `caption-group-${i}`,
    start: words[0]!.start,
    // Held a moment after the last word, never into the next cue.
    end: s3(Math.min(words.at(-1)!.end + 0.35, all[i + 1]?.[0]!.start ?? total, total)),
    text: words.map((w) => w.text).join(" "),
    words: words.map((w, k) => ({ id: `caption-word-${i}-${k}`, ...w })),
  }));
  const top = phone ? PHONE.captions + 60 : Math.round(height * 0.865);
  const family = font ? '"Captions", sans-serif' : "sans-serif";
  return `<template>
  <div id="root" data-composition-id="captions" data-start="0" data-duration="${total}" data-width="${width}" data-height="${height}">
    <style>
      ${font ? `@font-face { font-family: "Captions"; font-weight: 100 900; src: url("${FONT}"); }` : ""}
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
      #root .caption-group { position: absolute; left: ${Math.round((width - wide) / 2)}px; top: ${top}px; width: ${wide}px; line-height: ${Math.round(size * 1.3)}px; text-align: center; font-family: ${family}; font-weight: 700; font-size: ${size}px; color: #ffffff; text-shadow: 0 0 6px rgba(20, 12, 10, 0.95), 0 0 14px rgba(20, 12, 10, 0.85), 0 3px 4px rgba(20, 12, 10, 0.9); opacity: 0; visibility: hidden; }
      /* A soft dark ground, so that white words can be read on a white sleeve or a bright sky. */
      #root .caption-words { padding: ${Math.round(size * 0.12)}px ${Math.round(size * 0.34)}px; border-radius: ${Math.round(size * 0.26)}px; background: rgba(16, 11, 14, 0.5); -webkit-box-decoration-break: clone; box-decoration-break: clone; }
    </style>
    <div id="caption-stage" class="clip" data-start="0" data-duration="${total}" data-track-index="0"></div>
    <script src="${gsap}"></script>
    <script>
      (function () {
        var GROUPS = ${JSON.stringify(groups).replace(/</g, "\\u003c")};
        var stage = document.getElementById("caption-stage");
        var tl = gsap.timeline({ paused: true });
        GROUPS.forEach(function (g) {
          var box = document.createElement("div");
          box.className = "caption-group";
          box.id = g.id;
          var line = document.createElement("span");
          line.className = "caption-words";
          box.appendChild(line);
          g.words.forEach(function (w, i) {
            var span = document.createElement("span");
            span.id = w.id;
            span.textContent = w.text;
            line.appendChild(span);
            if (i < g.words.length - 1) line.appendChild(document.createTextNode(" "));
          });
          stage.appendChild(box);
          tl.set(box, { opacity: 1, visibility: "visible" }, g.start);
          tl.set(box, { opacity: 0, visibility: "hidden" }, g.end);
        });
        window.__timelines = window.__timelines || {};
        window.__timelines["captions"] = tl;
      })();
    </script>
  </div>
</template>
`;
}

/**
 * Write the project's files from the shot list.
 *
 * A file is written only when the story would now write something different from
 * last time, so captions a person corrected survive a change that does not move them.
 */
export function writeStory(dir: string, story: Story, spec: Spec): void {
  const state = readState(dir);
  const { width, height } = ASPECTS[spec.aspect];
  const gsap = gsapUrl(projectGsap(dir));
  const put = (file: string, body: string) => {
    const mark = createHash("sha1").update(body).digest("hex");
    if (state.wrote[file] === mark && fs.existsSync(at(dir, file))) return;
    save(at(dir, file), body);
    state.wrote[file] = mark;
  };
  put("STORYBOARD.md", storyboard(story));
  const font = story.shots.some((c) => c.card || c.labels) && placeFont(dir, spec.language);
  for (const c of story.shots) put(`compositions/frames/${c.id}.html`, frame(c, width, height, gsap, overlay(c, width, height, json<Track>(trackFile(dir, c), {}), font)));
  if (spec.captions) put("compositions/captions.html", captions(story, spec, gsap, placeFont(dir, spec.language)));
  put("index.html", index(dir, story, spec));
  // Shots that are no longer in the story, if the story made them.
  const ids = new Set(story.shots.map((c) => c.id));
  for (const file of Object.keys(state.wrote)) {
    const id = /^compositions\/frames\/(.+)\.html$/.exec(file)?.[1];
    if (!id || ids.has(id)) continue;
    fs.rmSync(at(dir, file), { force: true });
    fs.rmSync(at(dir, CLIP(id)), { force: true });
    delete state.wrote[file];
    delete state.clips[id];
  }
  writeState(dir, state);
}

/** Why the story cannot go on, or null. Writes the project's files when it can. */
export function storyProblem(dir: string, spec: Spec): string | null {
  const { story, problems } = readStory(dir, spec);
  if (!story) return problems.length > 1 ? `The shot list has these problems:\n\n${problems.map((p) => `- ${p}`).join("\n")}` : problems[0]!;
  writeStory(dir, story, spec);
  return null;
}

// ── drawing ─────────────────────────────────────────────────────────────────

const stillFile = (c: Compiled) => at(DIR, "stills", `${c.id}-${c.print}.png`);

/** Run Blender on one shot. Resolves to the seconds each drawing took. */
async function blender(dir: string, c: Compiled, out: string, args: string[], onFrame: (done: number, of: number) => void, signal: AbortSignal, onMeasured?: (m: Measured) => void, onLine?: (line: string) => void): Promise<number[]> {
  const bin = blenderPath();
  if (!bin) throw new Error(NO_BLENDER);
  const plan = at(dir, DIR, `${c.id}.json`);
  save(plan, JSON.stringify(c.data));
  const took: number[] = [];
  let tail: string[] = [];
  let weight = { faces: 0, lights: 0 };
  const { code } = await runCommand(
    bin,
    ["-b", "--factory-startup", "--python-exit-code", "3", "--python", at(KIT, c.film ? "roll.py" : "shoot.py"), "--", path.resolve(plan), path.resolve(out), ...args],
    dir,
    (l) => {
      onLine?.(l);
      const m = /^FRAME (\d+)\/(\d+) ([\d.]+)/.exec(l);
      if (l.startsWith("MEASURED ")) return void onMeasured?.(JSON.parse(l.slice(9)) as Measured);
      if (l.startsWith("TRACK ")) return void save(trackFile(dir, c), l.slice(6));
      if (l.startsWith("WEIGHT ")) return void (weight = JSON.parse(l.slice(7)) as typeof weight);
      if (!m) return void (tail = [...tail, l].slice(-40));
      took.push(Number(m[3]));
      onFrame(Number(m[1]), Number(m[2]));
    },
    signal,
  );
  if (signal.aborted) throw new Error("stopped");
  if (code !== 0) throw new Error(`Blender could not draw ${c.id}: ${tail.filter((l) => /Error|line \d+/.test(l)).slice(-4).join(" ") || tail.slice(-3).join(" ") || `it stopped with code ${code}`}`);
  if (weight.faces > MAX_FILM_FACES) throw new Error(`${c.id} has ${weight.faces.toLocaleString("en")} faces, which makes every picture slow. Stay under ${MAX_FILM_FACES.toLocaleString("en")}: use \`again\` for copies, and a smaller \`seg\` for what is far away.`);
  const seen = c.labels?.length ? json<Track>(trackFile(dir, c), {}) : {};
  const lost = (c.labels ?? []).filter((l: Label) => typeof l.on === "string" && !seen[l.on]);
  if (lost.length) throw new Error(`${c.id}: the shot has no point called ${lost.map((l) => `"${l.on}"`).join(" or ")}. Mark it in the code: \`f.mark("${lost[0]!.on}", object, (0, 0, 0))\`.`);
  return took;
}

/** Moments of a shot with nothing behind them. Returns how far down the picture the waist is, from 0 to 1. */
export async function drawCutouts(
  dir: string, c: Compiled, out: string, frames: number[], how: { scale: number; samples: number },
  { signal, onPicture = () => {} }: { signal: AbortSignal; onPicture?: (done: number, of: number) => void },
): Promise<number> {
  let waist = 0;
  await blender(dir, c, out, ["--only", frames.join(","), "--scale", String(how.scale), "--samples", String(how.samples)], onPicture, signal, undefined, (l) => {
    if (l.startsWith("WAIST ")) waist = Math.max(waist, Number(l.slice(6)));
  });
  return waist;
}

/** What `measure.py` finds in a place. */
type Measured = { blocks: { what: string; box: number[] }[]; floor: { mark: string; z: number | null }[]; faces: number; lights: number };

/** More than this makes every drawing slow. The village has about a third of it. */
const MAX_FACES = 1_500_000;
const MAX_LIGHTS = 10;
const MAX_FILM_FACES = 4_000_000;

/** One picture on a design's sheet: a shot, and moments in it. */
type Look = { shot: Omit<Shot, "id" | "title" | "scene">; at: number[] };

/** What to draw to judge a design: a character from all round and with feelings, a place from both sides and at night. */
function looksAt(world: World, d: Design): { size: [number, number]; across: number; looks: Look[] } {
  const people = Object.keys(world.cast).sort((a, b) => Number(world.cast[a]!.kind === "goat") - Number(world.cast[b]!.kind === "goat"));
  const actor = people.find((n) => world.cast[n]!.kind === "person");
  if (d.kind === "cast") {
    const goat = world.cast[d.name]!.kind === "goat";
    const full = (acting: object[]) => acting.map((a) => ({ who: d.name, ...a }));
    return {
      size: [540, 720], across: 3,
      looks: [
        { shot: { set: "_backdrop", seconds: 5, stage: { [d.name]: { at: "centre", face: goat ? 90 : "camera", look: "camera" } }, camera: { frame: "full" }, acting: full([{ at: 1, face: goat ? 20 : 80, look: "ahead" }, { at: 2.2, face: 180 }, { at: 3.4, face: goat ? 90 : "camera", look: "camera", mood: "happy", ...(goat ? {} : { do: "open" }) }]) }, at: [0.5, 1.9, 3.2, 4.6] },
        { shot: { set: "_backdrop", seconds: 3, stage: { [d.name]: { at: "centre", face: goat ? 40 : "camera", look: "camera", mood: "calm" } }, camera: { frame: goat ? "medium" : "close" }, acting: full([{ at: 1, mood: "laughing" }, { at: 2, mood: "cross", ...(goat ? {} : { face: 55, look: "ahead" }) }]) }, at: [1.6, 2.9] },
      ],
    };
  }
  if (d.kind === "sets") {
    const { marks } = world.sets[d.name]!;
    const other = Object.entries(marks).filter(([n]) => n !== "centre" && !n.startsWith("off")).sort(([, a], [, b]) => Math.abs(Math.hypot(a[0] - marks.centre![0], a[1] - marks.centre![1]) - 1.5) - Math.abs(Math.hypot(b[0] - marks.centre![0], b[1] - marks.centre![1]) - 1.5))[0]![0];
    const stage = Object.fromEntries(people.slice(0, 2).map((n, i) => [n, { at: i ? other : "centre" }]));
    // By night, everything that can happen here has happened: both sides of it are on the sheet.
    const events = Object.keys(world.sets[d.name]!.events ?? {}).map((what) => ({ what, at: -1000 }));
    const view = (time: string, angle: number): Look => ({ shot: { set: d.name, time, seconds: 1, stage, camera: { frame: "wide", angle }, ...(time === "night" && events.length ? { events } : {}) }, at: [0.5] });
    return { size: [960, 540], across: 2, looks: [view("morning", 0), view("morning", 35), view("day", -35), view("night", 0)] };
  }
  const who = actor ?? people[0]!;
  if (d.kind === "things") {
    // The whole person each time, and the thing alone at the height of a hand: a lantern hangs well below what holds it.
    const shot = { set: "_backdrop", seconds: 1, camera: { frame: "full" } };
    return {
      size: [720, 720], across: 2,
      looks: [
        { shot: { ...shot, stage: { [who]: { at: "centre" } }, things: { it: { kind: d.name, with: who } }, acting: world.cast[who]!.kind === "person" ? [{ who, at: 0, do: "show", hand: "right" }] : [] }, at: [0.8] },
        { shot: { ...shot, stage: { [who]: { at: "centre" } }, things: { it: { kind: d.name, at: [0.5, 0, 0.55] } } }, at: [0.5] },
      ],
    };
  }
  return { size: [540, 720], across: 3, looks: [{ shot: { set: "_backdrop", seconds: 3, stage: { [who]: { at: "centre" } }, camera: { frame: "full" }, acting: [{ who, at: 0.5, do: d.name, hold: 2 }] }, at: [0.6, 1.2, 1.7] }] };
}

/**
 * Draw the sheet of one design. Returns its path, or what has to change first:
 * then the sheet is only a draft, and the design is not accepted.
 */
export async function drawDesign(dir: string, world: World, d: Design, signal: AbortSignal): Promise<{ sheet: string; problems: string[] }> {
  if (fs.existsSync(at(dir, d.sheet))) return { sheet: d.sheet, problems: [] };
  // A place can be the first thing in a world. Somebody plain stands in it then, to show how large it is.
  const cast = Object.keys(world.cast).length ? world.cast : { stand_in: { kind: "person" as const, look: {} } };
  const seen: World = {
    ...world,
    cast,
    sets: { ...world.sets, _backdrop: { light: "soft", marks: { centre: [0, 0] }, places: {}, bounds: [-4, -2, 4, 1], back: -9 } },
    code: { ...world.code, "sets/_backdrop": { file: BACKDROP, mark: "" } },
  };
  const { size, across, looks } = looksAt(seen, d);
  const work = at(dir, DIR, "sheet");
  fs.rmSync(work, { recursive: true, force: true });
  const problems: string[] = [];
  let tiles = 0;
  for (const [i, look] of looks.entries()) {
    const shot: Shot = { id: `design-${i}`, title: d.name, scene: "", ...look.shot };
    const got = compileShot({ title: "", shots: [] }, shot, { width: size[0], height: size[1], captions: false, voices: new Map(), mouth: () => [], world: seen });
    if (!got.shot) throw new Error(`${d.key}: ${got.problems.join(" ")}`);
    got.shot.data.posed = true;      // nobody blinks for a portrait
    const place = d.kind === "sets" && i === 0 ? world.sets[d.name]! : null;
    const measure = place ? ["--measure", JSON.stringify({ bounds: place.bounds, solid: Object.values(place.solid ?? {}), marks: Object.fromEntries(Object.entries(place.marks).filter(([m]) => !place.seats?.includes(m))) })] : [];
    const out = at(work, String(i));
    const frames = look.at.map((t) => Math.round(t * FPS));
    await blender(dir, got.shot, out, ["--only", frames.join(","), "--samples", "8", ...measure], () => {}, signal, (m) => {
      const box = (b: number[]) => JSON.stringify(b);
      for (const b of m.blocks.slice(0, 8)) problems.push(`Something people would walk through: "${b.what}". Add \`"${b.what}": ${box(b.box)}\` to \`solid\`, or move it out of \`bounds\`.`);
      for (const f of m.floor) problems.push(`The mark "${f.mark}" has ${f.z === null ? "no floor under it" : `its floor at height ${f.z}`}. People walk at height 0, so the floor must be there.`);
      if (m.faces > MAX_FACES) problems.push(`It has ${m.faces.toLocaleString("en")} faces, which makes every drawing slow. Stay under ${MAX_FACES.toLocaleString("en")}: use \`again\` for copies, and fewer \`seg\` and \`rings\` far away.`);
      if (m.lights > MAX_LIGHTS) problems.push(`It has ${m.lights} lights. Use ${MAX_LIGHTS} at most: \`glow\` makes a window or a lamp look lit without one.`);
    });
    for (const f of frames) fs.renameSync(at(out, `${String(f).padStart(5, "0")}.png`), at(work, `${String(tiles++).padStart(3, "0")}.png`));
  }
  const sheet = problems.length ? at(SHEETS, `draft-${d.kind}-${d.name}.png`) : d.sheet;
  fs.mkdirSync(at(dir, SHEETS), { recursive: true });
  const { code } = await runCommand("ffmpeg", ["-y", "-v", "error", "-i", path.resolve(work, "%03d.png"), "-vf", `tile=${across}x${Math.ceil(tiles / across)}:padding=6:color=0x20242c`, "-frames:v", "1", "-update", "1", path.resolve(dir, sheet)], dir, () => {}, signal);
  if (code !== 0) throw new Error(`The pictures of ${d.key} could not be put together.`);
  fs.rmSync(work, { recursive: true, force: true });
  return { sheet, problems };
}

/** Why the world is not ready to tell a story in, or null. */
export function worldProblem(dir: string, kinds?: Design["kind"][]): string | null {
  const { world, problems } = readWorld(at(dir, WORLD_DIR));
  if (!world) return problems.length > 1 ? `The world has these problems:\n\n${problems.map((p) => `- ${p}`).join("\n")}` : problems[0]!;
  const spec = storySpec(dir);
  const wrong = spec && styleProblem(world, spec);
  if (wrong) return wrong;
  if (!kinds && !Object.keys(world.cast).length) return "`cast` has nobody in it.";
  const unseen = designs(world).filter((d) => !kinds || kinds.includes(d.kind)).filter((d) => ownDesigns(dir, world).some((o) => o.key === d.key) && !fs.existsSync(at(dir, d.sheet)));
  return unseen.length ? `Nobody has looked at ${unseen.map((d) => d.key).join(", ")} as it is now, or it has a problem to fix. Run \`${TOOL} world\`, look at each picture, and fix what is wrong.` : null;
}

/** Whether this story designed anything that a person has not seen. */
export function hasNewDesigns(dir: string): boolean {
  const { world } = readWorld(at(dir, WORLD_DIR));
  return Boolean(world && ownDesigns(dir, world).length);
}

/** The pictures of what this story designed, for the person who approves it. */
export function worldSheets(dir: string): StoryboardManifest | undefined {
  const { world } = readWorld(at(dir, WORLD_DIR));
  if (!world) return undefined;
  const frames = ownDesigns(dir, world).map((d) => {
    const label = d.name.replace(/[_-]/g, " ");
    const image = fs.existsSync(at(dir, d.sheet)) ? publish(dir, d.sheet) : undefined;
    return { clipId: d.key, src: `${WORLD_DIR}/${d.key}`, start: 0, duration: 0, at: 0, label: label[0]!.toUpperCase() + label.slice(1), ...(image ? { image } : {}) };
  });
  return { capturedAt: new Date().toISOString(), capturedAtMs: Date.now(), frames };
}

/** Shown from where the studio already serves pictures. */
function publish(dir: string, file: string): string {
  const to = at("storyboard", path.basename(file));
  fs.mkdirSync(at(dir, "storyboard"), { recursive: true });
  fs.copyFileSync(at(dir, file), at(dir, to));
  return to;
}

/** One picture of a shot, for whoever is writing it. Returns its path in the project. */
export async function drawStill(dir: string, c: Compiled, seconds: number | undefined, signal: AbortSignal): Promise<string> {
  const total = Number(c.data.frames);
  const n = Math.max(0, Math.min(total - 1, Math.round((seconds ?? c.seconds * 0.6) * fpsOf(c))));
  const name = seconds === undefined ? stillFile(c) : at(DIR, "stills", `${c.id}-${c.print}-${n}.png`);
  if (fs.existsSync(at(dir, name))) return name;
  const out = at(dir, DIR, `still-${c.id}`);
  fs.rmSync(out, { recursive: true, force: true });
  await blender(dir, c, out, ["--only", String(n), "--scale", "50", "--samples", c.film ? "24" : "8"], () => {}, signal);
  fs.mkdirSync(at(dir, DIR, "stills"), { recursive: true });
  fs.renameSync(at(out, `${String(n).padStart(5, "0")}.png`), at(dir, name));
  fs.rmSync(out, { recursive: true, force: true });
  return name;
}

/** The current picture of each shot, or null for one not looked at since it changed. */
export const stills = (dir: string, story: Story): (string | null)[] =>
  story.shots.map((c) => (fs.existsSync(at(dir, stillFile(c))) ? stillFile(c) : null));

/** Those pictures, for the person who signs the shots off. */
export function storyStills(dir: string): StoryboardManifest | undefined {
  const spec = storySpec(dir);
  const { story } = spec ? readStory(dir, spec) : { story: null };
  if (!story) return undefined;
  const images = stills(dir, story);
  let t = 0;
  const frames = story.shots.map((c, i) => {
    const start = s3(t);
    t += c.seconds;
    return { clipId: c.id, src: `compositions/frames/${c.id}.html`, start, duration: s3(c.seconds), at: s3(start + c.seconds * 0.6), ...(images[i] ? { image: publish(dir, images[i]!) } : {}) };
  });
  return { capturedAt: new Date().toISOString(), capturedAtMs: Date.now(), frames };
}

const hasClip = (dir: string, state: State, c: Compiled, quality: Quality) => {
  const have = state.clips[c.id];
  return have?.print === c.print && (have.quality === "full" || quality === "rough") && fs.existsSync(at(dir, CLIP(c.id)));
};

const minutes = (seconds: number) => (seconds < 90 ? "about a minute" : seconds < 5400 ? `about ${Math.round(seconds / 60)} minutes` : `about ${(seconds / 3600).toFixed(1)} hours`);

/** Free space a shot's unfinished drawings may need. */
const NEEDS_BYTES = 2e9;

export type DrawOptions = { onLine: (line: string) => void; signal: AbortSignal; clock?: Pick<RunClock, "pause" | "resume"> };

/**
 * Draw every shot whose clip is missing, out of date, or not good enough yet.
 *
 * The run's time limit is there to stop an agent that is stuck, and this is a
 * machine that is working, so it does not count. Each drawing is a file until
 * its shot is finished: a run that stops goes on from the last one.
 */
export async function drawShots(dir: string, story: Story, quality: Quality, { onLine, signal, clock }: DrawOptions): Promise<void> {
  const state = readState(dir);
  const todo = story.shots.filter((c) => !hasClip(dir, state, c, quality));
  if (!todo.length) return;
  const count = (c: Compiled) => Math.ceil(Number(c.data.frames) / howTo(c, quality).every);
  let left = todo.reduce((n, c) => n + count(c), 0);
  // Small drawings take about a sixth of the time.
  let each = quality === "full" ? usualFor(todo[0]!, state) : Math.max(1, usualFor(todo[0]!, state) / 6);
  onLine(`Drawing ${todo.length} shot${todo.length === 1 ? "" : "s"} ${quality === "full" ? "at full quality" : "roughly, for review"}: ${left} pictures, ${minutes(left * each)}`);
  clock?.pause();
  try {
    let said = Date.now();
    for (const [i, c] of todo.entries()) {
      const { bavail, bsize } = fs.statfsSync(dir);
      if (bavail * bsize < NEEDS_BYTES) throw new Error("There is less than 2 GB free on this disk, which is not enough to draw a 3D shot. Free some space, then continue this video.");
      const out = at(dir, DIR, `${quality}-${c.id}-${c.print}`);
      for (const old of fs.readdirSync(at(dir, DIR))) if (old.startsWith(`${quality}-${c.id}-`) && !out.endsWith(old)) fs.rmSync(at(dir, DIR, old), { recursive: true, force: true });
      const before = left;
      const how = howTo(c, quality);
      const took = await blender(dir, c, out, ["--scale", String(how.scale), "--samples", String(how.samples), "--every", String(how.every)], (done, of) => {
        left = before - done;
        if (Date.now() - said < 60_000) return;
        said = Date.now();
        onLine(`Drawing shot ${i + 1} of ${todo.length}, picture ${done} of ${of}. ${minutes(left * each).replace(/^a/, "A")} left`);
      }, signal);
      left = before - count(c);
      // The first drawing also prepares the materials.
      const usual = took.slice(1).sort((a, b) => a - b)[Math.floor((took.length - 1) / 2)];
      if (usual) each = usual;
      await encode(dir, c, out, how.every, onLine, signal);
      state.clips[c.id] = { print: c.print, quality };
      if (quality === "full" && usual) state[c.film ? "filmEach" : "each"] = usual;
      writeState(dir, state);
      fs.rmSync(out, { recursive: true, force: true });
    }
  } finally {
    clock?.resume();
  }
}

/** A clip a browser can seek, in the colours it was drawn in (as `scripts/lib/encode.mjs`). */
async function encode(dir: string, c: Compiled, frames: string, every: number, onLine: (l: string) => void, signal: AbortSignal): Promise<void> {
  const [width, height] = [Number(c.data.width), Number(c.data.height)];
  const out = at(dir, CLIP(c.id));
  const part = at(dir, DIR, `${c.id}.part.mp4`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tail: string[] = [];
  const { code } = await runCommand("ffmpeg", [
    "-y", "-v", "error", "-framerate", String(fpsOf(c) / every), "-pattern_type", "glob", "-i", at(path.resolve(frames), "*[0-9].png"),
    "-vf", `fps=24,tpad=stop_mode=clone:stop_duration=1,scale=${width}:${height}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709`,
    "-t", c.seconds.toFixed(3), "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-g", "24", "-keyint_min", "24", "-sc_threshold", "0",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-movflags", "+faststart", path.resolve(part),
  ], dir, (l) => void tail.push(l), signal);
  if (code !== 0) throw new Error(`The clip for ${c.id} could not be written: ${tail.slice(-3).join(" ")}`);
  fs.renameSync(part, out);
  if (tail.length) onLine(tail.at(-1)!);
}

/** Keep the designs and what happened, for the next episode. */
function remember(dir: string, story: Story): void {
  const saved = saveWorld(dir, { always: soFar(dir) !== null, name: line(story.episode.title) });
  const to = saved && libraryOf(saved.id);
  const { world } = readWorld(at(dir, WORLD_DIR));
  if (!to || !world || saved.id === VILLAGE_WORLD.id) return;
  keepMemory(dir, to, { slug: path.basename(path.resolve(dir)), title: line(story.episode.title), cast: Object.keys(world.cast), picture: stills(dir, story).findLast((s) => s !== null) ?? null });
}

/** Bring the project up to date with the shot list: files, then rough clips. */
export async function prepareStory(dir: string, spec: Spec, opts: DrawOptions): Promise<{ ok: boolean; detail: string }> {
  const { story, problems } = readStory(dir, spec);
  if (!story) return { ok: false, detail: `The shot list has these problems:\n\n${problems.map((p) => `- ${p}`).join("\n")}` };
  writeStory(dir, story, spec);
  // The shots are agreed by now, so the next episode can have what is in them.
  if (isStory(spec)) remember(dir, story);
  save(at(dir, AGREED), "");
  await drawShots(dir, story, "rough", opts);
  // Labels follow what they name, and only a drawing knows where that is.
  if (story.shots.some((c) => c.labels)) writeStory(dir, story, spec);
  return { ok: true, detail: `${story.shots.length} shots are drawn.` };
}

/**
 * The whole story as it is drawn now, with its sound, for the person who decides
 * on the long drawing. Captions are not in it: the player shows them. False when
 * there is nothing to join, or a shot is missing.
 */
export async function roughFilm(dir: string, signal: AbortSignal): Promise<boolean> {
  const html = text(at(dir, "index.html"));
  if (!html) return false;
  const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
  const number = (tag: string, name: string, otherwise: number) => (Number.isFinite(parseFloat(attr(tag, name))) ? parseFloat(attr(tag, name)) : otherwise);
  const shots = [...html.matchAll(/<div\b[^>]*data-composition-src="compositions\/frames\/[^>]*>/g)].map(([t]) => ({ file: CLIP(path.basename(attr(t, "data-composition-src"), ".html")), start: number(t, "data-start", 0), length: number(t, "data-duration", 0) })).sort((a, b) => a.start - b.start);
  const sounds = [...html.matchAll(/<audio\b[^>]*>/g)].map(([t]) => ({ file: attr(t, "src"), start: number(t, "data-start", 0), from: number(t, "data-media-start", 0), length: number(t, "data-duration", 0), volume: number(t, "data-volume", 1) })).filter((s) => s.length > 0);
  if (!shots.length || [...shots, ...sounds].some((x) => !fs.existsSync(at(dir, x.file)))) return false;
  const total = s3(shots.reduce((n, c) => n + c.length, 0));
  const graph = [
    ...shots.map((c, i) => `[${i}:v]trim=0:${c.length},setpts=PTS-STARTPTS[v${i}]`),
    `${shots.map((_, i) => `[v${i}]`).join("")}concat=n=${shots.length}:v=1:a=0,scale=trunc(iw/3)*2:-2[v]`,
    ...sounds.map((s, i) => `[${shots.length + i}:a]atrim=${s.from}:${s3(s.from + s.length)},asetpts=PTS-STARTPTS,volume=${s.volume},aformat=sample_rates=48000:channel_layouts=stereo,adelay=${Math.round(s.start * 1000)}:all=1[a${i}]`),
    ...(sounds.length ? [`${sounds.map((_, i) => `[a${i}]`).join("")}amix=inputs=${sounds.length}:normalize=0:duration=longest,loudnorm=I=-14:TP=-1.5,atrim=0:${total}[a]`] : []),
  ].join(";");
  const part = at(dir, DIR, "rough.part.mp4");
  const { code } = await runCommand("ffmpeg", ["-y", "-v", "error", ...[...shots, ...sounds].flatMap((x) => ["-i", path.resolve(dir, x.file)]), "-filter_complex", graph, "-map", "[v]", ...(sounds.length ? ["-map", "[a]", "-c:a", "aac", "-ar", "48000"] : []), "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", path.resolve(part)], dir, () => {}, signal);
  if (code !== 0) return false;
  fs.renameSync(part, at(dir, ROUGH));
  return true;
}

/** The film made by `roughFilm`, unless the timeline was changed after it. */
export function roughFile(dir: string): string | null {
  try {
    const film = at(dir, ROUGH);
    return fs.statSync(film).mtimeMs >= fs.statSync(at(dir, "index.html")).mtimeMs ? film : null;
  } catch {
    return null;
  }
}

/** Before a render: every shot at full quality. Nothing to do for other videos, or when they are drawn. */
export async function finishStory(dir: string, spec: Spec, opts: DrawOptions): Promise<void> {
  if (!isDrawn(spec) || !fs.existsSync(at(dir, listFile(spec)))) return;
  const { story, problems } = readStory(dir, spec);
  if (!story) throw new Error(`The shot list has a problem: ${problems[0]}`);
  await drawShots(dir, story, "full", opts);
}

/** What the person approves when they approve the render. */
export function finishEstimate(dir: string, spec: Spec): string {
  const { story } = readStory(dir, spec);
  if (!story) return "";
  const state = readState(dir);
  const left = story.shots.filter((c) => !hasClip(dir, state, c, "full")).reduce((n, c) => n + Number(c.data.frames) * usualFor(c, state), 0);
  return left
    ? `This is a quick, small drawing. The finished video is sharper and cleaner. Drawing it takes ${minutes(left)} on this computer and costs nothing; it can go on while you do something else.`
    : "";
}

/** Everything the AI is told to do differently for this kind of video. */
export const STORY_GUIDE = at(KIT, "STORY.md");
/** Read after it, for an anime story. */
export const ANIME_GUIDE = at(KIT, "ANIME.md");
export const FILM_GUIDE = at(KIT, "FILM.md");
export const STORY_TOOL = TOOL;
