import path from "node:path";
import {
  PROJECTS_DIR,
  ROOT,
  confinedPath,
  coverFrame,
  coverTime,
  getJob,
  projectPath,
  readCaptions,
  readManifest,
  rightsOf,
  subtitles,
  writePostCopy,
  youTubeDescription,
} from "@filmwright/engine";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

const attachment = (name: string, type: string) => ({
  "content-type": type,
  "content-disposition": `attachment; filename="${name}"`,
  "cache-control": "no-store",
});

/** `?file=srt|vtt` for subtitles, `?file=cover[&t=seconds]` for a
 * cover image, `?file=rights` for what the media in it asks for,
 * `?file=description` for the whole text to put under it on YouTube. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  if (!job) return fail("Not found", 404);
  const url = new URL(request.url);
  const file = url.searchParams.get("file");

  let dir: string;
  try {
    dir = await projectPath(job.projectDir);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Bad project path.", 409);
  }

  if (file === "rights") return NextResponse.json(rightsOf(dir));

  if (file === "description") {
    if (!job.postCopy) return fail("The post is not written yet.", 404);
    return NextResponse.json({ text: youTubeDescription(job.postCopy, rightsOf(dir).credits) });
  }

  if (file === "srt" || file === "vtt") {
    const cues = readCaptions(dir);
    if (!cues?.length) return fail("This video has no captions.", 404);
    return new Response(subtitles(cues, file), {
      headers: attachment(
        `${job.slug}.${file}`,
        file === "srt" ? "application/x-subrip; charset=utf-8" : "text/vtt; charset=utf-8",
      ),
    });
  }

  if (file === "cover") {
    if (!job.videoPath) return fail("This run has no video.", 404);
    const video = await confinedPath(
      PROJECTS_DIR,
      path.relative(PROJECTS_DIR, path.resolve(ROOT, job.videoPath)),
    );
    if (!video.ok) return fail("Not found", 404);
    const asked = url.searchParams.get("t");
    const at = asked === null ? coverTime(await readManifest(dir)) : Number(asked);
    if (!Number.isFinite(at) || at < 0) return fail("`t` must be a time in seconds.", 400);
    try {
      const image = await coverFrame(video.file, at);
      if (!image) return fail("The video has no frame at that moment.", 404);
      return new Response(new Uint8Array(image), {
        headers: attachment(`${job.slug}-cover.jpg`, "image/jpeg"),
      });
    } catch (err) {
      return fail(`Could not take that frame: ${err instanceof Error ? err.message : err}`, 500);
    }
  }

  return fail("Ask for `file=srt`, `file=vtt`, `file=cover`, `file=rights` or `file=description`.", 400);
}

/** Write the post's title, caption and hashtags. One short model call. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  if (!job) return fail("Not found", 404);
  if (!job.videoPath) return fail("There is no finished video to write a post for.", 409);
  try {
    return NextResponse.json(await writePostCopy(job, await projectPath(job.projectDir)));
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not write the post.", 502);
  }
}
