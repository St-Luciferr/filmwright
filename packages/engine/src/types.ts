import type { MediaProviders } from "./providers";

export * from "./providers";

/**
 * The kinds of video a run can make.
 *
 * The first six are HyperFrames workflows. The rest are shapes of our own, built
 * from the same guides (`skills.ts` says which, and what each kind must do).
 */
export const WORKFLOWS = [
  "product-launch-video",
  "product-demo",
  "social-ad",
  "testimonial",
  "event-promo",
  "faceless-explainer",
  "tutorial",
  "quiz",
  "tips-list",
  "data-story",
  "footage-edit",
  "talking-head",
  "character-story",
  "story-3d",
  "anime-story",
  "film-3d",
  "motion-graphics",
  "music-to-video",
  "slideshow",
  "general-video",
] as const;
export type Workflow = (typeof WORKFLOWS)[number];

export const WORKFLOW_GROUPS = ["Promote", "Teach", "From your footage", "Design and story", "Anything else"] as const;

export type WorkflowInfo = {
  label: string;
  group: (typeof WORKFLOW_GROUPS)[number];
  /** When to pick it, for the person choosing. */
  about: string;
  /** Made from the person's own videos. */
  footage?: true;
};

export const WORKFLOW_INFO: Record<Workflow, WorkflowInfo> = {
  "product-launch-video": { label: "Product launch / promo", group: "Promote", about: "A product, feature or company. The right choice for most commercial sites." },
  "product-demo": { label: "Product demo", group: "Promote", about: "One real task done in your product, start to finish. Goes well with Record a demo." },
  "social-ad": { label: "Social ad", group: "Promote", about: "A short paid ad: a hook in the first second, one benefit, one call to action." },
  "event-promo": { label: "Event / announcement", group: "Promote", about: "A date, an offer, an opening or news. What, when, where and what to do." },
  "faceless-explainer": { label: "Explainer", group: "Teach", about: "Explains a topic from text, with no site to capture." },
  tutorial: { label: "Tutorial / how-to", group: "Teach", about: "Numbered steps the viewer can follow, ending on the finished result." },
  quiz: { label: "Quiz / question", group: "Teach", about: "Asks a question, gives time to think, then reveals and explains the answer." },
  "tips-list": { label: "Tips / top list", group: "Teach", about: "Three to seven short points, counted, with the best one last." },
  "data-story": { label: "Data story", group: "Teach", about: "Your numbers as charts that make one point. Put the figures in the prompt." },
  "footage-edit": { label: "Edit my footage", group: "From your footage", about: "Cuts the videos you attach into one: a highlight reel, a recap, a montage.", footage: true },
  "talking-head": { label: "Talking head", group: "From your footage", about: "A person speaking to camera, tightened, with captions and graphics added.", footage: true },
  testimonial: { label: "Testimonial", group: "From your footage", about: "A customer in their own words: the problem, the change, the result.", footage: true },
  "motion-graphics": { label: "Motion graphic", group: "Design and story", about: "Short and design-led: a logo sting, a stat, moving type." },
  "music-to-video": { label: "Music / beat-synced", group: "Design and story", about: "A track sets the pace and the cuts." },
  "character-story": { label: "Character story", group: "Design and story", about: "A drawn character or mascot acts out a short story." },
  "story-3d": { label: "3D story", group: "Design and story", about: "Clay-like characters act and speak in a 3D world, designed for your story or kept from an earlier one. Drawn on this computer: about two hours for each finished minute." },
  "anime-story": { label: "Anime episode", group: "Design and story", about: "Original anime characters act and speak in a drawn-looking 3D world. The characters, places and what has happened carry over to the next episode. Drawn on this computer: about two hours for each finished minute." },
  "film-3d": { label: "3D film", group: "Design and story", about: "Real-looking 3D shots, lit and filmed like a commercial or a documentary: a product, a machine, how something works, a place. Drawn on this computer: about ten hours for each finished minute, so keep it short." },
  slideshow: { label: "Slideshow / deck", group: "Design and story", about: "A sequence of slides to present." },
  "general-video": { label: "General video", group: "Anything else", about: "Anything the others do not describe, at any length." },
};

