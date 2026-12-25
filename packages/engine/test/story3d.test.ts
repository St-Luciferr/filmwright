import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/config", () => import("./helpers/tmp-config"));
import { createJob } from "../src/create";
import { readCaptions } from "../src/captions";
import { attachContext } from "../src/kits";
import { compileEpisode, type Episode, type Voice } from "../src/episode";
import { cues, drawDesign, finishEstimate, roughFile, roughFilm, finishStory, hasNewDesigns, placeStory, prepareStory, readStory, storyProblem, storyStills, worldProblem, worldSheets, writeStory } from "../src/story3d";
import { readTimeline } from "../src/timeline";
import { missingTracks } from "../src/tracks";
import type { Job, VideoSpec } from "../src/types";
import { STORY_WORKFLOW, plannedFrames, planFor, revisionPlan, timelineSeconds } from "../src/workflow";
import { READY_MADE, deleteWorld, designs, listWorlds, readWorld, renameWorld, saveWorld, worldOfProject, worldPicture } from "../src/world";

const VILLAGE = readWorld(READY_MADE).world!;
const word = (text: string, start: number) => ({ text, start, end: start + 0.3 });
const LINE: Voice = { seconds: 2, words: [word("Look,", 0.1), word("the", 0.5), word("chimney", 0.8), word("is", 1.2), word("smoking!", 1.5)] };
const episode = (): Episode => ({
  title: "Smoke & Mirrors",
  cast: { suri: { kind: "person" }, baje: { kind: "person", look: { size: 1.3, hat: "topi" } }, biscuit: { kind: "goat" } },
  shots: [
    {
      id: "shot-01", title: "Smoke", scene: "Suri points at the chimney.", set: "village",
      stage: { suri: { at: "left", face: "baje" }, baje: { at: { beside: "suri", side: "right" }, face: "suri" } },
      lines: [{ id: "01", who: "suri" }],
      acting: [{ who: "suri", at: "01:chimney", point: "chimney", look: "chimney" }],
    },
    {
      id: "shot-02", title: "Snack", scene: "Biscuit eats the bread.", set: "meadow", time: "day", seconds: 3,
      stage: { biscuit: { at: "centre", face: "right" }, suri: { at: { beside: "biscuit", side: "right" }, face: "biscuit" } },
      things: { loaf: { kind: "bread", with: "suri" } },
      acting: [{ who: "biscuit", at: 1.5, eat: "loaf" }],
    },
  ],
});
const compile = (e: unknown, voices = new Map([["01", LINE]])) =>
  compileEpisode(e, { width: 1920, height: 1080, captions: "bottom", voices, world: VILLAGE, mouth: (_w, n) => Array.from({ length: n }, () => [0, 0, 0, 0]) });
/** The problems after one change to a list that is otherwise sound. */
const wrong = (change: (e: Episode) => void): string => {
  const e = episode();
  change(e);
  return compile(e).problems.join("\n");
};
type Cue = Record<string, unknown> & { at: number };
type Data = { cast: Record<string, { cues: Cue[]; at: number[] }>; props: { track: { t: number; by: string }[] }[]; camera: { at: number[] } };

