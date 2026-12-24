import { SpecError, beginUpload } from "@filmwright/engine";
import { NextResponse } from "next/server";
import { BodyTooLarge, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Start attaching a video: `{ name, size }` → `{ id }`. The bytes follow in pieces. */
export async function POST(request: Request) {
  try {
    return NextResponse.json(await beginUpload(await readJson(request, 4_000)), { status: 201 });
  } catch (err) {
    const expected = err instanceof SpecError || err instanceof BodyTooLarge;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "The upload could not start." },
      { status: expected ? 400 : 500 },
    );
  }
}
