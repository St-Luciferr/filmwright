import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import type { CaptionCue } from "../src/captions";
import { desktopCommand } from "../src/notify";
import { parsePostCopy } from "../src/post-copy";
import { subtitles } from "../src/publish";

const cue = (start: number, end: number, text: string): CaptionCue => ({ id: "c", start, end, text, words: [] });

describe("subtitles", () => {
  const cues = [cue(0, 1.5, "Hello\n\nthere"), cue(1.5, 1.5, "zero length"), cue(3661.0406, 3662, "a --> b <i> & c")];
  it("writes SRT", () => {
    expect(subtitles(cues, "srt")).toBe(
      "1\n00:00:00,000 --> 00:00:01,500\nHello there\n\n2\n01:01:01,041 --> 01:01:02,000\na → b <i> & c\n",
    );
  });
  it("writes VTT, with markup escaped", () => {
    expect(subtitles(cues, "vtt")).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello there\n\n01:01:01.041 --> 01:01:02.000\na → b &lt;i> &amp; c\n",
    );
  });
});

it("joins word-by-word cues into lines that end with the sentence, a pause, or the row", () => {
  const words = [cue(0.24, 0.88, "Maybe I"), cue(0.88, 1.28, "don't need"), cue(1.28, 2, "to study more."), cue(2, 3, "I need"), cue(4, 5, "a plan")];
  expect(subtitles(words, "srt").match(/^[A-Za-z].*$/gm)).toEqual(["Maybe I don't need to study more.", "I need", "a plan"]);
  const long = Array.from({ length: 12 }, (_, i) => cue(i * 0.3, i * 0.3 + 0.3, "several words"));
  expect(Math.max(...subtitles(long, "srt").split("\n").map((l) => l.length))).toBeLessThanOrEqual(64);
});

describe("parsePostCopy", () => {
  it("cleans hashtags and refuses an answer with no caption", () => {
    expect(parsePostCopy({ title: " T ", caption: "C", hashtags: ["#MECEE", "MECEE", "two words", "नेपाल", 4, "#"] })).toEqual({
      title: "T", caption: "C", hashtags: ["#MECEE", "#twowords", "#नेपाल"],
    });
    expect(parsePostCopy({ title: "T", caption: " ", hashtags: [] })).toBeNull();
    expect(parsePostCopy(undefined)).toBeNull();
  });
});

describe("desktopCommand", () => {
  it("cannot be steered by a title, and escapes markup", () => {
    const { args } = desktopCommand({ title: "--action=x", body: "a <b> & c" }, "linux")!;
    expect(args.indexOf("--")).toBeLessThan(args.indexOf("--action=x"));
    expect(args.at(-1)).toBe("a &lt;b&gt; &amp; c");
    expect(desktopCommand({ title: "t", body: "b" }, "win32")).toBeNull();
  });
});
