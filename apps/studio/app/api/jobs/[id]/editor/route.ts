import { NextResponse } from "next/server";
import {
  EditorError,
  ProjectPathRefused,
  closeEditor,
  editorState,
  getJob,
  jobsInProject,
  openEditor,
  projectPath,
  readLedger,
  type Job,
} from "@filmwright/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIVE = new Set(["queued", "running", "awaiting-input"]);
const SETTLED = new Set(["succeeded", "failed", "cancelled"]);

/**
 * Why this job's project may not be edited by hand right now, or null.
 *
 * Two moments are safe, because nothing else is writing to the project: the
 * pre-render gate, where the run is blocked on the person, and a run that has
 * finished with no other run live in the project.
 */
async function refusal(job: Job): Promise<string | null> {
  if (job.status === "imported") {
    return "This project was adopted rather than generated here. Edit it in its own directory.";
  }
  if (job.kind === "render") return "Edit the video from the run that made it, not from a re-render.";
  const atGate =
    job.pending?.kind === "checkpoint" &&
    job.pending.stage === "pre-render" &&
    (job.status === "running" || job.status === "awaiting-input");
  if (atGate) return null;
  if (!SETTLED.has(job.status)) {
    return job.pending
      ? "The run is waiting on a different decision. Answer it first — the editor opens at the pre-render review."
      : "The run is still working on this project. The editor opens at the pre-render review, or once the run has finished.";
  }
  const live = (await jobsInProject(job.projectDir)).find((j) => LIVE.has(j.status));
  if (live) return `A run in this project is ${live.status}. Wait for it to finish.`;
  return null;
}

type Context = { error: NextResponse } | { job: Job; dir: string };

async function context(id: string): Promise<Context> {
  const job = await getJob(id);
  if (!job) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  try {
    return { job, dir: await projectPath(job.projectDir) };
  } catch (err) {
    if (err instanceof ProjectPathRefused) {
      return { error: NextResponse.json({ error: err.message }, { status: 409 }) };
    }
    throw err;
  }
}

/** Whether the editor is open, whether it may be, and the hand edits recorded so far. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await context((await params).id);
  if ("error" in c) return c.error;
  const state = await editorState(c.dir);
  return NextResponse.json({
    open: state.open,
    responding: state.open ? state.responding : undefined,
    url: state.open ? state.session.url : undefined,
    openedAt: state.open ? state.session.openedAt : undefined,
    refused: state.open ? undefined : ((await refusal(c.job)) ?? undefined),
    edits: readLedger(c.dir).records.filter((r) => r.files.length).slice(-10).reverse(),
  });
}

/** The studio origins the editor may be framed by: this one, under either local name. */
function embedders(request: Request): string[] {
  const { protocol, port } = new URL(request.url);
  const suffix = port ? `:${port}` : "";
  return [`${protocol}//localhost${suffix}`, `${protocol}//127.0.0.1${suffix}`];
}

/** Open the editor on this project. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await context((await params).id);
  if ("error" in c) return c.error;
  const why = await refusal(c.job);
  if (why) return NextResponse.json({ error: why }, { status: 409 });
  try {
    const session = await openEditor(c.dir, c.job.id, embedders(request));
    return NextResponse.json({ open: true, url: session.url, openedAt: session.openedAt });
  } catch (err) {
    if (err instanceof EditorError) return NextResponse.json({ error: err.message }, { status: 409 });
    throw err;
  }
}

/** Close the editor and return what the person changed. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await context((await params).id);
  if ("error" in c) return c.error;
  const record = await closeEditor(c.dir);
  return NextResponse.json({ open: false, record });
}
