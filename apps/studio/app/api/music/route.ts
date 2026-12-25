import { SpecError, searchMusic } from "@filmwright/engine";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `?q=calm piano` → tracks that fit, best first. */
export async function GET(request: Request) {
  try {
    return NextResponse.json({ tracks: await searchMusic(new URL(request.url).searchParams.get("q") ?? "") });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "The music library did not answer." },
      { status: err instanceof SpecError ? 502 : 500 },
    );
  }
}
