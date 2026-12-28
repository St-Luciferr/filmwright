import { randomUUID } from "node:crypto";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { ownAnswer, ownAnswerNote } from "./auto";
import { config } from "./config";
import type { RunClock } from "./clock";
import { decidedLength, lengthQuestion } from "./length";
import { notify } from "./notify";
import { expressionSheets } from "./worldbuild";
import { roughFilm, storySpec, storyStills, worldSheets } from "./story3d";
import { buildStoryboard, isStale, readManifest } from "./storyboard";
import {
  appendEvent,
  clearPending,
  getJob,
  readAnswer,
  recordAnswered,
  setPending,
  viewerActiveWithin,
} from "./store";
import type { Interaction, InteractionAnswer, VideoSpec } from "./types";

/**
 * Raised when nobody answered within the grace period. The pipeline catches it
 * and parks the job rather than failing it, so the worker can move on and the
 * question survives for later.
 */
export class Parked extends Error {
  constructor(readonly interaction: Interaction) {
    super("parked awaiting input");
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Publish an interaction and block until the studio writes an answer file.
 *
 * Polling a file is deliberate: the worker and the web app are separate
 * processes, and the job directory is already the channel between them.
 */
async function waitForAnswer(
  jobId: string,
  interaction: Interaction,
  ctx: InteractContext,
): Promise<InteractionAnswer> {
  // A person thinking is not the run being slow, so it does not spend the
  // run's own time limit (see clock.ts). The grace below still bounds it.
  ctx.clock?.pause();
  try {
    return await pollForAnswer(jobId, interaction, ctx);
  } finally {
    ctx.clock?.resume();
  }
}

/** Whether the run was switched to automatic, by the record as it is now. */
const isAuto = async (jobId: string): Promise<boolean> => (await getJob(jobId))?.interactive === false;

async function pollForAnswer(
  jobId: string,
  interaction: Interaction,
  ctx: InteractContext,
): Promise<InteractionAnswer> {
  const { signal } = ctx;
  if (await isAuto(jobId)) return ownAnswer(interaction);
  await setPending(jobId, interaction);
  notify({
    title: `${ctx.name ?? "A video"} needs you`,
    body:
      interaction.kind === "question"
        ? (interaction.questions?.[0]?.question ?? "The run has a question.")
        : `Ready for your ${interaction.stage ?? ""} review.`,
    urgent: true,
  });

  // Two graces, chosen per poll rather than once up front: somebody may open
  // the job page a few seconds after the question lands, and that should buy
  // them the long window rather than the short one they arrived under.
  let deadline = Date.now() + config.answerGraceMs;

  while (Date.now() < deadline) {
    if (signal.aborted) {
      await clearPending(jobId);
      throw new Error("cancelled while waiting for input");
    }
    // The switch answers what it finds open. This catches a question that was
    // opening at that very moment.
    const answer = (await readAnswer(jobId, interaction.id)) ?? ((await isAuto(jobId)) ? ownAnswer(interaction) : null);
    if (answer) {
      await recordAnswered(jobId, interaction, answer);
      return answer;
    }
    if (await viewerActiveWithin(jobId, config.viewerFreshMs)) {
      // Someone is reading it. Hold the long grace open, and keep holding it
      // for as long as they stay — a person mid-decision is not an idle run.
      deadline = Math.max(deadline, Date.now() + config.answerGraceWatchedMs);
    }
    await sleep(1000);
  }

  // Nobody is watching. Stop the session so the worker is freed; the question
  // stays on the job and the answer will start a resumed run.
  ctx.parked = interaction;
  ctx.abort();
  throw new Parked(interaction);
}

/** Put an answer in the run's story, as the person's unless the run gave it itself. */
const tellAnswer = (jobId: string, interaction: Interaction, answer: InteractionAnswer, message: string) =>
  appendEvent(jobId, {
    kind: "answer",
    ...(answer.automatic ? { message: ownAnswerNote(interaction), data: { automatic: true } } : { message }),
  });

/** Which fixed gate a review is for. */
export type GateStage = "script" | "world" | "expressions" | "storyboard" | "look" | "pre-render";

/** What a person decided at a gate. */
export type ReviewOutcome = {
  approved: boolean;
  /** Their notes — the changes to make when `approved` is false. */
  notes?: string;
};

/**
 * Open a review gate and block until it is answered.
 *
 * Exported because the gates are now the engine's, not the agent's. The MCP
 * tool below still delegates here so an agent-initiated review behaves
 * identically, but the pipeline calls it directly at the points the workflow
 * plan declares — which is what makes a gate a gate rather than a request the
 * agent was free to skip.
 */
export async function runReviewGate(opts: {
  jobId: string;
  ctx: InteractContext;
  projectDir: string;
  stage: GateStage;
  summary: string;
  artifact?: string;
}): Promise<ReviewOutcome> {
  const { jobId, ctx, projectDir, stage, summary, artifact } = opts;
  // Before the pictures for it are made: nobody will look at them.
  if (await isAuto(jobId)) return { approved: true };
  const interaction: Interaction = {
    id: randomUUID(),
    kind: "checkpoint",
    askedAt: new Date().toISOString(),
    stage,
    summary,
    artifact,
  };

  // Before the look and render gates, capture a still per frame. Reviewing a storyboard
  // is the only way to comment on how the video *looks* before paying for a
  // render, and the platform captures it rather than the agent so the stills
  // always correspond to what is actually on the timeline.
  if (stage === "pre-render" || stage === "look") {
    // The visual judge has usually just captured these. `isStale` covers every
    // file the stills are drawn from, so a current set is shown as it is rather
    // than spending another 36-80 s capturing the same pictures.
    const current = !isStale(projectDir, await readManifest(projectDir));
    await appendEvent(jobId, {
      kind: "log",
      message: current
        ? "Frame stills are current — using them for review."
        : "Capturing frame stills for review…",
    });
    try {
      interaction.storyboard = await buildStoryboard(projectDir, { signal: ctx.signal });
    } catch (err) {
      await appendEvent(jobId, {
        kind: "error",
        message: `Could not capture the storyboard: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
    }
  }

  if (stage === "pre-render" && storySpec(projectDir)) {
    interaction.film = await roughFilm(projectDir, ctx.signal).catch(() => false);
  }

  // A 3D story has a picture of every shot by now; nothing else has any yet.
  if (stage === "storyboard") interaction.storyboard = storyStills(projectDir);
  if (stage === "world") interaction.storyboard = worldSheets(projectDir);
  if (stage === "expressions") interaction.storyboard = await expressionSheets(projectDir);

  const answer = await waitForAnswer(jobId, interaction, ctx);
  if (answer.decision === "revise") {
    await appendEvent(jobId, {
      kind: "answer",
      message: `Changes requested at ${stage}: ${answer.notes ?? ""}`,
    });
    return { approved: false, notes: answer.notes };
  }
  await tellAnswer(jobId, interaction, answer, `Approved: ${stage}`);
  return { approved: true, notes: answer.notes };
}

/** Shared state between the tool handlers and the pipeline running them. */
export type InteractContext = {
  signal: AbortSignal;
  abort: () => void;
  parked: Interaction | null;
  /** The run's time limit, paused while a question is open. */
  clock?: Pick<RunClock, "pause" | "resume">;
  /** What to call this video in a notification. */
  name?: string;
  /** The length the run is being held to, as it stands now. */
  length?: () => VideoSpec["seconds"];
  /** Adopt a length the person just chose. The record already has it. */
  onLength?: (seconds: VideoSpec["seconds"]) => void;
};

/**
 * Ask the person which length wins, and make their answer the target.
 *
 * `seconds` is the new target, or null when the brief stands; `words` is what
 * they said, for the agent.
 */
export async function askLength(
  jobId: string,
  ctx: InteractContext,
  cut: { actual: number; target: number; why?: string },
): Promise<{ seconds: VideoSpec["seconds"] | null; words: string }> {
  const interaction: Interaction = {
    id: randomUUID(),
    kind: "question",
    askedAt: new Date().toISOString(),
    ...lengthQuestion(cut.actual, cut.target, cut.why),
  };
  const answer = await waitForAnswer(jobId, interaction, ctx);
  const words = answer.answers?.[0] ?? "(no answer)";
  const seconds = decidedLength(interaction, answer);
  if (seconds !== null) ctx.onLength?.(seconds);
  await tellAnswer(
    jobId,
    interaction,
    answer,
    `Length: ${words}` +
      (seconds === null ? "" : ` — the target is now ${seconds === "auto" ? "open" : `${seconds}s`}`),
  );
  return { seconds, words };
}

const textResult = (text: string) => ({
  content: [{ type: "text" as const, text }],
});

/**
 * Tools the agent uses to involve a person.
 *
 * These are real MCP tools rather than an interception of the built-in
 * AskUserQuestion: the answer comes back as an ordinary tool result, so the
 * model treats it as an answer rather than as a refused call.
 */
export function studioTools(
  jobId: string,
  ctx: InteractContext,
  projectDir: string,
) {
  const askUser = tool(
    "ask_user",
    "Ask the person commissioning this video to make a decision. Use it only " +
      "when the choice would materially change the finished video and the " +
      "brief does not settle it. Offer 2-4 concrete options with honest " +
      "trade-offs. Returns the person's answer.",
    {
      questions: z
        .array(
          z.object({
            question: z
              .string()
              .describe("The complete question, ending in a question mark."),
            header: z
              .string()
              .describe("A chip label of at most 12 characters."),
            options: z
              .array(
                z.object({
                  label: z.string().describe("Concise choice, 1-5 words."),
                  description: z
                    .string()
                    .describe("What this option means for the video."),
                  preview: z
                    .string()
                    .optional()
                    .describe(
                      "Optional plain-text sketch of the result, shown beside the option.",
                    ),
                }),
              )
              .min(2)
              .max(4),
          }),
        )
        .min(1)
        .max(3)
        .describe("Between one and three questions to ask at once."),
    },
    async (args) => {
      const interaction: Interaction = {
        id: randomUUID(),
        kind: "question",
        askedAt: new Date().toISOString(),
        questions: args.questions,
      };
      const answer = await waitForAnswer(jobId, interaction, ctx);
      const lines = (answer.answers ?? []).map(
        (a, i) => `${args.questions[i]?.header ?? `Q${i + 1}`}: ${a}`,
      );
      await tellAnswer(jobId, interaction, answer, lines.join(" · ") || "(no answer)");
      if (answer.automatic) {
        return textResult(
          "The person has left and this run is automatic now, so nobody will answer. " +
            "Decide this yourself, by what serves the brief best, and say what you chose. " +
            "Do not ask anything else.",
        );
      }
      return textResult(
        `The person answered:\n${lines.join("\n")}\n\nProceed on that basis.`,
      );
    },
  );

  const requestReview = tool(
    "request_review",
    "Pause and have the person review what you have just produced. Call this " +
      "after writing SCRIPT.md, after writing STORYBOARD.md, and once more " +
      "immediately before rendering. Returns either approval or revision notes " +
      "you must act on before continuing.",
    {
      stage: z
        .enum(["script", "storyboard", "pre-render"])
        .describe("Which gate this is."),
      summary: z
        .string()
        .describe(
          "A short plain-language summary of what you are asking them to sign off.",
        ),
      artifact: z
        .string()
        .optional()
        .describe(
          "Project-relative path of the file to show them, e.g. SCRIPT.md.",
        ),
    },
    async (args) => {
      const outcome = await runReviewGate({
        jobId,
        ctx,
        projectDir,
        stage: args.stage,
        summary: args.summary,
        artifact: args.artifact,
      });
      if (!outcome.approved) {
        return textResult(
          `Not approved. The person asked for these changes:\n\n${outcome.notes ?? "(no detail given)"}\n\n` +
            "Apply them, then call request_review again for the same stage.",
        );
      }
      return textResult(
        `Approved${outcome.notes ? ` — note: ${outcome.notes}` : ""}. Continue.`,
      );
    },
  );

  const proposeLength = tool(
    "propose_length",
    "Ask the person to change the video's target length, when the material does " +
      "not fit the brief's length and cutting it would hurt. This is the only " +
      "way to change the target: the platform checks the video against it. " +
      "Returns their decision, which is final.",
    {
      seconds: z.number().min(5).max(3600).describe("The length the material needs."),
      reason: z.string().max(400).describe("One sentence, for them: what the brief's length would cost."),
    },
    async (args) => {
      const target = ctx.length?.() ?? "auto";
      if (target === "auto") return textResult("The length is already open. Carry on.");
      const { seconds, words } = await askLength(jobId, ctx, {
        actual: args.seconds,
        target,
        why: args.reason,
      });
      return textResult(
        seconds === null
          ? `They said: ${words}. The target is still ${target}s — work to that.`
          : seconds === "auto"
            ? "Agreed. The length is now open; the platform will not hold the video to a number."
            : `Agreed. The target is now ${seconds}s, and the platform checks against that.`,
      );
    },
  );

  return createSdkMcpServer({
    name: "studio",
    version: "0.1.0",
    instructions:
      "Tools for involving the person who commissioned this video. " +
      "ask_user for open decisions; request_review for stage sign-off.",
    tools: [askUser, requestReview, proposeLength],
    alwaysLoad: true,
  });
}

export const STUDIO_TOOL_NAMES = [
  "mcp__studio__ask_user",
  "mcp__studio__request_review",
  "mcp__studio__propose_length",
];