export const ASPECTS = {
  "9:16": { width: 1080, height: 1920, resolution: "portrait" },
  "16:9": { width: 1920, height: 1080, resolution: "landscape" },
  "1:1": { width: 1080, height: 1080, resolution: "square" },
} as const;
export type Aspect = keyof typeof ASPECTS;

/** A shape in words, with where it is usually posted. */
export const SHAPE_LABEL: Record<Aspect, string> = {
  "9:16": "Vertical (9:16)",
  "16:9": "Wide (16:9)",
  "1:1": "Square (1:1)",
};

/** "25s", or "auto" when the length follows the content. */
export const formatLength = (seconds: VideoSpec["seconds"]): string =>
  seconds === "auto" ? "auto" : `${seconds}s`;

/** A name to show for a video: its title, or its slug made readable. */
export const titleOf = (job: { title?: string; slug: string }): string => {
  if (job.title) return job.title;
  const words = job.slug.replace(/-/g, " ").trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : job.slug;
};

/** How a story world is drawn (ADR-0037). */
export const WORLD_STYLES = ["clay", "anime"] as const;
export type WorldStyle = (typeof WORLD_STYLES)[number];

/** The videos whose characters live in a story world, and how each is drawn. */
export const STORY_STYLE: Partial<Record<Workflow, WorldStyle>> = { "story-3d": "clay", "anime-story": "anime" };
export const isStory = (spec: { workflow: Workflow }): boolean => STORY_STYLE[spec.workflow] !== undefined;
/** Shots built one by one as real-looking scenes (ADR-0038). */
export const isFilm = (spec: { workflow: Workflow }): boolean => spec.workflow === "film-3d";
/** Drawn shot by shot with Blender, from a list the AI writes. */
export const isDrawn = (spec: { workflow: Workflow }): boolean => isStory(spec) || isFilm(spec);

/** What the user asked for. Everything the pipeline needs to start. */
export type VideoSpec = {
  prompt: string;
  workflow: Workflow;
  aspect: Aspect;
  /** Target length in seconds, or "auto" to let the content decide. */
  seconds: number | "auto";
  destination: string;
  language: string;
  narration: boolean;
  captions: boolean;
  music: boolean;
  audience?: string;
  /** Optional source URL the workflow should capture or read. */
  sourceUrl?: string;
  /** Ask before deciding, and pause at review gates. */
  interactive?: boolean;
  /** Stop when this video has cost this many US dollars. Never above the platform's own ceiling. */
  maxUsd?: number;
  /**
   * Which free media source to use for each kind of asset.
   *
   * Absent on jobs created before the catalog existed; `resolveProviders`
   * fills in the defaults so those jobs still run.
   */
  providers?: MediaProviders;
  /** Record the real product being used, as footage (`demo.ts`). */
  demo?: Demo;
  /** Let the run make short 3D shots with Blender (`scripts/blender.mjs`). */
  threeD?: boolean;
  /** Videos attached to the prompt. Never part of a kit: they belong to one video. */
  clips?: AttachedClip[];
  /** Where a 3D story takes place, and with whom (`world.ts`). Absent, or "new", for one the AI designs. */
  world?: StoryWorld;
  /** A saved character who appears in the video as cut-out pictures, with what they could show when it was requested. */
  character?: CharacterRef & { about: string; list: Expression[] };
  /** Of a story world being built: characters and their expressions, and no places. */
  characterOnly?: boolean;
  /** Of a story world being built: exactly one of these is made, so that it can be got right before the next (ADR-0036). */
  add?: "character" | "place";
  /** The brand kit as it stood when the video was requested (`kits.ts`). */
  kit?: KitSnapshot;
  /** The logo shown in the bottom right corner throughout (`logo.ts`). */
  watermark?: string;
  /** Leave the finished sound as loud as it was mixed (`loudness.ts`). */
  keepLoudness?: boolean;
  /** Keeps text and captions clear of what the phone apps draw (`caption-place.ts`). Absent on older videos. */
  phoneSafe?: boolean;
  /** The video this one continues or resembles (`follow.ts`). */
  follows?: {
    jobId: string;
    slug: string;
    projectDir: string;
    /** The same video again in this one's language, not the next one. */
    translate?: boolean;
  };
};

