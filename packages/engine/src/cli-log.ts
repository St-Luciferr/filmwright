/**
 * Keeps the HyperFrames CLI's machine chatter out of the job log.
 *
 * Every line the CLI prints used to become a job event. Measured on a 180 s
 * video: 1,674 of 2,308 events were the same render progress reported twice
 * (once as `@hf-progress` JSON, once as a drawn bar), so the studio streamed
 * and re-rendered thousands of rows that said one thing.
 *
 * Progress is reduced to one line per 10%. Trace output is dropped. Anything
 * not recognised passes through untouched — an unknown line may be the error.
 */

const PROGRESS_JSON = /^@hf-progress\s+(\{.*\})\s*$/;
/** A drawn bar: `  ██████░░░░  25%  Streaming frame 1/5400 (4 workers)`. */
const PROGRESS_BAR = /^\s*[█▓▒░]{5,}\s+\d+%/;
const NOISE = [
  /^\[INFO\] \[Render:trace\]/,
  /^\[INFO\] \[Render\] Parallel capture worker phase/,
  /^npm notice\b/,
  /^\[initSession:/,
];
/** Percentage points between two progress lines. */
const STEP = 10;

export function quietCliLog(log: (line: string) => void): (line: string) => void {
  let phase = "";
  let lastStep = -1;
  return (line) => {
    const json = PROGRESS_JSON.exec(line);
    if (json) {
      let p: { code?: unknown; done?: unknown; total?: unknown };
      try {
        p = JSON.parse(json[1]!) as typeof p;
      } catch {
        return;
      }
      const code = typeof p.code === "string" ? p.code : "render";
      if (code !== phase) {
        phase = code;
        lastStep = -1;
      }
      const { done, total } = p;
      if (typeof done !== "number" || typeof total !== "number" || total <= 0) {
        // A phase with nothing to count still says where the render has got to.
        if (lastStep < 0) {
          lastStep = 0;
          log(`Render ${code}…`);
        }
        return;
      }
      const pct = Math.min(100, Math.floor((done / total) * 100));
      const step = Math.floor(pct / STEP);
      if (step <= lastStep) return;
      lastStep = step;
      log(`Render ${code}: ${pct}% (${done}/${total})`);
      return;
    }
    if (PROGRESS_BAR.test(line) || NOISE.some((n) => n.test(line))) return;
    log(line);
  };
}
