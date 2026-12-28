import { blenderInstalled, config, listWorlds } from "@filmwright/engine";
import type { Metadata } from "next";
import { BuildForm } from "./build-form";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: "Build a world" };

/** `?world=<id>` changes that world, and `&design=cast/<name>` starts from one of its characters or places. `?make=character` is only a character, with expressions. */
export default async function BuildPage({ searchParams }: { searchParams: Promise<{ world?: string; design?: string; make?: string }> }) {
  const query = await searchParams;
  const worlds = listWorlds();
  const world = worlds.find((w) => w.id === query.world);
  const [kind, name] = (query.design ?? "").split("/");
  const design = (kind === "cast" ? world?.cast : kind === "sets" ? world?.sets : undefined)?.find((d) => d.name === name);
  return (
    <BuildForm
      key={`${query.world}:${query.design}:${query.make}`}
      character={query.make === "character"}
      worlds={worlds}
      initialWorld={world?.id ?? "new"}
      design={design ? { name: design.name, picture: design.picture } : null}
      attachByPath={config.attachByPath}
      maxBudgetUsd={config.maxBudgetUsd}
      model={config.worldModel}
      hasBlender={blenderInstalled()}
    />
  );
}
