import fsp from "node:fs/promises";
import { logoFile } from "@filmwright/engine";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A brand logo. Its id is its hash, so it never changes. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const file = logoFile((await params).id);
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new Response(new Uint8Array(await fsp.readFile(file)), {
    headers: { "content-type": "image/png", "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}
