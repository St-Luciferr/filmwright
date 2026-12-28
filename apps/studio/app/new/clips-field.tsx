"use client";

import {
  AUDIO_EXTS,
  CLIP_EXTS,
  DOC_EXTS,
  IMAGE_EXTS,
  MAX_CLIPS,
  attachmentKind,
  readAloud,
  type AttachedClip,
  type AttachmentKind,
} from "@filmwright/engine/types";
import { FileText, Film, Image as ImageIcon, Music, RotateCw, Upload, X } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { duration } from "@/lib/format";
import { linkPicked, uploadClip } from "@/lib/upload";
import { cn } from "@/lib/utils";

export type Attached = {
  key: string;
  file: File;
  kind: AttachmentKind;
  preview: string;
  note: string;
  sent: number;
  /** Known once the upload has begun, so removing it can clear the copy. */
  id?: string;
  clip?: AttachedClip;
  error?: string;
};

const megabytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);

/** The files attached to a prompt, uploading one at a time as they are added. */
export function useClips(byPath: boolean) {
  const [items, setItems] = React.useState<Attached[]>([]);
  const running = React.useRef(new Map<string, AbortController>());
  const queue = React.useRef<Promise<void>>(Promise.resolve());
  const patch = React.useCallback(
    (key: string, change: Partial<Attached>) =>
      setItems((all) => all.map((i) => (i.key === key ? { ...i, ...change } : i))),
    [],
  );

  const send = React.useCallback(
    (key: string, file: File) => {
      const abort = new AbortController();
      running.current.set(key, abort);
      patch(key, { sent: 0, error: undefined });
      queue.current = queue.current.then(async () => {
        if (abort.signal.aborted) return;
        try {
          // A script is small and always copied, so there is no point in looking for the original.
          const found = byPath && attachmentKind(file.name) !== "document" ? await linkPicked(file, abort.signal) : null;
          if (found) {
            if (abort.signal.aborted) void fetch(`/api/uploads/${found.id}`, { method: "DELETE" }).catch(() => {});
            else {
              setItems((all) =>
                all.some((i) => i.key !== key && i.clip?.path === found.path)
                  ? all.filter((i) => i.key !== key)
                  : all.map((i) => (i.key === key ? { ...i, id: found.id, clip: found } : i)),
              );
            }
            return;
          }
          if (abort.signal.aborted) return;
          const clip = await uploadClip(file, {
            signal: abort.signal,
            onStart: (id) => patch(key, { id }),
            onProgress: (sent) => patch(key, { sent }),
          });
          patch(key, { clip });
        } catch (err) {
          if (!abort.signal.aborted) patch(key, { error: err instanceof Error ? err.message : String(err) });
        } finally {
          if (running.current.get(key) === abort) running.current.delete(key);
        }
      });
    },
    [patch, byPath],
  );

  /** Names of files that were left out, because nothing here can use them. */
  const [refused, setRefused] = React.useState<string[]>([]);
  const add = (files: File[]) => {
    setRefused(files.filter((f) => !attachmentKind(f.name)).map((f) => f.name));
    const fresh = files
      .filter((f) => attachmentKind(f.name))
      .filter((f) => !items.some((i) => i.file.name === f.name && i.file.size === f.size && i.file.lastModified === f.lastModified))
      .slice(0, MAX_CLIPS - items.length)
      .map((file) => ({ key: crypto.randomUUID(), file, kind: attachmentKind(file.name)!, preview: URL.createObjectURL(file), note: "", sent: 0 }));
    setItems((all) => [...all, ...fresh]);
    for (const i of fresh) send(i.key, i.file);
  };

  const remove = (item: Attached) => {
    running.current.get(item.key)?.abort();
    running.current.delete(item.key);
    URL.revokeObjectURL(item.preview);
    setItems((all) => all.filter((i) => i.key !== item.key));
    // Best effort: a copy left behind is cleared after a week.
    if (item.id) void fetch(`/api/uploads/${item.id}`, { method: "DELETE" }).catch(() => {});
  };

  return {
    items,
    refused,
    add,
    remove,
    retry: (item: Attached) => {
      // It starts again as a new upload, so what arrived of this one is not needed.
      if (item.id) void fetch(`/api/uploads/${item.id}`, { method: "DELETE" }).catch(() => {});
      patch(item.key, { id: undefined });
      send(item.key, item.file);
    },
    note: (key: string, note: string) => patch(key, { note }),
    ready: items.every((i) => i.clip),
  };
}

/** What to ask for when a script says it all and nothing was typed. */
export function promptFromFile(items: Attached[], ask: string): string {
  const doc = items.find((i) => i.kind === "document");
  return doc ? `${doc.file.name.replace(/\.[^.]+$/, "")}: ${ask}` : "";
}

