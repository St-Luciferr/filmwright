import path from "node:path";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ROOT, getJob, listJobs, readCaptions, titleOf, versionsOf } from "@filmwright/engine";
import { estimate, samplesFrom } from "@/lib/estimate";
import { JobLive } from "./live";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const job = await getJob((await params).id);
  return { title: job ? titleOf(job) : "Video" };
}

export default async function JobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) notFound();
  // Read from disk rather than from the record: captions appear partway through
  // a run, and are edited on disk by this page.
  const captions = readCaptions(path.resolve(ROOT, job.projectDir));
  const live = job.status === "running" || job.status === "queued";
  return (
    <JobLive
      initial={job}
      versions={await versionsOf(job)}
      captionCount={captions?.length ?? 0}
      usualMs={live ? (estimate(samplesFrom(await listJobs()), job.spec.seconds)?.ms ?? null) : null}
    />
  );
}
