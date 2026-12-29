import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/config", () => import("./helpers/tmp-config"));
import { DATA_DIR, PROJECTS_DIR } from "../src/config";
import { editSeries, keepMemory, lastingLooks, placeSeries, readMemory, readSeries, seriesBrief, soFar } from "../src/series";
import { memoryProblem, placePast, placeStory } from "../src/story3d";
import type { VideoSpec } from "../src/types";
import { designs, editEpisode, listWorlds, placeWorld, readWorld, saveWorld } from "../src/world";

const put = (dir: string, file: string, body: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), body);
};
const memory = (over: object = {}) => ({
  premise: "A runaway and a schoolgirl share a rooftop.",
  summary: "Aoi finds a letter that is not hers and gives it to Sora on the roof, who admits that she has run away.",
  ends: { aoi: "Knows the secret.", sora: "Has the letter." },
  facts: ["Aoi promised to say nothing."], open: ["Who wrote it?"], next: ["The guard comes.", "Aoi answers it."], ...over,
});
const WORLD = {
  name: "Harbour High", style: "anime", things: {}, gestures: {},
  cast: { aoi: { kind: "person", look: { style: "long" } }, sora: { kind: "person", look: { style: "ponytail" } } },
  sets: { roof: { marks: { centre: [0, 0], left: [-1.5, 0], right: [1.5, 0] }, places: {}, bounds: [-3, -1, 3, 1], back: -8 } },
};
const project = (slug: string) => {
  const dir = path.join(PROJECTS_DIR, slug);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const spec = (world?: { id: string; name: string }) => ({ workflow: "anime-story", world, aspect: "16:9", language: "en", captions: true, music: true, narration: true, seconds: "auto", prompt: "x" }) as unknown as VideoSpec;
const cast = ["aoi", "sora"];
/** Make an episode, as a run does: the past, the world, the script, what happened. */
function episode(slug: string, over: object = {}, world?: { id: string; name: string }): string {
  const dir = project(slug);
  placeStory(dir, spec(world));
  placePast(dir, spec(world));
  if (!world) {
    put(dir, "world/world.json", JSON.stringify(WORLD));
    put(dir, "world/sets/roof.py", "def build(time):\n    pass\n");
    for (const d of designs(readWorld(path.join(dir, "world")).world!)) put(dir, d.sheet, "png");
  }
  put(dir, "SCRIPT.md", `# ${slug}`);
  put(dir, "still.png", slug);
  put(dir, "memory.json", JSON.stringify(memory(over)));
  const saved = saveWorld(dir, { always: true, name: slug })!;
  keepMemory(dir, path.join(DATA_DIR, "worlds", saved.id), { slug, title: slug, cast, picture: "still.png" });
  return saved.id;
}
beforeEach(() => {
  fs.rmSync(path.join(DATA_DIR, "worlds"), { recursive: true, force: true });
  fs.rmSync(PROJECTS_DIR, { recursive: true, force: true });
});

describe("what an episode leaves for the next", () => {
  it("carries the story, the last script and picture, and a haircut", () => {
    const id = episode("one", { looks: { sora: { style: "short" } } });
    const [world] = listWorlds();
    expect(world).toMatchObject({ id, style: "anime", story: { episodes: [{ number: 1, slug: "one" }], next: ["The guard comes.", "Aoi answers it."] } });

    const two = project("two");
    placeStory(two, spec(world));
    placePast(two, spec(world));
    expect(soFar(two)).toMatchObject({ number: 2, episodes: [{ slug: "one" }] });
    expect(fs.readFileSync(path.join(two, "series/episode-1.md"), "utf8")).toBe("# one");
    expect(fs.readFileSync(path.join(two, "series/episode-1.png"), "utf8")).toBe("one");
    expect(readWorld(path.join(two, "world")).world!.cast.sora!.look).toMatchObject({ style: "short" });
    // The library keeps how she first looked, so making episode 1 again is right too.
    expect(readWorld(path.join(DATA_DIR, "worlds", id)).world!.cast.sora!.look).toMatchObject({ style: "ponytail" });
    const brief = seriesBrief(two);
    for (const said of ["episode 2", "Has the letter.", "promised to say nothing. (episode 1)", "Who wrote it?"]) expect(brief).toContain(said);
    expect(memoryProblem(two)).toMatch(/does not exist/);
  });

  it("knows only what came before, when an episode is made again", () => {
    const id = episode("one");
    const world = { id, name: "Harbour High" };
    episode("two", { looks: { sora: { style: "short" } } }, world);
    episode("three", {}, world);
    expect(readSeries(path.join(DATA_DIR, "worlds", id)).episodes.map((e) => e.number)).toEqual([1, 2, 3]);
    fs.rmSync(path.join(PROJECTS_DIR, "two"), { recursive: true });
    const again = project("two");
    placeWorld(again, { world });
    placePast(again, spec(world));
    expect(soFar(again)).toMatchObject({ number: 2, episodes: [{ slug: "one" }] });
    expect(readWorld(path.join(again, "world")).world!.cast.sora!.look).toMatchObject({ style: "ponytail" });
  });

  it("numbers two episodes made at the same time one after the other", () => {
    const id = episode("one");
    const world = { id, name: "Harbour High" };
    for (const slug of ["a", "b"]) placePast(project(slug), spec(world));
    episode("a", {}, world);
    episode("b", { next: ["Last one.", "Or this."] }, world);
    const kept = readSeries(path.join(DATA_DIR, "worlds", id));
    expect(kept.episodes.map((e) => [e.slug, e.number])).toEqual([["one", 1], ["a", 2], ["b", 3]]);
    expect(kept.next).toEqual(["Last one.", "Or this."]);
  });

  it("does not change the past of an episode that is being made", () => {
    const id = episode("one");
    const dir = project("two");
    placePast(dir, spec({ id, name: "x" }));
    editEpisode(id, "one", { summary: "Something else." });
    placePast(dir, spec({ id, name: "x" }));
    expect(soFar(dir)!.episodes[0]!.summary).toContain("Aoi finds");
  });

  it("lets a person correct an episode, or leave it out", () => {
    const id = episode("one");
    episode("two", {}, { id, name: "x" });
    const at = path.join(DATA_DIR, "worlds", id);
    expect(editEpisode(id, "one", { summary: " Nobody ran away. " })).toBe(true);
    expect(readSeries(at).episodes[0]!.summary).toBe("Nobody ran away.");
    expect(editSeries(at, "one", { summary: " " })).toBe(false);
    expect(editEpisode(id, "gone", { remove: true })).toBe(false);
    expect(editEpisode("village", "one", { remove: true })).toBe(false);
    expect(editEpisode(id, "two", { remove: true })).toBe(true);
    // Its ideas followed from what is no longer true.
    expect(readSeries(at)).toMatchObject({ episodes: [{ slug: "one" }], next: [] });
    expect(fs.existsSync(path.join(at, "episodes/two.md"))).toBe(false);
  });

  it("gives a story in the ready-made world a world of its own to be remembered in", () => {
    const dir = project("smoke");
    const village = { ...spec({ id: "village", name: "Hill village" }), workflow: "story-3d" } as VideoSpec;
    placeStory(dir, village);
    placePast(dir, village);
    expect(soFar(dir)).toMatchObject({ number: 1, episodes: [] });
    expect(saveWorld(dir, { always: true, name: "Smoke" })).toMatchObject({ name: "Smoke" });
    expect(seriesBrief(dir)).toBe("");
  });

  it("leaves videos from before there was a memory alone", () => {
    const dir = project("old");
    put(dir, "episode.json", "{}");
    placePast(dir, spec());
    expect(soFar(dir)).toBeNull();
    expect(memoryProblem(dir)).toBeNull();
    expect(keepMemory(dir, path.join(DATA_DIR, "worlds/x"), { slug: "old", title: "Old", cast })).toBe(false);
  });
});

it("says what is wrong with what was written", () => {
  const dir = project("bad");
  const wrong = (over: object | string) => {
    put(dir, "memory.json", typeof over === "string" ? over : JSON.stringify(memory(over)));
    return readMemory(dir, cast).problems.join("\n");
  };
  expect(wrong({})).toBe("");
  expect(wrong("{")).toMatch(/not valid JSON/);
  expect(wrong({ summary: "Short." })).toMatch(/`summary` is 6 letters long/);
  expect(wrong({ ends: { ren: "Here." } })).toMatch(/"ren", who is not in the cast\. There are aoi, sora/);
  expect(wrong({ next: ["Only one."] })).toMatch(/two to four ideas/);
  expect(wrong({ facts: "one" })).toMatch(/`facts` is a list/);
  expect(wrong({ looks: { aoi: { style: ["short"] } } })).toMatch(/`looks\.aoi`/);
});

it("adds up the changes of look, the latest last", () => {
  const e = (number: number, looks: object) => ({ number, looks }) as never;
  expect(lastingLooks({ premise: "", next: [], episodes: [e(1, { sora: { style: "short", hair: "red" } }), e(2, { sora: { hair: "black" } })] })).toEqual({ sora: { style: "short", hair: "black" } });
});

it("starts at one with nothing before it", () => {
  const dir = project("new");
  placeSeries(dir, null);
  expect(soFar(dir)).toEqual({ number: 1, premise: "", episodes: [], next: [] });
});
