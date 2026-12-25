"use client";

import type { Job } from "@filmwright/engine/types";
import { Check, Copy, Download, PenLine, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { Rights } from "@filmwright/engine";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorBox } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { api, postJson } from "@/lib/api";
import { money } from "@/lib/format";
import { Exports } from "./export";

/** What goes out with the video: a cover, subtitles, and the words of the post. */
export function Publish({
  job,
  hasCaptions,
  onJob,
}: {
  job: Job;
  hasCaptions: boolean;
  onJob: (job: Job) => void;
}) {
  const [at, setAt] = useState("");
  const [shown, setShown] = useState("");
  const [badCover, setBadCover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cover = `/api/jobs/${job.id}/publish?file=cover${shown ? `&t=${encodeURIComponent(shown)}` : ""}`;
  const post = job.postCopy;

  async function write() {
    setBusy(true);
    setError(null);
    try {
      onJob(await postJson<Job>(`/api/jobs/${job.id}/publish`, undefined, "Could not write the post."));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const [rights, setRights] = useState<Rights | null>(null);
  useEffect(() => {
    api<Rights>(`/api/jobs/${job.id}/publish?file=rights`).then(setRights).catch(() => {});
  }, [job.id]);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {rights && rights.limits.length + rights.credits.length > 0 && (
        <Card className={rights.limits.length ? "border-warn/30 md:col-span-2" : "md:col-span-2"}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {rights.limits.length > 0 && <TriangleAlert className="size-4 text-warn" />}
              Before you post
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pt-0">
            {rights.limits.map((l) => (
              <p key={l.what + l.why} className="text-[13px] leading-relaxed text-muted">
                <span className="font-medium text-fg">{l.what} has a restriction.</span> {l.why}
              </p>
            ))}
            {rights.limits.some((l) => l.what === "The music") && (
              <p className="text-[12.5px] text-subtle">
                You can choose other music under Music, for free.
              </p>
            )}
            {rights.credits.length > 0 && (
              <>
                <p className="text-[13px] text-muted">These need a credit. Paste this into the description:</p>
                <CopyBlock label="Credits" text={rights.credits.join("\n")} />
              </>
            )}
          </CardContent>
        </Card>
      )}
      <Exports job={job} />
      <Card>
        <CardHeader>
          <CardTitle>Cover</CardTitle>
          <p className="mt-0.5 text-[12.5px] text-subtle">The still picture people see before they press play.</p>
        </CardHeader>
        <CardContent className="space-y-3 pt-0">
          {badCover ? (
            <p className="rounded-control border border-line bg-inset p-4 text-[13px] text-muted">
              There is no frame at that moment. Try an earlier one.
            </p>
          ) : (
            // Served by this app from a local file; there is nothing to optimise.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cover}
              alt="Cover frame"
              className="mx-auto max-h-80 rounded-control border border-line"
              onError={() => setBadCover(true)}
            />
          )}
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setBadCover(false);
              setShown(at);
            }}
          >
            <Field label="At second" htmlFor="cover-at" className="w-28">
              <Input
                id="cover-at"
                type="number"
                min={0}
                step={0.1}
                value={at}
                placeholder="auto"
                onChange={(e) => setAt(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="secondary">Show</Button>
            <Button asChild variant="secondary" className="ml-auto">
              <a href={cover}>
                <Download />
                Cover
              </a>
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Post</CardTitle>
            <p className="mt-0.5 text-[12.5px] text-subtle">
              Title, caption and hashtags, written from this video’s script.
            </p>
          </CardHeader>
          <CardContent className="space-y-3 pt-0">
            {post && (
              <>
                <CopyBlock label="Title" text={post.title} />
                <CopyBlock label="Caption" text={`${post.caption}\n\n${post.hashtags.join(" ")}`.trim()} />
              </>
            )}
            {error && <ErrorBox title="Could not write the post">{error}</ErrorBox>}
            <div className="flex items-center gap-3">
              <Button variant="secondary" loading={busy} onClick={write}>
                {!busy && <PenLine />}
                {busy ? "Writing…" : post ? "Write another" : "Write the post"}
              </Button>
              <span className="text-[12px] text-subtle">
                {post ? `That one cost ${money(post.costUsd)}.` : "Costs a few cents, never more than $0.25."}
              </span>
            </div>
          </CardContent>
        </Card>

        {hasCaptions && (
          <Card>
            <CardHeader>
              <CardTitle>Subtitles</CardTitle>
              <p className="mt-0.5 text-[12.5px] text-subtle">
                The captions as a file, for YouTube and other players. Most take SRT.
              </p>
            </CardHeader>
            <CardContent className="flex gap-2 pt-0">
              {["srt", "vtt"].map((format) => (
                <Button key={format} asChild size="sm" variant="secondary">
                  <a href={`/api/jobs/${job.id}/publish?file=${format}`}>
                    <Download />
                    {format.toUpperCase()}
                  </a>
                </Button>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-control border border-line bg-inset p-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{label}</span>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() =>
            void navigator.clipboard.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
          }
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="mt-1 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-fg">{text}</p>
    </div>
  );
}
