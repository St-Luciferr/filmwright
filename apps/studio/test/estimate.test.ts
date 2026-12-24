import type { Job } from "@filmwright/engine/types";
import { describe, expect, it } from "vitest";
import { estimate, samplesFrom } from "@/lib/estimate";

let n = 0;
const job = (over: Partial<Job> & { seconds?: number | "auto" }): Job =>
  ({
    id: String(n++), status: "succeeded", projectDir: "projects/a", costUsd: 4,
    createdAt: `2026-01-01T00:00:${String(n).padStart(2, "0")}Z`,
    startedAt: "2026-01-01T00:00:00Z", finishedAt: "2026-01-01T00:10:00Z",
    spec: { seconds: over.seconds ?? 30 }, ...over,
  }) as Job;

describe("samplesFrom", () => {
  it("charges a video for the attempts that failed first, and skips revisions", () => {
    expect(
      samplesFrom([
        job({ status: "failed", costUsd: 3 }),
        job({}),
        job({ revisionOf: "x", costUsd: 9 }),
        job({ kind: "render", costUsd: 0 }),
        job({ projectDir: "projects/never", status: "failed" }),
      ]),
    ).toEqual([{ seconds: 30, usd: 7, ms: 1_200_000 }]);
  });
});

describe("estimate", () => {
  const at = (seconds: number, usd: number) => ({ seconds, usd, ms: usd * 1000 });
  it("gives the middle half of videos of a similar length", () => {
    const samples = [at(30, 4), at(30, 6), at(25, 8), at(40, 10), at(30, 5), at(180, 40)];
    expect(estimate(samples, 30)).toEqual({ low: 5, high: 8, ms: 6000, runs: 5 });
  });
  it("says nothing from fewer than three", () => {
    expect(estimate([at(30, 4), at(30, 6), at(180, 40)], 30)).toBeNull();
    expect(estimate([at(30, 4), at(30, 6), at(180, 40)], "auto")?.runs).toBe(3);
  });
});