describe("the shot list", () => {
  it("ties acting to words, and ends a shot after its last line", () => {
    const { shots, problems } = compile(episode());
    expect(problems).toEqual([]);
    const [first, second] = shots;
    expect(first!.lines[0]!.at).toBe(0.4);
    const cues = (first!.data as Data).cast.suri!.cues;
    expect(cues.find((c) => c.right)).toMatchObject({ at: 1.2, right: { point: "chimney" } });
    expect(first!.seconds).toBeGreaterThanOrEqual(2.9);
    expect(first!.seconds).toBeLessThan(3.1);
    expect((second!.data as Data).props[0]!.track.map((h) => h.by)).toEqual(["hand", "mouth", "gone"]);
  });

  it("says what is wrong in words", () => {
    expect(wrong((e) => void (e.shots[0]!.set = "moon"))).toMatch(/The sets are "village"/);
    expect(wrong((e) => void (e.shots[0]!.acting![0]!.at = "01:goat"))).toMatch(/the words: Look, the chimney/);
    expect(wrong((e) => void (e.shots[0]!.acting![0]!.mood = "smug"))).toMatch(/The moods are "calm"/);
    expect(wrong((e) => void (e.shots[0]!.acting![0]!.do = "cartwheel"))).toMatch(/People can "wave"/);
    expect(wrong((e) => void (e.cast!.suri!.look = { cloth: "pinkish" }))).toMatch(/Use a colour/);
    expect(wrong((e) => void (e.shots[0]!.seconds = 1))).toMatch(/its lines end at 2\.4/);
    expect(wrong((e) => void (e.shots[0]!.lines = []))).toMatch(/Line 01 is recorded but no shot has it/);
    expect(wrong((e) => void (e.shots[1]!.acting = [{ who: "biscuit", at: 1, point: "sky" }]))).toMatch(/is a goat and cannot `point`/);
    expect(wrong((e) => void (e.shots[1]!.stage.suri!.at = "far-right"))).toMatch(/from 3\.2 m away/);
    expect(wrong((e) => void (e.shots[1]!.id = "shot-01"))).toMatch(/must be its own/);
    expect(compile({ title: "x" }).problems[0]).toMatch(/needs `title` and a list/);
    expect(compile(episode(), new Map()).problems.join()).toMatch(/line 01 has no recording/);
  });

  it("refuses people walking through each other, and offers the way round", () => {
    const pass = (y: number) => wrong((e) => {
      e.shots[1] = {
        id: "shot-02", title: "Past", scene: "Suri walks past Biscuit.", set: "village", stage: { biscuit: { at: "centre" }, suri: { at: [-2, y] } },
        acting: [{ who: "suri", at: 0, walk: [2, y] }],
      };
    });
    expect(pass(0)).toMatch(/"biscuit" and "suri" are in the same place at .*y = -0\.55/);
    expect(pass(-0.55)).toBe("");
    expect(wrong((e) => void (e.shots[0]!.stage.suri!.at = [0, 1.4]))).toMatch(/inside the wall/);
    expect(wrong((e) => void (e.shots[0]!.stage.suri!.at = [40, 0]))).toMatch(/outside the village/);
  });

  it("redraws a shot only for what can be seen in it", () => {
    const print = (change: (e: Episode) => void, i = 0) => {
      const e = episode();
      change(e);
      return compile(e).shots[i]!.print;
    };
    const was = print(() => {});
    expect(print((e) => void (e.shots[0]!.title = "Other"))).toBe(was);
    expect(print((e) => void (e.cast!.biscuit!.look = { coat: "#000000" }))).toBe(was);
    expect(print((e) => void (e.cast!.suri!.look = { cloth: "#000000" }))).not.toBe(was);
    expect(print((e) => void (e.shots[0]!.acting![0]!.mood = "happy"))).not.toBe(was);
  });

  it("keeps everyone in the frame, whatever its shape", () => {
    const e = episode();
    const seen = (width: number, height: number) => {
      const { at } = (compileEpisode(e, { width, height, captions: "bottom", voices: new Map([["01", LINE]]), mouth: () => [], world: VILLAGE }).shots[0]!.data as Data).camera;
      // How wide a strip a 40 mm lens shows where they stand.
      return (-at[1]! * 36 * Math.min(1, width / height)) / 40;
    };
    // From one shoulder to the other, they take up about 1.7 m.
    expect(seen(1080, 1920)).toBeGreaterThan(1.7);
    expect(seen(1080, 1080)).toBeGreaterThan(1.7);
    expect(seen(1920, 1080)).toBeGreaterThan(1.7);
  });
});

