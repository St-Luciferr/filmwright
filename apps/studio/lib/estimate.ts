import type { Job, VideoSpec } from "@filmwright/engine/types";
import { jobDuration } from "@/lib/format";

/** What one finished first version really took, retries included. */
export type Sample = { seconds: number; usd: number; ms: number };

export type Estimate = { low: number; high: number; ms: number; runs: number };

/** Only recent videos: the pipeline that made the older ones no longer exists. */
const RECENT = 15;

/**
 * Past first versions, as cost samples.
 *
 * Counted per project rather than per job: a video that failed once and was
 * continued cost both runs, and the succeeding one alone would flatter it.
 * Revisions and re-renders are other work and are left out.
 */
export function samplesFrom(jobs: Job[]): Sample[] {
  const projects = new Map<string, Job[]>();
  for (const job of jobs) {
    if (job.status === "imported" || job.kind === "render" || job.revisionOf) continue;
    projects.set(job.projectDir, [...(projects.get(job.projectDir) ?? []), job]);
  }
  return [...projects.values()]
    .flatMap((runs) => {
      const done = runs.find((j) => j.status === "succeeded");
      const usd = runs.reduce((sum, j) => sum + (j.costUsd ?? 0), 0);
      if (!done || !usd || typeof done.spec.seconds !== "number") return [];
      const ms = runs.reduce((sum, j) => sum + (jobDuration(j) ?? 0), 0);
      return [{ at: done.createdAt, seconds: done.spec.seconds, usd, ms }];
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, RECENT)
    .map(({ seconds, usd, ms }) => ({ seconds, usd, ms }));
}

const quantile = (sorted: number[], q: number): number => {
  const at = (sorted.length - 1) * q;
  const low = sorted[Math.floor(at)]!;
  return low + (sorted[Math.ceil(at)]! - low) * (at % 1);
};

/**
 * The middle half of what comparable videos cost, or null when there are too
 * few to say. Comparable means within about half to double the length.
 */
export function estimate(samples: Sample[], seconds: VideoSpec["seconds"]): Estimate | null {
  const near =
    seconds === "auto"
      ? samples
      : samples.filter((s) => s.seconds >= seconds * 0.55 && s.seconds <= seconds * 1.8);
  if (near.length < 3) return null;
  const usd = near.map((s) => s.usd).sort((a, b) => a - b);
  const ms = near.map((s) => s.ms).sort((a, b) => a - b);
  return { low: quantile(usd, 0.25), high: quantile(usd, 0.75), ms: quantile(ms, 0.5), runs: near.length };
}