/** Opens straight on the files a script can be, beside the box it would be pasted in. */
export function ScriptButton({ clips }: { clips: ReturnType<typeof useClips> }) {
  const input = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={clips.items.length >= MAX_CLIPS} onClick={() => input.current?.click()}>
        <FileText />
        Add a script or plan file
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={DOC_EXTS.join(",")}
        aria-label="Add a script or plan file"
        onChange={(e) => {
          clips.add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </>
  );
}

export function ClipsField({
  clips,
  wanted,
  byPath,
  pictures = false,
}: {
  clips: ReturnType<typeof useClips>;
  wanted: boolean;
  /** Videos are used where they are on this computer. Off when the studio is hosted. */
  byPath: boolean;
  /** Only pictures of how something should look, and a script or plan. */
  pictures?: boolean;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  const [over, setOver] = React.useState(false);
  const { items } = clips;
  const full = items.length >= MAX_CLIPS;

  return (
    <div className="space-y-2">
      <p className="text-[13px] font-medium text-fg">{pictures ? "Pictures and notes to go by" : "Your files"}</p>
      {items.map((item) => (
        <div key={item.key} className="flex gap-3 rounded-control border border-line bg-inset p-2.5">
          <div className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-overlay">
            {item.kind === "document" ? <FileText className="size-5 text-subtle" /> : item.kind === "audio" ? <Music className="size-5 text-subtle" /> : item.kind === "image" ? <ImageIcon className="size-5 text-subtle" /> : <Film className="size-5 text-subtle" />}
            {item.kind === "video" && <video src={item.preview} muted playsInline preload="metadata" className="absolute inset-0 size-full object-cover" />}
            {item.kind === "image" && (
              // Their own file, shown from memory.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.preview} alt="" className="absolute inset-0 size-full object-contain" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-baseline gap-2 text-[13px]">
              <span className="truncate text-fg">{item.file.name}</span>
              <span className="tabular shrink-0 text-[12px] text-subtle">
                {item.clip
                  ? [
                      (item.kind === "video" || item.kind === "audio") && `${Math.round(item.clip.seconds)}s`,
                      item.clip.words && `${item.clip.words.toLocaleString("en")} words · ${duration(readAloud(item.clip.words) * 1000)} if read aloud`,
                      item.clip.width > 0 && `${item.clip.width}×${item.clip.height}`,
                      item.kind === "video" && !item.clip.audio && "no sound",
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : item.error
                    ? megabytes(item.file.size)
                    : `${Math.floor((item.sent / item.file.size) * 100)}% of ${megabytes(item.file.size)}`}
              </span>
            </div>
            {item.clip?.linked && (
              <p className="truncate font-mono text-[11px] text-subtle" title={item.clip.path}>{item.clip.path}</p>
            )}
            {byPath && item.clip && !item.clip.linked && item.kind !== "document" && (
              <p className="text-[11px] text-subtle">Copied, because the original was not found on this computer.</p>
            )}
            {item.error ? (
              <p role="alert" className="text-[12px] leading-relaxed text-err">{item.error}</p>
            ) : (
              <>
                {!item.clip && (
                  <div className="h-1 overflow-hidden rounded-full bg-overlay" role="progressbar" aria-label={`Uploading ${item.file.name}`} aria-valuenow={Math.floor((item.sent / item.file.size) * 100)} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full bg-accent transition-[width]" style={{ width: `${(item.sent / item.file.size) * 100}%` }} />
                  </div>
                )}
                <Input
                  value={item.note}
                  maxLength={500}
                  onChange={(e) => clips.note(item.key, e.target.value)}
                  aria-label={`What ${item.file.name} shows`}
                  placeholder={
                    item.kind === "document" ? "Such as: use it word for word, or only the first chapter" : pictures ? "Such as: the shape of the head, or only the colours" : item.kind === "image" ? "Such as: our logo, or the finished product" : item.kind === "audio" ? "Such as: background music, or my voice" : "Optional: what it shows, or how to use it"
                  }
                  className="h-8 text-[13px]"
                />
              </>
            )}
          </div>
          {item.error && (
            <Button type="button" variant="ghost" size="icon" aria-label={`Try ${item.file.name} again`} onClick={() => clips.retry(item)}>
              <RotateCw />
            </Button>
          )}
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${item.file.name}`} onClick={() => clips.remove(item)}>
            <X />
          </Button>
        </div>
      ))}
      {!full && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            clips.add([...e.dataTransfer.files]);
          }}
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-control border border-dashed px-3 py-4 text-[13px] text-muted transition-colors hover:border-line-strong hover:text-fg",
            over ? "border-accent text-fg" : wanted ? "border-warn/60" : "border-line",
          )}
        >
          <Upload className="size-4" />
          {items.length ? "Add more, or drop them here" : pictures ? "Add photos, sketches, or a script or plan, or drop them here" : "Add a script, videos, photos, a logo or music, or drop them here"}
        </button>
      )}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={(pictures ? [...IMAGE_EXTS, ...DOC_EXTS] : ["video/*", "audio/*", ...CLIP_EXTS, ...IMAGE_EXTS, ...AUDIO_EXTS, ...DOC_EXTS]).join(",")}
        aria-label="Add files"
        onChange={(e) => {
          clips.add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {clips.refused.length > 0 && (
        <p role="alert" className="text-[12px] leading-relaxed text-warn">
          Left out {clips.refused.join(", ")}: this can use videos, sounds, PNG, JPG, WebP or SVG pictures, and text, Word or PDF files.
        </p>
      )}
      <p className={cn("text-[12px] leading-relaxed", wanted ? "text-warn" : "text-subtle")}>
        {wanted
          ? "This type of video is made from your own footage. Add a video here."
          : pictures
            ? "Optional. It looks at pictures for shape, colour and character, and takes people and places from a script. Say below each one what to use."
          : byPath
            ? `Optional. Up to ${MAX_CLIPS} of your own files. They are used where they are, not copied, so leave them there until the video is made. Only a script is copied.`
            : `Optional. Up to ${MAX_CLIPS} of your own files, 2 GB each. They are copied, not changed.`}
      </p>
    </div>
  );
}
