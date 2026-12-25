import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { EXPORTS, PROJECTS_DIR, ROOT, confinedPath, exportVideo, getJob, isExport } from "@filmwright/engine";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPES = { mp4: "video/mp4", gif: "image/gif", mp3: "audio/mpeg" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

async function make(request: Request, params: Promise<{ id: string }>) {
  const job = await getJob((await params).id);
  if (!job?.videoPath) return fail("There is no finished video.", 404);
  const as = new URL(request.url).searchParams.get("as");
  if (!isExport(as)) return fail(`Ask for \`as\` one of: ${Object.keys(EXPORTS).join(", ")}.`, 400);
  const video = await confinedPath(PROJECTS_DIR, path.relative(PROJECTS_DIR, path.resolve(ROOT, job.videoPath)));
  if (!video.ok) return fail("Not found", 404);
  try {
    return { job, as, ...(await exportVideo(job.id, video.file, as)) };
  } catch (err) {
    console.error("[studio] export failed", err);
    return fail("That version could not be made. Check that the disk is not full, then try again.", 500);
  }
}

/** Make `?as=square` and say how big it is. It is kept, so the GET that follows is immediate. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const made = await make(request, params);
  return made instanceof Response ? made : NextResponse.json({ bytes: made.bytes });
}

/** Download it, making it first if need be. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const made = await make(request, params);
  if (made instanceof Response) return made;
  const { ext } = EXPORTS[made.as];
  return new Response(Readable.toWeb(fs.createReadStream(made.file)) as ReadableStream<Uint8Array>, {
    headers: {
      "content-type": TYPES[ext],
      "content-length": String(made.bytes),
      "content-disposition": `attachment; filename="${made.job.slug}-${made.as}.${ext}"`,
      "cache-control": "no-store",
    },
  });
}
