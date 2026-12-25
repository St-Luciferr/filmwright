import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DATA_DIR, JOBS_DIR, PROJECTS_DIR, ROOT } from "./config";
import { decidedLength } from "./length";
import {
  STAGES,
  type Interaction,
  type InteractionAnswer,
  type Job,
  type JobEvent,
  type RevisionNote,
  type StageState,
} from "./types";

const jobDir = (id: string) => path.join(JOBS_DIR, id);
const jobFile = (id: string) => path.join(jobDir(id), "job.json");
const eventsFile = (id: string) => path.join(jobDir(id), "events.ndjson");

export const emptyStages = (): StageState[] =>
  STAGES.map((stage) => ({ stage, status: "pending" }));

/**
 * Write via a temp file + rename so a reader never observes a half-written job.
 * Same-directory rename is atomic on every filesystem we care about.
 */
async function writeAtomic(file: string, body: string): Promise<void> {
  // Unique per call, not just per process: the studio serves concurrent
  // requests from one process, so a pid-keyed temp path lets two writers
  // clobber each other's file and one rename fail with ENOENT.
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  await fsp.writeFile(tmp, body, "utf8");
  await fsp.rename(tmp, file);
}

export async function saveJob(job: Job): Promise<Job> {
  await fsp.mkdir(jobDir(job.id), { recursive: true });
  await writeAtomic(jobFile(job.id), `${JSON.stringify(job, null, 2)}\n`);
  return job;
}

export async function getJob(id: string): Promise<Job | null> {
  try {
    return JSON.parse(await fsp.readFile(jobFile(id), "utf8")) as Job;
  } catch {
    return null;
  }
}

/** How long a job's lock may be held before it is taken to be abandoned. */
const LOCK_STALE_MS = 10_000;
/** The writers in this process, one chain per job. */
const writers = new Map<string, Promise<unknown>>();

/**
 * Run `fn` as the only writer of this job, across processes.
 *
 * `job.json` has many writers: the worker's progress poll, its spend updates and
 * its questions all run on their own timers, and the studio writes answers,
 * notes and cancellations from another process. Each is a read, a change and a
 * write, so two that overlapped used to lose one of the changes — a question
 * that never reached the page, a cost that went back to an older number.
 *
 * Within a process the chain orders them; between processes a `wx` lock file
 * does. A lock left by a dead process, or older than any write could take, is
 * removed. If the lock cannot be had at all the write goes ahead anyway: losing
 * a run's outcome because of a stuck lock would be worse than the race.
 */
async function withJobLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const previous = writers.get(id) ?? Promise.resolve();
  const mine = previous.catch(() => {}).then(async () => {
    const file = path.join(jobDir(id), "job.lock");
    const token = `${process.pid}:${randomUUID()}`;
    let held = false;
    for (const deadline = Date.now() + LOCK_STALE_MS + 1_000; Date.now() < deadline; ) {
      try {
        await fsp.writeFile(file, token, { flag: "wx" });
        held = true;
        break;
      } catch (err) {
        // No job directory: there is nothing to lock, and nothing to write.
        if ((err as NodeJS.ErrnoException).code === "ENOENT") break;
      }
      try {
        const pid = Number((await fsp.readFile(file, "utf8")).split(":")[0]);
        const age = Date.now() - (await fsp.stat(file)).mtimeMs;
        if ((pid && !isProcessAlive(pid)) || age > LOCK_STALE_MS) {
          await fsp.rm(file, { force: true });
          continue;
        }
      } catch {
        continue; // released between the two calls
      }
      await new Promise((r) => setTimeout(r, 5));
    }
    try {
      return await fn();
    } finally {
      // Only our own: a lock taken over from us belongs to someone else now.
      if (held && (await fsp.readFile(file, "utf8").catch(() => "")) === token) {
        await fsp.rm(file, { force: true });
      }
    }
  });
  writers.set(id, mine);
  try {
    return await mine;
  } finally {
    if (writers.get(id) === mine) writers.delete(id);
  }
}

