/**
 * Waiting out a Claude usage limit.
 *
 * On a subscription a run can meet the plan's limit half-way. The turn then
 * ends *normally*, with "You've hit your 5-hour limit · resets 12:45am" as its
 * whole text. Read as an ordinary turn, that is the agent saying it is done:
 * one run lost its last review that way, with two fixes written down, and was
 * rendered and called finished.
 */

/** Longest a run waits for a limit to reset. A weekly one stops the run instead. */
export const MAX_LIMIT_WAIT_MS = 8 * 60 * 60_000;
/** How long to wait when the message does not say when it resets. */
const UNKNOWN_WAIT_MS = 15 * 60_000;
/** Limits lift a little after the minute they name. */
const MARGIN_MS = 60_000;

/** Whether a turn is only the notice that the plan's limit was reached. */
export function isUsageLimit(text: string): boolean {
  const t = text.trim();
  return (
    t.length < 300 &&
    /^(you['’]ve (hit|reached) your\b.{0,40}\blimit|you['’]re out of (extra )?usage|claude (ai )?usage limit reached)/i.test(t)
  );
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** `now` as the clock on the wall reads in `zone`, expressed as if it were UTC. */
function wallClock(now: number, zone: string | undefined): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(now);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
}

/** When the limit resets, read from its own message, or null when it does not say. */
export function limitReset(text: string, now = Date.now()): number | null {
  const m = text.match(
    /resets\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?:\s*\(([^)]+)\))?/i,
  );
  if (!m) return null;
  let wall: number;
  try {
    wall = wallClock(now, m[6]);
  } catch {
    // A zone this runtime does not know.
    return null;
  }
  const today = new Date(wall);
  const hour = (Number(m[3]) % 12) + (m[5]!.toLowerCase() === "pm" ? 12 : 0);
  const at = (year: number, month: number, day: number) => Date.UTC(year, month, day, hour, Number(m[4] ?? 0));

  let target: number;
  if (m[1]) {
    const month = MONTHS.indexOf(m[1].toLowerCase());
    target = at(today.getUTCFullYear(), month, Number(m[2]));
    // "Jan 2", read in December.
    if (target < wall - 180 * 86_400_000) target = at(today.getUTCFullYear() + 1, month, Number(m[2]));
  } else {
    target = at(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    // A time that has only just passed is now, not tomorrow.
    if (target < wall - 10 * 60_000) target += 86_400_000;
  }
  return now + Math.max(0, target - wall);
}

/** When to try again: after the reset it names, or in a while when it names none. */
export function resumeAt(text: string, now = Date.now()): { at: number; known: boolean } {
  const reset = limitReset(text, now);
  return reset === null ? { at: now + UNKNOWN_WAIT_MS, known: false } : { at: reset + MARGIN_MS, known: true };
}

/**
 * Wait until `at`. False when the run was stopped first.
 *
 * In short steps against the clock, not one long timer: a laptop that slept
 * through the reset would otherwise wait the whole time again.
 */
export async function waitUntil(at: number, signal: AbortSignal): Promise<boolean> {
  while (!signal.aborted) {
    const left = at - Date.now();
    if (left <= 0) return true;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, Math.min(left, 30_000));
      signal.addEventListener("abort", done, { once: true });
    });
  }
  return false;
}
