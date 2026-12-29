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
/** Log lines still being written, which a run does not wait for. */
const writes = vi.hoisted(() => new Set<Promise<void>>());
vi.mock("../src/store", async () => {
  const real = await vi.importActual<typeof import("../src/store")>("../src/store");
  const appendEvent: typeof real.appendEvent = (...args) => {
    const write = real.appendEvent(...args).finally(() => writes.delete(write));
    writes.add(write);
    return write;
  };
  return { ...real, appendEvent };
});
vi.mock("../src/preflight", () => ({ missingTools: () => null }));
vi.mock("../src/blender", async () => ({ ...(await vi.importActual<object>("../src/blender")), blenderInstalled: () => true }));
vi.mock("../src/editor", async () => ({ ...(await vi.importActual<object>("../src/editor")), closeEditorForRun: async () => {} }));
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
import { retryJob } from "../src/retry";
import { claimNextJob, getJob, listJobs, requeueAnswered, writeAnswer } from "../src/store";
import type { Job } from "../src/types";
import { designs, dropPlanned, listWorlds, placeWorld, plannedIn, readWorld, saveWorld } from "../src/world";
import { createWorldBuild } from "../src/worldbuild";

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
const mine = () => listWorlds().filter((w) => !w.ready);

/** How long a run holds on for an answer before it parks. */
const patience = (ms: number) => Object.assign(config, { answerGraceMs: ms });

beforeEach(async () => {
  await Promise.all(writes);
  patience(4000);
  work = [];
  sessions.length = pushed.length = 0;
  for (const d of ["data/worlds", "data/jobs", "projects"]) {
    fs.rmSync(path.join(ROOT, d), { recursive: true, force: true });
    fs.mkdirSync(path.join(ROOT, d), { recursive: true });
  }
});

async function build(body: object, ...turns: typeof work): Promise<Job> {
  work = turns;
  const job = await createWorldBuild(body);
  const [after] = await Promise.all([settled(job.id), say(job.id, "approve")]);
  return after;
}

it("makes a world with the world model, asks, makes the changes asked for, and saves it without a video", async () => {
  work = [bay, design((w) => void (w.cast.pim.look.head = 1.2))];
  const job = await createWorldBuild({ prompt: "A bay with a fox and an otter" });
  expect(job).toMatchObject({ kind: "world", interactive: true, stages: [{ stage: "world", status: "pending" }] });
  const run = settled(job.id);
  const first = await say(job.id, "revise", "a bigger head");
  expect(first).toMatchObject({ stage: "world", summary: "Meet them." });
  expect(first.storyboard?.frames.map((f) => f.clipId)).toEqual(["cast/pim", "cast/otto", "sets/bay"]);
  expect(mine()).toEqual([]);
  await vi.waitFor(async () => expect((await getJob(job.id))?.pending?.id).not.toBe(first.id), { timeout: 5000, interval: 10 });
  await say(job.id, "approve");
  const after = await run;

  expect(after).toMatchObject({ status: "succeeded", title: "The Bay", savedWorld: { name: "The Bay" }, stages: [{ stage: "world", status: "done" }] });
  expect(after.videoPath).toBeUndefined();
  expect(sessions[0]!.use).toMatchObject({ model: "test-world-model", skills: [] });
  expect(sessions[0]!.prompt).toContain("A bay with a fox and an otter");
  expect(sessions[0]!.prompt).not.toMatch(/SCRIPT\.md|hyperframes/i);
  expect(pushed.join()).toContain("a bigger head");
  const [saved] = mine();
  expect(saved).toMatchObject({ id: after.savedWorld!.id, episodes: 0 });
  expect(saved!.cast.every((c) => c.picture)).toBe(true);
  expect(fs.existsSync(path.join(ROOT, after.projectDir, "hyperframes.json"))).toBe(false);
});

it("changes what was asked for in a saved world, whoever made it, and leaves the rest", async () => {
  const { savedWorld } = await build({ prompt: "A bay with a fox and an otter" }, bay);
  const home = path.join(ROOT, "data/worlds", savedWorld!.id);
  const before = fs.readFileSync(path.join(home, "world.json"), "utf8");
  const after = await build({ prompt: "Pim needs a red scarf and a deep voice; drop Otto", worldId: savedWorld!.id },
    design((w) => { w.cast.pim.voice = "am_adam"; delete w.cast.otto; }, { "world/cast/pim.py": "def dress(p):\n    p.hide('ears')\n" }));
  expect(after).toMatchObject({ status: "succeeded", title: "The Bay: changes", savedWorld });
  expect(sessions[1]!.prompt).toContain("You are changing **The Bay**");
  expect(mine()).toHaveLength(1);
  expect(mine()[0]!.cast.map((c) => [c.name, Boolean(c.picture)])).toEqual([["pim", true]]);
  expect(fs.readFileSync(path.join(home, "cast/pim.py"), "utf8")).toContain("hide");
  const now = JSON.parse(fs.readFileSync(path.join(home, "world.json"), "utf8"));
  expect(now.cast.pim.voice).toBe("am_adam");
  expect(now.sets).toEqual(JSON.parse(before).sets);
  // The build that made her first does not put the old ones back.
  saveWorld(path.join(ROOT, (await listJobs()).at(-1)!.projectDir));
  expect(fs.readFileSync(path.join(home, "cast/pim.py"), "utf8")).toContain("hide");
});

