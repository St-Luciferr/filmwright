import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error — plain ESM helper with no type declarations
import { keyframeGap, moovFirst, normalizeDir, seekProblems } from "../../../scripts/lib/footage.mjs";

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "footage-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/** A 4 s test clip; `sparse` saves it the way the person's clips arrived. */
const clip = (name: string, sparse: boolean) => {
  const out = path.join(dir, "assets", "video", name);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  execFileSync("ffmpeg", [
    "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x284:rate=24:duration=4",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    ...(sparse ? ["-g", "240"] : ["-g", "24", "-movflags", "+faststart"]),
    "-c:a", "aac", "-shortest", out,
  ]);
  return out;
};

describe.skipIf(!hasFfmpeg)("footage normalization", () => {
  let bad: string;
  let good: string;
  beforeAll(() => {
    bad = clip("bad.mp4", true);
    good = clip("good.mp4", false);
  });

  it("sees an index at the end and a single long GOP", async () => {
    expect(moovFirst(bad)).toBe(false);
    expect(await keyframeGap(bad)).toBeGreaterThan(2);
    expect(await seekProblems(bad)).toHaveLength(2);
    expect(moovFirst(good)).toBe(true);
    expect(await seekProblems(good)).toEqual([]);
  });

  it("fixes only what needs it, in place, keeping length and audio", async () => {
    const goodBytes = fs.readFileSync(good);
    const { fixed, left } = await normalizeDir(path.join(dir, "assets"), () => {});
    expect(fixed).toEqual([bad]);
    expect(left).toEqual([]);
    expect(await seekProblems(bad)).toEqual([]);
    expect(fs.readFileSync(good).equals(goodBytes)).toBe(true);
    const streams = execFileSync("ffprobe", [
      "-v", "error", "-show_entries", "stream=codec_type:format=duration", "-of", "csv=p=0", bad,
    ]).toString();
    expect(streams).toContain("audio");
    expect(Number(streams.trim().split("\n").at(-1))).toBeCloseTo(4, 1);
    // A second pass has nothing to do.
    expect((await normalizeDir(path.join(dir, "assets"), () => {})).fixed).toEqual([]);
  });
});
