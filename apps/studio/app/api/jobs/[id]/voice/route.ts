import { SpecError, createVoiceChange, getJob, voicesOf } from "@filmwright/engine";
import { NextResponse } from "next/server";
import { readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** The voices of a video: `{ voices: [{ id, lines }], why? }`, `why` when they cannot be changed here. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  return job ? NextResponse.json(await voicesOf(job)) : fail("Not found", 404);
}

/** Read the voiceover again in other voices, then render a new version. No AI, so no cost. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  if (!job) return fail("Not found", 404);
  if (job.status === "imported") return fail("This video was not made here, so its voice cannot be changed here.", 409);
  if (!job.videoPath) return fail("There is no finished video yet.", 409);
  try {
    return NextResponse.json(await createVoiceChange(job, await readJson(request, 4_000)), { status: 201 });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "The voice could not be changed.", err instanceof SpecError ? 409 : 500);
  }
}
