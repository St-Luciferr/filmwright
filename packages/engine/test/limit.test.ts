import { describe, expect, it } from "vitest";
import { isUsageLimit, limitReset, resumeAt, waitUntil } from "../src/limit";

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

describe("a usage limit", () => {
  it("is told from the agent talking about one", () => {
    expect(isUsageLimit("You've hit your 5-hour limit · resets 12:45am (Asia/Kathmandu)")).toBe(true);
    expect(isUsageLimit("You’ve hit your weekly limit · resets Dec 28, 3pm (UTC)")).toBe(true);
    expect(isUsageLimit("You've hit your limit · resets 3pm (UTC)")).toBe(true);
    expect(isUsageLimit("The search hit its limit, so I used MusicGen.")).toBe(false);
    expect(isUsageLimit("")).toBe(false);
  });

  it("says when it resets, in its own time zone", () => {
    const now = Date.parse("2026-12-24T17:19:00Z"); // 23:04 in Kathmandu
    expect(iso(limitReset("resets 12:45am (Asia/Kathmandu)", now))).toBe("2026-12-24T19:00:00.000Z");
    expect(iso(limitReset("resets 6pm (UTC)", now))).toBe("2026-12-24T18:00:00.000Z");
    expect(iso(limitReset("resets Dec 28, 3pm (UTC)", now))).toBe("2026-12-28T15:00:00.000Z");
    expect(iso(limitReset("resets Jan 2 at 9:30am (UTC)", now))).toBe("2027-01-02T09:30:00.000Z");
  });

  it("does not wait a day for a reset that has only just passed", () => {
    const now = Date.parse("2026-12-24T18:02:00Z");
    expect(limitReset("resets 6pm (UTC)", now)).toBe(now);
  });

  it("tries again in a while when the message names no time", () => {
    expect(resumeAt("You've hit your limit", 0)).toEqual({ at: 15 * 60_000, known: false });
    expect(limitReset("resets 6pm (Not/AZone)")).toBeNull();
  });

  it("stops waiting when the run is cancelled", async () => {
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 20);
    expect(await waitUntil(Date.now() + 60_000, abort.signal)).toBe(false);
    expect(await waitUntil(Date.now() - 1, new AbortController().signal)).toBe(true);
  });
});