const spec = { workflow: "story-3d", world: { id: "village", name: "Hill village" }, aspect: "16:9", destination: "web", language: "en", captions: true, music: true, narration: true, seconds: "auto", prompt: "x" } as unknown as VideoSpec;
const job = (over: Partial<Job> = {}) => ({ id: "j", slug: "j", spec, ...over }) as Job;
const made: string[] = [];
const put = (dir: string, file: string, body: string | Buffer = "x") => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), body);
};
function project(e: Episode = episode()): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "story-"));
  made.push(dir);
  put(dir, "assets/voice/01.wav");
  put(dir, "assets/bgm/bed.mp3");
  put(dir, "audio_meta.json", JSON.stringify({ voices: [{ frame: 1, path: "assets/voice/01.wav", duration_s: LINE.seconds, words: LINE.words }] }));
  put(dir, "episode.json", JSON.stringify(e));
  placeStory(dir, spec);
  return dir;
}
const read = (dir: string, file: string) => fs.readFileSync(path.join(dir, file), "utf8");
afterAll(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

describe("the project it writes", () => {
  it("is an ordinary one: frames, storyboard, voice, music and captions", () => {
    const dir = project();
    expect(storyProblem(dir, spec)).toBeNull();
    expect(plannedFrames(dir)).toBe(2);
    expect(readTimeline(dir).filter((c) => c.src?.includes("frames/")).map((c) => c.id)).toEqual(["shot-01", "shot-02"]);
    expect(timelineSeconds(dir)).toBeCloseTo(6, 0);
    expect(missingTracks(dir, spec)).toBeNull();
    expect(read(dir, "index.html")).toContain('data-fps="24"');
    expect(read(dir, "index.html")).toContain("Smoke &amp; Mirrors");
    expect(readCaptions(dir)?.map((g) => g.text).join(" ")).toBe("Look, the chimney is smoking!");
  });

  it("keeps a corrected caption until the words move, and drops shots that are gone", () => {
    const dir = project();
    storyProblem(dir, spec);
    put(dir, "compositions/captions.html", read(dir, "compositions/captions.html").replace(/smoking!/g, "SMOKING"));
    const e = episode();
    e.shots[0]!.acting![0]!.mood = "happy";
    put(dir, "episode.json", JSON.stringify(e));
    storyProblem(dir, spec);
    expect(read(dir, "compositions/captions.html")).toContain("SMOKING");
    e.shots[0]!.lines![0]!.at = 1;
    e.shots.pop();
    put(dir, "episode.json", JSON.stringify(e));
    storyProblem(dir, spec);
    expect(read(dir, "compositions/captions.html")).not.toContain("SMOKING");
    expect(fs.existsSync(path.join(dir, "compositions/frames/shot-02.html"))).toBe(false);
  });

  it("reports a broken list instead of writing from it", () => {
    const dir = project();
    put(dir, "episode.json", "{");
    expect(storyProblem(dir, spec)).toMatch(/not valid JSON/);
    fs.rmSync(path.join(dir, "episode.json"));
    expect(storyProblem(dir, spec)).toMatch(/does not exist/);
    expect(fs.existsSync(path.join(dir, "index.html"))).toBe(false);
  });
});

describe("drawing", () => {
  let bin: string;
  const calls = () => read(path.dirname(bin), "calls").trim().split("\n");
  beforeEach(() => {
    // Stands in for Blender: a grey picture for each one asked for.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blender-"));
    made.push(dir);
    bin = path.join(dir, "blender");
    fs.writeFileSync(
      bin,
      `#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path"), { execFileSync } = require("node:child_process");
const a = process.argv.slice(process.argv.indexOf("--") + 1), get = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
const n = JSON.parse(fs.readFileSync(a[0], "utf8")).frames, out = a[1];
fs.appendFileSync(path.join(${JSON.stringify(dir)}, "calls"), path.basename(a[0], ".json") + " " + get("--scale") + "\\n");
if (fs.existsSync(path.join(${JSON.stringify(dir)}, "broken"))) { console.log("NameError: name 'x' is not defined"); process.exit(3); }
fs.mkdirSync(out, { recursive: true });
if (get("--measure")) console.log("MEASURED " + (fs.existsSync(path.join(${JSON.stringify(dir)}, "measured")) ? fs.readFileSync(path.join(${JSON.stringify(dir)}, "measured"), "utf8") : '{"blocks":[],"floor":[],"faces":9,"lights":1}'));
const list = get("--only") ? get("--only").split(",").map(Number) : Array.from({ length: Math.ceil(n / get("--every", 1)) }, (_, i) => i * get("--every", 1));
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=gray:s=96x54", "-frames:v", "1", path.join(out, "one.png")]);
list.forEach((f, i) => { fs.copyFileSync(path.join(out, "one.png"), path.join(out, String(f).padStart(5, "0") + ".png")); console.log("FRAME " + (i + 1) + "/" + list.length + " 5.00"); });
fs.rmSync(path.join(out, "one.png"));
`,
      { mode: 0o755 },
    );
    vi.stubEnv("FILMWRIGHT_BLENDER", bin);
  });
  afterEach(() => vi.unstubAllEnvs());
  const opts = () => ({ onLine: vi.fn(), signal: new AbortController().signal, clock: { pause: vi.fn(), resume: vi.fn() } });

  it("draws small for review, then only what is left at full size, off the clock", async () => {
    const dir = project();
    const o = opts();
    expect(await prepareStory(dir, spec, o)).toMatchObject({ ok: true });
    expect(calls()).toEqual(["shot-01 34", "shot-02 34"]);
    expect(o.clock.pause).toHaveBeenCalledTimes(1);
    expect(o.clock.resume).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(dir, "assets/video/shot-02.mp4"))).toBe(true);
    expect(finishEstimate(dir, spec)).toMatch(/costs nothing/);

    await finishStory(dir, spec, opts());
    expect(calls().slice(2)).toEqual(["shot-01 100", "shot-02 100"]);
    expect(finishEstimate(dir, spec)).toBe("");

    // A caption fix or new music renders again without drawing anything.
    await finishStory(dir, spec, opts());
    expect(calls()).toHaveLength(4);

    const e = episode();
    e.shots[1]!.time = "evening";
    put(dir, "episode.json", JSON.stringify(e));
    await prepareStory(dir, spec, opts());
    expect(calls().slice(4)).toEqual(["shot-02 34"]);
    expect(fs.readdirSync(path.join(dir, ".story3d")).filter((f) => /^(rough|full)-/.test(f))).toEqual([]);
  }, 60_000);

  it("passes on why Blender stopped, and starts the clock again", async () => {
    const dir = project();
    put(path.dirname(bin), "broken");
    const o = opts();
    await expect(prepareStory(dir, spec, o)).rejects.toThrow(/could not draw shot-01: NameError/);
    expect(o.clock.resume).toHaveBeenCalledTimes(1);
  });

  it("does not move on from the shot list until each shot has been looked at", () => {
    const dir = project();
    const board = STORY_WORKFLOW.find((c) => c.stage === "storyboard" && !c.world)!;
    const ctx = { job: job(), projectDir: dir } as never;
    expect(board.validate(ctx)).toMatch(/Nobody has looked at shot-01, shot-02/);
    const { story } = readStory(dir, spec);
    for (const c of story!.shots) put(dir, `.story3d/stills/${c.id}-${c.print}.png`);
    expect(board.validate(ctx)).toBeNull();
    const shown = storyStills(dir)!;
    expect(shown.frames.map((f) => f.clipId)).toEqual(["shot-01", "shot-02"]);
    expect(shown.frames.every((f) => f.image?.startsWith("storyboard/") && fs.existsSync(path.join(dir, f.image)))).toBe(true);
  });

  it("draws a sheet of each design, and refuses a place people would walk through", async () => {
    const dir = designed();
    const { world } = readWorld(path.join(dir, "world"));
    const signal = new AbortController().signal;
    const bay = designs(world!).find((d) => d.key === "sets/bay")!;
    fs.writeFileSync(path.join(path.dirname(bin), "measured"), '{"blocks":[{"what":"barrel","box":[1,0,2,1]}],"floor":[{"mark":"left","z":0.5}],"faces":9,"lights":1}');
    const bad = await drawDesign(dir, world!, bay, signal);
    expect(bad.sheet).toContain("draft-");
    expect(bad.problems.join("\n")).toMatch(/Add `"barrel": \[1,0,2,1\]` to `solid`[\s\S]*"left" has its floor at height 0\.5/);
    expect(worldProblem(dir)).toMatch(/Nobody has looked at cast\/pim, sets\/bay, things\/shell, gestures\/salute/);
    fs.rmSync(path.join(path.dirname(bin), "measured"));
    for (const d of designs(world!)) expect((await drawDesign(dir, world!, d, signal)).problems).toEqual([]);
    expect(worldProblem(dir)).toBeNull();
    expect(worldSheets(dir)!.frames.map((f) => [f.label, Boolean(f.image)])).toEqual([["Pim", true], ["Bay", true], ["Shell", true], ["Salute", true]]);
    // Changed since: it has to be looked at again.
    put(dir, "world/cast/pim.py", "def dress(p):\n    p.hide('ears')\n");
    expect(worldProblem(dir)).toMatch(/looked at cast\/pim as/);
  }, 30_000);

  it("is refused before anything is spent when Blender is missing", async () => {
    vi.stubEnv("FILMWRIGHT_BLENDER", path.join(path.dirname(bin), "nowhere"));
    await expect(createJob(spec)).rejects.toThrow(/needs Blender/);
  });
});