/**
 * Read-modify-write a job, one writer at a time.
 *
 * `mutate` sees the record as it is *now*, not as the caller last read it, so a
 * change that depends on the job's state must test that state here. Returning
 * `UNCHANGED` leaves the record alone, and `updateJob` returns null. (A symbol
 * and not `false`, which `(j) => (j.interactive = false)` returns by accident.)
 */
export const UNCHANGED = Symbol("unchanged");

export async function updateJob(
  id: string,
  mutate: (job: Job) => unknown,
): Promise<Job | null> {
  return withJobLock(id, async () => {
    const job = await getJob(id);
    if (!job || mutate(job) === UNCHANGED) return null;
    return saveJob(job);
  });
}

export async function listJobs(): Promise<Job[]> {
  let ids: string[];
  try {
    ids = await fsp.readdir(JOBS_DIR);
  } catch {
    return [];
  }
  const jobs = await Promise.all(ids.map((id) => getJob(id)));
  return jobs
    .filter((j): j is Job => j !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function appendEvent(
  id: string,
  event: Omit<JobEvent, "at">,
): Promise<void> {
  await fsp.mkdir(jobDir(id), { recursive: true });
  const line = `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`;
  await fsp.appendFile(eventsFile(id), line, "utf8");
}

/**
 * Read events from a byte offset. The offset lets an SSE stream tail the log
 * without re-sending history or holding the whole file in memory.
 */
export async function readEvents(
  id: string,
  fromByte = 0,
): Promise<{ events: JobEvent[]; nextByte: number }> {
  const file = eventsFile(id);
  let size: number;
  try {
    size = (await fsp.stat(file)).size;
  } catch {
    return { events: [], nextByte: 0 };
  }
  // The file is append-only; a smaller size means it was reset, so start over.
  const start = fromByte > size ? 0 : fromByte;
  if (start === size) return { events: [], nextByte: size };

  const handle = await fsp.open(file, "r");
  try {
    const buf = Buffer.alloc(size - start);
    await handle.read(buf, 0, buf.length, start);
    const text = buf.toString("utf8");
    // A trailing partial line means a concurrent append is mid-flight. Stop at
    // the last newline and report that as the next offset.
    const lastNewline = text.lastIndexOf("\n");
    if (lastNewline === -1) return { events: [], nextByte: start };
    const complete = text.slice(0, lastNewline);
    const events = complete
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as JobEvent];
        } catch {
          return [];
        }
      });
    return {
      events,
      nextByte: start + Buffer.byteLength(complete, "utf8") + 1,
    };
  } finally {
    await handle.close();
  }
}

/**
 * Claim the oldest queued job. Returns null when the queue is empty.
 *
 * The status is tested again under the job's lock: it may have been cancelled,
 * or taken by a second worker, since the list was read.
 */
export async function claimNextJob(): Promise<Job | null> {
  const queued = (await listJobs())
    .filter((j) => j.status === "queued" && !(j.startAfter && Date.parse(j.startAfter) > Date.now()))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const next of queued) {
    const claimed = await updateJob(next.id, (job) => {
      if (job.status !== "queued") return UNCHANGED;
      job.status = "running";
      job.startedAt = new Date().toISOString();
    });
    if (claimed) return claimed;
  }
  return null;
}

/**
 * Stop a job, whatever it is doing. Returns null when it has already settled.
 *
 * A queued or parked job has no worker to signal, so it is retired here. The
 * test and the write share one lock, so a job claimed at the same moment is
 * signalled instead of being marked cancelled while it runs.
 */
export async function cancelJob(id: string): Promise<{ job: Job; signalled: boolean } | null> {
  const retired = await updateJob(id, (job) => {
    if (job.status !== "queued" && job.status !== "awaiting-input") return UNCHANGED;
    job.status = "cancelled";
    job.pending = undefined;
    job.finishedAt = new Date().toISOString();
  });
  if (retired) return { job: retired, signalled: false };
  const job = await getJob(id);
  if (job?.status !== "running") return null;
  await requestCancel(id);
  return { job, signalled: true };
}

/** Cancellation is cooperative: the worker polls this flag between steps. */
export async function requestCancel(id: string): Promise<void> {
  await fsp.mkdir(jobDir(id), { recursive: true });
  await fsp.writeFile(path.join(jobDir(id), "cancel"), "", "utf8");
}

