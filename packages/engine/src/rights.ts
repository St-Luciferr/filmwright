import fs from "node:fs";
import path from "node:path";

/**
 * What someone has to know about the media in a video before posting it.
 *
 * Every source is free, but free is not the same as unrestricted: some tracks
 * must be credited, and MusicGen's weights are licensed for non-commercial use.
 * The runs said so, at the bottom of a log nobody reads.
 */
export type Rights = {
  /** Lines to put in the description, ready to paste. */
  credits: string[];
  /** Things that may not be used the way a promo would use them. */
  limits: { what: string; why: string }[];
};

type Entry = {
  file?: string;
  title?: string;
  creator?: string;
  license?: string;
  source?: string;
  provider?: string;
};

const kindOf = (file: string): string =>
  /\/(bgm|music)\//.test(file)
    ? "The music"
    : /\/sfx\//.test(file)
      ? "A sound effect"
      : /\.(mp4|webm|mov)$/i.test(file)
        ? "A video clip"
        : /\.(wav|mp3|ogg|m4a)$/i.test(file)
          ? "A sound"
          : "An image";

/** Everything the composition mentions, as one text to look names up in. */
function composition(projectDir: string): string {
  const read = (f: string) => {
    try {
      return fs.readFileSync(f, "utf8");
    } catch {
      return "";
    }
  };
  let files: string[] = [];
  try {
    files = fs
      .readdirSync(path.join(projectDir, "compositions"), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".html"))
      .map((f) => path.join(projectDir, "compositions", f));
  } catch {
    // An older project may keep everything in index.html.
  }
  return [path.join(projectDir, "index.html"), ...files].map(read).join("\n");
}

export function rightsOf(projectDir: string): Rights {
  let log: string;
  try {
    log = fs.readFileSync(path.join(projectDir, ".media", "free-media.jsonl"), "utf8");
  } catch {
    return { credits: [], limits: [] };
  }
  // A file fetched twice is the later one.
  const latest = new Map<string, Entry>();
  for (const line of log.split("\n")) {
    try {
      const entry = JSON.parse(line) as Entry;
      if (typeof entry.file === "string") latest.set(entry.file, entry);
    } catch {
      // A line cut short by a crash.
    }
  }
  const used = composition(projectDir);
  const credits = new Set<string>();
  const limits: Rights["limits"] = [];
  for (const [file, entry] of latest) {
    if (!used.includes(path.basename(file))) continue;
    const licence = entry.license ?? "";
    const what = kindOf(file);
    if (entry.provider === "musicgen") {
      limits.push({
        what,
        why: "It was made on this computer by MusicGen, whose licence is for non-commercial use. Change it before using the video to promote or sell something.",
      });
    } else if (/\bnc\b/i.test(licence)) {
      limits.push({ what, why: `Its licence (${licence.toUpperCase()}) does not allow commercial use.` });
    }
    if (/^cc[- ]by\b/i.test(licence)) {
      const name = entry.title ? `"${entry.title}"` : what;
      credits.add(
        [`${name}${entry.creator ? ` by ${entry.creator}` : ""}`, licence.toUpperCase().replace(/^CC-BY/, "CC BY"), entry.source]
          .filter(Boolean)
          .join(" · "),
      );
    }
  }
  return { credits: [...credits], limits };
}
