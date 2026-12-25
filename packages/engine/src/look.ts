import fs from "node:fs";
import path from "node:path";
import type { ReviewOutcome } from "./interact";
import type { Job, Workflow } from "./types";

/**
 * The look check: two frames, built and shown before the rest are.
 *
 * A person used to approve the storyboard as text and first see a picture when
 * every frame was built. About 5 of the 18 changes asked for on finished videos
 * were about the look, and by then changing it meant building the video again.
 */
export const LOOK_FRAMES = 2;
/** Shorter videos are nearly built by the time two frames are. */
const MIN_FRAMES = 5;

/** The person's own footage is the look of these. A 3D story shows pictures with its storyboard. */
const FOOTAGE: Workflow[] = ["footage-edit", "talking-head", "testimonial"];

export const hasLookCheck = (job: Job): boolean =>
  Boolean(job.interactive ?? job.spec.interactive) && !FOOTAGE.includes(job.spec.workflow) && job.spec.workflow !== "story-3d";

type State = {
  /** The frames that were approved, by id. */
  approved?: string[];
  /** Answers already acted on, so one is not applied twice. */
  used?: string[];
};

const file = (projectDir: string) => path.join(projectDir, ".hyperframes", "look.json");

function read(projectDir: string): State {
  try {
    return JSON.parse(fs.readFileSync(file(projectDir), "utf8")) as State;
  } catch {
    return {};
  }
}

function write(projectDir: string, state: State): void {
  fs.mkdirSync(path.dirname(file(projectDir)), { recursive: true });
  fs.writeFileSync(file(projectDir), `${JSON.stringify(state, null, 2)}\n`);
}

const authored = (projectDir: string): string[] => {
  try {
    return fs
      .readdirSync(path.join(projectDir, "compositions", "frames"))
      .filter((f) => f.endsWith(".html"))
      .map((f) => f.slice(0, -5))
      .sort();
  } catch {
    return [];
  }
};

/** Whether there is nothing to check: approved already, too short, or past it. */
export function lookSettled(projectDir: string, planned: number | null): boolean {
  return (
    read(projectDir).approved !== undefined ||
    (planned ?? 0) < MIN_FRAMES ||
    authored(projectDir).length > LOOK_FRAMES
  );
}

/** Approved frames that are still on disk. */
export function approvedLook(projectDir: string): string[] {
  const there = authored(projectDir);
  return (read(projectDir).approved ?? []).filter((id) => there.includes(id));
}

export function approveLook(projectDir: string): void {
  write(projectDir, { ...read(projectDir), approved: authored(projectDir) });
}

/**
 * The answer given while the run was parked at this check, once.
 *
 * A run that parks ends, so its answer arrives on the job's record instead of
 * at the gate that asked.
 */
export function parkedLookAnswer(job: Job, projectDir: string): ReviewOutcome | null {
  const given = (job.answered ?? []).filter((a) => a.interaction.kind === "checkpoint" && a.interaction.stage === "look");
  const last = given.at(-1);
  const state = read(projectDir);
  if (!last || state.used?.includes(last.interaction.id)) return null;
  write(projectDir, { ...state, used: given.map((a) => a.interaction.id) });
  return { approved: last.answer.decision !== "revise", notes: last.answer.notes };
}
