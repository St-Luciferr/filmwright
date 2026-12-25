import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import { DATA_DIR, ROOT } from "../src/config";
import { createJob, parseSpec, parseStart } from "../src/create";
import { exportVideo } from "../src/export";
import { describePrevious } from "../src/follow";
import { buildBrief } from "../src/prompt";
import { attachContext } from "../src/kits";
import { claimNextJob, deleteJob, updateJob } from "../src/store";
import { EXPORTS, exportFor, voiceFor, type ExportId } from "../src/types";
import { linkClip } from "../src/uploads";

const source = path.join(ROOT, "v.mp4");
spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=1080x1920:d=1:r=10", "-f", "lavfi", "-i", "sine=d=1", "-shortest", "-pix_fmt", "yuv420p", source]);
const probe = (file: string) => {
  const { streams } = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,width,height", "-of", "json", file], { encoding: "utf8" }).stdout) as { streams: { codec_name: string; width?: number; height?: number }[] };
  return streams;
};

describe("saving a video for somewhere else", () => {
  it.each(exportFor("9:16"))("makes %s", async (id: ExportId) => {
    const { file, bytes } = await exportVideo("job-1", source, id);
    const [first, second] = probe(file);
    expect(bytes).toBeGreaterThan(0);
    const { size } = EXPORTS[id] as { size?: [number, number] };
    if (size) expect([first!.width, first!.height, second!.codec_name]).toEqual([...size, "aac"]);
    if (id === "small") expect([first!.width, first!.height]).toEqual([720, 1280]);
    if (id === "gif") expect(first!.codec_name).toBe("gif");
    if (id === "sound") expect(first!.codec_name).toBe("mp3");
  }, 30_000);

  it("does not offer the shape it already has, and keeps what it made", async () => {
    expect(exportFor("9:16")).not.toContain("vertical");
    const once = await exportVideo("job-2", source, "sound");
    const at = fs.statSync(once.file).mtimeMs;
    expect((await exportVideo("job-2", source, "sound")).file).toBe(once.file);
    expect(fs.statSync(once.file).mtimeMs).toBe(at);
  });

  it("goes when the version is deleted", async () => {
    const job = await createJob(parseSpec({ prompt: "p" }));
    await updateJob(job.id, (j) => { j.status = "succeeded"; });
    await exportVideo(job.id, source, "sound");
    await deleteJob(job.id);
    expect(fs.existsSync(path.join(DATA_DIR, "exports", job.id))).toBe(false);
  });
});

describe("starting later", () => {
  it("waits for its time while others go ahead", async () => {
    const later = await createJob(parseSpec({ prompt: "Later" }), parseStart(new Date(Date.now() + 60_000).toISOString()));
    const now = await createJob(parseSpec({ prompt: "Now" }));
    expect((await claimNextJob())?.id).toBe(now.id);
    expect(await claimNextJob()).toBeNull();
    await updateJob(later.id, (j) => { j.startAfter = new Date(Date.now() - 1).toISOString(); });
    expect((await claimNextJob())?.id).toBe(later.id);
  });

  it("takes a time in the next two weeks, and a past one as now", () => {
    expect(parseStart(undefined)).toBeUndefined();
    expect(parseStart("2020-01-01T00:00:00Z")).toBeUndefined();
    expect(() => parseStart("soon")).toThrow(/not a time/);
    expect(() => parseStart(new Date(Date.now() + 30 * 86_400_000).toISOString())).toThrow(/two weeks/);
  });
});

describe("pictures and sounds of one's own", () => {
  it("reach the brief with how to use each", async () => {
    const png = path.join(ROOT, "logo.png");
    const svg = path.join(ROOT, "mark.svg");
    const mp3 = path.join(ROOT, "song.mp3");
    spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=red:s=40x20", "-frames:v", "1", png]);
    spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=d=2", mp3]);
    fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"/>');
    const files = await Promise.all([png, svg, mp3].map((f) => linkClip(f)));
    expect(files).toMatchObject([
      { kind: "image", width: 40, height: 20, seconds: 0 },
      { kind: "image", width: 24, height: 12 },
      { kind: "audio", width: 0, audio: true },
    ]);
    const spec = await attachContext(parseSpec({ prompt: "p" }), { clips: files.map(({ id }, i) => ({ id, note: i ? "" : "our logo" })) }, async () => null);
    const brief = buildBrief(spec);
    expect(brief).toMatch(/Pictures:[\s\S]*"logo\.png", 40x20\n\s+What the person says about it: our logo/);
    expect(brief).toMatch(/Sounds:[\s\S]*"song\.mp3", 2/);
    expect(brief).not.toContain("Videos:");
    fs.writeFileSync(path.join(ROOT, "fake.svg"), "hello");
    await expect(linkClip(path.join(ROOT, "fake.svg"))).rejects.toThrow(/as a picture/);
  });
});

describe("the same video in another language", () => {
  it("tells the run to keep the video and change the words", () => {
    const dir = path.join(ROOT, "projects/first");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "SCRIPT.md"), "# Hi");
    const follows = { jobId: "a", slug: "first", projectDir: "projects/first" };
    expect(describePrevious({ ...follows, translate: true }, "Nepali")).toMatch(/in another language: Nepali[\s\S]*every word/);
    expect(describePrevious(follows)).toMatch(/The video before this one/);
    expect(voiceFor("ne")?.voice).toBe("edge");
  });
});
