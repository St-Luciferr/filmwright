import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));
const render = vi.hoisted(() => ({ result: { ok: true } as { ok: boolean; output?: string; error?: string } }));
vi.mock("../src/render", () => ({ getRenderer: () => ({ name: "test", render: async () => render.result }) }));

import { ROOT } from "../src/config";
import { createJob, createRenderJob, parseSpec } from "../src/create";
import { attachContext, createKit, deleteKit, kitSection, updateKit } from "../src/kits";
import { PROJECT_LOGO, cornerBox, logoFile, placeLogo, renderVideo } from "../src/logo";
import { buildBrief } from "../src/prompt";
import { updateJob } from "../src/store";
import type { VideoSpec } from "../src/types";

const ff = (...args: string[]) => spawnSync("ffmpeg", ["-v", "error", "-y", ...args]);
const png = (colour: string, size = "300x100") => {
  const file = path.join(ROOT, `${colour}.png`);
  ff("-f", "lavfi", "-i", `color=${colour}:s=${size}`, "-frames:v", "1", file);
  return `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;
};
const spec = (over: Record<string, unknown>) => ({ workflow: "general-video", ...over }) as unknown as VideoSpec;
const nobody = async () => null;
const video = (name: string, size: string) => {
  const file = path.join(ROOT, name);
  ff("-f", "lavfi", "-i", `color=blue:s=${size}:d=1:r=10`, "-f", "lavfi", "-i", "sine=d=1", "-shortest", "-pix_fmt", "yuv420p", file);
  return file;
};
/** The colour at a point, `at` seconds in. */
const pixel = (file: string, at: number, x: number, y: number) =>
  [...spawnSync("ffmpeg", ["-v", "error", "-ss", String(at), "-i", file, "-frames:v", "1", "-vf", `format=rgb24,crop=1:1:${x}:${y}`, "-f", "rawvideo", "-"]).stdout];
const audio = (file: string) => spawnSync("ffmpeg", ["-v", "error", "-i", file, "-map", "0:a", "-c", "copy", "-f", "md5", "-"], { encoding: "utf8" }).stdout;

describe("a kit's logo", () => {
  it("is kept, changed and removed with the kit", async () => {
    const kit = await createKit({ name: "Acme", logo: png("red") });
    expect(logoFile(kit.logo)).not.toBeNull();
    expect(kit.watermark).toBe(true);
    expect((await updateKit(kit.id, { name: "Acme 2" }))?.logo).toBe(kit.logo);
    expect((await updateKit(kit.id, { watermark: false }))?.watermark).toBe(false);
    const changed = await updateKit(kit.id, { logo: png("green") });
    expect(changed?.logo).not.toBe(kit.logo);
    expect((await updateKit(kit.id, { logo: null }))?.logo).toBeUndefined();
    // A video made with the first one still has it.
    expect(logoFile(kit.logo)).not.toBeNull();
  });

  it("refuses what is not a usable picture, and an id that is a path", async () => {
    const broken = Buffer.from(png("red").split(",")[1]!, "base64").subarray(0, 60).toString("base64");
    for (const logo of ["../../etc/passwd", "data:image/svg+xml;base64,AAAA", "data:image/png;base64,aGVsbG8=", `data:image/png;base64,${broken}`]) {
      await expect(createKit({ name: "Bad", logo })).rejects.toThrow(/PNG/);
    }
    await expect(createKit({ name: "Big", logo: png("white", "5000x10") })).rejects.toThrow(/too large/);
    expect(logoFile("../kits/x")).toBeNull();
  });

  it("reaches the video only when asked for, and outlives the kit", async () => {
    const kit = await createKit({ name: "Acme", logo: png("red") });
    const plain = await attachContext(parseSpec({ prompt: "p" }), { kitId: kit.id }, nobody);
    expect(plain.watermark).toBeUndefined();
    expect(buildBrief(plain)).toContain(PROJECT_LOGO);
    expect(buildBrief(plain)).not.toContain("bottom right corner");

    const marked = await attachContext(parseSpec({ prompt: "p" }), { kitId: kit.id, watermark: true }, nobody);
    expect(marked.watermark).toBe(kit.logo);
    expect(buildBrief(marked)).toMatch(/bottom right corner[\s\S]*Do not draw it/);
    // The browser cannot name a file, and a kit without a logo has none to show.
    expect(parseSpec({ prompt: "p", watermark: "x" })).not.toHaveProperty("watermark");
    const bare = await createKit({ name: "No logo" });
    expect(await attachContext(parseSpec({ prompt: "p" }), { kitId: bare.id, watermark: true }, nobody)).not.toHaveProperty("watermark");

    await deleteKit(kit.id);
    const dir = path.join(ROOT, "projects/one");
    placeLogo(dir, marked.kit?.logo);
    expect(fs.existsSync(path.join(dir, PROJECT_LOGO))).toBe(true);
    expect(kitSection({ aspect: "9:16", watermark: marked.watermark })).toContain("Do not draw it");
  });
});

describe("the logo in the corner", () => {
  it.each([["1080x1920", 1080, 1920], ["1920x1080", 1920, 1080]])("is there from the first frame to the last at %s", async (size, w, h) => {
    const kit = await createKit({ name: "Acme", logo: png("red") });
    const file = video(`v-${size}.mp4`, size);
    const sound = audio(file);
    const lines: string[] = [];
    render.result = { ok: true, output: file };
    await renderVideo(ROOT, spec({ watermark: kit.logo, keepLoudness: true }), (l) => lines.push(l), new AbortController().signal);
    expect(lines.join()).toMatch(/Added the logo/);
    const box = cornerBox(w, h);
    for (const at of [0, 0.5, 0.9]) {
      const [r, , b] = pixel(file, at, w - box.margin - 20, h - box.margin - 20);
      expect(r).toBeGreaterThan(180);
      expect(b).toBeLessThan(80);
      expect(pixel(file, at, w - box.margin + 6, h - box.margin + 6)[2]).toBeGreaterThan(200);
      expect(pixel(file, at, 40, h - 60)[2]).toBeGreaterThan(200);
    }
    expect(audio(file)).toBe(sound);
    const frames = spawnSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", file], { encoding: "utf8" }).stdout;
    expect(frames.trim()).toBe("10");
    expect(fs.readdirSync(ROOT).filter((f) => f.startsWith(".logo"))).toEqual([]);
  }, 30_000);

  it("leaves a video alone when it has none, and keeps the video when it fails", async () => {
    const file = video("plain.mp4", "320x240");
    const before = fs.readFileSync(file);
    render.result = { ok: true, output: file };
    const lines: string[] = [];
    await renderVideo(ROOT, spec({ keepLoudness: true }), (l) => lines.push(l), new AbortController().signal);
    expect(lines).toEqual([]);
    expect((await renderVideo(ROOT, spec({ watermark: "0".repeat(64), keepLoudness: true }), (l) => lines.push(l), new AbortController().signal)).ok).toBe(true);
    expect(lines.join()).toMatch(/could not be added/);
    expect(fs.readFileSync(file).equals(before)).toBe(true);
  });

  it("can be put on or taken off a finished video", async () => {
    const parent = await createJob(parseSpec({ prompt: "p" }));
    await updateJob(parent.id, (j) => {
      j.status = "succeeded";
      j.projectDir = "projects/one";
    });
    const job = (await createRenderJob({ ...parent, projectDir: "projects/one" }, "Logo", false, undefined, { ...parent.spec, watermark: "a" }));
    expect(job).toMatchObject({ kind: "render", spec: { watermark: "a", prompt: "p" } });
  });
});
