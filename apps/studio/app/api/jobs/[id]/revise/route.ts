import { NextResponse } from "next/server";
import { SpecError, createRevision, getJob, updateJob } from "@filmwright/engine";
import { BodyTooLarge, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Revise with the notes on the job, and optionally changed `settings` (a new length, say). */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let body: { settings?: unknown } = {};
  try {
    body = await readJson(request, 16_000);
  } catch (err) {
    if (err instanceof BodyTooLarge) {
      return NextResponse.json({ error: err.message }, { status: 413 });
    }
    // No body, or not JSON: a revision of the notes alone, as before.
  }

  const notes = job.notes ?? [];
  try {
    const revision = await createRevision(job, notes, body?.settings);
    // The notes have been handed to the revision; clear them so the parent page
    // does not look like it still has unsent feedback.
    await updateJob(id, (parent) => {
      // Only the ones that were sent: a note added meanwhile is still unsent.
      const sent = new Set(notes.map((n) => n.id));
      parent.notes = (parent.notes ?? []).filter((n) => !sent.has(n.id));
    });
    return NextResponse.json(revision, { status: 201 });
  } catch (err) {
    if (err instanceof SpecError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }
}
