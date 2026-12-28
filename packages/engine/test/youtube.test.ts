import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import { ROOT } from "../src/config";
import { parseSpec } from "../src/create";
import { postCopyPrompt } from "../src/post-copy";
import { ThumbnailError, drawThumbnail, lookPicture, parseThumbnail } from "../src/thumbnail";
import type { Job, PostCopy, VideoSpec } from "../src/types";
import { forYouTube, parseYouTube, scenesOf, youTubeDescription, youTubePrompt, type Scene } from "../src/youtube";
// @ts-expect-error - a plain script, outside the packages.
import { findBrowser } from "../../../scripts/lib/browser.mjs";

afterAll(() => fs.rmSync(ROOT, { recursive: true, force: true }));

const spec = (over: Partial<VideoSpec> = {}): VideoSpec => ({ ...parseSpec({ prompt: "Why the sky is blue", aspect: "16:9", destination: "youtube" }), ...over });
const neo = { worldId: "w", name: "neo", about: "", list: [{ name: "shocked", about: "Hands on his cheeks" }] };
const scenes: Scene[] = [0, 20, 26, 60, 95].map((start, i, all) => ({ start, duration: (all[i + 1] ?? 100) - start, name: `Scene ${i + 1}`, said: "Words." }));
const post = (over: Partial<PostCopy> = {}): PostCopy => ({ title: "T", caption: "What it is.", hashtags: ["#sky"], createdAt: "", costUsd: 0, ...over });

describe("what the model is asked", () => {
  it("has the YouTube part only for YouTube", () => {
    expect(forYouTube({ destination: "youtube-shorts" })).toBe(true);
    expect(forYouTube({ destination: "web" })).toBe(false);
    const job = { spec: spec() } as Job;
    expect(postCopyPrompt(job, "script")).not.toContain("<scenes>");
    expect(postCopyPrompt(job, "script", scenes)).toContain("3. 0:26 Scene 3 | says: Words.");
  });

  it("asks a Short for no chapters or thumbnails, and offers the expressions there are", () => {
    const short = youTubePrompt(spec({ aspect: "9:16" }), scenes);
    expect(short).toContain("- chapters: none");
    expect(short).toContain("- thumbnails: none");
    expect(youTubePrompt(spec({ character: neo }), scenes)).toContain("shocked: Hands on his cheeks");
  });
});

describe("what comes back", () => {
  const chapters = (...asked: [number, string][]) => parseYouTube({ chapters: asked.map(([scene, title]) => ({ scene, title })) }, spec(), scenes).chapters;

  it("has chapters YouTube will show: from 0:00, three or more, ten seconds each", () => {
    // Scene 3 starts 6 seconds after scene 2, and scene 5 lasts only 5.
    expect(chapters([4, "Later <b>"], [2, "Then"], [1, "Start"], [3, "Too soon"], [5, "Too short"], [9, "Nowhere"])).toEqual([
      { at: 0, title: "Start" }, { at: 20, title: "Then" }, { at: 60, title: "Later b" },
    ]);
    expect(chapters([2, "A"], [4, "B"])).toEqual([]);
    expect(chapters([2, "A"], [3, "B"], [4, "C"]).map((c) => c.at)).toEqual([0, 26, 60]);
  });

  it("keeps to the limits, to known expressions and to colours that can be read", () => {
    const copy = parseYouTube(
      {
        titles: ["Good <one>", "Good one", 3],
        tags: ["#sky, blue", "sky  blue", ...Array.from({ length: 60 }, (_, i) => `a long tag number ${i}`)],
        thumbnails: [{ words: "one two three four five", scene: 2, look: "shocked" }, { words: "Hi", scene: 99, look: "../../x" }, { words: " ", scene: 1, look: "" }],
        ground: "#101010",
        accent: "#181818",
      },
      spec({ character: neo }),
      scenes,
    );
    expect(copy.titles).toEqual(["Good one"]);
    expect(copy.tags[0]).toBe("sky blue");
    expect(copy.tags.join(",").length).toBeLessThanOrEqual(500);
    expect(copy.thumbnails).toEqual([{ words: "one two three four", at: 24.2, look: "shocked" }, { words: "Hi", at: 14 }]);
    expect([copy.ground, copy.accent]).toEqual(["#0b1220", "#ffc21a"]);
    expect(parseYouTube(undefined, spec(), []).chapters).toEqual([]);
  });

  it("makes one description, and never cuts the credits off it", () => {
    const youtube = { titles: [], tags: [], thumbnails: [], ground: "", accent: "", chapters: [{ at: 0, title: "Start" }, { at: 61, title: "Next" }, { at: 3700, title: "End" }] };
    expect(youTubeDescription(post({ youtube }), ['"Beauty Flow" by Kevin MacLeod'])).toBe(
      'What it is.\n\n0:00 Start\n1:01 Next\n1:01:40 End\n\nCredits\n"Beauty Flow" by Kevin MacLeod\n\n#sky',
    );
    const long = youTubeDescription(post({ caption: "a".repeat(9000) }), ["The credit"]);
    expect(long.length).toBeLessThanOrEqual(5000);
    expect(long).toContain("The credit");
  });
});

