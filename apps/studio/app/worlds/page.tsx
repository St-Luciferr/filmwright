import { blenderInstalled, listJobs, listWorlds, savedPack } from "@filmwright/engine";
import type { Metadata } from "next";
import { WorldsView } from "./worlds-view";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: "Story worlds" };

export default async function WorldsPage() {
  // The ones that are not in the list below yet, or that stopped on the way there.
  const builds = (await listJobs()).filter((j) => j.kind === "world" && j.status !== "succeeded" && !j.retriedBy);
  const worlds = listWorlds();
  const packs = Object.fromEntries(worlds.flatMap((w) => w.cast.filter((c) => c.person).map((c) => [`${w.id}/${c.name}`, savedPack(w.id, c.name)])));
  return <WorldsView initial={worlds} packs={packs} builds={builds} hasBlender={blenderInstalled()} />;
}