export const DEMO_SIZES = ["phone", "desktop", "square"] as const;

/** A recording of a real site or app, described the way a person would. */
export type Demo = {
  url: string;
  /** What to do on screen, in plain words. */
  show: string;
  size: (typeof DEMO_SIZES)[number];
};

export const CLIP_EXTS = [".mp4", ".mov", ".m4v", ".webm", ".mkv"] as const;
export const IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".webp", ".svg"] as const;
export const AUDIO_EXTS = [".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"] as const;
/** A script, a plan or a shot list (`documents.ts`). */
export const DOC_EXTS = [".txt", ".md", ".markdown", ".fountain", ".docx", ".pdf"] as const;
export type AttachmentKind = "video" | "image" | "audio" | "document";

/** The longest a typed prompt can be. Anything longer belongs in an attached file. */
export const MAX_PROMPT = 40_000;

/** Seconds a voice needs for this many words. */
export const readAloud = (words: number): number => Math.round((words / 150) * 60);

/** What an attached file is, by its name, or null when it cannot be used. */
export function attachmentKind(name: string): AttachmentKind | null {
  const ext = (name.match(/\.[^./\\]+$/)?.[0] ?? "").toLowerCase();
  const has = (list: readonly string[]) => list.includes(ext);
  return has(CLIP_EXTS) ? "video" : has(IMAGE_EXTS) ? "image" : has(AUDIO_EXTS) ? "audio" : has(DOC_EXTS) ? "document" : null;
}

export const MAX_CLIPS = 20;
export const MAX_CLIP_BYTES = 2_000_000_000;
/** One piece of an upload. Under the 10 MB at which the studio's request guard cuts a body off. */
export const UPLOAD_CHUNK = 8 * 1024 * 1024;

/** A video, picture, sound or script the person attached to the prompt (`uploads.ts`). */
export type AttachedClip = {
  id: string;
  /** Absent on a video. */
  kind?: Exclude<AttachmentKind, "video">;
  /** What the file was called. */
  name: string;
  /** Where the run reads it, absolute: our copy (the text alone, of a document), or the person's own file when `linked`. */
  path: string;
  /** Used where it is, not copied. */
  linked?: boolean;
  /** 0 for a picture and a document. */
  seconds: number;
  /** 0 for a sound, and for a drawing without a size of its own. */
  width: number;
  height: number;
  audio: boolean;
  /** How many words a document has. */
  words?: number;
  /** What is in it, or how to use it, in the person's words. */
  note?: string;
};

/** Bytes read from each end of a chosen file to recognise it on disk. */
export const PICK_SAMPLE = 64 * 1024;

/** What a browser tells about a chosen or dropped file. `sample` is SHA-256 of both ends. */
export type PickedFile = { name: string; size: number; modified: number; sample: string };

/** One picture in a character's expression pack (`expressions.ts`). */
export type Expression = { name: string; about: string };
/** Somebody or somewhere a world is meant to have, and that is not made yet. */
export type Planned = { kind: "cast" | "sets"; name: string; about: string };

/** A character of a saved world. */
export type CharacterRef = { worldId: string; name: string };

/** A 3D story's characters and places, kept from one episode to the next. */
export type StoryWorld = { id: string; name: string };
export const NEW_WORLD: StoryWorld = { id: "new", name: "A new one" };
export const VILLAGE_WORLD: StoryWorld = { id: "village", name: "Hill village" };

/** How a term is written, and how the voice should say it. */
export type Pronunciation = { write: string; say: string };

/** What a job keeps of the kit it was made with. */
export type KitSnapshot = {
  id: string;
  name: string;
  /** Standing instructions, in the person's words. */
  rules: string;
  pronunciations: Pronunciation[];
  /** The brand logo, by its id in `logo.ts`. */
  logo?: string;
};