export function isCancelRequested(id: string): boolean {
  return fs.existsSync(path.join(jobDir(id), "cancel"));
}

export async function clearCancel(id: string): Promise<void> {
  await fsp.rm(path.join(jobDir(id), "cancel"), { force: true });
}

export const abs = (relative: string): string => path.join(ROOT, relative);

/**
 * Record that a failed run has been retried.
 *
 * The link is what stops the same failure being retried twice from two open
 * tabs, and it lets the failed run's page point at where the work continued.
 */
export async function markRetried(
  parentId: string,
  childId: string,
): Promise<void> {
  await updateJob(parentId, (job) => {
    job.retriedBy = childId;
  });
}

/** Is a process still around? EPERM means yes, owned by someone else. */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

const claimsDir = path.join(DATA_DIR, "claims");
const claimFile = (key: string) =>
  path.join(claimsDir, `${createHash("sha1").update(key).digest("hex").slice(0, 16)}.claim`);

/**
 * How long a claim outlives the process that took it.
 *
 * Queueing a job is milliseconds of work, so a minute is generous. The pid
 * check below usually settles it sooner; this is the backstop for a pid that
 * has been recycled onto a different process.
 */
const CLAIM_STALE_MS = 60_000;

type Held = { pid: number; at: string };

/**
 * Take an exclusive claim on one operation, across processes.
 *
 * `wx` fails when the file exists, which is the only check-and-set the
 * filesystem gives us for free. Without it two clicks on Continue — or the
 * studio and `npm run requeue` at once — both pass the "is this already
 * queued?" test and both queue a run, because that test is a read followed by
 * a write.
 *
 * The claim records who holds it and since when, so a studio killed mid-queue
 * cannot lock an operation out forever: the next caller sees a dead pid, or an
 * expired timestamp, and takes it over. A claim that could only be cleared by
 * hand-deleting an undocumented file would be worse than the race it prevents.
 */
/** Is this claim's holder gone, or the claim past its expiry? */
function heldButDead(held: Held): boolean {
  const age = Date.now() - new Date(held.at).getTime();
  // Our own pid counts as alive: the studio is one process serving concurrent
  // requests, which is the case this claim exists for, and excluding ourselves
  // would let a second request steal the claim its sibling holds.
  return !(isProcessAlive(held.pid) && age < CLAIM_STALE_MS);
}

async function readClaim(file: string): Promise<Held | null> {
  try {
    return JSON.parse(await fsp.readFile(file, "utf8")) as Held;
  } catch {
    return null;
  }
}

export async function claim(key: string): Promise<boolean> {
  await fsp.mkdir(claimsDir, { recursive: true });
  const file = claimFile(key);
  const lock = `${file}.lock`;
  const mine = () => JSON.stringify({ pid: process.pid, at: new Date().toISOString() });

  // A few attempts, because a claim can be *released* between our create and
  // our read — that leaves the slot free, and retrying takes the fast path.
  for (let attempt = 0; attempt < 5; attempt++) {
    // Fast path: create the claim if the slot is empty. `wx` is atomic, so at
    // most one racer wins an uncontended claim outright.
    try {
      await fsp.writeFile(file, mine(), { flag: "wx" });
      return true;
    } catch {
      // Held — read on.
    }

    const held = await readClaim(file);
    if (!held) continue; // vanished between create and read; try the fast path again
    if (!heldButDead(held)) return false; // a live, recent holder owns it

    // Taking over a stale claim must be serialized, or two racers that both saw
    // it stale would both overwrite it and both believe they won. `mkdir` is
    // atomic; whoever creates the lock directory performs the takeover alone.
    if (!(await acquireTakeoverLock(lock))) return false;
    try {
      // Re-read under the lock: the real holder may have refreshed the claim
      // (or another racer taken it over) while we waited.
      const current = await readClaim(file);
      if (current && !heldButDead(current)) return false;
      await fsp.writeFile(file, mine()); // we hold the lock; overwrite the stale file
      return true;
    } finally {
      await fsp.rm(lock, { recursive: true, force: true });
    }
  }
  return false;
}

