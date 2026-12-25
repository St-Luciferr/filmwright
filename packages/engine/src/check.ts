import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PHONE, type CaptionPlace } from "./caption-place";
import { quietCliLog } from "./cli-log";
import { config, hyperframes } from "./config";
import { childEnv } from "./env";
import { normalizeFootage } from "./render";

/**
 * The check stage as structured evidence (ADR-0017).
 *
 * `hyperframes check --json` writes one JSON document to stdout: a group per
 * pass (lint, runtime, layout, motion, contrast), each with its findings. This
 * module runs it with the flags that catch the failure modes measured in
 * agent-authored video — transition-seam overlaps, media out of frame, content
 * in the caption band — and turns the report into something an orchestrator can
 * act on frame by frame, instead of the last 25 lines of a log.
 */

export type CheckSeverity = "error" | "warning" | "info";

export type CheckFinding = {
  /** Which pass reported it. */
  group: string;
  code: string;
  severity: CheckSeverity;
  message: string;
  /** Seconds into the composition, for runtime findings. */
  time?: number;
  selector?: string;
  /** The frame (or other composition file) the element came from. */
  sourceFile?: string;
  line?: number;
  text?: string;
  fixHint?: string;
  /** Contrast findings carry a colour that would pass. */
  suggestedColor?: string;
};

export type CheckReport = {
  ok: boolean;
  browserSkipped: boolean;
  errors: number;
  warnings: number;
  findings: CheckFinding[];
  /** Where the CLI saved its full report, when it said. */
  reportPath?: string;
  version?: string;
};

/** `craft` and `audio` arrived after 0.8; an older CLI simply omits them. */
const GROUPS = ["lint", "runtime", "layout", "motion", "contrast", "craft", "audio"] as const;

/** Transition-boundary samples per check run (see `checkArgs`). */
export const MAX_TRANSITION_SAMPLES = 40;
/** What the one retry after a missed deadline samples instead. */
export const LIGHT_TRANSITION_SAMPLES = 10;

/**
 * The flags the engine passes (ADR-0017).
 *
 * `--at-transitions` samples at every tween boundary, which is where text laid
 * out for its final position collides mid-flight. `--frame-check` reports media
 * leaving the canvas. The caption zone is the band the captions own and all
 * below it (`caption-place.ts`), at error severity, only when there are captions; the storyboard and the workers are
 * both told to keep text above it (`textArea`), so this is the
 * check that makes the rule binding.
 */
export function checkArgs(opts: {
  captions: CaptionPlace;
  strict?: boolean;
  /** Fewer samples and a longer page-ready wait, after a missed deadline. */
  light?: boolean;
}): string[] {
  const args = [
    "--yes", "--prefer-offline",
    hyperframes,
    "check",
    ".",
    "--json",
    "--at-transitions",
    // Uncapped, word-by-word captions add a tween boundary per word: the
    // second validation run sampled ~700 instants, check ran past its own
    // deadline, and the orchestrator started deleting caption animation to
    // get under it. Capped at 40 the same project checks in under a minute.
    "--max-transition-samples",
    String(opts.light ? LIGHT_TRANSITION_SAMPLES : MAX_TRANSITION_SAMPLES),
    "--frame-check",
  ];
  if (opts.light) args.push("--timeout", "15000");
  if (opts.captions) {
    const top = opts.captions === "phone" ? ".545" : ".82";
    args.push("--caption-zone", `x0=0;y0=${top};x1=1;y1=1;severity=error`);
  }
  if (opts.strict) args.push("--strict");
  return args;
}

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.length ? v : undefined;
const numOrUndef = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

function severityOf(v: unknown): CheckSeverity {
  return v === "error" || v === "warning" ? v : "info";
}

/** Normalise the CLI's report into a flat finding list. Tolerant of shape drift. */
export function parseCheckReport(json: unknown): CheckReport {
  const root = (json ?? {}) as Record<string, unknown>;
  const findings: CheckFinding[] = [];
  let errors = 0;
  let warnings = 0;

  for (const group of GROUPS) {
    const pass = root[group] as Record<string, unknown> | undefined;
    if (!pass) continue;
    errors += numOrUndef(pass.errorCount) ?? 0;
    warnings += numOrUndef(pass.warningCount) ?? 0;
    const list = Array.isArray(pass.findings) ? pass.findings : [];
    for (const raw of list) {
      const f = (raw ?? {}) as Record<string, unknown>;
      findings.push({
        group,
        code: str(f.code) ?? str(f.rule) ?? str(f.id) ?? "finding",
        severity: severityOf(f.severity),
        message: str(f.message) ?? "",
        time: numOrUndef(f.time),
        selector: str(f.selector),
        sourceFile: str(f.sourceFile) ?? str(f.file),
        line: numOrUndef(f.line),
        text: str(f.text),
        fixHint: str(f.fixHint) ?? str(f.hint),
        suggestedColor: str(f.suggestedColor),
      });
    }
  }

  const saved = root.saved as Record<string, unknown> | undefined;
  const meta = root._meta as Record<string, unknown> | undefined;
  return {
    ok: root.ok === true,
    browserSkipped: root.browserSkipped === true,
    errors,
    warnings,
    findings,
    reportPath: str(saved?.report),
    version: str(meta?.version),
  };
}

