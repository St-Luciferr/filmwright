import { NextResponse } from "next/server";
import { AutoRefused, DeleteRefused, MAX_TITLE, UNCHANGED, deleteJob, getJob, renameProject, switchToAuto, updateJob } from "@filmwright/engine";
import { BodyTooLarge, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(job);
}

/**
 * Rename the video, in all its versions (`title`), start a scheduled one now
 * (`startAfter: null`), or stop a run from asking (`interactive: false`).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let body: { title?: unknown; startAfter?: unknown; interactive?: unknown };
  try {
    body = (await readJson(request)) as typeof body;
  } catch (err) {
    const status = err instanceof BodyTooLarge ? 413 : 400;
    return NextResponse.json({ error: err instanceof Error ? err.message : "Bad request." }, { status });
  }
  if (body?.interactive === false) {
    try {
      return NextResponse.json(await switchToAuto(job.id));
    } catch (err) {
      if (!(err instanceof AutoRefused)) throw err;
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
  }
  if (body?.startAfter === null) {
    // A scheduled video goes back to the ordinary queue.
    await updateJob(job.id, (j) => {
      if (j.status !== "queued" || !j.startAfter) return UNCHANGED;
      delete j.startAfter;
    });
    return NextResponse.json(await getJob(job.id));
  }
  const title = typeof body?.title === "string" ? body.title.replace(/\s+/g, " ").trim() : "";
  if (!title || title.length > MAX_TITLE) {
    return NextResponse.json({ error: `Give it a name of up to ${MAX_TITLE} characters.` }, { status: 400 });
  }
  await renameProject(job.projectDir, title);
  return NextResponse.json(await getJob(job.id));
}

/** Remove one version's record. The project's files are left on disk. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    await deleteJob(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    // A refusal is a rule the caller broke (a live run), not a server fault.
    if (err instanceof DeleteRefused) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not delete that." },
      { status: 500 },
    );
  }
}