it("keeps the credit of a model a character was measured from, until that character goes", async () => {
  const otter = { name: "Otter", author: "Ann", licence: "CC0", url: "https://sketchfab.com/3d-models/a" };
  const { savedWorld } = await build({ prompt: "A bay with a fox and an otter" }, (dir) => (bay(dir), put(dir, "world/studied.json", JSON.stringify({ "cast/otto": [otter], "cast/nobody": [otter] }))));
  expect(mine()[0]!.studied).toEqual([otter]);
  await build({ prompt: "Give Pim a deep voice", worldId: savedWorld!.id }, design((w) => void (w.cast.pim.voice = "am_adam")));
  expect(mine()[0]!.studied).toEqual([otter]);
  await build({ prompt: "Drop Otto", worldId: savedWorld!.id }, design((w) => void delete w.cast.otto));
  expect(mine()[0]!.studied).toEqual([]);
});

it("does not accept a changed world with nothing changed", async () => {
  const { savedWorld } = await build({ prompt: "A bay with a fox and an otter" }, bay);
  pushed.length = 0;
  await build({ prompt: "Give Pim a deep voice", worldId: savedWorld!.id }, () => {}, design((w) => void (w.cast.pim.voice = "am_adam")));
  expect(pushed.join()).toMatch(/Nothing in `world\/` is different/);
});

it("saves changes to the ready-made world as a new one, with its pictures", async () => {
  const after = await build({ prompt: "A postman for the village", worldId: "village" }, design((w) => void (w.cast.postman = { kind: "person", look: {} })));
  expect(after.savedWorld!.name).toBe("Hill village 2");
  const [saved] = mine();
  expect(saved!.cast.map((c) => c.name)).toContain("postman");
  expect([...saved!.cast, ...saved!.sets].filter((d) => !d.picture)).toEqual([]);
});

it.each([["revise", 1], ["approve", 0]] as const)("goes on after an answer that came too late to wait for: %s", async (decision, more) => {
  work = [bay, design((w) => void (w.cast.pim.look.head = 1.2))];
  const job = await createWorldBuild({ prompt: "A bay with a fox and an otter" });
  patience(50);
  expect((await settled(job.id)).status).toBe("awaiting-input");
  patience(4000);
  await say(job.id, decision, decision === "revise" ? "a bigger head" : undefined);
  await requeueAnswered(job.id);
  const [after] = await Promise.all([settled(job.id), more ? say(job.id, "approve") : null]);
  expect(after.status).toBe("succeeded");
  expect(sessions).toHaveLength(1 + more);
  if (more) expect(sessions[1]!.prompt).toMatch(/go on from there[\s\S]*asked for changes:\n\na bigger head/);
  expect(mine()).toHaveLength(1);
});

it("continues one that failed as a world, and asks again before saving", async () => {
  work = [() => { throw new Error("agent session ended"); }];
  const job = await createWorldBuild({ prompt: "A bay with a fox and an otter" });
  const failed = await settled(job.id);
  expect(failed).toMatchObject({ status: "failed", failure: { resumable: true, stage: "world" } });
  bay(path.join(ROOT, failed.projectDir));
  const next = await retryJob(failed, "resume");
  expect(next).toMatchObject({ kind: "world", stages: [{ stage: "world" }] });
  const [after] = await Promise.all([settled(next.id), say(next.id, "approve")]);
  expect(after.status).toBe("succeeded");
  expect(sessions).toHaveLength(1);
});

it("refuses what it cannot work with", async () => {
  await expect(createWorldBuild({})).rejects.toThrow("A prompt is required.");
  await expect(createWorldBuild({ prompt: "x", add: "thing" })).rejects.toThrow("a character or a place");
  await expect(createWorldBuild({ prompt: "x", add: "place", characterOnly: true })).rejects.toThrow("Choose one");
  await expect(createWorldBuild({ prompt: "x", worldId: "00000000-0000-0000-0000-000000000000" })).rejects.toThrow("no longer exists");
  await createWorldBuild({ prompt: "A postman", worldId: "village" });
  await expect(createWorldBuild({ prompt: "A baker", worldId: "village" })).rejects.toThrow("already being changed");
});

const pim = { "world/cast/pim.py": "def dress(p):\n    pass\n" };
const quay = { marks: { centre: [0, 0], left: [-1.5, 0], right: [1.5, 0] }, places: {}, bounds: [-3, -1, 3, 1], back: -8 };
const quayCode = { "world/sets/quay.py": "def build(time):\n    pass\n" };
const later = [{ kind: "cast", name: "otto", about: "A large, slow otter who mends nets." }, { kind: "sets", name: "quay", about: "A foggy quay." }];
const startPim = design((w) => { w.name = "The Bay"; w.cast.pim = { kind: "person", look: {} }; w.planned = later; }, pim);

