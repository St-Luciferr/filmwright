import fs from "node:fs";
import path from "node:path";
import { query, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { config } from "./config";
import { kitSection } from "./kits";
import { claim, releaseClaim, updateJob } from "./store";
import type { Job, PostCopy } from "./types";
import { YOUTUBE_SCHEMA, parseYouTube, youTubeOf, youTubePrompt, type Scene } from "./youtube";

/**
 * Title, caption and hashtags for a finished video.
 *
 * Written from the script that was actually approved, by one short session with
 * no tools and no access to anything else. It runs only when asked for, and its
 * cost is added to the job it was written for.
 */
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "caption", "hashtags"],
  properties: {
    title: { type: "string" },
    caption: { type: "string" },
    hashtags: { type: "array", items: { type: "string" } },
  },
};

const BUDGET_USD = 0.25;

const read = (dir: string, file: string) => {
  try {
    return fs.readFileSync(path.join(dir, file), "utf8").slice(0, 12_000);
  } catch {
    return "";
  }
};

export function postCopyPrompt(job: Job, script: string, scenes: Scene[] | null = null): string {
  return `Write the post that goes with a finished ${job.spec.destination} video.

- title: at most ${scenes ? 60 : 70} characters; the reason to watch, not a summary.
- caption: ${scenes ? "see below" : "1-3 short sentences, ending with the video's own call to action if it has one"}. Everything is in the language "${job.spec.language}".
- hashtags: 4 to 7, specific to the subject and audience before general ones.

Use only facts in the script and the instructions below. Do not invent numbers, prices, dates or claims.
${job.spec.audience ? `\nAudience: ${job.spec.audience}\n` : ""}
${kitSection({ aspect: job.spec.aspect, kit: job.spec.kit && { ...job.spec.kit, logo: undefined } })}

<script>
${script || job.spec.prompt}
</script>${scenes ? `\n\n${youTubePrompt(job.spec, scenes)}` : ""}`;
}

/** Normalise the model's answer, or null when there is nothing usable. */
export function parsePostCopy(raw: unknown): Pick<PostCopy, "title" | "caption" | "hashtags"> | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof r.title !== "string" || typeof r.caption !== "string" || !r.caption.trim()) return null;
  const tags = (Array.isArray(r.hashtags) ? r.hashtags : [])
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.replace(/[^\p{L}\p{M}\p{N}_]+/gu, ""))
    .filter(Boolean);
  return {
    title: r.title.trim(),
    caption: r.caption.trim(),
    hashtags: [...new Set(tags)].slice(0, 10).map((t) => `#${t}`),
  };
}

export async function writePostCopy(job: Job, projectDir: string): Promise<Job> {
  // Two clicks would be two paid calls.
  const key = `post-copy:${job.id}`;
  if (!(await claim(key))) throw new Error("The post is already being written.");
  try {
    const scenes = youTubeOf(job, projectDir);
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), scenes ? 110_000 : 55_000);
    const options: Options = {
      cwd: projectDir,
      model: config.copyModel,
      effort: "low",
      abortController: abort,
      maxBudgetUsd: BUDGET_USD,
      maxTurns: 4,
      settingSources: [],
      strictMcpConfig: true,
      tools: [],
      permissionMode: "dontAsk",
      outputFormat: { type: "json_schema", schema: scenes ? { ...SCHEMA, required: [...SCHEMA.required, "youtube"], properties: { ...SCHEMA.properties, youtube: YOUTUBE_SCHEMA } } : SCHEMA },
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "filmwright/0.1.0", CI: "1" },
    };
    let copy: (ReturnType<typeof parsePostCopy> & Pick<PostCopy, "youtube">) | null = null;
    let costUsd = 0;
    let problem: string | undefined;
    try {
      const prompt = postCopyPrompt(job, read(projectDir, "SCRIPT.md"), scenes);
      for await (const message of query({ prompt, options }) as AsyncIterable<SDKMessage>) {
        if (message.type !== "result") continue;
        costUsd = message.total_cost_usd ?? 0;
        if (message.subtype === "success") {
          copy = parsePostCopy(message.structured_output);
          if (copy && scenes) copy.youtube = parseYouTube((message.structured_output as { youtube?: unknown }).youtube, job.spec, scenes);
        } else problem = message.subtype;
      }
    } catch (err) {
      problem = abort.signal.aborted ? "it took too long" : err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(timer);
    }
    const updated = await updateJob(job.id, (j) => {
      // Spent either way.
      j.costUsd = (j.costUsd ?? 0) + costUsd;
      if (copy) j.postCopy = { ...copy, createdAt: new Date().toISOString(), costUsd };
    });
    if (!copy) throw new Error(`Could not write the post: ${problem ?? "the answer was not usable"}.`);
    if (!updated) throw new Error("That job no longer exists.");
    return updated;
  } finally {
    await releaseClaim(key);
  }
}
