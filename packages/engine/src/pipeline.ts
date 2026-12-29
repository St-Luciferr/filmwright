import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { captionPlace } from "./caption-place";
import { SHEET, placeCharacterKit } from "./character";
import { approveLook, lookSettled, parkedLookAnswer } from "./look";
import { PROJECTS_DIR, ROOT, config, hyperframes } from "./config";
import { InputStream, runAuthoringSession, type TurnEnd } from "./agent";
import { Parked, askLength, runReviewGate, type GateStage, type InteractContext } from "./interact";
import { rerecordDemos, writeDemoPolicy } from "./demo";
import { changeVoices } from "./voice-change";
import { describePrevious, languageName } from "./follow";
import { syncBriefLength } from "./length";
import { quietCliLog } from "./cli-log";
import { createRunClock, type RunClock } from "./clock";
import { MAX_LIMIT_WAIT_MS, isUsageLimit, resumeAt, waitUntil } from "./limit";
import { notify } from "./notify";
import { isOutage, waitOutOutage } from "./outage";
import { readTitle } from "./title";
import { buildAgentPrompt, buildBrief, buildRevision } from "./prompt";
import { missingTools } from "./preflight";
import { skillsReady } from "./skills";
import { freeSlug } from "./slug";
import { missingClips, neededClips } from "./uploads";
import { describeFailure } from "./failure";
import { placeLogo, renderVideo } from "./logo";
import { renderStamp, runCommand } from "./render";
import { blenderInstalled } from "./blender";
import { WORLD_DIR, addedDesigns, getWorld, saveWorld } from "./world";
import { placeCharacter } from "./expressions";
import { buildWorldPrompt, drawLooks, drawPacks, isWorldBuild, lastWorldAnswer, peopleOf, scaffoldWorld, worldPlan, worldStages } from "./worldbuild";
import { NO_BLENDER, finishEstimate, hasNewDesigns, isDrawn, placePast, placeStory } from "./story3d";
import {
  describeExisting,
  detectStages,
  findRender,
  hasSalvageableWork,
} from "./stages";
import {
  appendEvent,
  clearCancel,
  getJob,
  isCancelRequested,
  jobsInProject,
  readSteer,
  requeueAnswered,
  updateJob,
} from "./store";
import { ASPECTS, formatLength, titleOf, type FailureKind, type Job, type KitSnapshot, type Stage } from "./types";
import { isFrame, readTimeline } from "./timeline";
import { designNotes } from "./design";
import { judgeNotes } from "./judge";
import { runCheck } from "./check";
import {
  closeEditorForRun,
  describeEdits,
  markEditsReported,
  readLedger,
  unreportedEdits,
} from "./editor";
import {
  plannedFrames,
  lengthProblem,
  planFor,
  revisionPlan,
  timelineSeconds,
  type StageContract,
  type StageContext,
} from "./workflow";

const rel = (p: string) => path.relative(ROOT, p);

/**
 * The version number the mp4 currently on disk belongs to.
 *
 * `job.version - 1` is not it: failed runs take version numbers too, so after a
 * failed v2 the next run is v3 while the file on disk is still v1's. Archiving
 * it as `v2-…` would label the history wrongly and repoint the v1 job at a file
 * named for a version that never rendered.
 */
async function versionOnDisk(job: Job, projectDir: string): Promise<number> {
  const fallback = (job.version ?? 2) - 1;
  const current = findRender(projectDir);
  if (!current) return fallback;
  const owner = (await jobsInProject(job.projectDir)).find(
    (j) => j.videoPath === rel(current),
  );
  return owner?.version ?? fallback;
}

/**
 * Move the current render aside so the revision's re-render does not destroy
 * the version that is already on the job page. The previous job keeps playing
 * the exact file it produced.
 */
async function archiveRender(
  projectDir: string,
  version: number,
): Promise<string | null> {
  const current = findRender(projectDir);
  if (!current) return null;
  const historyDir = path.join(projectDir, "renders", "history");
  await fsp.mkdir(historyDir, { recursive: true });
  // A revision that failed and was continued would otherwise archive a second
  // time, filing its own partial render as the previous version and repointing
  // the parent at it. One archive per version is the invariant.
  const already = (await fsp.readdir(historyDir)).some((f) =>
    f.startsWith(`v${version}-`),
  );
  if (already) return null;
  const archived = path.join(historyDir, `v${version}-${path.basename(current)}`);
  await fsp.rename(current, archived);
  return archived;
}

/**
 * Replay decisions the person already made so a resumed run does not re-ask
 * them — being asked the same question twice is the fastest way to lose trust
 * in an interactive run.
 */
function describeDecisions(job: Job): string | undefined {
  if (!job.answered?.length) return undefined;
  const lines: string[] = [];
  for (const { interaction, answer } of job.answered) {
    if (interaction.kind === "question") {
      (interaction.questions ?? []).forEach((q, i) => {
        lines.push(`- **${q.header}** — ${q.question}\n  Answer: ${answer.answers?.[i] ?? "(none)"}`);
      });
    } else {
      lines.push(
        `- **${interaction.stage} review** — ${
          answer.decision === "revise"
            ? `changes requested: ${answer.notes ?? ""}`
            : "approved"
        }`,
      );
    }
  }
  return lines.join("\n");
}

class Cancelled extends Error {
  constructor() {
    super("cancelled");
  }
}

/**
 * Scaffold the HyperFrames project the agent will work in.
 *
 * Doing this here rather than letting the agent do it means the project exists
 * (and the job page has something to show) before the model produces its first
 * token, and it guarantees the resolution and CLI pin the platform promised.
 */
export async function scaffold(job: Job, log: (m: string) => void, signal: AbortSignal) {
  await fsp.mkdir(PROJECTS_DIR, { recursive: true });

  const slug = await freeSlug(job.slug);
  if (slug !== job.slug) {
    await appendEvent(job.id, {
      kind: "log",
      message: `Project name "${job.slug}" is taken — using "${slug}"`,
    });
    job.slug = slug;
    await updateJob(job.id, (j) => {
      j.slug = slug;
    });
  }

  const projectDir = path.join(PROJECTS_DIR, slug);
  const { resolution } = ASPECTS[job.spec.aspect];

  // The CLI's last line carries the actual reason it gave up; an exit code
  // alone leaves the job page saying nothing useful.
  let lastLine = "";
  const quiet = quietCliLog(log);
  const { code } = await runCommand(
    "npx",
    [
      "--yes", "--prefer-offline",
      hyperframes,
      "init",
      slug,
      "--non-interactive",
      // --non-interactive refuses to guess a starter; the agent authors every
      // composition itself, so an empty project is what we want.
      "--example",
      "blank",
      "--resolution",
      resolution,
      "--skill",
      job.spec.workflow,
    ],
    PROJECTS_DIR,
    (line) => {
      lastLine = line;
      quiet(line);
    },
    signal,
    skillsReady() ? { HYPERFRAMES_SKIP_SKILLS: "1" } : {},
  );
  if (code !== 0) {
    throw new Error(
      `hyperframes init failed with code ${code}${lastLine ? `: ${lastLine}` : ""}`,
    );
  }

  await fsp.writeFile(
    path.join(projectDir, "BRIEF.md"),
    [buildBrief(job.spec), describePrevious(job.spec.follows, languageName(job.spec.language))].filter(Boolean).join("\n"),
    "utf8",
  );
  return projectDir;
}

