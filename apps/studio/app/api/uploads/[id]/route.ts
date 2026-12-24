import { SpecError, UploadOffset, appendUpload, dropUpload } from "@filmwright/engine";
import { UPLOAD_CHUNK } from "@filmwright/engine/types";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** One piece, `?offset=` bytes in. `409 { received }` says where to carry on from. */
export async function PUT(request: Request, { params }: Context) {
  const { id } = await params;
  const offset = Number(new URL(request.url).searchParams.get("offset"));
  const declared = Number(request.headers.get("content-length"));
  if (!(declared > 0 && declared <= UPLOAD_CHUNK) || !Number.isSafeInteger(offset) || offset < 0) {
    return NextResponse.json({ error: "That is not a piece of an upload." }, { status: 400 });
  }
  try {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength !== declared) {
      return NextResponse.json({ error: "The piece arrived incomplete." }, { status: 400 });
    }
    return NextResponse.json(await appendUpload(id, offset, bytes));
  } catch (err) {
    if (err instanceof UploadOffset) {
      return NextResponse.json({ error: err.message, received: err.received }, { status: 409 });
    }
    return failed(err);
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    await dropUpload((await params).id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failed(err);
  }
}

const failed = (err: unknown) =>
  NextResponse.json(
    { error: err instanceof Error ? err.message : "The upload failed." },
    { status: err instanceof SpecError ? 422 : 500 },
  );
