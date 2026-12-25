"use client";

import type { SavedWorld } from "@filmwright/engine";
import { Clapperboard, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

const words = (name: string) => {
  const said = name.replace(/[_-]/g, " ");
  return said[0]!.toUpperCase() + said.slice(1);
};

/** The characters and places of 3D stories, kept from one episode to the next. */
export function WorldsView({ initial, hasBlender }: { initial: SavedWorld[]; hasBlender: boolean }) {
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
      <p className="max-w-2xl text-[13px] leading-relaxed text-muted">
        The characters and places of your 3D stories. A new story’s are saved here once you approve its shots, so the
        next episode has the same ones.
      </p>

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
              {world.ready ? "Ready-made" : `${world.episodes} ${world.episodes === 1 ? "video" : "videos"}`}
            </p>
          </CardHeader>
          <CardContent className="space-y-4 pt-0">
            {world.about && <p className="max-w-2xl text-[13px] leading-relaxed text-muted">{world.about}</p>}
            {([["Characters", world.cast], ["Places", world.sets]] as const).map(([title, list]) => (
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
                        <p className="mt-1.5 text-[13px] text-fg">{words(d.name)}</p>
                        {d.about && <p className="line-clamp-3 text-[12px] leading-relaxed text-subtle">{d.about}</p>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {world.things.length + world.gestures.length > 0 && (
              <p className="text-[12px] text-subtle">Also: {[...world.things, ...world.gestures].map((n) => n.replace(/[_-]/g, " ")).join(", ")}</p>
            )}
            {hasBlender && (
              <Button asChild size="sm" variant="secondary">
                <Link href={`/new?world=${world.id}`}>
                  <Clapperboard />
                  New story here
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>
      ))}
      {!hasBlender && <p className="text-[12.5px] text-subtle">3D stories need Blender. Run: npm run setup -- --only blender</p>}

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
