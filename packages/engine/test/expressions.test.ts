import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import type { TurnEnd } from "../src/agent";

type Session = { prompt: string; use?: { model: string; skills: string[] } };
/** What the AI does in each turn, and what it was sent. */
let work: ((dir: string) => void | Promise<void>)[] = [];
const sessions: Session[] = [];
const pushed: string[] = [];

vi.mock("../src/config", () => import("./helpers/tmp-config"));
vi.mock("../src/preflight", () => ({ missingTools: () => null }));
vi.mock("../src/blender", async () => ({ ...(await vi.importActual<object>("../src/blender")), blenderInstalled: () => true }));
vi.mock("../src/editor", async () => ({ ...(await vi.importActual<object>("../src/editor")), closeEditorForRun: async () => {} }));
/** Blender: a figure with one arm out, and nothing behind it. */
const drawn = vi.hoisted(() => ({ runs: [] as { frames: number[]; scale: number }[], arm: 60 }));
vi.mock("../src/story3d", async () => ({
  ...(await vi.importActual<object>("../src/story3d")),
  drawDesign: async (dir: string, _w: unknown, d: { sheet: string }) => (fs.writeFileSync(path.join(dir, d.sheet), "png"), { sheet: d.sheet, problems: [] }),
  drawCutouts: async (_dir: string, _c: unknown, out: string, frames: number[], { scale }: { scale: number }) => {
    drawn.runs.push({ frames, scale });
    // Small, so that forty of them are quick.
    const [w, h] = [320, 540];
    const mid = w / 2;
    const one = path.join(out, "one.png");
    const box = (x: number, y: number, bw: number, bh: number) => `drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}:color=red:t=fill:replace=1`;
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=black@0:s=${w}x${h},format=rgba,${box(mid - 40, 50, 80, h - 90)},${box(mid, 200, Math.min(drawn.arm, mid), 20)}`, "-frames:v", "1", one]);
    for (const n of frames) fs.copyFileSync(one, path.join(out, `${String(n).padStart(5, "0")}.png`));
    fs.rmSync(one);
    return 0.6;
  },
}));
vi.mock("../src/agent", async () => ({
  ...(await vi.importActual<object>("../src/agent")),
  runAuthoringSession: async (opts: Session & { projectDir: string; input: { sent: number; push(t: string): void }; onTurnEnd(t: TurnEnd): Promise<void> }) => {
    sessions.push(opts);
    const push = opts.input.push.bind(opts.input);
    opts.input.push = (t) => (pushed.push(t), push(t));
    try {
      for (let before = -1; work.length && opts.input.sent !== before; ) {
        before = opts.input.sent;
        await work.shift()!(opts.projectDir);
        await opts.onTurnEnd({ ok: true, text: "Meet them.", costUsd: 1 });
      }
      return { ok: true, text: "", costUsd: 1, numTurns: 1 };
    } catch (err) {
      return { ok: false, text: "", costUsd: 1, numTurns: 1, error: (err as Error).message };
    }
  },
}));

import { ROOT, config } from "../src/config";
import { runJob } from "../src/pipeline";
import { claimNextJob, getJob, writeAnswer } from "../src/store";
import type { Job } from "../src/types";
import { designs, listWorlds, readWorld } from "../src/world";
import { createExpressions, createWorldBuild, draftPack } from "../src/worldbuild";
import { buildBrief } from "../src/prompt";
import { parseSpec } from "../src/create";
import { attachContext } from "../src/kits";
import { drawPack, expressionsOf, packDir, packPicture, packZip, placeCharacter, savedPack } from "../src/expressions";

const put = (dir: string, file: string, body: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), body);
};
/** Change the world, and look at everything in it. */
const design = (change: (w: any) => void, code: Record<string, string> = {}) => (dir: string) => {
  const file = path.join(dir, "world/world.json");
  const w = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { name: "The Bay", cast: {}, sets: {}, things: {}, gestures: {} };
  change(w);
  put(dir, "world/world.json", JSON.stringify(w));
  for (const [f, body] of Object.entries(code)) put(dir, f, body);
  for (const d of designs(readWorld(path.join(dir, "world")).world!)) put(dir, d.sheet, "png");
};
const bay = design((w) => {
  w.cast.pim = { kind: "person", voice: "af_sky", look: { head: 1.1 } };
  w.cast.otto = { kind: "person", look: {} };
  w.sets.bay = { marks: { centre: [0, 0], left: [-1.5, 0], right: [1.5, 0] }, places: {}, bounds: [-3, -1, 3, 1], back: -8 };
}, { "world/cast/pim.py": "def dress(p):\n    pass\n", "world/sets/bay.py": "def build(time):\n    pass\n" });

const settled = async (id: string): Promise<Job> => {
  const job = (await claimNextJob())!;
  expect(job.id).toBe(id);
  await runJob(job);
  return (await getJob(id))!;
};
const waits = (id: string) => vi.waitFor(async () => expect((await getJob(id))?.pending).toBeTruthy(), { timeout: 5000, interval: 10 }).then(async () => (await getJob(id))!.pending!);
const say = async (id: string, decision: "approve" | "revise", notes?: string) => {
  const ask = await waits(id);
  await writeAnswer(id, { id: ask.id, answeredAt: new Date().toISOString(), decision, ...(notes ? { notes } : {}) });
  return ask;
};

/** How long a run holds on for an answer before it parks. */
const patience = (ms: number) => Object.assign(config, { answerGraceMs: ms });

beforeEach(() => {
  patience(4000);
  work = [];
  sessions.length = pushed.length = 0;
  for (const d of ["data/worlds", "data/jobs", "projects"]) {
    fs.rmSync(path.join(ROOT, d), { recursive: true, force: true });
    fs.mkdirSync(path.join(ROOT, d), { recursive: true });
  }
});


// ── expressions (ADR-0033) ──────────────────────────────────────────────────

const size = (file: string) => execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,pix_fmt", "-of", "csv=p=0", file]).toString().trim();
const kim = design((w) => {
  w.name = "Kim";
  w.cast.kim = { kind: "person", about: "An engineer", look: {} };
}, { "world/cast/kim.py": "def dress(p):\n    pass\n" });
const idea = { hand: [0.2, 0.1, 0.5], elbow: [0.3, 0, 0.3], mood: "surprised", about: "I have an idea" };

it("draws a saved character's expressions without the AI, all cut to one frame", async () => {
  drawn.runs.length = 0;
  drawn.arm = 60;
  work = [bay];
  const job = await createWorldBuild({ prompt: "A bay with a pilot whale in it" });
  void waits(job.id).then(() => say(job.id, "approve"));
  const { savedWorld } = await settled(job.id);
  const id = savedWorld!.id;
  expect(savedPack(id, "pim")).toBeNull();
  expect(packZip(id, "pim")).toBeNull();
  const before = sessions.length;

  const pack = await createExpressions(id, "pim");
  await expect(createExpressions(id, "otto")).rejects.toThrow("already being changed");
  const done = await settled(pack.id);
  expect(done.error).toBeUndefined();
  expect(done).toMatchObject({ status: "succeeded", savedWorld: { id }, stages: [{ stage: "expressions", status: "done" }] });
  expect(done.costUsd ?? 0).toBe(0);
  expect(sessions.length).toBe(before);
  expect(fs.existsSync(path.join(ROOT, done.projectDir))).toBe(false);
  expect(drawn.runs).toMatchObject([{ scale: 100 }]);

  expect(savedPack(id, "pim")).toMatchObject({ old: false });
  expect(savedPack(id, "pim")!.list).toHaveLength(21);
  const [happy, sad] = ["happy", "sad"].map((n) => packPicture(id, "pim", "waist", n)!);
  // Middle to the end of the arm on both sides, and see-through.
  expect(size(happy!)).toMatch(/^124,\d+,rgba$/);
  expect(size(happy!)).toBe(size(sad!));
  expect(packPicture(id, "pim", "waist", "../../../meta")).toBeNull();
  expect(packPicture(id, "pim", "..", "happy")).toBeNull();
  expect(packDir(id, "../pim")).toBeNull();

  const zip = path.join(ROOT, "pack.zip");
  fs.writeFileSync(zip, packZip(id, "pim")!);
  const names = execFileSync("python3", ["-I", "-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print('\\n'.join(z.namelist()))", zip]).toString().trim().split("\n");
  expect(names).toHaveLength(42);
  expect(names).toContain("pim/full/thinking.png");

  // A change to them makes the pictures old, and asking again draws them again.
  const file = path.join(packDir(id, "pim")!, "../../world.json");
  const w = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify({ ...w, gestures: { idea } }));
  expect(savedPack(id, "pim")!.old).toBe(true);
  await settled((await createExpressions(id, "pim")).id);
  expect(savedPack(id, "pim")!.list.at(-1)).toEqual({ name: "idea", about: "I have an idea" });

  // In a video: looked up here, copied into the project, and told of in the brief.
  const body = { prompt: "Explain what a race condition is", workflow: "faceless-explainer", character: { worldId: id, name: "pim", list: ["made up"] } };
  const spec = await attachContext(parseSpec(body), body, getJob);
  expect(spec.character).toMatchObject({ worldId: id, name: "pim" });
  expect(spec.character!.list).toHaveLength(22);
  const dir = path.join(ROOT, "projects", "race");
  placeCharacter(dir, spec);
  expect(fs.existsSync(path.join(dir, "assets/character/pim/waist/idea.png"))).toBe(true);
  expect(buildBrief(spec)).toContain("- `idea`: I have an idea");
  expect(buildBrief(parseSpec(body))).not.toContain("## Character");
  const story = { ...body, workflow: "character-story" };
  expect((await attachContext(parseSpec(story), story, getJob)).character).toBeUndefined();
  await expect(attachContext(parseSpec(body), { ...body, character: { worldId: id, name: "otto" } }, getJob)).rejects.toThrow("no expressions yet");
  await expect(attachContext(parseSpec(body), { ...body, character: { worldId: "../x", name: "pim" } }, getJob)).rejects.toThrow("no longer exists");
}, 30_000);

it("says which expressions go out of the picture, and refuses a goat", async () => {
  drawn.arm = 5000;
  const dir = path.join(ROOT, "projects", "wide");
  bay(dir);
  const world = readWorld(path.join(dir, "world")).world!;
  const got = await drawPack(dir, world, "pim", path.join(dir, "out"), "draft", { signal: new AbortController().signal, only: ["happy"] });
  expect(got.problems).toEqual([expect.stringContaining('"happy" goes out of the picture')]);
  drawn.arm = 60;
  expect(expressionsOf({ ...world, cast: { g: { kind: "goat" } } }, "g")).toBeNull();
});

it("makes only a character: the look, then the expressions, then the pack", async () => {
  await expect(createWorldBuild({ prompt: "A friendly engineer", worldId: "village", characterOnly: true })).rejects.toThrow("Only a new character");
  sessions.length = pushed.length = drawn.runs.length = 0;
  const express = (gestures: object) => async (dir: string) => {
    const file = path.join(dir, "world/world.json");
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), gestures }));
    // A mark in the air for one of them, which changes the character's own code.
    fs.writeFileSync(path.join(dir, "world/cast/kim.py"), `def dress(p):\n    pass  # ${Object.keys(gestures).length}\n`);
    await drawPack(dir, readWorld(path.join(dir, "world")).world!, "kim", draftPack(dir, "kim"), "draft", { signal: new AbortController().signal });
  };
  work = [kim, express({ idea }), express({ idea, facepalm: { ...idea, mood: "tired" } })];
  const job = await createWorldBuild({ prompt: "A friendly engineer", characterOnly: true });
  expect(job.stages.map((s) => s.stage)).toEqual(["world", "expressions"]);
  const run = settled(job.id);
  const look = await say(job.id, "approve");
  // The studio they stand in is not theirs to approve.
  expect(look.storyboard!.frames.map((f) => f.clipId)).toEqual(["cast/kim"]);
  const next = await vi.waitFor(async () => {
    const p = (await getJob(job.id))!.pending;
    expect(p?.stage).toBe("expressions");
    return p!;
  }, { timeout: 15_000, interval: 20 });
  expect(next.storyboard!.frames).toHaveLength(22);
  expect((await getJob(job.id))!.stages).toEqual([{ stage: "world", status: "done" }, { stage: "expressions", status: "active" }]);
  await writeAnswer(job.id, { id: next.id, answeredAt: new Date().toISOString(), decision: "revise", notes: "add a facepalm" });
  const again = await vi.waitFor(async () => {
    const p = (await getJob(job.id))!.pending;
    expect(p && p.id !== next.id).toBe(true);
    return p!;
  }, { timeout: 15_000, interval: 20 });
  expect(pushed.join("\n")).toContain("add a facepalm");
  expect(again.storyboard!.frames.map((f) => f.label)).toContain("Facepalm");
  await writeAnswer(job.id, { id: again.id, answeredAt: new Date().toISOString(), decision: "approve" });
  const done = await run;
  expect(done).toMatchObject({ status: "succeeded", title: "Kim", stages: [{ status: "done" }, { status: "done" }] });
  expect(sessions[0]!.prompt).toContain("no place to design");
  const saved = listWorlds().find((w) => w.id === done.savedWorld!.id)!;
  expect(saved.sets).toEqual([]);
  // Drawn again after the marks were added.
  expect(saved.cast[0]!.picture).toBeTruthy();
  expect(savedPack(saved.id, "kim")!.list).toHaveLength(23);
  expect(drawn.runs.at(-1)!.scale).toBe(100);
}, 40_000);
