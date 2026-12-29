import { deleteWorld, dropPlanned, editEpisode, plannedIn, renameWorld } from "@filmwright/engine";
import { NextResponse } from "next/server";
import { BodyTooLarge, KIT_BYTES, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const gone = () => NextResponse.json({ error: "That story world no longer exists." }, { status: 404 });

/** What is still to be made in it, one at a time. */
export async function GET(_request: Request, { params }: Params) {
  const planned = plannedIn((await params).id);
  return planned ? NextResponse.json({ planned }) : gone();
}

/** Rename a world, take something off the list of what is still to be made, or correct what an episode is remembered for. */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  try {
    const { name, drop, episode, summary, forget } = await readJson<Record<"name" | "drop" | "episode" | "summary" | "forget", unknown>>(request, KIT_BYTES);
    if (typeof drop === "string") return dropPlanned(id, drop) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "That is not on the list any more." }, { status: 404 });
    if (typeof episode === "string") {
      if (forget !== true && (typeof summary !== "string" || !summary.trim())) return NextResponse.json({ error: "Say what happens in the episode." }, { status: 400 });
      const done = editEpisode(id, episode, forget === true ? { remove: true } : { summary: String(summary) });
      return done ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "That episode is not in this story any more." }, { status: 404 });
    }
    if (typeof name !== "string" || !name.trim()) return NextResponse.json({ error: "A world needs a name." }, { status: 400 });
    return renameWorld(id, name) ? NextResponse.json({ ok: true }) : gone();
  } catch (err) {
    if (err instanceof BodyTooLarge) return NextResponse.json({ error: err.message }, { status: 413 });
    throw err;
  }
}

/** Videos set in it keep their own copy. */
export async function DELETE(_request: Request, { params }: Params) {
  return deleteWorld((await params).id) ? NextResponse.json({ ok: true }) : gone();
}