/**
 * Enter the takeover critical section, or decline.
 *
 * The lock is a directory because `mkdir` is the atomic create the filesystem
 * offers. A holder that crashed inside the section (between taking the lock and
 * releasing it — a read and a write) would strand it, so a lock whose own
 * marker names a dead process, or that is simply too old, is recovered. That
 * recovery has a hair-thin double-entry window, closed in practice by the
 * re-read the caller does inside the section.
 */
async function acquireTakeoverLock(lock: string): Promise<boolean> {
  const owner = path.join(lock, "owner");
  try {
    await fsp.mkdir(lock);
    await fsp.writeFile(owner, String(process.pid));
    return true;
  } catch {
    // Held.
  }
  try {
    const pid = Number(await fsp.readFile(owner, "utf8"));
    const age = Date.now() - (await fsp.stat(lock)).mtimeMs;
    if ((Number.isFinite(pid) && !isProcessAlive(pid)) || age > 10_000) {
      await fsp.rm(lock, { recursive: true, force: true });
      await fsp.mkdir(lock);
      await fsp.writeFile(owner, String(process.pid));
      return true;
    }
  } catch {
    // Lost the recovery race, or the lock changed under us.
  }
  return false;
}

export async function releaseClaim(key: string): Promise<void> {
  await fsp.rm(claimFile(key), { force: true });
}

/** One project can have one run queued at a time, whichever route queues it. */
export const queueClaimKey = (projectDir: string) => `queue:${projectDir}`;

// ── interaction: the worker asks, the web app answers ───────────────────────
//
// The worker and the studio are separate processes, so a blocking question is
// passed through the same job directory everything else uses: the worker writes
// `pending` onto the job and polls for an answer file the API route drops in.

const answerFile = (jobId: string, interactionId: string) =>
  path.join(jobDir(jobId), "answers", `${interactionId}.json`);

export async function setPending(
  jobId: string,
  interaction: Interaction,
): Promise<void> {
  await updateJob(jobId, (job) => {
    job.pending = interaction;
  });
  await appendEvent(jobId, {
    kind: "ask",
    message:
      interaction.kind === "question"
        ? (interaction.questions?.[0]?.question ?? "The agent has a question")
        : `Review ${interaction.stage ?? "this step"} before continuing`,
    data: { interaction },
  });
}

export async function clearPending(jobId: string): Promise<void> {
  await updateJob(jobId, (job) => {
    job.pending = undefined;
  });
}

export async function writeAnswer(
  jobId: string,
  answer: InteractionAnswer,
): Promise<void> {
  await fsp.mkdir(path.join(jobDir(jobId), "answers"), { recursive: true });
  await writeAtomic(
    answerFile(jobId, answer.id),
    `${JSON.stringify(answer, null, 2)}\n`,
  );
}

export async function readAnswer(
  jobId: string,
  interactionId: string,
): Promise<InteractionAnswer | null> {
  try {
    return JSON.parse(
      await fsp.readFile(answerFile(jobId, interactionId), "utf8"),
    ) as InteractionAnswer;
  } catch {
    return null;
  }
}

/** Move an answered interaction into the record, and apply what it settled. */
function settle(job: Job, interaction: Interaction, answer: InteractionAnswer): void {
  job.answered = [...(job.answered ?? []), { interaction, answer }];
  job.pending = undefined;
  const seconds = decidedLength(interaction, answer);
  if (seconds !== null) job.spec.seconds = seconds;
}

/** Record a resolved interaction so a resumed run is not asked it again. */
export async function recordAnswered(
  jobId: string,
  interaction: Interaction,
  answer: InteractionAnswer,
): Promise<Job | null> {
  return updateJob(jobId, (job) => settle(job, interaction, answer));
}

/**
 * Put a parked job back on the queue if its question has been answered.
 *
 * Called by both sides — the studio after writing an answer, the worker after
 * parking — because either may be first. An answer sent in the second a run was
 * parking used to be written for a session that was already gone, leaving the
 * job waiting for an answer it had been given.
 */
