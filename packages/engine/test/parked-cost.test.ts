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
import { emptyStages, getJob, saveJob } from "../src/store";
import type { Job } from "../src/types";

it("adds what a run spends after parking to what it had already spent", async () => {
  const dir = path.join(ROOT, "projects/p");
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
    id: "parked-1", slug: "p", status: "running", createdAt: "2026-01-01T00:00:00Z",
    projectDir: "projects/p", stages: emptyStages(), resume: true, interactive: false,
    costUsd: 5, numTurns: 12, stageCosts: { script: 1, check: 4 },
    spec: {
      prompt: "p", workflow: "general-video", aspect: "9:16", seconds: 25, destination: "web",
      language: "en", narration: false, captions: false, music: false,
    },
  } as Job;
  await saveJob(job);
  await runJob(job);
  const after = await getJob(job.id);
  expect(after).toMatchObject({ status: "succeeded", costUsd: 5.25, numTurns: 12, stageCosts: { script: 1, check: 4.25 } });
});
