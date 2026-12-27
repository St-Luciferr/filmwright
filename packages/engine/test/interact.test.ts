import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));
const answer = vi.fn();
const events: string[] = [];
vi.mock("../src/store", () => ({
  appendEvent: async (_id: string, e: { message: string }) => void events.push(e.message),
  clearPending: async () => {},
  getJob: async () => null,
  readAnswer: (...a: unknown[]) => answer(...a),
  recordAnswered: async () => {},
  setPending: async () => {},
  viewerActiveWithin: async () => false,
}));
const run = vi.fn();
vi.mock("../src/render", () => ({ runCommand: (...a: unknown[]) => run(...a) }));

import { ROOT } from "../src/config";
import { runReviewGate, type InteractContext } from "../src/interact";

const clock = { pause: vi.fn(), resume: vi.fn() };
const ctx = (signal = new AbortController().signal): InteractContext => ({
  signal, abort: () => {}, parked: null, clock,
});
let n = 0;
function project(capturedAtMs: number) {
  const dir = path.join(ROOT, `gate-${n++}`);
  fs.mkdirSync(path.join(dir, "storyboard"), { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), "<div></div>");
  fs.writeFileSync(
    path.join(dir, "storyboard/manifest.json"),
    JSON.stringify({ capturedAt: "", capturedAtMs, frames: [] }),
  );
  return dir;
}

beforeEach(() => {
  events.length = 0;
  for (const f of [answer, run, clock.pause, clock.resume]) f.mockReset();
  answer.mockResolvedValue({ decision: "approve" });
});

describe("runReviewGate", () => {
  const gate = (projectDir: string, signal?: AbortSignal) =>
    runReviewGate({ jobId: "j", ctx: ctx(signal), projectDir, stage: "pre-render", summary: "s" });

  it("stops the run clock while the person decides", async () => {
    expect((await gate(project(Date.now() + 60_000))).approved).toBe(true);
    expect(clock.pause).toHaveBeenCalledOnce();
    expect(clock.resume).toHaveBeenCalledOnce();
  });

  it("restarts the clock when the wait ends in an error too", async () => {
    await expect(gate(project(Date.now() + 60_000), AbortSignal.abort())).rejects.toThrow(/cancelled/);
    expect(clock.resume).toHaveBeenCalledOnce();
  });

  it("reuses stills that are still current instead of capturing again", async () => {
    await gate(project(Date.now() + 60_000));
    expect(run).not.toHaveBeenCalled();
    expect(events.join()).toMatch(/stills are current/);
  });

  it("captures when they are not", async () => {
    await gate(project(0));
    expect(events.join()).toMatch(/Capturing frame stills/);
  });
});