it("makes one character at a time, and keeps the others for later", async () => {
  // Everybody at once is not what was asked for, and neither is nobody.
  const both = design((w) => { w.name = "The Bay"; w.cast.pim = { kind: "person", look: {} }; w.cast.otto = { kind: "person", look: {} }; }, pim);
  const first = await build({ prompt: "Pim the fox, Otto the otter, and their quay. Start with Pim", add: "character" }, design((w) => void (w.name = "The Bay")), both, design((w) => { delete w.cast.otto; w.planned = later; }));
  expect(first).toMatchObject({ status: "succeeded", title: "The Bay: Pim", savedWorld: { name: "The Bay" } });
  expect(sessions[0]!.prompt).toContain("**one character** for a new world");
  expect(pushed.join()).toMatch(/no new character[\s\S]*2 new designs: cast\/pim, cast\/otto/);
  const id = first.savedWorld!.id;
  // The plain studio is not a place of theirs.
  expect(mine()[0]).toMatchObject({ sets: [], planned: later });

  const next = await build({ prompt: "Otto: a large, slow otter", worldId: id, add: "character" }, design((w) => void (w.cast.otto = { kind: "person", look: { size: 1.1 } })));
  expect(next).toMatchObject({ status: "succeeded", title: "The Bay: Otto", savedWorld: { id } });
  expect(sessions[1]!.prompt).toMatch(/one character\*\* for \*\*The Bay\*\*[\s\S]*`cast\/pim`/);
  expect(mine()[0]!.cast.map((c) => c.name)).toEqual(["pim", "otto"]);
  expect(plannedIn(id)).toEqual([later[1]]);

  const place = await build({ prompt: "Quay: foggy", worldId: id, add: "place" }, design((w) => void (w.sets.quay = quay), quayCode));
  expect(place.title).toBe("The Bay: Quay");
  expect(mine()[0]!.sets.map((s) => s.name)).toEqual(["quay"]);
  expect(plannedIn(id)).toEqual([]);
  expect(mine()).toHaveLength(1);
});

it("does not lose somebody while it adds another", async () => {
  const { savedWorld } = await build({ prompt: "Pim the fox", add: "character" }, startPim);
  pushed.length = 0;
  await build({ prompt: "Otto the otter", worldId: savedWorld!.id, add: "character" },
    design((w) => { delete w.cast.pim; w.cast.otto = { kind: "person", look: {} }; }), design((w) => void (w.cast.pim = { kind: "person", look: {} })));
  expect(pushed.join()).toMatch(/cast\/pim was in this world before/);
  expect(mine()[0]!.cast.map((c) => c.name).sort()).toEqual(["otto", "pim"]);
});

it("can start with a place, where nobody lives yet", async () => {
  const after = await build({ prompt: "A foggy quay", add: "place" }, design((w) => { w.name = "The Bay"; w.sets.quay = quay; }, quayCode));
  expect(after).toMatchObject({ status: "succeeded", title: "The Bay: Quay" });
  expect(mine()[0]).toMatchObject({ cast: [], sets: [{ name: "quay" }] });
  // A story can be set there: it makes its own people.
  const dir = path.join(ROOT, "projects/story");
  placeWorld(dir, { world: after.savedWorld });
  expect(readWorld(path.join(dir, "world")).problems).toEqual([]);
});

it("takes something off the list of what is still to make", async () => {
  const { savedWorld } = await build({ prompt: "Pim the fox", add: "character" }, startPim);
  expect([dropPlanned(savedWorld!.id, "cast/otto"), dropPlanned(savedWorld!.id, "cast/otto"), dropPlanned("village", "cast/otto")]).toEqual([true, false, false]);
  expect(plannedIn(savedWorld!.id)).toEqual([later[1]]);
  expect(plannedIn("nowhere")).toBeNull();
});

it("says what is wrong with that list", () => {
  const dir = path.join(ROOT, "projects/list");
  put(dir, "world/sets/quay.py", quayCode["world/sets/quay.py"]);
  const wrong = (planned: unknown) => (put(dir, "world/world.json", JSON.stringify({ name: "The Bay", cast: {}, sets: { quay }, planned })), readWorld(path.join(dir, "world")).problems.join());
  expect(wrong(later)).toBe("");
  expect(wrong("otto")).toMatch(/`planned` is a list/);
  expect(wrong([{ kind: "things", name: "cup", about: "x" }])).toMatch(/`planned` is a list/);
  expect(wrong([{ kind: "cast", name: "Otto B", about: "x" }])).toMatch(/short name/);
  expect(wrong([{ kind: "cast", name: "otto", about: "x".repeat(2001) }])).toMatch(/2000/);
});
