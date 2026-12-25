import fs from "node:fs";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import type { TurnEnd } from "../src/agent";

const turns: Partial<TurnEnd>[] = [];
const pushed: string[] = [];
const seen: unknown[] = [];

vi.mock("../src/config", () => import("./helpers/tmp-config"));
vi.mock("../src/preflight", () => ({ missingTools: () => null }));
vi.mock("../src/editor", async () => ({
  ...(await vi.importActual<object>("../src/editor")),
  closeEditorForRun: async () => {},
}));
vi.mock("../src/check", () => ({ runCheck: async () => ({ ok: true, detail: "" }) }));
vi.mock("../src/judge", () => ({
  runJudge: async () => ({ ok: true, frames: [], costUsd: 0, detail: "" }),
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
vi.mock("../src/limit", async () => ({
  ...(await vi.importActual<object>("../src/limit")),
  waitUntil: async () => {
    seen.push((await getJob("limited"))?.waiting);
    return true;
  },
}));
vi.mock("../src/agent", async () => ({
  ...(await vi.importActual<object>("../src/agent")),
  // A session that plays the turns it is given, and stops when one throws.
  runAuthoringSession: async (opts: { maxUsd: number; input: { push(t: string): void }; onTurnEnd(t: TurnEnd): Promise<void> }) => {
    seen.push(opts.maxUsd);
    const push = opts.input.push.bind(opts.input);
    opts.input.push = (t) => (pushed.push(t), push(t));
    try {
      for (const t of turns) await opts.onTurnEnd({ ok: true, text: "", costUsd: 1, ...t });
      return { ok: true, text: "", costUsd: 1, numTurns: 1 };
    } catch (err) {
      return { ok: false, text: "", costUsd: 1, numTurns: 1, error: (err as Error).message };
    }
  },
}));

import { ROOT } from "../src/config";
import { runJob } from "../src/pipeline";
import { emptyStages, getJob, readEvents, saveJob } from "../src/store";
import type { Job } from "../src/types";

/** A project one instruction away from its render. */
async function revision(spec: object = {}): Promise<Job> {
  const dir = path.join(ROOT, "projects/p");
  fs.rmSync(dir, { recursive: true, force: true });
  const files: Record<string, string> = {
    "SCRIPT.md": "S".repeat(300),
    "STORYBOARD.md": `## Frame 01 — A\n- src: compositions/frames/01-a.html\n- duration: 25s\n${"x".repeat(300)}`,
    "compositions/frames/01-a.html": "<template></template>",
    "index.html": '<div data-composition-id="01-a" data-composition-src="compositions/frames/01-a.html" data-start="0" data-duration="25"></div>',
  };
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body);
  }
  const job = {
    id: "limited", slug: "p", status: "running", createdAt: "2026-01-01T00:00:00Z",
    projectDir: "projects/p", stages: emptyStages(), resume: true, interactive: false, version: 2,
    appliedNotes: [{ id: "n", createdAt: "2026-01-01T00:00:00Z", text: "Louder." }],
    spec: {
      prompt: "p", workflow: "general-video", aspect: "9:16", seconds: 25, destination: "web",
      language: "en", narration: false, captions: false, music: false, ...spec,
    },
  } as Job;
  await saveJob(job);
  return job;
}

beforeEach(() => {
  for (const list of [turns, pushed, seen]) list.length = 0;
});

it("pauses at the plan's limit and goes back to the same stage, instead of calling it done", async () => {
  const soon = new Date(Date.now() + 3_600_000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  turns.push({ text: `You've hit your 5-hour limit · resets ${soon.replace(" ", "")} (UTC)` }, { text: "Done." });
  await runJob(await revision());
  expect(seen).toEqual([25, { for: "limit", until: expect.any(String) }]);
  expect(pushed[0]).toMatch(/carry on from where you stopped/i);
  const after = await getJob("limited");
  expect(after).toMatchObject({ status: "succeeded" });
  expect(after?.waiting).toBeUndefined();
  const { events } = await readEvents("limited");
  expect(events.filter((e) => e.kind === "note").map((e) => e.message)).toEqual([
    expect.stringMatching(/paused/),
    expect.stringMatching(/has reset/),
  ]);
});

it("stops, resumable, at a limit that lasts for days", async () => {
  const later = new Date(Date.now() + 3 * 86_400_000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  turns.push({ text: `You've hit your weekly limit · resets ${later}, 3pm (UTC)` });
  await runJob(await revision());
  expect(await getJob("limited")).toMatchObject({ status: "failed", failure: { kind: "limit", resumable: true } });
});

it("stops at the spending limit the person set", async () => {
  turns.push({ ok: false, overBudget: true });
  await runJob(await revision({ maxUsd: 4 }));
  expect(seen).toEqual([4]);
  expect(await getJob("limited")).toMatchObject({
    status: "failed", costUsd: 1, failure: { kind: "budget", resumable: true, message: "Reached the $4 spending limit." },
  });
});
