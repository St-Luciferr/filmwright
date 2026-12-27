import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

// The driver performs `check` and `render` itself. Both succeed here so the
// tests exercise the state machine rather than the CLI behind it.
vi.mock("../src/render", () => ({
  runCommand: async () => ({ code: 0 }),
  renderStamp: () => null,
  getRenderer: () => ({ name: "test", render: async () => ({ ok: true }) }),
}));
const check = vi.fn(async () => ({ ok: true, detail: "Check: 0 error(s), 0 warning(s)." }));
vi.mock("../src/check", () => ({ runCheck: () => check() }));
vi.mock("../src/judge", () => ({
  runJudge: async () => ({ ok: true, frames: [], costUsd: 0.25, detail: "Visual review: every frame passed." }),
  judgeNotes: () => null,
}));

type GateArgs = { stage: string; summary: string; artifact?: string };
const gate =
  vi.fn<(opts: GateArgs) => Promise<{ approved: boolean; notes?: string }>>();
const askLength = vi.fn();
vi.mock("../src/interact", async () => {
  const actual = await vi.importActual<typeof import("../src/interact")>("../src/interact");
  return {
    ...actual,
    runReviewGate: (opts: GateArgs) => gate(opts),
    askLength: (...a: unknown[]) => askLength(...a),
  };
});

import { createStageDriver } from "../src/pipeline";
import { InputStream } from "../src/agent";
import { castInstruction, placeCharacterKit } from "../src/character";
import { contractFor, revisionPlan, type StageContract } from "../src/workflow";
import type { Job, Stage } from "../src/types";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "filmwright-driver-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

let n = 0;
const write = (dir: string, file: string, body: string) => {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, body, "utf8");
};

/** A project satisfying every agent stage, with a timeline on target. */
function project(opts: { seconds?: number; frames?: boolean } = {}): string {
  const seconds = opts.seconds ?? 25;
  const dir = path.join(tmp, `p${n++}`);
  fs.mkdirSync(dir, { recursive: true });
  write(dir, "SCRIPT.md", "S".repeat(300));
  write(
    dir,
    "STORYBOARD.md",
    `## Frame 01 — A\n- src: compositions/frames/01-a.html\n- duration: ${seconds}s\n${"x".repeat(300)}`,
  );
  write(dir, "assets/voice/01.wav", "a");
  write(dir, "assets/bgm/track.wav", "a");
  if (opts.frames !== false) {
    write(dir, "compositions/frames/01-a.html", "<template></template>");
    write(
      dir,
      "index.html",
      `<div data-composition-id="01-a" data-composition-src="compositions/frames/01-a.html" data-start="0" data-duration="${seconds}"></div>` +
        `<audio id="v1" src="assets/voice/01.wav"></audio><audio id="bgm" src="assets/bgm/track.wav"></audio><div id="captions"></div>`,
    );
  }
  return dir;
}

const job = (over: Record<string, unknown> = {}): Job =>
  ({
    id: "job-1",
    slug: "s",
    spec: {
      prompt: "p",
      workflow: "product-launch-video",
      aspect: "9:16",
      seconds: 25,
      destination: "tiktok",
      language: "en",
      narration: true,
      captions: true,
      music: true,
    },
    ...over,
  }) as unknown as Job;

/** Collect what the driver sends the agent. */
function harness(
  projectDir: string,
  interactive = true,
  plan?: ReturnType<typeof revisionPlan>,
  theJob: Job = job(),
) {
  const sent: string[] = [];
  const input = { push: (t: string) => sent.push(t) } as unknown as InputStream;
  const entered: Stage[] = [];
  const doneStages: Stage[] = [];
  const extra: [Stage, number][] = [];
  const driver = createStageDriver({
    job: theJob,
    plan,
    projectDir,
    input,
    interactive,
    ctx: { signal: new AbortController().signal, abort: () => {}, parked: null },
    signal: new AbortController().signal,
    log: () => {},
    onStage: (s) => entered.push(s),
    onStageDone: (s) => doneStages.push(s),
    onExtraCost: (stage, usd) => extra.push([stage, usd]),
  });
  return { driver, sent, entered, doneStages, extra };
}

