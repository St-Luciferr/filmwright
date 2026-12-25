import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import { PROJECTS_DIR, ROOT } from "../src/config";
import { createJob, createRenderJob, parseSpec } from "../src/create";
import { applySound, soundOf } from "../src/music";
import { rightsOf } from "../src/rights";
import { listJobs } from "../src/store";
import { linkClip } from "../src/uploads";
// @ts-expect-error A plain script, without types.
import { rankMusic, reading } from "../../../scripts/lib/music-library.mjs";

const ff = (...args: string[]) => spawnSync("ffmpeg", ["-hide_banner", "-y", ...args], { encoding: "utf8" });
const tone = (file: string, hz: number, seconds: number, volume: number) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  ff("-v", "error", "-f", "lavfi", "-i", `sine=f=${hz}:d=${seconds}`, "-af", `volume=${volume}dB`, "-ar", "44100", "-ac", "2", file);
};
const mean = (file: string) => Number(ff("-i", file, "-af", "volumedetect", "-f", "null", "-").stderr.match(/mean_volume: (-?[\d.]+)/)?.[1]);
const seconds = (file: string) => Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }).stdout);

let n = 0;
function project() {
  const dir = path.join(PROJECTS_DIR, `music-${++n}`);
  tone(path.join(dir, "assets/bgm/track.wav"), 440, 6, -10);
  fs.writeFileSync(path.join(dir, "index.html"), '<audio id="bgm" src="assets/bgm/track.wav" data-volume="0.3"></audio>');
  fs.mkdirSync(path.join(dir, ".media"));
  fs.writeFileSync(path.join(dir, ".media/free-media.jsonl"), `${JSON.stringify({ file: "assets/bgm/track.wav", provider: "musicgen", license: "generated" })}\n`);
  return { dir, live: path.join(dir, "assets/bgm/track.wav") };
}

describe("changing the music", () => {
  it("fits the person's own track to the video, and can go back", async () => {
    const { dir, live } = project();
    const before = mean(live);
    expect(soundOf(dir)).toMatchObject({ original: true, level: 0 });
    expect(rightsOf(dir).limits).toHaveLength(1);

    // Shorter and much quieter than what it replaces.
    const mine = path.join(ROOT, "mine.mp3");
    tone(mine, 700, 2, -30);
    const { id } = await linkClip(mine);
    const page = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    expect(await applySound(dir, { source: { upload: id } })).toEqual({ title: "mine.mp3", level: 0, off: false, original: false });
    expect(seconds(live)).toBeCloseTo(6, 2);
    expect(Math.abs(mean(live) - before)).toBeLessThan(3);
    expect(fs.readFileSync(path.join(dir, "index.html"), "utf8")).toBe(page);
    // The warning belonged to the old track.
    expect(rightsOf(dir)).toEqual({ credits: [], limits: [] });

    await applySound(dir, { source: "original" });
    expect(Math.abs(mean(live) - before)).toBeLessThan(0.5);
    expect(rightsOf(dir).limits).toHaveLength(1);
  }, 30_000);

  it("changes the volume from how it was made, not from the last change", async () => {
    const { dir, live } = project();
    const before = mean(live);
    await applySound(dir, { level: -12 });
    await applySound(dir, { level: -6 });
    expect(mean(live) - before).toBeCloseTo(-6, 0);
    await applySound(dir, { level: "off" });
    expect(mean(live)).toBeLessThan(-80);
    expect(soundOf(dir)).toMatchObject({ off: true, level: -6 });
    await applySound(dir, { level: 0 });
    expect(mean(live)).toBeCloseTo(before, 0);
    await expect(applySound(dir, { level: 60 })).rejects.toThrow(/out of range/);
  }, 30_000);

  it("takes music a later revision made as the new original", async () => {
    const { dir, live } = project();
    await applySound(dir, { level: "off" });
    tone(live, 300, 5, -20);
    expect(soundOf(dir)).toMatchObject({ off: false, original: true });
  }, 30_000);

  it("says so when there is no music, and never follows a link", async () => {
    const { dir, live } = project();
    fs.rmSync(live);
    fs.symlinkSync("/etc/hostname", live);
    expect(soundOf(dir)).toBeNull();
    await expect(applySound(dir, { level: 0 })).rejects.toThrow(/no music/);
  });

  it("does not touch a project that something is using", async () => {
    const job = await createJob(parseSpec({ prompt: "A busy one" }));
    const prepare = vi.fn(async () => {});
    await expect(createRenderJob(job, "Different music", false, prepare)).rejects.toThrow(/Wait for it/);
    expect(prepare).not.toHaveBeenCalled();
    expect(await listJobs()).toHaveLength(1);
  });
});

describe("choosing from the library", () => {
  const piece = (title: string, feel: string, instruments: string, bpm = "100", length = "00:02:00") => ({ title, feel, instruments, bpm, length, description: "" });
  const pieces = [piece("Drums of War", "Epic, Driving", "Drums"), piece("Rain", "Calming, Relaxed", "Piano, Drums"), piece("Dusk", "Calming", "Piano"), piece("Sting", "Calming", "Piano", "100", "00:00:05")];
  const titles = (intent: string, opts = {}) => rankMusic(pieces, intent, opts).map((p: { title: string }) => p.title);

  it("knows a mood by other words, and what is not wanted", () => {
    expect(reading("soft piano, no drums")).toEqual({ want: ["soft", "piano"], avoid: ["drums"] });
    expect(titles("peaceful piano, no drums", { minSeconds: 20 })).toEqual(["Dusk", "Sting"]);
    expect(titles("cinematic")[0]).toBe("Drums of War");
    expect(titles("xylophone")).toEqual([]);
    expect(titles("")).toHaveLength(4);
  });
});
