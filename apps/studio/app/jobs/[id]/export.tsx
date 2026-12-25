"use client";

import { EXPORTS, exportFor, type ExportId, type Job } from "@filmwright/engine/types";
import { Check, Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { postJson } from "@/lib/api";

const size = (bytes: number) => (bytes < 1e6 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

/** The same video for other places, made on this computer. */
export function Exports({ job }: { job: Job }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [made, setMade] = useState<Record<string, number>>({});

  async function get(id: ExportId) {
    setBusy(id);
    try {
      const url = `/api/jobs/${job.id}/export?as=${id}`;
      const { bytes } = await postJson<{ bytes: number }>(url, {}, "That version could not be made.");
      setMade((m) => ({ ...m, [id]: bytes }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "";
      link.click();
    } catch (err) {
      toast.push("error", "Could not save it", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="md:col-span-2">
      <CardHeader>
        <CardTitle>Save it for somewhere else</CardTitle>
        <p className="mt-0.5 text-[12.5px] text-subtle">
          Free, and takes a few seconds. Another shape keeps the whole picture and softly fills the space around it.
        </p>
      </CardHeader>
      <CardContent className="grid gap-2 pt-0 sm:grid-cols-2 lg:grid-cols-3">
        {exportFor(job.spec.aspect).map((id) => ({ id, ...EXPORTS[id] })).map((k) => (
          <button
            key={k.id}
            type="button"
            disabled={busy !== null}
            onClick={() => void get(k.id)}
            className="flex items-center gap-3 rounded-control border border-line bg-inset px-3 py-2.5 text-left transition-colors hover:border-line-strong disabled:opacity-60"
          >
            {busy === k.id ? (
              <Loader2 className="size-4 shrink-0 animate-spin text-info" />
            ) : made[k.id] ? (
              <Check className="size-4 shrink-0 text-accent" />
            ) : (
              <Download className="size-4 shrink-0 text-muted" />
            )}
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-fg">{k.label}</span>
              <span className="block text-[12px] leading-snug text-subtle">
                {busy === k.id ? "Making it…" : made[k.id] ? `Saved, ${size(made[k.id]!)}` : k.about}
              </span>
            </span>
          </button>
        ))}
      </CardContent>
    </Card>
  );
}