/** Everything that is true of every video for one brand. */
export type Kit = KitSnapshot & {
  createdAt: string;
  updatedAt: string;
  /** New videos start with the logo in their corner. */
  watermark?: boolean;
  /** Settings a new video starts from. */
  defaults: Omit<VideoSpec, "prompt" | "kit" | "follows" | "watermark" | "phoneSafe">;
};

/** Text for posting a finished video, written on request (`post-copy.ts`). */
export type PostCopy = {
  title: string;
  caption: string;
  hashtags: string[];
  createdAt: string;
  costUsd: number;
  /** Written too when the video goes to YouTube. `caption` is then its description. */
  youtube?: YouTubeCopy;
};

/** Where the words and the subject are. The three suggested thumbnails use one each, in this order. */
export const THUMBNAIL_LAYOUTS = ["beside", "colour", "scene"] as const;
export type ThumbnailLayout = (typeof THUMBNAIL_LAYOUTS)[number];
/** More than this cannot be read at the size people see it. */
export const THUMBNAIL_WORDS = 4;

export type YouTubeCopy = {
  /** Other titles, to choose from. */
  titles: string[];
  tags: string[];
  /** Empty when the video is too short to have any. */
  chapters: { at: number; title: string }[];
  /** `at` is the moment of the video in the picture, `look` an expression of its character. */
  thumbnails: { words: string; at: number; look?: string }[];
  ground: string;
  accent: string;
};

export type JobStatus =
  | "queued"
  | "running"
  /** Parked on an unanswered question so the worker can take the next job. */
  | "awaiting-input"
  | "succeeded"
  | "failed"
  | "cancelled"
  /** Not produced by this platform — an existing project adopted into the gallery. */
  | "imported";

/** One choice the agent offers for a decision. */
export type InteractionOption = {
  label: string;
  description?: string;
  preview?: string;
};

export type InteractionQuestion = {
  question: string;
  header: string;
  multiSelect?: boolean;
  options: InteractionOption[];
};

/**
 * A point where the run has stopped and is waiting on a person: either the
 * agent asking a question, or a fixed review gate between stages.
 */
export type Interaction = {
  id: string;
  kind: "question" | "checkpoint";
  askedAt: string;
  /** kind === "question" */
  questions?: InteractionQuestion[];
  /** kind === "checkpoint" */
  stage?: string;
  summary?: string;
  /** Repo-relative path of the artifact under review. */
  artifact?: string;
  /** Frame stills to review, captured for the look and pre-render gates. */
  storyboard?: StoryboardManifest;
  /** There is a rough film of the whole video to watch. */
  film?: boolean;
  /** The runtime this question offers to make the target length (`length.ts`). */
  proposedSeconds?: number;
};

/** One timed element on a composition's timeline, read from index.html. */
export type Clip = {
  id: string;
  /** Sub-composition file, when the clip is a frame. */
  src?: string;
  start: number;
  duration: number;
};

/** One frame of a captured storyboard. */
export type StoryboardFrame = {
  clipId: string;
  src?: string;
  start: number;
  duration: number;
  /** Timestamp the still was captured at. */
  at: number;
  /** Project-relative path of the PNG. */
  image?: string;
  /** What it shows, when it is not a moment in the video. */
  label?: string;
};

export type StoryboardManifest = {
  capturedAt: string;
  capturedAtMs: number;
  frames: StoryboardFrame[];
};

/** A change requested against a finished render, optionally at a timestamp. */
export type RevisionNote = {
  id: string;
  createdAt: string;
  /** Seconds into the video. Absent for a note about the whole piece. */
  timeSec?: number;
  /** The frame on screen at `timeSec`, resolved when the note was made. */
  clipId?: string;
  text: string;
};

export type InteractionAnswer = {
  id: string;
  answeredAt: string;
  /** kind === "question": one entry per question, in order. */
  answers?: string[];
  /** kind === "checkpoint" */
  decision?: "approve" | "revise";
  notes?: string;
  /** The run gave it itself, because it was switched to automatic. */
  automatic?: true;
};

