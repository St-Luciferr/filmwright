import { randomUUID } from "node:crypto";
import path from "node:path";
import { PROJECTS_DIR, ROOT, config } from "./config";
import { blenderInstalled } from "./blender";
import { projectSlug } from "./slug";
import { NO_BLENDER, isStory } from "./story3d";
import {
  claim,
  emptyStages,
  jobsInProject,
  queueClaimKey,
  releaseClaim,
  saveJob,
} from "./store";
import {
  DEMO_SIZES,
  type Demo,
  ASPECTS,
  MAX_PROMPT,
  MEDIA_KINDS,
  PROVIDERS,
  WORKFLOWS,
  findProvider,
  formatLength,
  knownVoice,
  resolveProviders,
  type Aspect,
  type Job,
  type MediaProviders,
  type RevisionNote,
  type VideoSpec,
  type Workflow,
} from "./types";

export class SpecError extends Error {}

/**
 * The next version number for a project.
 *
 * Derived from every run recorded against the directory rather than from the
 * parent's own number: two re-renders queued from the same page would otherwise
 * both be "v2", collide in `renders/history/`, and leave the project with two
 * current mp4s.
 */
async function nextVersion(projectDir: string): Promise<number> {
  const siblings = await jobsInProject(projectDir);
  return siblings.reduce((max, job) => Math.max(max, job.version ?? 1), 0) + 1;
}

const asString = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

const asBool = (v: unknown, fallback: boolean): boolean =>
  typeof v === "boolean" ? v : fallback;

function parseDemo(raw: unknown): Demo | undefined {
  if (raw === undefined || raw === null) return undefined;
  const d = raw as Record<string, unknown>;
  const url = asString(d.url);
  const show = asString(d.show);
  if (!url || !URL.canParse(url) || !/^https?:\/\//i.test(url)) {
    throw new SpecError("The demo needs the address to record, starting with http:// or https://");
  }
  if (!show) throw new SpecError("Say what the demo should do on screen.");
  if (show.length > 2000) throw new SpecError("The demo description is too long (max 2000 characters).");
  const size = (asString(d.size) ?? "phone") as Demo["size"];
  if (!DEMO_SIZES.includes(size)) throw new SpecError(`Unknown demo size "${size}".`);
  return { url, show, size };
}

/** Validate an untrusted request body into a VideoSpec. */
export function parseSpec(body: unknown): VideoSpec {
  const b = (body ?? {}) as Record<string, unknown>;

  const prompt = asString(b.prompt);
  if (!prompt) throw new SpecError("A prompt is required.");
  if (prompt.length > MAX_PROMPT) {
    throw new SpecError(`Prompt is too long (max ${MAX_PROMPT} characters). Attach it as a file instead.`);
  }

  const workflow = (asString(b.workflow) ?? "product-launch-video") as Workflow;
  if (!WORKFLOWS.includes(workflow)) {
    throw new SpecError(`Unknown workflow "${workflow}".`);
  }

  const aspect = (asString(b.aspect) ?? "9:16") as Aspect;
  if (!(aspect in ASPECTS)) throw new SpecError(`Unknown aspect "${aspect}".`);

  const auto = b.seconds === "auto";
  const seconds = auto ? 0 : Number(b.seconds ?? 25);
  if (!auto && (!Number.isFinite(seconds) || seconds < 5 || seconds > config.maxSeconds)) {
    throw new SpecError(`Length must be between 5 and ${config.maxSeconds} seconds, or "auto".`);
  }

  const sourceUrl = asString(b.sourceUrl);
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) {
    throw new SpecError("The brand website must start with http:// or https://");
  }

  // An unknown provider is a typo or a stale client, not something to paper
  // over: silently falling back would produce a video sourced from somewhere
  // the user did not choose.
  const raw = (b.providers ?? {}) as Record<string, unknown>;
  for (const kind of MEDIA_KINDS) {
    const id = asString(raw[kind]);
    if (id && !findProvider(kind, id)) {
      throw new SpecError(
        `Unknown ${kind} provider "${id}". Available: ` +
          `${PROVIDERS[kind].map((p) => p.id).join(", ")}.`,
      );
    }
  }
  const voiceId = asString(raw.voiceId);
  if (voiceId && !knownVoice(voiceId)) {
    throw new SpecError(`Unknown voice "${voiceId}".`);
  }
  const providers: MediaProviders = resolveProviders({
    voice: asString(raw.voice),
    music: asString(raw.music),
    image: asString(raw.image),
    video: asString(raw.video),
    voiceId,
    delivery: raw.delivery === "natural" ? "natural" : undefined,
  });

  const demo = parseDemo(b.demo);

  const maxUsd = b.maxUsd === undefined || b.maxUsd === null || b.maxUsd === "" ? undefined : Number(b.maxUsd);
  if (maxUsd !== undefined && !(maxUsd >= 1 && maxUsd <= config.maxBudgetUsd)) {
    throw new SpecError(`The spending limit must be between $1 and $${config.maxBudgetUsd}.`);
  }

  return {
    prompt,
    workflow,
    aspect,
    seconds: auto ? "auto" : Math.round(seconds),
    destination: asString(b.destination) ?? "web",
    language: asString(b.language) ?? "en",
    narration: asBool(b.narration, true),
    captions: asBool(b.captions, true),
    music: asBool(b.music, true),
    audience: asString(b.audience),
    sourceUrl,
    ...(demo ? { demo } : {}),
    ...(b.threeD === true ? { threeD: true } : {}),
    ...(b.keepLoudness === true ? { keepLoudness: true } : {}),
    interactive: asBool(b.interactive, config.interactiveByDefault),
    ...(maxUsd !== undefined ? { maxUsd } : {}),
    providers,
  };
}

