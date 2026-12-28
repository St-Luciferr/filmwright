import { voiceFor, voiceLanguage, type VideoSpec } from "@filmwright/engine/types";
import { blenderInstalled, config, getJob, getKit, listJobs, listKits, listWorlds, savedPack, signedInHosts, worldOfProject } from "@filmwright/engine";
import type { Metadata } from "next";
import { samplesFrom } from "@/lib/estimate";
import { LANGUAGES } from "@/lib/languages";
import { NewVideoForm } from "./new-form";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: "New video" };

/**
 * `?kit=<id>` starts from a brand kit, and `?world=<id>` a 3D story in that world. `?character=<world>/<name>` has that character in it. `?from=<job>` starts from another video's
 * settings; with `&follow=1` the new one is also told about it, and with
 * `&language=ne` it is that same video in another language.
 */
function inLanguage(spec: VideoSpec, language: string): Partial<VideoSpec> {
  const now = spec.providers?.voiceId;
  const voice = now && voiceLanguage(now) === language ? {} : voiceFor(language);
  return {
    ...spec,
    language,
    // The words get longer or shorter, and the footage of a demo is already there.
    ...(spec.narration ? { seconds: "auto" as const } : {}),
    demo: undefined,
    ...(voice ? { providers: { ...spec.providers!, ...voice } } : { narration: false, captions: true }),
  };
}

export default async function NewVideoPage({
  searchParams,
}: {
  searchParams: Promise<{ kit?: string; world?: string; character?: string; from?: string; follow?: string; language?: string }>;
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
  const saved = listWorlds();
  const characters = saved.flatMap((w) => w.cast.flatMap((c) => {
    const pack = c.person && savedPack(w.id, c.name);
    return pack ? [{ worldId: w.id, name: c.name, world: w.name, count: pack.list.length }] : [];
  }));
  const wanted = query.character ?? (from?.spec.character && `${from.spec.character.worldId}/${from.spec.character.name}`) ?? "";
  // Only the world is known when a character was just made.
  const character = characters.find((c) => `${c.worldId}/${c.name}` === wanted || c.worldId === wanted);
  const worlds = saved.map(({ id, name, about, ready }) => ({ id, name, about, ready }));
  // Another episode is set where that one was: in the world it chose, or the one it made.
  const world = query.world ?? (from ? (worldOfProject(from.slug)?.id ?? from.spec.world?.id) : undefined);
  const translate = from && query.language && query.language in LANGUAGES ? query.language : null;
  return (
    <NewVideoForm
      // The form seeds its state once; another link must start it afresh.
      key={`${query.character}:${query.world}:${query.kit}:${query.from}:${query.follow}:${query.language}`}
      maxBudgetUsd={config.maxBudgetUsd}
      interactiveDefault={config.interactiveByDefault}
      kits={kits}
      initialKit={kit?.id ?? null}
      start={from && translate ? inLanguage(from.spec, translate) : (from?.spec ?? kit?.defaults ?? null)}
      translate={translate !== null}
      previous={from && (query.follow || translate) ? { id: from.id, slug: from.slug, title: from.title } : null}
      samples={samplesFrom(jobs)}
      attachByPath={config.attachByPath}
      worlds={worlds}
      characters={characters}
      initialCharacter={character ? `${character.worldId}/${character.name}` : ""}
      withCharacter={query.character !== undefined}
      initialWorld={worlds.some((w) => w.id === world) ? world! : "new"}
      story={query.world !== undefined}
      hasBlender={blenderInstalled()}
      signedIn={signedInHosts()}
    />
  );
}
