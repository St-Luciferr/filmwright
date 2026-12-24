/**
 * Editing a project by hand, on a timeline, before or after it renders.
 *
 * The editor is HyperFrames' own Studio (`hyperframes preview`), run from the
 * pinned CLI against the project directory: tracks and layers, move, trim,
 * split, ripple, volume, keyframes, undo — the composition's own editor rather
 * than a second one that would have to understand every file the agent writes.
 *
 * What this module adds is the part the Studio cannot know about:
 *
 * - **When it is safe.** Only while nothing else writes to the project: at the
 *   pre-render gate, or on a run that has finished. Every run closes it before
 *   it starts (`closeEditorForRun`), so an agent never works on files a person
 *   is editing.
 * - **What the person did.** Opening the Studio rewrites every composition file
 *   it loads (its own `data-hf-id` attributes, reformatted tags). On close, a
 *   file whose only change is that is put back byte for byte; the rest keep the
 *   edit, minus the ids. `index.html` is diffed into readable changes and into
 *   the ledger the assemble wrapper re-applies, so a later revision does not
 *   quietly put the clips back where the storyboard had them.
 */
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import {
  LEDGER,
  diffTimeline,
  emptyLedger,
  mergeLedger,
  sameMarkup,
  stripEditorIds,
  type EditRecord,
  type Ledger,
} from "../../../scripts/lib/manual-edits.mjs";
import { ROOT, hyperframes } from "./config";
import { childEnv } from "./env";

export type { EditRecord, Ledger } from "../../../scripts/lib/manual-edits.mjs";

const run = promisify(execFile);

const SESSION = ".hyperframes/filmwright-editor.json";
/** Ports tried for the Studio, clear of the studio (3100) and the CLI's default (3002). */
const PORTS = { from: 3320, to: 3399 };

/** An open editing session, as stored beside the project. */
export type EditorSession = {
  jobId: string;
  /** The Studio itself. Not exposed: everything goes through the proxy. */
  studioPort: number;
  /** `scripts/editor-proxy.mjs`, which the studio's editor page frames. */
  port: number;
  proxyPid?: number;
  url: string;
  openedAt: string;
  /** Every composition file as it was when the editor opened. */
  snapshot: Record<string, string>;
};

export class EditorError extends Error {}

/** No telemetry from a Studio this platform starts; the person did not opt into it. */
const env = () => childEnv({ HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1" });

/** The files the editor can change: the host and every composition under it. */
function compositionFiles(projectDir: string): string[] {
  const out = fs.existsSync(path.join(projectDir, "index.html")) ? ["index.html"] : [];
  const walk = (rel: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(projectDir, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const child = path.join(rel, e.name);
      if (e.isDirectory()) walk(child);
      else if (e.name.endsWith(".html")) out.push(child);
    }
  };
  walk("compositions");
  return out.sort();
}

function readSession(projectDir: string): EditorSession | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(projectDir, SESSION), "utf8")) as EditorSession;
  } catch {
    return null;
  }
}

export function readLedger(projectDir: string): Ledger {
  try {
    return { ...emptyLedger(), ...JSON.parse(fs.readFileSync(path.join(projectDir, LEDGER), "utf8")) };
  } catch {
    return emptyLedger();
  }
}

function writeLedger(projectDir: string, ledger: Ledger) {
  fs.mkdirSync(path.join(projectDir, ".hyperframes"), { recursive: true });
  fs.writeFileSync(path.join(projectDir, LEDGER), `${JSON.stringify(ledger, null, 2)}\n`);
}