/** The settings a run can be given again with different values. */
export type SpecChanges = Partial<
  Pick<
    VideoSpec,
    | "seconds"
    | "aspect"
    | "destination"
    | "language"
    | "narration"
    | "captions"
    | "music"
    | "audience"
    | "interactive"
    | "providers"
  >
>;

const EDITABLE = [
  "seconds",
  "aspect",
  "destination",
  "language",
  "narration",
  "captions",
  "music",
  "audience",
  "interactive",
  "providers",
] as const;

const LABEL: Record<(typeof EDITABLE)[number], string> = {
  seconds: "length",
  aspect: "aspect",
  destination: "destination",
  language: "language",
  narration: "narration",
  captions: "captions",
  music: "music",
  audience: "audience",
  interactive: "ask before deciding",
  providers: "media sources",
};

const show = (key: (typeof EDITABLE)[number], v: unknown): string =>
  v === undefined || v === ""
    ? "unset"
    : key === "seconds"
      ? formatLength(v as VideoSpec["seconds"])
      : typeof v === "boolean"
        ? v
          ? "on"
          : "off"
        : typeof v === "object"
          ? Object.entries(v as Record<string, unknown>)
              .map(([k, x]) => `${k} ${x}`)
              .join(", ")
          : String(v);

/**
 * A run's settings with some of them changed, validated as a new request would
 * be, and the changes as readable lines.
 *
 * A setting chosen at the start used to be fixed for every later attempt: a
 * length typed as 9 where 30 was meant failed the duration check on every
 * continue, with no way to say otherwise. The prompt and workflow stay — a
 * different brief is a new video, not another attempt at this one.
 */
export function changeSpec(
  spec: VideoSpec,
  raw: unknown,
  opts: { keepsFrames: boolean },
): { spec: VideoSpec; changed: string[] } {
  if (raw === undefined || raw === null) return { spec, changed: [] };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new SpecError("Settings must be an object.");
  }
  const changes = raw as Record<string, unknown>;
  const unknown = Object.keys(changes).filter(
    (k) => !(EDITABLE as readonly string[]).includes(k),
  );
  if (unknown.length) {
    throw new SpecError(
      `These cannot be changed on another attempt: ${unknown.join(", ")}. ` +
        "Start a new video for a different prompt or workflow.",
    );
  }
  const merged = {
    ...spec,
    ...changes,
    providers: { ...(spec.providers ?? {}), ...((changes.providers as object) ?? {}) },
  };
  const next = parseSpec(merged);
  // parseSpec fills defaults for what the old record never had; only what the
  // person actually sent counts as changed.
  const out: VideoSpec = { ...spec };
  const changed: string[] = [];
  for (const key of EDITABLE) {
    if (!(key in changes)) continue;
    const before = spec[key];
    const after = next[key];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    (out as Record<string, unknown>)[key] = after;
    changed.push(`${LABEL[key]} ${show(key, before)} → ${show(key, after)}`);
  }
  if (opts.keepsFrames && out.aspect !== spec.aspect) {
    throw new SpecError(
      `The frames on disk are built for ${spec.aspect}. Start over to make it ${out.aspect}.`,
    );
  }
  return { spec: out, changed };
}

/** When a video may start, from what a form sent. Now, or up to two weeks ahead. */
export function parseStart(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const at = typeof raw === "string" ? Date.parse(raw) : NaN;
  if (!Number.isFinite(at)) throw new SpecError("That is not a time to start at.");
  if (at > Date.now() + 14 * 86_400_000) throw new SpecError("Choose a time in the next two weeks.");
  return at > Date.now() ? new Date(at).toISOString() : undefined;
}

export async function createJob(spec: VideoSpec, startAfter?: string): Promise<Job> {
  if (isStory(spec) && !blenderInstalled()) throw new SpecError(NO_BLENDER);
  const slug = projectSlug(spec.prompt);
  const job: Job = {
    id: randomUUID(),
    slug,
    status: "queued",
    spec: { ...spec, phoneSafe: true },
    createdAt: new Date().toISOString(),
    ...(startAfter ? { startAfter } : {}),
    projectDir: path.relative(ROOT, path.join(PROJECTS_DIR, slug)),
    stages: emptyStages(),
    interactive: spec.interactive,
    version: 1,
  };
  return saveJob(job);
}

