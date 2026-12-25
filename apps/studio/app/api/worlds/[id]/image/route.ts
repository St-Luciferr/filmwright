import fsp from "node:fs/promises";
import { worldPicture } from "@filmwright/engine";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The picture of one design. Its name changes when the design does. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const file = worldPicture((await params).id, new URL(request.url).searchParams.get("file") ?? "");
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new Response(new Uint8Array(await fsp.readFile(file)), {
    headers: { "content-type": file.endsWith(".jpg") ? "image/jpeg" : "image/png", "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}