/** Whether the editor for this project answers on its port — not just whether a session file exists. */
async function serving(projectDir: string, port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/__hyperframes_config`, {
      // Generous: the Studio answers slowly while it decodes a project's footage.
      signal: AbortSignal.timeout(4000),
    });
    const body = (await res.json()) as { projectDir?: string };
    return path.resolve(body.projectDir ?? "") === path.resolve(projectDir);
  } catch {
    return false;
  }
}

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}

async function freePort(except = -1): Promise<number> {
  for (let p = PORTS.from; p <= PORTS.to; p++) if (p !== except && (await portFree(p))) return p;
  throw new EditorError(`No free port between ${PORTS.from} and ${PORTS.to} for the editor.`);
}

/**
 * The open session, and whether it answers right now.
 *
 * Never closes anything: one slow answer is not a dead editor, and closing a
 * session the person is working in on the strength of a missed probe is what
 * this used to do. A session that really is dead is replaced by the next
 * `openEditor`, or closed by Done editing or a run starting — each of which
 * records what was changed.
 */
export async function editorState(
  projectDir: string,
): Promise<{ open: false } | { open: true; responding: boolean; session: EditorSession }> {
  const session = readSession(projectDir);
  if (!session) return { open: false };
  return { open: true, responding: await serving(projectDir, session.port), session };
}

/**
 * Start the editor on this project, or return the one already open.
 * The caller decides whether editing is allowed now; this only starts it.
 */
export async function openEditor(
  projectDir: string,
  jobId: string,
  /** The studio origins allowed to frame the editor. */
  embedders: string[] = ["http://localhost:3100", "http://127.0.0.1:3100"],
): Promise<EditorSession> {
  const existing = readSession(projectDir);
  if (existing) {
    for (let i = 0; i < 3; i++) {
      if (await serving(projectDir, existing.port)) {
        // The link in the session lasts an hour; the preview prints a new one.
        const link = await startStudio(projectDir, existing.studioPort);
        const session = { ...existing, url: editorUrl(projectDir, existing.port, link) };
        writeSession(projectDir, session);
        return session;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    // Gone for good. Close it properly, which records what was changed in it, then start afresh.
    await closeEditor(projectDir);
  }
  if (!fs.existsSync(path.join(projectDir, "index.html"))) {
    throw new EditorError("This project has no composition yet, so there is nothing to edit.");
  }

  const snapshot: Record<string, string> = {};
  for (const rel of compositionFiles(projectDir)) {
    snapshot[rel] = fs.readFileSync(path.join(projectDir, rel), "utf8");
  }
  const studioPort = await freePort();
  const link = await startStudio(projectDir, studioPort);
  const port = await freePort(studioPort);
  // Detached, like the Studio's own `--background`: a studio restart (every
  // dev-server reload) must not take the open editor with it.
  const proxy = spawn(
    process.execPath,
    [path.join(ROOT, "scripts", "editor-proxy.mjs"), "--upstream", String(studioPort),
      "--port", String(port), "--embedder", embedders.join(",")],
    { detached: true, stdio: "ignore", env: env() },
  );
  proxy.unref();
  let up = false;
  for (let i = 0; i < 20 && !up; i++) {
    up = await serving(projectDir, port);
    if (!up) await new Promise((r) => setTimeout(r, 250));
  }
  if (!up) {
    await stopStudio(projectDir, proxy.pid);
    throw new EditorError(`The editor started but is not answering on port ${port}.`);
  }
  const session: EditorSession = {
    jobId,
    studioPort,
    port,
    proxyPid: proxy.pid,
    url: editorUrl(projectDir, port, link),
    openedAt: new Date().toISOString(),
    snapshot,
  };
  writeSession(projectDir, session);
  return session;
}

/**
 * The access code in the link `hyperframes preview` prints, if it has one.
 *
 * From 0.10 the preview answers only that link, so that other pages and
 * programs on the machine cannot edit the project. 0.8 prints a bare address.
 */
export const studioLinkCode = (output: string): string | undefined =>
  /[?&]hf_key=([\w.~-]+)/.exec(output)?.[1];

/** Start the Studio, or ask the one already running on this port for a new link. */
async function startStudio(projectDir: string, port: number): Promise<string | undefined> {
  try {
    const { stdout, stderr } = await run(
      "npx",
      ["--yes", "--prefer-offline", hyperframes, "preview", ".", "--background", "--no-open", "--port", String(port)],
      { cwd: projectDir, env: env(), timeout: 180_000, maxBuffer: 1 << 22 },
    );
    return studioLinkCode(`${stdout}\n${stderr}`);
  } catch (err) {
    throw new EditorError(
      `The editor did not start: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`,
    );
  }
}

const editorUrl = (projectDir: string, port: number, code?: string): string =>
  `http://localhost:${port}/${code ? `?hf_key=${code}` : ""}#project/${encodeURIComponent(path.basename(projectDir))}`;

/** Readable by this user only: the URL carries the Studio's access code. */
function writeSession(projectDir: string, session: EditorSession) {
  const file = path.join(projectDir, SESSION);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(session), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

async function stopStudio(projectDir: string, proxyPid?: number) {
  if (proxyPid) {
    try {
      process.kill(proxyPid);
    } catch {
      // Already gone: it exits by itself once the Studio stops answering.
    }
  }
  await run("npx", ["--yes", "--prefer-offline", hyperframes, "preview", ".", "--stop"], {
    cwd: projectDir,
    env: env(),
    timeout: 60_000,
  }).catch(() => undefined);
}

/**
 * Stop the editor and record what the person changed.
 *
 * Returns null when no editor was open, and a record with no files when it
 * was open but nothing was changed. A session is closed even if stopping the
 * server fails — its port check is what decides whether it is still open.
 */
export async function closeEditor(projectDir: string): Promise<EditRecord | null> {
  const session = readSession(projectDir);
  if (!session) return null;
  await stopStudio(projectDir, session.proxyPid);

  const files: string[] = [];
  for (const rel of new Set([...Object.keys(session.snapshot), ...compositionFiles(projectDir)])) {
    const file = path.join(projectDir, rel);
    const before = session.snapshot[rel];
    if (!fs.existsSync(file)) {
      if (before !== undefined) files.push(rel);
      continue;
    }
    const now = fs.readFileSync(file, "utf8");
    if (before !== undefined && sameMarkup(before, now)) {
      if (now !== before) fs.writeFileSync(file, before);
      continue;
    }
    files.push(rel);
    const clean = stripEditorIds(now);
    if (clean !== now) fs.writeFileSync(file, clean);
  }

  const record: EditRecord = { at: new Date().toISOString(), jobId: session.jobId, files, changes: [] };
  if (files.length) {
    const ledger = readLedger(projectDir);
    let next = ledger;
    const before = session.snapshot["index.html"];
    const indexFile = path.join(projectDir, "index.html");
    if (files.includes("index.html") && before !== undefined && fs.existsSync(indexFile)) {
      const diff = diffTimeline(before, fs.readFileSync(indexFile, "utf8"));
      record.changes = diff.changes;
      next = mergeLedger(ledger, diff);
    }
    for (const rel of files.filter((f) => f !== "index.html")) {
      record.changes.push(`edited \`${rel}\``);
    }
    next.records = [...next.records, record];
    writeLedger(projectDir, next);
  }
  fs.rmSync(path.join(projectDir, SESSION), { force: true });
  return record;
}

/** Hand edits nobody has been told about yet: what a gate or a run still has to account for. */
export function unreportedEdits(projectDir: string): EditRecord[] {
  return readLedger(projectDir).records.filter((r) => !r.reported && r.files.length);
}

/** Mark every recorded edit as accounted for. */
export function markEditsReported(projectDir: string): void {
  const ledger = readLedger(projectDir);
  if (!ledger.records.some((r) => !r.reported)) return;
  writeLedger(projectDir, {
    ...ledger,
    records: ledger.records.map((r) => ({ ...r, reported: true })),
  });
}

/**
 * Close any editor on a project a run is about to work in, so the agent and a
 * person never edit the same files at once. Says so in the run's log.
 */
export async function closeEditorForRun(projectDir: string, log: (m: string) => void): Promise<void> {
  const record = await closeEditor(projectDir);
  if (!record) return;
  log(
    record.files.length
      ? `Closed the editor so this run can start. Your hand edits are kept: ${record.files.join(", ")}.`
      : "Closed the editor so this run can start. Nothing had been changed in it.",
  );
}

/** The hand edits, written for the agent: what changed, and how not to undo it. */
export function describeEdits(records: EditRecord[]): string {
  if (!records.length) return "";
  const changes = records.flatMap((r) => r.changes);
  const files = [...new Set(records.flatMap((r) => r.files))];
  return [
    "The person edited the project by hand in the timeline editor:",
    "",
    ...(changes.length ? changes : ["(file contents only)"]).map((c) => `- ${c}`),
    "",
    `Files they changed: ${files.map((f) => `\`${f}\``).join(", ")}.`,
    "",
    "**Keep these edits.** Read a file they changed before you change it, and " +
      "do not regenerate it. Their timing in `index.html` is recorded in " +
      `\`${LEDGER}\`, which the assembler re-applies after every assembly — so ` +
      "re-assembling does not undo it. If a note asks you to change something " +
      "they set by hand, make the change and update or delete that entry in " +
      "the file too, or the next assembly puts their value back.",
  ].join("\n");
}
