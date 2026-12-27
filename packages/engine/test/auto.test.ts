import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));
vi.mock("../src/notify", () => ({ notify: () => {} }));

import { ownAnswer, switchToAuto } from "../src/auto";
import { ROOT } from "../src/config";
import { askLength, runReviewGate, studioTools, type InteractContext } from "../src/interact";
import { approvedLook } from "../src/look";
import { getJob, readAnswer, readEvents, saveJob, touchViewer, writeAnswer } from "../src/store";
import { canGoAuto, type Interaction, type Job } from "../src/types";

afterAll(() => fs.rmSync(ROOT, { recursive: true, force: true }));

let n = 0;
const make = (over: Partial<Job> = {}) => {
  const id = `auto-${n++}`;
  return saveJob({
    id, slug: id, status: "running", createdAt: "2026-01-01T00:00:00Z", projectDir: `projects/${id}`, stages: [],
    interactive: true, spec: { seconds: 25, workflow: "general-video", interactive: true }, ...over,
  } as Job);
};
const review = (stage = "script"): Interaction => ({ id: "r1", kind: "checkpoint", askedAt: "", stage, summary: "s" });
const question: Interaction = {
  id: "q1", kind: "question", askedAt: "",
  questions: [{ header: "Hero", question: "Which hero?", options: [{ label: "A", description: "" }, { label: "B", description: "" }] }],
};
const ctx = (): InteractContext => ({ signal: new AbortController().signal, abort: vi.fn(), parked: null });
const messages = async (id: string) => (await readEvents(id)).events.map((e) => e.message);
const until = async (ok: () => Promise<unknown>) => {
  while (!(await ok())) await new Promise((r) => setTimeout(r, 10));
};

describe("canGoAuto", () => {
  it("is for live runs that ask, and not for story worlds", async () => {
    expect(canGoAuto(await make())).toBe(true);
    expect(canGoAuto(await make({ interactive: undefined }))).toBe(true);
    expect(canGoAuto(await make({ interactive: false }))).toBe(false);
    expect(canGoAuto(await make({ status: "succeeded" }))).toBe(false);
    expect(canGoAuto(await make({ kind: "world" }))).toBe(false);
  });
});

describe("switchToAuto", () => {
  it("refuses a finished run and leaves its record alone", async () => {
    const job = await make({ status: "succeeded" });
    await expect(switchToAuto(job.id)).rejects.toThrow(/cannot be switched/);
    expect((await getJob(job.id))?.interactive).toBe(true);
  });

  it("puts a parked run back on the queue, its review approved", async () => {
    const job = await make({ status: "awaiting-input", pending: review() });
    const after = await switchToAuto(job.id);
    expect(after).toMatchObject({ status: "queued", resume: true, interactive: false });
    expect(after.pending).toBeUndefined();
    expect(after.answered?.[0]?.answer).toMatchObject({ decision: "approve", automatic: true });
  });

  it("keeps the frames a parked look check was showing", async () => {
    const job = await make({ status: "awaiting-input", pending: review("look") });
    const frames = path.join(ROOT, job.projectDir, "compositions/frames");
    fs.mkdirSync(frames, { recursive: true });
    fs.writeFileSync(path.join(frames, "01-a.html"), "");
    await switchToAuto(job.id);
    expect(approvedLook(path.join(ROOT, job.projectDir))).toEqual(["01-a"]);
  });

  it("does not write over an answer the person has just sent", async () => {
    const job = await make({ pending: review() });
    await writeAnswer(job.id, { id: "r1", answeredAt: "", decision: "revise", notes: "Shorter." });
    await switchToAuto(job.id);
    expect(await readAnswer(job.id, "r1")).toMatchObject({ decision: "revise", notes: "Shorter." });
  });

  it("keeps the brief's length", async () => {
    const pending: Interaction = {
      id: "l1", kind: "question", askedAt: "", proposedSeconds: 40,
      questions: [{ header: "Length", question: "?", options: [{ label: "Keep 40s", description: "" }, { label: "Fit 25s", description: "" }] }],
    };
    const job = await make({ status: "awaiting-input", pending });
    expect((await switchToAuto(job.id)).spec.seconds).toBe(25);
  });

  it("gives every question an answer", () => {
    expect(ownAnswer({ ...question, questions: [...question.questions!, ...question.questions!] }).answers).toHaveLength(2);
  });
});

describe("a run that is switched", () => {
  const gate = (id: string, c = ctx()) =>
    runReviewGate({ jobId: id, ctx: c, projectDir: path.join(ROOT, "none"), stage: "script", summary: "s" });

  it("goes past the review it was waiting at", async () => {
    const job = await make();
    const c = ctx();
    await touchViewer(job.id); // somebody is there, so it waits
    const waiting = gate(job.id, c);
    await until(async () => (await getJob(job.id))?.pending);
    await switchToAuto(job.id);
    expect((await waiting).approved).toBe(true);
    expect(c.abort).not.toHaveBeenCalled();
    expect((await getJob(job.id))?.pending).toBeUndefined();
    expect(await messages(job.id)).toContain("Carried on without your review.");
    expect(await messages(job.id)).not.toContain("Approved: script");
  });

  it("opens no review and asks no length after that", async () => {
    const job = await make();
    await switchToAuto(job.id);
    expect((await gate(job.id)).approved).toBe(true);
    expect((await askLength(job.id, ctx(), { actual: 40, target: 25 })).seconds).toBeNull();
    expect((await getJob(job.id))?.pending).toBeUndefined();
    expect((await getJob(job.id))?.answered).toBeUndefined();
  });

  it("hands the agent's question back to it", async () => {
    const job = await make();
    await switchToAuto(job.id);
    const server = studioTools(job.id, ctx(), ROOT) as unknown as {
      instance: { _registeredTools: Record<string, { handler: (a: unknown, b: unknown) => Promise<{ content: { text: string }[] }> }> };
    };
    const said = await server.instance._registeredTools.ask_user!.handler({ questions: question.questions }, {});
    expect(said.content[0]!.text).toMatch(/Decide this yourself/);
    expect(await messages(job.id)).toContain("Decided without you: Which hero?");
  });
});
