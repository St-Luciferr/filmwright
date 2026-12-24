import fs from "node:fs";
import path from "node:path";
import { config } from "./config";
import type { Interaction, InteractionAnswer, VideoSpec } from "./types";

/**
 * How far a video's length may sit from what was asked, and who may change it.
 *
 * The target came only from the original request. When a script ran long and the
 * person said, in the run, to keep it, nothing could act on that: one project
 * failed the length check three times in a row, against the same four answers
 * of "keep the full episode", after its frames had been paid for. So the length
 * is now a question the platform asks, and the answer changes the target.
 */

/**
 * How far the runtime may sit from the brief before it counts as wrong.
 *
 * Proportional rather than absolute: four seconds over on a 25s promo is a
 * different problem from four seconds over on a three-minute lecture. The floor
 * keeps very short pieces from being held to an impossible tolerance. The
 * fraction is `FILMWRIGHT_DURATION_TOLERANCE`; see the note on it in config.
 */
export function durationTolerance(targetSeconds: number): number {
  return Math.max(2, targetSeconds * config.durationTolerance);
}

/** Whether a runtime is outside what the brief allows. */
export function offLength(actual: number, target: VideoSpec["seconds"]): boolean {
  return target !== "auto" && Math.abs(actual - target) > durationTolerance(target);
}

const KEEP = "Keep";

/** The question to put to the person when a cut does not fit the brief. */
export function lengthQuestion(
  actual: number,
  target: number,
  why?: string,
): Pick<Interaction, "questions" | "proposedSeconds"> {
  const runs = `${Number(actual.toFixed(1))}s`;
  return {
    proposedSeconds: actual,
    questions: [
      {
        header: "Length",
        question:
          `${why ? `${why.trim()} ` : ""}The video comes to ${runs}, and you asked for ` +
          `${target}s. Which should it be?`,
        options: [
          {
            label: `${KEEP} ${runs}`,
            description: "Make this the length for the rest of the run. Nothing is cut.",
          },
          {
            label: `Fit ${target}s`,
            description: "Trim or tighten the content until it fits the length you asked for.",
          },
        ],
      },
    ],
  };
}

/**
 * The target a length answer sets, or null when it leaves the brief as it is.
 *
 * Something typed instead of picked counts when it plainly names a length
 * ("20s", "make it 20 seconds"); anything else goes to the agent as words.
 */
export function decidedLength(
  interaction: Interaction,
  answer: InteractionAnswer,
): VideoSpec["seconds"] | null {
  const proposed = interaction.proposedSeconds;
  const text = answer.answers?.[0]?.trim();
  if (proposed === undefined || !text) return null;
  if (text === interaction.questions?.[0]?.options[1]?.label) return null;
  const seconds =
    text === interaction.questions?.[0]?.options[0]?.label
      ? Math.round(proposed)
      : Number(text.match(/\b(\d{1,4})\s*(?:s|secs?|seconds?)\b/i)?.[1] ?? NaN);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  // A length past the ceiling would make the record invalid as a request, and
  // refuse every later change to its settings. The person chose it; let it be.
  return seconds > config.maxSeconds || seconds < 5 ? "auto" : seconds;
}

/** Make BRIEF.md state the length now in force, so the agent and the check agree. */
export function syncBriefLength(projectDir: string, seconds: VideoSpec["seconds"]): boolean {
  const file = path.join(projectDir, "BRIEF.md");
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return false;
  }
  const next = text
    .replace(/^length: .*$/m, `length: ${seconds === "auto" ? "auto" : `${seconds}s`}`)
    .replace(
      /Target length is \d+s\.|Length is open: let the content set it, with no padding and no cuts for time\./,
      lengthLine(seconds),
    );
  if (next === text) return false;
  fs.writeFileSync(file, next, "utf8");
  return true;
}

export const lengthLine = (seconds: VideoSpec["seconds"]): string =>
  seconds === "auto"
    ? "Length is open: let the content set it, with no padding and no cuts for time."
    : `Target length is ${seconds}s.`;