/**
 * Queue a re-render of a project, with no authoring session.
 *
 * Captions, and anything else edited directly on disk, are burned into the mp4
 * at render time — so the change is invisible until the project is rendered
 * again. This is that render: same project directory, no model, no spend, and a
 * new version so the previous cut keeps playing on its own page.
 */
export async function createRenderJob(
  parent: Job,
  reason: string,
  rerecord = false,
  /** Changes the project first. Only runs once nothing else can be using it. */
  prepare?: () => Promise<void>,
  /** The settings to render with, when they differ from the parent's. */
  spec: VideoSpec = parent.spec,
  /** What else the run does before it renders. */
  first: Pick<Job, "revoice"> = {},
): Promise<Job> {
  if (!parent.projectDir) {
    throw new SpecError("That job has no project directory to render.");
  }
  // Claimed per project, not per job: the invariant is one queued run in a
  // directory, and two *different* jobs in the same project are exactly how
  // two runs used to slip through.
  const key = queueClaimKey(parent.projectDir);
  if (!(await claim(key))) {
    throw new SpecError("A run in this project is already being queued.");
  }
  try {
    await refuseIfLive(parent.projectDir);
    await prepare?.();
    return await queueRender(parent, reason, rerecord, spec, first);
  } finally {
    await releaseClaim(key);
  }
}

/** Runs that already own the project directory. */
const LIVE = new Set<Job["status"]>(["queued", "running", "awaiting-input"]);

/**
 * Refuse to queue a second run against a directory that already has one.
 *
 * Checked inside the claim, so the read cannot be overtaken by another writer
 * between here and `saveJob`.
 */
async function refuseIfLive(projectDir: string): Promise<void> {
  const live = (await jobsInProject(projectDir)).find((j) => LIVE.has(j.status));
  if (live) {
    throw new SpecError(
      `A run in this project is ${live.status}. Wait for it to finish first.`,
    );
  }
}

async function queueRender(parent: Job, reason: string, rerecord: boolean, spec: VideoSpec, first: Pick<Job, "revoice">): Promise<Job> {
  const job: Job = {
    id: randomUUID(),
    slug: parent.slug,
    title: parent.title,
    status: "queued",
    spec,
    createdAt: new Date().toISOString(),
    projectDir: parent.projectDir,
    stages: emptyStages(),
    kind: "render",
    renderReason: reason,
    ...(rerecord ? { rerecord } : {}),
    ...first,
    resume: true,
    resumeOf: parent.id,
    revisionOf: parent.id,
    version: await nextVersion(parent.projectDir),
    // Not interactive by construction: there is no session to ask anything.
    interactive: false,
    answered: parent.answered,
  };
  return saveJob(job);
}

/**
 * Queue a revision of a finished job.
 *
 * The revision reuses the original project directory — that is the point: it
 * edits the composition that produced the video rather than building a new one
 * from the prompt.
 */
export async function createRevision(
  parent: Job,
  notes: RevisionNote[],
  changes?: unknown,
): Promise<Job> {
  const { spec, changed } = changeSpec(parent.spec, changes, { keepsFrames: true });
  if (!notes.length && !changed.length) throw new SpecError("Add at least one change first.");
  if (!parent.videoPath) {
    throw new SpecError("That job has no render to revise.");
  }

  // Same claim as a render or a retry: two tabs on one finished job would
  // otherwise both read the version number before either wrote, and queue two
  // paid runs against one directory.
  const key = queueClaimKey(parent.projectDir);
  if (!(await claim(key))) {
    throw new SpecError("A run in this project is already being queued.");
  }
  try {
    await refuseIfLive(parent.projectDir);
    return await queueRevision(parent, notes, spec, changed);
  } finally {
    await releaseClaim(key);
  }
}

async function queueRevision(
  parent: Job,
  notes: RevisionNote[],
  spec: VideoSpec,
  changed: string[],
): Promise<Job> {
  const job: Job = {
    id: randomUUID(),
    slug: parent.slug,
    title: parent.title,
    status: "queued",
    spec,
    createdAt: new Date().toISOString(),
    projectDir: parent.projectDir,
    stages: emptyStages(),
    interactive: spec.interactive !== parent.spec.interactive ? spec.interactive : parent.interactive,
    resume: true,
    resumeOf: parent.id,
    revisionOf: parent.id,
    version: await nextVersion(parent.projectDir),
    // A settings change is a change request like any other: the agent reworks
    // the cut to it, and the history shows it next to the notes.
    appliedNotes: changed.length
      ? [
          ...notes,
          {
            id: randomUUID(),
            createdAt: new Date().toISOString(),
            text: `Change the settings: ${changed.join("; ")}.`,
          },
        ]
      : notes,
    settingsChanged: changed.length ? changed : undefined,
    // Decisions already settled carry forward so a revision is not re-asked them.
    answered: parent.answered,
  };
  return saveJob(job);
}
