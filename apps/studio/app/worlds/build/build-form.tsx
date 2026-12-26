"use client";

import type { SavedWorld } from "@filmwright/engine";
import { ArrowLeft, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { ClipsField, useClips } from "@/app/new/clips-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorBox } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { postJson } from "@/lib/api";
import { modelName, words } from "@/lib/format";

/** Make characters and places by themselves, or change the ones there are. */
export function BuildForm({
  worlds,
  initialWorld,
  design,
  attachByPath,
  maxBudgetUsd,
  model,
  hasBlender,
}: {
  worlds: SavedWorld[];
  initialWorld: string;
  /** The character or place whose Change button was pressed. */
  design: { name: string; picture: string | null } | null;
  attachByPath: boolean;
  maxBudgetUsd: number;
  model: string;
  hasBlender: boolean;
}) {
  const router = useRouter();
  const [worldId, setWorldId] = React.useState(initialWorld);
  const [prompt, setPrompt] = React.useState(design ? `${words(design.name)}: ` : "");
  const [maxUsd, setMaxUsd] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const clips = useClips(attachByPath);
  const world = worlds.find((w) => w.id === worldId);
  const shown = world?.id === initialWorld ? design : null;

  const limitBad = maxUsd.trim() !== "" && !(Number(maxUsd) >= 1 && Number(maxUsd) <= maxBudgetUsd);
  const notPictures = clips.items.some((i) => i.kind !== "image");
  const typed = design && prompt.startsWith(`${words(design.name)}: `) ? prompt.slice(words(design.name).length + 2) : prompt;
  const missing = !hasBlender
    ? "This needs Blender. Run: npm run setup -- --only blender"
    : typed.trim().length < 10
      ? world ? "Say what to change or add." : "Describe the world to start."
      : notPictures
        ? "Only pictures can be used here. Remove the others."
        : !clips.ready
          ? "Your pictures are still being added."
          : limitBad
            ? "Check the spending limit."
            : null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (missing || busy) return;
    setBusy(true);
    setError(null);
    try {
      const job = await postJson<{ id: string }>(
        "/api/worlds",
        { prompt, worldId, clips: clips.items.map((i) => ({ id: i.clip?.id, note: i.note })), maxUsd: maxUsd.trim() ? Number(maxUsd) : undefined },
        "Could not start it.",
      );
      router.push(`/jobs/${job.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-4">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Back to story worlds">
          <Link href="/worlds"><ArrowLeft /></Link>
        </Button>
        <h2 className="text-[15px] font-semibold">{world ? `Change ${world.name}` : "Build a world"}</h2>
      </div>
      <p className="text-[13px] leading-relaxed text-muted">
        {world
          ? "Improve a character or place, or add new ones. The rest of the world stays as it is, and so do the videos you have made."
          : "Design characters and places first, and make videos with them later. No script, no voices, nothing to render."}{" "}
        You see pictures of everything and can ask for changes as often as you like before it is saved.
      </p>
      {error && <ErrorBox title="Could not start it">{error}</ErrorBox>}
      <Card>
        <CardContent className="space-y-5 pt-5">
          <Field label="World" htmlFor="world">
            <Select value={worldId} onValueChange={setWorldId}>
              <SelectTrigger id="world"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="new">A new one</SelectItem>
                {worlds.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {world?.ready && <p className="text-[12px] leading-relaxed text-subtle">This one is ready-made, so your changes are saved as a new world of your own.</p>}
          </Field>
          {shown?.picture && world && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/worlds/${world.id}/image?file=${encodeURIComponent(shown.picture)}`} alt={`${words(shown.name)} now`} className="max-h-72 rounded-control border border-line" />
          )}
          <Field
            label={world ? "What should change?" : "Who lives there, and what is it like?"}
            htmlFor="prompt"
            hint="Say what somebody should notice first: kind of creature, size, clothes, colours, character. For a real animal, it measures a 3D model and studies photographs."
          >
            <Textarea
              id="prompt"
              autoFocus
              maxLength={8000}
              className="min-h-36"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                world
                  ? "Such as: add a nervous heron who runs the post office, and the post office itself"
                  : "Such as: a night market on a canal. Ines, a tiny otter who repairs lanterns and hates the dark, and Bruno, a very large moth who is always hungry"
              }
            />
          </Field>
          <ClipsField clips={clips} wanted={false} byPath={attachByPath} pictures />
          <Field
            label="Stop if it costs more than"
            htmlFor="maxUsd"
            error={limitBad ? `Choose between $1 and $${maxBudgetUsd}.` : null}
            hint="Optional. What it has made is kept, and you can continue it."
          >
            <div className="flex items-center gap-2">
              <span className="text-muted">$</span>
              <Input id="maxUsd" type="number" min={1} max={maxBudgetUsd} step="0.5" inputMode="decimal" className="w-28" value={maxUsd} invalid={limitBad} placeholder={String(maxBudgetUsd)} onChange={(e) => setMaxUsd(e.target.value)} />
            </div>
          </Field>
        </CardContent>
      </Card>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" loading={busy} disabled={Boolean(missing)}>
          {!busy && <Sparkles />}
          {world ? "Start the changes" : "Design it"}
        </Button>
        <p className="text-[12.5px] text-subtle">{missing ?? `Designed by ${modelName(model)}. The pictures are drawn on this computer.`}</p>
      </div>
    </form>
  );
}