/**
 * Pipeline stages, in order.
 *
 * Progress is derived from the project directory rather than from what the
 * agent says it did, so it cannot drift — and since the engine now drives the
 * plan (`workflow.ts`), this order is the order stages actually run in, not a
 * display convention. `media` sits before `frames` because a frame's duration
 * comes from the voiceover line it carries: authoring frames first means
 * guessing those durations and rebuilding the frames around the real audio.
 */
export const STAGES = [
  "scaffold",
  "brief",
  "script",
  "storyboard",
  "media",
  "frames",
  "check",
  "render",
] as const;
/** `world` and `expressions` are the stages of a job that makes a story world or a character (`worldbuild.ts`). No video has them. */
export type Stage = (typeof STAGES)[number] | "world" | "expressions";

export type StageState = {
  stage: Stage;
  status: "pending" | "active" | "done";
  /** Human-readable detail, e.g. "4/7 frames". */
  detail?: string;
};

export type JobEvent = {
  at: string;
  /**
   * `say` is the agent's own words and `note` is something the platform wants
   * the person to know. `log` is everything else a run prints. Runs made before
   * the first two existed have it all as `log`.
   */
  kind: "log" | "say" | "note" | "tool" | "stage" | "error" | "usage" | "ask" | "answer" | "steer";
  message: string;
  data?: Record<string, unknown>;
};

/**
 * Why a run stopped, in terms someone can act on.
 *
 * `cancelled` is deliberately absent: a run someone stopped on purpose is not
 * a failure and carries no failure record.
 */
export const FAILURE_KINDS = [
  /** Stopped at the spend ceiling. */
  "budget",
  /** The Claude plan's usage limit, for longer than a run waits. */
  "limit",
  /** Stopped at the wall-clock ceiling. */
  "timeout",
  /** The worker died or restarted mid-run. */
  "worker",
  /** The project directory could not be created. */
  "scaffold",
  /** Everything was authored but the render did not produce an mp4. */
  "render",
  /** A resumed run pointed at a directory that is no longer there. */
  "missing-project",
  /** An attached video is no longer where it was. */
  "missing-clip",
  /** The authoring session itself ended early. */
  "agent",
  "unknown",
] as const;
export type FailureKind = (typeof FAILURE_KINDS)[number];

/** The structured form of `job.error`, written whenever a run fails. */
export type JobFailure = {
  kind: FailureKind;
  /** The raw message, kept verbatim for the log. */
  message: string;
  at: string;
  /** The stage the run had reached when it stopped. */
  stage?: Stage;
  /** True when there is work on disk worth continuing from. */
  resumable: boolean;
  /** What to do about it, in one sentence. */
  hint: string;
};

/** Which voice takes over from which, and whether they read with the wider melody. */
export type VoiceChange = { voices: Record<string, string>; lively: boolean };

