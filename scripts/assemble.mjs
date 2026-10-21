#!/usr/bin/env node
/**
 * Run a workflow's index assembler so it can be run more than once.
 *
 *   node scripts/assemble.mjs <path/to/assemble-index.mjs> --storyboard STORYBOARD.md --hyperframes .
 *
 * The product-launch assembler hoists each frame's approved `<video>` to the
 * host root, and writes the frame file back *without* it, leaving a comment.
 * Assembling a second time — after any frame fix, which is every run with
 * check findings — then finds no video and drops the footage. Three of the four
 * runs that cut the person's own clips (16–21 Oct) lost footage this way, and
 * each worked around it by hand: restoring frames from a saved copy, splicing
 * the element back in, hand-placing the clips in `index.html`.
 *
 * It also emits the hoisted clips after every frame, so a full-canvas clip —
 * the footage the frame was drawn over — ends up on top of that frame's
 * overlays (DOM order is paint order).
 *
 * This wrapper makes both right without changing the workflow's script:
 *   1. puts back every clip the assembler took out of a frame file on an
 *      earlier run, from `.hyperframes/hoisted-videos/<frame>.json`;
 *   2. saves each frame's approved clips there before running the assembler;
 *   3. after it, moves full-canvas hoisted clips to the start of the root, so
 *      they paint under the frames as they did inside them;
 *   4. re-applies what the person changed by hand in the timeline editor
 *      (`.hyperframes/manual-edits.json`, see lib/manual-edits.mjs), which the
 *      assembler knows nothing about and would otherwise undo.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LEDGER, applyLedger } from "./lib/manual-edits.mjs";

export const HOIST_MARK = "<!-- approved frame video hoisted by assemble-index -->";
const VIDEO = /<video\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/video\s*>/gi;

const approved = (attrs) => /\bdata-frame-video\s*=\s*["']approved["']/i.test(attrs);

/** The approved `<video>` elements in a frame, as written. Comments, scripts and styles are skipped. */
export function approvedVideos(html) {
  const blank = (m) => " ".repeat(m.length);
  const scan = html
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/<script\b[\s\S]*?<\/script[^>]*>/gi, blank)
    .replace(/<style\b[\s\S]*?<\/style[^>]*>/gi, blank);
  const out = [];
  for (const m of html.matchAll(VIDEO)) {
    if (scan[m.index] === "<" && approved(m[1])) out.push(m[0]);
  }
  return out;
}

/** Put saved clips back where the assembler left its marks, in order. */
export function restoreVideos(html, saved) {
  let i = 0;
  const restored = html.replaceAll(HOIST_MARK, (mark) => (i < saved.length ? saved[i++] : mark));
  return { html: restored, restored: i, missing: (html.split(HOIST_MARK).length - 1) - i };
}

/**
 * Move hoisted clips that cover the whole canvas to just inside the root
 * element, ahead of the frames. Smaller clips (a screen inside a device) keep
 * the assembler's placement.
 */
export function videosUnderFrames(index) {
  const root = /<div\b[^>]*\bid="root"[^>]*>/.exec(index);
  if (!root) return { html: index, moved: 0 };
  const w = /data-width="(\d+)"/.exec(root[0])?.[1];
  const h = /data-height="(\d+)"/.exec(root[0])?.[1];
  if (!w || !h) return { html: index, moved: 0 };
  const full = new RegExp(
    `[ \\t]*<video\\b[^>]*?\\bstyle="position:absolute;left:0px;top:0px;width:${w}px;height:${h}px;[^"]*"[^>]*>[\\s\\S]*?</video\\s*>\\n?`,
    "g",
  );
  const head = index.slice(0, root.index + root[0].length);
  const rest = index.slice(root.index + root[0].length);
  const moved = [];
  const remaining = rest.replace(full, (m) => {
    moved.push(m.endsWith("\n") ? m : `${m}\n`);
    return "";
  });
  if (!moved.length) return { html: index, moved: 0 };
  return { html: `${head}\n${moved.join("")}${remaining.replace(/^\n/, "")}`, moved: moved.length };
}

function main(argv) {
  const [assembler, ...args] = argv;
  if (!assembler || !fs.existsSync(assembler)) {
    console.error("usage: assemble.mjs <assemble-index.mjs> --storyboard STORYBOARD.md --hyperframes .");
    return 2;
  }
  const at = args.indexOf("--hyperframes");
  const project = path.resolve(at >= 0 && args[at + 1] ? args[at + 1] : ".");
  const framesDir = path.join(project, "compositions", "frames");
  const stashDir = path.join(project, ".hyperframes", "hoisted-videos");

  const frames = fs.existsSync(framesDir)
    ? fs.readdirSync(framesDir).filter((f) => f.endsWith(".html")).sort()
    : [];
  for (const name of frames) {
    const file = path.join(framesDir, name);
    const stash = path.join(stashDir, `${path.basename(name, ".html")}.json`);
    let html = fs.readFileSync(file, "utf8");
    if (html.includes(HOIST_MARK)) {
      const saved = fs.existsSync(stash) ? JSON.parse(fs.readFileSync(stash, "utf8")) : [];
      const r = restoreVideos(html, saved);
      if (r.restored) {
        html = r.html;
        fs.writeFileSync(file, html);
        console.log(`assemble: put ${r.restored} clip(s) back into ${name} from the last assembly`);
      }
      if (r.missing) {
        console.warn(
          `assemble: ${name} lost ${r.missing} clip(s) to an earlier assembly and none is saved — ` +
            "re-dispatch its frame worker so the frame declares its video again",
        );
      }
    }
    const videos = approvedVideos(html);
    if (videos.length) {
      fs.mkdirSync(stashDir, { recursive: true });
      fs.writeFileSync(stash, JSON.stringify(videos, null, 2));
    } else if (!html.includes(HOIST_MARK)) {
      fs.rmSync(stash, { force: true });
    }
  }

  const res = spawnSync(process.execPath, [assembler, ...args], { stdio: "inherit", cwd: process.cwd() });
  if (res.status !== 0) return res.status ?? 1;

  const indexFile = path.join(project, "index.html");
  if (fs.existsSync(indexFile)) {
    let { html, moved } = videosUnderFrames(fs.readFileSync(indexFile, "utf8"));
    if (moved) console.log(`assemble: ${moved} full-frame clip(s) placed under the frames`);
    const ledgerFile = path.join(project, LEDGER);
    let applied = [];
    if (fs.existsSync(ledgerFile)) {
      ({ html, applied } = applyLedger(html, JSON.parse(fs.readFileSync(ledgerFile, "utf8"))));
      for (const line of applied) console.log(`assemble: hand edit — ${line}`);
    }
    if (moved || applied.length) fs.writeFileSync(indexFile, html);
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exit(main(process.argv.slice(2)));
}
