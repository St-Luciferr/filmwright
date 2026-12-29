"use client";

import type { SavedPack } from "@filmwright/engine";
import { Clapperboard, Download, Smile } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { postJson } from "@/lib/api";
import { words } from "@/lib/format";

/** A character as cut-out pictures: make them, or see and take the ones there are. */
export function Expressions({ worldId, name, pack, making, hasBlender }: { worldId: string; name: string; pack: SavedPack | null; /** The job that is drawing them now. */ making: string | null; hasBlender: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [size, setSize] = React.useState<"waist" | "full">("waist");
  const at = `/api/worlds/${worldId}/expressions/${name}`;

  async function draw() {
    setBusy(true);
    try {
      const job = await postJson<{ id: string }>(at, {}, "Could not start it.");
      router.push(`/jobs/${job.id}`);
    } catch (err) {
      toast.push("error", "Could not make the expressions", err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  if (making) return <Button asChild size="sm" variant="ghost"><Link href={`/jobs/${making}`}><Smile />Being drawn…</Link></Button>;
  if (!pack) {
    return hasBlender ? (
      <Button size="sm" variant="secondary" loading={busy} onClick={draw} aria-label={`Make expressions of ${words(name)}`} title="Cut-out pictures for any video. Drawn on this computer in up to a quarter of an hour, free.">
        {!busy && <Smile />}
        Make expressions
      </Button>
    ) : null;
  }
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} aria-label={`Expressions of ${words(name)}`}>
        <Smile />
        {pack.list.length} expressions
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={`${words(name)}: ${pack.list.length} expressions`} description="Cut-out pictures with nothing behind them, to put in any video or editor. Click one to save it." className="max-w-5xl">
          <div className="space-y-4 p-5">
            {pack.old && (
              <div className="flex flex-wrap items-center gap-3 rounded-control border border-warn/30 bg-warn-dim px-3 py-2">
                <p className="min-w-0 flex-1 text-[13px] text-fg">{words(name)} has changed since these were drawn.</p>
                {hasBlender && <Button size="sm" variant="secondary" loading={busy} onClick={draw}>Draw them again</Button>}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {([["waist", "Waist up"], ["full", "Head to foot"]] as const).map(([value, label]) => (
                <Button key={value} size="sm" variant={size === value ? "secondary" : "ghost"} aria-pressed={size === value} onClick={() => setSize(value)}>{label}</Button>
              ))}
              <span className="flex-1" />
              <Button asChild size="sm" variant="secondary"><a href={at} download><Download />Download all</a></Button>
              <Button asChild size="sm" variant="primary"><Link href={`/new?character=${worldId}/${name}`}><Clapperboard />Use in a video</Link></Button>
            </div>
            <ul className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4 lg:grid-cols-6">
              {pack.list.map((e) => {
                const src = `${at}?size=${size}&picture=${e.name}&v=${encodeURIComponent(pack.madeAt)}`;
                return (
                  <li key={e.name} className="min-w-0">
                    {/* On a light ground: a dark character does not show on a dark page. */}
                    <a href={src} download={`${name}-${e.name}.png`} title={e.about} className="block overflow-hidden rounded-control border border-line bg-[#b9c4cc] hover:border-line-strong">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={`${words(e.name)}: ${e.about}`} loading="lazy" className="block aspect-square w-full object-contain object-bottom" />
                    </a>
                    <p className="mt-1 truncate text-[12px] text-muted">{words(e.name)}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
