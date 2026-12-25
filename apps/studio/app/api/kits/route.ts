import { SpecError, createKit, listKits } from "@filmwright/engine";
import { NextResponse } from "next/server";
import { BodyTooLarge, KIT_BYTES, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ kits: await listKits() });
}

export async function POST(request: Request) {
  try {
    return NextResponse.json(await createKit(await readJson(request, KIT_BYTES)), { status: 201 });
  } catch (err) {
    if (err instanceof BodyTooLarge) return NextResponse.json({ error: err.message }, { status: 413 });
    if (err instanceof SpecError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