describe("the plan", () => {
  it("designs the world, then records the voices, then directs the shots, and has no look check", () => {
    expect(planFor(job({ interactive: true })).map((c) => c.stage)).toEqual(["script", "storyboard", "media", "storyboard", "frames", "check", "render"]);
    expect(planFor(job()).filter((c) => c.instruct).map((c) => c.stage)).toEqual(["script", "storyboard", "media", "storyboard"]);
  });

  it("changes the shot list in a revision, then draws, checks and renders without asking again", () => {
    const plan = revisionPlan(job());
    expect(plan.map((c) => c.stage)).toEqual(["storyboard", "check", "render"]);
    expect(plan.at(-1)!.gateBefore).toBe(false);
    expect(revisionPlan({ ...job(), spec: { ...spec, workflow: "quiz" } } as Job)[0]!.stage).toBe("frames");
  });

  it("asks again for a line that has no word times", () => {
    const dir = project();
    const media = STORY_WORKFLOW.find((c) => c.stage === "media")!;
    expect(media.validate({ job: job(), projectDir: dir } as never)).toBeNull();
    put(dir, "assets/voice/02.wav");
    expect(media.validate({ job: job(), projectDir: dir } as never)).toMatch(/no word times.*02\.wav/);
  });
});

it("writes nothing twice", () => {
  const dir = project();
  const { story } = readStory(dir, spec);
  writeStory(dir, story!, spec);
  const before = fs.statSync(path.join(dir, "index.html")).mtimeMs;
  writeStory(dir, story!, spec);
  expect(fs.statSync(path.join(dir, "index.html")).mtimeMs).toBe(before);
});

