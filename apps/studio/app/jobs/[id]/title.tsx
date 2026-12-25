"use client";

import { titleOf, type Job } from "@filmwright/engine/types";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

/** The video's name, which can be changed where it is read. */
export function VideoTitle({ job, onJob }: { job: Job; onJob: (job: Job) => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const title = draft?.trim();
    if (!title || title === titleOf(job)) return setDraft(null);
    setBusy(true);
    try {
      onJob(
        await api<Job>(`/api/jobs/${job.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title }),
          fallback: "Could not rename it.",
        }),
      );
      setDraft(null);
    } catch (err) {
      toast.push("error", "Could not rename it", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(titleOf(job))}
        title="Rename"
        className="group flex min-w-0 items-center gap-2 text-left"
      >
        <h2 className="truncate text-[17px] font-semibold tracking-tight">{titleOf(job)}</h2>
        <Pencil className="size-3.5 shrink-0 text-subtle transition-colors group-hover:text-fg" aria-hidden />
        <span className="sr-only">Rename</span>
      </button>
    );
  }
  return (
    <form onSubmit={save} className="flex min-w-0 flex-1 items-center gap-2">
      <Input
        autoFocus
        value={draft}
        maxLength={80}
        aria-label="Name of this video"
        className="max-w-md"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
      />
      <Button type="submit" size="sm" variant="primary" loading={busy}>Save</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
    </form>
  );
}
