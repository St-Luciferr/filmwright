"use client";

import type { Job } from "@filmwright/engine/types";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ErrorBox } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

/** What happens to the thing the run is waiting on at this moment. */
function openNow(job: Job): string | null {
  if (!job.pending) return null;
  if (job.pending.kind === "checkpoint") return "What is waiting for your review now is approved as it is.";
  if (job.pending.proposedSeconds !== undefined) return "It keeps to the length you asked for.";
  return "It answers its open question itself.";
}

/** Leave a run that stops to ask, and have it finish without you. */
export function AutoSwitch({
  job,
  open,
  onOpenChange,
  onJob,
}: {
  job: Job;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onJob: (job: Job) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = openNow(job);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      onJob(
        await api<Job>(`/api/jobs/${job.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ interactive: false }),
          fallback: "Could not switch it.",
        }),
      );
      toast.push("success", "It carries on by itself", "Keep this computer and filmwright running.");
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent title="Finish without you?" description="It stops asking and makes the final video by itself.">
        <div className="space-y-3 p-5 text-[13px] leading-relaxed text-muted">
          {now && <p className="font-medium text-fg">{now}</p>}
          <p>
            From here it makes its own choices from your brief, and renders without waiting for your
            approval. You can still send it a note, and ask for changes when it is done.
          </p>
          <p>This run cannot be switched back.</p>
          {error && <ErrorBox title="Could not switch it">{error}</ErrorBox>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={go}>
              Switch to automatic
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
