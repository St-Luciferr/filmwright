import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

const spawned: string[][] = [];
let reports: unknown[] = [];
vi.mock("node:child_process", () => ({
  spawn: (_cmd: string, args: string[]) => {
    spawned.push(args);
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
    });
    const body = JSON.stringify(reports.shift());
    setImmediate(() => {
      child.stdout.emit("data", Buffer.from(body));
      child.emit("close", 0);
    });
    return child;
  },
}));

import { ROOT } from "../src/config";
import {
  checkArgs,
  checkPassed,
  describeFindings,
  missedDeadline,
  parseCheckReport,
  runCheck,
} from "../src/check";

const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures", "check-report.json"), "utf8"),
) as unknown;

describe("checkArgs", () => {
  it("always asks for JSON, transition samples and the frame check", () => {
    const args = checkArgs({ captions: false });
    expect(args).toContain("--json");
    expect(args).toContain("--at-transitions");
    expect(args).toContain("--frame-check");
    // Uncapped transition sampling timed out on word-by-word captions.
    expect(args[args.indexOf("--max-transition-samples") + 1]).toBe("40");
    expect(args).not.toContain("--caption-zone");
    expect(args).not.toContain("--strict");
  });

  it("adds the caption keep-out at error severity only when captions are on", () => {
    const args = checkArgs({ captions: "bottom" });
    const i = args.indexOf("--caption-zone");
    expect(i).toBeGreaterThan(0);
    expect(args[i + 1]).toMatch(/y0=\.82/);
    expect(args[i + 1]).toMatch(/severity=error/);
  });

  it("keeps text out of the captions and what phone apps cover", () => {
    const args = checkArgs({ captions: "phone" });
    expect(args[args.indexOf("--caption-zone") + 1]).toMatch(/y0=\.545;x1=1;y1=1;severity=error/);
  });

  it("passes --strict through", () => {
    expect(checkArgs({ captions: false, strict: true })).toContain("--strict");
  });
});

