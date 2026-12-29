"use client";

import type { SavedPack, SavedWorld } from "@filmwright/engine";
import type { Job } from "@filmwright/engine/types";
import { Clapperboard, Paintbrush, Pencil, Plus, Smile, Trash2, X } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { JobRow } from "@/components/app/job-row";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { words } from "@/lib/format";
import { Expressions } from "./expressions";
import { addLink } from "./next-up";
import { StorySoFar } from "./story-so-far";

/** The characters and places of 3D stories, kept from one episode to the next. */
export function WorldsView({ initial, packs, builds, videos, hasBlender }: { initial: SavedWorld[]; /** By world and character. */ packs: Record<string, SavedPack | null>; builds: Job[]; /** The page of each episode's video, by its project. */ videos: Record<string, string>; hasBlender: boolean }) {
  const toast = useToast();
  const [worlds, setWorlds] = React.useState(initial);
  const [removing, setRemoving] = React.useState<SavedWorld | null>(null);
  const [naming, setNaming] = React.useState<{ id: string; name: string } | null>(null);
  const [zoom, setZoom] = React.useState<{ src: string; name: string } | null>(null);

  async function rename(event: React.FormEvent) {
    event.preventDefault();
    if (!naming?.name.trim()) return;
    try {
      await api(`/api/worlds/${naming.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: naming.name }), fallback: "Could not rename it." });
      setWorlds((all) => all.map((w) => (w.id === naming.id ? { ...w, name: naming.name.trim() } : w)));
      setNaming(null);
    } catch (err) {
      toast.push("error", "Could not rename it", err instanceof Error ? err.message : String(err));
    }
  }

  /** Take one off the list of what is still to be made. */
  async function drop(world: SavedWorld, key: string) {
    try {
      await api(`/api/worlds/${world.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ drop: key }), fallback: "Could not remove it." });
      setWorlds((all) => all.map((w) => (w.id === world.id ? { ...w, planned: w.planned.filter((p) => `${p.kind}/${p.name}` !== key) } : w)));
    } catch (err) {
      toast.push("error", "Could not remove it", err instanceof Error ? err.message : String(err));
    }
  }

  async function remove(world: SavedWorld) {
    try {
      await api(`/api/worlds/${world.id}`, { method: "DELETE", fallback: "Could not delete it." });
      setWorlds((all) => all.filter((w) => w.id !== world.id));
    } catch (err) {
      toast.push("error", "Could not delete it", err instanceof Error ? err.message : String(err));
    }
    setRemoving(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-[13px] leading-relaxed text-muted">
          The characters and places of your 3D stories and anime. Build them here by themselves, or let a new story make its own:
          those are saved once you approve its shots, with what happens in it, so the next episode goes on from there. A character’s expressions can be used in every type of video.
        </p>
        {hasBlender && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary" size="sm">
              <Link href="/worlds/build?make=character"><Smile />Make a character</Link>
            </Button>
            <Button asChild variant="primary" size="sm">
              <Link href="/worlds/build"><Plus />Build a world</Link>
            </Button>
          </div>
        )}
      </div>

      {builds.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Being made</CardTitle></CardHeader>
          <CardContent className="pt-0">
            <div className="-mx-1.5">{builds.map((job) => <JobRow key={job.id} job={job} />)}</div>
          </CardContent>
        </Card>
      )}

      {worlds.map((world) => (
        <Card key={world.id}>
          <CardHeader
            actions={
              !world.ready && (
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" aria-label={`Rename ${world.name}`} onClick={() => setNaming({ id: world.id, name: world.name })}>
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={`Delete ${world.name}`} onClick={() => setRemoving(world)}>
                    <Trash2 />
                  </Button>
                </div>
              )
            }
          >
            {naming?.id === world.id ? (
              <form onSubmit={rename} className="flex max-w-sm gap-2">
                <Input autoFocus aria-label="Name" maxLength={60} value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} onKeyDown={(e) => e.key === "Escape" && setNaming(null)} />
                <Button size="sm" type="submit" disabled={!naming.name.trim()}>Save</Button>
              </form>
            ) : (
              <CardTitle>{world.name}</CardTitle>
            )}
            <p className="mt-0.5 text-[12px] text-subtle">
              {world.style === "anime" ? "Anime · " : ""}{world.ready ? "Ready-made" : !world.episodes ? "No videos yet" : `${world.episodes} ${world.episodes === 1 ? "video" : "videos"}`}
            </p>
          </CardHeader>
          <CardContent className="space-y-4 pt-0">
            {world.about && <p className="max-w-2xl text-[13px] leading-relaxed text-muted">{world.about}</p>}
            <StorySoFar worldId={world.id} story={world.story} videos={videos} onChange={(story) => setWorlds((all) => all.map((w) => (w.id === world.id ? { ...w, story } : w)))} />
            {([["Characters", "cast", world.cast], ["Places", "sets", world.sets]] as const).filter(([, , list]) => list.length > 0 || (hasBlender && !world.ready)).map(([title, kind, list]) => (
              <section key={title}>
                <h3 className="mb-2 text-[12px] font-medium text-subtle">{title}</h3>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {list.map((d) => {
                    const src = d.picture && `/api/worlds/${world.id}/image?file=${encodeURIComponent(d.picture)}`;
                    return (
                      <li key={d.name} className="min-w-0">
                        {src && (
                          <button
                            type="button"
                            title="Enlarge"
                            onClick={() => setZoom({ src, name: words(d.name) })}
                            className="block w-full overflow-hidden rounded-control border border-line bg-inset transition-colors hover:border-line-strong"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={src} alt={`${words(d.name)}, from several sides`} loading="lazy" className="block w-full" />
                          </button>
                        )}
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <p className="truncate text-[13px] text-fg">{words(d.name)}</p>
                          {hasBlender && (
                            <Link href={`/worlds/build?world=${world.id}&design=${kind}/${d.name}`} aria-label={`Change ${words(d.name)}`} className="shrink-0 text-[12px] text-subtle hover:text-fg hover:underline">
                              Change
                            </Link>
                          )}
                        </div>
                        {"person" in d && d.person && (
                          <div className="mt-1.5 mb-1">
                            <Expressions
                              worldId={world.id}
                              name={d.name}
                              pack={packs[`${world.id}/${d.name}`] ?? null}
                              making={builds.find((j) => ["queued", "running"].includes(j.status) && j.pack?.worldId === world.id && j.pack.name === d.name)?.id ?? null}
                              hasBlender={hasBlender}
                            />
                          </div>
                        )}
                        {d.about && <p className="line-clamp-3 text-[12px] leading-relaxed text-subtle">{d.about}</p>}
                      </li>
                    );
                  })}
                  {hasBlender && world.planned.filter((p) => p.kind === kind).map((p) => (
                    <li key={`planned ${p.name}`} className="flex min-w-0 flex-col rounded-control border border-dashed border-line-strong p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-[13px] text-fg">{words(p.name)}</p>
                        <button type="button" aria-label={`Do not make ${words(p.name)}`} title="Take it off the list" onClick={() => drop(world, `${p.kind}/${p.name}`)} className="shrink-0 text-subtle hover:text-fg">
                          <X className="size-3.5" />
                        </button>
                      </div>
                      <p className="text-[11.5px] text-subtle">Still to make</p>
                      <p className="mt-1.5 mb-3 line-clamp-4 text-[12px] leading-relaxed text-muted" title={p.about}>{p.about}</p>
                      <Button asChild size="sm" variant="secondary" className="mt-auto self-start"><Link href={addLink(world.id, p.kind, p.name)}>Make it</Link></Button>
                    </li>
                  ))}
                  {hasBlender && !world.ready && (
                    <li className="min-w-0">
                      <Link href={addLink(world.id, kind)} className="flex h-full min-h-28 flex-col items-center justify-center gap-1.5 rounded-control border border-dashed border-line px-3 text-center text-[13px] text-muted transition-colors hover:border-line-strong hover:text-fg">
                        <Plus className="size-4" />
                        {kind === "cast" ? "Add a character" : "Add a place"}
                      </Link>
                    </li>
                  )}
                </ul>
              </section>
            ))}
            {world.things.length + world.gestures.length > 0 && (
              <p className="text-[12px] text-subtle">Also: {[...world.things, ...world.gestures].map((n) => n.replace(/[_-]/g, " ")).join(", ")}</p>
            )}
            {world.studied.length > 0 && (
              <p className="max-w-2xl text-[12px] leading-relaxed text-subtle">
                Proportions studied from{" "}
                {world.studied.map((c, i) => (
                  <React.Fragment key={c.url}>
                    {i > 0 && ", "}
                    <a href={c.url} target="_blank" rel="noreferrer" className="underline hover:text-fg">{c.name}</a> by {c.author} ({c.licence})
                  </React.Fragment>
                ))}
                . None of these models is in your videos.
              </p>
            )}
            {hasBlender && (
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant={world.story.episodes.length ? "primary" : "secondary"}>
                  <Link href={`/new?world=${world.id}`}>
                    <Clapperboard />
                    {world.story.episodes.length ? `Make episode ${world.story.episodes.at(-1)!.number + 1}` : "New story here"}
                  </Link>
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <Link href={`/worlds/build?world=${world.id}`}>
                    <Paintbrush />
                    Change or add to it
                  </Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ))}
      {!hasBlender && <p className="text-[12.5px] text-subtle">3D stories and anime need Blender. Run: npm run setup -- --only blender</p>}

      <Dialog open={zoom !== null} onOpenChange={(open) => !open && setZoom(null)}>
        <DialogContent title={zoom?.name ?? ""} className="max-w-5xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {zoom && <img src={zoom.src} alt="" className="max-h-[75vh] w-full object-contain p-4" />}
        </DialogContent>
      </Dialog>

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent title={`Delete ${removing?.name ?? "this world"}?`} description="New stories can no longer be set in it. Videos already made keep their own copy.">
          <div className="flex justify-end gap-2 p-5">
            <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => removing && remove(removing)}>Delete world</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
