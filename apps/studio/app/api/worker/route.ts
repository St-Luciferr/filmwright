import { NextResponse } from "next/server";
import { listJobs, readWorkerStatus } from "@filmwright/engine";
import { needsPerson } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [status, jobs] = await Promise.all([readWorkerStatus(), listJobs()]);
  return NextResponse.json({
    ...status,
    waiting: jobs.filter(needsPerson).map(({ id, slug }) => ({ id, slug })),
  });
}
