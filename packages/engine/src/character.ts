import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Clip, VideoSpec } from "./types";

/**
 * Characters that move (ADR-0028).
 *
 * The first character video drew well and hardly moved: the run had written its
 * own rig, for a head and two hands. The kit in `packages/engine/character` is
 * the moving part, tested once: a jointed body, planted feet, reaching, a walk,
 * a mouth that follows the words. It has no art, so each film draws its own
 * people.
 */
const KIT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "character");
const RIG = path.join("assets", "rig");
/** The film's own characters, drawn once and used by every frame. */
const CAST = path.join(RIG, "cast.js");
export const SHEET = "compositions/character-sheet.html";

type Kind = Pick<VideoSpec, "workflow">;
const hasCast = (spec: Kind): boolean => spec.workflow === "character-story";

/** Put the kit in the project. Overwrites: the kit is the engine's, not the film's. */
export function placeCharacterKit(projectDir: string, spec: Kind): void {
  if (!hasCast(spec)) return;
  // A film made before the kit has a rig of its own.
  const rig = path.join(projectDir, RIG);
  if (fs.existsSync(rig) && !fs.existsSync(path.join(rig, "puppet.js"))) return;
  fs.mkdirSync(rig, { recursive: true });
  for (const file of ["puppet.js", "PUPPET.md"]) fs.copyFileSync(path.join(KIT, file), path.join(rig, file));
}

const hasKit = (projectDir: string, spec: Kind): boolean =>
  hasCast(spec) && fs.existsSync(path.join(projectDir, RIG, "puppet.js"));

/** What the orchestrator does before it dispatches anyone. */
export function castInstruction(projectDir: string, spec: Kind, opts: { sheet?: boolean } = {}): string {
  if (!hasKit(projectDir, spec)) return "";
  const drawn = fs.existsSync(path.join(projectDir, CAST));
  return [
    "## The characters",
    drawn
      ? `They are drawn, in \`${CAST}\`. Every frame uses them from there.`
      : `Before you dispatch anyone, read \`${RIG}/PUPPET.md\` and draw the characters yourself in \`${CAST}\`, ` +
        "on the platform's movement kit. Every frame uses that one file, so they look the same throughout.",
    opts.sheet
      ? `Then make \`${SHEET}\`, a still, plain sheet of the main character using that file: large and facing us, ` +
        "side on in mid-stride, reaching for something, and four faces including one speaking. No text but the name. " +
        "Take a snapshot, look at it, and fix what looks wrong: a part that has come loose, a face sliding off the head, " +
        "a character nobody would recognise in silhouette. It goes first in the preview, for 2 seconds, before the two frames."
      : "",
    "In each worker's context, add who is in the frame. If someone speaks in it, add the words with their times, " +
      "counted from the start of that frame, taken from the voice's word times.",
  ].filter(Boolean).join("\n\n") + "\n\n";
}

/** A line for each worker's context. */
export const castLine = (projectDir: string, spec: Kind): string =>
  hasKit(projectDir, spec)
    ? `Characters: read ${RIG}/PUPPET.md in full. Draw them only through ${CAST}, and move them only with puppet.js.\n`
    : "";

export const isSheet = (clip: Clip): boolean => clip.src?.includes(SHEET) ?? false;

const indexHas = (projectDir: string): boolean => {
  try {
    return fs.readFileSync(path.join(projectDir, "index.html"), "utf8").includes(SHEET);
  } catch {
    return false;
  }
};

/** What is missing from the look check, if anything. */
export function sheetProblem(projectDir: string, spec: Kind): string | null {
  if (!hasKit(projectDir, spec)) return null;
  if (!fs.existsSync(path.join(projectDir, CAST))) return `The characters are not drawn yet: \`${CAST}\` is missing.`;
  if (!fs.existsSync(path.join(projectDir, SHEET))) return `The character sheet, \`${SHEET}\`, is missing.`;
  return indexHas(projectDir) ? null : `The character sheet is not on the timeline in \`index.html\`.`;
}

/** The sheet is for the person, and must not end up in the video. */
export const sheetLeftIn = (projectDir: string): string | null =>
  indexHas(projectDir) ? `Take \`${SHEET}\` off the timeline in \`index.html\`. It was for the look check only.` : null;
