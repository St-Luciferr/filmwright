import fs from "node:fs";
import path from "node:path";
import { readCaptions } from "./captions";
import { isFrame, readTimeline } from "./timeline";
import { THUMBNAIL_WORDS, type Job, type PostCopy, type VideoSpec, type YouTubeCopy } from "./types";
import { voiceLines } from "./voice-change";

/**
 * What YouTube asks for besides the video (ADR-0035). The words come from the
 * same short session as the post. When a chapter starts, how long things may be
 * and what must be credited are not left to it.
 */
const TITLE = 100;
const DESCRIPTION = 5000;
const TAGS = 500;
/** YouTube shows no chapters at all unless there are three, each this long, from 0:00. */
const MIN_CHAPTERS = 3;
const MIN_CHAPTER_SECONDS = 10;

/** A Short is on YouTube too. */
export const forYouTube = ({ destination }: Pick<VideoSpec, "destination">): boolean => destination.startsWith("youtube");

export type Scene = { start: number; duration: number; name: string; shows?: string; said: string };

/** The scenes in order, with what is seen and said in each. */
export function scenesOf(projectDir: string): Scene[] {
  let board = "";
  try {
    board = fs.readFileSync(path.join(projectDir, "STORYBOARD.md"), "utf8");
  } catch {
    // An imported or very old project.
  }
  const blocks = board.split(/^## /m).slice(1);
  const clips = readTimeline(projectDir).filter(isFrame);
  let lines: { start: number; text: string }[] = [];
  try {
    lines = voiceLines(projectDir);
  } catch {
    // Its words were not kept, so the captions say them.
  }
  const cues = lines.length ? [] : (readCaptions(projectDir) ?? []);
  return clips.map((clip) => {
    const block = blocks.find((b) => clip.src && b.includes(clip.src));
    const inside = (at: number) => at >= clip.start && at < clip.start + clip.duration;
    return {
      start: clip.start,
      duration: clip.duration,
      name: block?.split("\n")[0]!.trim() || clip.id,
      shows: block?.match(/^- scene:\s*(.+)$/m)?.[1]?.trim(),
      said: [...lines.filter((l) => inside(l.start)), ...cues.filter((c) => inside(c.start))].map((l) => l.text).join(" "),
    };
  });
}

export const stamp = (seconds: number): string => {
  const s = Math.floor(seconds);
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`;
};

const thumbnails = (spec: VideoSpec): boolean => spec.aspect === "16:9";

export const YOUTUBE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["titles", "tags", "chapters", "thumbnails", "ground", "accent"],
  properties: {
    titles: { type: "array", items: { type: "string" } },
    tags: { type: "array", items: { type: "string" } },
    chapters: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["scene", "title"], properties: { scene: { type: "integer" }, title: { type: "string" } } },
    },
    thumbnails: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["words", "scene", "look"],
        properties: { words: { type: "string" }, scene: { type: "integer" }, look: { type: "string" } },
      },
    },
    ground: { type: "string" },
    accent: { type: "string" },
  },
};

export function youTubePrompt(spec: VideoSpec, scenes: Scene[]): string {
  const looks = spec.character?.list ?? [];
  return `It goes on YouTube, so \`caption\` is the description there, and \`youtube\` holds the rest.

- caption: first two short sentences that say what the viewer gets, in the words they would search for, because only those show before "more". Then a blank line and one paragraph on what it covers and who it is for. No chapters, links, credits or hashtags: they are added for you.
- titles: two others, each on a different idea from \`title\` and from each other. For all three: at most 60 characters, with the subject in the first 40. Concrete, and true of this video. No words in capitals for effect, and no "amazing", "secret" or "ultimate".
- tags: 5 to 12 things people type to find this, the way they spell them. Nothing off the subject.
- chapters: ${scenes.length >= MIN_CHAPTERS && spec.aspect === "16:9" ? "where a new part begins, as the number of the scene it starts with and a name of 2 to 5 words. The first is scene 1. Join scenes that belong together: about one chapter a minute, 3 to 12 in all, none under 10 seconds." : "none, an empty list."}
- thumbnails: ${
    thumbnails(spec)
      ? `three different ideas. \`words\`: 2 or 3 words, never over ${THUMBNAIL_WORDS} or 24 letters, that do not repeat the titles. Say them as a person would out loud: "It never saw the sky" is over the limit, so "Never seen the sky", not "Never saw sky". They make someone curious and the video must bear them out. The last word is the one in colour. \`scene\`: the scene whose picture suits it. The third has only that picture and the words, so choose the scene that is most striking to look at and has little text in it. \`look\`: ${
          looks.length
            ? `the expression of ${spec.character!.name}, strong enough to read at the size of a stamp. In the first the character stands on the right with the words on the left, in the second the other way round, so do not have them point away from the words. The third has none: "".`
            : `"".`
        }`
      : "none, an empty list."
  }
- ground, accent: two colours for the thumbnails as #rrggbb, from the brand rules or the look of the video. \`ground\` is very dark, \`accent\` is bright and stands out on it.
${looks.length && thumbnails(spec) ? `\n<expressions>\n${looks.map((l) => `${l.name}: ${l.about}`).join("\n")}\n</expressions>\n` : ""}
<scenes>
${scenes.map((s, i) => `${i + 1}. ${stamp(s.start)} ${s.name}${s.shows ? ` | shows: ${s.shows}` : ""}${s.said ? ` | says: ${s.said.slice(0, 400)}` : ""}`).join("\n")}
</scenes>`;
}

/** YouTube refuses angle brackets in titles and descriptions. */
const plain = (raw: unknown): string => (typeof raw === "string" ? raw.replace(/[<>]/g, "").trim() : "");
const list = (raw: unknown): Record<string, unknown>[] => (Array.isArray(raw) ? raw.filter((r) => r && typeof r === "object") : []);

/** How light a colour is, 0 to 1. */
const light = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function parseYouTube(raw: unknown, spec: VideoSpec, scenes: Scene[]): YouTubeCopy {
  const r = (raw ?? {}) as Record<string, unknown>;
  const strings = (v: unknown) => (Array.isArray(v) ? v : []).map(plain).filter(Boolean);

  const tags: string[] = [];
  for (const tag of new Set(strings(r.tags).map((t) => t.replace(/[,#]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean))) {
    if ([...tags, tag].join(",").length <= TAGS) tags.push(tag);
  }

  // A chapter under ten seconds would take all of them away, so it joins the one before.
  const end = Math.max(0, ...scenes.map((s) => s.start + s.duration));
  const chapters: YouTubeCopy["chapters"] = [];
  const asked = list(r.chapters)
    .map((c) => ({ scene: scenes[Number(c.scene) - 1], title: plain(c.title).replace(/\s+/g, " ") }))
    .filter((c): c is { scene: Scene; title: string } => Boolean(c.scene && c.title))
    .sort((a, b) => a.scene.start - b.scene.start);
  for (const { scene, title } of asked) {
    const at = chapters.length ? Math.floor(scene.start) : 0;
    if (chapters.length && at - chapters.at(-1)!.at < MIN_CHAPTER_SECONDS) continue;
    if (end - at >= MIN_CHAPTER_SECONDS) chapters.push({ at, title });
  }

  const [ground, accent] = [r.ground, r.accent].map((c) => (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null));
  const readable = ground && accent && light(accent) - light(ground) > 0.3;
  return {
    titles: [...new Set(strings(r.titles).map((t) => t.slice(0, TITLE)))].slice(0, 3),
    tags,
    chapters: chapters.length >= MIN_CHAPTERS ? chapters : [],
    thumbnails: thumbnails(spec)
      ? list(r.thumbnails).slice(0, 3).flatMap((t) => {
          const words = plain(t.words).split(/\s+/).slice(0, THUMBNAIL_WORDS).join(" ").slice(0, 40).trim();
          const scene = scenes[Number(t.scene) - 1] ?? scenes[0];
          const look = spec.character?.list.find((l) => l.name === t.look)?.name;
          // Late in the scene, when what it shows has arrived.
          return words ? [{ words, at: scene ? Number((scene.start + scene.duration * 0.7).toFixed(1)) : 1, ...(look ? { look } : {}) }] : [];
        })
      : [],
    ground: readable ? ground : "#0b1220",
    accent: readable ? accent : "#ffc21a",
  };
}

/** The whole description, ready to paste. What must be credited is never what gets cut. */
export function youTubeDescription(post: PostCopy, credits: string[]): string {
  const chapters = post.youtube?.chapters ?? [];
  const after = [
    chapters.map((c) => `${stamp(c.at)} ${c.title}`).join("\n"),
    credits.length ? `Credits\n${credits.join("\n")}` : "",
    post.hashtags.join(" "),
  ].filter(Boolean).map((p) => p.replace(/[<>]/g, "")).join("\n\n");
  return [post.caption.replace(/[<>]/g, "").slice(0, Math.max(0, DESCRIPTION - after.length - 2)).trim(), after].filter(Boolean).join("\n\n");
}

/** The scenes to write about, or null for a video that goes somewhere else. */
export const youTubeOf = (job: Pick<Job, "spec">, projectDir: string): Scene[] | null => (forYouTube(job.spec) ? scenesOf(projectDir) : null);