/** Where the voice helper looks up how this brand's terms are said. */
function writePronunciations(projectDir: string, kit: KitSnapshot | undefined): void {
  if (!kit?.pronunciations.length) return;
  fs.writeFileSync(
    path.join(projectDir, "pronunciations.json"),
    `${JSON.stringify(kit.pronunciations, null, 2)}\n`,
    "utf8",
  );
}

/** Mirror filesystem-derived stage progress onto the job record. `checkRan` is the approval, for a world. */
async function syncStages(job: Job, projectDir: string, checkRan: boolean, now: Stage = "world") {
  const stages = isWorldBuild(job) ? worldStages(job, checkRan ? "done" : now) : detectStages(projectDir, {
    checkRan,
    // A revision starts from scenes that are finished, and changes a few.
    now: job.appliedNotes?.length ? undefined : now,
  });
  const changed =
    JSON.stringify(stages) !== JSON.stringify(job.stages);
  job.stages = stages;
  if (changed) {
    const active = stages.find((s) => s.status === "active");
    await appendEvent(job.id, {
      kind: "stage",
      message: active
        ? `${active.stage}${active.detail ? ` — ${active.detail}` : ""}`
        : "all stages complete",
      data: { stages },
    });
    await updateJob(job.id, (j) => {
      j.stages = stages;
    });
  }
}

/**
 * Record a run that stopped, whichever path it stopped on.
 *
 * Shared so the render-only path cannot drift into classifying failures, or
 * keeping partial output, differently from the authoring path.
 */
async function recordStop(
  job: Job,
  err: unknown,
  opts: {
    projectDir: string;
    cancelled: boolean;
    failureKind?: FailureKind;
    /**
     * The stage the run was actually on. The engine drives the plan, so it
     * knows this exactly; the filesystem-derived fallback is for the paths that
     * do not (a render-only job, a scaffold that never got a session).
     */
    stage?: Stage;
    /** The render that was already on disk when this run started, if any. */
    renderAtStart?: string | null;
  },
): Promise<void> {
  const isCancel = err instanceof Cancelled || opts.cancelled;
  const message = isCancel
    ? "Cancelled"
    : err instanceof Error
      ? err.message
      : String(err);
  await appendEvent(job.id, { kind: isCancel ? "log" : "error", message });

  // Classify the failure rather than storing a bare string: what someone can do
  // about a run that stopped is the whole difference between continuing it and
  // paying for it all over again.
  const failure = isCancel
    ? undefined
    : describeFailure(message, {
        kind: opts.failureKind,
        stage: opts.stage ?? job.stages.find((s) => s.status === "active")?.stage,
        hasWork: hasSalvageableWork(opts.projectDir),
      });
  if (failure) {
    await appendEvent(job.id, {
      kind: "log",
      message: failure.resumable
        ? `${failure.hint} The work so far is kept in ${rel(opts.projectDir)} — ` +
          `continue it from the job page, or with \`npm run requeue -- ${job.slug}\`.`
        : failure.hint,
    });
  }

  await updateJob(job.id, (j) => {
    j.status = isCancel ? "cancelled" : "failed";
    j.finishedAt = new Date().toISOString();
    j.error = failure?.message;
    j.failure = failure;
    // A question nobody can answer any more: the session that asked it is gone,
    // so leaving it would render an answer form that silently does nothing.
    j.pending = undefined;
    // Keep whatever the run did manage to produce — but only if this run
    // produced it. A resumed run that fails again would otherwise claim the
    // previous version's mp4 as its own and appear in the version list.
    const partial = findRender(opts.projectDir);
    if (partial && renderStamp(partial) !== opts.renderAtStart) {
      j.videoPath = rel(partial);
    }
  });
}

/**
 * Re-render a project that is already authored.
 *
 * No agent session: the composition on disk is the input, and the only thing
 * this produces is a new mp4. That is what makes a caption fix cost nothing and
 * take a minute rather than a run.
 */
async function runRenderJob(job: Job): Promise<void> {
  const abort = new AbortController();
  const log = (message: string) =>
    void appendEvent(job.id, { kind: "log", message });
  const projectDir = path.resolve(ROOT, job.projectDir);

  let poller: NodeJS.Timeout | undefined;
  let clock: RunClock | undefined;
  let cancelled = false;
  let failureKind: FailureKind | undefined;
  let renderAtStart: string | null = null;
  /** Undo the archive, so a failed re-render does not leave the project cutless. */
  let restore: (() => Promise<void>) | null = null;
  /** Put the demo clips back too, so the project matches the cut it still has. */
  let restoreDemos: (() => Promise<void>) | null = null;
  /** And the old voices, for the same reason. */
  let restoreVoices: (() => Promise<void>) | null = null;

  try {
    await clearCancel(job.id);
    await appendEvent(job.id, {
      kind: "log",
      message:
        `Re-rendering "${job.slug}"${job.renderReason ? ` — ${job.renderReason}` : ""}. ` +
        "No authoring session, so this run costs nothing.",
    });

    if (!fs.existsSync(projectDir)) {
      failureKind = "missing-project";
      throw new Error(`Cannot re-render: ${job.projectDir} no longer exists.`);
    }
    await closeEditorForRun(projectDir, log);
    markEditsReported(projectDir);

    clock = createRunClock(config.timeoutMs, () => {
      failureKind = "timeout";
      void appendEvent(job.id, {
        kind: "error",
        message: `Timed out after ${config.timeoutMs / 60_000} minutes`,
      });
      abort.abort();
    });

    renderAtStart = renderStamp(findRender(projectDir));

    // Move the current cut aside so the version that is already on the previous
    // job's page keeps playing the exact file it produced. Archiving before the
    // render is what protects that file from being overwritten — but it means a
    // render that then fails would leave the project with no current cut at
    // all, so the move is remembered and undone on the way out.
    const current = findRender(projectDir);
    const previousVersion = await versionOnDisk(job, projectDir);
    const archived = await archiveRender(projectDir, previousVersion);
    if (archived && current) {
      const previousPath = job.revisionOf
        ? (await getJob(job.revisionOf))?.videoPath
        : undefined;
      restore = async () => {
        try {
          await fsp.rename(archived, current);
        } catch {
          // Already gone, or replaced by a render that did land.
          return;
        }
        if (job.revisionOf) {
          await updateJob(job.revisionOf, (parent) => {
            parent.videoPath = previousPath;
          });
        }
      };
      if (job.revisionOf) {
        await updateJob(job.revisionOf, (parent) => {
          parent.videoPath = rel(archived);
        });
      }
      await appendEvent(job.id, {
        kind: "log",
        message: `Kept v${previousVersion} at ${rel(archived)}`,
      });
    }

    // `check` counts as done: the composition was checked by the run that
    // authored it, and this job does not touch it.
    await syncStages(job, projectDir, true);
    poller = setInterval(() => {
      if (isCancelRequested(job.id) && !cancelled) {
        cancelled = true;
        void appendEvent(job.id, { kind: "log", message: "Cancellation requested" });
        abort.abort();
      }
      void syncStages(job, projectDir, true);
    }, config.pollMs);

    if (job.rerecord) restoreDemos = await rerecordDemos(projectDir, log, abort.signal);
    if (job.revoice) {
      restoreVoices = await changeVoices(projectDir, job.revoice, (message) => void appendEvent(job.id, { kind: "note", message }), abort.signal);
    }
    const result = await renderVideo(projectDir, job.spec, log, abort.signal, clock);
    if (cancelled || isCancelRequested(job.id)) throw new Cancelled();
    if (!result.ok) {
      failureKind ??= "render";
      throw new Error(result.error ?? "render failed");
    }
    const output = result.output ?? findRender(projectDir);
    if (!output) {
      failureKind ??= "render";
      throw new Error("render finished but produced no mp4");
    }

    await syncStages(job, projectDir, true);
    await updateJob(job.id, (j) => {
      j.status = "succeeded";
      j.finishedAt = new Date().toISOString();
      j.videoPath = rel(output);
      j.error = undefined;
      j.failure = undefined;
    });
    restore = null;
    restoreDemos = null;
    restoreVoices = null;
    await appendEvent(job.id, {
      kind: "log",
      message: `Done — ${rel(output)}`,
    });
  } catch (err) {
    await restoreDemos?.();
    await restoreVoices?.();
    if (restore) {
      await restore();
      await appendEvent(job.id, {
        kind: "note",
        message: "Put the previous cut back — this project still has a playable video.",
      });
    }
    await recordStop(job, err, { projectDir, cancelled, failureKind, renderAtStart });
  } finally {
    if (poller) clearInterval(poller);
    clock?.clear();
    await clearCancel(job.id);
  }
}

