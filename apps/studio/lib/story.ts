import type { Job, JobEvent, Stage, StageState } from "@filmwright/engine/types";

/**
 * A run told as a conversation: what you asked for, what the AI said, and one
 * line for each step finished. Everything a run prints is in the other view.
 */
export type StoryItem =
  | { kind: "you"; at: string; text: string }
  | { kind: "ai"; at: string; text: string }
  | { kind: "question"; at: string; text: string; options: string[] }
  | { kind: "step"; at: string; label: string; ms?: number; usd?: number }
  | { kind: "note"; at: string; text: string; bad?: boolean };

/** What finishing a stage means to the person waiting. Setting up is not news. */
const DONE: Partial<Record<Stage, string>> = {
  script: "Script written",
  storyboard: "Storyboard planned",
  media: "Voice, music and pictures ready",
  frames: "Scenes made",
  check: "Quality check passed",
  render: "Video rendered",
  world: "Characters and places approved",
  expressions: "Expressions drawn",
};

const REVIEW: Record<string, string> = {
  script: "the script",
  storyboard: "the storyboard",
  world: "the characters and places",
  expressions: "the expressions",
  look: "the look",
  "pre-render": "the scenes, before the final video",
};
const reviewed = (stage: string) => REVIEW[stage] ?? stage;

/**
 * Whether a line from a run made before the AI's words had their own kind is
 * the AI speaking. Those runs recorded it and every tool's output alike.
 */
export function soundsLikeAgent(message: string): boolean {
  if (/^\s|\x1b/.test(message)) return false;
  if (/^[^\p{L}\p{N}"“*`#(]/u.test(message)) return false;
  if (/^(npm|npx|node|hyperframes) /.test(message)) return false;
  if (/^(Lint|Runtime|Layout|Motion|Contrast|Snapshots|Design|Craft|Audio)(\s|$)/.test(message) && message.length < 200) return false;
  return !/^(Stage[: ]|Check(:| report| passed| failed)|Checking (browser|your hand)|Downloading |Render(ing|ed)? |Browser: |Visual review|Done — |Starting "|Resuming |Kept v|Capturing frame|Frame stills|Cancel|Project name|Session finished|No render found|Every stage|Settings changed|The connection|Parked awaiting|Your answer arrived|Your hand edits|Put the previous|Continuing automatically|Automatic continuation|No longer there|The editor|Created |Get started|You['’]ve hit your|Lines? \d|Error: |at )/.test(message);
}

const answer = (message: string): string => {
  const approved = message.match(/^Approved: (.+)$/);
  if (approved) return `Approved ${reviewed(approved[1]!)}.`;
  const changes = message.match(/^Changes requested at ([\w-]+): ([\s\S]*)$/);
  if (changes) return changes[2]!.trim() || `Asked for changes to ${reviewed(changes[1]!)}.`;
  return message;
};

/** What one run was asked to do, in the person's words. Empty when it was only rendered again. */
export function asked(job: Job): string {
  if (job.appliedNotes?.length) {
    return job.appliedNotes
      .map((n) => (n.timeSec === undefined ? n.text : `At ${n.timeSec.toFixed(1)}s: ${n.text}`))
      .join("\n");
  }
  return job.kind === "render" || (job.version ?? 1) > 1 ? "" : job.spec.prompt;
}

/** What happened in one run, after it was asked for. */
export function storyOf(job: Job, events: JobEvent[]): StoryItem[] {
  const out: StoryItem[] = [];
  const modern = events.some((e) => e.kind === "say" || e.kind === "note");
  const cost: Partial<Record<Stage, number>> = job.stageCosts ?? {};
  let done: Set<Stage> | null = null;
  let since = 0;

  const say = (at: string, text: string) => {
    // A session's closing message is the last thing it said, handed back again.
    if (out.some((i) => i.kind === "ai" && i.text === text)) return;
    out.push({ kind: "ai", at, text });
  };

  for (const e of events) {
    const at = Date.parse(e.at);
    if (e.kind === "say") say(e.at, e.message);
    else if (e.kind === "note") out.push({ kind: "note", at: e.at, text: e.message });
    else if (e.kind === "log") {
      // Before the first stage there is only the project being created.
      if (!modern && done && job.kind !== "render" && soundsLikeAgent(e.message)) say(e.at, e.message);
    } else if (e.kind === "error") out.push({ kind: "note", at: e.at, text: e.message, bad: true });
    else if (e.kind === "steer") out.push({ kind: "you", at: e.at, text: e.message });
    else if (e.kind === "answer") {
      // An automatic run answers itself; that is not something you said.
      if ((e.data as { automatic?: boolean } | undefined)?.automatic) out.push({ kind: "note", at: e.at, text: e.message });
      else out.push({ kind: "you", at: e.at, text: answer(e.message) });
      // Time spent deciding is not time the step took.
      since = at;
    } else if (e.kind === "ask") {
      const asking = (e.data as { interaction?: Job["pending"] } | undefined)?.interaction;
      if (asking?.kind === "checkpoint") {
        out.push({ kind: "question", at: e.at, text: `Please review ${reviewed(asking.stage ?? "")}.`, options: [] });
      } else {
        for (const q of asking?.questions ?? [{ question: e.message, options: [] }]) {
          out.push({ kind: "question", at: e.at, text: q.question, options: q.options.map((o) => o.label) });
        }
      }
    } else if (e.kind === "stage") {
      const stages = (e.data as { stages?: StageState[] } | undefined)?.stages;
      if (!stages) continue;
      const now = new Set(stages.filter((s) => s.status === "done").map((s) => s.stage));
      // What was there when the run began is not something it did.
      if (done) {
        for (const stage of now) {
          if (done.has(stage) || !DONE[stage]) continue;
          out.push({ kind: "step", at: e.at, label: DONE[stage], ms: since ? at - since : undefined, usd: cost[stage] });
          since = at;
        }
      } else since = at;
      // A stage that was undone and done again is worth saying twice.
      done = now;
    }
  }
  return out;
}
