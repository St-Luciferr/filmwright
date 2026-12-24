import fs from "node:fs";
import path from "node:path";

/**
 * Say a brand's terms the way its kit says to.
 *
 * `pronunciations.json` is written into the project by the engine from the brand
 * kit. It is applied here, where every voice line passes, rather than asked of
 * the agent: "it is M.E.C.E.E" was given as a revision note three times.
 */
export function readPronunciations(dir) {
  try {
    const rows = JSON.parse(fs.readFileSync(path.join(dir, "pronunciations.json"), "utf8"));
    return Array.isArray(rows) ? rows.filter((r) => typeof r?.write === "string" && r.write && typeof r.say === "string") : [];
  } catch {
    return [];
  }
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `text` as it should be spoken. Whole terms only, any case, longest first. */
export function pronounce(text, rows) {
  if (!rows.length) return text;
  const bySpelling = new Map(rows.map((r) => [r.write.toLowerCase(), r.say]));
  const terms = [...bySpelling.keys()].sort((a, b) => b.length - a.length).map(escape);
  // One pass, so what one term is replaced with is never matched by another.
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.join("|")})(?![\\p{L}\\p{N}])`, "giu");
  return text.replace(pattern, (m) => bySpelling.get(m.toLowerCase()) ?? m);
}
