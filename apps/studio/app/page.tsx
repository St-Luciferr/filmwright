import { listJobs, readWorkerStatus, titleOf } from "@filmwright/engine";
import { ArrowRight, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { JobRow } from "@/components/app/job-row";
import { StartBox } from "@/components/app/start-box";
import { StatusBadge, activeStage, queuedText, stageProgress } from "@/components/app/status";
import { VideoTile } from "@/components/app/video-tile";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/feedback";
import { duration, money } from "@/lib/format";
import { groupByProject } from "@/lib/projects";
import { needsPerson, summarise } from "@/lib/stats";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Start one, answer what is waiting, watch what is being made, find what was made. */
export default async function Home() {
  const [jobs, worker] = await Promise.all([listJobs(), readWorkerStatus()]);
  const stats = summarise(jobs);
  const needsYou = jobs.filter(needsPerson);
  const live = jobs.filter((j) => !needsPerson(j) && (j.status === "running" || j.status === "queued"));
  const recent = groupByProject(jobs)
    // The ones above are not repeated here.
    .filter((p) => !live.includes(p.latest) && !needsYou.includes(p.latest))
    .slice(0, 5);
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = stats.spendByDay.filter((d) => d.day.startsWith(month)).reduce((sum, d) => sum + d.usd, 0);

  return (
    <div className="space-y-6">
      {!worker.running && (
        <div className="flex flex-wrap items-center gap-3 rounded-card border border-err/30 bg-err-dim/30 px-4 py-3 text-[13px]">
          <TriangleAlert className="size-4 shrink-0 text-err" />
          <p className="min-w-0 flex-1 text-fg">
            The part that makes videos is not running, so new ones will wait.
          </p>
          <Button asChild size="sm" variant="secondary"><Link href="/health">See what is wrong</Link></Button>
        </div>
      )}

      {needsYou.length > 0 && (
        <Card className="border-warn/30 bg-warn-dim/25">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-warn">
              <TriangleAlert className="size-4" />
              {needsYou.length > 1 ? `${needsYou.length} are waiting for you` : needsYou[0]!.kind === "world" ? "A story world is waiting for you" : "A video is waiting for you"}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="-mx-1.5">{needsYou.map((job) => <JobRow key={job.id} job={job} />)}</div>
          </CardContent>
        </Card>
      )}

      <StartBox />

      {live.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[14px] font-semibold">Being made now</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {live.map((job) => (
              <Link
                key={job.id}
                href={`/jobs/${job.id}`}
                className="block rounded-card border border-line bg-raised p-4 transition-colors hover:border-line-strong"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[13.5px] font-medium">{titleOf(job)}</span>
                  <StatusBadge status={job.status} />
                </div>
                <Progress value={stageProgress(job)} tone="info" className="mt-3" />
                <p className="mt-2 truncate text-[12px] text-subtle" suppressHydrationWarning>
                  {job.status === "queued" ? queuedText(job) : (activeStage(job) ?? "Starting")}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Recent videos</h2>
            <Button asChild variant="ghost" size="sm">
              <Link href="/library">
                All videos
                <ArrowRight />
              </Link>
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {recent.map((p) => <VideoTile key={p.dir} project={p} />)}
          </div>
        </section>
      )}

      {stats.succeeded > 0 && (
        <p className="tabular border-t border-line pt-4 text-[12px] text-subtle">
          {money(thisMonth)} spent this month · {money(stats.spendUsd)} in all
          {stats.medianDurationMs !== null && ` · a video usually takes ${duration(Math.round(stats.medianDurationMs / 60_000) * 60_000)}`}
        </p>
      )}
    </div>
  );
}
