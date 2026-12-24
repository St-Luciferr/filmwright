import { getJob, listKits } from "@filmwright/engine";
import type { Metadata } from "next";
import { KitsView } from "./kits-view";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: "Brand kits" };

/** `?from=<job>` opens a new kit filled in from that video's settings. */
export default async function KitsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  const job = from ? await getJob(from) : null;
  return <KitsView initial={await listKits()} from={job?.spec ?? null} />;
}
