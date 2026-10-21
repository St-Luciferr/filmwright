import { notFound } from "next/navigation";
import { getJob } from "@filmwright/engine";
import { EditorView } from "./editor-view";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) notFound();
  return <EditorView job={job} />;
}
