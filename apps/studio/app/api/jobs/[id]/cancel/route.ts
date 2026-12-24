import { NextResponse } from "next/server";
import { cancelJob, getJob } from "@filmwright/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const cancelled = await cancelJob(id);
  if (cancelled) {
    // A running job stops at its worker's next poll; the record follows then.
    return NextResponse.json(cancelled.signalled ? { ok: true } : cancelled.job);
  }

  return NextResponse.json(
    { error: `Job is ${job.status} and cannot be cancelled.` },
    { status: 409 },
  );
}