/** Draw the expressions of a saved character. No session, and no money. */
async function runPackJob(job: Job): Promise<void> {
  const abort = new AbortController();
  const projectDir = path.resolve(ROOT, job.projectDir);
  let cancelled = false;
  const poller = setInterval(() => {
    if (!isCancelRequested(job.id) || cancelled) return;
    cancelled = true;
    abort.abort();
  }, config.pollMs);
  try {
    await clearCancel(job.id);
    await syncStages(job, projectDir, false, "expressions");
    await fsp.mkdir(path.join(projectDir, ".story3d"), { recursive: true });
    const { worldId, name } = job.pack!;
    const world = getWorld(worldId);
    if (!world) throw new Error("That story world no longer exists.");
    await drawPacks(projectDir, worldId, [name], abort.signal, (message) => void appendEvent(job.id, { kind: "note", message }));
    if (cancelled || isCancelRequested(job.id)) throw new Cancelled();
    await syncStages(job, projectDir, true);
    await updateJob(job.id, (j) => {
      j.status = "succeeded";
      j.finishedAt = new Date().toISOString();
      j.savedWorld = world;
      j.error = undefined;
      j.failure = undefined;
    });
    // Only the plan of the drawing was in it. Anything else that is there stays.
    await fsp.rm(path.join(projectDir, ".story3d"), { recursive: true, force: true });
    await fsp.rmdir(projectDir).catch(() => {});
  } catch (err) {
    await recordStop(job, err, { projectDir, cancelled, failureKind: "render", stage: "expressions" });
  } finally {
    clearInterval(poller);
    await clearCancel(job.id);
  }
}

/**
 * How many times one stage may fail its validator before the run gives up.
 *
 * A stage that cannot satisfy its own contract after this many corrections is
 * not going to; continuing just spends budget re-reading the same complaint.
 */
const MAX_STAGE_ATTEMPTS = 4;

/**
 * What to put in front of a person when the agent left no summary — which is
 * every gate the engine opens without an agent turn behind it, such as the
 * pre-render gate on a resumed run that had nothing left to author.
 */
function describeForGate(stage: Stage, projectDir: string, { characterOnly, add }: Pick<Job["spec"], "characterOnly" | "add"> = {}): string {
  if (stage === "render") {
    const runtime = timelineSeconds(projectDir);
    const frames = readTimeline(projectDir).filter(isFrame).length;
    return runtime === null
      ? "Ready to render. Review the frames before it runs."
      : `Ready to render: ${frames} frames, ${runtime.toFixed(1)}s. ` +
        "The stills below are the timeline as it stands — approve to render it.";
  }
  if (stage === "expressions") return "Here are the expressions. They are drawn at full size and saved when you approve.";
  if (stage === "world" && characterOnly) return "Here is the look. When you approve it, the expressions are made.";
  if (stage === "world" && add) return `Here is the ${add}. It is saved when you approve.`;
  if (stage === "world") return "Here are the characters and places. They are saved when you approve.";
  return `Review ${stage} before continuing.`;
}

/** What the look check asks. The agent's own words about the look follow it. */
function lookSummary(words: string, sheet: boolean): string {
  return (
    (sheet ? "Your character, and two frames of the video, before the rest are made. " : "Two frames of the video, before the rest are made. ") +
    "Is this the look you want? " +
    "It is much cheaper to change now than once every frame is built." +
    (words.trim() ? `\n\n${words.trim()}` : "")
  );
}

/** Raised when a stage cannot be satisfied. Carries the stage for the failure record. */
class StageFailed extends Error {
  constructor(readonly stage: Stage, message: string) {
    super(message);
  }
}

/** The fixed gates, keyed by the stage whose sign-off they are. */
const GATE_FOR: Partial<Record<Stage, GateStage>> = {
  script: "script",
  storyboard: "storyboard",
  render: "pre-render",
  expressions: "expressions",
};

/** The artifact a gate shows the person. */
const ARTIFACT_FOR: Partial<Record<Stage, string>> = {
  script: "SCRIPT.md",
  storyboard: "STORYBOARD.md",
};

/**
 * Walks the workflow plan, one stage at a time, inside a single agent session.
 *
 * The engine decides what happens next: it asks the agent for exactly one
 * stage, and only sends the next instruction once that stage's artifact passes
 * its validator. Stages the engine performs itself — `check` and `render` — run
 * here rather than being asked for, which is what turns "check passed" from a
 * claim into evidence. Gates block; on an interactive job nothing renders
 * without sign-off.
 *
 * Driving it inside one session rather than one session per stage is
 * deliberate: a stage boundary that tears the session down pays the full
 * re-discovery cost measured at 12 minutes a resume.
 */
