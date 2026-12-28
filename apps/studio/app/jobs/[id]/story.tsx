"use client";

import type { Job, JobEvent } from "@filmwright/engine/types";
import { Check, CircleHelp, FileText, Film, Image as ImageIcon, Info, Loader2, Music, TriangleAlert, Video } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CopyButton } from "@/components/app/copy-button";
import { Markdown } from "@/components/ui/markdown";
import { duration, jobDuration, money } from "@/lib/format";
import { asked, storyOf, type StoryItem } from "@/lib/story";
import { cn } from "@/lib/utils";

/** Longer than this, a message starts folded. */
const LONG = 700;

function Fold({ text, children, onDark }: { text: string; children: React.ReactNode; onDark?: boolean }) {
  const [open, setOpen] = useState(false);
  if (text.length <= LONG) return children;
  return (
    <>
      <div
        className={cn("overflow-hidden", !open && "max-h-44")}
        style={open ? undefined : { maskImage: "linear-gradient(#000 65%, transparent)" }}
      >
        {children}
      </div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn("mt-1 text-[12px] hover:underline", onDark ? "text-accent" : "text-muted hover:text-fg")}
      >
        {open ? "Show less" : "Show all"}
      </button>
    </>
  );
}

function You({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-card rounded-br-sm border border-accent/20 bg-accent-dim/45 px-3.5 py-2.5">
        <div className="mb-0.5 flex items-center justify-between gap-3">
          <span className="text-[11px] font-semibold text-accent">You</span>
          <CopyButton text={text} label="Copy what you wrote" className="-mr-1" />
        </div>
        <Fold text={text} onDark>
          <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-fg">{text}</p>
        </Fold>
        {children}
      </div>
    </div>
  );
}

function Clips({ job }: { job: Job }) {
  if (!job.spec.clips?.length) return null;
  return (
    <ul className="mt-2 space-y-1 border-t border-accent/15 pt-2">
      {job.spec.clips.map((c) => (
        <li key={c.id} className="flex items-start gap-1.5 text-[12px] text-muted">
          {c.kind === "image" ? <ImageIcon className="mt-0.5 size-3.5 shrink-0" /> : c.kind === "audio" ? <Music className="mt-0.5 size-3.5 shrink-0" /> : c.kind === "document" ? <FileText className="mt-0.5 size-3.5 shrink-0" /> : <Video className="mt-0.5 size-3.5 shrink-0" />}
          <span className="min-w-0 break-words">
            <span className="text-fg">{c.name}</span>
            {c.note ? ` — ${c.note}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Item({ item }: { item: StoryItem }) {
  switch (item.kind) {
    case "you":
      return <You text={item.text} />;
    case "ai":
      return (
        <div className="max-w-[92%]">
          <Fold text={item.text}>
            <Markdown className="text-[13.5px] [&_p]:my-1.5">{item.text}</Markdown>
          </Fold>
        </div>
      );
    case "question":
      return (
        <div className="max-w-[92%] rounded-card border border-warn/25 bg-warn-dim/25 px-3.5 py-2.5 text-[13.5px]">
          <p className="flex items-start gap-2 text-fg">
            <CircleHelp className="mt-0.5 size-4 shrink-0 text-warn" />
            {item.text}
          </p>
          {item.options.length > 0 && <p className="mt-1 pl-6 text-[12px] text-subtle">{item.options.join(" · ")}</p>}
        </div>
      );
    case "step":
      return (
        <div className="flex items-center gap-2 text-[12.5px] text-muted">
          <Check className="size-3.5 shrink-0 text-accent" />
          <span className="font-medium text-fg">{item.label}</span>
          <span className="tabular text-subtle">
            {[item.ms !== undefined && duration(item.ms), item.usd !== undefined && item.usd >= 0.005 && money(item.usd)]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span className="h-px flex-1 bg-line" aria-hidden />
        </div>
      );
    case "note":
      return (
        <p className={cn("flex items-start gap-2 text-[13px] leading-relaxed", item.bad ? "text-err" : "text-muted")}>
          {item.bad ? <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> : <Info className="mt-0.5 size-3.5 shrink-0" />}
          <span className="min-w-0 break-words">{item.text}</span>
        </p>
      );
  }
}

/** How a version ended, as one line. */
function Outcome({ job, current }: { job: Job; current?: boolean }) {
  const line = (
    <>
      <Film className="size-4 shrink-0 text-accent" />
      <span className="font-medium text-fg">Version {job.version ?? 1}{current ? " is ready" : ""}</span>
      <span className="tabular ml-auto shrink-0 text-[12px] text-subtle">
        {[duration(jobDuration(job)), job.costUsd !== undefined && money(job.costUsd)].filter(Boolean).join(" · ")}
      </span>
    </>
  );
  const box = "flex items-center gap-2 rounded-card border border-line bg-raised px-3.5 py-2.5 text-[13px]";
  return current ? (
    <div className={box}>{line}</div>
  ) : (
    <Link href={`/jobs/${job.id}`} className={cn(box, "transition-colors hover:border-line-strong")}>
      {line}
    </Link>
  );
}

function Ask({ job }: { job: Job }) {
  const text = asked(job);
  if (text) return <You text={text}><Clips job={job} /></You>;
  return job.renderReason ? <Item item={{ kind: "note", at: job.createdAt, text: `Rendered again: ${job.renderReason}` }} /> : null;
}

/**
 * The whole conversation about a video: the prompt, each earlier version and
 * what was asked of it, then this one as it happened.
 */
export function Story({
  job,
  events,
  versions,
  loaded,
  working,
}: {
  job: Job;
  events: JobEvent[];
  versions: Job[];
  loaded: boolean;
  /** What it is doing right now, while it is. */
  working: string | null;
}) {
  const items = useMemo(() => storyOf(job, events), [job, events]);
  const earlier = versions.filter((v) => v.id !== job.id && v.createdAt < job.createdAt);
  // The prompt opens the conversation even when the run that first had it left no video.
  const opened = [...earlier, job].some((v) => asked(v) === v.spec.prompt);

  return (
    <div className="space-y-3.5">
      {!opened && <You text={job.spec.prompt}><Clips job={job} /></You>}
      {earlier.map((v) => (
        <div key={v.id} className="space-y-3.5">
          <Ask job={v} />
          <Outcome job={v} />
        </div>
      ))}
      <Ask job={job} />
      {job.resume && !job.appliedNotes?.length && job.kind !== "render" && (
        <Item item={{ kind: "note", at: job.createdAt, text: "Picked up from where the last attempt stopped." }} />
      )}
      {!loaded && <p className="text-[13px] text-subtle">Loading the rest…</p>}
      {items.map((item, i) => <Item key={i} item={item} />)}
      {working && (
        <p className="flex items-center gap-2 text-[13px] text-info">
          <Loader2 className="size-3.5 shrink-0 animate-spin" />
          <span className="truncate">{working}</span>
        </p>
      )}
      {job.status === "succeeded" && job.videoPath && <Outcome job={job} current />}
    </div>
  );
}