export async function requeueAnswered(jobId: string): Promise<boolean> {
  const pending = (await getJob(jobId))?.pending;
  const answer = pending && (await readAnswer(jobId, pending.id));
  if (!pending || !answer) return false;
  const requeued = await updateJob(jobId, (job) => {
    if (job.status !== "awaiting-input" || job.pending?.id !== pending.id) return UNCHANGED;
    settle(job, pending, answer);
    job.status = "queued";
    job.resume = true;
    job.error = undefined;
    job.finishedAt = undefined;
  });
  return Boolean(requeued);
}

// ── presence: is anybody actually looking at this job? ─────────────────────
//
// A blocking question is only worth waiting on if someone is there to answer
// it. The studio's event stream touches this file while a job page is open, so
// the worker can tell an attended run from an unattended one and pick its
// grace period accordingly.

const viewerFile = (jobId: string) => path.join(jobDir(jobId), "viewer");

export async function touchViewer(jobId: string): Promise<void> {
  const now = new Date();
  try {
    await fsp.utimes(viewerFile(jobId), now, now);
  } catch {
    // First touch for this job, or the directory is gone with it.
    try {
      await fsp.mkdir(jobDir(jobId), { recursive: true });
      await fsp.writeFile(viewerFile(jobId), "", "utf8");
    } catch {
      // Presence is an optimisation; never fail a request over it.
    }
  }
}

/** Whether the job page was open within `withinMs`. */
export async function viewerActiveWithin(
  jobId: string,
  withinMs: number,
): Promise<boolean> {
  try {
    const { mtimeMs } = await fsp.stat(viewerFile(jobId));
    return Date.now() - mtimeMs <= withinMs;
  } catch {
    return false;
  }
}

// ── steering: non-blocking notes typed while a run is in flight ─────────────

const steerFile = (jobId: string) => path.join(jobDir(jobId), "steer.ndjson");

export async function pushSteer(jobId: string, text: string): Promise<void> {
  await fsp.mkdir(jobDir(jobId), { recursive: true });
  await fsp.appendFile(
    steerFile(jobId),
    `${JSON.stringify({ at: new Date().toISOString(), text })}\n`,
    "utf8",
  );
}

/** Read steering notes appended since `fromByte`. */
export async function readSteer(
  jobId: string,
  fromByte = 0,
): Promise<{ notes: string[]; nextByte: number }> {
  const file = steerFile(jobId);
  let size: number;
  try {
    size = (await fsp.stat(file)).size;
  } catch {
    return { notes: [], nextByte: 0 };
  }
  const start = fromByte > size ? 0 : fromByte;
  if (start === size) return { notes: [], nextByte: size };

  const handle = await fsp.open(file, "r");
  try {
    const buf = Buffer.alloc(size - start);
    await handle.read(buf, 0, buf.length, start);
    const text = buf.toString("utf8");
    const lastNewline = text.lastIndexOf("\n");
    if (lastNewline === -1) return { notes: [], nextByte: start };
    const complete = text.slice(0, lastNewline);
    const notes = complete
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [(JSON.parse(line) as { text: string }).text];
        } catch {
          return [];
        }
      });
    return {
      notes,
      nextByte: start + Buffer.byteLength(complete, "utf8") + 1,
    };
  } finally {
    await handle.close();
  }
}

// ── revision notes on a finished render ────────────────────────────────────

export async function addNote(
  jobId: string,
  note: RevisionNote,
): Promise<Job | null> {
  return updateJob(jobId, (job) => {
    job.notes = [...(job.notes ?? []), note];
  });
}

export async function removeNote(
  jobId: string,
  noteId: string,
): Promise<Job | null> {
  return updateJob(jobId, (job) => {
    job.notes = (job.notes ?? []).filter((n) => n.id !== noteId);
  });
}