export function createStageDriver(opts: {
  job: Job;
  projectDir: string;
  input: InputStream;
  interactive: boolean;
  ctx: InteractContext;
  signal: AbortSignal;
  log: (message: string) => void;
  onStage: (stage: Stage) => void;
  onStageDone: (stage: Stage) => void;
  /** Spend an engine-run stage incurred outside the session (the visual judge). */
  onExtraCost?: (stage: Stage, costUsd: number) => void;
  /** The stages to walk. Defaults to the full workflow plan for the job. */
  plan?: StageContract[];
}) {
  const { job, projectDir, input, ctx, signal, log, onStage, onStageDone } = opts;
  /** Asked each time: the person may switch the run to automatic part-way. */
  const interactive = () => opts.interactive && job.interactive !== false;
  const plan = opts.plan ?? planFor(job);
  const attempts = new Map<Stage, number>();
  let index = 0;
  let finished = false;
  /** The person chose the brief's length over the cut's; not asked twice. */
  let lengthSettled = false;
  /** The last thing the agent said — the summary a gate asks a person to sign. */
  let gateSummary = "";
  /**
   * Before the session exists there is nothing to push into, so the opening
   * instructions are collected here and folded into the first prompt instead.
   */
  let started = false;
  const opening: string[] = [];
  const send = (text: string) => {
    if (started) input.push(text);
    else opening.push(text);
  };

  const ctxFor = (): StageContext => ({ job, projectDir, signal, log, clock: ctx.clock });

  const fail = (stage: Stage, why: string): never => {
    throw new StageFailed(
      stage,
      `Stage "${stage}" did not pass after ${MAX_STAGE_ATTEMPTS} attempts: ${why}`,
    );
  };

  /**
   * Send a stage's instruction and mark it active.
   *
   * Awaited: a stage may prepare something on disk before the agent is asked
   * (the frame packets, ADR-0016), and the instruction depends on the result.
   */
  const enter = async (contract: StageContract) => {
    onStage(contract.stage);
    if (contract.instruct) {
      log(`Stage: ${contract.stage}`);
      send(await contract.instruct(ctxFor()));
    }
  };

  /**
   * Push a correction and keep the plan on the same stage.
   *
   * Returns true when nothing needs correcting after all: a length the agent
   * could not reach in one try is put to the person, and keeping it settles it.
   */
  const correct = async (contract: StageContract, problem: string): Promise<boolean> => {
    const n = (attempts.get(contract.stage) ?? 0) + 1;
    attempts.set(contract.stage, n);
    const gap = interactive() && n > 1 ? lengthProblem(contract.stage, job, projectDir) : null;
    if (gap && gap.problem === problem && !lengthSettled) {
      log(`Stage "${contract.stage}" not satisfied — ${problem} Asking which length you want.`);
      const { seconds, words } = await askLength(job.id, ctx, gap);
      if (seconds !== null) {
        attempts.delete(contract.stage);
        return contract.validate(ctxFor()) === null || correct(contract, contract.validate(ctxFor())!);
      }
      // They want the brief's length. Do not ask again; give the agent a fresh
      // set of tries at it, in their words.
      lengthSettled = true;
      attempts.set(contract.stage, 1);
      send(
        `The person was asked about the length and said: ${words}\n\n${problem}\n\n` +
          "Make it so, then reply. Do not move on to any later stage.",
      );
      return false;
    }
    if (n > MAX_STAGE_ATTEMPTS) fail(contract.stage, problem);
    log(`Stage "${contract.stage}" not satisfied — ${problem}`);
    send(
      `That stage is not finished yet.\n\n${problem}\n\n` +
        "Fix exactly that, then reply. Do not move on to any later stage.",
    );
    return false;
  };

  /** Open a gate, returning true when the plan may proceed past it. */
  const gate = async (
    contract: StageContract,
    summary: string,
  ): Promise<boolean> => {
    const stage = contract.look ? "look" : contract.world ? "world" : GATE_FOR[contract.stage];
    if (!stage || !interactive() || (contract.world && !isWorldBuild(job) && !hasNewDesigns(projectDir))) {
      // Switched to automatic while these were built: keep them as they are.
      if (contract.look) approveLook(projectDir);
      return true;
    }
    let text = contract.look ? lookSummary(summary, fs.existsSync(path.join(projectDir, SHEET))) : summary.trim() || describeForGate(contract.stage, projectDir, job.spec);
    // The person signing off the render sees what the engine noticed but did
    // not fail on: off-palette colours, long holds after the narration ends.
    if (contract.stage === "render") {
      const notes = [designNotes(projectDir), judgeNotes(projectDir)].filter(Boolean).join(" ");
      if (notes) text += `\n\nThe platform noticed (not blocking): ${notes}`;
      if (isDrawn(job.spec)) text += `\n\n${finishEstimate(projectDir, job.spec)}`;
    }
    const outcome = (contract.look && parkedLookAnswer(job, projectDir)) || await runReviewGate({
      jobId: job.id,
      ctx,
      projectDir,
      stage,
      summary: text,
      artifact: contract.world ? undefined : ARTIFACT_FOR[contract.stage],
    });
    // The pre-render gate is where a person may have edited the timeline by
    // hand. Whatever they decided, the editor closes now — the run is about to
    // render or hand the project back to the agent.
    await closeEditorForRun(projectDir, log);
    const edits = unreportedEdits(projectDir);
    const edited = edits.length ? `\n\n${describeEdits(edits)}` : "";
    if (outcome.approved && edits.length) {
      markEditsReported(projectDir);
      // Approving hand edits is approving files no check has seen. Check them
      // before paying for a render; a failure goes to the agent, with the
      // instruction to fix what broke and keep what the person did.
      log("Checking your hand edits before rendering…");
      const result = await runCheck(projectDir, { captions: captionPlace(job.spec), signal, log });
      if (result.ok) {
        log("Your hand edits pass the platform's check.");
        return true;
      }
      send(
        "The person approved the render after editing the timeline by hand, but " +
          `the platform's check does not pass on their edits.${edited}\n\n` +
          `${result.detail}\n\nFix only what the check reports, keeping their ` +
          "edits, and reply when done. Do not render.",
      );
      return false;
    }
    if (outcome.approved) {
      if (contract.look) approveLook(projectDir);
      return true;
    }
    markEditsReported(projectDir);
    send(changesAsked(contract, outcome.notes, edited));
    return false;
  };

  /** Put what a person asked for at a gate to the agent. */
  const changesAsked = (contract: StageContract, notes: string | undefined, edited = ""): string =>
    `The person reviewed ${contract.look ? "the look, from the frames built so far," : contract.world ? (job.spec.add ? `the ${job.spec.add}` : "the characters and places") : contract.stage} and asked for changes:\n\n` +
      `${notes ?? "(no detail given)"}${edited}\n\n` +
      (contract.look
        ? "Write what applies to every frame into `frame.md`, creating it if there is none, so the rest are built to it. " +
          "Then change only these frames, through fresh workers; a character changes in `assets/rig/cast.js`, if there is one, and its sheet. "
        : contract.world ? "Change the designs in `world/`, draw them again and look at the pictures. "
        : contract.stage === "expressions" ? "Change them in `world/`, draw them all again and look at the pictures. " : "") +
      "Apply them and reply when done. Do not move on to any later stage.";

  /**
   * Run every engine-performed stage sitting at the head of the plan, stopping
   * at the first one that needs the agent or a person.
   *
   * Returns false when the plan is blocked here — a gate awaiting sign-off, or
   * a failure the agent has been asked to fix.
   */
  const advanceEngineStages = async (): Promise<boolean> => {
    while (index < plan.length) {
      const contract = plan[index];
      if (!contract || contract.instruct) return true;
      onStage(contract.stage);

      if (contract.prepare) {
        const ready = await contract.prepare(ctxFor());
        if (!ready.ok) {
          await correct(contract, ready.detail);
          return false;
        }
      }
      if (contract.gateBefore && !(await gate(contract, gateSummary))) {
        return false;
      }

      const problem = contract.validate(ctxFor());
      if (problem && !(await correct(contract, problem))) return false;
      if (contract.run) {
        log(`Stage: ${contract.stage}`);
        const result = await contract.run(ctxFor());
        if (result.costUsd) opts.onExtraCost?.(contract.stage, result.costUsd);
        if (!result.ok) {
          await correct(contract, result.detail);
          return false;
        }
        if (result.detail) log(result.detail);
      }
      attempts.delete(contract.stage);
      onStageDone(contract.stage);
      index++;
    }
    return true;
  };

  return {
    /**
     * Walk the plan as far as it goes without the agent, then return what the
     * agent should be asked for first.
     *
     * A resumed job whose only remaining stage is `render` completes here — no
     * session is opened, and the run costs nothing.
     */
    async begin(): Promise<{ opening: string; complete: boolean }> {
      // A resumed run picks the plan up where it actually stopped: every agent
      // stage whose artifact already satisfies its contract is skipped, so the
      // script is not rewritten to reach the frames. Engine stages are never
      // skipped — `check` re-runs, and the pre-render gate always opens, which
      // is the hole this replaces (seven resumed runs rendered a finished video
      // having passed no gate at all).
      while (index < plan.length) {
        const contract = plan[index];
        if (!contract?.instruct || contract.always || contract.validate(ctxFor()) !== null) break;
        // Built but not decided on: the run stopped while it was being asked.
        if (contract.look && !lookSettled(projectDir, plannedFrames(projectDir))) {
          onStage(contract.stage);
          if (!(await gate(contract, ""))) {
            started = true;
            return { opening: opening.join("\n\n"), complete: false };
          }
        }
        // Drawn, but only the person can say it is done.
        if (isWorldBuild(job)) {
          onStage(contract.stage);
          const said = lastWorldAnswer(job, contract.stage);
          if (said?.decision === "revise") send(`${changesAsked(contract, said.notes)} If they are made already, only check them.`);
          if (said?.decision === "revise" || (said?.decision !== "approve" && !(await gate(contract, "")))) {
            started = true;
            return { opening: opening.join("\n\n"), complete: false };
          }
        }
        log(`Stage "${contract.stage}" is already satisfied — skipping.`);
        onStageDone(contract.stage);
        index++;
      }
      const clear = await advanceEngineStages();
      if (clear) {
        const contract = plan[index];
        if (contract) await enter(contract);
        else finished = true;
      }
      started = true;
      return {
        opening: opening.join("\n\n"),
        complete: finished && opening.length === 0,
      };
    },

    get done(): boolean {
      return finished;
    },

    /** Called when the agent finishes a turn. */
    async onTurnEnd(turn: { ok: boolean; text: string }): Promise<void> {
      if (finished) return;
      const contract = plan[index];
      if (!contract) {
        finished = true;
        return;
      }
      gateSummary = turn.text || gateSummary;

      if (contract.instruct) {
        // An agent stage advances only once its artifact satisfies the contract.
        const problem = contract.validate(ctxFor());
        if (problem && !(await correct(contract, problem))) return;
        if ((contract.gateAfter || contract.look) && !(await gate(contract, gateSummary))) return;
        attempts.delete(contract.stage);
        onStageDone(contract.stage);
        index++;
      }
      // Whatever the agent was just asked to fix, an engine stage at the head of
      // the plan has to be *performed* again, not merely re-validated — a failed
      // `npm run check` is only cleared by running it.
      if (!(await advanceEngineStages())) return;

      if (plan[index]?.look && (!interactive() || lookSettled(projectDir, plannedFrames(projectDir)))) index++;
      const next = plan[index];
      if (!next) {
        finished = true;
        return;
      }
      await enter(next);
    },
  };
}

