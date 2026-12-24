import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

// @ts-expect-error — plain JS module without types
import { forbidden, hostAllowed, parseSteps, timeline } from "../../../scripts/lib/demo.mjs";
import { ROOT } from "../src/config";
import { parseSpec } from "../src/create";
import { demoSection, demoTakes, rerecordDemos, writeDemoPolicy } from "../src/demo";

const url = "https://entrance.example.com/quiz";

describe("steps", () => {
  it("accepts one action a step and names what is wrong otherwise", () => {
    expect(parseSteps({ url, steps: [{ tap: "Start", label: "go" }, { scroll: 300 }] })).toMatchObject({ size: "phone", hide: [] });
    const bad = (step: unknown) => () => parseSteps({ url, steps: [step] });
    expect(bad({ tap: "a", wait: 1 })).toThrow(/step 1 must have exactly one/);
    expect(bad({ wait: 60 })).toThrow(/up to 10/);
    expect(bad({ press: "Control+W" })).toThrow(/must be one of/);
    expect(bad({ type: { into: "x" } })).toThrow(/"into"/);
    expect(() => parseSteps({ url: "file:///etc/passwd", steps: [] })).toThrow(/http/);
  });

  it("never presses what cannot be undone", () => {
    for (const label of ["Buy premium", "Pay now", "Checkout", "Delete", "Log out", "SIGN OUT"]) expect(forbidden(label)).toBeTruthy();
    for (const label of ["Submit answer", "Ask the AI tutor", "Start mock test", "Payload"]) expect(forbidden(label)).toBeNull();
  });

  it("stays on the site", () => {
    const hosts = ["example.com"];
    expect(hostAllowed("https://quiz.example.com/a", hosts)).toBe(true);
    expect(hostAllowed("https://example.com.evil.test/", hosts)).toBe(false);
    expect(hostAllowed("https://notexample.com/", hosts)).toBe(false);
    expect(hostAllowed("file:///etc/passwd", hosts)).toBe(false);
  });
});

describe("timeline", () => {
  const frames = [100, 101, 103, 106, 107].map((at) => ({ at, file: `${at}` }));
  it("takes the waits out and keeps what was on screen when each ended", () => {
    const line = timeline(frames, 100, 108, [[102, 105], [104, 106]]);
    expect(line.duration).toBe(4);
    expect(line.frames).toEqual([
      { file: "100", seconds: 1 },
      { file: "101", seconds: 1 },
      { file: "106", seconds: 1 },
      { file: "107", seconds: 1 },
    ]);
    expect([101, 104, 107].map(line.at)).toEqual([1, 2, 3]);
  });
  it("starts on the last frame drawn before it began", () => {
    expect(timeline(frames, 101.5, 104, []).frames[0]).toEqual({ file: "101", seconds: 1.5 });
  });
});

describe("a job with a demo", () => {
  const demo = { url, show: "Pick a wrong answer and ask why.", size: "phone" };
  it("is validated, and tells the agent and the recorder where it may go", () => {
    expect(() => parseSpec({ prompt: "p", demo: { url: "javascript:alert(1)", show: "x" } })).toThrow(/address/);
    expect(() => parseSpec({ prompt: "p", demo: { url } })).toThrow(/what the demo should do/);
    const spec = parseSpec({ prompt: "p", demo });
    expect(demoSection(spec)).toContain("> Pick a wrong answer and ask why.");
    expect(demoSection(parseSpec({ prompt: "p" }))).toBe("");
    writeDemoPolicy(ROOT, spec);
    expect(JSON.parse(fs.readFileSync(path.join(ROOT, "demo.json"), "utf8"))).toEqual({ hosts: ["entrance.example.com"] });
  });

  it("can be recorded again, and keeps the old clip when that fails", async () => {
    const dir = path.join(ROOT, "projects/d");
    fs.mkdirSync(path.join(dir, "assets/video"), { recursive: true });
    fs.mkdirSync(path.join(dir, "demo"));
    const write = (f: string, s: string) => fs.writeFileSync(path.join(dir, f), s);
    const clip = () => fs.readFileSync(path.join(dir, "assets/video/quiz.mp4"), "utf8");
    write("demo/quiz.json", "{}");
    write("assets/video/quiz.mp4", "old");
    write("assets/video/quiz.json", JSON.stringify({ source: "demo/quiz.json" }));
    write("assets/video/evil.mp4", "x");
    write("assets/video/evil.json", JSON.stringify({ source: "../../secrets.json" }));
    expect(demoTakes(dir)).toEqual([{ clip: "assets/video/quiz.mp4", steps: "demo/quiz.json" }]);

    const signal = new AbortController().signal;
    const log = vi.fn();
    const undo = await rerecordDemos(dir, log, signal, async ({ clip: c }) => (write(c, "new"), "note: fitted"));
    expect(clip()).toBe("new");
    expect(log).toHaveBeenCalledWith("note: fitted");
    await undo();
    expect(clip()).toBe("old");
    await expect(
      rerecordDemos(dir, log, signal, async ({ clip: c }) => {
        write(c, "half");
        throw new Error("nothing visible matches");
      }),
    ).rejects.toThrow(/the video is unchanged. nothing visible matches/);
    expect(clip()).toBe("old");
    expect(fs.readdirSync(dir).filter((f) => f.startsWith(".demo"))).toEqual([]);
  });
});