export type Job = {
  id: string;
  slug: string;
  /** What the video is called: from its script, or the person's own words. */
  title?: string;
  status: JobStatus;
  spec: VideoSpec;
  createdAt: string;
  /** Not to be started before this. */
  startAfter?: string;
  startedAt?: string;
  finishedAt?: string;
  /** Path relative to the repo root. */
  projectDir: string;
  /** Path relative to the repo root, once a render exists. */
  videoPath?: string;
  stages: StageState[];
  error?: string;
  costUsd?: number;
  /**
   * Spend attributed to each stage: agent turns by the stage they worked on,
   * plus engine-run model calls such as the visual judge. Written at every
   * turn end, so a run that dies mid-way still records what it spent.
   */
  stageCosts?: Partial<Record<Stage, number>>;
  numTurns?: number;
  sessionId?: string;
  /**
   * Continue an existing project directory instead of scaffolding a new one.
   * Set when a job is re-queued to salvage the work a failed run left behind.
   */
  resume?: boolean;
  /** Id of the job this one continues, for the history trail. */
  resumeOf?: string;
  /**
   * Settings changed from the run this one continues, as readable lines
   * ("length 9s → 30s"). The agent is told, so it works to the new brief
   * rather than to what is already on disk.
   */
  settingsChanged?: string[];
  /** Let the agent ask questions and pause at review gates. */
  interactive?: boolean;
  /**
   * What this job does.
   *
   * `authoring` (the default, and what every job before this field was) runs an
   * agent session. `render` skips the model entirely and only re-renders the
   * project directory — what a caption fix needs, and it costs nothing. `world`
   * makes or changes a story world, and no video.
   */
  kind?: "authoring" | "render" | "world";
  /** Only draw the expressions of a saved character: a `world` job with no AI in it. */
  pack?: CharacterRef;
  /** The story world a `world` job saved. */
  savedWorld?: StoryWorld;
  /** Why a `render` job was queued, for the log and the version list. */
  renderReason?: string;
  /** Record the product demos again before rendering. */
  rerecord?: boolean;
  /** Read the voiceover again in other voices before rendering. */
  revoice?: VoiceChange;
  /** Job this one revises. */
  revisionOf?: string;
  /** 1 for the first render, 2 for the first revision, and so on. */
  version?: number;
  /** Change requests collected against this job's render. */
  notes?: RevisionNote[];
  /** The notes this run was asked to act on. */
  appliedNotes?: RevisionNote[];
  /** Why a running job is standing still, while it is. */
  waiting?: { for: "limit" | "connection"; until?: string };
  /** The decision currently blocking the run, if any. */
  pending?: Interaction;
  /** Answers already given, replayed into a resumed run so nothing is re-asked. */
  answered?: { interaction: Interaction; answer: InteractionAnswer }[];
  /** Structured detail behind `error`: what kind of failure, and what to do. */
  failure?: JobFailure;
  /** 1 for the first attempt, 2 for the first retry, and so on. */
  attempt?: number;
  /** Id of the run this one retries. */
  retryOf?: string;
  /**
   * Id of the retry queued from this run.
   *
   * Recorded so a failure cannot be retried twice by two open tabs, and so the
   * failed run's page can point at where the work went.
   */
  retriedBy?: string;
  /** Title, caption and hashtags for posting it. */
  postCopy?: PostCopy;
};

/**
 * Whether a run that stops to ask can be told to carry on by itself.
 *
 * Not one that designs a story world: approving the pictures is what saves it,
 * over the saved one when it changes a world.
 */
export const canGoAuto = (job: Job): boolean =>
  Boolean(job.interactive ?? job.spec.interactive) &&
  ["queued", "running", "awaiting-input"].includes(job.status) &&
  (job.kind ?? "authoring") === "authoring";

/** A form of a finished video for some other place (`export.ts`). */
export type Export = { label: string; about: string; ext: "mp4" | "gif" | "mp3"; size?: [number, number]; not?: Aspect };

export const EXPORTS = {
  vertical: { label: "Vertical", about: "TikTok, Reels, Shorts, Stories", ext: "mp4", size: [1080, 1920], not: "9:16" },
  portrait: { label: "Portrait 4:5", about: "Instagram and Facebook feed", ext: "mp4", size: [1080, 1350] },
  square: { label: "Square", about: "Feeds, LinkedIn", ext: "mp4", size: [1080, 1080], not: "1:1" },
  wide: { label: "Wide", about: "YouTube, websites, TV", ext: "mp4", size: [1920, 1080], not: "16:9" },
  small: { label: "Small file", about: "Under 16 MB, for WhatsApp and email", ext: "mp4" },
  gif: { label: "GIF", about: "The first 10 seconds, no sound", ext: "gif" },
  sound: { label: "Sound only", about: "MP3 of the voice and music", ext: "mp3" },
} as const satisfies Record<string, Export>;

export type ExportId = keyof typeof EXPORTS;
export const isExport = (id: unknown): id is ExportId => typeof id === "string" && Object.hasOwn(EXPORTS, id);

/** The ones worth offering for a video of this shape. */
export const exportFor = (aspect: Aspect): ExportId[] =>
  (Object.keys(EXPORTS) as ExportId[]).filter((id) => (EXPORTS[id] as Export).not !== aspect);
