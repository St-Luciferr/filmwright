import { ThumbnailError, drawThumbnail, getJob, parseThumbnail, projectPath } from "@filmwright/engine";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Draw a thumbnail: `?layout=beside|colour|scene&words=&at=&ground=&accent=[&look=]`.
 * `&save=1` sends it as a file to keep. No AI, so no cost.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const q = new URL(request.url).searchParams;
  try {
    const picture = await drawThumbnail(job, await projectPath(job.projectDir), parseThumbnail(q));
    return new Response(new Uint8Array(picture), {
      headers: {
        "content-type": "image/jpeg",
        "cache-control": "no-store",
        ...(q.get("save") ? { "content-disposition": `attachment; filename="${job.slug}-thumbnail.jpg"` } : {}),
      },
    });
  } catch (err) {
    const wrong = err instanceof ThumbnailError;
    return NextResponse.json({ error: `${wrong ? "" : "Could not draw it: "}${err instanceof Error ? err.message : err}` }, { status: wrong ? 400 : 500 });
  }
}
