"use client";

import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { readDraft, saveDraft } from "@/lib/draft";
import { IDEAS } from "@/lib/ideas";

/** The first thing on the home page: say what you want, then choose the rest. */
export function StartBox() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [resumed, setResumed] = useState(false);
  useEffect(() => {
    const draft = readDraft();
    if (draft) {
      setPrompt(draft.prompt);
      setResumed(true);
    }
  }, []);

  /** The form opens from the draft, so what is typed here is waiting there. */
  function go(next: { prompt: string; workflow?: string }) {
    if (next.prompt.trim()) saveDraft({ ...(resumed ? readDraft() : null), ...next });
    router.push("/new");
  }

  return (
    <section className="rounded-card border border-line bg-raised p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go({ prompt });
        }}
      >
        <label htmlFor="start" className="block text-[17px] font-semibold tracking-tight">
          What video do you want to make?
        </label>
        <textarea
          id="start"
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go({ prompt });
          }}
          placeholder="Describe it in your own words: what it is about, who it is for, and how it should feel."
          className="mt-3 w-full resize-y rounded-control border border-line bg-inset px-3.5 py-3 text-[14px] leading-relaxed placeholder:text-subtle hover:border-line-strong focus:border-accent focus:outline-none"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!prompt.trim() && (
            <>
              <span className="text-[12px] text-subtle">Or start from</span>
              {IDEAS.map((idea) => (
                <button
                  key={idea.label}
                  type="button"
                  onClick={() => go(idea)}
                  className="rounded-full border border-line bg-inset px-3 py-1 text-[12px] text-muted transition-colors hover:border-line-strong hover:text-fg"
                >
                  {idea.label}
                </button>
              ))}
            </>
          )}
          {resumed && prompt.trim() && <span className="text-[12px] text-subtle">Your unfinished draft</span>}
          <Button type="submit" variant="primary" className="ml-auto">
            Continue
            <ArrowRight />
          </Button>
        </div>
      </form>
      <p className="mt-2 text-[12px] text-subtle">Next you choose the length and sound, and see what it should cost. Nothing starts yet.</p>
    </section>
  );
}
