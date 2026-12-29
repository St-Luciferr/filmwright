import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/config", () => import("./helpers/tmp-config"));
vi.mock("../src/preflight", () => ({ missingTools: () => null }));
vi.mock("../src/blender", async () => ({ ...(await vi.importActual<object>("../src/blender")), blenderInstalled: () => true }));
import { DATA_DIR, PROJECTS_DIR } from "../src/config";
import { compileEpisode } from "../src/episode";
import { attachContext } from "../src/kits";
import { parseSpec } from "../src/create";
import { placeStory, readStory } from "../src/story3d";
import type { VideoSpec } from "../src/types";
import { readWorld } from "../src/world";
import { buildWorldPrompt, createWorldBuild, scaffoldWorld } from "../src/worldbuild";

const put = (dir: string, file: string, body: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), body);
};
const AOI = { kind: "person", look: { age: "teen", style: "long", gaze: "gentle", top: "jacket", bottom: "skirt" } };
const HARBOUR = {
  name: "Harbour High", style: "anime" as string | undefined, things: {}, gestures: {}, cast: { aoi: AOI } as Record<string, unknown>,
  sets: { roof: { marks: { centre: [0, 0], left: [-1.5, 0], right: [1.5, 0] }, places: {}, bounds: [-3, -1, 3, 1], back: -8 } },
};
const world = (change: (w: typeof HARBOUR) => void = () => {}, dir = path.join(PROJECTS_DIR, "w")) => {
  fs.rmSync(dir, { recursive: true, force: true });
  const w = structuredClone(HARBOUR);
  change(w);
  put(dir, "world/world.json", JSON.stringify(w));
  put(dir, "world/sets/roof.py", "def build(time):\n    pass\n");
  return readWorld(path.join(dir, "world"));
};
const shot = (over: object = {}) => ({ id: "shot-01", title: "Roof", scene: "Aoi waits.", set: "roof", seconds: 4, stage: { aoi: { at: "centre" } }, ...over });
const compile = (over: object = {}, w = world().world!) =>
  compileEpisode({ title: "The Letter", shots: [shot(over)] }, { width: 1920, height: 1080, captions: "bottom", voices: new Map(), world: w, mouth: () => [] });

beforeEach(() => {
  for (const d of [path.join(DATA_DIR, "worlds"), PROJECTS_DIR]) fs.rmSync(d, { recursive: true, force: true });
});