describe("parseCheckReport", () => {
  it("flattens every pass into one finding list with its group", () => {
    const report = parseCheckReport(fixture);
    expect(report.ok).toBe(false);
    expect(report.browserSkipped).toBe(false);
    expect(report.errors).toBe(2);
    expect(report.warnings).toBe(1);
    expect(report.findings.map((f) => f.group)).toEqual(["layout", "layout", "contrast"]);
    const occluded = report.findings[0]!;
    expect(occluded.code).toBe("text_occluded");
    expect(occluded.severity).toBe("error");
    expect(occluded.sourceFile).toBe("compositions/frames/05-near-miss.html");
    expect(occluded.selector).toBe("#f5-chip");
    expect(occluded.time).toBe(26);
    expect(occluded.fixHint).toMatch(/data-layout-allow-occlusion/);
    const contrast = report.findings[2]!;
    expect(contrast.suggestedColor).toBe("rgb(123,140,169)");
    expect(report.reportPath).toMatch(/\.hyperframes\/artifacts\/checks\//);
    expect(report.version).toBe("0.8.153");
  });

  it("tolerates an empty or unexpected document", () => {
    expect(parseCheckReport({}).findings).toEqual([]);
    expect(parseCheckReport(null).ok).toBe(false);
    expect(parseCheckReport({ ok: true, lint: { findings: "nope" } }).ok).toBe(true);
  });
});

describe("checkPassed", () => {
  const base = parseCheckReport({ ok: true, browserSkipped: false });

  it("fails on errors, and on warnings only when strict", () => {
    expect(checkPassed(base, false)).toBe(true);
    expect(checkPassed({ ...base, errors: 1 }, false)).toBe(false);
    expect(checkPassed({ ...base, warnings: 3 }, false)).toBe(true);
    expect(checkPassed({ ...base, warnings: 3 }, true)).toBe(false);
  });

  it("treats a skipped browser as a failure, not a pass", () => {
    expect(checkPassed({ ...base, browserSkipped: true }, false)).toBe(false);
  });
});

describe("describeFindings", () => {
  it("groups findings by the file they came from and names the worker to re-dispatch", () => {
    const text = describeFindings(parseCheckReport(fixture), false);
    expect(text).toContain("### compositions/frames/05-near-miss.html");
    expect(text).toContain("text_occluded (error) t=26.00s #f5-chip");
    expect(text).toContain("Fix: Give the text its own zone");
    // Warnings are listed only under strict.
    expect(text).not.toContain("contrast_aa_failure");
    expect(text).toContain("frame-worker");
  });

  it("includes warnings and the suggested colour when strict", () => {
    const text = describeFindings(parseCheckReport(fixture), true);
    expect(text).toContain("contrast_aa_failure (warning)");
    expect(text).toContain("Suggested colour: rgb(123,140,169)");
    expect(text).toContain("Warnings fail this run");
  });

  it("summarises a clean report in one line", () => {
    const clean = parseCheckReport({ ok: true, layout: { errorCount: 0, warningCount: 2, findings: [] } });
    expect(describeFindings(clean, false)).toBe("Check: 0 error(s), 2 warning(s).");
  });

  it("explains a skipped browser with nothing to show for it", () => {
    const skipped = parseCheckReport({ ok: false, browserSkipped: true });
    expect(describeFindings(skipped, false)).toMatch(/skipped its browser passes and reported no lint/);
  });

  it("lists the lint errors that made the browser passes skip", () => {
    const report = parseCheckReport({
      ok: false,
      browserSkipped: true,
      lint: {
        errorCount: 1,
        warningCount: 0,
        findings: [
          {
            code: "font_unavailable",
            severity: "error",
            message: "Impact cannot be supplied at render time.",
            file: "compositions/frames/01-question.html",
            line: 12,
          },
        ],
      },
    });
    const text = describeFindings(report, false);
    expect(text).toContain("did not run, so this is a failure");
    expect(text).toContain("### compositions/frames/01-question.html");
    expect(text).toContain("font_unavailable (error) line 12");
  });
});

describe("a check that runs out of time", () => {
  /** The report the CLI wrote on a sound 180 s video with eight footage plates. */
  const deadline = {
    ok: false,
    browserSkipped: true,
    runtime: {
      errorCount: 1,
      warningCount: 0,
      findings: [
        {
          code: "check_runtime_failure",
          severity: "error",
          message: "Check did not finish within its deadline.",
          selector: "[data-composition-id]",
          sourceFile: "index.html",
          time: 0,
        },
      ],
    },
  };
  const run = async (queue: unknown[]) => {
    spawned.length = 0;
    reports = queue;
    const log: string[] = [];
    const result = await runCheck(ROOT, {
      captions: false,
      signal: new AbortController().signal,
      log: (l) => log.push(l),
    });
    return { result, log };
  };

  it("is told apart from a composition error", () => {
    expect(missedDeadline(parseCheckReport(deadline))).toBe(true);
    expect(missedDeadline(parseCheckReport(fixture))).toBe(false);
    expect(missedDeadline(parseCheckReport({ ok: true }))).toBe(false);
    // A real error next to it is still worth fixing first.
    const both = { ...deadline, lint: { errorCount: 1, findings: [{ code: "x", severity: "error", message: "m" }] } };
    expect(missedDeadline(parseCheckReport(both))).toBe(false);
  });

  it("is retried once, lighter, without involving the agent", async () => {
    const { result } = await run([deadline, { ok: true }]);
    expect(result.ok).toBe(true);
    expect(spawned).toHaveLength(2);
    expect(spawned[0]).not.toContain("--timeout");
    expect(spawned[1]).toContain("--timeout");
    expect(spawned[1]![spawned[1]!.indexOf("--max-transition-samples") + 1]).toBe("10");
  });

  it("hands over real findings from the retry", async () => {
    const { result } = await run([deadline, fixture]);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("text_occluded");
  });

  it("then names the cause instead of a phantom runtime error", async () => {
    fs.writeFileSync(path.join(ROOT, "index.html"), "<video></video>".repeat(8));
    const { result } = await run([deadline, deadline]);
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/8 separate `<video>` elements/);
    expect(result.detail).toMatch(/do not bisect/);
    expect(result.detail).not.toContain("check_runtime_failure");
  });
});
