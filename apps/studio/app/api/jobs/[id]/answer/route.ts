import { NextResponse } from "next/server";
import { BodyTooLarge, readJson } from "@/lib/body";
import {
  getJob,
  requeueAnswered,
  writeAnswer,
  type InteractionAnswer,
} from "@filmwright/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!job.pending) {
    return NextResponse.json(
      { error: "This job is not waiting on anything." },
      { status: 409 },
    );
  }

  let body: Partial<InteractionAnswer>;
  try {
    body = await readJson(request, 64_000);
  } catch (err) {
    if (err instanceof BodyTooLarge) {
      return NextResponse.json({ error: err.message }, { status: 413 });
    }
    throw err;
  }
  const answer: InteractionAnswer = {
    id: job.pending.id,
    answeredAt: new Date().toISOString(),
    answers: Array.isArray(body.answers)
      ? body.answers.map((a) => String(a))
      : undefined,
    decision: body.decision === "revise" ? "revise" : body.decision === "approve" ? "approve" : undefined,
    notes: typeof body.notes === "string" ? body.notes : undefined,
  };

  // The running worker polls for this file and picks the answer up in-session.
  await writeAnswer(id, answer);

  // A parked job has no live session, so this puts it back on the queue. Asked
  // of the record as it is now: the run may have parked since it was read above.
  return NextResponse.json({ ok: true, requeued: await requeueAnswered(id) });
}
