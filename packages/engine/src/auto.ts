import { approveLook } from "./look";
import { UNCHANGED, abs, appendEvent, getJob, readAnswer, requeueAnswered, updateJob, writeAnswer } from "./store";
import { canGoAuto, type Interaction, type InteractionAnswer, type Job } from "./types";

/** Refused: the run is over, was automatic already, or always needs a person. */
export class AutoRefused extends Error {}

/**
 * What an automatic run answers when it would have asked someone.
 *
 * A review is approved, as if it had never opened. A question goes back to the
 * agent. A length keeps to the brief: nobody is there to agree to another.
 */
export function ownAnswer(interaction: Interaction): InteractionAnswer {
  const base = { id: interaction.id, answeredAt: new Date().toISOString(), automatic: true as const };
  if (interaction.kind === "checkpoint") return { ...base, decision: "approve" };
  const questions = interaction.questions ?? [];
  if (interaction.proposedSeconds !== undefined) {
    return { ...base, answers: [questions[0]?.options[1]?.label ?? "Keep to the brief"] };
  }
  return { ...base, answers: questions.map(() => "No preference. Decide yourself, by what serves the brief best.") };
}

/** One line for the story of the run, saying what was settled without anyone. */
export function ownAnswerNote(interaction: Interaction): string {
  if (interaction.kind === "checkpoint") return "Carried on without your review.";
  if (interaction.proposedSeconds !== undefined) return "Kept to the length you asked for.";
  return `Decided without you: ${(interaction.questions ?? []).map((q) => q.question).join(" ")}`;
}

/**
 * Stop a run from asking, so it carries on with nobody there.
 *
 * The record is changed first. A worker that opens a question after that sees
 * it (`interact.ts`), and one that opened it before has put it on the record,
 * where it is answered here. A parked run has no session left, so its answer
 * also puts it back on the queue.
 */
export async function switchToAuto(id: string): Promise<Job> {
  const job = await updateJob(id, (j) => {
    if (!canGoAuto(j)) return UNCHANGED;
    j.interactive = false;
  });
  if (!job) throw new AutoRefused("This run cannot be switched to automatic.");
  await appendEvent(id, { kind: "note", message: "Switched to automatic. It no longer stops to ask you." });

  const { pending } = job;
  if (pending) {
    // An answer the person has just sent stands.
    if (!(await readAnswer(id, pending.id))) {
      // A continued run is planned without the look check, so nothing later
      // would record that the frames built for it are to be kept.
      if (pending.stage === "look") approveLook(abs(job.projectDir));
      await writeAnswer(id, ownAnswer(pending));
    }
    if (await requeueAnswered(id)) {
      await appendEvent(id, { kind: "note", message: "It continues from where it stopped." });
    }
  }
  return (await getJob(id)) ?? job;
}