/** Every job that has rendered from the same project directory, oldest first. */
export async function versionsOf(job: Job): Promise<Job[]> {
  const all = await listJobs();
  return all
    .filter((j) => j.projectDir === job.projectDir && j.videoPath)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

// ── deletion ────────────────────────────────────────────────────────────────

/** A run that is on the queue or in flight must not be deleted out from under the worker. */
const LIVE_STATUSES = new Set<Job["status"]>(["queued", "running", "awaiting-input"]);

export class DeleteRefused extends Error {}

/** A project path that resolves outside `projects/`. */
export class ProjectPathRefused extends Error {}

export type ConfinedPath =
  | { ok: true; file: string }
  | { ok: false; reason: "outside" | "missing" };

/**
 * Resolve `relative` under `root`, following symlinks, refusing anything that
 * ends up outside.
 *
 * The lexical check alone is not enough: `path.resolve` collapses `..` but
 * knows nothing about links, so a symlink inside a project directory pointing
 * at `~/.ssh` passes it. The agent writes freely inside its project, which is
 * exactly where such a link would come from — not maliciously, necessarily,
 * but a build step that links node_modules is enough.
 */
export async function confinedPath(
  root: string,
  relative: string,
): Promise<ConfinedPath> {
  const realRoot = await fsp.realpath(root).catch(() => path.resolve(root));
  const target = path.resolve(realRoot, relative);
  const inside = (p: string) => p === realRoot || p.startsWith(realRoot + path.sep);
  if (!inside(target)) return { ok: false, reason: "outside" };

  let real: string;
  try {
    real = await fsp.realpath(target);
  } catch {
    return { ok: false, reason: "missing" };
  }
  if (!inside(real) || real === realRoot) return { ok: false, reason: "outside" };
  // These callers stream a file. A directory reaching `createReadStream` fails
  // mid-response, after the headers have already promised a length.
  try {
    if (!(await fsp.stat(real)).isFile()) return { ok: false, reason: "missing" };
  } catch {
    return { ok: false, reason: "missing" };
  }
  return { ok: true, file: real };
}

/**
 * Resolve a repo-relative project directory to an absolute path, refusing
 * anything that escapes `projects/`.
 *
 * `projectDir` reaches this from a job record, which the worker writes — but
 * the callers delete recursively, write files, and spawn a renderer with it as
 * cwd, so it is checked here rather than trusted. A `..` that slipped into a
 * record must not be able to reach the rest of the machine.
 */
export async function projectPath(projectDir: string): Promise<string> {
  const lexical = path.resolve(ROOT, projectDir);
  if (lexical === PROJECTS_DIR) {
    throw new ProjectPathRefused("That is the whole projects/ directory.");
  }
  if (!lexical.startsWith(PROJECTS_DIR + path.sep)) {
    throw new ProjectPathRefused(`"${projectDir}" is outside projects/.`);
  }

  // Then again with links resolved. `path.resolve` collapses `..` but knows
  // nothing about symlinks, and the callers delete recursively, write files and
  // spawn a renderer with this as cwd — `fs.rm` follows a directory link used
  // as a path component, so `projects/<link>/sub` would delete the real `sub`
  // somewhere else entirely. The agent writes freely inside its project, which
  // is exactly where such a link comes from.
  const realProjects = await fsp.realpath(PROJECTS_DIR).catch(() => PROJECTS_DIR);
  const missing: string[] = [];
  let probe = lexical;
  while (!fs.existsSync(probe) && path.dirname(probe) !== probe) {
    missing.unshift(path.basename(probe));
    probe = path.dirname(probe);
  }
  const real = path.resolve(
    await fsp.realpath(probe).catch(() => probe),
    ...missing,
  );
  if (real === realProjects || !real.startsWith(realProjects + path.sep)) {
    throw new ProjectPathRefused(
      `"${projectDir}" resolves outside projects/ — a link in the path points elsewhere.`,
    );
  }
  return real;
}

/**
 * Every job that shares a project directory, newest first.
 *
 * This is the grouping the library shows as one card: a revision reuses the
 * original project directory by design, so `projectDir` — not the slug, which
 * can be reassigned on a collision — is what identifies a project.
 */
export async function jobsInProject(projectDir: string): Promise<Job[]> {
  const all = await listJobs();
  return all
    .filter((j) => j.projectDir === projectDir)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Rename a video: every run of its project, so all its versions agree. */
export async function renameProject(projectDir: string, title: string): Promise<void> {
  for (const { id } of await jobsInProject(projectDir)) {
    await updateJob(id, (job) => {
      job.title = title;
    });
  }
}

/** The delete-flavoured wording of `projectPath`'s refusal. */
async function resolveProjectDir(projectDir: string): Promise<string> {
  try {
    return await projectPath(projectDir);
  } catch (err) {
    throw new DeleteRefused(
      `Refusing to delete ${err instanceof Error ? err.message : projectDir}`,
    );
  }
}

/** Remove one job record. The project directory and its files are left alone. */
export async function deleteJob(id: string): Promise<void> {
  const job = await getJob(id);
  if (!job) throw new DeleteRefused("That job no longer exists.");
  if (LIVE_STATUSES.has(job.status)) {
    throw new DeleteRefused(
      `This run is ${job.status}. Cancel it first, then delete it.`,
    );
  }
  const dir = path.resolve(jobDir(id));
  if (!dir.startsWith(JOBS_DIR + path.sep)) {
    throw new DeleteRefused("Refusing to delete outside the jobs directory.");
  }
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.rm(path.join(DATA_DIR, "exports", id), { recursive: true, force: true });
}

/**
 * Remove a whole project: every job record that points at it, and optionally
 * the generated files themselves.
 *
 * The two are separated because they are genuinely different intentions.
 * Dropping the records tidies the library; removing `projects/<slug>/` destroys
 * the compositions, captured assets and renders, which for an adopted example
 * is hand-authored work this platform never produced and cannot regenerate.
 */
export async function deleteProject(
  projectDir: string,
  { removeFiles = false }: { removeFiles?: boolean } = {},
): Promise<{ jobs: number; filesRemoved: boolean }> {
  const jobs = await jobsInProject(projectDir);
  const live = jobs.find((j) => LIVE_STATUSES.has(j.status));
  if (live) {
    throw new DeleteRefused(
      `A run in this project is ${live.status}. Cancel it first, then delete.`,
    );
  }

  // Resolve before deleting anything, so a bad path fails with the records intact.
  const dir = removeFiles ? await resolveProjectDir(projectDir) : null;

  for (const job of jobs) {
    await fsp.rm(path.join(JOBS_DIR, job.id), { recursive: true, force: true });
  }
  if (dir) await fsp.rm(dir, { recursive: true, force: true });

  return { jobs: jobs.length, filesRemoved: Boolean(dir) };
}

// ── worker heartbeat ────────────────────────────────────────────────────────

const HEARTBEAT_FILE = path.join(DATA_DIR, "worker.json");

/**
 * How long a heartbeat stays believable.
 *
 * The worker beats once per queue poll, so this has to clear `pollMs` with room
 * for a slow tick. Being generous is the safe direction: reporting a live
 * worker as down is worse than a few seconds of lag, because the studio's
 * answer to "worker down" is to tell someone to go start it.
 */
const HEARTBEAT_STALE_MS = 15_000;

export type WorkerStatus = {
  running: boolean;
  pid?: number;
  startedAt?: string;
  beatAt?: string;
  /** Id of the job being worked, when the worker is busy. */
  currentJobId?: string;
  /** Milliseconds since the last beat, when there is one. */
  sinceMs?: number;
};

/** Record that the worker is alive, and what it is doing. */
export async function beat(currentJobId?: string): Promise<void> {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const startedAt = workerStartedAt ?? (workerStartedAt = new Date().toISOString());
  await writeAtomic(
    HEARTBEAT_FILE,
    JSON.stringify({
      pid: process.pid,
      startedAt,
      beatAt: new Date().toISOString(),
      currentJobId: currentJobId ?? null,
    }),
  );
}

let workerStartedAt: string | undefined;

/** Clear the heartbeat on a clean shutdown, so the studio says "stopped", not "stale". */
export async function clearBeat(): Promise<void> {
  await fsp.rm(HEARTBEAT_FILE, { force: true });
}

export async function readWorkerStatus(): Promise<WorkerStatus> {
  try {
    const raw = JSON.parse(await fsp.readFile(HEARTBEAT_FILE, "utf8"));
    const sinceMs = Date.now() - new Date(raw.beatAt).getTime();
    return {
      running: sinceMs < HEARTBEAT_STALE_MS,
      pid: raw.pid,
      startedAt: raw.startedAt,
      beatAt: raw.beatAt,
      currentJobId: raw.currentJobId ?? undefined,
      sinceMs,
    };
  } catch {
    return { running: false };
  }
}
