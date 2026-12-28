"use client";

import { THUMBNAIL_LAYOUTS, type Job, type YouTubeCopy } from "@filmwright/engine/types";
import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { Choice } from "@/components/ui/select";
import { words as title } from "@/lib/format";

type Design = YouTubeCopy["thumbnails"][number];

/** Three pictures for the front of the video. Every change is drawn again on this computer. */
export function Thumbnails({ job, copy }: { job: Job; copy: YouTubeCopy }) {
  const [ground, setGround] = useState(copy.ground);
  const [accent, setAccent] = useState(copy.accent);
  return (
    <Card className="md:col-span-2">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Thumbnail</CardTitle>
          <p className="mt-0.5 text-[12.5px] text-subtle">
            Change the words, picture or colours and it is drawn again, for free. Choose one, save it, and upload it with the video.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[12px] text-subtle">
          <Colour label="Dark" value={ground} onChange={setGround} />
          <Colour label="Bright" value={accent} onChange={setAccent} />
        </div>
      </CardHeader>
      <CardContent className="grid gap-5 pt-0 lg:grid-cols-3">
        {copy.thumbnails.map((design, i) => (
          <Thumbnail key={i} job={job} first={design} layout={THUMBNAIL_LAYOUTS[i]!} ground={ground} accent={accent} />
        ))}
      </CardContent>
    </Card>
  );
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="size-6 cursor-pointer rounded border border-line bg-transparent"
      />
      {label}
    </label>
  );
}

function Thumbnail({ job, first, layout, ground, accent }: { job: Job; first: Design; layout: string; ground: string; accent: string }) {
  const [words, setWords] = useState(first.words);
  const [look, setLook] = useState(first.look ?? "");
  const [at, setAt] = useState(String(first.at));
  const wanted = `/api/jobs/${job.id}/thumbnail?${new URLSearchParams({ layout, words, at, ground, accent, ...(look ? { look } : {}) })}`;
  const [picture, setPicture] = useState<{ of: string; url: string } | { of: string; why: string } | null>(null);

  // Drawn when the typing stops, and the old one stays until then.
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(wanted, { signal: stop.signal });
        if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "It could not be drawn.");
        const url = URL.createObjectURL(await res.blob());
        if (stop.signal.aborted) URL.revokeObjectURL(url);
        else setPicture({ of: wanted, url });
      } catch (err) {
        if (!stop.signal.aborted) setPicture({ of: wanted, why: err instanceof Error ? err.message : String(err) });
      }
    }, 600);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [wanted]);
  useEffect(() => () => { if (picture && "url" in picture) URL.revokeObjectURL(picture.url); }, [picture]);

  const drawing = picture?.of !== wanted;
  const looks = job.spec.character?.list ?? [];
  const NONE = "none";
  return (
    <div className="space-y-3">
      <div className="relative aspect-video overflow-hidden rounded-control border border-line bg-inset">
        {picture && "url" in picture && (
          // Made by this app a moment ago; there is nothing to optimise.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={picture.url} alt={`Thumbnail: ${words}`} className={drawing ? "size-full opacity-40" : "size-full"} />
        )}
        {(drawing || (picture && "why" in picture)) && (
          <p role="status" className="absolute inset-0 grid place-items-center p-4 text-center text-[13px] text-fg">
            {drawing ? "Drawing…" : picture && "why" in picture ? picture.why : null}
          </p>
        )}
      </div>
      <Field label="Words" htmlFor={`words-${layout}`}>
        <Input id={`words-${layout}`} value={words} maxLength={40} onChange={(e) => setWords(e.target.value)} />
      </Field>
      <div className="flex items-end gap-2">
        {layout !== "scene" && looks.length > 0 && (
          <Field label={title(job.spec.character!.name)} className="min-w-0 flex-1">
            <Choice
              value={look || NONE}
              options={{ [NONE]: "A scene instead", ...Object.fromEntries(looks.map((l) => [l.name, title(l.name)])) }}
              onChange={(v) => setLook(v === NONE ? "" : v)}
            />
          </Field>
        )}
        {(layout === "scene" || !look) && (
          <Field label="At second" htmlFor={`at-${layout}`} className="w-24">
            <Input id={`at-${layout}`} type="number" min={0} step={0.5} value={at} onChange={(e) => setAt(e.target.value)} />
          </Field>
        )}
        <Button asChild variant="secondary" className="ml-auto">
          <a href={`${wanted}&save=1`} aria-label={`Save the thumbnail “${words}”`}>
            <Download />
            Save
          </a>
        </Button>
      </div>
    </div>
  );
}
