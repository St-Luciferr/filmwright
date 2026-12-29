"use client";

import type { SavedWorld } from "@filmwright/engine";
import { Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

type Story = SavedWorld["story"];

/** What has happened in a world, episode by episode. The next one is written from this, so it can be corrected. */
export function StorySoFar({ worldId, story, videos, onChange }: { worldId: string; story: Story; videos: Record<string, string>; onChange: (story: Story) => void }) {
  const toast = useToast();
  const [editing, setEditing] = React.useState<{ slug: string; summary: string } | null>(null);
  const [leaving, setLeaving] = React.useState<Story["episodes"][number] | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (!story.episodes.length) return null;

  async function change(slug: string, body: { summary: string } | { forget: true }) {
    setBusy(true);
    try {
      await api(`/api/worlds/${worldId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ episode: slug, ...body }), fallback: "Could not save it." });
      const last = story.episodes.at(-1)?.slug === slug;
      onChange(
        "forget" in body
          ? { ...story, episodes: story.episodes.filter((e) => e.slug !== slug), next: last ? [] : story.next }
          : { ...story, episodes: story.episodes.map((e) => (e.slug === slug ? { ...e, summary: body.summary.trim() } : e)) },
      );
      setEditing(null);
      setLeaving(null);
    } catch (err) {
      toast.push("error", "Could not save it", err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  }

  return (
    <section>
      <h3 className="mb-2 text-[12px] font-medium text-subtle">The story so far</h3>
      {story.premise && <p className="mb-3 max-w-2xl text-[13px] leading-relaxed text-muted">{story.premise}</p>}
      <ol className="max-w-2xl divide-y divide-line border-y border-line">
        {story.episodes.map((e) => (
          <li key={e.slug} className="py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 text-[13px] font-medium text-fg">
                <span className="text-subtle">Episode {e.number}. </span>
                {videos[e.slug] ? <Link href={videos[e.slug]!} className="hover:underline">{e.title}</Link> : e.title}
              </p>
              <div className="-my-1 flex shrink-0">
                <Button variant="ghost" size="icon" aria-label={`Correct what happens in ${e.title}`} title="Correct it" onClick={() => setEditing({ slug: e.slug, summary: e.summary })}><Pencil /></Button>
                <Button variant="ghost" size="icon" aria-label={`Leave ${e.title} out of the story`} title="Leave it out of the story" onClick={() => setLeaving(e)}><Trash2 /></Button>
              </div>
            </div>
            {editing?.slug === e.slug ? (
              <form className="mt-2 space-y-2" onSubmit={(event) => { event.preventDefault(); if (editing.summary.trim()) void change(e.slug, { summary: editing.summary }); }}>
                <Textarea autoFocus aria-label="What happens in it" rows={4} maxLength={1200} value={editing.summary} onChange={(event) => setEditing({ ...editing, summary: event.target.value })} />
                <div className="flex gap-2">
                  <Button size="sm" type="submit" loading={busy} disabled={!editing.summary.trim()}>Save</Button>
                  <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{e.summary}</p>
            )}
          </li>
        ))}
      </ol>
      <Dialog open={leaving !== null} onOpenChange={(open) => !open && setLeaving(null)}>
        <DialogContent title={`Leave “${leaving?.title ?? ""}” out of the story?`} description="The next episode will not know that it happened. The video stays, and so do the characters and places it made.">
          <div className="flex justify-end gap-2 p-5">
            <Button variant="ghost" onClick={() => setLeaving(null)}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={() => leaving && change(leaving.slug, { forget: true })}>Leave it out</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
