import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config";
import { readTimeline } from "./timeline";
import type { VideoSpec } from "./types";

/**
 * Tell a new video about the one it follows.
 *
 * Most videos here belong to a series, and each prompt had to retell the last
 * episode ("continue directly from Part 5…"); one simply pasted the previous
 * job's URL. The previous project is still on disk, script, design and stills
 * included, so the brief points at it.
 */
const PARTS: [file: string, what: string][] = [
  ["SCRIPT.md", "what was said"],
  ["STORYBOARD.md", "how it was told, frame by frame"],
  ["frame.md", "the design: palette, type, spacing"],
  ["assets/images", "pictures you may copy and reuse"],
  ["assets/video", "clips you may copy and reuse"],
];

export function describePrevious(follows: VideoSpec["follows"]): string {
  if (!follows) return "";
  const dir = path.resolve(ROOT, follows.projectDir);
  const here = PARTS.filter(([file]) => fs.existsSync(path.join(dir, file)));
  if (!here.length) return "";
  const stills = lastStill(dir);
  return `
## The video before this one

This video follows "${follows.slug}". It is finished, and its project is at
\`${dir}\`. Read these before writing the script:

${here.map(([file, what]) => `- \`${path.join(dir, file)}\` — ${what}`).join("\n")}
${stills ? `- \`${stills}\` — its last frame, as rendered\n` : ""}
Keep what makes the two a pair: the design, the recurring characters, the voice
and the shape of the hook and the ending. Take the content from the intent above:
continue the story if the intent does, and never tell the previous one again.
Copy an asset into this project to reuse it. Do not change anything over there.
`;
}

/** The still captured for the final frame, when the project has a storyboard. */
function lastStill(dir: string): string | null {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "storyboard/manifest.json"), "utf8")) as {
      frames: { image?: string; start: number }[];
    };
    const image = manifest.frames.filter((f) => f.image).sort((a, b) => b.start - a.start)[0]?.image;
    const file = image && path.join(dir, image);
    return file && fs.existsSync(file) && readTimeline(dir).length ? file : null;
  } catch {
    return null;
  }
}