const BAY = {
  name: "The Bay",
  cast: { pim: { kind: "person", look: { nose: 0, head: 1.1 } } },
  sets: { bay: { marks: { centre: [0, 0], left: [-1.5, 0], right: [1.5, 0] }, places: { sea: [0, 9, 0] }, tops: { rock: [1, 0.3, 0.4] }, bounds: [-3, -1, 3, 1], solid: {}, back: -8 } },
  things: { shell: {} },
  gestures: { salute: { hand: [0.23, -0.17, 0.55], elbow: [1, 0, 0], seconds: 1 } },
};
/** A project whose world the AI made. */
function designed(change: (w: typeof BAY) => void = () => {}): string {
  const dir = project();
  fs.rmSync(path.join(dir, "world"), { recursive: true });
  fs.rmSync(path.join(dir, ".story3d/world.json"));
  const w = structuredClone(BAY);
  change(w);
  put(dir, "world/world.json", JSON.stringify(w));
  put(dir, "world/cast/pim.py", "def dress(p):\n    pass\n");
  put(dir, "world/sets/bay.py", "import random\nfrom clay import ball\nr = random.Random(7)\n\n\ndef build(time):\n    pass\n");
  put(dir, "world/things/shell.py", "def make(e, colour):\n    pass\n");
  return dir;
}
const problemsOf = (change: (w: typeof BAY) => void, code?: [string, string]) => {
  const dir = designed(change);
  if (code) put(dir, ...code);
  return readWorld(path.join(dir, "world")).problems.join("\n");
};

