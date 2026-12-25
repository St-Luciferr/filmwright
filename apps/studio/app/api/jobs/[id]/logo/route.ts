import { SpecError, createRenderJob, getJob, getKit } from "@filmwright/engine";
import { NextResponse } from "next/server";
import { readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * Show a kit's logo in the corner of a finished video (`{ kitId }`), or take it
 * off (`{ kitId: null }`), as a new version. No AI, so no cost.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  if (!job) return fail("Not found", 404);
  if (job.status === "imported") return fail("This video was not made here, so its logo cannot be changed here.", 409);
  if (!job.videoPath) return fail("There is no finished video yet.", 409);
  try {
    const { kitId } = await readJson<{ kitId?: unknown }>(request, 4_000);
    const { watermark: _old, ...spec } = job.spec;
    if (kitId === null) {
      if (!job.spec.watermark) throw new SpecError("This video has no logo in its corner.");
      return NextResponse.json(await createRenderJob(job, "Logo taken off", false, undefined, spec), { status: 201 });
    }
    const kit = typeof kitId === "string" ? await getKit(kitId) : null;
    if (!kit?.logo) throw new SpecError("That brand kit has no logo.");
    return NextResponse.json(
      await createRenderJob(job, `Logo of ${kit.name} added`, false, undefined, { ...spec, watermark: kit.logo }),
      { status: 201 },
    );
  } catch (err) {
    return fail(err instanceof Error ? err.message : "The logo could not be changed.", err instanceof SpecError ? 409 : 500);
  }
}
