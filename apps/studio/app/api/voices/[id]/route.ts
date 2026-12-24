import fsp from "node:fs/promises";
import { SpecError, voiceSample } from "@filmwright/engine";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A few seconds of one voice, as MP3. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const bytes = await fsp.readFile(await voiceSample((await params).id));
    return new Response(new Uint8Array(bytes), {
      headers: { "content-type": "audio/mpeg", "cache-control": "private, max-age=3600" },
    });
  } catch (err) {
    const known = err instanceof SpecError;
    return NextResponse.json(
      { error: known ? err.message : "The sample could not be played." },
      { status: known ? 422 : 500 },
    );
  }
}
