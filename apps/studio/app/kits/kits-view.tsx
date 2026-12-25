"use client";

import {
  ASPECTS,
  VOICES,
  formatLength,
  type Kit,
  type Pronunciation,
  type VideoSpec,
} from "@filmwright/engine/types";
import { Palette, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { LengthField, useMaxSeconds } from "@/components/app/length-field";
import { LogoImage, LogoPicker } from "@/components/app/logo-picker";
import { VoicePicker } from "@/components/app/voice-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { EmptyState, ErrorBox } from "@/components/ui/feedback";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

type Draft = {
  id?: string;
  name: string;
  rules: string;
  pronunciations: Pronunciation[];
  /** Its id once saved, or the picture itself when just chosen. */
  logo?: string;
  watermark?: boolean;
  defaults: Partial<VideoSpec>;
};

const blank = (from: Partial<VideoSpec> = {}): Draft => {
  const { prompt: _prompt, kit, follows: _follows, demo: _demo, clips: _clips, watermark, ...defaults } = from;
  return {
    name: "",
    rules: kit?.rules ?? "",
    pronunciations: kit?.pronunciations ?? [],
    logo: kit?.logo ?? watermark,
    watermark: !kit?.logo || Boolean(watermark),
    defaults: { aspect: "9:16", seconds: 30, destination: "tiktok", language: "en", ...defaults },
  };
};

export function KitsView({ initial, from }: { initial: Kit[]; from: VideoSpec | null }) {
  const toast = useToast();
  const [kits, setKits] = React.useState(initial);
  const [draft, setDraft] = React.useState<Draft | null>(from ? blank(from) : null);
  const [removing, setRemoving] = React.useState<Kit | null>(null);

  function saved(kit: Kit) {
    setKits((all) =>
      [...all.filter((k) => k.id !== kit.id), kit].sort((a, b) => a.name.localeCompare(b.name)),
    );
    setDraft(null);
    toast.push("success", "Kit saved", `${kit.name} is ready to use on a new video.`);
  }

  async function remove(kit: Kit) {
    try {
      await api(`/api/kits/${kit.id}`, { method: "DELETE", fallback: "Could not delete the kit." });
      setKits((all) => all.filter((k) => k.id !== kit.id));
    } catch (err) {
      toast.push("error", "Could not delete", err instanceof Error ? err.message : String(err));
    }
    setRemoving(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-[13px] leading-relaxed text-muted">
          What is true of every video for a brand: facts, wording, how names are said, and the
          settings to start from. Say it once here instead of in every prompt.
        </p>
        <Button variant="secondary" size="sm" onClick={() => setDraft(blank())}>
          <Plus />
          New kit
        </Button>
      </div>

      {draft && <KitForm key={draft.id ?? "new"} draft={draft} onSaved={saved} onClose={() => setDraft(null)} />}

      {!kits.length && !draft && (
        <EmptyState
          icon={Palette}
          title="No brand kits yet"
          description="Make one from scratch, or open a video you like and choose “Save as a brand kit” from its menu."
        />
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {kits
          .filter((k) => k.id !== draft?.id)
          .map((kit) => (
            <Card key={kit.id}>
              <CardHeader
                actions={
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon" aria-label={`Edit ${kit.name}`} onClick={() => setDraft(kit)}>
                      <Pencil />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${kit.name}`} onClick={() => setRemoving(kit)}>
                      <Trash2 />
                    </Button>
                  </div>
                }
              >
                <CardTitle>{kit.name}</CardTitle>
                <p className="mt-0.5 font-mono text-[11.5px] text-subtle">
                  {formatLength(kit.defaults.seconds)} · {kit.defaults.aspect} · {kit.defaults.destination}
                </p>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                {kit.logo && <LogoImage logo={kit.logo} name={kit.name} />}
                {kit.rules && (
                  <p className="line-clamp-5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-muted">
                    {kit.rules}
                  </p>
                )}
                {kit.pronunciations.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {kit.pronunciations.map((p) => (
                      <li key={p.write} className="rounded bg-overlay px-2 py-1 text-[12px] text-muted">
                        <span className="text-fg">{p.write}</span> → {p.say}
                      </li>
                    ))}
                  </ul>
                )}
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/new?kit=${kit.id}`}>
                    <Sparkles />
                    New video with this kit
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
      </div>

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent
          title={`Delete ${removing?.name ?? "kit"}?`}
          description="Videos already made with it keep their own copy."
        >
          <div className="flex justify-end gap-2 p-5">
            <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => removing && remove(removing)}>Delete kit</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KitForm({
  draft: start,
  onSaved,
  onClose,
}: {
  draft: Draft;
  onSaved: (kit: Kit) => void;
  onClose: () => void;
}) {
  const maxSeconds = useMaxSeconds();
  const [draft, setDraft] = React.useState(start);
  const [terms, setTerms] = React.useState<Pronunciation[]>([
    ...start.pronunciations,
    { write: "", say: "" },
  ]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const d = draft.defaults;
  const set = (change: Partial<VideoSpec>) =>
    setDraft((prev) => ({ ...prev, defaults: { ...prev.defaults, ...change } }));
  const voices = VOICES[d.providers?.voice ?? "kokoro"];

  function setTerm(i: number, change: Partial<Pronunciation>) {
    setTerms((all) => {
      const next = all.map((t, at) => (at === i ? { ...t, ...change } : t));
      // Always one empty row to type into.
      return next.at(-1)?.write || next.at(-1)?.say ? [...next, { write: "", say: "" }] : next;
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(
        await api<Kit>(draft.id ? `/api/kits/${draft.id}` : "/api/kits", {
          method: draft.id ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: draft.name,
            rules: draft.rules,
            pronunciations: terms,
            logo: draft.logo ?? null,
            watermark: draft.watermark !== false,
            defaults: draft.defaults,
          }),
          fallback: "Could not save the kit.",
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{draft.id ? `Edit ${start.name}` : "New brand kit"}</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <form onSubmit={submit} className="space-y-4">
          {error && <ErrorBox title="Could not save the kit">{error}</ErrorBox>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" required htmlFor="kit-name">
              <Input
                id="kit-name"
                value={draft.name}
                maxLength={60}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            <Field label="Audience" htmlFor="kit-audience">
              <Input
                id="kit-audience"
                value={d.audience ?? ""}
                onChange={(e) => set({ audience: e.target.value })}
              />
            </Field>
          </div>

          <Field
            label="Standing instructions"
            htmlFor="kit-rules"
            hint="Facts, wording, colours, the call to action, things to avoid. Every video made with this kit is told them."
          >
            <Textarea
              id="kit-rules"
              rows={6}
              maxLength={4000}
              value={draft.rules}
              onChange={(e) => setDraft({ ...draft, rules: e.target.value })}
              placeholder={"- Say “workspace”, never “dashboard”.\n- The free plan covers three projects; the rest need a subscription.\n- End on the website address."}
            />
          </Field>

          <div className="grid items-start gap-4 sm:grid-cols-2">
            <LogoPicker logo={draft.logo} name={draft.name} onChange={(logo) => setDraft((prev) => ({ ...prev, logo }))} />
            {draft.logo && (
              <Checkbox
                label="Show it in the corner of every video"
                description="Bottom right, from start to end. You can turn it off for one video."
                checked={draft.watermark !== false}
                onChange={(e) => setDraft({ ...draft, watermark: e.target.checked })}
              />
            )}
          </div>

          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium text-fg">Pronunciation</legend>
            <p className="text-[12px] text-subtle">
              Applied to every voice line. Captions keep the normal spelling.
            </p>
            {terms.map((t, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  aria-label={`Term ${i + 1} as written`}
                  placeholder="Written: SQLite"
                  value={t.write}
                  onChange={(e) => setTerm(i, { write: e.target.value })}
                />
                <Input
                  aria-label={`Term ${i + 1} as said`}
                  placeholder="Said: S Q L ite"
                  value={t.say}
                  onChange={(e) => setTerm(i, { say: e.target.value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label={`Remove term ${i + 1}`}
                  disabled={i === terms.length - 1}
                  onClick={() => setTerms((all) => all.filter((_, at) => at !== i))}
                >
                  <X />
                </Button>
              </div>
            ))}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <LengthField value={d.seconds ?? 30} onChange={(seconds) => set({ seconds })} maxSeconds={maxSeconds} />
            <Field label="Aspect">
              <Select value={d.aspect ?? "9:16"} onValueChange={(v) => set({ aspect: v as VideoSpec["aspect"] })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.keys(ASPECTS).map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Destination" htmlFor="kit-destination">
              <Input id="kit-destination" value={d.destination ?? ""} onChange={(e) => set({ destination: e.target.value })} />
            </Field>
            {voices && (
              <Field label="Voice" hint="Open the list and press play to hear each one.">
                <VoicePicker
                  provider={d.providers?.voice ?? "kokoro"}
                  value={d.providers?.voiceId ?? voices.fallback}
                  onChange={(voiceId) => set({ providers: { ...d.providers, voiceId } as VideoSpec["providers"] })}
                />
              </Field>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!draft.name.trim()}>
              Save kit
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
