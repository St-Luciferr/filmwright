"use client";

import {
  ASPECTS,
  DEFAULT_PROVIDERS,
  VOICES,
  DEMO_SIZES,
  MEDIA_KINDS,
  type Demo,
  PROVIDERS,
  WORKFLOWS,
  WORKFLOW_GROUPS,
  WORKFLOW_INFO,
  formatLength,
  type Kit,
  type MediaKind,
  type VideoSpec,
  type Workflow,
} from "@filmwright/engine/types";
import { AlertCircle, Link2, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { LengthField, useMaxSeconds } from "@/components/app/length-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { ErrorBox } from "@/components/ui/feedback";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { postJson } from "@/lib/api";
import { statedSeconds } from "@/lib/brief";
import { estimate, type Sample } from "@/lib/estimate";
import { duration, money } from "@/lib/format";
import { VoicePicker } from "@/components/app/voice-picker";
import { ClipsField, useClips } from "./clips-field";

const MEDIA_LABELS: Record<MediaKind, string> = {
  voice: "Voiceover",
  music: "Music",
  image: "Imagery",
  video: "Footage",
};

function Section({
  step,
  title,
  description,
  children,
}: {
  step: number;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-line bg-overlay font-mono text-[11px] text-subtle">
            {step}
          </span>
          {title}
        </CardTitle>
        <p className="mt-1 pl-[30px] text-[12.5px] leading-relaxed text-subtle">
          {description}
        </p>
      </CardHeader>
      <CardContent className="space-y-4 pt-1">{children}</CardContent>
    </Card>
  );
}

/** `Select` cannot hold an empty value. */
const NO_KIT = "none";

export function NewVideoForm({
  maxBudgetUsd,
  interactiveDefault,
  kits,
  initialKit,
  start,
  previous: follows,
  samples,
  attachByPath,
  hasBlender,
  signedIn,
}: {
  maxBudgetUsd: number;
  interactiveDefault: boolean;
  kits: Kit[];
  initialKit: string | null;
  /** Settings to begin from: another video's, or a kit's. Never its prompt. */
  start: Partial<VideoSpec> | null;
  /** The video this one follows, when it was opened that way. */
  previous: { id: string; slug: string } | null;
  samples: Sample[];
  /** Videos can be used where they are on this computer. */
  attachByPath: boolean;
  hasBlender: boolean;
  /** Sites the recorder can open signed in. */
  signedIn: string[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [prompt, setPrompt] = React.useState("");
  const maxSeconds = useMaxSeconds();
  const stated = React.useMemo(() => statedSeconds(prompt, maxSeconds), [prompt, maxSeconds]);
  const [kitId, setKitId] = React.useState(initialKit ?? NO_KIT);
  const [previous, setPrevious] = React.useState(follows);
  const [audience, setAudience] = React.useState(start?.audience ?? "");
  const [demo, setDemo] = React.useState(Boolean(start?.demo));
  const [demoUrl, setDemoUrl] = React.useState(start?.demo?.url ?? "");
  const [demoShow, setDemoShow] = React.useState(start?.demo?.show ?? "");
  const [demoSize, setDemoSize] = React.useState<Demo["size"]>(start?.demo?.size ?? "phone");
  const [threeD, setThreeD] = React.useState(Boolean(start?.threeD) && hasBlender);
  const [sourceUrl, setSourceUrl] = React.useState(start?.sourceUrl ?? "");
  const [workflow, setWorkflow] = React.useState<Workflow>(start?.workflow ?? "product-launch-video");
  const [aspect, setAspect] = React.useState<string>(start?.aspect ?? "9:16");
  const [seconds, setSeconds] = React.useState<VideoSpec["seconds"]>(start?.seconds ?? 25);
  const [destination, setDestination] = React.useState(start?.destination ?? "tiktok");
  const [language, setLanguage] = React.useState(start?.language ?? "en");
  const [narration, setNarration] = React.useState(start?.narration ?? true);
  const [captions, setCaptions] = React.useState(start?.captions ?? true);
  const [music, setMusic] = React.useState(start?.music ?? true);
  const [interactive, setInteractive] = React.useState(start?.interactive ?? interactiveDefault);
  const [providers, setProviders] = React.useState<Record<string, string>>({
    ...DEFAULT_PROVIDERS,
    ...start?.providers,
  });
  const likely = React.useMemo(() => estimate(samples, seconds), [samples, seconds]);

  const clips = useClips(attachByPath);
  const kind = WORKFLOW_INFO[workflow];
  /** Set when choosing a type turned the voiceover off, so leaving it can turn it back on. */
  const mutedByType = React.useRef(false);

  /** People speak for themselves in their own footage, so a voiceover starts off there. */
  function chooseWorkflow(next: Workflow) {
    setWorkflow(next);
    if (WORKFLOW_INFO[next].footage) {
      if (narration) {
        mutedByType.current = true;
        setNarration(false);
      }
    } else if (mutedByType.current) {
      mutedByType.current = false;
      setNarration(true);
    }
  }

  /** Picking a kit brings its settings with it; dropping one leaves them. */
  function chooseKit(id: string) {
    setKitId(id);
    const d = kits.find((k) => k.id === id)?.defaults;
    if (!d) return;
    setAudience(d.audience ?? "");
    setSourceUrl(d.sourceUrl ?? "");
    setWorkflow(d.workflow);
    setAspect(d.aspect);
    setSeconds(d.seconds);
    setDestination(d.destination);
    setLanguage(d.language);
    mutedByType.current = false;
    setNarration(d.narration);
    setCaptions(d.captions);
    setMusic(d.music);
    setInteractive(d.interactive ?? interactiveDefault);
    setThreeD(Boolean(d.threeD) && hasBlender);
    setProviders({ ...DEFAULT_PROVIDERS, ...d.providers });
  }

  const urlInvalid = sourceUrl.trim() !== "" && !/^https?:\/\//i.test(sourceUrl.trim());
  const promptTooShort = prompt.trim().length > 0 && prompt.trim().length < 15;
  // The site to record is usually the one the video is about.
  const demoAt = demoUrl.trim() || sourceUrl.trim();
  const demoHost = URL.canParse(demoAt) ? new URL(demoAt).hostname.replace(/^www\./, "") : null;
  const demoReady = !demo || (/^https?:\/\//i.test(demoAt) && demoHost !== null && demoShow.trim().length >= 10);
  const canSubmit = prompt.trim().length >= 15 && !urlInvalid && demoReady && clips.ready && !busy;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await postJson<{ id: string; slug: string }>(
        "/api/jobs",
        {
          prompt,
          workflow,
          aspect,
          seconds,
          destination,
          language,
          audience: audience || undefined,
          sourceUrl: sourceUrl || undefined,
          narration,
          captions,
          music,
          interactive,
          providers,
          demo: demo ? { url: demoAt, show: demoShow, size: demoSize } : undefined,
          threeD,
          clips: clips.items.map((i) => ({ id: i.clip?.id, note: i.note })),
          kitId: kitId === NO_KIT ? undefined : kitId,
          followsId: previous?.id,
        },
        "Could not queue the job.",
      );
      toast.push("success", "Queued", `${data.slug} is waiting for the worker.`);
      router.push(`/jobs/${data.id}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      toast.push("error", "Could not queue this video", message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-4">
        {error && <ErrorBox title="Could not queue this video">{error}</ErrorBox>}

        {previous && (
          <div className="flex items-start gap-3 rounded-card border border-info/30 bg-info-dim/40 px-4 py-3">
            <Link2 className="mt-0.5 size-4 shrink-0 text-info" />
            <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
              <p className="font-medium text-fg">
                Follows <span className="font-mono">{previous.slug}</span>
              </p>
              <p className="text-muted">
                This run is given its script, storyboard and design. Describe only what is new.
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Do not follow that video"
              onClick={() => setPrevious(null)}
            >
              <X />
            </Button>
          </div>
        )}

        <Section
          step={1}
          title="Brief"
          description="The prompt is the whole creative input. A through-line, a tone and a constraint are the three things it can give that the fields below cannot."
        >
          {kits.length > 0 && (
            <Field
              label="Brand kit"
              hint="Its standing instructions and pronunciations go to this run, and its settings fill in the form."
            >
              <Select value={kitId} onValueChange={chooseKit}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_KIT}>No kit</SelectItem>
                  {kits.map((k) => (
                    <SelectItem key={k.id} value={k.id}>{k.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          <Field
            label="Prompt"
            required
            htmlFor="prompt"
            error={promptTooShort ? "Give it a little more to work with — at least 15 characters." : null}
            hint="Say what the video is about, how it should feel, and what it must achieve."
          >
            <Textarea
              id="prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              invalid={promptTooShort}
              rows={5}
              placeholder="A 30s promo for a meal-planning app. One idea: dinner is decided before you get home. Start on the 6pm fridge stare, end on a calm kitchen. Warm, quick, a little funny. It must make sense with the sound off."
            />
          </Field>

          <ClipsField clips={clips} wanted={Boolean(kind.footage)} byPath={attachByPath} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Audience"
              htmlFor="audience"
              hint="Optional, but high value — it changes the writing more than the type does."
            >
              <Input
                id="audience"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                placeholder="Busy parents, 30–45, who cook on weeknights"
              />
            </Field>
            <Field
              label="Brand website"
              htmlFor="sourceUrl"
              error={urlInvalid ? "Must start with http:// or https://" : null}
              hint="Optional. The video takes its colours, fonts, logo and pictures from this page, so use your own site."
            >
              <Input
                id="sourceUrl"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                invalid={urlInvalid}
                placeholder="https://yourproduct.com"
              />
            </Field>
          </div>
        </Section>

        <Section
          step={2}
          title="Format"
          description="Pick the type by what the video is, not by its subject."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type of video" hint={kind.about}>
              <Select value={workflow} onValueChange={(v) => chooseWorkflow(v as Workflow)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {WORKFLOW_GROUPS.map((group) => (
                    <SelectGroup key={group}>
                      <SelectLabel>{group}</SelectLabel>
                      {WORKFLOWS.filter((w) => WORKFLOW_INFO[w].group === group).map((w) => (
                        <SelectItem key={w} value={w}>
                          {WORKFLOW_INFO[w].label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Aspect">
              <Select value={aspect} onValueChange={setAspect}>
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

          <fieldset className="space-y-4 border-y border-line py-4">
            <legend className="sr-only">Show the product</legend>
            <div aria-hidden>
              <p className="text-[13px] font-medium text-fg">Show the product</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-subtle">
                Real footage of your site or app being used, and short 3D shots.
              </p>
            </div>
            <Checkbox
              label="Record a demo"
              description="Opens the site in a browser, does what you describe, and films it."
              checked={demo}
              onChange={(e) => setDemo(e.target.checked)}
            />
            {demo && (
              <div className="space-y-4 rounded-control border border-line bg-inset p-4">
                <Field
                  label="What to show"
                  required
                  htmlFor="demoShow"
                  hint="Say it as you would to a person holding the phone. It will not buy, delete or sign out."
                >
                  <Textarea
                    id="demoShow"
                    rows={3}
                    maxLength={2000}
                    value={demoShow}
                    onChange={(e) => setDemoShow(e.target.value)}
                    placeholder="Search for a product, open the first result, add it to the basket and show the total."
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_160px]">
                  <Field label="Address" htmlFor="demoUrl" hint="Where to start. Only this site is opened.">
                    <Input
                      id="demoUrl"
                      value={demoUrl}
                      onChange={(e) => setDemoUrl(e.target.value)}
                      placeholder={sourceUrl.trim() || "https://…"}
                    />
                  </Field>
                  <Field label="Screen">
                    <Select value={demoSize} onValueChange={(v) => setDemoSize(v as Demo["size"])}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {DEMO_SIZES.map((s) => (
                          <SelectItem key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                {demoHost && (
                  <p className="text-[12px] leading-relaxed text-subtle">
                    {signedIn.some((h) => demoHost === h || demoHost.endsWith(`.${h}`)) ? (
                      <>Recorded signed in to {demoHost}. Email addresses are blurred.</>
                    ) : (
                      <>
                        Recorded signed out. If the demo needs an account, first run{" "}
                        <code className="font-mono text-muted">npm run demo:login -- https://{demoHost}</code>
                      </>
                    )}
                  </p>
                )}
              </div>
            )}
            <Checkbox
              label="3D shots"
              description={
                hasBlender
                  ? "Up to two short Blender shots, such as a logo reveal or a turning phone. Adds render time."
                  : "Needs Blender: run npm run setup -- --only blender, then reload."
              }
              checked={threeD}
              disabled={!hasBlender}
              onChange={(e) => setThreeD(e.target.checked)}
            />
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-3">
            <LengthField
              value={seconds}
              onChange={setSeconds}
              maxSeconds={maxSeconds}
              warning={
                stated !== undefined && seconds !== "auto" && stated !== seconds ? (
                  <span className="text-warn">
                    Your prompt says {stated}s.{" "}
                    <button
                      type="button"
                      className="underline underline-offset-2 hover:text-fg"
                      onClick={() => setSeconds(stated)}
                    >
                      Use {stated}s
                    </button>
                  </span>
                ) : undefined
              }
            />
            <Field label="Destination" hint="Informs pacing and safe areas.">
              <Input
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
              />
            </Field>
            <Field label="Language" hint="Narration and captions.">
              <Input value={language} onChange={(e) => setLanguage(e.target.value)} />
            </Field>
          </div>
        </Section>

        <Section
          step={3}
          title="Audio & captions"
          description="Which layers to build. Captions matter for feeds watched muted."
        >
          <div className="grid gap-2 sm:grid-cols-3">
            <Checkbox
              label="Voiceover"
              description="Narration over the piece"
              checked={narration}
              onChange={(e) => setNarration(e.target.checked)}
            />
            <Checkbox
              label="Captions"
              description="Burned in, legible muted"
              checked={captions}
              onChange={(e) => setCaptions(e.target.checked)}
            />
            <Checkbox
              label="Music bed"
              description="Ducked under narration"
              checked={music}
              onChange={(e) => setMusic(e.target.checked)}
            />
          </div>
        </Section>

        <Section
          step={4}
          title="Media sources"
          description="Every option is free and needs no account. The run is told these are the only sources that exist, so it will not go looking for a paid one."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {MEDIA_KINDS.map((kind) => {
              const chosen =
                PROVIDERS[kind].find((p) => p.id === providers[kind]) ??
                PROVIDERS[kind][0];
              const disabled =
                (kind === "voice" && !narration) || (kind === "music" && !music);
              return (
                <Field
                  key={kind}
                  label={MEDIA_LABELS[kind]}
                  hint={
                    disabled
                      ? `Not used — ${kind === "voice" ? "voiceover" : "music"} is switched off above.`
                      : chosen.hint
                  }
                >
                  <Select
                    value={providers[kind]}
                    onValueChange={(v) =>
                      setProviders((prev) => ({
                        ...prev,
                        [kind]: v,
                        // Each voice provider has its own voice ids.
                        ...(kind === "voice" ? { voiceId: VOICES[v]?.fallback } : {}),
                      }))
                    }
                    disabled={disabled}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PROVIDERS[kind].map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              );
            })}
          </div>

          {narration && VOICES[providers.voice] && (
            <Field label="Voice" hint="Open the list and press play to hear each one. Used for the whole piece.">
              <VoicePicker
                provider={providers.voice}
                value={providers.voiceId ?? VOICES[providers.voice]!.fallback}
                onChange={(v) => setProviders((p) => ({ ...p, voiceId: v }))}
              />
            </Field>
          )}
        </Section>

        <Section
          step={5}
          title="How it runs"
          description="Interactive runs pause for your sign-off; unattended runs decide everything themselves."
        >
          <Checkbox
            label="Involve me in decisions"
            description="Asks when a choice would change the video, and pauses after the script, after the storyboard, and before rendering."
            checked={interactive}
            onChange={(e) => setInteractive(e.target.checked)}
          />
        </Section>
      </div>

      <div className="lg:sticky lg:top-20 lg:self-start">
        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pt-0 text-[13px]">
            <SummaryRow label="Format">
              {formatLength(seconds)} · {aspect} · {destination}
            </SummaryRow>
            <SummaryRow label="Type">
              {kind.label}
            </SummaryRow>
            <SummaryRow label="Audio">
              {[narration && "voiceover", music && "music", captions && "captions"]
                .filter(Boolean)
                .join(" · ") || "silent"}
            </SummaryRow>
            <SummaryRow label="Voice">
              {narration
                ? providers.voice === "none"
                  ? "none"
                  : `${providers.voice} · ${providers.voiceId ?? VOICES[providers.voice]?.fallback ?? ""}`
                : "—"}
            </SummaryRow>
            <SummaryRow label="Music">{music ? providers.music : "—"}</SummaryRow>
            <SummaryRow label="Imagery">{providers.image}</SummaryRow>
            <SummaryRow label="Footage">
              {[clips.items.length > 0 && `${clips.items.length} of yours`, demo && "demo", threeD && "3D", providers.video].filter(Boolean).join(" · ")}
            </SummaryRow>

            <div className="rounded-control border border-warn/25 bg-warn-dim/30 px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-[12px] font-medium text-warn">
                <AlertCircle className="size-3.5" />
                Costs real money
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                {likely ? (
                  <>
                    Your last {likely.runs} videos near this length mostly came to{" "}
                    <span className="tabular">{money(likely.low)}–{money(likely.high)}</span>, in
                    about {duration(Math.round(likely.ms / 60_000) * 60_000)} with your reviews.
                  </>
                ) : (
                  <>There are too few videos of this length yet to estimate one.</>
                )}{" "}
                This run is capped at <span className="tabular">${maxBudgetUsd}</span> and
                abandoned past it.
              </p>
            </div>

            <Button
              type="submit"
              variant="primary"
              className="w-full"
              disabled={!canSubmit}
              loading={busy}
            >
              {!busy && <Sparkles />}
              {busy ? "Queueing…" : "Generate video"}
            </Button>
            <p className="text-center text-[12px] text-subtle">
              Media stays free — no paid credentials are used.
            </p>
          </CardContent>
        </Card>
      </div>
    </form>
  );
}

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2 last:border-0">
      <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-subtle">
        {label}
      </span>
      <span className="truncate text-right font-mono text-[12px] text-fg">{children}</span>
    </div>
  );
}
