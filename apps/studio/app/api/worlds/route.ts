import { SpecError, createWorldBuild } from "@filmwright/engine";
import { NextResponse } from "next/server";
import { BodyTooLarge, PROMPT_BYTES, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Make a story world, or change one, with no video. It is a job, with a page like any other. */
export async function POST(request: Request) {
  try {
    return NextResponse.json(await createWorldBuild(await readJson(request, PROMPT_BYTES)), { status: 201 });
  } catch (err) {
    if (err instanceof BodyTooLarge) return NextResponse.json({ error: err.message }, { status: 413 });
    if (err instanceof SpecError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