describe("an anime world", () => {
  it("has tall figures with looks of their own, which clay people do not have", () => {
    expect(world().problems).toEqual([]);
    expect(compile().shots[0]!.data).toMatchObject({ style: "anime", cast: { aoi: { look: { figure: true, gaze: "gentle" } } } });
    expect(world((w) => void (w.cast.aoi = { kind: "person", look: { style: "mohawk" } })).problems.join()).toMatch(/"messy".*"ponytail"/);
    expect(world((w) => void (w.style = undefined)).problems.join()).toMatch(/gaze/);
    expect(world((w) => void (w.style = "oil")).problems.join()).toMatch(/style/);
  });

  it("may have small round ones too, and is drawn closer in", () => {
    const small = world((w) => void (w.cast.momo = { kind: "person", look: { small: true, style: "short" } }));
    expect(small.problems).toEqual([]);
    const cast = compile({ stage: { momo: { at: "centre" } } }, small.world!).shots[0]!.data.cast as Record<string, { look: object }>;
    expect(cast.momo!.look).not.toHaveProperty("figure");
  });

  it("lays effects and a title over the picture", () => {
    const { shots, problems } = compile({ effects: [{ what: "petals" }, { what: "speed", at: 1 }], card: { text: "The Letter", small: "Episode 1", at: 0.5 } });
    expect(problems).toEqual([]);
    expect(shots[0]!.data.effects).toMatchObject([{ what: "petals" }, { what: "speed", at: 1 }]);
    expect(shots[0]!.card).toEqual({ text: "The Letter", small: "Episode 1", at: 0.5, hold: 3 });
    expect(compile({ effects: [{ what: "lasers" }] }).problems.join()).toMatch(/Use "petals"/);
    expect(compile({ card: { text: "" } }).problems.join()).toMatch(/`card` is wor/);
  });

  it("shows a place with nobody in it, from where people walk", () => {
    const w = world((x) => void (x.sets.roof.places = { sea: [0, 40, 2], cup: [0.5, 0.5, 0.8] } as never)).world!;
    const of = (camera: object, over: object = {}) => compile({ stage: {}, camera, ...over }, w);
    type Camera = { camera: { at: number[]; aim: number[]; lens: number; on: string[] } };
    const far = of({ on: ["sea"], frame: "medium" });
    expect(far.problems).toEqual([]);
    const { at, aim, lens, on } = (far.shots[0]!.data as unknown as Camera).camera;
    expect([aim, on, lens]).toEqual([[0, 40, 2], [], 77.9]);
    expect(at[1]).toBeCloseTo(-1, 1);
    const near = (of({ on: ["cup"], frame: "close" }).shots[0]!.data as unknown as Camera).camera;
    expect(near.at[1]).toBeLessThan(0);
    expect(near.aim).toEqual([0.5, 0.5, 0.8]);
    // Without something to look at there is no picture, and the answer says what there is.
    expect(of({}).problems.join()).toMatch(/nobody is on.*"sea"/);
    expect(of({ on: ["aoi"] }).problems.join()).toMatch(/nobody is on/);
  });

  it("changes nothing for a clay story", () => {
    const clay = world((w) => {
      w.style = undefined;
      w.cast.aoi = { kind: "person", look: { style: "long" } };
    });
    expect(clay.problems).toEqual([]);
    expect(compile({}, clay.world!).shots[0]!.data).not.toHaveProperty("style");
  });

  it("belongs to an anime episode, and a clay world to a 3D story", () => {
    const dir = path.join(PROJECTS_DIR, "w");
    const problem = (workflow: string, change?: (w: typeof HARBOUR) => void) => {
      world(change);
      placeStory(dir, { workflow, aspect: "16:9", language: "en" } as VideoSpec);
      return readStory(dir, { workflow, aspect: "16:9" } as VideoSpec).problems[0];
    };
    expect(problem("story-3d")).toMatch(/drawn in clay: leave it out/);
    expect(problem("anime-story")).toMatch(/`episode\.json` does not exist/);
  });
});

describe("choosing a world", () => {
  const at = path.join(DATA_DIR, "worlds", "11111111-1111-4111-8111-111111111111");
  const id = path.basename(at);
  beforeEach(() => {
    put(at, "world.json", JSON.stringify(HARBOUR));
    put(at, "sets/roof.py", "def build(time):\n    pass\n");
    put(at, "meta.json", JSON.stringify({ id, name: "Harbour High", createdAt: "2026-01-01", updatedAt: "2026-01-01", by: {}, episodes: ["one"] }));
  });
  const ask = (workflow: string, worldId: string) => attachContext(parseSpec({ prompt: "The next one, please", workflow }), { worldId }, async () => null);

  it("refuses one that is drawn another way", async () => {
    expect((await ask("anime-story", id)).world).toEqual({ id, name: "Harbour High" });
    await expect(ask("story-3d", id)).rejects.toThrow("Harbour High is drawn as anime. Choose “Anime episode”, or another world.");
    await expect(ask("anime-story", "village")).rejects.toThrow("is drawn in clay. Choose “3D story”");
  });

  it("builds a new world in the chosen style, and changes one in its own", async () => {
    const job = await createWorldBuild({ prompt: "A tired swordswoman with white hair", add: "character", style: "anime" });
    expect(job.spec.workflow).toBe("anime-story");
    const dir = path.resolve(await scaffoldWorld(job));
    expect(JSON.parse(fs.readFileSync(path.join(dir, "world/world.json"), "utf8")).style).toBe("anime");
    expect(buildWorldPrompt(job, dir)).toContain("ANIME.md");
    expect((await createWorldBuild({ prompt: "A tired swordswoman with white hair" })).spec.workflow).toBe("story-3d");
    expect((await createWorldBuild({ prompt: "Give Aoi a red scarf", worldId: id, style: "clay" })).spec.workflow).toBe("anime-story");
    await expect(createWorldBuild({ prompt: "A tired swordswoman with white hair", style: "oil" })).rejects.toThrow("in clay or as anime");
  });
});
