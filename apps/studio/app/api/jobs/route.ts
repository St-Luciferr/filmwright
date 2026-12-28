import { NextResponse } from "next/server";
import { SpecError, createJob, listJobs, parseSpec, parseStart, attachContext, getJob } from "@filmwright/engine";
import { BodyTooLarge, PROMPT_BYTES, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ jobs: await listJobs() });
}

export async function POST(request: Request) {
  try {
    const body = await readJson<Record<string, unknown>>(request, PROMPT_BYTES);
    const spec = await attachContext(parseSpec(body), body, getJob);
    const job = await createJob(spec, parseStart(body.startAfter));
    return NextResponse.json(job, { status: 201 });
  } catch (err) {
    if (err instanceof SpecError || err instanceof BodyTooLarge) {
      return NextResponse.json(
        { error: err.message },
        { status: err instanceof BodyTooLarge ? 413 : 400 },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bad request" },
      { status: 400 },
    );
  }
}
