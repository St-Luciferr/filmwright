import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));
import { captionPlace, captionPosition, textAreaFor } from "../src/caption-place";
import { holdCaptionsClear, parseCheckReport } from "../src/check";
import { createJob, createRevision, parseSpec } from "../src/create";
import { judgePrompt } from "../src/judge";

const phone = { aspect: "9:16", destination: "tiktok", phoneSafe: true, captions: true } as const;

describe("where captions go", () => {
  it("lifts them clear of the apps on a phone video, and nowhere else", () => {
    expect(captionPlace(phone)).toBe("phone");
    expect(captionPosition(phone)).toContain("between y = 1040px and y = 1248px");
    expect(captionPlace({ ...phone, captions: false })).toBe(false);
    expect(captionPlace({ ...phone, destination: "web" })).toBe("bottom");
    expect(captionPlace({ ...phone, aspect: "16:9", destination: "youtube-shorts" })).toBe("bottom");
    expect(captionPosition({ ...phone, aspect: "16:9" })).toBe("keep the text below y = 896px");
  });

  it("gives the frames the room above the captions, or all of the clear area", () => {
    expect(textAreaFor(phone)).toContain("between y = 288px and y = 1040px");
    expect(textAreaFor({ ...phone, captions: false })).toContain("between y = 288px and y = 1248px");
    expect(judgePrompt([], "1080x1920", "phone")).toContain("54% to 65%");
  });

  it("leaves a video laid out the old way alone when it is revised", async () => {
    const job = await createJob(parseSpec({ prompt: "x", destination: "tiktok" }));
    expect(captionPlace(job.spec)).toBe("phone");
    const { phoneSafe: _, ...old } = job.spec;
    const note = { id: "n", createdAt: "", text: "bigger title" };
    const revised = await createRevision({ ...job, status: "succeeded", projectDir: "projects/old", spec: old, videoPath: "v.mp4" }, [note]);
    expect(captionPlace(revised.spec)).toBe("bottom");
  });
});

describe("holdCaptionsClear", () => {
  const report = (sourceFile: string, edges: string) =>
    holdCaptionsClear(
      parseCheckReport({
        ok: true,
        layout: {
          errorCount: 0,
          warningCount: 1,
          findings: [{ code: "outside_safe_zone", severity: "warning", sourceFile, message: `<div> "a (b" is outside the safe area: ${edges}.` }],
        },
      }),
    );

  it("fails captions an app would cover", () => {
    const r = report("compositions/captions.html", "TikTok (right and bottom edges), YouTube Shorts (bottom edge)");
    expect([r.ok, r.errors, r.warnings, r.findings[0]!.severity]).toEqual([false, 1, 0, "error"]);
  });

  it("leaves the sides, and the frames, as warnings", () => {
    expect(report("compositions/captions.html", "TikTok (left and right edges)").ok).toBe(true);
    expect(report("compositions/frames/01.html", "TikTok (bottom edge)").ok).toBe(true);
  });
});
