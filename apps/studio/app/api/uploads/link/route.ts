import { NotLocal, SpecError, findPicked, linkClip } from "@filmwright/engine";
import type { PickedFile } from "@filmwright/engine/types";
import { NextResponse } from "next/server";
import { BodyTooLarge, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Attach a chosen or dropped video where it is on this computer → the clip.
 * `204` if it is not found there, and `403` on a hosted studio.
 */
export async function POST(request: Request) {
  try {
    const path = await findPicked(await readJson<PickedFile>(request, 16_000));
    if (!path) return new NextResponse(null, { status: 204 });
    return NextResponse.json(await linkClip(path), { status: 201 });
  } catch (err) {
    const status = err instanceof NotLocal ? 403 : err instanceof SpecError || err instanceof BodyTooLarge ? 400 : 500;
    return NextResponse.json({ error: err instanceof Error ? err.message : "The video could not be added." }, { status });
  }
}
