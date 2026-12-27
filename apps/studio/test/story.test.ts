import type { Job, JobEvent, Stage } from "@filmwright/engine/types";
import { describe, expect, it } from "vitest";
import { asked, soundsLikeAgent, storyOf } from "../lib/story";

const job = (over: Partial<Job> = {}) => ({ spec: { prompt: "A short film." }, version: 1, ...over }) as Job;
const ALL: Stage[] = ["scaffold", "brief", "script", "storyboard"];
let minute = 0;
const ev = (kind: JobEvent["kind"], message: string, data?: object): JobEvent => ({
  at: new Date(Date.UTC(2026, 0, 1, 0, minute++)).toISOString(), kind, message, data: data as JobEvent["data"],
});
const stage = (...done: Stage[]) =>
  ev("stage", "x", { stages: ALL.map((s) => ({ stage: s, status: done.includes(s) ? "done" : "pending" })) });

describe("storyOf", () => {
  it("keeps the AI's words and the steps, and drops what the tools printed", () => {
    const items = storyOf(job({ stageCosts: { script: 0.5 } }), [
      ev("log", 'Starting "x"'), stage("scaffold", "brief"), ev("log", "Stage: script"), ev("tool", "Read — a"),
      ev("say", "Looking at your clips."), stage("scaffold", "brief", "script"), ev("log", "Rendering"),
    ]);
    expect(items.map((i) => ("text" in i ? i.text : i.label))).toEqual(["Looking at your clips.", "Script written"]);
    expect(items[1]).toMatchObject({ kind: "step", usd: 0.5, ms: 4 * 60_000 });
  });

  it("reads older runs, where everything was a log line", () => {
    const items = storyOf(job(), [
      ev("log", "Get started:"), stage("scaffold"), ev("log", "Stage: script"),
      ev("log", "`SCRIPT.md` is written."), ev("log", "[INFO] Launching browser"), ev("log", "`SCRIPT.md` is written."),
    ]);
    expect(items).toMatchObject([{ kind: "ai", text: "`SCRIPT.md` is written." }]);
  });

  it("puts the person's side in, and does not count their thinking as work", () => {
    const interaction = { kind: "checkpoint", stage: "script" };
    const items = storyOf(job(), [
      stage("scaffold"), ev("ask", "Review", { interaction }), ev("answer", "Changes requested at script: Shorter."),
      ev("answer", "Approved: script"), stage("scaffold", "script"), ev("steer", "Louder music"),
    ]);
    expect(items).toMatchObject([
      { kind: "question", text: "Please review the script." }, { kind: "you", text: "Shorter." },
      { kind: "you", text: "Approved the script." }, { kind: "step", ms: 60_000 }, { kind: "you", text: "Louder music" },
    ]);
  });
});

it("does not put an automatic run's own answers in your mouth", () => {
  expect(storyOf(job(), [ev("answer", "Carried on without your review.", { automatic: true })])).toMatchObject([
    { kind: "note", text: "Carried on without your review." },
  ]);
});

it("knows machine output from a sentence", () => {
  for (const line of ["  AGENTS.md", "@hf-progress {}", "◆  Rendering x", "> npx check", "Check: 0 error(s)", "\x1b[?25l│", "Lint", "Render capture: 0% (1/450)", "Downloading opencv.js (10.4 MB, once)…"]) {
    expect(soundsLikeAgent(line), line).toBe(false);
  }
  for (const line of ["The hands read well.", "**Through-line:** a", "I've written it.", "Layout is where I spent the time, because the two columns kept colliding with the caption band on small phones, and moving either one broke the other. I rebuilt it as one grid, then checked every frame again at phone size, and it holds everywhere now."]) {
    expect(soundsLikeAgent(line), line).toBe(true);
  }
});

it("says what each version was asked for", () => {
  expect(asked(job())).toBe("A short film.");
  expect(asked(job({ version: 2, appliedNotes: [{ id: "a", createdAt: "", text: "Bigger", timeSec: 2 }, { id: "b", createdAt: "", text: "Calmer" }] }))).toBe("At 2.0s: Bigger\nCalmer");
  expect(asked(job({ version: 2, kind: "render" }))).toBe("");
});