describe("what the first real story taught", () => {
  const cut = (line: string) => cues(line.split(" ").map((t, i) => word(t, i)), 60).map((c) => c.map((w) => w.text).join(" "));
  it("cuts captions between sentences, not just before the last word of one", () => {
    expect(cut("That's a moonflower, Drip. It only opens at night.")).toEqual(["That's a moonflower, Drip.", "It only opens at night."]);
    expect(cut("When the sun goes down, all of the flowers wake up.")).toEqual(["When the sun goes down,", "all of the flowers wake up."]);
  });

  it("makes something happen in a place at a moment of the shot", () => {
    const dir = designed((w) => void ((w.sets.bay as { events?: object }).events = { tide: "the sea comes in" }));
    expect(readWorld(path.join(dir, "world")).problems.join()).toMatch(/event "tide" is not in `world\/sets\/bay\.py`/);
    put(dir, "world/sets/bay.py", "def build(time):\n    pass\n\n\ndef live(t, since):\n    since(\"tide\")\n");
    const world = readWorld(path.join(dir, "world")).world!;
    const at = (events?: Episode["shots"][0]["events"]) => compileEpisode({ title: "x", shots: [{ id: "shot-01", title: "t", scene: "s", set: "bay", stage: { pim: { at: "centre" } }, ...(events ? { events } : {}) }] }, { width: 1920, height: 1080, captions: false, voices: new Map(), mouth: () => [], world });
    expect(at().shots[0]!.data.events).toEqual({ tide: null });
    const now = at([{ what: "tide", at: 2 }]).shots[0]!;
    expect(now.data.events).toEqual({ tide: 2 });
    expect(now.seconds).toBeGreaterThanOrEqual(2.9);
    expect(now.print).not.toBe(at().shots[0]!.print);
    expect(at([{ what: "tide", at: -60 }]).problems).toEqual([]);
    expect(at([{ what: "storm", at: 1 }]).problems.join()).toMatch(/what can happen is "tide"/);
  });

  it("joins the drawn shots and their sound into a film to watch, until the timeline changes", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "story-"));
    made.push(dir);
    const run = (...a: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
    fs.mkdirSync(path.join(dir, "assets/video"), { recursive: true });
    fs.mkdirSync(path.join(dir, ".story3d"));
    for (const n of ["a", "b"]) run("-f", "lavfi", "-i", "color=red:s=192x108:r=24:d=1", path.join(dir, `assets/video/${n}.mp4`));
    run("-f", "lavfi", "-i", "sine=d=1", path.join(dir, "assets/v.wav"));
    const shot = (n: string, at: number) => `<div data-composition-src="compositions/frames/${n}.html" data-start="${at}" data-duration="1"></div>`;
    put(dir, "index.html", `${shot("a", 0)}${shot("b", 1)}<audio src="assets/v.wav" data-start="0.5" data-duration="1" data-volume="1"></audio>`);
    const signal = new AbortController().signal;
    expect(await roughFilm(dir, signal)).toBe(true);
    const film = roughFile(dir)!;
    expect(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "csv=p=0", film], { encoding: "utf8" })).toMatch(/video,2\.0+[\s\S]*audio,[12]\./);
    fs.utimesSync(path.join(dir, "index.html"), new Date(), new Date(Date.now() + 5000));
    expect(roughFile(dir)).toBeNull();
    fs.rmSync(path.join(dir, "assets/video/b.mp4"));
    expect(await roughFilm(dir, signal)).toBe(false);
  });
});

