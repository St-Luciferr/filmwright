import path from "node:path";
import { PROJECTS_DIR, ROOT, confinedPath, getJob } from "@filmwright/engine";
import { streamVideo } from "@/lib/stream-video";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job?.videoPath) return new Response("Not found", { status: 404 });

  // videoPath is written by the worker, but resolve-and-check anyway — links
  // included — so a corrupted job record can never read outside `projects/`.
  // Confined there rather than to the repo root: `.env` and `data/jobs/**` sit
  // inside the root, and a symlink named `*.mp4` is something the agent can
  // leave in a project's `renders/` without meaning anything by it.
  const confined = await confinedPath(
    PROJECTS_DIR,
    path.relative(PROJECTS_DIR, path.resolve(ROOT, job.videoPath)),
  );
  if (!confined.ok) {
    return new Response(confined.reason === "outside" ? "Forbidden" : "Not found", {
      status: confined.reason === "outside" ? 403 : 404,
    });
  }
  const download = new URL(request.url).searchParams.has("download");
  return streamVideo(request, confined.file, download ? `${job.slug}.mp4` : undefined);
}
