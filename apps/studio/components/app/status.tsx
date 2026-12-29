import type { FailureKind, Job, JobStatus, Stage } from "@filmwright/engine/types";
import { whenText } from "@/lib/when";
import { Badge } from "@/components/ui/badge";

/**
 * One vocabulary for job status, used by every surface.
 *
 * Two of these are renames rather than raw values: `imported` reads as
 * "example" because those projects were adopted, not generated here, and
 * `awaiting-input` reads as "needs you" because the raw name describes the
 * scheduler's state rather than the reader's obligation.
 */
export const STATUS_META: Record<
  JobStatus,
  { label: string; tone: "neutral" | "accent" | "info" | "warn" | "err"; live?: boolean }
> = {
  queued: { label: "queued", tone: "info", live: true },
  running: { label: "in progress", tone: "info", live: true },
  "awaiting-input": { label: "needs you", tone: "warn" },
  succeeded: { label: "done", tone: "accent" },
  failed: { label: "failed", tone: "err" },
  cancelled: { label: "cancelled", tone: "neutral" },
  imported: { label: "example", tone: "neutral" },
};

/**
 * A headline per kind of failure.
 *
 * The stored `hint` says what to do; this says what happened, in the words
 * someone would use themselves. "budget" is a field name, not a sentence.
 */
export const FAILURE_LABEL: Record<FailureKind, string> = {
  budget: "Spending limit reached",
  limit: "Claude usage limit reached",
  timeout: "Ran out of time",
  worker: "Interrupted part-way",
  scaffold: "The project could not be created",
  render: "The render failed",
  "missing-project": "Its project folder is gone",
  "missing-clip": "An attached video has moved",
  agent: "The AI stopped early",
  unknown: "Something went wrong",
};

export function StatusBadge({
  status,
  className,
}: {
  status: JobStatus;
  className?: string;
}) {
  const meta = STATUS_META[status] ?? STATUS_META.queued;
  return (
    <Badge tone={meta.tone} pulse={meta.live} className={className}>
      {meta.label}
    </Badge>
  );
}

/** The steps of a run, in words for the person waiting: the thing, and the doing of it. */
export const STAGE_LABEL: Record<Stage, [name: string, doing: string]> = {
  scaffold: ["Set-up", "Setting up"],
  brief: ["Brief", "Reading your brief"],
  script: ["Script", "Writing the script"],
  storyboard: ["Storyboard", "Planning the storyboard"],
  media: ["Voice, music and pictures", "Getting the voice, music and pictures"],
  frames: ["Scenes", "Making the scenes"],
  check: ["Quality check", "Checking the quality"],
  render: ["Final video", "Rendering the final video"],
  world: ["Characters and places", "Designing the characters and places"],
  expressions: ["Expressions", "Drawing the expressions"],
};

/** The same, for this job: one that makes only a character has no places, and one can make a single design. */
export const stageLabel = (job: Pick<Job, "spec">, stage: Stage): [name: string, doing: string] =>
  stage !== "world" ? STAGE_LABEL[stage]
  : job.spec.characterOnly ? ["The look", "Designing the character"]
  : job.spec.add ? [`The ${job.spec.add}`, `Designing the ${job.spec.add}`]
  : STAGE_LABEL[stage];

/** "4/10 frames" as "4 of 10". Other details name files or tools. */
export const stageDetail = (detail?: string): string | null => {
  const m = detail?.match(/^(\d+)\/(\d+)/);
  return m ? `${m[1]} of ${m[2]}` : null;
};

/** Whether a queued video is waiting for a time someone chose. */
export const scheduled = (job: Job): boolean =>
  job.status === "queued" && job.startAfter !== undefined && Date.parse(job.startAfter) > Date.now();

export const queuedText = (job: Job): string =>
  scheduled(job) ? `Starts ${whenText(job.startAfter!)}` : "Waiting for its turn";

/** Why a run is standing still, or null when it is not. */
export function pausedFor(job: Job): string | null {
  if (job.status !== "running" || !job.waiting) return null;
  if (job.waiting.for === "connection") return "Waiting for the internet connection";
  const until = job.waiting.until
    ? ` until ${new Date(job.waiting.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : "";
  return `Paused${until}: Claude usage limit`;
}

/** Fraction of the pipeline that is complete, for progress bars. */
export function stageProgress(job: Job): number {
  if (!job.stages.length) return 0;
  const done = job.stages.filter((s) => s.status === "done").length;
  return (done / job.stages.length) * 100;
}

/** The stage a live job is currently on, with its detail line if it has one. */
export function activeStage(job: Job): string | null {
  const active = job.stages.find((s) => s.status === "active");
  const paused = pausedFor(job);
  if (paused) return paused;
  if (!active) return null;
  const detail = stageDetail(active.detail);
  return stageLabel(job, active.stage)[1] + (detail ? ` (${detail})` : "");
}
