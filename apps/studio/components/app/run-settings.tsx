"use client";

import { ASPECTS, type VideoSpec } from "@filmwright/engine/types";
import { Checkbox, Field, Input } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** The settings another attempt can change, as sent to the server. */
export type SettingsChange = Partial<
  Pick<VideoSpec, "seconds" | "aspect" | "narration" | "captions" | "music">
>;

/**
 * Only what differs from the run's own settings — the server reports each sent
 * key as a change, so sending the lot would say "captions on → on".
 */
export function settingsDiff(spec: VideoSpec, draft: Required<SettingsChange>): SettingsChange {
  const out: SettingsChange = {};
  for (const key of Object.keys(draft) as (keyof SettingsChange)[]) {
    if (draft[key] !== spec[key]) (out as Record<string, unknown>)[key] = draft[key];
  }
  return out;
}

export const draftOf = (spec: VideoSpec): Required<SettingsChange> => ({
  seconds: spec.seconds,
  aspect: spec.aspect,
  narration: spec.narration,
  captions: spec.captions,
  music: spec.music,
});

/**
 * Length, aspect and audio layers for another attempt at a run.
 *
 * `lockAspect` is for continuing: the frames on disk are built for one canvas,
 * so a new aspect means starting over.
 */
export function RunSettings({
  value,
  onChange,
  lockAspect,
}: {
  value: Required<SettingsChange>;
  onChange: (next: Required<SettingsChange>) => void;
  lockAspect?: boolean;
}) {
  const set = <K extends keyof SettingsChange>(key: K, v: Required<SettingsChange>[K]) =>
    onChange({ ...value, [key]: v });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Length" hint="Seconds, 5–180.">
          <Input
            type="number"
            min={5}
            max={180}
            value={value.seconds}
            onChange={(e) => set("seconds", Number(e.target.value))}
          />
        </Field>
        <Field
          label="Aspect"
          hint={lockAspect ? "Fixed when continuing — the frames are built for it." : undefined}
        >
          <Select
            value={value.aspect}
            onValueChange={(v) => set("aspect", v as VideoSpec["aspect"])}
            disabled={lockAspect}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(ASPECTS).map(([key, v]) => (
                <SelectItem key={key} value={key}>
                  {key} · {v.width}×{v.height}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Checkbox
          label="Voiceover"
          checked={value.narration}
          onChange={(e) => set("narration", e.target.checked)}
        />
        <Checkbox
          label="Captions"
          checked={value.captions}
          onChange={(e) => set("captions", e.target.checked)}
        />
        <Checkbox
          label="Music bed"
          checked={value.music}
          onChange={(e) => set("music", e.target.checked)}
        />
      </div>
    </div>
  );
}
