"use client";

import type { SavedWorld } from "@filmwright/engine";
import { MAX_PROMPT, type Planned, type WorldStyle } from "@filmwright/engine/types";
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

/** One character or place at a time, a whole world at once, changes to one, or only a character with expressions. */
export type Make = "character" | "place" | "world" | "change" | "expressions";

const NEW: [Make, string, string][] = [
  ["character", "One at a time: a character first", "Get one right and approve it, then make the next. Everybody and everywhere else in your text is kept as a list."],
  ["place", "One at a time: a place first", "The same, starting with where it is set."],
  ["world", "Everything at once", "All the characters and places together, for one approval."],
  ["expressions", "Only a character, with expressions", "Pictures for any video. No places."],
];
const OLD: [Make, string, string][] = [
  ["character", "Add a character", "One, matched to those already there."],
  ["place", "Add a place", "One, in the style of this world."],
  ["change", "Change it", "Improve what is there, or make several changes at once."],
];
/** The words of the form, by what is made. */
const WORDS: Record<Make, { title: string; about: string; label: string; example: string; start: string; file: string; button: string }> = {
  character: {
    title: "One character", about: "One character, made as good as it can be before you begin the next. Everything that is there already stays as it is.",
    label: "Who is it?", example: "Such as: Ines, a tiny otter who repairs lanterns and hates the dark. She wears a leather apron with too many pockets", start: "Describe the character to start.", file: "make the character in the attached file.", button: "Design this character",
  },
  place: {
    title: "One place", about: "One place, made as good as it can be before you begin the next. Everything that is there already stays as it is.",
    label: "What is this place like?", example: "Such as: a night market on a canal, with paper lanterns over the water and a crooked bridge", start: "Describe the place to start.", file: "make the place in the attached file.", button: "Design this place",
  },
  world: {
    title: "Build a world", about: "Design characters and places first, and make videos with them later. No script, no voices, nothing to render.",
    label: "Who lives there, and what is it like?", example: "Such as: a night market on a canal. Ines, a tiny otter who repairs lanterns and hates the dark, and Bruno, a very large moth who is always hungry", start: "Describe the world to start.", file: "build the world in the attached file.", button: "Design it",
  },
  change: {
    title: "Change", about: "Improve a character or place, or add new ones. The rest of the world stays as it is, and so do the videos you have made.",
    label: "What should change?", example: "Such as: Ines needs a longer tail and a warmer brown, and the bridge should be higher", start: "Say what to change or add.", file: "make the changes in the attached file.", button: "Start the changes",
  },
  expressions: {
    title: "Make a character", about: "A character as cut-out pictures with many expressions, to use in any type of video. You approve the look first, then the expressions.",
    label: "Who is it?", example: "Such as: a friendly software engineer with round glasses, messy dark hair and a navy hoodie, in a clean cartoon style. Expressions for tech videos: an idea, confused, a bug found, it works", start: "Describe the character to start.", file: "make the character in the attached file.", button: "Design it",
  },
};

const STYLES: [WorldStyle, string, string][] = [
  ["clay", "Clay", "Soft, round figures with real light, like stop motion. Good for animals, robots and children’s stories."],
  ["anime", "Anime", "Tall figures with drawn faces, flat colours and ink lines. Good for a series with episodes."],
];

