"use client";

import type { Job } from "@filmwright/engine/types";
import { ExternalLink, PenLine, RotateCcw, SquareCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorBox } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { api, postJson } from "@/lib/api";
import { relative } from "@/lib/format";

type EditRecord = { at: string; files: string[]; changes: string[] };
type State = {
  open: boolean;
  url?: string;
  openedAt?: string;
  refused?: string;
  edits: EditRecord[];
};

/**
 * Edit the timeline by hand: HyperFrames' own editor, opened on this project.
 *
 * At the pre-render gate the edits go with whichever answer the person gives —
 * approving checks them and renders them, requesting changes hands them to the
 * agent with an instruction to keep them. On a finished run they need a
 * re-render to reach the mp4, which this offers once the editor is closed.
 */
export function HandEdit({ job, atGate }: { job: Pick<Job, "id">; atGate: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const url = `/api/jobs/${job.id}/editor`;
  const [state, setState] = React.useState<State | null>(null);
  const [busy, setBusy] = React.useState<"open" | "close" | "render" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [last, setLast] = React.useState<EditRecord | null>(null);

  const load = React.useCallback(async () => {
    try {
      setState(await api<State>(url));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [url]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // While it is open, notice the editor going away (closed by a run starting,
  // or its server stopped) without a reload.
  React.useEffect(() => {
    if (!state?.open) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [state?.open, load]);

  async function open() {
    // Opened now, while the click still counts as a user gesture; starting the
    // editor takes a few seconds and a window opened after that is blocked.
    const tab = window.open("about:blank", "_blank");
    setBusy("open");
    setError(null);
    try {
      const s = await postJson<State>(url, {}, "Could not open the editor.");
      if (tab && s.url) tab.location.href = s.url;
      else tab?.close();
      await load();
    } catch (err) {
      tab?.close();
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function close() {
    setBusy("close");
    setError(null);
    try {
      const { record } = await api<{ record: EditRecord | null }>(url, {
        method: "DELETE",
        fallback: "Could not close the editor.",
      });
      setLast(record);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function rerender() {
    setBusy("render");
    setError(null);
    try {
      const data = await postJson<Job>(
        `/api/jobs/${job.id}/render`,
        { reason: "hand edit" },
        "Could not queue a render.",
      );
      toast.push("success", "Re-rendering", "No authoring session — this one only renders, and costs nothing.");
      router.push(`/jobs/${data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  }

  if (!state) {
    return error ? <ErrorBox>{error}</ErrorBox> : null;
  }

  const changed = last && last.files.length > 0;

  return (
    <div className="space-y-3 rounded-control border border-line bg-inset p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-xl space-y-1">
          <p className="flex items-center gap-2 text-[13px] font-medium text-fg">
            <PenLine className="size-3.5 text-muted" />
            Edit the timeline by hand
            {state.open && <Badge tone="info">open</Badge>}
          </p>
          <p className="text-[12.5px] leading-relaxed text-subtle">
            {state.open
              ? atGate
                ? "Move, trim, split or mute clips, change layers and volume, nudge text. When you are done, close the editor, then approve to render your edits or request changes — the agent is told what you did and keeps it."
                : "Your changes save as you make them. Close the editor when you are done, then re-render to see them in the video."
              : atGate
                ? "Fix small things yourself before it renders: clip timing, layer order, volume, wording. Opens HyperFrames' editor in a new tab."
                : "Fix small things yourself: clip timing, layer order, volume, wording. Opens HyperFrames' editor in a new tab; re-render afterwards."}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {state.open ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => window.open(state.url, "_blank")}>
                <ExternalLink />
                Show editor
              </Button>
              <Button size="sm" variant="primary" loading={busy === "close"} onClick={() => void close()}>
                {busy !== "close" && <SquareCheck />}
                Done editing
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              loading={busy === "open"}
              disabled={!!state.refused}
              title={state.refused}
              onClick={() => void open()}
            >
              {busy !== "open" && <PenLine />}
              {busy === "open" ? "Starting the editor…" : "Open the editor"}
            </Button>
          )}
        </div>
      </div>

      {!state.open && state.refused && (
        <p className="text-[12px] leading-relaxed text-subtle">{state.refused}</p>
      )}

      {last && !state.open && (
        <div className="space-y-2 rounded-control border border-accent/25 bg-accent-dim/40 px-3 py-2.5">
          <p className="text-[12.5px] text-accent">
            {changed
              ? atGate
                ? "Edits saved. Approve to check and render them, or request changes and the agent will keep them."
                : "Edits saved to the project. The video still shows the old cut."
              : "The editor is closed. Nothing was changed."}
          </p>
          {changed && !atGate && (
            <Button size="sm" variant="primary" loading={busy === "render"} onClick={() => void rerender()}>
              {busy !== "render" && <RotateCcw />}
              Re-render the video
            </Button>
          )}
        </div>
      )}

      {state.edits.length > 0 && (
        <details className="text-[12px]">
          <summary className="cursor-pointer text-subtle hover:text-fg">
            Hand edits in this project ({state.edits.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {state.edits.map((e) => (
              <li key={e.at}>
                <p className="text-subtle">{relative(e.at)}</p>
                <ul className="mt-0.5 space-y-0.5 font-mono text-[11.5px] text-muted">
                  {(e.changes.length ? e.changes : e.files).map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}

      {error && <ErrorBox title="Editor">{error}</ErrorBox>}
    </div>
  );
}
