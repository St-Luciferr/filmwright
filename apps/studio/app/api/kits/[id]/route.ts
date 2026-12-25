import { SpecError, addRule, deleteKit, updateKit } from "@filmwright/engine";
import { NextResponse } from "next/server";
import { BodyTooLarge, KIT_BYTES, readJson } from "@/lib/body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const gone = () => NextResponse.json({ error: "That brand kit no longer exists." }, { status: 404 });

/** Change a kit, or append one standing instruction with `{ addRule }`. */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  try {
    const body = await readJson<Record<string, unknown>>(request, KIT_BYTES);
    const kit =
      typeof body.addRule === "string" ? await addRule(id, body.addRule) : await updateKit(id, body);
    return kit ? NextResponse.json(kit) : gone();
  } catch (err) {
    if (err instanceof BodyTooLarge) return NextResponse.json({ error: err.message }, { status: 413 });
    if (err instanceof SpecError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}

/** Videos made with the kit keep their own copy of it. */
export async function DELETE(_request: Request, { params }: Params) {
  return (await deleteKit((await params).id)) ? NextResponse.json({ ok: true }) : gone();
}