export async function runJob(job: Job): Promise<void> {
  // A render-only job shares the queue, the events and the cancel marker, but
  // none of the authoring machinery below it.
  if (job.kind === "render") return runRenderJob(job);
  if (job.pack) return runPackJob(job);
  /** It ends with a saved world, not a video. */
  const building = isWorldBuild(job);

  const abort = new AbortController();
  const log = (message: string) =>
    void appendEvent(job.id, { kind: "log", message });
  /** Something the person following along should see. */
  const note = (message: string) => void appendEvent(job.id, { kind: "note", message });

  // Set only when the engine has actually run `npm run check` and it passed.
  // It used to be inferred from a regex over the agent's Bash commands and then
  // forced true after any successful render, so "check: done" was not evidence.
  let checkRan = false;
  let activeStage: Stage | undefined;
  /** The session's running cost as of the last turn end. */
  let sessionCost = 0;
  /**
   * What this same job spent before it parked. A parked run continues under its
   * own id in a new session whose cost starts from zero, and writing that over
   * the record used to erase everything spent up to the question.
   */
  const spentBefore = { usd: job.costUsd ?? 0, turns: job.numTurns ?? 0 };
  /** Engine-run model spend outside the session (the visual judge). */
  let extraCost = 0;
  const stageCosts: Partial<Record<Stage, number>> = { ...job.stageCosts };
  let projectDir = path.join(PROJECTS_DIR, job.slug);
  let poller: NodeJS.Timeout | undefined;
  let steerPoller: NodeJS.Timeout | undefined;
  let clock: RunClock | undefined;
  let cancelled = false;
  let renderAtStart: string | null = null;
  /** Undo a revision's archive, so a failed one leaves a playable cut. */
  let restore: (() => Promise<void>) | null = null;
  // Set wherever the pipeline knows *why* it is about to throw. A timeout and a
  // cancellation both surface as an aborted session, and telling someone to
  // raise the wrong ceiling is worse than saying nothing.
  let failureKind: FailureKind | undefined;

  /** Tell the page why nothing is happening, or that it is again. */
  const setWaiting = async (waiting: Job["waiting"]) => {
    job.waiting = waiting;
    await updateJob(job.id, (j) => {
      j.waiting = waiting;
    });
  };

  const stop = () => {
    if (poller) clearInterval(poller);
    if (steerPoller) clearInterval(steerPoller);
    clock?.clear();
  };

  try {
    await clearCancel(job.id);
    // Left by a worker that died while this job was standing still.
    if (job.waiting) await setWaiting(undefined);
    if (!job.attempt) {
      job.attempt = 1;
      await updateJob(job.id, (j) => {
        j.attempt = 1;
      });
    }
    await appendEvent(job.id, {
      kind: "log",
      message:
        `Starting "${job.slug}" — ` +
        (building ? `a story world, with ${config.worldModel}` : `${job.spec.workflow}, ${job.spec.aspect}, ${formatLength(job.spec.seconds)}`) +
        (job.attempt > 1 ? ` (attempt ${job.attempt})` : ""),
    });

    clock = createRunClock(config.timeoutMs, () => {
      failureKind = "timeout";
      void appendEvent(job.id, {
        kind: "error",
        message: `Timed out after ${config.timeoutMs / 60_000} minutes of work`,
      });
      abort.abort();
    });

    const missing = missingTools() ?? (isDrawn(job.spec) && !blenderInstalled() ? NO_BLENDER : null);
    if (missing) {
      // A resumed run or a revision still has its work on disk, so it must stay
      // continuable once FFmpeg is there; only a fresh run has nothing to keep.
      failureKind = job.resume || job.appliedNotes?.length ? "unknown" : "scaffold";
      throw new Error(missing);
    }

    // Before anything is spent. A run that already brought its footage in can
    // carry on without the originals.
    const needed = neededClips(job, path.resolve(ROOT, job.projectDir));
    if (needed.length) {
      failureKind = "missing-clip";
      throw new Error(`An attached video has been moved, renamed or deleted. No longer there: ${needed.join(", ")}`);
    }
    const gone = missingClips(job.spec);
    if (gone.length) {
      await appendEvent(job.id, {
        kind: "note",
        message: `No longer there: ${gone.join(", ")}. Working from what is already in the project.`,
      });
    }

    let existing: string | undefined;
    if (job.resume) {
      projectDir = path.resolve(ROOT, job.projectDir);
      if (!fs.existsSync(projectDir)) {
        failureKind = "missing-project";
        throw new Error(
          `Cannot resume: ${job.projectDir} no longer exists. Start this run over instead.`,
        );
      }
      existing = describeExisting(projectDir);
      await appendEvent(job.id, {
        kind: "log",
        message: `Resuming ${job.projectDir} — reusing:\n${existing}`,
      });
      // A revision carries its settings change as a note; a continuation has
      // no notes, so the change goes with what is on disk.
      if (job.settingsChanged?.length && !job.appliedNotes?.length) {
        existing +=
          `\n\n**The settings changed for this attempt:** ${job.settingsChanged.join("; ")}. ` +
          "Work to the new settings above — the work on disk was made for the old " +
          "ones, so change it where it no longer fits (frame durations to the new " +
          "length, for one) and keep the rest.";
        await appendEvent(job.id, {
          kind: "note",
          message: `Settings changed: ${job.settingsChanged.join("; ")}`,
        });
      }

      if (job.appliedNotes?.length) {
        const current = findRender(projectDir);
        const previousVersion = await versionOnDisk(job, projectDir);
        const archived = await archiveRender(projectDir, previousVersion);
        if (archived && current) {
          const previousPath = job.revisionOf
            ? (await getJob(job.revisionOf))?.videoPath
            : undefined;
          // Undone if this revision never renders, so a failed one does not
          // leave the project with no current cut.
          restore = async () => {
            try {
              await fsp.rename(archived, current);
            } catch {
              return;
            }
            if (job.revisionOf) {
              await updateJob(job.revisionOf, (parent) => {
                parent.videoPath = previousPath;
              });
            }
          };
          if (job.revisionOf) {
            // Point the job being revised at its own archived copy so its page
            // keeps playing the version it actually produced.
            await updateJob(job.revisionOf, (parent) => {
              parent.videoPath = rel(archived);
            });
          }
          await appendEvent(job.id, {
            kind: "log",
            message: `Kept v${previousVersion} at ${rel(archived)}`,
          });
        }
      }
    } else {
      try {
        projectDir = building ? await scaffoldWorld(job) : await scaffold(job, log, abort.signal);
      } catch (err) {
        // Only a genuine scaffold problem — a cancel or timeout that aborted
        // the CLI mid-run keeps whichever kind set the abort.
        failureKind ??= cancelled ? undefined : "scaffold";
        throw err;
      }
    }
    await updateJob(job.id, (j) => {
      j.slug = job.slug;
      j.projectDir = rel(projectDir);
    });
    // The length may have been settled while this run was parked, or changed for
    // this attempt; the brief on disk has to say the same.
    syncBriefLength(projectDir, job.spec.seconds);
    writePronunciations(projectDir, job.spec.kit);
    placeLogo(projectDir, job.spec.kit?.logo);
    placeCharacterKit(projectDir, job.spec);
    placeCharacter(projectDir, job.spec);
    placeStory(projectDir, job.spec);
    if (!building) placePast(projectDir, job.spec);
    writeDemoPolicy(projectDir, job.spec);
    await closeEditorForRun(projectDir, log);
    // A revision is told about every hand edit in its prompt, so none is left
    // for its gates to report again.
    if (job.appliedNotes?.length) markEditsReported(projectDir);
    renderAtStart = renderStamp(findRender(projectDir));
    await syncStages(job, projectDir, checkRan, activeStage as Stage | undefined);

    // Poll the project directory for progress and honour cancellation. The
    // agent's own narration is logged separately; this is the source of truth.
    poller = setInterval(() => {
      if (isCancelRequested(job.id) && !cancelled) {
        cancelled = true;
        void appendEvent(job.id, { kind: "log", message: "Cancellation requested" });
        abort.abort();
      }
      void syncStages(job, projectDir, checkRan, activeStage);
      // The person may have left and switched it to automatic.
      void getJob(job.id).then((now) => {
        if (now?.interactive === false) job.interactive = false;
      });
    }, config.pollMs);

    const interactive = job.interactive ?? job.spec.interactive ?? false;
    const ctx: InteractContext = {
      signal: abort.signal,
      abort: () => abort.abort(),
      parked: null,
      clock,
      name: titleOf(job),
      length: () => job.spec.seconds,
      onLength: (seconds) => {
        job.spec.seconds = seconds;
        syncBriefLength(projectDir, seconds);
      },
    };
    const input = new InputStream();

    // Deliver steering notes at the next turn boundary. They are ordinary user
    // messages, so the agent treats them as direction rather than as data.
    let steerCursor = 0;
    steerPoller = setInterval(() => {
      void readSteer(job.id, steerCursor).then(({ notes, nextByte }) => {
        steerCursor = nextByte;
        for (const note of notes) {
          void appendEvent(job.id, { kind: "steer", message: note });
          input.push(`A note from the person ${building ? "you are making this for" : "commissioning this video"}:\n\n${note}`);
        }
      });
    }, 2000);

    // The engine walks the workflow plan; the agent is asked for one stage at a
    // time and cannot skip ahead, because the next instruction is not sent
    // until the current stage's artifact passes its validator.
    //
    // A revision walks a shorter plan: the video exists and specific things
    // about it are to change, so it is asked for those, then checked and
    // rendered by the engine like any other run.
    const revising = Boolean(job.appliedNotes?.length);
    const driver = createStageDriver({
      job,
      plan: building ? worldPlan(job) : revising ? revisionPlan(job) : undefined,
      projectDir,
      input,
      interactive,
      ctx,
      signal: abort.signal,
      log,
      onStage: (stage) => {
        activeStage = stage;
      },
      onStageDone: (stage) => {
        if (stage === "check") checkRan = true;
        if (stage === "script" && !job.title) {
          const title = readTitle(projectDir, job.slug);
          if (title) {
            job.title = title;
            void updateJob(job.id, (j) => void (j.title ??= title));
          }
        }
      },
      onExtraCost: (stage, usd) => {
        extraCost += usd;
        stageCosts[stage] = (stageCosts[stage] ?? 0) + usd;
      },
    });

    // Attribute each turn's spend to the stage it worked on, and write the
    // running total to the job every turn — a run that dies mid-way (a worker
    // restart, a timeout) otherwise records nothing at all.
    /** When the connection was lost, while it still is. */
    let lostAt: number | null = null;
    /** When the plan's usage limit was reached, while it still is. */
    let limitedAt: number | null = null;
    const maxUsd = Math.min(job.spec.maxUsd ?? config.maxBudgetUsd, config.maxBudgetUsd);
    const onTurnEnd = async (turn: TurnEnd) => {
      const stage = activeStage;
      const delta = Math.max(0, turn.costUsd - sessionCost);
      sessionCost = Math.max(sessionCost, turn.costUsd);
      if (stage && delta) stageCosts[stage] = (stageCosts[stage] ?? 0) + delta;
      try {
        if (turn.overBudget) {
          failureKind = "budget";
          throw new Error(`Reached the $${maxUsd} spending limit.`);
        }
        if (isUsageLimit(turn.text)) {
          await waitOutLimit(turn.text);
          return;
        }
        if (!isOutage(turn.text)) {
          lostAt = null;
          limitedAt = null;
          await driver.onTurnEnd(turn);
          return;
        }
        // Not the agent's doing, so it costs the stage no attempt and the run
        // no working time.
        lostAt ??= Date.now();
        note("The connection to the AI was lost. Waiting for it to come back; nothing is lost.");
        clock?.pause();
        await setWaiting({ for: "connection" });
        const back = await waitOutOutage(lostAt, abort.signal).finally(() => {
          clock?.resume();
          return setWaiting(undefined);
        });
        if (abort.signal.aborted) return;
        if (!back) {
          failureKind = "agent";
          throw new Error("The connection to the AI did not come back within 3 hours.");
        }
        note("The connection is back. Carrying on.");
        input.push("The connection dropped and is back. Carry on from where you stopped.");
      } finally {
        // Also when the driver throws (a failed stage, a park): that is
        // exactly the run whose spend would otherwise go unrecorded.
        await updateJob(job.id, (j) => {
          j.costUsd = spentBefore.usd + sessionCost + extraCost;
          j.stageCosts = { ...stageCosts };
        });
      }
    };

    /** Stand still until the plan's limit resets, then pick the work up again. */
    const waitOutLimit = async (text: string) => {
      limitedAt ??= Date.now();
      const { at, known } = resumeAt(text);
      if (at - limitedAt > MAX_LIMIT_WAIT_MS) {
        failureKind = "limit";
        throw new Error(text.trim());
      }
      const until = new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const when = known ? `It carries on by itself at ${until}.` : `It tries again at ${until}.`;
      note(`Your Claude plan reached its usage limit, so ${building ? "this" : "this video"} is paused. ${when} Nothing is lost.`);
      notify({ title: `${titleOf(job)} is paused`, body: `Your Claude plan reached its usage limit. ${when}` });
      clock?.pause();
      await setWaiting({ for: "limit", until: new Date(at).toISOString() });
      const back = await waitUntil(at, abort.signal).finally(() => {
        clock?.resume();
        return setWaiting(undefined);
      });
      if (!back) return;
      note("The usage limit has reset. Carrying on.");
      input.push(
        "You were cut off by a usage limit, which has reset. Carry on from where you stopped, and " +
          "finish what you had left to do, including anything you had noted to fix. " +
          "Start again any helper that was cut off before it finished.",
      );
    };

    const start = await driver.begin();

    if (start.complete) {
      await appendEvent(job.id, {
        kind: "log",
        message: "Every stage was already satisfied — no authoring session needed.",
      });
    }

    const session = start.complete
      ? { ok: true, text: "", costUsd: 0, numTurns: 0, sessionId: undefined }
      : await runAuthoringSession({
          projectDir,
          // What it spent before it parked counts towards the same limit.
          maxUsd: Math.max(0.05, maxUsd - spentBefore.usd),
          ...(building ? { use: { model: config.worldModel, effort: config.worldEffort, skills: [] } } : {}),
          prompt: [
            building ? buildWorldPrompt(job, projectDir, describeDecisions(job)) : buildAgentPrompt(
              job.spec,
              job.slug,
              existing,
              interactive,
              describeDecisions(job),
              job.appliedNotes?.length
                ? {
                    notes: [
                      buildRevision(job.appliedNotes),
                      describeEdits(readLedger(projectDir).records.filter((r) => r.files.length)),
                    ]
                      .filter(Boolean)
                      .join("\n\n"),
                    version: job.version ?? 2,
                  }
                : undefined,
            ),
            start.opening,
          ]
            .filter(Boolean)
            .join("\n\n---\n\n"),
          abortController: abort,
          interact: interactive ? { jobId: job.id, ctx } : undefined,
          input,
          onTurnEnd,
          handlers: {
            onText: (text) => {
              // Said better by the note the pause writes.
              if (!isUsageLimit(text)) void appendEvent(job.id, { kind: "say", message: text });
            },
            onToolCall: ({ name, summary }) => {
              void appendEvent(job.id, {
                kind: "tool",
                message: summary ? `${name} — ${summary}` : name,
                data: { tool: name },
              });
            },
          },
        });
    clearInterval(steerPoller);
    steerPoller = undefined;

    if (ctx.parked) throw new Parked(ctx.parked);
    if (cancelled || isCancelRequested(job.id)) throw new Cancelled();

    const totalCost = session.costUsd + extraCost;
    await updateJob(job.id, (j) => {
      j.costUsd = spentBefore.usd + totalCost;
      j.numTurns = spentBefore.turns + session.numTurns;
      j.sessionId = session.sessionId;
      if (Object.keys(stageCosts).length) j.stageCosts = { ...stageCosts };
    });
    const breakdown = Object.entries(stageCosts)
      .filter(([, usd]) => (usd ?? 0) >= 0.005)
      .map(([stage, usd]) => `${stage} $${(usd ?? 0).toFixed(2)}`)
      .join(", ");
    await appendEvent(job.id, {
      kind: "usage",
      message:
        `Session finished — ${session.numTurns} turns, $${totalCost.toFixed(2)}` +
        (extraCost ? ` (including $${extraCost.toFixed(2)} of visual review)` : "") +
        (spentBefore.usd ? `; $${(spentBefore.usd + totalCost).toFixed(2)} for the run so far` : "") +
        (breakdown ? `. By stage: ${breakdown}` : ""),
      data: { costUsd: totalCost, numTurns: session.numTurns, stageCosts },
    });
    if (building) {
      if (!driver.done) {
        failureKind ??= "agent";
        throw new Error(session.error ?? "The session ended before the designs were approved.");
      }
      if (job.spec.characterOnly) {
        // The machine is working, not an agent that may be stuck.
        clock?.pause();
        await drawLooks(projectDir, abort.signal);
        if (cancelled || isCancelRequested(job.id)) throw new Cancelled();
      }
      const saved = saveWorld(projectDir, { edit: true });
      if (!saved) throw new Error("The designs could not be saved: `world/` has a problem.");
      await updateJob(job.id, (j) => {
        j.savedWorld = saved;
        const [one] = job.spec.add ? addedDesigns(projectDir) : [];
        if (one) j.title = `${saved.name}: ${one.name.replace(/[_-]/g, " ").replace(/^./, (c) => c.toUpperCase())}`;
        else if (job.spec.world?.id !== saved.id) j.title = saved.name;
      });
      if (job.spec.characterOnly) {
        await drawPacks(projectDir, saved.id, peopleOf(path.join(projectDir, WORLD_DIR)), abort.signal, note);
        if (cancelled || isCancelRequested(job.id)) throw new Cancelled();
      }
      checkRan = true;
      await syncStages(job, projectDir, true);
      await updateJob(job.id, (j) => {
        j.status = "succeeded";
        j.finishedAt = new Date().toISOString();
        j.error = undefined;
        j.failure = undefined;
      });
      note(`${saved.name} is saved in Story worlds.`);
      return;
    }
    // The plan renders as its last stage, so normally there is nothing to do
    // here. The mp4 that was already on disk does not count: a resumed run
    // whose session dies without rendering would otherwise find the previous
    // attempt's file and be written down as succeeded carrying a video it did
    // not make.
    let output = findRender(projectDir);
    if (output && renderStamp(output) === renderAtStart) output = null;
    if (!output) {
      if (!session.ok) {
        failureKind ??= "agent";
        throw new Error(session.error ?? "agent session failed before rendering");
      }
      // A session that ended with the plan unfinished did not pass the gates.
      // On an interactive job that is a failure, not something to paper over by
      // rendering anyway — the whole point of the pre-render gate is that
      // nothing reaches an mp4 without sign-off. A revision's plan and an
      // unattended job have no gate to skip, so both may still be salvaged.
      if (interactive && job.interactive !== false && !revising && !driver.done) {
        failureKind ??= "agent";
        throw new Error(
          "The session ended before the workflow reached the render gate. " +
            "Continue the run to pick it up from the stage it stopped on.",
        );
      }
      await appendEvent(job.id, {
        kind: "log",
        message: "No render found — rendering with the local driver",
      });
      const result = await renderVideo(projectDir, job.spec, log, abort.signal);
      if (!result.ok) {
        failureKind ??= "render";
        throw new Error(result.error ?? "render failed");
      }
      output = result.output ?? null;
    }

    // A revision's plan checks before it renders. One whose session ended early
    // is salvaged by the render above without that check, so run it on the cut
    // that was rendered: a pass is evidence, a failure is reported, not fatal —
    // the person already has the video and can ask for another revision.
    if (revising && !checkRan && !cancelled) {
      const result = await runCheck(projectDir, {
        captions: captionPlace(job.spec),
        signal: abort.signal,
        log,
      });
      if (result.ok) checkRan = true;
      else {
        const counts = result.report
          ? `${result.report.errors} error(s), ${result.report.warnings} warning(s)`
          : "no readable report";
        log(
          `The revised cut rendered, but the platform's check does not pass on it (${counts}). ` +
            "Ask for another revision to fix it:\n\n" +
            result.detail.split("\n\nFix every file listed")[0],
        );
      }
    }

    restore = null;
    await syncStages(job, projectDir, checkRan);
    await updateJob(job.id, (j) => {
      j.status = "succeeded";
      j.finishedAt = new Date().toISOString();
      j.videoPath = output ? rel(output) : undefined;
      j.error = undefined;
      j.failure = undefined;
    });
    await appendEvent(job.id, {
      kind: "log",
      message: `Done — ${output ? rel(output) : "no output"}`,
    });
  } catch (err) {
    // A stage that could not satisfy its contract is an agent failure, and it
    // knows exactly which stage stopped the run.
    if (err instanceof StageFailed) {
      failureKind ??= "agent";
      activeStage = err.stage;
    }
    if (err instanceof Parked) {
      await syncStages(job, projectDir, checkRan, activeStage);
      await updateJob(job.id, (j) => {
        j.status = "awaiting-input";
        j.pending = err.interaction;
        j.projectDir = rel(projectDir);
        // Parking is not a failure; a stale one would show a red card on a job
        // that is merely waiting for an answer.
        j.error = undefined;
        j.failure = undefined;
      });
      await appendEvent(job.id, {
        kind: "note",
        message:
          "Parked awaiting your answer — the worker has moved on. " +
          "Answering on the job page continues this run from where it stopped.",
      });
      // The answer may have landed while this was being written.
      if (await requeueAnswered(job.id)) {
        await appendEvent(job.id, { kind: "note", message: "Your answer arrived — continuing." });
      }
      return;
    }
    if (restore) {
      await restore();
      await appendEvent(job.id, {
        kind: "log",
        message: "Put the previous cut back — this project still has a playable video.",
      });
    }
    await recordStop(job, err, {
      projectDir,
      cancelled,
      failureKind,
      stage: activeStage,
      renderAtStart,
    });
  } finally {
    stop();
    await clearCancel(job.id);
  }
}
