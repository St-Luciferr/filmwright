import { SpecError, applySound, createRenderJob, getJob, projectPath, soundOf, type SoundChange } from "@filmwright/engine";
import { NextResponse } from "next/server";
import { readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** The music of a video as its project has it now: `{ sound }`, null when it has none. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  if (!job) return fail("Not found", 404);
  try {
    return NextResponse.json({ sound: soundOf(await projectPath(job.projectDir)) });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Bad project path.", 409);
  }
}

function parse(raw: unknown): SoundChange {
  const b = (raw ?? {}) as Record<string, unknown>;
  const change: SoundChange = {};
  if (b.original === true) change.source = "original";
  else if (typeof b.track === "string" && /^[A-Z0-9]{12}$/.test(b.track)) change.source = { track: b.track };
  else if (typeof b.upload === "string") change.source = { upload: b.upload };
  else if (b.track !== undefined) throw new SpecError("Unknown track.");
  if (b.level === "off" || (typeof b.level === "number" && Number.isFinite(b.level))) change.level = b.level;
  if (!change.source && change.level === undefined) throw new SpecError("Nothing to change.");
  return change;
}

/** Change the music, then render again as a new version. No AI, so no cost. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  if (!job) return fail("Not found", 404);
  if (job.status === "imported") return fail("This video was not made here, so its music cannot be changed here.", 409);
  if (!job.videoPath) return fail("There is no finished video yet.", 409);
  try {
    const change = parse(await readJson(request, 4_000));
    const dir = await projectPath(job.projectDir);
    return NextResponse.json(
      await createRenderJob(job, change.source ? "Different music" : "Music volume changed", false, async () => {
        await applySound(dir, change);
      }),
      { status: 201 },
    );
  } catch (err) {
    return fail(err instanceof Error ? err.message : "The music could not be changed.", err instanceof SpecError ? 409 : 500);
  }
}
