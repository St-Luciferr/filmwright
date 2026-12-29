"use client";

import {
  SHAPE_LABEL,
  WORKFLOW_INFO,
  canGoAuto,
  formatLength,
  isStory,
  titleOf,
  voiceLabel,
  type Job,
  type JobEvent,
} from "@filmwright/engine/types";
import {
  ArrowLeft,
  Check,
  Circle,
  Download,
  FastForward,
  Link2,
  Loader2,
  Languages,
  Mic,
  Stamp,
  MoreHorizontal,
  PauseCircle,
  Square,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArtifactView } from "@/components/app/artifact-view";
import { RunStopped } from "@/components/app/retry";
import { Ago } from "@/components/app/ago";
import { StatusBadge, stageLabel, activeStage, pausedFor, queuedText, scheduled, stageDetail, stageProgress } from "@/components/app/status";
import { Badge } from "@/components/ui/badge";
import { useSection } from "@/components/app/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/feedback";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { api, postJson } from "@/lib/api";
import { duration, jobDuration, money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { NextUp } from "@/app/worlds/next-up";
import { Activity } from "./activity";
import { Captions } from "./captions";
import { AutoSwitch } from "./auto-switch";
import { Decision } from "./decision";
import { HandEdit } from "./hand-edit";
import { Publish } from "./publish";
import { Review, Versions } from "./review";
import { CornerLogo } from "./corner-logo";
import { SoundPanel } from "./sound";
import { Storyboard } from "./storyboard";
import { Translate } from "./translate";
import { ChangeVoice } from "./voice-change";
import { VideoTitle } from "./title";

const LIVE = new Set(["running", "queued"]);

/** The documents a run generates, in the order it writes them. */
const DOCUMENTS = { "SCRIPT.md": "Script", "STORYBOARD.md": "Storyboard", "BRIEF.md": "Brief" } as const;

export function JobLive({
  initial,
  versions,
  captionCount,
  usualMs,
}: {
  initial: Job;
  versions: Job[];
  /** Cues found in the project directory, so the tab only appears when there are some. */
  captionCount: number;
  /** How long videos of this length usually take, when enough have been made to say. */
  usualMs: number | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [job, setJob] = useState(initial);

  // A server re-render (navigation, router.refresh) delivers a fresh record;
  // without this the state seeded at mount would silently win.
  useEffect(() => {
    setJob(initial);
  }, [initial]);

  const [events, setEvents] = useState<JobEvent[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [logoOpen, setLogoOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const isLive = LIVE.has(job.status);
  const parked = job.status === "awaiting-input";
  const stopped = job.status === "failed" || job.status === "cancelled";
  // Queued, running and parked runs all still belong to the worker; deleting
  // one out from under it is what `deleteJob` refuses.
  const held = isLive || parked;

  useEffect(() => {
    // Poll while live or parked: a parked job becomes live again the moment the
    // answer re-queues it, and the page should follow that without a reload.
    if (!isLive && !parked) {
      api<{ job?: Job; events?: JobEvent[] }>(
        `/api/jobs/${initial.id}/events?once=1`,
      )
        .then((d) => {
          setEvents(d.events ?? []);
          if (d.job) setJob(d.job);
        })
        .catch(() => {})
        .finally(() => setLoaded(true));
      return;
    }

    const source = new EventSource(`/api/jobs/${initial.id}/events`);
    // A new stream starts from the beginning, so its first batch replaces what
    // an earlier one collected. A dropped connection resumes where it left off
    // (the browser sends the last id back), and only appends.
    let first = true;
    source.onmessage = (message) => {
      const payload = JSON.parse(message.data) as { job?: Job; events?: JobEvent[] };
      if (payload.job) setJob(payload.job);
      const batch = payload.events ?? [];
      if (first) setEvents(batch);
      else if (batch.length) setEvents((prev) => [...prev, ...batch]);
      first = false;
      setLoaded(true);
    };
    // `onerror` is left alone: the browser reconnects by itself. Closing here
    // froze the page on any blip, such as the dev server restarting.
    return () => source.close();
  }, [initial.id, isLive, parked]);

  // A run waiting on a decision says so in the tab, where it can be seen from
  // another one. Set again on every update, because Next writes the page's own
  // title after this has mounted.
  const paused = pausedFor(job);
  const waiting = Boolean(job.pending) && held;
  useEffect(() => {
    document.title = waiting ? `● Needs you — ${titleOf(job)}` : `${titleOf(job)} · filmwright`;
  }, [waiting, job]);

  /** For when the site has changed: same steps, same cut, new footage. */
  async function rerecord() {
    try {
      const next = await postJson<{ id: string }>(
        `/api/jobs/${job.id}/render`,
        { reason: "demo recorded again", rerecord: true },
        "Could not record the demo again.",
      );
      router.push(`/jobs/${next.id}`);
    } catch (err) {
      toast.push("error", "Could not record the demo again", err instanceof Error ? err.message : String(err));
    }
  }

  /** For a scheduled video that should not wait after all. */
  async function startNow() {
    try {
      setJob(
        await api<Job>(`/api/jobs/${job.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ startAfter: null }),
          fallback: "Could not start it.",
        }),
      );
    } catch (err) {
      toast.push("error", "Could not start it", err instanceof Error ? err.message : String(err));
    }
  }

  async function cancel() {
    setCancelling(true);
    try {
      await postJson(
        `/api/jobs/${job.id}/cancel`,
        undefined,
        "The studio would not stop it.",
      );
      toast.push("info", "Stopping", "It stops after its current step. What it has made so far is kept.");
    } catch (err) {
      toast.push("error", "Could not stop it", err instanceof Error ? err.message : String(err));
    } finally {
      setCancelling(false);
    }
  }

  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewing, setViewing] = useState<keyof typeof DOCUMENTS | null>(null);

  async function remove() {
    setDeleting(true);
    try {
      await api(`/api/jobs/${job.id}`, {
        method: "DELETE",
        fallback: "Could not delete this run.",
      });
      toast.push("success", job.kind === "world" ? "Deleted" : "Version deleted", "Its files were left on disk.");
      setConfirmDelete(false);
      router.push(job.kind === "world" ? "/worlds" : "/library");
      router.refresh();
    } catch (err) {
      toast.push(
        "error",
        "Could not delete",
        err instanceof Error ? err.message : String(err),
      );
      setDeleting(false);
    }
  }

  /** It made characters and places, so nothing about a video applies. */
  const building = job.kind === "world";
  useSection(building ? "Story world" : null);
  /** It makes pictures of characters, not a place for stories. */
  const characters = Boolean(job.pack || job.spec.characterOnly);
  const home = building ? "/worlds" : "/library";
  const finished = job.status === "succeeded" || job.status === "imported";
  const framesDone = job.stages.some((s) => s.stage === "frames" && s.status === "done");
  // A settled run that authored a composition can be edited by hand. Re-renders
  // and adopted projects are edited from elsewhere (the route says where).
  // Back from the editor page: land on the tab that says what happened.
  const edited = useSearchParams().get("edited");
  const editable =
    framesDone && job.kind !== "render" && ["succeeded", "failed", "cancelled"].includes(job.status);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button asChild variant="ghost" size="icon" aria-label={building ? "Back to story worlds" : "Back to library"}>
          <Link href={home}>
            <ArrowLeft />
          </Link>
        </Button>
        <VideoTitle job={job} onJob={setJob} />
        <StatusBadge status={job.status} />
        {(job.version ?? 1) > 1 && <Badge>version {job.version}</Badge>}

        <div className="ml-auto flex items-center gap-2">
          {canGoAuto(job) && (
            <Button variant="secondary" size="sm" onClick={() => setAutoOpen(true)}>
              <FastForward />
              Switch to automatic
            </Button>
          )}
          {held && (
            <Button variant="danger" size="sm" loading={cancelling} onClick={cancel}>
              {!cancelling && <Square />}
              {parked ? "Give up on it" : "Stop"}
            </Button>
          )}
          {job.videoPath && (
            <Button asChild variant="secondary" size="sm">
              <a href={`/api/jobs/${job.id}/video?download=1`}>
                <Download />
                Download
              </a>
            </Button>
          )}
          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More actions">
                <MoreHorizontal />
              </Button>
            </MenuTrigger>
            <MenuContent>
              {!building && Object.entries(DOCUMENTS).map(([file, label]) => (
                <MenuItem
                  key={file}
                  onSelect={(e) => {
                    e.preventDefault();
                    setViewing(file as keyof typeof DOCUMENTS);
                  }}
                >
                  Read the {label.toLowerCase()}
                </MenuItem>
              ))}
              {!building && <MenuSeparator />}
              {framesDone && (
                <MenuItem onSelect={() => router.push(`/new?from=${job.id}&follow=1`)}>
                  <Link2 />
                  {isStory(job.spec) ? "Make the next episode…" : "Make a follow-up…"}
                </MenuItem>
              )}
              {finished && job.videoPath && framesDone && (
                <MenuItem onSelect={() => setTranslating(true)}>
                  <Languages />
                  Make it in another language…
                </MenuItem>
              )}
              {finished && job.videoPath && job.status !== "imported" && (
                <MenuItem onSelect={() => setLogoOpen(true)}>
                  <Stamp />
                  Logo in the corner…
                </MenuItem>
              )}
              {finished && job.videoPath && job.status !== "imported" && job.spec.narration && (
                <MenuItem onSelect={() => setVoiceOpen(true)}>
                  <Mic />
                  Change the voice…
                </MenuItem>
              )}
              {finished && job.spec.demo && (
                <MenuItem onSelect={() => void rerecord()}>Record the demo again…</MenuItem>
              )}
              {!building && (
                <>
                  <MenuItem onSelect={() => router.push(`/new?from=${job.id}`)}>
                    New video, same settings…
                  </MenuItem>
                  <MenuItem onSelect={() => router.push(`/kits?from=${job.id}`)}>
                    Save as a brand kit…
                  </MenuItem>
                  <MenuSeparator />
                </>
              )}
              <MenuItem
                onSelect={() => {
                  void navigator.clipboard?.writeText(job.projectDir);
                  toast.push("success", "Copied", job.projectDir);
                }}
              >
                Copy its folder
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                danger
                disabled={held}
                onSelect={(e) => {
                  e.preventDefault();
                  setConfirmDelete(true);
                }}
              >
                <Trash2 />
                {held ? "Stop it before deleting" : building ? "Delete this run…" : "Delete this version…"}
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>

      <AutoSwitch job={job} open={autoOpen} onOpenChange={setAutoOpen} onJob={setJob} />

      <CornerLogo job={job} open={logoOpen} onOpenChange={setLogoOpen} />

      <ChangeVoice job={job} open={voiceOpen} onOpenChange={setVoiceOpen} />

      <Translate job={job} open={translating} onOpenChange={setTranslating} />

      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent
          title={viewing ? DOCUMENTS[viewing] : ""}
          description={titleOf(job)}
          className="max-w-3xl"
        >
          <div className="max-h-[70vh] overflow-auto px-5 py-4">
            {viewing && <ArtifactView jobId={job.id} file={viewing} />}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogTrigger asChild>
          <span className="hidden" />
        </DialogTrigger>
        <DialogContent
          title={building ? `Delete this run of ${titleOf(job)}?` : `Delete version ${job.version ?? 1} of ${titleOf(job)}?`}
          description={building ? "Removes the record of how it was designed. A world that was saved stays in Story worlds." : "Removes this version from the library, with its story."}
        >
          <div className="space-y-3 p-5">
            <p className="text-[13px] leading-relaxed text-muted">
              {building ? "Its" : "The video’s"} files stay in{" "}
              <code className="rounded bg-overlay px-1.5 py-0.5 font-mono text-[11px]">
                {job.projectDir}
              </code>
{building ? "." : ", so other versions keep working. To remove the files as well, delete the whole video from the library."}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
              <Button variant="danger" loading={deleting} onClick={remove}>
                {building ? "Delete run" : "Delete version"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {isLive && (
        <div className="space-y-2">
          <Progress value={stageProgress(job)} tone="info" />
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12.5px] text-subtle">
            <span className="text-muted" suppressHydrationWarning>
              {paused ? "" : job.status === "queued" ? queuedText(job) : (activeStage(job) ?? "Starting")}
            </span>
            {scheduled(job) && (
              <Button size="sm" variant="secondary" onClick={() => void startNow()}>Start it now</Button>
            )}
            {job.startedAt && (
              <span className="tabular" suppressHydrationWarning>
                {duration(Math.floor((jobDuration(job) ?? 0) / 60_000) * 60_000 || undefined).replace("—", "under a minute")} so far
                {usualMs !== null && job.kind !== "render" && (job.version ?? 1) === 1
                  ? ` · usually about ${duration(Math.round(usualMs / 60_000) * 60_000)}`
                  : ""}
              </span>
            )}
          </div>
        </div>
      )}

      {paused && (
        <div className="flex items-start gap-3 rounded-card border border-warn/30 bg-warn-dim/25 px-4 py-3 text-[13px]">
          <PauseCircle className="mt-0.5 size-4 shrink-0 text-warn" />
          <div>
            <p className="font-medium text-fg" suppressHydrationWarning>{paused}</p>
            <p className="mt-0.5 leading-relaxed text-muted">
              {job.waiting?.for === "limit"
                ? "It carries on by itself once the limit resets, so there is nothing to do. Keep this computer and filmwright running."
                : "It carries on by itself when the connection is back. Nothing is lost."}
            </p>
          </div>
        </div>
      )}

      {/* Only while something can still act on the answer. A settled run keeps
          its question in the record, and rendering it would offer a form whose
          submit does nothing. */}
      {job.pending && (isLive || parked) && (
        <Decision jobId={job.id} interaction={job.pending} parked={parked} building={building} characterOnly={job.spec.characterOnly} add={job.spec.add} />
      )}

      {stopped && <RunStopped job={job} />}

      {building && job.savedWorld && (
        <div className="flex flex-wrap items-center gap-3 rounded-card border border-accent/30 bg-accent-dim/30 px-4 py-3">
          <p className="min-w-0 flex-1 text-[13px] text-fg">{characters ? (job.status === "succeeded" ? `The expressions are ready${job.pack ? "" : `, and ${job.savedWorld.name} is saved`}. Use them in any video.` : `${job.savedWorld.name} is saved.`) : job.spec.add ? `The ${job.spec.add} is saved in ${job.savedWorld.name}.` : `${job.savedWorld.name} is saved. New stories can be set there.`}</p>
          <Button asChild size="sm" variant="secondary"><Link href="/worlds">See it in Story worlds</Link></Button>
          <Button asChild size="sm" variant="primary"><Link href={characters ? `/new?character=${job.savedWorld.id}${job.pack ? `/${job.pack.name}` : ""}` : `/new?world=${job.savedWorld.id}`}>{characters ? "Use in a video" : "New story here"}</Link></Button>
          {!characters && job.status === "succeeded" && <NextUp worldId={job.savedWorld.id} />}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <Tabs defaultValue={edited && editable ? "edit" : finished && job.videoPath ? "preview" : "activity"}>
            <TabsList className="mb-3">
              {job.videoPath && <TabsTrigger value="preview">Preview</TabsTrigger>}
              <TabsTrigger value="activity">
                Story
                {isLive && !paused && <Loader2 className="animate-spin" />}
              </TabsTrigger>
              {framesDone && <TabsTrigger value="frames">Scenes</TabsTrigger>}
              {captionCount > 0 && (
                <TabsTrigger value="captions">Captions</TabsTrigger>
              )}
              {editable && <TabsTrigger value="edit">Edit</TabsTrigger>}
              {finished && job.videoPath && job.status !== "imported" && <TabsTrigger value="sound">Music</TabsTrigger>}
              {finished && job.videoPath && <TabsTrigger value="publish">Publish</TabsTrigger>}
            </TabsList>

            {job.videoPath && (
              <TabsContent value="preview">
                {finished ? (
                  <Review job={job} onJob={setJob} />
                ) : (
                  <video
                    className="w-full rounded-card border border-line bg-black"
                    src={`/api/jobs/${job.id}/video`}
                    controls
                    playsInline
                  />
                )}
              </TabsContent>
            )}

            {finished && job.videoPath && job.status !== "imported" && (
              <TabsContent value="sound">
                <SoundPanel job={job} />
              </TabsContent>
            )}

            {finished && job.videoPath && (
              <TabsContent value="publish">
                <Publish job={job} hasCaptions={captionCount > 0} onJob={setJob} />
              </TabsContent>
            )}

            {framesDone && (
              <TabsContent value="frames">
                <Card>
                  <CardContent className="pt-5">
                    <Storyboard jobId={job.id} manifest={null} allowCapture />
                  </CardContent>
                </Card>
              </TabsContent>
            )}

            {captionCount > 0 && (
              <TabsContent value="captions">
                <Card>
                  <CardContent className="pt-5">
                    <Captions job={job} />
                  </CardContent>
                </Card>
              </TabsContent>
            )}

            {editable && (
              <TabsContent value="edit">
                <HandEdit job={job} atGate={false} />
              </TabsContent>
            )}

            <TabsContent value="activity">
              <Card>
                <CardContent className="pt-5">
                  <div className="h-[min(70vh,640px)]">
                    <Activity
                      job={job}
                      versions={versions}
                      events={events}
                      loaded={loaded}
                      live={isLive && !paused}
                      canSteer={job.status === "running"}
                    />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Progress</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <ol className="space-y-0.5">
                {job.stages.map((s) => {
                  const active = s.status === "active" && isLive;
                  return (
                    <li
                      key={s.stage}
                      className={cn(
                        "flex items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-[13px]",
                        active && "bg-overlay",
                      )}
                    >
                      <span className="flex size-4 shrink-0 items-center justify-center">
                        {s.status === "done" ? (
                          <Check className="size-3.5 text-accent" />
                        ) : active ? (
                          <Loader2 className={cn("size-3.5 text-info", !paused && "animate-spin")} />
                        ) : (
                          <Circle className="size-2 text-subtle" />
                        )}
                      </span>
                      <span className={s.status === "pending" ? "text-subtle" : "text-fg"}>
                        {stageLabel(job, s.stage)[active ? 1 : 0]}
                      </span>
                      {stageDetail(s.detail) && (
                        <span className="tabular ml-auto shrink-0 text-[12px] text-subtle">{stageDetail(s.detail)}</span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <Spec label="Type">{characters ? "Expressions" : building ? "Story world" : (WORKFLOW_INFO[job.spec.workflow]?.label ?? job.spec.workflow)}</Spec>
              {building ? (
                <Spec label="World">{job.savedWorld?.name ?? job.spec.world?.name}</Spec>
              ) : (
                <>
                  <Spec label="Length">{job.spec.seconds === "auto" ? "Fits the content" : formatLength(job.spec.seconds)}</Spec>
                  <Spec label="Shape">{SHAPE_LABEL[job.spec.aspect]}</Spec>
                  <Spec label="Sound">
                    {[job.spec.narration && "Voiceover", job.spec.music && "Music", job.spec.captions && "Captions"]
                      .filter(Boolean)
                      .join(", ") || "None"}
                  </Spec>
                </>
              )}
              {job.spec.narration && job.spec.providers?.voiceId && (
                <Spec label="Voice">{voiceLabel(job.spec.providers.voiceId)}</Spec>
              )}
              {job.spec.kit && <Spec label="Brand kit">{job.spec.kit.name}</Spec>}
              {job.spec.watermark && <Spec label="Logo">Bottom right corner</Spec>}
              {job.spec.follows && (
                <Spec label="Follows">
                  <Link href={`/jobs/${job.spec.follows.jobId}`} className="text-accent hover:underline">
                    {titleOf(job.spec.follows)}
                  </Link>
                </Spec>
              )}
              <Spec label="Cost">
                {(job.kind === "render" || job.pack) && !job.costUsd ? "Free" : money(job.costUsd)}
                {job.spec.maxUsd !== undefined && ` of ${money(job.spec.maxUsd)} limit`}
              </Spec>
              <Spec label="Time taken"><span suppressHydrationWarning>{duration(jobDuration(job))}</span></Spec>
              <Spec label="Started"><Ago iso={job.startedAt ?? job.createdAt} /></Spec>
              <details className="group mt-2">
                <summary className="cursor-pointer py-1 text-[12px] text-subtle hover:text-fg">Technical details</summary>
                <Spec label="Folder">{job.projectDir}</Spec>
                {!building && <Spec label="Posting to">{job.spec.destination}</Spec>}
                {!building && job.spec.providers && (
                  <>
                    <Spec label="Voice from">{job.spec.providers.voice}</Spec>
                    <Spec label="Music from">{job.spec.providers.music}</Spec>
                    <Spec label="Pictures from">{job.spec.providers.image}</Spec>
                    <Spec label="Footage from">{job.spec.providers.video}</Spec>
                  </>
                )}
                {job.numTurns !== undefined && <Spec label="AI turns">{job.numTurns}</Spec>}
              </details>
            </CardContent>
          </Card>

          <Versions versions={versions} current={job.id} />
        </aside>
      </div>
    </div>
  );
}

function Spec({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 last:border-0">
      <span className="shrink-0 text-[12.5px] text-subtle">{label}</span>
      <span className="tabular truncate text-right text-[12.5px] text-fg">
        {children}
      </span>
    </div>
  );
}
