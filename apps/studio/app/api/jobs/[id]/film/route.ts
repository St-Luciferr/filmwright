import path from "node:path";
import { PROJECTS_DIR, confinedPath, getJob, projectPath, roughFile } from "@filmwright/engine";
import { streamVideo } from "@/lib/stream-video";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The rough film of a 3D story, to watch before the long drawing. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob((await params).id);
  if (!job) return new Response("Not found", { status: 404 });
  const file = roughFile(await projectPath(job.projectDir).catch(() => ""));
  const safe = file && (await confinedPath(PROJECTS_DIR, path.relative(PROJECTS_DIR, file)));
  if (!safe || !safe.ok) return new Response("Not found", { status: 404 });
  return streamVideo(request, safe.file);
}