/** Make characters and places by themselves, or change the ones there are. */
export function BuildForm({
  worlds,
  initialWorld,
  initialMake,
  planned,
  design,
  attachByPath,
  maxBudgetUsd,
  model,
  hasBlender,
}: {
  worlds: SavedWorld[];
  initialWorld: string;
  initialMake: Make;
  /** One this world was meant to have, and that is made now. */
  planned: Planned | null;
  /** The character or place whose Change button was pressed. */
  design: { name: string; picture: string | null } | null;
  attachByPath: boolean;
  maxBudgetUsd: number;
  model: string;
  hasBlender: boolean;
}) {
  const router = useRouter();
  const [worldId, setWorldId] = React.useState(initialWorld);
  const [prompt, setPrompt] = React.useState(design ? `${words(design.name)}: ` : planned ? `${words(planned.name)}: ${planned.about}` : "");
  const [maxUsd, setMaxUsd] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const clips = useClips(attachByPath);
  const world = worlds.find((w) => w.id === worldId);
  const [chosen, setMake] = React.useState(initialMake);
  const [style, setStyle] = React.useState<WorldStyle>("clay");
  const options = world ? OLD : NEW;
  // Another world was chosen, which cannot be made this way.
  const make = options.some(([value]) => value === chosen) ? chosen : world ? "change" : "character";
  const say = WORDS[make];
  const shown = world?.id === initialWorld ? design : null;

  const limitBad = maxUsd.trim() !== "" && !(Number(maxUsd) >= 1 && Number(maxUsd) <= maxBudgetUsd);
  const notUsed = clips.items.some((i) => i.kind !== "image" && i.kind !== "document");
  const typed = design && prompt.startsWith(`${words(design.name)}: `) ? prompt.slice(words(design.name).length + 2) : prompt;
  const asked = typed.trim() ? prompt : design ? `${prompt}make the changes in the attached file.` : promptFromFile(clips.items, say.file);
  const tooLong = prompt.trim().length > MAX_PROMPT;
  const missing = !hasBlender
    ? "This needs Blender. Run: npm run setup -- --only blender"
    : tooLong
      ? "Shorten the text, or attach it as a file."
    : typed.trim().length < 10 && !(typed.trim() === "" && clips.items.some((i) => i.kind === "document"))
      ? say.start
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
        { prompt: asked, worldId, characterOnly: make === "expressions", ...(world ? {} : { style }), ...(make === "character" || make === "place" ? { add: make } : {}), clips: clips.items.map((i) => ({ id: i.clip?.id, note: i.note })), maxUsd: maxUsd.trim() ? Number(maxUsd) : undefined },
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
        <h2 className="text-[15px] font-semibold">{!world ? say.title : make === "change" ? `Change ${world.name}` : `${say.title} for ${world.name}`}</h2>
      </div>
      <p className="text-[13px] leading-relaxed text-muted">
        {say.about} You see pictures of everything and can ask for changes as often as you like before it is saved.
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
            {!design && (
              <div role="radiogroup" aria-label="What to make" className={cn("mt-2 grid gap-2", world ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
                {options.map(([value, label, about]) => (
                  <label key={value} className={cn("flex cursor-pointer gap-2.5 rounded-control border px-3 py-2.5 transition-colors", make === value ? "border-accent/50 bg-accent-dim/40" : "border-line bg-inset hover:border-line-strong")}>
                    <input type="radio" name="make" className="shrink-0 accent-[var(--color-accent)]" checked={make === value} onChange={() => setMake(value)} />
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
          {!world && (
            <div>
              <p className="text-[13px] font-medium text-fg">Drawn as</p>
              <div role="radiogroup" aria-label="Drawn as" className="mt-2 grid gap-2 sm:grid-cols-2">
                {STYLES.map(([value, label, about]) => (
                  <label key={value} className={cn("flex cursor-pointer gap-2.5 rounded-control border px-3 py-2.5 transition-colors", style === value ? "border-accent/50 bg-accent-dim/40" : "border-line bg-inset hover:border-line-strong")}>
                    <input type="radio" name="style" className="shrink-0 accent-[var(--color-accent)]" checked={style === value} onChange={() => setStyle(value)} />
                    <span>
                      <span className="block text-[13px] text-fg">{label}</span>
                      <span className="block text-[12px] text-subtle">{about}</span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="mt-1.5 text-[12px] text-subtle">This cannot be changed later: the figures are built differently.</p>
            </div>
          )}
          {shown?.picture && world && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/worlds/${world.id}/image?file=${encodeURIComponent(shown.picture)}`} alt={`${words(shown.name)} now`} className="max-h-72 rounded-control border border-line" />
          )}
          <Field
            label={say.label}
            htmlFor="prompt"
            error={tooLong ? `That is ${prompt.trim().length.toLocaleString("en")} characters, and this box takes ${MAX_PROMPT.toLocaleString("en")}. Add it as a file instead.` : null}
            hint={
              make === "place"
                ? "Say what somebody should notice first: what kind of place, how large, what stands in it, colours, light and time of day."
                : "Say what somebody should notice first: kind of creature, size, clothes, colours, character. For a real animal, it measures a 3D model and studies photographs."
            }
          >
            <Textarea
              id="prompt"
              autoFocus
              invalid={tooLong}
              className="min-h-36"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={say.example}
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
          {say.button}
        </Button>
        <p className="text-[12.5px] text-subtle">{missing ?? `Designed by ${modelName(model)}. The pictures are drawn on this computer.`}</p>
      </div>
    </form>
  );
}