/**
 * Make captions underneath an app's own buttons an error.
 *
 * The CLI only warns, and a warning does not fail a run. Bottom edge only: at
 * the sides the strictest app leaves too little room for a centred line.
 */
export function holdCaptionsClear(report: CheckReport): CheckReport {
  const covered = (f: CheckFinding) =>
    f.code === "outside_safe_zone" &&
    f.severity === "warning" &&
    /captions\.html$/.test(f.sourceFile ?? "") &&
    /\bbottom\b[^()]*\bedges?\b/.test(f.message);
  const n = report.findings.filter(covered).length;
  if (!n) return report;
  return {
    ...report,
    ok: false,
    errors: report.errors + n,
    warnings: Math.max(0, report.warnings - n),
    findings: report.findings.map((f) =>
      covered(f)
        ? { ...f, severity: "error", fixHint: `End the captions at or above y = ${PHONE.bottom}px.` }
        : f,
    ),
  };
}

/** Whether the stage passes under the configured strictness. */
export function checkPassed(report: CheckReport, strict: boolean): boolean {
  if (report.browserSkipped) return false;
  if (report.errors > 0) return false;
  if (strict && report.warnings > 0) return false;
  return report.ok || !strict;
}

/**
 * Whether check ran out of its own time rather than finding something.
 *
 * The CLI reports this as a runtime error in `index.html`, exactly like a
 * broken composition. Three measured runs handed that to the orchestrator,
 * which spent up to 25 minutes bisecting a video that had nothing wrong.
 */
export function missedDeadline(report: CheckReport): boolean {
  const errors = report.findings.filter((f) => f.severity === "error");
  return (
    errors.length > 0 &&
    errors.every((f) => f.code === "check_runtime_failure" && /within its deadline/i.test(f.message))
  );
}

/** What to do about a composition check cannot get through in time. */
export function describeDeadline(projectDir: string): string {
  let videos = 0;
  try {
    const html = fs.readFileSync(path.join(projectDir, "index.html"), "utf8");
    videos = html.match(/<video\b/gi)?.length ?? 0;
  } catch {
    // No count to give; the advice below still stands.
  }
  return (
    "`hyperframes check` ran out of time twice, the second time with lighter sampling. It did " +
    "**not** find an error in a frame, so do not bisect the composition, re-dispatch workers or " +
    "read the CLI's source. The project is too heavy to load and seek quickly" +
    (videos > 1
      ? `, and the usual cause is here: \`index.html\` has ${videos} separate \`<video>\` elements.\n\n` +
        "Join the ones that play back to back into a single file with ffmpeg (same size and frame " +
        "rate, a keyframe at least every second), and place that one clip where the first began. " +
        "What is on screen must not change."
      : ".\n\nLighten what loads: re-encode oversized video with a keyframe at least every second, " +
        "turn large WAV music into AAC, and scale down images far bigger than the canvas.") +
    "\n\nThen reply; the platform runs check again."
  );
}

const fmtTime = (t: number | undefined): string =>
  t === undefined ? "" : ` t=${t.toFixed(2)}s`;

/**
 * Render findings for the agent, grouped by the file they came from.
 *
 * Grouping by file is the point: each frame was written by one worker, so the
 * orchestrator can hand a frame's findings back to a fresh worker for that
 * frame alone rather than re-reading the whole project.
 */
