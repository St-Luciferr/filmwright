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
  ["episode.json", "the cast, their clothes and voices, and every shot, for a 3D story"],
  ["frame.md", "the design: palette, type, spacing"],
  ["assets/images", "pictures you may copy and reuse"],
  ["assets/video", "clips you may copy and reuse"],
];

export function describePrevious(follows: VideoSpec["follows"], language = "en"): string {
  if (!follows) return "";
  const dir = path.resolve(ROOT, follows.projectDir);
  const here = PARTS.filter(([file]) => fs.existsSync(path.join(dir, file)));
  if (!here.length) return "";
  if (follows.translate) {
    const parts = here.map(([file, what]) => `- \`${path.join(dir, file)}\` — ${what}`).join("\n");
    return `
## The video this is a version of

This is "${follows.slug}" again, in another language: ${language}. The finished original is at
\`${dir}\`:

${parts}
- \`${path.join(dir, "index.html")}\` and \`${path.join(dir, "compositions")}\` — the video itself

Keep its scenes, their order, the design, the pictures, the music and the sound effects:
copy the files into this project and work on the copies. Do not capture, draw or find
anything the original already has. What changes is every word that is said or shown.

- Write each line as someone who speaks ${language} would say it, not word for word. Keep
  names, prices and web addresses.
- Make the voice again in ${language}, then set the scenes, captions and motion to its new
  timing. Lines get longer or shorter; the pictures follow the voice.
- If people speak in the footage, keep their own voices and timing, and put the words on
  screen in ${language}.
- Check that the longer words still fit, and that the font has every letter.

Do not change anything in the original project.
`;
  }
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

/** "ne" as "Nepali". */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
