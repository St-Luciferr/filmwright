/**
 * Draw one thumbnail (ADR-0035).
 *
 *   node scripts/thumbnail.mjs < plan.json
 *
 * The plan is `{ out, layout, words, picture, person?, ground, accent }`, with files as absolute paths.
 * A page is drawn by the browser the demos use, at 1920x1080, with nothing from the network.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { findBrowser } from "./lib/browser.mjs";

const FONTS = path.join(import.meta.dirname, "..", "assets", "fonts");
const url = (file) => pathToFileURL(file).href;
const escape = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const face = (file, range = "") =>
  `@font-face{font-family:Title;font-weight:900;src:url("${url(path.join(FONTS, file))}")${range && `;unicode-range:${range}`}}`;

/**
 * Where the words may be: never the bottom right corner, which YouTube covers
 * with the length of the video.
 */
const WORDS = {
  beside: "left:52px;top:60px;width:560px;height:600px;justify-content:center",
  colour: "left:600px;top:50px;width:630px;height:540px;justify-content:center",
  scene: "left:48px;bottom:48px;width:900px;height:340px;justify-content:flex-end",
};

const STYLE = {
  beside: ({ accent }) => `.words{text-shadow:0 .06em 0 #0008,0 0 .3em #000b}.words b{color:${accent}}`,
  colour: ({ ground, accent }) =>
    `.words{color:${ground}}.words b{display:inline-block;background:${ground};color:${accent};padding:.05em .16em .08em;margin:.08em 0 0 -.05em}`,
  scene: ({ ground, accent }) => `.words span{background:${ground};padding:.05em .18em .07em;margin-top:.07em}.words b{color:${accent}}`,
};

const BACK = {
  beside: ({ picture, ground, accent }) =>
    `<img class="fill crop" style="filter:blur(16px)" src="${picture}"><div class="fill" style="background:linear-gradient(90deg,${ground} 25%,${ground}77)"></div>` +
    `<div class="disc" style="background:${accent}"></div>`,
  colour: ({ accent }) => `<div class="fill" style="background:radial-gradient(circle at 24% 55%,#fff9,transparent 58%),${accent}"></div>`,
  scene: ({ picture, ground }) =>
    `<img class="fill crop" style="filter:brightness(1.12) saturate(1.1)" src="${picture}"><div class="fill" style="background:linear-gradient(0deg,${ground}cc,transparent 55%)"></div>`,
};

/** The subject stands on the left of `colour` and on the right of `beside`. `scene` is its own subject. */
function subject({ layout, picture, person }) {
  if (layout === "scene") return "";
  const side = layout === "colour" ? "left" : "right";
  if (person) return `<img class="who" style="${side}:-190px" src="${person}">`;
  return `<div class="card" style="${side}:-70px;rotate:${side === "left" ? -4 : 4}deg"><img class="crop" src="${picture}"></div>`;
}

/** The picture is cropped to its top, which leaves out captions and a logo in the corner. */
function page(plan) {
  const { layout, ground } = plan;
  return `<!doctype html><meta charset="utf-8"><style>
${face("montserrat-latin-900.woff2")}
${face("montserrat-latin-ext-900.woff2", "U+0100-02FF,U+1E00-1EFF")}
*{margin:0;box-sizing:border-box}
body{width:1280px;height:720px;overflow:hidden;position:relative;background:${ground};font:900 100px/.96 Title,"Noto Sans Devanagari","Noto Sans",sans-serif}
.fill{position:absolute;inset:0;width:100%;height:100%}
.crop{object-fit:cover;object-position:top;scale:1.24;transform-origin:50% 0}
.disc{position:absolute;width:640px;height:640px;border-radius:50%;left:640px;top:60px}
.who{position:absolute;bottom:-14px;height:780px;filter:drop-shadow(0 0 3px #fff) drop-shadow(0 0 3px #fff) drop-shadow(0 18px 30px #0009)}
.card{position:absolute;top:140px;width:640px;height:440px;overflow:hidden;border-radius:22px;border:8px solid #fff;box-shadow:0 30px 60px #0009}
.card img{width:100%;height:100%}
.words{position:absolute;${WORDS[layout]};display:flex;flex-direction:column;align-items:flex-start;text-transform:uppercase;letter-spacing:-.02em;color:#fff}
.words span{white-space:nowrap;display:block}
${STYLE[layout](plan)}
</style><body>${BACK[layout](plan)}${subject(plan)}<div class="words"></div></body>`;
}

/** Runs in the page: break the words into the lines that let them be largest. */
function fit(words) {
  const box = document.querySelector(".words");
  let best = null;
  for (let breaks = 0; breaks < 1 << (words.length - 1); breaks++) {
    const lines = [[]];
    words.forEach((word, i) => {
      lines.at(-1).push(i === words.length - 1 ? `<b>${word}</b>` : word);
      if ((breaks >> i) & 1) lines.push([]);
    });
    box.innerHTML = lines.map((l) => `<span>${l.join(" ")}</span>`).join("");
    box.style.fontSize = "100px";
    const rows = [...box.children].map((c) => c.getBoundingClientRect());
    const wide = Math.max(...rows.map((r) => r.width));
    const size = Math.min(230, 100 * Math.min(box.clientWidth / wide, box.clientHeight / (rows.at(-1).bottom - rows[0].top)));
    if (!best || size > best.size + 1) best = { size, html: box.innerHTML };
  }
  box.innerHTML = best.html;
  box.style.fontSize = `${best.size}px`;
}

const plan = JSON.parse(fs.readFileSync(0, "utf8"));
const { chromium } = await import("playwright-core");
const executablePath = findBrowser();
if (!executablePath) {
  console.error("No browser was found. Run `npx playwright install chromium` once.");
  process.exit(1);
}
const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-thumbnail-"));
const browser = await chromium.launch({ executablePath });
try {
  const file = path.join(dir, "page.html");
  await fsp.writeFile(file, page({ ...plan, picture: url(plan.picture), person: plan.person && url(plan.person) }));
  const tab = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  await tab.route((u) => u.protocol !== "file:", (r) => r.abort());
  await tab.goto(url(file));
  await tab.evaluate(() => Promise.all(["A", "ā"].map((c) => document.fonts.load("900 20px Title", c))));
  await tab.evaluate(fit, plan.words.trim().split(/\s+/).map(escape));
  await tab.screenshot({ path: plan.out, type: "jpeg", quality: 90 });
} finally {
  await browser.close();
  await fsp.rm(dir, { recursive: true, force: true });
}
