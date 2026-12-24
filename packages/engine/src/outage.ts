import { lookup } from "node:dns/promises";

/**
 * Waiting out a lost connection.
 *
 * When the API cannot be reached, the SDK retries for a few minutes and then
 * ends the turn with the error as its text. Read as an ordinary turn, that is
 * the agent failing its stage, so an outage of twenty minutes used up every
 * attempt a stage has and killed a run that had nothing wrong with it.
 */

/** Longest a run waits for the connection before it stops, resumable. */
export const MAX_OUTAGE_MS = 3 * 60 * 60_000;
const FIRST_WAIT_MS = 15_000;
const LONGEST_WAIT_MS = 2 * 60_000;

/** Whether a turn ended because the API was out of reach or overloaded. */
export function isOutage(text: string): boolean {
  // Only an error by itself. A reply that quotes one is the agent talking.
  if (!/^API Error\b/.test(text.trim()) || text.length > 600) return false;
  return /can't reach|connection|network|EAI_AGAIN|ENOTFOUND|ECONN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|socket hang up|fetch failed|overloaded|\b(502|503|504|529)\b/i.test(
    text,
  );
}

/** Whether the API's name resolves, which is what a dropped connection loses first. */
async function reachable(): Promise<boolean> {
  try {
    await lookup(new URL(process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").hostname);
    return true;
  } catch {
    return false;
  }
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });

/**
 * Wait until it is worth trying again. False when the run was stopped, or the
 * outage has lasted since `since` for longer than a run should wait.
 */
export async function waitOutOutage(
  since: number,
  signal: AbortSignal,
  deps: { reachable?: () => Promise<boolean>; wait?: typeof pause; now?: () => number } = {},
): Promise<boolean> {
  const { reachable: up = reachable, wait = pause, now = Date.now } = deps;
  for (let ms = FIRST_WAIT_MS; ; ms = Math.min(ms * 2, LONGEST_WAIT_MS)) {
    if (signal.aborted || now() - since > MAX_OUTAGE_MS) return false;
    await wait(ms, signal);
    if (signal.aborted) return false;
    if (await up()) return true;
  }
}
