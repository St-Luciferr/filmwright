"use client";

import type { SavedWorld } from "@filmwright/engine";
import {
  STORY_STYLE,
  isDrawn,
  isStory,
  ASPECTS,
  DEFAULT_PROVIDERS,
  VOICES,
  DEMO_SIZES,
  MAX_PROMPT,
  MEDIA_KINDS,
  SHAPE_LABEL,
  titleOf,
  voiceFor,
  voiceLabel,
  voiceLanguage,
  type Demo,
  PROVIDERS,
  WORKFLOWS,
  WORKFLOW_GROUPS,
  WORKFLOW_INFO,
  formatLength,
  readAloud,
  type Kit,
  type MediaKind,
  type VideoSpec,
  type Workflow,
} from "@filmwright/engine/types";
import { ChevronDown, CircleDollarSign, Link2, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { LengthField, useMaxSeconds } from "@/components/app/length-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { ErrorBox } from "@/components/ui/feedback";
import {
  Choice,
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
import { readDraft, saveDraft } from "@/lib/draft";
import { IDEAS, blank } from "@/lib/ideas";
import { LANGUAGES } from "@/lib/languages";
import { startChoices, whenText } from "@/lib/when";
import { estimate, type Sample } from "@/lib/estimate";
import { duration, money, words } from "@/lib/format";
import { LogoImage } from "@/components/app/logo-picker";
import { VoicePicker } from "@/components/app/voice-picker";
import { ClipsField, ScriptButton, promptFromFile, useClips } from "./clips-field";

const MEDIA_LABELS: Record<MediaKind, string> = {
  voice: "Voiceover",
  music: "Music",
  image: "Pictures",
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

/** Where a video is going, which sets its pace and what its edges must keep clear. */
const DESTINATIONS: Record<string, string> = {
  tiktok: "TikTok",
  "instagram-reels": "Instagram Reels",
  "youtube-shorts": "YouTube Shorts",
  youtube: "YouTube",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  x: "X",
  web: "A website",
  presentation: "A presentation",
};

/** The AI may decide by itself, as long as it follows from what has happened. */
const SURPRISE = "Decide what happens next yourself. Pick up the most interesting question that is still open, and let the episode end somewhere new.";

/** What the new episode follows on from, with ideas for it. */
function SoFar({ story, onIdea }: { story: SavedWorld["story"]; onIdea: (idea: string) => void }) {
  const last = story.episodes.at(-1)!;
  return (
    <div className="space-y-3 rounded-control border border-line bg-inset p-4">
      <div>
        <p className="text-[13px] font-medium text-fg">This is episode {last.number + 1}</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
          <span className="text-subtle">Last time, in “{last.title}”: </span>{last.summary}
        </p>
        <p className="mt-1 text-[12px] text-subtle">The characters, their voices, the places and everything that has happened carry over.</p>
      </div>
      <div>
        <p className="mb-1.5 text-[12px] text-subtle">What could happen next. Choose one to put it in your description.</p>
        <ul className="space-y-1.5">
          {[...story.next, SURPRISE].map((idea) => (
            <li key={idea}>
              <button type="button" onClick={() => onIdea(idea)} className="w-full rounded-control border border-line bg-raised px-3 py-2 text-left text-[12.5px] leading-relaxed text-muted transition-colors hover:border-line-strong hover:text-fg">
                {idea === SURPRISE ? "Let the AI decide what happens next" : idea}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** `Select` cannot hold an empty value. */
const NO_KIT = "none";
const NOBODY = "none";

export function NewVideoForm({
  maxBudgetUsd,
  interactiveDefault,
  kits,
  initialKit,
  start,
  previous: follows,
  translate = false,
  samples,
  attachByPath,
  worlds,
  initialWorld,
  characters,
  initialCharacter,
  withCharacter,
  story: opensStory,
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
  previous: { id: string; slug: string; title?: string } | null;
  /** That video again in another language, rather than the one after it. */
  translate?: boolean;
  samples: Sample[];
  /** Videos can be used where they are on this computer. */
  attachByPath: boolean;
  /** Where a 3D story can be set. */
  worlds: Pick<SavedWorld, "id" | "name" | "about" | "ready" | "style" | "story">[];
  initialWorld: string;
  /** Characters whose expressions are drawn, for any other type. */
  characters: { worldId: string; name: string; world: string; count: number }[];
  /** "world/name", or empty. */
  initialCharacter: string;
  /** Opened to use that character, so not from what was typed last time. */
  withCharacter: boolean;
  /** Opened from a story world, so it starts as a story drawn like that one. */
  story: boolean;
  hasBlender: boolean;
  /** Sites the recorder can open signed in. */
  signedIn: string[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const sameIn = (code: string) => `The same video as “${follows ? titleOf(follows) : ""}”, in ${LANGUAGES[code] ?? code}.`;
  const [prompt, setPrompt] = React.useState(translate ? sameIn(start?.language ?? "en") : "");
  const maxSeconds = useMaxSeconds();
  const stated = React.useMemo(() => statedSeconds(prompt, maxSeconds), [prompt, maxSeconds]);
  const [kitId, setKitId] = React.useState(initialKit ?? NO_KIT);
  const [previous, setPrevious] = React.useState(follows);
  const kit = kits.find((k) => k.id === kitId);
  // An earlier video says whether it had one; otherwise the kit does.
  const [watermark, setWatermark] = React.useState(
    start && "prompt" in start ? Boolean(start.watermark) : Boolean(kits.find((k) => k.id === initialKit)?.watermark),
  );
  const [audience, setAudience] = React.useState(start?.audience ?? "");
  const [demo, setDemo] = React.useState(Boolean(start?.demo));
  const [demoUrl, setDemoUrl] = React.useState(start?.demo?.url ?? "");
  const [demoShow, setDemoShow] = React.useState(start?.demo?.show ?? "");
  const [demoSize, setDemoSize] = React.useState<Demo["size"]>(start?.demo?.size ?? "phone");
  const [keepLoudness, setKeepLoudness] = React.useState(Boolean(start?.keepLoudness));
  const [threeD, setThreeD] = React.useState(Boolean(start?.threeD) && hasBlender);
  const [sourceUrl, setSourceUrl] = React.useState(start?.sourceUrl ?? "");
  const [workflow, setWorkflow] = React.useState<Workflow>(
    opensStory && hasBlender ? (worlds.find((w) => w.id === initialWorld)?.style === "anime" ? "anime-story" : "story-3d") : (start?.workflow ?? "product-launch-video"),
  );
  const [worldId, setWorldId] = React.useState(initialWorld);
  /** Drawn from a shot list, so the ways of showing a product do not apply. */
  const drawn = isDrawn({ workflow });
  /** Its characters live in a story world, which has to be drawn the same way. */
  const story = isStory({ workflow });
  const suited = worlds.filter((w) => w.style === STORY_STYLE[workflow]);
  const world = story ? suited.find((w) => w.id === worldId) : undefined;
  const [characterId, setCharacterId] = React.useState(initialCharacter || NOBODY);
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
  const [maxUsd, setMaxUsd] = React.useState(start?.maxUsd !== undefined ? String(start.maxUsd) : "");
  const [more, setMore] = React.useState(false);
  /** "now", one of the times offered, or "pick". */
  const [when, setWhen] = React.useState("now");
  const [pickedTime, setPickedTime] = React.useState("");
  // Worked out in the browser, whose clock and time zone are the person's.
  const [starts, setStarts] = React.useState<{ label: string; at: string }[]>([]);
  React.useEffect(() => setStarts(startChoices(new Date())), []);
  const startAfter = when === "now" ? undefined : when === "pick" ? (pickedTime ? new Date(pickedTime).toISOString() : "") : when;
  const promptRef = React.useRef<HTMLTextAreaElement>(null);

  // What was typed last time, unless this form was opened to start from something.
  const [restored, setRestored] = React.useState(false);
  const plain = !start && !follows && !opensStory && !withCharacter;
  const loaded = React.useRef(false);
  React.useEffect(() => {
    const draft = plain ? readDraft() : null;
    if (draft) {
      setPrompt(draft.prompt);
      if (draft.audience) setAudience(draft.audience);
      if (draft.sourceUrl) setSourceUrl(draft.sourceUrl);
      if (draft.workflow && draft.workflow in WORKFLOW_INFO) chooseWorkflow(draft.workflow as Workflow);
      if (draft.aspect && draft.aspect in ASPECTS) setAspect(draft.aspect);
      if (draft.language) chooseLanguage(draft.language);
      if (draft.seconds !== undefined) setSeconds(draft.seconds);
      setRestored(true);
    }
    loaded.current = true;
    // Once, when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => {
    if (loaded.current && plain && !busy) saveDraft({ prompt, audience, sourceUrl, workflow, aspect, seconds, language });
  }, [plain, busy, prompt, audience, sourceUrl, workflow, aspect, seconds, language]);

  /** Select the next [blank] of an example, so typing fills it in. */
  function toBlank(text: string) {
    const next = blank(text);
    const box = promptRef.current;
    if (!next || !box) return;
    const at = text.indexOf(next);
    box.focus();
    box.setSelectionRange(at, at + next.length);
  }

  const likely = React.useMemo(() => estimate(samples, seconds), [samples, seconds]);

  const clips = useClips(attachByPath);
  const videos = clips.items.filter((i) => i.kind === "video").length;
  const kind = WORKFLOW_INFO[workflow];
  const hasScript = clips.items.some((i) => i.kind === "document");
  const scriptSeconds = readAloud(clips.items.reduce((n, i) => n + (i.clip?.words ?? 0), 0));
  /** These draw what is in them themselves. */
  const character = drawn || workflow === "character-story" ? undefined : characters.find((c) => `${c.worldId}/${c.name}` === characterId);
  /** Set when choosing a type turned the voiceover off, so leaving it can turn it back on. */
  const mutedByType = React.useRef(false);

  /** A voice reads its own language, so the voice follows the language. */
  function chooseLanguage(next: string) {
    setLanguage(next);
    // The sentence written for them follows the language, until they change it.
    if (translate) setPrompt((p) => (p === sameIn(language) ? sameIn(next) : p));
    setProviders((p) => {
      const now = p.voiceId ?? VOICES[p.voice ?? ""]?.fallback;
      return !now || voiceLanguage(now) === next.slice(0, 2) ? p : { ...p, ...voiceFor(next) };
    });
  }

  /** People speak for themselves in their own footage, so a voiceover starts off there. */
  function chooseWorkflow(next: Workflow) {
    if (isDrawn({ workflow: next }) && !hasBlender) return;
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
    const chosen = kits.find((k) => k.id === id);
    setWatermark(Boolean(chosen?.watermark));
    const d = chosen?.defaults;
    if (!d) return;
    setAudience(d.audience ?? "");
    setSourceUrl(d.sourceUrl ?? "");
    if (!isDrawn(d) || hasBlender) setWorkflow(d.workflow);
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
    setKeepLoudness(Boolean(d.keepLoudness));
    setProviders({ ...DEFAULT_PROVIDERS, ...d.providers });
  }

  const urlInvalid = sourceUrl.trim() !== "" && !/^https?:\/\//i.test(sourceUrl.trim());
  const promptTooShort = prompt.trim().length > 0 && prompt.trim().length < 15;
  // The site to record is usually the one the video is about.
  const demoAt = demoUrl.trim() || sourceUrl.trim();
  const demoHost = URL.canParse(demoAt) ? new URL(demoAt).hostname.replace(/^www\./, "") : null;
  const demoReady = !demo || drawn || (/^https?:\/\//i.test(demoAt) && demoHost !== null && demoShow.trim().length >= 10);
  const unfilled = blank(prompt);
  const limitBad = maxUsd.trim() !== "" && !(Number(maxUsd) >= 1 && Number(maxUsd) <= maxBudgetUsd);
  const cap = maxUsd.trim() && !limitBad ? Number(maxUsd) : maxBudgetUsd;
  const tooLong = prompt.trim().length > MAX_PROMPT;
  /** An attached script can say it all. */
  const described = prompt.trim().length >= 15 || (hasScript && !prompt.trim());
  /** Why the button is off, in the order someone would fix things. */
  const missing =
    !described
      ? "Describe your video, or add a script, to start."
      : tooLong
        ? "Shorten the description, or attach it as a file."
      : unfilled
        ? `Fill in ${unfilled} in your description.`
        : urlInvalid
          ? "Check the brand website address."
          : !demoReady
            ? "Finish the demo: an address and what to show."
            : !clips.ready
              ? "Your files are still being added."
              : limitBad
                ? "Check the spending limit."
                : startAfter === "" || (startAfter && Date.parse(startAfter) < Date.now())
                  ? "Choose a time that is still to come."
                  : null;
  const canSubmit = !missing && !limitBad && !urlInvalid && demoReady && clips.ready && !busy;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await postJson<{ id: string; slug: string }>(
        "/api/jobs",
        {
          prompt: prompt.trim() ? prompt : promptFromFile(clips.items, "make this video from the attached file."),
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
          maxUsd: maxUsd.trim() ? Number(maxUsd) : undefined,
          providers,
          demo: demo && !drawn ? { url: demoAt, show: demoShow, size: demoSize } : undefined,
          threeD: threeD && !drawn,
          keepLoudness,
          clips: clips.items.map((i) => ({ id: i.clip?.id, note: i.note })),
          kitId: kitId === NO_KIT ? undefined : kitId,
          watermark: Boolean(kit?.logo) && watermark,
          worldId: story ? worldId : undefined,
          character: character && { worldId: character.worldId, name: character.name },
          followsId: previous?.id,
          translate: Boolean(previous && translate) || undefined,
          startAfter,
        },
        "Could not start this video.",
      );
      if (plain) saveDraft(null);
      toast.push(
        "success",
        startAfter ? `Starts ${whenText(startAfter)}` : "Started",
        startAfter
          ? "Leave this computer on and filmwright running."
          : "You can close this page. It keeps going, and you are told when it is ready.",
      );
      router.push(`/jobs/${data.id}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      toast.push("error", "Could not start this video", message);
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && canSubmit) e.currentTarget.requestSubmit();
      }}
      className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-4">
        {error && <ErrorBox title="Could not start this video">{error}</ErrorBox>}

        {previous && (
          <div className="flex items-start gap-3 rounded-card border border-info/30 bg-info-dim/40 px-4 py-3">
            <Link2 className="mt-0.5 size-4 shrink-0 text-info" />
            <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
              <p className="font-medium text-fg">
                {translate ? `${titleOf(previous)}, in ${LANGUAGES[language] ?? language}` : `Follows ${titleOf(previous)}`}
              </p>
              <p className="text-muted">
                {translate
                  ? "It keeps the scenes, the design and the music. The words and the voice are made again."
                  : "It gets that video’s script, storyboard and design. Describe only what is new."}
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
          title="Your video"
          description="Say it as you would to a person. The more you say about the idea and the feeling, the closer the first version will be."
        >
          {kits.length > 0 && (
            <Field
              label="Brand kit"
              hint="Uses your brand’s instructions, pronunciations and usual settings."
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
            label="What should it be?"
            required={!hasScript}
            htmlFor="prompt"
            error={
              promptTooShort
                ? "Give it a little more to work with — at least 15 characters."
                : tooLong
                  ? `That is ${prompt.trim().length.toLocaleString("en")} characters, and this box takes ${MAX_PROMPT.toLocaleString("en")}. Add it as a file instead.`
                  : null
            }
            hint={
              restored ? (
                <>
                  Your unfinished draft.{" "}
                  <button
                    type="button"
                    className="text-muted underline underline-offset-2 hover:text-fg"
                    onClick={() => {
                      setPrompt("");
                      setRestored(false);
                    }}
                  >
                    Clear it
                  </button>
                </>
              ) : (
                "What it is about, how it should feel, and what should happen after someone watches it."
              )
            }
          >
            <Textarea
              id="prompt"
              ref={promptRef}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              invalid={promptTooShort || tooLong}
              rows={5}
              placeholder="A 30s promo for a meal-planning app. One idea: dinner is decided before you get home. Start on the 6pm fridge stare, end on a calm kitchen. Warm, quick, a little funny. It must make sense with the sound off."
            />
            <ScriptButton clips={clips} />
          </Field>

          {(!prompt.trim() || unfilled) && (
            <div className="flex flex-wrap items-center gap-2">
              {prompt.trim() ? (
                <button
                  type="button"
                  onClick={() => toBlank(prompt)}
                  className="rounded-full border border-warn/30 bg-warn-dim/30 px-3 py-1 text-[12px] text-warn hover:border-warn/60"
                >
                  Next to fill in: {unfilled}
                </button>
              ) : (
                <>
                  <span className="text-[12px] text-subtle">Start from</span>
                  {IDEAS.filter((idea) => !isDrawn(idea) || hasBlender).map((idea) => (
                    <button
                      key={idea.label}
                      type="button"
                      onClick={() => {
                        setPrompt(idea.prompt);
                        chooseWorkflow(idea.workflow);
                        requestAnimationFrame(() => toBlank(idea.prompt));
                      }}
                      className="rounded-full border border-line bg-inset px-3 py-1 text-[12px] text-muted transition-colors hover:border-line-strong hover:text-fg"
                    >
                      {idea.label}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}

          <div className="flex items-start gap-3">
            <Checkbox
              className="flex-1"
              label="Logo in the corner"
              description={
                !kit?.logo
                  ? "Shows your logo at the bottom right for the whole video. Choose a brand kit that has a logo to use this."
                  : watermark && aspect === "9:16" && ["tiktok", "instagram-reels", "youtube-shorts"].includes(destination)
                    ? `Bottom right for the whole video. ${DESTINATIONS[destination]} may cover part of it with its own buttons and text.`
                    : "Bottom right for the whole video."
              }
              disabled={!kit?.logo}
              checked={Boolean(kit?.logo) && watermark}
              onChange={(e) => setWatermark(e.target.checked)}
            />
            {kit?.logo ? (
              <LogoImage logo={kit.logo} name={kit.name} />
            ) : (
              <Button asChild variant="ghost" size="sm" className="mt-2">
                <Link href="/kits">Brand kits</Link>
              </Button>
            )}
          </div>

          <ClipsField clips={clips} wanted={Boolean(kind.footage) && videos === 0 && !translate} byPath={attachByPath} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Who is it for?"
              htmlFor="audience"
              hint="Optional. It changes the wording more than anything else here."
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
          description="What kind of video it is, its shape and its length."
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
                        <SelectItem key={w} value={w} disabled={isDrawn({ workflow: w }) && !hasBlender}>
                          {WORKFLOW_INFO[w].label}
                          {isDrawn({ workflow: w }) && !hasBlender && " (needs Blender: npm run setup -- --only blender)"}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Shape">
              <Select value={aspect} onValueChange={setAspect}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(ASPECTS).map(([key, v]) => (
                    <SelectItem key={key} value={key}>
                      {SHAPE_LABEL[key as keyof typeof ASPECTS]} · {v.width}×{v.height}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          {story && (
            <Field
              label="Characters and places"
              hint={world ? `${world.about.replace(/([^.!?])$/, "$1.")} Someone or somewhere new is added if the story needs it.` : "Designed for this story, shown to you first, and kept in Story worlds for the next episode."}
            >
              <Select value={world ? worldId : "new"} onValueChange={setWorldId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="new">Design new ones</SelectItem>
                  {suited.map((w) => (
                    <SelectItem key={w.id} value={w.id}>From {w.name}{w.ready && " (ready-made)"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          {story && world && world.story.episodes.length > 0 && <SoFar story={world.story} onIdea={(idea) => { setPrompt(idea); promptRef.current?.focus(); }} />}

          {!drawn && workflow !== "character-story" && characters.length > 0 && (
            <Field
              label="Character"
              hint={character ? `Appears through the video, with whichever of ${character.count} expressions fits each moment.` : "One of your own can present it, with an expression for each moment."}
            >
              <Select value={character ? characterId : NOBODY} onValueChange={setCharacterId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NOBODY}>None</SelectItem>
                  {characters.map((c) => (
                    <SelectItem key={`${c.worldId}/${c.name}`} value={`${c.worldId}/${c.name}`}>{words(c.name)}, from {c.world}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          <fieldset hidden={drawn} className="space-y-4 border-y border-line py-4">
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
                ) : seconds !== "auto" && scriptSeconds > seconds * 1.3 ? (
                  <span className="text-warn">
                    Your file takes {duration(scriptSeconds * 1000)} if read aloud, so it would be cut down.{" "}
                    <button type="button" className="underline underline-offset-2 hover:text-fg" onClick={() => setSeconds("auto")}>
                      Use Auto
                    </button>
                  </span>
                ) : undefined
              }
            />
            <Field label="Where will you post it?" hint="Sets the pace, and keeps text clear of the app’s buttons.">
              <Choice value={destination} options={DESTINATIONS} onChange={setDestination} />
            </Field>
            <Field label="Language" hint="For the voice and the captions.">
              <Choice value={language} options={LANGUAGES} onChange={chooseLanguage} />
            </Field>
          </div>
        </Section>

        <Section
          step={3}
          title="Sound"
          description="Many people watch with the sound off, so captions are worth keeping."
        >
          <div className="grid gap-2 sm:grid-cols-3">
            <Checkbox
              label={story ? "Voices" : "Voiceover"}
              description={story ? "The characters speak" : "A voice reads the script"}
              checked={narration}
              onChange={(e) => setNarration(e.target.checked)}
            />
            <Checkbox
              label="Captions"
              description="The words, on screen"
              checked={captions}
              onChange={(e) => setCaptions(e.target.checked)}
            />
            <Checkbox
              label="Music"
              description="Quieter under the voice"
              checked={music}
              onChange={(e) => setMusic(e.target.checked)}
            />
            <Checkbox
              label="Keep the original loudness"
              description="For a video that is meant to be quiet. Otherwise it is turned up or down to about YouTube’s level; quiet moments stay quieter."
              className="sm:col-span-3"
              checked={keepLoudness}
              onChange={(e) => setKeepLoudness(e.target.checked)}
            />
          </div>

          {narration && VOICES[providers.voice] && (
            <Field label={story ? "Main character’s voice" : "Voice"} hint={
              !voiceFor(language) ? (
                <span className="text-warn">
                  None of these voices speaks {LANGUAGES[language] ?? language}. Turn off Voiceover, or attach a video of someone speaking.
                </span>
              ) : providers.voice === "edge" ? (
                "Open the list and press play to hear each one. These voices are made online by Microsoft Edge, so this step needs the internet."
              ) : story ? (
                "The other characters get voices of their own."
              ) : (
                "Open the list and press play to hear each one."
              )
            }>
              <VoicePicker
                provider={providers.voice}
                value={providers.voiceId ?? VOICES[providers.voice]!.fallback}
                onChange={(v) => setProviders((p) => ({ ...p, voiceId: v }))}
              />
              {providers.voice === "kokoro" && voiceLanguage(providers.voiceId ?? VOICES.kokoro!.fallback) === "en" && (
                <Checkbox
                  className="mt-2"
                  label="Lively delivery"
                  description="A wider melody and a steady pace. Untick it for a calmer, flatter reading."
                  checked={providers.delivery !== "natural"}
                  onChange={(e) => setProviders((p) => ({ ...p, delivery: e.target.checked ? "lively" : "natural" }))}
                />
              )}
            </Field>
          )}
        </Section>

        <Section
          step={4}
          title="While it is being made"
          description="Stay involved, or let it finish by itself."
        >
          <Checkbox
            label="Check with me along the way"
            description={
              story
                ? `Shows you the script, ${world ? "anyone or anywhere new" : "the characters and places"}, a picture of every shot and then the whole story as a rough version, before the long drawing starts.`
                : drawn
                  ? "Shows you the script, a picture of every shot and then the whole film as a rough version, before the long drawing starts."
                  : "Shows you the script, the storyboard, two sample scenes and then all of them before moving on, and asks when a choice would change the video."
            }
            checked={interactive}
            onChange={(e) => setInteractive(e.target.checked)}
          />
          <Field
            label="When to start"
            hint={
              startAfter && interactive ? (
                <span className="text-warn">
                  It will stop after the script and wait for you. To have it finished when you come back,{" "}
                  <button type="button" className="underline underline-offset-2 hover:text-fg" onClick={() => setInteractive(false)}>
                    let it decide by itself
                  </button>
                  .
                </span>
              ) : (
                "Later is useful when your Claude limit is low, or to leave the computer working overnight."
              )
            }
          >
            <div className="flex flex-wrap gap-2">
              <Select value={when} onValueChange={setWhen}>
                <SelectTrigger className="w-72 max-w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="now">Now</SelectItem>
                  {starts.map((c) => <SelectItem key={c.at} value={c.at}>{c.label}</SelectItem>)}
                  <SelectItem value="pick">Choose a time…</SelectItem>
                </SelectContent>
              </Select>
              {when === "pick" && (
                <Input
                  type="datetime-local"
                  className="w-56"
                  aria-label="Start time"
                  value={pickedTime}
                  onChange={(e) => setPickedTime(e.target.value)}
                />
              )}
            </div>
          </Field>
          <Field
            label="Stop if it costs more than"
            htmlFor="maxUsd"
            error={limitBad ? `Choose between $1 and $${maxBudgetUsd}.` : null}
            hint={
              maxUsd.trim() && likely && Number(maxUsd) < likely.high ? (
                <span className="text-warn">
                  Similar videos often reach {money(likely.high)}, so this one may stop before it is done. What it has made is kept, and you can continue it.
                </span>
              ) : (
                "Optional. What it has made is kept, and you can continue it."
              )
            }
          >
            <div className="flex items-center gap-2">
              <span className="text-muted">$</span>
              <Input
                id="maxUsd"
                type="number"
                min={1}
                max={maxBudgetUsd}
                step="0.5"
                inputMode="decimal"
                className="w-28"
                value={maxUsd}
                invalid={limitBad}
                placeholder={String(maxBudgetUsd)}
                onChange={(e) => setMaxUsd(e.target.value)}
              />
            </div>
          </Field>
        </Section>

        <Card>
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((m) => !m)}
            className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
          >
            <span>
              <span className="block text-sm font-semibold">More options</span>
              <span className="mt-0.5 block text-[12.5px] text-subtle">
                Where the voice, music, pictures and footage come from. All of it is free.
              </span>
            </span>
            <ChevronDown className={`size-4 shrink-0 text-subtle transition-transform ${more ? "rotate-180" : ""}`} />
          </button>
          {more && (
            <CardContent className="pt-0">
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
            </CardContent>
          )}
        </Card>
      </div>

      <div className="lg:sticky lg:top-20 lg:self-start">
        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 pt-0 text-[13px]">
            <SummaryRow label="Type">{kind.label}</SummaryRow>
            {story && <SummaryRow label="World">{world?.name ?? "A new one"}</SummaryRow>}
            {character && <SummaryRow label="Character">{words(character.name)}</SummaryRow>}
            <SummaryRow label="Shape">{SHAPE_LABEL[aspect as keyof typeof ASPECTS]}</SummaryRow>
            <SummaryRow label="Length">{seconds === "auto" ? "Fits the content" : formatLength(seconds)}</SummaryRow>
            {drawn && (
              <SummaryRow label="Drawing">
                {seconds === "auto" ? `About ${story ? 2 : 10} hours a minute` : `About ${duration(Math.max(1, Math.round((seconds * (story ? 130 : 600)) / 300) * 5) * 60_000)}, on this computer`}
              </SummaryRow>
            )}
            <SummaryRow label="Sound">
              {[narration && (story ? "Voices" : "Voiceover"), music && "Music", captions && "Captions"].filter(Boolean).join(", ") || "Silent"}
            </SummaryRow>
            {narration && providers.voice !== "none" && (
              <SummaryRow label="Voice">
                {voiceLabel(providers.voiceId ?? VOICES[providers.voice]?.fallback ?? "")}
              </SummaryRow>
            )}
            {(clips.items.length > 0 || ((demo || threeD) && !drawn)) && (
              <SummaryRow label="Using">
                {[
                  clips.items.length > 0 && `${clips.items.length} file${clips.items.length === 1 ? "" : "s"} of yours`,
                  demo && !drawn && "a recorded demo",
                  threeD && !drawn && "3D shots",
                ]
                  .filter(Boolean)
                  .join(", ")}
              </SummaryRow>
            )}

            <div className="rounded-control border border-line bg-inset px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-fg">
                <CircleDollarSign className="size-3.5 text-warn" />
                {likely ? (
                  <span className="tabular">
                    Usually {money(likely.low)}–{money(likely.high)}, about {duration(Math.round(likely.ms / 60_000) * 60_000)}
                  </span>
                ) : (
                  "Uses your Claude account"
                )}
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                {likely
                  ? `From your last ${likely.runs} videos near this length${interactive ? ", with the time you took to answer" : ""}.`
                  : "There are too few videos of this length yet to say what it costs."}{" "}
                It stops at {money(cap)}.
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
              {busy ? "Starting…" : startAfter ? "Schedule the video" : "Make the video"}
            </Button>
            <p className="text-center text-[12px] text-subtle">
              {missing ?? (startAfter ? `Starts ${whenText(startAfter)}. Leave this computer on.` : "You can close the page while it works.")}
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
      <span className="shrink-0 text-subtle">{label}</span>
      <span className="truncate text-right text-fg">{children}</span>
    </div>
  );
}
