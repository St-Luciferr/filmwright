import fs from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));
vi.mock("../src/preflight", () => ({ missingTools: () => null }));
vi.mock("../src/editor", async () => ({
  ...(await vi.importActual<object>("../src/editor")),
  closeEditorForRun: async () => {},
}));
vi.mock("../src/check", () => ({ runCheck: async () => ({ ok: true, detail: "" }) }));
vi.mock("../src/judge", () => ({
  runJudge: async () => ({ ok: true, frames: [], costUsd: 0.25, detail: "" }),
  judgeNotes: () => null,
}));
vi.mock("../src/render", () => ({
  renderStamp: (f: string | null) => f,
  getRenderer: () => ({
    render: async (dir: string) => {
      fs.mkdirSync(path.join(dir, "renders"), { recursive: true });
      fs.writeFileSync(path.join(dir, "renders/v.mp4"), "");
      return { ok: true, output: path.join(dir, "renders/v.mp4") };
    },
  }),
}));

import { ROOT } from "../src/config";
import { runJob } from "../src/pipeline";
import { switchToAuto } from "../src/auto";
import { emptyStages, getJob, saveJob, touchViewer } from "../src/store";
import type { Job } from "../src/types";

/** A run with everything made but the check and the render. */
async function ready(id: string, over: Partial<Job>): Promise<Job> {
  const dir = path.join(ROOT, "projects", id);
  const files: Record<string, string> = {
    "SCRIPT.md": "S".repeat(300),
    "STORYBOARD.md": `## Frame 01 — A\n- src: compositions/frames/01-a.html\n- duration: 25s\n${"x".repeat(300)}`,
    "compositions/frames/01-a.html": "<template></template>",
    "index.html":
      '<div data-composition-id="01-a" data-composition-src="compositions/frames/01-a.html" data-start="0" data-duration="25"></div>',
  };
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body);
  }
  const job = {
    id, slug: id, status: "running", createdAt: "2026-01-01T00:00:00Z",
    projectDir: `projects/${id}`, stages: emptyStages(), resume: true,
    spec: {
      prompt: "p", workflow: "general-video", aspect: "9:16", seconds: 25, destination: "web",
      language: "en", narration: false, captions: false, music: false,
    },
    ...over,
  } as Job;
  return saveJob(job);
}

it("adds what a run spends after parking to what it had already spent", async () => {
  const job = await ready("parked-1", { interactive: false, costUsd: 5, numTurns: 12, stageCosts: { script: 1, check: 4 } });
  await runJob(job);
  const after = await getJob(job.id);
  expect(after).toMatchObject({ status: "succeeded", costUsd: 5.25, numTurns: 12, stageCosts: { script: 1, check: 4.25 } });
});

it("renders by itself once the person leaves it at the last review", async () => {
  const job = await ready("left-1", { interactive: true });
  await touchViewer(job.id);
  const running = runJob(job);
  while (!(await getJob(job.id))?.pending) await new Promise((r) => setTimeout(r, 10));
  expect((await getJob(job.id))?.pending?.stage).toBe("pre-render");
  await switchToAuto(job.id);
  await running;
  const after = await getJob(job.id);
  expect(after).toMatchObject({ status: "succeeded", interactive: false });
  expect(after?.videoPath).toBeTruthy();
});
