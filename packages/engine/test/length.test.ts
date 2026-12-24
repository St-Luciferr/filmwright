import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import { ROOT } from "../src/config";
import { decidedLength, lengthQuestion, offLength, syncBriefLength } from "../src/length";
import { buildBrief } from "../src/prompt";
import type { Interaction, VideoSpec } from "../src/types";

const ask = (actual: number): Interaction => ({ id: "q", kind: "question", askedAt: "", ...lengthQuestion(actual, 9) });
const decide = (words: string, actual = 30.5) =>
  decidedLength(ask(actual), { id: "q", answeredAt: "", answers: [words] });

describe("decidedLength", () => {
  it("reads both options and a typed length", () => {
    expect(decide("Keep 30.5s")).toBe(31);
    expect(decide("Fit 9s")).toBeNull();
    expect(decide("make it 20 seconds")).toBe(20);
    expect(decide("drop the second scene")).toBeNull();
  });
  it("opens the length rather than store one no request could have", () => {
    expect(decide("Keep 400s", 400)).toBe("auto");
  });
  it("ignores questions that are not about length", () => {
    expect(decidedLength({ id: "q", kind: "question", askedAt: "" }, { id: "q", answeredAt: "", answers: ["20s"] })).toBeNull();
  });
});

describe("syncBriefLength", () => {
  it("rewrites both places the brief states it, and nothing else", () => {
    const spec = {
      prompt: "A 9s clip", workflow: "general-video", aspect: "9:16", seconds: 9, destination: "tiktok",
      language: "en", narration: true, captions: true, music: true,
    } as VideoSpec;
    const file = path.join(ROOT, "BRIEF.md");
    fs.writeFileSync(file, buildBrief(spec));
    expect(syncBriefLength(ROOT, 31)).toBe(true);
    expect(fs.readFileSync(file, "utf8")).toBe(buildBrief({ ...spec, seconds: 31 }));
    expect(syncBriefLength(ROOT, 31)).toBe(false);
    syncBriefLength(ROOT, "auto");
    expect(fs.readFileSync(file, "utf8")).toBe(buildBrief({ ...spec, seconds: "auto" }));
  });
});

it("never faults an open length", () => {
  expect(offLength(300, "auto")).toBe(false);
  expect(offLength(30.5, 9)).toBe(true);
  expect(offLength(10.9, 9)).toBe(false);
});