describe("a story world", () => {
  it("has a picture of everything in the ready-made one", () => {
    const [village] = listWorlds();
    expect(village).toMatchObject({ id: "village", ready: true });
    for (const d of [...village!.cast, ...village!.sets]) expect(d.picture && worldPicture("village", d.picture), d.name).toBeTruthy();
    expect(worldPicture("village", "../world.json")).toBeNull();
  });

  it("says what is wrong with a design in words", () => {
    expect(problemsOf(() => {})).toBe("");
    expect(problemsOf((w) => void (w.sets.bay.marks.left = [-9, 0]))).toMatch(/mark "left" is outside/);
    expect(problemsOf((w) => void ((w.sets.bay.solid as Record<string, number[]>).crate = [1, -1, 2, 1]))).toMatch(/mark "right" is inside crate/);
    expect(problemsOf((w) => void (w.gestures.salute.hand = [0.9, 0, 0]))).toMatch(/An arm is 0\.36 long/);
    expect(problemsOf((w) => void (w.cast.pim.look.head = 4))).toMatch(/`look\.head` is 4\. Use a number from 0\.75 to 1\.3/);
    expect(problemsOf(() => {}, ["world/sets/bay.py", "import os\ndef build(time):\n    pass"])).toMatch(/imports `os`/);
    expect(problemsOf(() => {}, ["world/sets/bay.py", "import random\ndef build(time):\n    random.random()"])).toMatch(/differ every time/);
    expect(problemsOf(() => {}, ["world/things/shell.py", "x = 1"])).toMatch(/needs `def make/);
    expect(readWorld(path.join(os.tmpdir(), "nowhere")).problems[0]).toMatch(/does not exist yet/);
  });

  it("is what the shot list can use: its people, places, things and gestures", () => {
    const dir = designed();
    const { world } = readWorld(path.join(dir, "world"));
    const at = (change: (e: Episode) => void = () => {}) => {
      const e: Episode = { title: "x", shots: [{ id: "shot-01", title: "t", scene: "s", set: "bay", seconds: 3, stage: { pim: { at: "centre" } }, things: { it: { kind: "shell", at: "rock" } }, acting: [{ who: "pim", at: 0.5, do: "salute" }] }] };
      change(e);
      return compileEpisode(e, { width: 1920, height: 1080, captions: "bottom", voices: new Map(), mouth: () => [], world: world! });
    };
    const { shots: [shot], problems } = at();
    expect(problems).toEqual([]);
    expect(shot!.data).toMatchObject({ light: "sky", gestures: { salute: { hand: [0.23, -0.17, 0.55] } }, cast: { pim: { look: { head: 1.1 }, file: expect.stringContaining("cast/pim.py") } }, props: [{ file: expect.stringContaining("things/shell.py"), track: [{ at: [1, 0.3, 0.4] }] }] });
    expect((shot!.data as Data).cast.pim!.cues.filter((c) => c.right).map((c) => c.right)).toEqual(["salute", "rest"]);
    // Other clothes for one episode, on top of who they are.
    const other = at((e) => void (e.cast = { pim: { look: { hat: "straw" } } })).shots[0]!;
    expect((other.data as { cast: { pim: { look: object } } }).cast.pim.look).toMatchObject({ head: 1.1, hat: "straw" });
    expect(other.print).not.toBe(shot!.print);
    expect(at((e) => void (e.shots[0]!.set = "village")).problems.join()).toMatch(/The sets are "bay"/);
    // A change to how a place looks redraws what is set in it.
    put(dir, "world/sets/bay.py", "def build(time):\n    return 1\n");
    const changed = readWorld(path.join(dir, "world")).world!;
    expect(compileEpisode({ title: "x", shots: [{ id: "shot-01", title: "t", scene: "s", set: "bay", stage: { pim: { at: "centre" } } }] }, { width: 9, height: 9, captions: false, voices: new Map(), mouth: () => [], world: changed }).shots[0]!.print)
      .not.toBe(compileEpisode({ title: "x", shots: [{ id: "shot-01", title: "t", scene: "s", set: "bay", stage: { pim: { at: "centre" } } }] }, { width: 9, height: 9, captions: false, voices: new Map(), mouth: () => [], world: world! }).shots[0]!.print);
  });

  it("is kept for the next episode, which can add to it but not change it", () => {
    const first = designed();
    expect(hasNewDesigns(first)).toBe(true);
    const saved = saveWorld(first)!;
    expect(saveWorld(first)).toEqual(saved);
    expect(worldOfProject(path.basename(first))).toEqual(saved);

    const second = fs.mkdtempSync(path.join(os.tmpdir(), "story-"));
    made.push(second);
    placeStory(second, { ...spec, world: saved });
    expect(readWorld(path.join(second, "world")).world!.cast.pim).toEqual(BAY.cast.pim);
    expect(hasNewDesigns(second)).toBe(false);
    expect(worldProblem(second)).toBeNull();

    // A costume of its own stays in that video; somebody new joins the world.
    const w = JSON.parse(read(second, "world/world.json"));
    w.cast.pim.look.head = 0.9;
    w.cast.otto = { kind: "person" };
    put(second, "world/world.json", JSON.stringify(w));
    expect(worldSheets(second)!.frames.map((f) => f.clipId)).toEqual(["cast/pim", "cast/otto"]);
    expect(saveWorld(second)).toEqual(saved);
    const now = listWorlds()[0]!;
    expect(now).toMatchObject({ id: saved.id, episodes: 2 });
    expect(now.cast.map((c) => c.name)).toEqual(["pim", "otto"]);
    const third = fs.mkdtempSync(path.join(os.tmpdir(), "story-"));
    made.push(third);
    placeStory(third, { ...spec, world: saved });
    expect(readWorld(path.join(third, "world")).world!.cast.pim!.look).toEqual(BAY.cast.pim.look);

    expect(renameWorld(saved.id, "Fox Bay")).toBe(true);
    expect(listWorlds()[0]!.name).toBe("Fox Bay");
    expect(deleteWorld(saved.id)).toBe(true);
    expect(deleteWorld("../..")).toBe(false);
    expect(listWorlds().map((x) => x.id)).toEqual(["village"]);
    const late = fs.mkdtempSync(path.join(os.tmpdir(), "story-"));
    made.push(late);
    expect(() => placeStory(late, { ...spec, world: saved })).toThrow(/no longer exists/);
  });

  it("becomes the person's own when they add to the ready-made one", () => {
    const dir = project();
    expect(saveWorld(dir)).toMatchObject({ id: "village" });
    expect(listWorlds()).toHaveLength(1);
    const w = JSON.parse(read(dir, "world/world.json"));
    w.cast.kaka = { kind: "person" };
    put(dir, "world/world.json", JSON.stringify(w));
    const mine = saveWorld(dir)!;
    expect(mine.name).toBe("Hill village 2");
    expect(listWorlds()[0]!.cast.map((c) => c.name)).toContain("kaka");
    deleteWorld(mine.id);
  });

  it("is chosen with the video, and followed from one episode to the next", async () => {
    const first = designed();
    const saved = saveWorld(first)!;
    const ask = (body: object) => attachContext({ ...spec, world: undefined }, body, async () => ({ id: "j1", slug: path.basename(first), projectDir: "projects/x" }) as Job);
    expect((await ask({})).world).toEqual({ id: "new", name: "A new one" });
    expect((await ask({ worldId: "village" })).world).toEqual({ id: "village", name: "Hill village" });
    expect((await ask({ followsId: "j1" })).world).toEqual(saved);
    expect((await ask({ followsId: "j1", worldId: "new" })).world!.id).toBe("new");
    await expect(ask({ worldId: "gone" })).rejects.toThrow(/no longer exists/);
    expect((await attachContext({ ...spec, workflow: "quiz", world: undefined }, { worldId: "village" }, async () => null)).world).toBeUndefined();
    deleteWorld(saved.id);
  });
});
