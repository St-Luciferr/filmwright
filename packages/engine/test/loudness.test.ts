import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });
vi.mock("../src/config", () => import("./helpers/tmp-config"));
const render = vi.hoisted(() => ({ output: "" }));
vi.mock("../src/render", () => ({ getRenderer: () => ({ name: "test", render: async () => ({ ok: true, output: render.output }) }) }));

import { ROOT } from "../src/config";
import { parseSpec } from "../src/create";
import { renderVideo } from "../src/logo";
import { evenLoudness, gainFor, loudness } from "../src/loudness";

const ff = (...args: string[]) => spawnSync("ffmpeg", ["-v", "error", "-y", ...args]);
/** Four seconds of tone, two of a much quieter one, then two of silence. */
const video = (name: string, volume: number) => {
  const file = path.join(ROOT, name);
  ff("-f", "lavfi", "-i", "color=blue:s=160x90:d=8:r=10", "-f", "lavfi", "-i", "sine=f=440:d=8:r=48000",
    "-af", `volume='${volume}*if(lt(t,4),1,if(lt(t,6),0.1,0))':eval=frame`, "-shortest", "-pix_fmt", "yuv420p", file);
  return file;
};
const level = (file: string, from: number, to: number) => {
  const { stderr } = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", `atrim=${from}:${to},volumedetect`, "-f", "null", "-"], { encoding: "utf8" });
  return { mean: Number(stderr.match(/mean_volume: (-?[\d.]+)/)?.[1]), max: Number(stderr.match(/max_volume: (-?[\d.]+)/)?.[1]) };
};
const picture = (file: string) =>
  spawnSync("ffmpeg", ["-v", "error", "-i", file, "-map", "0:v", "-c", "copy", "-f", "md5", "-"], { encoding: "utf8" }).stdout;

describe("evenLoudness", () => {
  it("turns the whole video up by one amount, so quiet parts stay as much quieter", async () => {
    const file = video("quiet.mp4", 0.8);
    const was = { loud: level(file, 1, 3), quiet: level(file, 4.5, 5.5), picture: picture(file), lufs: (await loudness(file))! };
    const gain = await evenLoudness(file);
    expect(gain).toBeGreaterThan(1);
    const now = { loud: level(file, 1, 3), quiet: level(file, 4.5, 5.5) };
    expect(now.loud.mean - now.quiet.mean).toBeCloseTo(was.loud.mean - was.quiet.mean, 0);
    expect(level(file, 6.5, 7.5).mean).toBeLessThan(-80);
    expect((await loudness(file))! - was.lufs).toBeCloseTo(gain, 0);
    expect(picture(file)).toBe(was.picture);
    expect(fs.readdirSync(ROOT).filter((f) => f.includes("loudness"))).toEqual([]);
  });

  it("holds peaks below distortion", async () => {
    const file = path.join(ROOT, "peaks.mp4");
    ff("-f", "lavfi", "-i", "color=red:s=160x90:d=6:r=10", "-f", "lavfi", "-i", "sine=f=440:d=6:r=48000",
      "-af", "volume='if(between(t,3,3.05),7,0.6)':eval=frame", "-shortest", "-pix_fmt", "yuv420p", file);
    expect(await evenLoudness(file)).toBeGreaterThan(3);
    expect(level(file, 0, 6).max).toBeLessThan(-0.5);
  });

  it("changes little or nothing where it should not", async () => {
    expect([gainFor(-14.6), gainFor(-13.2), gainFor(null)]).toEqual([0, 0, 0]);
    expect([gainFor(-19.5), gainFor(-10), gainFor(-40)]).toEqual([5.5, -4, 8]);
    const mute = path.join(ROOT, "mute.mp4");
    ff("-f", "lavfi", "-i", "color=blue:s=160x90:d=1:r=10", "-pix_fmt", "yuv420p", mute);
    expect(await evenLoudness(mute)).toBe(0);
  });

  it("runs after a render, unless the video asked to keep its own", async () => {
    const go = async (keepLoudness: boolean) => {
      render.output = video(`r-${keepLoudness}.mp4`, 0.8);
      const before = await loudness(render.output);
      const lines: string[] = [];
      await renderVideo(ROOT, parseSpec({ prompt: "x", keepLoudness }), (l) => lines.push(l), new AbortController().signal);
      return { moved: (await loudness(render.output)) !== before, lines };
    };
    expect(await go(false)).toMatchObject({ moved: true, lines: [expect.stringMatching(/^Turned the sound up/)] });
    expect(await go(true)).toEqual({ moved: false, lines: [] });
  });
});
