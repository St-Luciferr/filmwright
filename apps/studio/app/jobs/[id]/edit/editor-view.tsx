"use client";

import { titleOf, type Job } from "@filmwright/engine/types";
import { ArrowLeft, Loader2, SquareCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorBox } from "@/components/ui/feedback";
import { api, postJson } from "@/lib/api";

type State = { open: boolean; responding?: boolean; url?: string; refused?: string };
type Phase =
  | { kind: "starting" }
  | { kind: "open"; url: string }
  | { kind: "refused"; why: string }
  | { kind: "lost" };

/**
 * The editor under the name this page was opened with. `localhost` inside
 * `127.0.0.1` is another site to the browser, which then withholds the cookie
 * the editor signs its requests with.
 */
function onThisHost(url: string): string {
  const u = new URL(url);
  if (window.location.hostname === "127.0.0.1") u.hostname = "127.0.0.1";
  return u.href;
}

/**
 * The timeline editor, inside the studio.
 *
 * The editor is HyperFrames' own Studio, served through `scripts/editor-proxy.mjs`
 * with HeyGen's header and agent prompts taken out. This page supplies what the
 * Studio cannot know: which run it belongs to, the way back, and **Done
 * editing**, which closes it and records what changed.
 */
export function EditorView({ job }: { job: Job }) {
  const router = useRouter();
  const url = `/api/jobs/${job.id}/editor`;
  const [phase, setPhase] = React.useState<Phase>({ kind: "starting" });
  const [closing, setClosing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const atGate = job.pending?.kind === "checkpoint" && job.pending.stage === "pre-render";

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await api<State>(url);
        if (cancelled) return;
        if (s.refused) return setPhase({ kind: "refused", why: s.refused });
        // Also when it is already open: that returns the same editor with a
        // fresh link, since the one it was opened with expires.
        const opened = await postJson<State>(url, {}, "Could not open the editor.");
        if (!cancelled && opened.url) setPhase({ kind: "open", url: onThisHost(opened.url) });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url]);

  // A run starting in this project closes the editor under the person. Say so
  // rather than leaving a frame that has stopped saving.
  React.useEffect(() => {
    if (phase.kind !== "open") return;
    const t = setInterval(async () => {
      try {
        const s = await api<State>(url);
        if (!s.open) setPhase({ kind: "lost" });
      } catch {
        // A missed poll is not a closed editor.
      }
    }, 5000);
    return () => clearInterval(t);
  }, [phase.kind, url]);

  async function done() {
    setClosing(true);
    setError(null);
    try {
      const { record } = await api<{ record: { files: string[] } | null }>(url, {
        method: "DELETE",
        fallback: "Could not close the editor.",
      });
      const edited = record?.files.length ? "saved" : "none";
      router.push(`/jobs/${job.id}?edited=${edited}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setClosing(false);
    }
  }

  return (
    <div className="flex h-[calc(100vh-3.5rem)] min-h-[560px] flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line bg-inset px-4 py-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/jobs/${job.id}`}>
            <ArrowLeft />
            Back
          </Link>
        </Button>
        <span className="truncate text-[13.5px] font-medium text-fg">{titleOf(job)}</span>
        {atGate && <Badge tone="warn">pre-render review</Badge>}
        <span className="hidden text-[12px] text-subtle md:inline">
          Changes save as you make them.{" "}
          {atGate
            ? "When you are done, approve or request changes on the review."
            : "Re-render afterwards to see them in the video."}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {phase.kind === "open" && (
            <Button size="sm" variant="primary" loading={closing} onClick={() => void done()}>
              {!closing && <SquareCheck />}
              Done editing
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4">
          <ErrorBox title="Editor">{error}</ErrorBox>
        </div>
      )}

      {phase.kind === "starting" && !error && (
        <div className="flex flex-1 items-center justify-center gap-2 text-[13px] text-subtle">
          <Loader2 className="size-4 animate-spin" />
          Starting the editor…
        </div>
      )}

      {phase.kind === "refused" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="max-w-md text-[13px] leading-relaxed text-muted">{phase.why}</p>
          <Button asChild size="sm" variant="secondary">
            <Link href={`/jobs/${job.id}`}>Back to the run</Link>
          </Button>
        </div>
      )}

      {phase.kind === "lost" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="max-w-md text-[13px] leading-relaxed text-muted">
            The editor was closed, most likely because a run started in this project.
            Everything you changed up to then is kept.
          </p>
          <Button asChild size="sm" variant="secondary">
            <Link href={`/jobs/${job.id}`}>Back to the run</Link>
          </Button>
        </div>
      )}

      {phase.kind === "open" && (
        <iframe
          src={phase.url}
          title={`Timeline editor — ${titleOf(job)}`}
          className="min-h-0 w-full flex-1 border-0 bg-base"
          allow="clipboard-read; clipboard-write; fullscreen"
        />
      )}
    </div>
  );
}
