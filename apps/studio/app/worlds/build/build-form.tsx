"use client";

import type { SavedWorld } from "@filmwright/engine";
import { MAX_PROMPT } from "@filmwright/engine/types";
import { ArrowLeft, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { ClipsField, ScriptButton, promptFromFile, useClips } from "@/app/new/clips-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorBox } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { postJson } from "@/lib/api";
import { modelName, words } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Make characters and places by themselves, or change the ones there are. */
export function BuildForm({
  worlds,
  initialWorld,
  character,
  design,
  attachByPath,
  maxBudgetUsd,
  model,
  hasBlender,
}: {
  worlds: SavedWorld[];
  initialWorld: string;
  /** Opened to make only a character. */
  character: boolean;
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
  const [only, setOnly] = React.useState(character);
  /** No places and no story: a character, as pictures for any video. */
  const characterOnly = only && !world;
  const shown = world?.id === initialWorld ? design : null;

  const limitBad = maxUsd.trim() !== "" && !(Number(maxUsd) >= 1 && Number(maxUsd) <= maxBudgetUsd);
  const notUsed = clips.items.some((i) => i.kind !== "image" && i.kind !== "document");
  const typed = design && prompt.startsWith(`${words(design.name)}: `) ? prompt.slice(words(design.name).length + 2) : prompt;
  const asked = typed.trim() ? prompt : design ? `${prompt}make the changes in the attached file.` : promptFromFile(clips.items, world ? "make the changes in the attached file." : characterOnly ? "make the character in the attached file." : "build the world in the attached file.");
  const tooLong = prompt.trim().length > MAX_PROMPT;
  const missing = !hasBlender
    ? "This needs Blender. Run: npm run setup -- --only blender"
    : tooLong
      ? "Shorten the text, or attach it as a file."
    : typed.trim().length < 10 && !(typed.trim() === "" && clips.items.some((i) => i.kind === "document"))
      ? world ? "Say what to change or add." : characterOnly ? "Describe the character to start." : "Describe the world to start."
      : notUsed
        ? "Only pictures and text files can be used here. Remove the others."
        : !clips.ready
          ? "Your files are still being added."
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
        { prompt: asked, worldId, characterOnly, clips: clips.items.map((i) => ({ id: i.clip?.id, note: i.note })), maxUsd: maxUsd.trim() ? Number(maxUsd) : undefined },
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
        <h2 className="text-[15px] font-semibold">{world ? `Change ${world.name}` : characterOnly ? "Make a character" : "Build a world"}</h2>
      </div>
      <p className="text-[13px] leading-relaxed text-muted">
        {world
          ? "Improve a character or place, or add new ones. The rest of the world stays as it is, and so do the videos you have made."
          : characterOnly
            ? "A character as cut-out pictures with many expressions, to use in any type of video. You approve the look first, then the expressions."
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
            {!world && (
              <div role="radiogroup" aria-label="What to make" className="mt-2 grid gap-2 sm:grid-cols-2">
                {([[false, "A whole world", "Characters and places, for 3D stories."], [true, "Only a character, with expressions", "Pictures for any video. No places."]] as const).map(([value, label, about]) => (
                  <label key={label} className={cn("flex cursor-pointer gap-2.5 rounded-control border px-3 py-2.5 transition-colors", only === value ? "border-accent/50 bg-accent-dim/40" : "border-line bg-inset hover:border-line-strong")}>
                    <input type="radio" name="make" className="mt-1 accent-[var(--color-accent)]" checked={only === value} onChange={() => setOnly(value)} />
                    <span>
                      <span className="block text-[13px] text-fg">{label}</span>
                      <span className="block text-[12px] text-subtle">{about}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {world?.ready && <p className="text-[12px] leading-relaxed text-subtle">This one is ready-made, so your changes are saved as a new world of your own.</p>}
          </Field>
          {shown?.picture && world && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/worlds/${world.id}/image?file=${encodeURIComponent(shown.picture)}`} alt={`${words(shown.name)} now`} className="max-h-72 rounded-control border border-line" />
          )}
          <Field
            label={world ? "What should change?" : characterOnly ? "Who is it?" : "Who lives there, and what is it like?"}
            htmlFor="prompt"
            error={tooLong ? `That is ${prompt.trim().length.toLocaleString("en")} characters, and this box takes ${MAX_PROMPT.toLocaleString("en")}. Add it as a file instead.` : null}
            hint="Say what somebody should notice first: kind of creature, size, clothes, colours, character. For a real animal, it measures a 3D model and studies photographs."
          >
            <Textarea
              id="prompt"
              autoFocus
              invalid={tooLong}
              className="min-h-36"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                world
                  ? "Such as: add a nervous heron who runs the post office, and the post office itself"
                  : characterOnly
                    ? "Such as: a friendly software engineer with round glasses, messy dark hair and a navy hoodie, in a clean cartoon style. Expressions for tech videos: an idea, confused, a bug found, it works"
                  : "Such as: a night market on a canal. Ines, a tiny otter who repairs lanterns and hates the dark, and Bruno, a very large moth who is always hungry"
              }
            />
            <ScriptButton clips={clips} />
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
