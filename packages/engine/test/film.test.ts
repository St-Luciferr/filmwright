import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/config", () => import("./helpers/tmp-config"));
import { PROJECTS_DIR } from "../src/config";
import type { Voice } from "../src/episode";
import { compileFilm, type FilmShot } from "../src/film";
import { placeStory, readStory, storyProblem, writeStory } from "../src/story3d";
import { missingTracks } from "../src/tracks";
import { planFor } from "../src/workflow";
import type { Job, VideoSpec } from "../src/types";

const dir = path.join(PROJECTS_DIR, "watch");
const put = (file: string, body: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), body);
};
const word = (text: string, start: number) => ({ text, start, end: start + 0.3 });
const LINE: Voice = { seconds: 3, words: [word("This", 0.1), word("wheel", 0.5), word("never", 1.4), word("stops.", 2)] };
const CODE = `from film import steel\nfrom parts.gear import gear\n\n\ndef build(f):\n    g = gear(f)\n    f.mark("wheel", g)\n    f.move(g, f.cue("turns"), (0, 0, 1))\n`;
const shot = (over: Partial<FilmShot> = {}): FilmShot => ({
  id: "shot-01", title: "The wheel", scene: "The balance wheel swings.", lines: [{ id: "01" }], cues: { turns: "01:wheel" },
  labels: [{ text: "Balance wheel", on: "wheel", at: "turns+0.5" }], ...over,
});
const compile = (shots: unknown[] = [shot()], voices = new Map([["01", LINE]])) => compileFilm({ title: "The Watch", shots }, { dir, width: 1920, height: 1080, voices });
const wrong = (over: Partial<FilmShot>) => compile([shot(over)]).problems.join("\n");
const code = (body: string) => (put("film/shots/shot-01.py", body), compile().problems.join("\n"));

beforeEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  put("film/shots/shot-01.py", CODE);
  put("film/parts/gear.py", "from film import cog\n\n\ndef gear(f):\n    return cog()\n");
});

describe("a film's shot list", () => {
  it("ties the code's moments to the words", () => {
    const { shots, problems } = compile();
    expect(problems).toEqual([]);
    expect(shots[0]).toMatchObject({ film: true, seconds: 4, data: { fps: 24, frames: 96, cues: { "01": 0.4, "01:end": 3.4, turns: 0.9 } } });
    expect(shots[0]!.labels).toEqual([{ text: "Balance wheel", on: "wheel", side: "right", at: 1.4, hold: 2.6 }]);
  });

  it("draws a shot again when its code, a part it uses or its times change, and not for a label", () => {
    const print = (s = shot()) => compile([s]).shots[0]!.print;
    const was = print();
    expect(print(shot({ labels: [], title: "Other" }))).toBe(was);
    expect(print(shot({ cues: { turns: "01:never" } }))).not.toBe(was);
    put("film/parts/gear.py", "from film import cog\n\n\ndef gear(f):\n    return cog(2)\n");
    expect(print()).not.toBe(was);
  });

  it("says what is wrong in words", () => {
    expect(wrong({ cues: { turns: "01:spring" } })).toMatch(/"spring" of line 01, which has the words: This wheel never stops\./);
    expect(wrong({ cues: { turns: "loops", loops: "turns" } })).toMatch(/depends on itself/);
    expect(wrong({ cues: {} })).toMatch(/asks for the cue "turns"/);
    expect(wrong({ cues: { turns: 9 }, seconds: 4 })).toMatch(/outside the shot/);
    expect(wrong({ seconds: 2 })).toMatch(/its lines end at 3\.4/);
    expect(wrong({ seconds: 40 })).toMatch(/under 15 s/);
    expect(wrong({ lines: [] })).toMatch(/`seconds` is missing/);
    expect(wrong({ labels: [{ text: "Spring", on: "spring" }] })).toMatch(/is on "spring"\. The shot marks "wheel"/);
    expect(wrong({ id: "../x" })).toMatch(/`id` is a short name/);
    expect(compile([shot(), shot()]).problems.join()).toMatch(/two shots have this id/);
    expect(compile([shot({ lines: [], seconds: 3, cues: { turns: 1 } })]).problems.join()).toMatch(/Line 01 is recorded and no shot/);
    expect(compile([shot()], new Map()).problems.join()).toMatch(/no recording/);
  });

  it("lets a shot only build what is in it", () => {
    expect(code("import os\n\n\ndef build(f):\n    f.cue('turns')\n    f.mark('wheel', 1)\n")).toMatch(/imports `os`/);
    expect(code(`${CODE}    open("/etc/passwd")\n`)).toMatch(/reads or writes files/);
    expect(code(`import bpy\n${CODE}    bpy.ops.wm.quit_blender()\n`)).toMatch(/changes how Blender runs/);
    expect(code(`import random\n${CODE}    random.uniform(0, 1)\n`)).toMatch(/random numbers that differ/);
    expect(code(`${CODE}    f.random.uniform(0, 1)\n`)).toBe("");
    expect(code("x = 1\n")).toMatch(/needs `def build\(f\):`/);
    expect(code(CODE.replaceAll("gear", "cogs"))).toMatch(/uses `film\/parts\/cogs\.py`, which does not exist/);
  });
});

const spec = { workflow: "film-3d", aspect: "16:9", destination: "web", language: "en", captions: true, music: false, narration: true, seconds: "auto", prompt: "x" } as unknown as VideoSpec;
describe("a film's project", () => {
  beforeEach(() => {
    placeStory(dir, spec);
    put("assets/voice/01.wav", "x");
    put("audio_meta.json", JSON.stringify({ voices: [{ frame: 1, path: "assets/voice/01.wav", duration_s: 3, words: LINE.words }] }));
    put("film.json", JSON.stringify({ title: "The Watch", shots: [shot({ card: { text: "The Watch", at: 0, hold: 2 } })] }));
  });

  it("is an ordinary one, with the card over the picture and no story world", () => {
    expect(storyProblem(dir, spec)).toBeNull();
    writeStory(dir, readStory(dir, spec).story!, spec);
    expect(missingTracks(dir, spec)).toBeNull();
    const frame = fs.readFileSync(path.join(dir, "compositions/frames/shot-01.html"), "utf8");
    expect(frame).toContain("The Watch");
    // White words on a bright sky fail the check, and nobody but the platform can change this file.
    expect(frame).toContain('class="shade"');
    expect(fs.existsSync(path.join(dir, "world"))).toBe(false);
  });

  it("gives the film after it the same models", () => {
    placeStory(path.join(PROJECTS_DIR, "watch-2"), { ...spec, follows: { jobId: "j", projectDir: "projects/watch", slug: "watch" } } as VideoSpec);
    expect(fs.existsSync(path.join(PROJECTS_DIR, "watch-2/film/parts/gear.py"))).toBe(true);
    expect(fs.existsSync(path.join(PROJECTS_DIR, "watch-2/film/shots"))).toBe(false);
  });

  it("goes from three ideas to the shots, with no world to design", () => {
    const plan = planFor({ spec } as Job);
    expect(plan.map((c) => c.stage)).toEqual(["script", "media", "storyboard", "frames", "check", "render"]);
    const script = plan[0]!.instruct!({ job: { spec } as Job, projectDir: dir } as never);
    expect(script).toContain("three different films");
  });
});
