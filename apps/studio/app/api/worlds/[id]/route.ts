import { deleteWorld, renameWorld } from "@filmwright/engine";
import { NextResponse } from "next/server";
import { BodyTooLarge, KIT_BYTES, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const gone = () => NextResponse.json({ error: "That story world no longer exists." }, { status: 404 });

/** Rename a world. */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  try {
    const { name } = await readJson<{ name?: unknown }>(request, KIT_BYTES);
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
