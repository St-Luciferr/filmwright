import fs from "node:fs";
import path from "node:path";

/**
 * One GSAP build per project, at the address the pinned CLI serves locally.
 *
 * HyperFrames ships a copy of the GSAP version its own starter uses and serves
 * that exact URL from disk. Any other version or CDN is fetched over the
 * network on every page load, and loads a second GSAP next to the first. Frame
 * workers write the URL from memory: 30 of 79 script tags across the projects
 * on disk named a different version from the one beside them.
 */

/** What `hyperframes init` writes for the pinned CLI, if `index.html` cannot say. */
export const DEFAULT_GSAP = "3.15.0";

const GSAP_URL = new RegExp(
  "https?://(?:" +
    "cdn\\.jsdelivr\\.net/npm/gsap@(3\\.\\d+\\.\\d+)/dist|" +
    "unpkg\\.com/gsap@(3\\.\\d+\\.\\d+)/dist|" +
    "cdnjs\\.cloudflare\\.com/ajax/libs/gsap/(3\\.\\d+\\.\\d+)" +
    ")/([A-Za-z]+(?:\\.min)?\\.js)",
  "g",
);

export const gsapUrl = (version: string, file = "gsap.min.js"): string =>
  `https://cdn.jsdelivr.net/npm/gsap@${version}/dist/${file}`;

/** The version the project's `index.html` loads. */
export function projectGsap(projectDir: string): string {
  try {
    const html = fs.readFileSync(path.join(projectDir, "index.html"), "utf8");
    const match = new RegExp(GSAP_URL.source).exec(html);
    return match?.[1] ?? match?.[2] ?? match?.[3] ?? DEFAULT_GSAP;
  } catch {
    return DEFAULT_GSAP;
  }
}

/** Point every composition at the project's GSAP. Returns the files changed. */
export function normaliseGsap(projectDir: string): string[] {
  const version = projectGsap(projectDir);
  const changed: string[] = [];
  const visit = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(projectDir, dir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) visit(rel);
      else if (e.name.endsWith(".html")) fix(rel);
    }
  };
  const fix = (rel: string) => {
    const file = path.join(projectDir, rel);
    if (!fs.existsSync(file)) return;
    const before = fs.readFileSync(file, "utf8");
    const after = before.replace(GSAP_URL, (_m, _a, _b, _c, name: string) => gsapUrl(version, name));
    if (after === before) return;
    fs.writeFileSync(file, after, "utf8");
    changed.push(rel);
  };
  fix("index.html");
  visit("compositions");
  return changed;
}
