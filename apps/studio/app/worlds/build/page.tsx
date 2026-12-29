import { blenderInstalled, config, listWorlds } from "@filmwright/engine";
import type { Metadata } from "next";
import { BuildForm } from "./build-form";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: "Build a world" };

/** `?world=<id>` changes that world, and `&design=cast/<name>` starts from one of its characters or places. `&add=character` or `place` makes one more, `&planned=cast/<name>` one it was meant to have. `?make=character` is only a character, with expressions. */
export default async function BuildPage({ searchParams }: { searchParams: Promise<{ world?: string; design?: string; make?: string; add?: string; planned?: string }> }) {
  const query = await searchParams;
  const worlds = listWorlds();
  const world = worlds.find((w) => w.id === query.world);
  const [kind, name] = (query.design ?? "").split("/");
  const design = (kind === "cast" ? world?.cast : kind === "sets" ? world?.sets : undefined)?.find((d) => d.name === name);
  const planned = world?.planned.find((p) => `${p.kind}/${p.name}` === query.planned);
  const make = design ? "change" : query.add === "place" || query.add === "character" ? query.add : query.make === "character" && !world ? "expressions" : world ? "change" : "character";
  return (
    <BuildForm
      key={JSON.stringify(query)}
      initialMake={make}
      planned={planned ?? null}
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
