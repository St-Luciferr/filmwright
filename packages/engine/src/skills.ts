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
 * The skills a run is shown: those written for HyperFrames, plus any named in
 * `FILMWRIGHT_EXTRA_SKILLS`. Recognised by their text, not a list of names,
 * because upstream renames and splits them.
 */
export function videoSkills(): string[] | "all" {
  let names: string[];
  try {
    names = fs.readdirSync(config.skillsDir).filter((name) => {
      try {
        return /hyperframes/i.test(fs.readFileSync(path.join(config.skillsDir, name, "SKILL.md"), "utf8"));
      } catch {
        return false;
      }
    });
  } catch {
    names = [];
  }
  // None found: show whatever there is rather than hide a differently named pack.
  return names.length ? [...new Set([...names.sort(), ...config.extraSkills])] : "all";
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
 * The kinds that are ours: which of the installed guides cover each, and what
 * makes a video that kind rather than a promo with a different title.
 */
const KINDS: Partial<Record<Workflow, { guides: string[]; shape: string }>> = {
  "product-demo": {
    guides: ["types/launch.md", "types/explainer.md"],
    shape:
      "One real task in the product, from the first tap to the result. Say what the viewer will be able to do, do it, show it done. " +
      "Every screen is the real product: the recorded demo, an attached clip or a capture. Point at the control before it is used, and hold each result long enough to read.",
  },
  "social-ad": {
    guides: ["types/vertical.md", "types/launch.md"],
    shape:
      "A paid ad. The problem or the result is on screen in the first second; then one benefit, one piece of proof, one call to action held for at least two seconds. " +
      "One message only. Claim nothing the brief or the source does not support, and invent no price, review, number or deadline.",
  },
  "event-promo": {
    guides: ["types/launch.md"],
    shape:
      "What, when, where, and what to do next. The date and the action are the largest things on their frames and return on the last one. " +
      "Use only the details given; where one is missing, leave it out rather than guess it.",
  },
  tutorial: {
    guides: ["types/explainer.md"],
    shape:
      "Show the finished result first, then the steps that reach it, numbered, one action a frame, in the order they are done. " +
      "Each step shows the action happening, not a sentence about it. End on the result, with the one mistake to avoid if the material gives one.",
  },
  quiz: {
    guides: ["types/explainer.md", "types/vertical.md"],
    shape:
      "Question, time to think, answer, reason. Keep the question and its options on screen together, with a visible countdown of three to five seconds that no voice talks over. " +
      "Nothing before the reveal may hint at the answer. Then mark the right option and spend the longest frame on why it is right, and why the tempting one is not. " +
      "Check the answer before writing the script: a wrong one is worse than no video.",
  },
  "tips-list": {
    guides: ["types/explainer.md", "types/vertical.md"],
    shape:
      "Three to seven points, each with its number, one line and one picture of its own. Open by promising the best one, and put it last. " +
      "Keep the counter in one place and give every point the same rhythm, but not the same layout.",
  },
  "data-story": {
    guides: ["types/data.md"],
    shape:
      "One claim, proved by the figures given. Use only numbers from the brief or its source, name the source on screen, and start bar axes at zero.",
  },
  "footage-edit": {
    guides: ["overlays.md", "sound.md", "types/vertical.md"],
    shape:
      "The person's footage is the video; graphics only help it. Look through every clip first and list the usable moments with their times. " +
      "Open on the strongest one, cut on movement or on the beat, and trim every shot to where something happens. " +
      "Each frame is a clip at full size with at most a title or a label over it. Keep the clips' own sound where it carries the moment.",
  },
  "talking-head": {
    guides: ["overlays.md", "captions.md", "sound.md"],
    shape:
      "The speaker is the video. Transcribe the clip and cut only at the ends of sentences, taking out false starts, long pauses and repeats without changing what was meant. " +
      "Use the speaker's own audio, in sync with their lips. Punch in on emphasis, and add a graphic only where it shows what is being said. Nothing covers the face.",
  },
  testimonial: {
    guides: ["overlays.md", "captions.md", "sound.md"],
    shape:
      "The customer's own words: the problem, the change, the result. Transcribe first and build it from the most concrete sentences, open on the strongest, and name the speaker once if the brief does. " +
      "Never write, reword or voice a quote, and never join parts of sentences into something they did not say. With no recording and no real quote in the brief, make the case without one and say so.",
  },
  "character-story": {
    guides: ["types/character.md"],
    shape:
      "One character who wants something, meets a problem, and is changed by the end. The action carries the story; words come second.",
  },
  "anime-story": {
    guides: [],
    shape:
      "One episode of an anime. Original characters act and speak in a 3D world drawn with flat colours and lines. You write the script, design the characters and places in Blender code or go on with the ones from the last episode, record the voices and write a shot list. The platform moves the characters and draws the film. You write no HTML and no captions.",
  },
  "film-3d": {
    guides: [],
    shape:
      "A film of real-looking 3D shots, like a commercial or a documentary. You find the idea, write the script, record the sound, and build every shot in Blender code with the platform's kit. The platform draws the film. You write no HTML and no captions.",
  },
  "story-3d": {
    guides: [],
    shape:
      "Characters act out a short story in 3D. You write the script, design the characters and places in Blender code or use ones from an earlier episode, record the voices and write a shot list. The platform moves the characters and draws the film. You write no HTML and no captions.",
  },
};

/**
 * Where this workflow's guidance lives, as a line for the prompt. Naming a
 * skill that is not installed costs the agent turns looking for it; one run
 * spent 56 s installing one part-way through.
 */
export function workflowGuide(workflow: Workflow): string {
  const kind = KINDS[workflow];
  if (kind) {
    const guides = kind.guides
      .map((g) => path.join(config.skillsDir, "hyperframes/references", g))
      .filter((g) => fs.existsSync(g));
    return (
      `This is a kind of video defined by the platform, not a HyperFrames skill; do not look for one. ${kind.shape}` +
      (guides.length ? ` Craft guidance: ${guides.map((g) => `\`${g}\``).join(", ")}.` : "")
    );
  }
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
