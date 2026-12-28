import fsp from "node:fs/promises";
import { SpecError, createExpressions, packPicture, packZip } from "@filmwright/engine";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; name: string }> };

/** Draw a saved character's expressions. It is a job, with a page like any other, and uses no AI. */
export async function POST(_request: Request, { params }: Params) {
  const { id, name } = await params;
  try {
    return NextResponse.json(await createExpressions(id, name), { status: 201 });
  } catch (err) {
    if (err instanceof SpecError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}

/** All of them in a zip, or one with `?size=waist&picture=happy`. */
export async function GET(request: Request, { params }: Params) {
  const { id, name } = await params;
  const query = new URL(request.url).searchParams;
  const picture = query.get("picture");
  const file = picture === null ? null : packPicture(id, name, query.get("size") ?? "waist", picture);
  const body = picture === null ? packZip(id, name) : file && (await fsp.readFile(file));
  if (!body) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": picture === null ? "application/zip" : "image/png",
      "content-length": String(body.length),
      // A picture's address has the time it was made in it.
      "cache-control": picture === null ? "no-store" : "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      ...(picture === null ? { "content-disposition": `attachment; filename="${name}-expressions.zip"` } : {}),
    },
  });
}