export function describeFindings(report: CheckReport, strict: boolean): string {
  const relevant = report.findings.filter(
    (f) => f.severity === "error" || (strict && f.severity === "warning"),
  );
  // The CLI skips its browser passes when static lint already failed, so a
  // skipped browser usually comes *with* the reason in the lint findings. The
  // first validation run hid them behind "could not open a browser" and the
  // orchestrator spent four minutes digging them back out.
  const skipped = report.browserSkipped
    ? "The layout, motion and contrast passes did not run, so this is a failure, not a " +
      "pass. Fix the findings below; the browser passes run once they clear."
    : null;
  if (skipped && !relevant.length) {
    return (
      `\`hyperframes check\` skipped its browser passes and reported no lint or runtime ` +
      `errors to explain why. ${skipped} Look for a script error or a missing asset that ` +
      "stops the composition from loading."
    );
  }
  if (!relevant.length) {
    return `Check: ${report.errors} error(s), ${report.warnings} warning(s).`;
  }

  const byFile = new Map<string, CheckFinding[]>();
  for (const f of relevant) {
    const key = f.sourceFile ?? "(project)";
    byFile.set(key, [...(byFile.get(key) ?? []), f]);
  }

  const lines: string[] = [
    `\`hyperframes check\` reported ${report.errors} error(s) and ${report.warnings} warning(s).` +
      (strict ? " Warnings fail this run." : "") +
      (skipped ? ` ${skipped}` : ""),
    "",
  ];
  for (const [file, list] of byFile) {
    lines.push(`### ${file}`);
    for (const f of list) {
      const where = [f.selector, f.text ? `"${f.text.slice(0, 40)}"` : null]
        .filter(Boolean)
        .join(" ");
      lines.push(
        `- [${f.group}] ${f.code} (${f.severity})${fmtTime(f.time)}${where ? ` ${where}` : ""}` +
          `${f.line ? ` line ${f.line}` : ""} — ${f.message}` +
          (f.suggestedColor ? ` Suggested colour: ${f.suggestedColor}.` : "") +
          (f.fixHint ? `\n  Fix: ${f.fixHint}` : ""),
      );
    }
    lines.push("");
  }
  lines.push(
    "Fix every file listed. A finding inside `compositions/frames/` belongs to that " +
      "frame alone — re-dispatch its `frame-worker` with the findings above pasted into " +
      "the dispatch context, rather than rewriting the frame yourself. " +
      "Run those workers in the foreground and reply only once every one has returned — " +
      "the platform re-runs check the moment you reply.",
  );
  return lines.join("\n");
}

export type CheckRun = {
  ok: boolean;
  /** Logged on success; handed to the agent on failure. */
  detail: string;
  report?: CheckReport;
};

/**
 * Run the pinned CLI's check against a project and interpret the result.
 *
 * stdout is the JSON report and is captured whole; stderr is the CLI's human
 * progress and goes to the log line by line.
 */
export async function runCheck(
  projectDir: string,
  opts: {
    captions: CaptionPlace;
    signal: AbortSignal;
    log: (line: string) => void;
    strict?: boolean;
  },
): Promise<CheckRun> {
  await normalizeFootage(projectDir, opts.log, opts.signal);
  const first = await runCheckOnce(projectDir, opts, false);
  if (!first.report || !missedDeadline(first.report)) return first;
  opts.log("Check ran out of time without finding a problem — trying once more with lighter sampling.");
  const second = await runCheckOnce(projectDir, opts, true);
  if (!second.report || !missedDeadline(second.report)) return second;
  return { ...second, detail: describeDeadline(projectDir) };
}

async function runCheckOnce(
  projectDir: string,
  opts: Parameters<typeof runCheck>[1],
  light: boolean,
): Promise<CheckRun> {
  const strict = opts.strict ?? config.checkStrict;
  const args = checkArgs({ captions: opts.captions, strict, light });
  const log = quietCliLog(opts.log);
  opts.log(`> npx ${args.slice(1).join(" ")}`);

  const { code, stdout, stderrTail } = await new Promise<{
    code: number | null;
    stdout: string;
    stderrTail: string[];
  }>((resolve, reject) => {
    const child = spawn("npx", args, {
      cwd: projectDir,
      signal: opts.signal,
      env: childEnv(),
    });
    let out = "";
    const tail: string[] = [];
    let buffer = "";
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const clean = line.replace(/\u001b\[[0-9;]*m/g, "").trimEnd();
        if (!clean) continue;
        log(clean);
        tail.push(clean);
        if (tail.length > 30) tail.shift();
      }
    });
    child.on("error", reject);
    child.on("close", (exit) => resolve({ code: exit, stdout: out, stderrTail: tail }));
  });

  let parsed: unknown;
  try {
    // The CLI keeps stdout pure JSON, but a stray line before it would not be
    // the first time a tool broke that promise — find the document.
    const start = stdout.indexOf("{");
    parsed = JSON.parse(start >= 0 ? stdout.slice(start) : stdout);
  } catch {
    return {
      ok: false,
      detail:
        `\`hyperframes check\` exited ${code} without a readable report.\n\n` +
        `${stderrTail.slice(-15).join("\n")}\n\nFix what it reports.`,
    };
  }

  const report = opts.captions === "phone" ? holdCaptionsClear(parseCheckReport(parsed)) : parseCheckReport(parsed);
  if (report.reportPath) opts.log(`Check report: ${report.reportPath}`);
  const ok = checkPassed(report, strict);
  return { ok, detail: describeFindings(report, strict), report };
}