it("reads each scene with what it shows and says", () => {
  const dir = path.join(ROOT, "projects", "sky");
  fs.mkdirSync(path.join(dir, "assets/voice"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".media"), { recursive: true });
  const clip = (n: number, start: number) => `<div data-composition-id="0${n}" data-composition-src="compositions/frames/0${n}.html" data-start="${start}" data-duration="10"></div>`;
  fs.writeFileSync(path.join(dir, "index.html"), `${clip(1, 0)}${clip(2, 10)}<audio src="assets/voice/01.wav" data-start="10.3" data-duration="3"></audio>`);
  fs.writeFileSync(path.join(dir, "assets/voice/01.wav"), "sound");
  fs.writeFileSync(path.join(dir, ".media/free-media.jsonl"), JSON.stringify({ file: "assets/voice/01.wav", voice: "am_liam", text: "Look up." }));
  fs.writeFileSync(path.join(dir, "STORYBOARD.md"), "# B\n\n## Frame 02 — The sky\n\n- src: compositions/frames/02.html\n- scene: Real sky\n");
  expect(scenesOf(dir)).toEqual([
    { start: 0, duration: 10, name: "01", shows: undefined, said: "" },
    { start: 10, duration: 10, name: "Frame 02 — The sky", shows: "Real sky", said: "Look up." },
  ]);

  // An older video, whose voice kept no words.
  fs.rmSync(path.join(dir, ".media/free-media.jsonl"));
  fs.mkdirSync(path.join(dir, "compositions"));
  const cue = { id: "c", start: 11, end: 12, text: "Look down.", words: [{ id: "w", text: "Look", start: 11, end: 12 }] };
  fs.writeFileSync(path.join(dir, "compositions/captions.html"), `<script>var GROUPS = ${JSON.stringify([cue])};</script>`);
  expect(scenesOf(dir).map((s) => s.said)).toEqual(["", "Look down."]);
});

describe("a thumbnail", () => {
  const link = (over: Record<string, string> = {}) =>
    new URLSearchParams({ layout: "beside", words: " It's  just <b>guessing ", at: "0.5", ground: "#071426", accent: "#ffb81c", look: "shocked", ...over });

  it("is asked for in a link that is checked", () => {
    expect(parseThumbnail(link())).toEqual({ layout: "beside", words: "It's just <b>guessing", at: 0.5, ground: "#071426", accent: "#ffb81c", look: "shocked" });
    const bad: Record<string, string>[] = [{ layout: "x" }, { words: " " }, { words: "a b c d e" }, { words: "a".repeat(41) }, { at: "-1" }, { at: "x" }, { accent: "red" }, { ground: "#fff;}" }];
    for (const b of bad) expect(() => parseThumbnail(link(b)), JSON.stringify(b)).toThrow(ThumbnailError);
  });

  it("uses only the pictures of the video's own character", () => {
    const dir = path.join(ROOT, "projects", "neo");
    fs.mkdirSync(path.join(dir, "assets/character/neo/waist"), { recursive: true });
    fs.writeFileSync(path.join(dir, "assets/character/neo/waist/shocked.png"), "");
    const job = { spec: spec({ character: neo }) };
    expect(lookPicture(dir, job, "shocked")).toMatch(/shocked\.png$/);
    expect(lookPicture(dir, job, "../../../secret")).toBeNull();
    expect(lookPicture(dir, { spec: spec() }, "shocked")).toBeNull();
  });

  it.skipIf(!findBrowser())("is drawn wide and small enough to upload", async () => {
    fs.symlinkSync(path.resolve(__dirname, "../../../scripts"), path.join(ROOT, "scripts"));
    const dir = path.join(ROOT, "projects", "drawn");
    fs.mkdirSync(dir, { recursive: true });
    const video = path.join(dir, "v.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=s=640x360:d=1", "-pix_fmt", "yuv420p", video]);
    const job = { videoPath: path.relative(ROOT, video), spec: spec() } as Job;
    const { look: _, ...plan } = parseThumbnail(link());
    const picture = await drawThumbnail(job, dir, plan);
    const out = path.join(dir, "t.jpg");
    fs.writeFileSync(out, picture);
    expect(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", out], { encoding: "utf8" }).trim()).toBe("1920,1080");
    expect(picture.length).toBeLessThan(2_000_000);
    await expect(drawThumbnail(job, dir, { ...plan, at: 50 })).rejects.toThrow(/no picture at that moment/);
  }, 60_000);
});