beforeEach(() => {
  gate.mockReset();
  askLength.mockReset();
  gate.mockResolvedValue({ approved: true });
  check.mockClear();
});

/** What closing the editor leaves behind: a ledger with one unreported session. */
function handEdited(dir: string) {
  write(
    dir,
    ".hyperframes/manual-edits.json",
    JSON.stringify({
      pins: { "el-01-a": { "data-duration": "24" } },
      removed: [],
      added: [],
      records: [
        { at: "2026-10-21T00:00:00Z", jobId: "job-1", files: ["index.html"], changes: ["`el-01-a` lasts 24s (was 25s)"] },
      ],
    }),
  );
  return dir;
}

const reported = (dir: string) =>
  JSON.parse(fs.readFileSync(path.join(dir, ".hyperframes/manual-edits.json"), "utf8")).records[0].reported;

describe("the stage driver", () => {
  it("opens on the first stage and asks for only that", async () => {
    const dir = path.join(tmp, `empty${n++}`);
    fs.mkdirSync(dir, { recursive: true });
    const { driver, sent } = harness(dir);
    const start = await driver.begin();
    expect(start.complete).toBe(false);
    expect(start.opening).toMatch(/Write `SCRIPT.md`/);
    expect(start.opening).not.toMatch(/STORYBOARD/);
    expect(sent).toHaveLength(0); // opening is folded into the prompt, not pushed
  });

  it("refuses to advance while the stage's artifact is invalid", async () => {
    const dir = path.join(tmp, `empty${n++}`);
    fs.mkdirSync(dir, { recursive: true });
    const { driver, sent, doneStages } = harness(dir);
    await driver.begin();

    // The agent claims to be finished without writing anything.
    await driver.onTurnEnd({ ok: true, text: "Done!" });
    expect(doneStages).not.toContain("script");
    expect(sent.at(-1)).toMatch(/not finished yet/);
    expect(sent.at(-1)).toMatch(/SCRIPT\.md` does not exist/);
    expect(gate).not.toHaveBeenCalled();
  });

  it("gives up on a stage that cannot satisfy its contract", async () => {
    const dir = path.join(tmp, `empty${n++}`);
    fs.mkdirSync(dir, { recursive: true });
    const { driver } = harness(dir);
    await driver.begin();
    for (let i = 0; i < 4; i++) await driver.onTurnEnd({ ok: true, text: "done" });
    await expect(driver.onTurnEnd({ ok: true, text: "done" })).rejects.toThrow(
      /Stage "script" did not pass/,
    );
  });

  it("opens the gate with the agent's own summary, then moves on", async () => {
    const dir = path.join(tmp, `fresh${n++}`);
    fs.mkdirSync(dir, { recursive: true });
    const { driver, sent } = harness(dir);
    await driver.begin();

    // The agent writes the script and reports back.
    write(dir, "SCRIPT.md", "S".repeat(300));
    await driver.onTurnEnd({ ok: true, text: "Here is what the script says." });

    expect(gate).toHaveBeenCalledOnce();
    expect(gate.mock.calls[0]![0]).toMatchObject({
      stage: "script",
      summary: "Here is what the script says.",
      artifact: "SCRIPT.md",
    });
    expect(sent.at(-1)).toMatch(/Now write `STORYBOARD.md`/);
  });

  it("holds the stage when the person asks for changes", async () => {
    const dir = path.join(tmp, `fresh${n++}`);
    fs.mkdirSync(dir, { recursive: true });
    const { driver, sent, doneStages } = harness(dir);
    await driver.begin();
    gate.mockResolvedValue({ approved: false, notes: "Make it punchier." });

    write(dir, "SCRIPT.md", "S".repeat(300));
    await driver.onTurnEnd({ ok: true, text: "summary" });
    expect(doneStages).not.toContain("script");
    expect(sent.at(-1)).toMatch(/asked for changes/);
    expect(sent.at(-1)).toMatch(/Make it punchier/);
    expect(sent.at(-1)).not.toMatch(/STORYBOARD/);
  });

  it("skips stages already satisfied on disk, but never the render gate", async () => {
    const { driver, doneStages, extra } = harness(project());
    const start = await driver.begin();
    // The visual judge's spend is reported against the stage that ran it.
    expect(extra).toEqual([["check", 0.25]]);

    // Nothing left for the agent: the plan completes without a session.
    expect(start.complete).toBe(true);
    expect(driver.done).toBe(true);
    expect(doneStages).toEqual(["script", "storyboard", "media", "frames", "check", "render"]);
    // The pre-render gate still opened, which is the hole this replaces.
    expect(gate).toHaveBeenCalledOnce();
    expect(gate.mock.calls[0]![0]).toMatchObject({ stage: "pre-render" });
  });

  it("does not open gates on an unattended job", async () => {
    const { driver } = harness(project(), false);
    const start = await driver.begin();
    expect(start.complete).toBe(true);
    expect(gate).not.toHaveBeenCalled();
  });

  it("asks about a 3D story's characters and places only when there are new ones", async () => {
    const dir = project();
    gate.mockResolvedValue({ approved: true });
    const plan = (): StageContract[] => [{ stage: "storyboard", world: true, applies: () => true, always: true, instruct: () => "Design it.", validate: () => null, gateAfter: true }];
    const turn = async () => {
      const { driver } = harness(dir, true, plan());
      await driver.begin();
      await driver.onTurnEnd({ ok: true, text: "Nothing is missing." });
    };
    await turn();
    expect(gate).not.toHaveBeenCalled();
    fs.mkdirSync(path.join(dir, "world/sets"), { recursive: true });
    fs.writeFileSync(path.join(dir, "world/sets/bay.py"), "def build(time):\n    pass\n");
    fs.writeFileSync(path.join(dir, "world/world.json"), JSON.stringify({ name: "Bay", cast: { pim: { kind: "person" } }, sets: { bay: { marks: { centre: [0, 0], left: [-1, 0], right: [1, 0] }, places: {}, bounds: [-2, -1, 2, 1], back: -8 } } }));
    await turn();
    expect(gate).toHaveBeenCalledWith(expect.objectContaining({ stage: "world", artifact: undefined }));
  });

  it("brings the work up to date before asking about it, and not at all when it cannot", async () => {
    const dir = project();
    const ready = { ok: false, detail: "Shot 2 is broken" };
    const prepare = vi.fn(async () => ready);
    const run = vi.fn(async () => ({ ok: true, detail: "" }));
    gate.mockResolvedValue({ approved: true });
    const { driver, sent } = harness(dir, true, [{ stage: "render", applies: () => true, gateBefore: true, validate: () => null, prepare, run }]);
    expect((await driver.begin()).opening).toContain("Shot 2 is broken");
    expect(gate).not.toHaveBeenCalled();
    ready.ok = true;
    await driver.onTurnEnd({ ok: true, text: "Fixed." });
    expect(sent).toEqual([]);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("blocks the render behind the gate", async () => {
    const { driver } = harness(project());
    gate.mockResolvedValue({ approved: false, notes: "The third frame is wrong." });
    const start = await driver.begin();

    expect(driver.done).toBe(false);
    expect(start.complete).toBe(false);
    expect(start.opening).toMatch(/The third frame is wrong/);
  });

  it("re-runs an engine stage after a fix rather than validating past it", async () => {
    // A timeline far off the brief fails `check`; the agent then fixes it.
    const dir = project({ seconds: 60 });
    const { driver, doneStages } = harness(dir);
    const start = await driver.begin();
    expect(start.opening).toMatch(/runs 60.0s against a 25s brief/);
    expect(doneStages).not.toContain("check");

    // The agent retimes the frames and replies.
    write(
      dir,
      "index.html",
      '<div data-composition-id="01-a" data-composition-src="compositions/frames/01-a.html" data-start="0" data-duration="25"></div><audio id="v1" src="assets/voice/01.wav"></audio><audio id="bgm" src="assets/bgm/track.wav"></audio><div id="captions"></div>',
    );
    await driver.onTurnEnd({ ok: true, text: "Retimed to 25s." });
    expect(doneStages).toContain("check");
    expect(doneStages).toContain("render");
    expect(driver.done).toBe(true);
  });

  it("checks hand edits made at the render gate before rendering them", async () => {
    const dir = handEdited(project());
    const { driver } = harness(dir);
    const start = await driver.begin();
    expect(start.complete).toBe(true);
    // Once as the check stage, once more on the files the person changed.
    expect(check).toHaveBeenCalledTimes(2);
    expect(reported(dir)).toBe(true);
  });

  it("hands broken hand edits to the agent instead of rendering them", async () => {
    const dir = handEdited(project());
    const { driver } = harness(dir);
    check
      .mockResolvedValueOnce({ ok: true, detail: "ok" })
      .mockResolvedValueOnce({ ok: false, detail: "index.html: overlapping clips on track 1" });
    const start = await driver.begin();
    expect(driver.done).toBe(false);
    expect(start.opening).toMatch(/does not pass on their edits/);
    expect(start.opening).toMatch(/`el-01-a` lasts 24s/);
    expect(start.opening).toMatch(/overlapping clips/);
    expect(start.opening).toMatch(/keeping their edits/);
  });

  it("tells the agent about hand edits along with the changes asked for", async () => {
    const dir = handEdited(project());
    const { driver } = harness(dir);
    gate.mockResolvedValue({ approved: false, notes: "Brighter end card." });
    const start = await driver.begin();
    expect(start.opening).toMatch(/Brighter end card/);
    expect(start.opening).toMatch(/edited the project by hand/);
    expect(start.opening).toMatch(/Keep these edits/);
    expect(check).toHaveBeenCalledTimes(1);
    expect(reported(dir)).toBe(true);
  });

  it("walks a revision through change, check and render, with no gate or brief length", async () => {
    // 60 s against a 25 s brief: fine here, the client may have asked for it.
    const { driver, sent, doneStages, extra } = harness(project({ seconds: 60 }), true, revisionPlan());
    const start = await driver.begin();
    // The project is complete on disk, and the changes are asked for anyway.
    expect(start.complete).toBe(false);
    expect(start.opening).toMatch(/Make the changes now/);
    expect(doneStages).toEqual([]);

    await driver.onTurnEnd({ ok: true, text: "Logo is bigger." });
    expect(doneStages).toEqual(["frames", "check", "render"]);
    expect(driver.done).toBe(true);
    expect(sent).toHaveLength(0);
    expect(gate).not.toHaveBeenCalled();
    expect(extra).toEqual([]); // no visual judge on a revision
  });

  it("drops the media stage when the brief wants none", () => {
    // Guards the plan the driver walks, not the driver itself.
    expect(contractFor("media")!.applies(job({
      spec: { ...job().spec, narration: false, music: false },
    }))).toBe(false);
  });

  // Four runs on one project failed on "30.5s against a 9s brief" while the
  // person answered "keep the full episode" every time.
  describe("a cut that does not fit the brief's length", () => {
    const nine = () => job({ spec: { ...job().spec, seconds: 9 } });

    it("asks the person after one try, and keeping it lets the run finish", async () => {
      const theJob = nine();
      askLength.mockImplementation(async () => {
        theJob.spec.seconds = 31;
        return { seconds: 31, words: "Keep 30.5s" };
      });
      const { driver, sent } = harness(project({ seconds: 30.5 }), true, undefined, theJob);
      const start = await driver.begin();
      expect(start.opening).toMatch(/30\.5s against a 9s brief/);
      expect(askLength).not.toHaveBeenCalled();

      await driver.onTurnEnd({ ok: true, text: "I left it at 30.5s." });
      expect(askLength).toHaveBeenCalledOnce();
      expect(askLength.mock.calls[0]![2]).toMatchObject({ actual: 30.5, target: 9 });
      expect(sent).toHaveLength(0);
      expect(driver.done).toBe(true);
    });

    it("passes on their words when they want the brief's length, and does not ask again", async () => {
      askLength.mockResolvedValue({ seconds: null, words: "Fit 9s" });
      const { driver, sent } = harness(project({ seconds: 30.5 }), true, undefined, nine());
      await driver.begin();
      await driver.onTurnEnd({ ok: true, text: "" });
      expect(sent.at(-1)).toMatch(/said: Fit 9s/);
      await driver.onTurnEnd({ ok: true, text: "" });
      expect(askLength).toHaveBeenCalledOnce();
      expect(driver.done).toBe(false);
    });

    it("has nobody to ask on an unattended run", async () => {
      const { driver } = harness(project({ seconds: 30.5 }), false, undefined, nine());
      await driver.begin();
      for (let i = 0; i < 3; i++) await driver.onTurnEnd({ ok: true, text: "" });
      await expect(driver.onTurnEnd({ ok: true, text: "" })).rejects.toThrow(/did not pass after 4 attempts/);
      expect(askLength).not.toHaveBeenCalled();
    });
  });
});

describe("the look check", () => {
  /** Storyboard and media done, `built` of six frames made and placed. */
  const started = (built: number) => {
    const dir = project({ frames: false });
    const ids = [1, 2, 3, 4, 5, 6].map((i) => `0${i}-f`);
    write(dir, "STORYBOARD.md", ids.map((id) => `## Frame ${id}\n- src: compositions/frames/${id}.html\n- duration: 4s\n${"x".repeat(60)}`).join("\n\n"));
    build(dir, ids.slice(0, built));
    return { dir, ids };
  };
  const build = (dir: string, ids: string[]) => {
    for (const id of ids) write(dir, `compositions/frames/${id}.html`, "<template></template>");
    write(dir, "index.html", ids.map((id, i) =>
      `<div data-composition-id="${id}" data-composition-src="compositions/frames/${id}.html" data-start="${i * 4}" data-duration="4"></div>`).join("") +
      `<audio id="v1" src="assets/voice/01.wav"></audio><audio id="bgm" src="assets/bgm/track.wav"></audio><div id="captions"></div>`);
  };
  const asked = (over: Record<string, unknown> = {}) => job({ interactive: true, ...over });
  const look = (id: string, decision: string, notes?: string) => ({
    interaction: { id, kind: "checkpoint", stage: "look", askedAt: "" },
    answer: { id, answeredAt: "", decision, notes },
  });

  it("shows two frames, applies the notes, then builds only the rest to match", async () => {
    const { dir, ids } = started(0);
    const { driver, sent } = harness(dir, true, undefined, asked());
    const { opening } = await driver.begin();
    expect(opening).toContain("2 frames only");
    expect(opening).toContain("Choose from:");

    build(dir, ids.slice(0, 2));
    gate.mockResolvedValueOnce({ approved: false, notes: "Draw real characters." });
    await driver.onTurnEnd({ ok: true, text: "Flat shapes on navy." });
    expect(gate.mock.calls[0]![0]).toMatchObject({ stage: "look", summary: expect.stringContaining("Flat shapes on navy.") });
    expect(sent.at(-1)).toContain("Draw real characters.");
    expect(sent.at(-1)).toContain("frame.md");

    await driver.onTurnEnd({ ok: true, text: "Characters added." });
    expect(gate).toHaveBeenCalledTimes(2);
    expect(sent.at(-1)).toContain("the remaining 4");
    expect(sent.at(-1)).toContain("Approved look: compositions/frames/01-f.html");
    expect(sent.at(-1)).not.toContain("- `01-f` →");
    expect(sent.at(-1)).toContain("- `03-f` →");
  });

  it("still asks when more frames were built than it wanted", async () => {
    const { dir, ids } = started(0);
    const { driver } = harness(dir, true, undefined, asked());
    await driver.begin();
    build(dir, ids.slice(0, 3));
    await driver.onTurnEnd({ ok: true, text: "Three." });
    expect(gate).toHaveBeenCalledOnce();
  });

  it("acts on an answer given while the run was parked, once", async () => {
    const yes = started(2);
    const approved = await harness(yes.dir, true, undefined, asked({ answered: [look("a", "approve")] })).driver.begin();
    expect(gate).not.toHaveBeenCalled();
    expect(approved.opening).toContain("the remaining 4");

    const no = started(2);
    const parked = asked({ answered: [look("b", "revise", "Warmer colours.")] });
    const run = harness(no.dir, true, undefined, parked).driver;
    expect((await run.begin()).opening).toContain("Warmer colours.");
    await run.onTurnEnd({ ok: true, text: "Warmer." });
    expect(gate).toHaveBeenCalledOnce();
  });

  it("keeps the frames, and asks nothing more, once the run is switched to automatic", async () => {
    const { dir, ids } = started(0);
    const run = asked();
    const { driver, sent } = harness(dir, true, undefined, run);
    await driver.begin();
    build(dir, ids.slice(0, 2));
    run.interactive = false;
    await driver.onTurnEnd({ ok: true, text: "Two." });
    expect(sent.at(-1)).toContain("the remaining 4");
    build(dir, ids);
    await driver.onTurnEnd({ ok: true, text: "All." });
    expect(driver.done).toBe(true);
    expect(gate).not.toHaveBeenCalled();
  });

  it("leaves out a look check the run had not come to when it was switched", async () => {
    const { dir } = started(0);
    fs.rmSync(path.join(dir, "assets/bgm"), { recursive: true });
    const run = asked();
    const { driver, sent } = harness(dir, true, undefined, run);
    await driver.begin();
    write(dir, "assets/bgm/track.wav", "a");
    run.interactive = false;
    await driver.onTurnEnd({ ok: true, text: "Music." });
    expect(sent.at(-1)).toContain("all 6 of them");
  });

  it("asks again when the run stopped without an answer", async () => {
    const { dir } = started(2);
    await harness(dir, true, undefined, asked()).driver.begin();
    expect(gate.mock.calls[0]![0]).toMatchObject({ stage: "look" });
  });

  it("stays out of unattended runs, short videos, the person's footage, and work past it", async () => {
    const open = async (dir: string, j: Job, interactive = true) => (await harness(dir, interactive, undefined, j).driver.begin()).opening;
    expect(await open(started(0).dir, job({ interactive: false }), false)).toContain("all 6 of them");
    expect(await open(started(3).dir, asked())).toContain("all 6 of them");
    expect(await open(project({ frames: false }), asked())).toContain("all 1 of them");
    const footage = asked();
    footage.spec = { ...footage.spec, workflow: "talking-head" };
    expect(await open(started(0).dir, footage)).toContain("all 6 of them");
    expect(gate).not.toHaveBeenCalled();
  });

  it("shows the character first in a character story, and keeps the sheet out of the video", async () => {
    const { dir, ids } = started(0);
    const story = asked();
    story.spec = { ...story.spec, workflow: "character-story" };
    placeCharacterKit(dir, story.spec);
    const { driver, sent } = harness(dir, true, undefined, story);
    const { opening } = await driver.begin();
    expect(opening).toContain("assets/rig/PUPPET.md");
    expect(opening).toContain("compositions/character-sheet.html");

    build(dir, ids.slice(0, 2));
    await driver.onTurnEnd({ ok: true, text: "Done." });
    expect(gate).not.toHaveBeenCalled();
    expect(sent.at(-1)).toContain("cast.js");

    write(dir, "assets/rig/cast.js", "window.Cast = {}");
    write(dir, "compositions/character-sheet.html", "<template></template>");
    const index = path.join(dir, "index.html");
    const without = fs.readFileSync(index, "utf8");
    fs.writeFileSync(index, `<div data-composition-id="character-sheet" data-composition-src="compositions/character-sheet.html" data-start="0" data-duration="2"></div>${without}`);
    await driver.onTurnEnd({ ok: true, text: "Done." });
    expect(gate.mock.calls[0]![0]).toMatchObject({ summary: expect.stringContaining("Your character, and two frames") });
    expect(sent.at(-1)).toContain("They are drawn");
    expect(contractFor("frames")!.validate({ job: story, projectDir: dir } as never)).toMatch(/Only 2 of the 6/);
    build(dir, ids);
    fs.appendFileSync(index, '<div data-composition-id="character-sheet" data-composition-src="compositions/character-sheet.html"></div>');
    expect(contractFor("frames")!.validate({ job: story, projectDir: dir } as never)).toMatch(/off the timeline/);
  });

  it("gives other kinds of video, and films with a rig of their own, no kit", () => {
    const { dir } = started(0);
    placeCharacterKit(dir, asked().spec);
    expect(fs.existsSync(path.join(dir, "assets/rig"))).toBe(false);
    write(dir, "assets/rig/own.js", "x");
    placeCharacterKit(dir, { workflow: "character-story" });
    expect(fs.readdirSync(path.join(dir, "assets/rig"))).toEqual(["own.js"]);
    expect(castInstruction(dir, { workflow: "character-story" })).toBe("");
  });
});
