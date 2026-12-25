import { blenderInstalled, config, getJob, getKit, listJobs, listKits, signedInHosts } from "@filmwright/engine";
import type { Metadata } from "next";
import { samplesFrom } from "@/lib/estimate";
import { NewVideoForm } from "./new-form";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: "New video" };

/**
 * `?kit=<id>` starts from a brand kit. `?from=<job>` starts from another video's
 * settings; with `&follow=1` the new one is also told about it.
 */
export default async function NewVideoPage({
  searchParams,
}: {
  searchParams: Promise<{ kit?: string; from?: string; follow?: string }>;
}) {
  const query = await searchParams;
  const [jobs, kits, from, asked] = await Promise.all([
    listJobs(),
    listKits(),
    query.from ? getJob(query.from) : null,
    query.kit ? getKit(query.kit) : null,
  ]);
  // The kit as it is now, not the copy the earlier video was made with.
  const kit = asked ?? kits.find((k) => k.id === from?.spec.kit?.id) ?? null;
  return (
    <NewVideoForm
      // The form seeds its state once; another link must start it afresh.
      key={`${query.kit}:${query.from}:${query.follow}`}
      maxBudgetUsd={config.maxBudgetUsd}
      interactiveDefault={config.interactiveByDefault}
      kits={kits}
      initialKit={kit?.id ?? null}
      start={from?.spec ?? kit?.defaults ?? null}
      previous={from && query.follow ? { id: from.id, slug: from.slug, title: from.title } : null}
      samples={samplesFrom(jobs)}
      attachByPath={config.attachByPath}
      hasBlender={blenderInstalled()}
      signedIn={signedInHosts()}
    />
  );
}
