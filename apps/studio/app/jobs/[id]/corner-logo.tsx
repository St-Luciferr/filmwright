"use client";

import { titleOf, type Job, type Kit } from "@filmwright/engine/types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoImage } from "@/components/app/logo-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

/** Put a brand's logo on a finished video, or take it off. */
export function CornerLogo({ job, open, onOpenChange }: { job: Job; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [kits, setKits] = useState<Kit[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const on = job.spec.watermark;

  useEffect(() => {
    if (!open) return;
    let left = false;
    api<{ kits: Kit[] }>("/api/kits", { fallback: "Could not read the brand kits." })
      .then((r) => !left && setKits(r.kits.filter((k) => k.logo)))
      .catch(() => !left && setKits([]));
    return () => {
      left = true;
    };
  }, [open]);

  async function change(kitId: string | null) {
    setBusy(kitId ?? "off");
    try {
      const next = await api<Job>(`/api/jobs/${job.id}/logo`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kitId }),
        fallback: "Could not change the logo.",
      });
      toast.push("success", "Making a new version", "This version is kept.");
      onOpenChange(false);
      router.push(`/jobs/${next.id}`);
    } catch (err) {
      toast.push("error", "Could not change the logo", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const others = (kits ?? []).filter((k) => k.logo !== on);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Logo in the corner" description={titleOf(job)}>
        <div className="space-y-4 p-5">
          <p className="text-[13px] leading-relaxed text-muted">
            The logo stays in the bottom right corner for the whole video. This renders a new version. It is free, and uses no AI.
          </p>
          {on && (
            <div className="flex items-center gap-3">
              <LogoImage logo={on} name="" />
              <span className="flex-1 text-[13px] text-muted">On this video now</span>
              <Button size="sm" variant="secondary" loading={busy === "off"} disabled={busy !== null} onClick={() => void change(null)}>Take it off</Button>
            </div>
          )}
          {others.map((k) => (
            <div key={k.id} className="flex items-center gap-3">
              <LogoImage logo={k.logo!} name={k.name} />
              <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{k.name}</span>
              <Button size="sm" variant={on ? "secondary" : "primary"} loading={busy === k.id} disabled={busy !== null} onClick={() => void change(k.id)}>
                {on ? "Use this one" : "Add it"}
              </Button>
            </div>
          ))}
          {kits !== null && !kits.length && (
            <p className="text-[13px] text-muted">
              No brand kit has a logo yet.{" "}
              <Link href="/kits" className="text-accent hover:underline">Add one under Brand kits</Link>.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
