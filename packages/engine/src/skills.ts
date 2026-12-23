import fs from "node:fs";
import path from "node:path";
import { config } from "./config";
import type { Workflow } from "./types";

/**
 * What the installed HyperFrames skills can and cannot do for a run.
 *
 * `hyperframes init` compares the skills with GitHub on every call and
 * reinstalls them when they differ. In one measured run that was a 73 s clone
 * in front of the first token, and it moves the skills ahead of the CLI this
 * platform pins. So a machine that already has them skips the comparison;
 * update them on purpose with `npx hyperframes skills update`.
 *
 * The motion guide marks a pack new enough to have the folded references.
 */
export function skillsReady(): boolean {
  return (
    fs.existsSync(path.join(config.skillsDir, "hyperframes", "SKILL.md")) &&
    fs.existsSync(path.join(config.skillsDir, "hyperframes", "references", "motion.md"))
  );
}

/**
 * Newer HyperFrames releases folded the per-workflow skills into reference
 * files inside `hyperframes`. Which file covers a workflow that has no skill of
 * its own any more.
 */
const FOLDED_INTO: Partial<Record<Workflow, string>> = {
  "product-launch-video": "references/types/launch.md",
  "faceless-explainer": "references/types/explainer.md",
  "music-to-video": "references/types/music.md",
  "motion-graphics": "references/motion.md",
  "general-video": "references/film.md",
};

/**
 * Where this workflow's guidance lives, as a line for the prompt. Naming a
 * skill that is not installed costs the agent turns looking for it; one run
 * spent 56 s installing one part-way through.
 */
export function workflowGuide(workflow: Workflow): string {
  if (fs.existsSync(path.join(config.skillsDir, workflow, "SKILL.md"))) {
    return `Its skill is \`/${workflow}\`.`;
  }
  const file = FOLDED_INTO[workflow];
  const full = file && path.join(config.skillsDir, "hyperframes", file);
  if (full && fs.existsSync(full)) {
    return `It has no separate skill on this machine: its guidance is \`${full}\`. Do not look for, or install, a \`${workflow}\` skill.`;
  }
  return "If no skill of that name is installed, follow `/hyperframes` alone; do not install one.";
}
