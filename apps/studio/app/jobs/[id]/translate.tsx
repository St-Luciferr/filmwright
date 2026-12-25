"use client";

import { titleOf, voiceFor, type Job } from "@filmwright/engine/types";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { LANGUAGES } from "@/lib/languages";
import { cn } from "@/lib/utils";

/** Choose the language, then see its form filled in. Nothing starts here. */
export function Translate({ job, open, onOpenChange }: { job: Job; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [language, setLanguage] = useState("");
  const silent = job.spec.narration && language !== "" && !voiceFor(language);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Make it in another language" description={titleOf(job)}>
        <div className="space-y-4 p-5">
          <p className="text-[13px] leading-relaxed text-muted">
            A new video with the same scenes, design and music. What is said and shown is written again in the language you choose.
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Language">
            {Object.entries(LANGUAGES)
              .filter(([code]) => code !== job.spec.language)
              .map(([code, name]) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={language === code}
                  onClick={() => setLanguage(code)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-[13px] transition-colors",
                    language === code ? "border-accent/50 bg-accent-dim/50 text-fg" : "border-line bg-inset text-muted hover:border-line-strong hover:text-fg",
                  )}
                >
                  {name}
                </button>
              ))}
          </div>
          {silent && (
            <p className="text-[12.5px] leading-relaxed text-warn">
              There is no {LANGUAGES[language]} voice here, so this one will have the words on screen and no voiceover.
            </p>
          )}
          <div className="flex items-center gap-3">
            <Button variant="primary" disabled={!language} onClick={() => router.push(`/new?from=${job.id}&language=${language}`)}>
              Continue
            </Button>
            <span className="text-[12px] text-subtle">You see the cost before it starts.</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
