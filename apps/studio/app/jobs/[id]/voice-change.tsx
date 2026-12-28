"use client";

import { VOICES, titleOf, voiceLabel, voiceLanguage, type Job } from "@filmwright/engine/types";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { VoicePicker } from "@/components/app/voice-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

const english = (id: string) => voiceLanguage(id) === "en";
const here = (id: string) => VOICES.kokoro!.voices.some((v) => v.id === id) && english(id);

/** Have a finished video's voiceover read again by someone else. */
export function ChangeVoice({ job, open, onOpenChange }: { job: Job; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [found, setFound] = useState<{ voices: { id: string; lines: number }[]; why?: string } | null>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let left = false;
    setFound(null);
    api<{ voices: { id: string; lines: number }[]; why?: string }>(`/api/jobs/${job.id}/voice`, { fallback: "Could not read this video's voices." })
      .catch((err: unknown) => ({ voices: [], why: err instanceof Error ? err.message : String(err) }))
      .then((r) => {
        if (left) return;
        setFound(r);
        setChosen(Object.fromEntries(r.voices.map((v) => [v.id, here(v.id) ? v.id : "am_michael"])));
      });
    return () => {
      left = true;
    };
  }, [open, job.id]);

  async function change() {
    setBusy(true);
    try {
      const next = await api<Job>(`/api/jobs/${job.id}/voice`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ voices: chosen }),
        fallback: "Could not change the voice.",
      });
      toast.push("success", "Making a new version", "This version is kept.");
      onOpenChange(false);
      router.push(`/jobs/${next.id}`);
    } catch (err) {
      toast.push("error", "Could not change the voice", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const lines = found?.voices.reduce((n, v) => n + v.lines, 0) ?? 0;
  const several = (found?.voices.length ?? 0) > 1;
  const same = found?.voices.every((v) => chosen[v.id] === v.id);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Change the voice" description={titleOf(job)}>
        <div className="space-y-4 p-5">
          {!found ? (
            <p className="text-[13px] text-muted">Looking at the voiceover…</p>
          ) : found.why ? (
            <p className="text-[13px] leading-relaxed text-muted">{found.why}</p>
          ) : (
            <>
              <p className="text-[13px] leading-relaxed text-muted">
                The same words, read again. Each sentence stays where it is, so the pictures still fit and the video is as long as before. It is free, and uses no AI.
              </p>
              {found.voices.map((v) => (
                <div key={v.id} className="space-y-1.5">
                  <p className="text-[12.5px] text-subtle">
                    {several ? `${voiceLabel(v.id)}, ${v.lines} ${v.lines === 1 ? "line" : "lines"}` : `Now: ${voiceLabel(v.id)}`}
                  </p>
                  <VoicePicker provider="kokoro" only={english} value={chosen[v.id] ?? v.id} onChange={(to) => setChosen((c) => ({ ...c, [v.id]: to }))} />
                </div>
              ))}
              {same && (
                <p className="text-[12.5px] leading-relaxed text-subtle">
                  This is the voice it has. Reading it again helps when the video was made before voices got their livelier melody.
                </p>
              )}
              <div className="flex items-center gap-3">
                <Button variant="primary" loading={busy} onClick={() => void change()}>
                  {same ? "Read it again" : "Change the voice"}
                </Button>
                <span className="text-[12px] text-subtle">
                  About {Math.max(1, Math.round((lines * 23) / 60))} min for {lines} {lines === 1 ? "line" : "lines"}, then the render.
                </span>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
