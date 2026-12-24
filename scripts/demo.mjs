#!/usr/bin/env node
/**
 * demo — record a real product being used, as footage for a video.
 *
 *   node scripts/demo.mjs look   <url | steps.json> [--size phone] [--shot look.png]
 *   node scripts/demo.mjs record <steps.json> --out assets/video/demo.mp4 [--fit]
 *   node scripts/demo.mjs login  <url>
 *
 * The steps are data, not a script, so the same file records the same demo
 * again after the site changes. Pages outside the site are refused, as are
 * controls that buy, delete or sign out (lib/demo.mjs).
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { MAX_SECONDS, SIZES, forbidden, hostAllowed, parseSteps, timeline } from "./lib/demo.mjs";

const run = promisify(execFile);
const ROOT = path.join(import.meta.dirname, "..");
/** Signed-in browser sessions. Private: never in git, never copied into a project. */
const SESSIONS = path.join(ROOT, "data", "sessions");
const FPS = 30;

const die = (message) => {
  console.error(`demo: ${message}`);
  process.exit(1);
};

// ── browser ─────────────────────────────────────────────────────────────────

function newest(dir, ...rest) {
  if (!fs.existsSync(dir)) return null;
  const rank = (s) => (s.match(/\d+/g) ?? []).map(Number);
  const cmp = (a, b) => {
    const [x, y] = [rank(a), rank(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return (y[i] ?? 0) - (x[i] ?? 0);
    return 0;
  };
  for (const d of fs.readdirSync(dir).filter((d) => rest[0].test(d)).sort(cmp)) {
    for (const file of rest.slice(1)) if (fs.existsSync(path.join(dir, d, file))) return path.join(dir, d, file);
  }
  return null;
}

/** A browser already on this machine: the one that renders, or Playwright's. */
function findBrowser(headed) {
  const declared = process.env.FILMWRIGHT_BROWSER;
  if (declared && fs.existsSync(declared)) return declared;
  const cache = path.join(os.homedir(), ".cache");
  const playwright = path.join(cache, "ms-playwright");
  const system = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  const full =
    newest(playwright, /^chromium-\d/, "chrome-linux64/chrome", "chrome-linux/chrome") ?? system.find((f) => fs.existsSync(f)) ?? null;
  if (headed) return full;
  return (
    newest(path.join(cache, "hyperframes/chrome/chrome-headless-shell"), /./, "chrome-headless-shell-linux64/chrome-headless-shell") ??
    newest(playwright, /^chromium_headless_shell-/, "chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux/headless_shell") ??
    full
  );
}

async function launch({ headed = false, scale = 1 } = {}) {
  let chromium;
  try {
    ({ chromium } = await import("playwright-core"));
  } catch {
    die("Playwright is not installed. Run `npm install` in the filmwright folder.");
  }
  const executablePath = findBrowser(headed);
  if (!executablePath) die("no browser found. Run `npx playwright install chromium`.");
  return chromium.launch({
    executablePath,
    headless: !headed,
    // A real scale factor, not an emulated one: the screencast is captured at
    // the window's own size, and an emulated phone comes out at 360 px wide.
    args: headed ? [] : [`--force-device-scale-factor=${scale}`, "--hide-scrollbars"],
  });
}

// ── sessions and hosts ──────────────────────────────────────────────────────

const bare = (host) => host.toLowerCase().replace(/^www\./, "");

/** Sites this project may open: `demo.json` from the engine, or the URL's own. */
function allowedHosts(url) {
  try {
    const { hosts } = JSON.parse(fs.readFileSync("demo.json", "utf8"));
    if (Array.isArray(hosts) && hosts.length) return hosts.map(bare);
  } catch {
    /* run by hand, outside a project */
  }
  return [bare(new URL(url).hostname)];
}

/** The saved sign-in for a site, or for a parent of it. */
function sessionFor(url) {
  const parts = bare(new URL(url).hostname).split(".");
  for (let i = 0; i < Math.max(1, parts.length - 1); i++) {
    const file = path.join(SESSIONS, `${parts.slice(i).join(".")}.json`);
    if (fs.existsSync(file)) return file;
  }
  return undefined;
}

// ── page helpers ────────────────────────────────────────────────────────────

/** Draws the pointer, and a ripple where it presses. Runs inside the page. */
function overlay({ phone }) {
  if (window.top !== window) return;
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none";
  const root = host.attachShadow({ mode: "closed" });
  const dot = document.createElement("div");
  dot.style.cssText = phone
    ? "position:absolute;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(20,20,30,.28);border:2px solid rgba(255,255,255,.85);box-shadow:0 1px 6px rgba(0,0,0,.35);opacity:0;transition:opacity .2s,transform .12s"
    : "position:absolute;width:22px;height:30px;opacity:0;transition:opacity .2s,transform .12s;background:#111;clip-path:polygon(0 0,0 78%,24% 60%,42% 96%,58% 88%,41% 54%,72% 52%);filter:drop-shadow(0 0 1px #fff)";
  root.append(dot);
  const mount = () => document.documentElement && !host.isConnected && document.documentElement.append(host);
  new MutationObserver(mount).observe(document, { childList: true, subtree: true });
  mount();
  let idle;
  addEventListener("mousemove", (e) => {
    dot.style.left = `${e.clientX}px`;
    dot.style.top = `${e.clientY}px`;
    dot.style.opacity = "1";
    clearTimeout(idle);
    if (phone) idle = setTimeout(() => (dot.style.opacity = "0"), 700);
  }, true);
  addEventListener("mousedown", (e) => {
    dot.style.transform = "scale(.8)";
    const ring = document.createElement("div");
    ring.style.cssText = `position:absolute;left:${e.clientX}px;top:${e.clientY}px;width:20px;height:20px;margin:-10px;border-radius:50%;border:3px solid rgba(255,255,255,.9);box-shadow:0 0 0 2px rgba(20,20,30,.3)`;
    root.append(ring);
    ring.animate([{ transform: "scale(.6)", opacity: 1 }, { transform: "scale(3.4)", opacity: 0 }], { duration: 480, easing: "ease-out" }).onfinish = () => ring.remove();
  }, true);
  addEventListener("mouseup", () => (dot.style.transform = "none"), true);
}

/**
 * Blur what viewers should not see. Runs inside the page, from its first
 * moment: mutation callbacks finish before the browser paints, so a name that
 * arrives with a new page is never on screen unblurred, not for one frame.
 */
function conceal({ hide, emails }) {
  const BLUR = "blur(9px)";
  const css = hide.filter((h) => h.startsWith("css=")).map((h) => h.slice(4));
  const words = hide.filter((h) => !h.startsWith("css=")).map((h) => h.toLowerCase());
  const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
  const secret = (t) => t && ((emails && EMAIL.test(t)) || words.some((w) => t.toLowerCase().includes(w)));
  const blur = (el) => el?.style?.setProperty("filter", BLUR, "important");
  const check = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const el = node.parentElement;
      if (!el || /^(SCRIPT|STYLE)$/.test(el.tagName)) return;
      if (secret(node.data)) return blur(el);
      // Text split over siblings ("Asha" + "Rai") is only whole further up. Blur the
      // smallest element that holds all of it, not the bar it sits in.
      for (let up = el, i = 0; up && i < 3 && up.textContent.length < 200; up = up.parentElement, i++) {
        if (secret(up.textContent)) {
          if (![...up.querySelectorAll("*")].some((c) => secret(c.textContent))) blur(up);
          return;
        }
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    for (const sel of css) {
      try {
        if (node.matches(sel)) blur(node);
      } catch {
        /* not a selector */
      }
    }
    if (/^(INPUT|TEXTAREA)$/.test(node.tagName) && (secret(node.value) || secret(node.placeholder))) blur(node);
    for (const child of node.childNodes) check(child);
    if (node.shadowRoot) watch(node.shadowRoot);
  };
  const watch = (root) => {
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "childList") m.addedNodes.forEach(check);
        else if (m.type === "characterData") check(m.target);
        // A framework that rewrites the style attribute takes the blur with it.
        else if (m.target.style?.filter !== BLUR) check(m.target);
      }
    }).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "id", "style", "value"] });
    root.childNodes.forEach(check);
  };
  watch(document);
  addEventListener("input", (e) => check(e.target), true);
}

const visible = async (locator) => {
  const n = Math.min(await locator.count(), 12);
  for (let i = 0; i < n; i++) if (await locator.nth(i).isVisible()) return locator.nth(i);
  return null;
};

/** Find what a person would mean by these words: a control first, then any text. */
async function find(page, words, { field = false, timeout = 8000 } = {}) {
  const until = Date.now() + timeout;
  const tries = words.startsWith("css=")
    ? [() => page.locator(words.slice(4))]
    : [true, false].flatMap((exact) => [
        ...(field ? [] : ["button", "link", "radio", "checkbox", "tab", "menuitem", "option"].map((role) => () => page.getByRole(role, { name: words, exact }))),
        () => page.getByLabel(words, { exact }),
        () => page.getByPlaceholder(words, { exact }),
        ...(field ? [() => page.getByRole("textbox", { name: words, exact })] : [() => page.getByText(words, { exact })]),
      ]);
  do {
    for (const attempt of tries) {
      const hit = await visible(attempt());
      if (hit) return hit;
    }
    await page.waitForTimeout(150);
  } while (Date.now() < until);
  throw new Error(`nothing visible matches "${words}". Run \`look\` with the steps so far to see what is there.`);
}

const settle = async (page) => {
  await page.waitForLoadState("load", { timeout: 20_000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready.then(() => {})).catch(() => {});
};

async function openPage(browser, spec) {
  const { width, height, scale } = SIZES[spec.size];
  const phone = spec.size === "phone";
  const hosts = allowedHosts(spec.url);
  if (!hostAllowed(spec.url, hosts)) throw new Error(`${spec.url} is not a site this video may record (${hosts.join(", ")})`);
  const session = sessionFor(spec.url);
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    isMobile: phone,
    hasTouch: phone,
    storageState: session,
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  context.setDefaultTimeout(15_000);
  const refused = [];
  await context.route("**/*", (route) => {
    const request = route.request();
    if (request.isNavigationRequest() && !request.frame().parentFrame() && !hostAllowed(request.url(), hosts)) {
      refused.push(new URL(request.url()).hostname);
      return route.abort();
    }
    return route.continue();
  });
  if (spec.hide.length || session) await context.addInitScript(conceal, { hide: spec.hide, emails: Boolean(session) });
  await context.addInitScript(overlay, { phone });
  const page = await context.newPage();
  // A demo stays in one window; a new one would be recorded by nobody.
  context.on("page", (other) => other !== page && other.close().catch(() => {}));
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.goto(spec.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await settle(page);
  return { context, page, refused, signedIn: Boolean(session) };
}

/** Do the steps, reporting when each began and which waits to cut. */
async function perform(page, spec, { mark = () => {}, cut = () => {}, refused = [], pace = 1 } = {}) {
  const now = () => Date.now() / 1000;
  const size = page.viewportSize();
  let mouse = { x: size.width * 0.5, y: size.height * 0.75 };
  const glide = async (x, y) => {
    const steps = Math.max(2, Math.round((pace * Math.hypot(x - mouse.x, y - mouse.y)) / 18));
    const from = mouse;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      await page.mouse.move(from.x + (x - from.x) * ease, from.y + (y - from.y) * ease);
      await page.waitForTimeout(12 * pace);
    }
    mouse = { x, y };
  };
  const scrollTo = async (locator) => {
    await locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < 60 || r.bottom > innerHeight - 60) el.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    let last = null;
    for (let i = 0; i < 30; i++) {
      const box = await locator.boundingBox();
      if (box && last !== null && Math.abs(box.y - last) < 0.5) return box;
      last = box?.y ?? null;
      await page.waitForTimeout(80);
    }
    return locator.boundingBox();
  };
  const press = async (locator, box) => {
    const label = await locator.evaluate((el) => {
      const control = el.closest("button,a,[role=button],input,label") ?? el;
      return [control.innerText, control.value, control.getAttribute("aria-label"), control.title].filter(Boolean).join(" ").slice(0, 200);
    });
    const never = forbidden(label);
    if (never) throw new Error(`will not press "${label.trim().slice(0, 60)}": a recording never uses a control that says "${never}"`);
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await glide(x, y);
    await page.waitForTimeout(120 * pace);
    await page.mouse.down();
    await page.waitForTimeout(70 * pace);
    await page.mouse.up();
  };

  for (const [i, step] of spec.steps.entries()) {
    const began = now();
    const url = page.url();
    let box = null;
    try {
      if (step.wait) await page.waitForTimeout(step.wait * 1000 * pace);
      else if (step.press) await page.keyboard.press(step.press);
      else if (step.goto) {
        await page.goto(new URL(step.goto, page.url()).href, { waitUntil: "domcontentloaded" });
        await settle(page);
        cut(began + 0.1, now());
      } else if (step.waitFor) {
        await find(page, step.waitFor, { timeout: 45_000 });
        // Nobody wants to watch a spinner: keep enough to see that it loads.
        if (!step.show) cut(began + 0.6, now() - 0.1);
      } else if (step.scroll !== undefined) {
        if (typeof step.scroll === "string") box = await scrollTo(await find(page, step.scroll));
        else {
          await page.evaluate((y) => scrollBy({ top: y, behavior: "smooth" }), step.scroll);
          await page.waitForTimeout(700 * pace);
        }
      } else {
        const target = await find(page, step.tap ?? step.type.into, { field: Boolean(step.type) });
        // Time spent waiting for the control to appear is not part of the demo.
        cut(began + 0.6, now());
        if (step.type && (await target.getAttribute("type")) === "password") {
          throw new Error("will not type a password. Sign in once with `demo.mjs login <url>` instead.");
        }
        box = await scrollTo(target);
        if (!box) throw new Error("the control moved away before it could be pressed");
        await press(target, box);
        if (step.type) {
          await target.fill("");
          await target.pressSequentially(step.type.text, { delay: 55 * pace });
        }
      }
      await page.waitForTimeout(350 * pace);
      if (!step.goto && page.url().split("#")[0] !== url.split("#")[0]) {
        const loading = now();
        await settle(page);
        cut(loading + 0.2, now());
      }
      if (refused.length) throw new Error(`that leads to ${refused[0]}, which this video may not open`);
    } catch (err) {
      throw new Error(`step ${i + 1} (${JSON.stringify(step).slice(0, 120)}): ${err.message.split("\n")[0]}`);
    }
    mark({ step: i + 1, action: Object.keys(step).find((k) => k !== "label" && k !== "show"), label: step.label, began, ended: now(), box, size });
  }
}

// ── commands ────────────────────────────────────────────────────────────────

async function readSpec(source, size) {
  if (/^https?:\/\//.test(source)) return parseSteps({ url: source, size });
  let raw;
  try {
    raw = JSON.parse(await fsp.readFile(source, "utf8"));
  } catch (err) {
    throw new Error(`could not read ${source}: ${err.message}`);
  }
  return parseSteps({ ...raw, ...(size ? { size } : {}) });
}

/** Show what is on screen, after any steps, so the next step can name it. */
async function cmdLook(args) {
  const spec = await readSpec(args._[1] ?? die("usage: look <url | steps.json>"), args.size);
  const browser = await launch({ scale: SIZES[spec.size].scale });
  try {
    const { page, refused, signedIn } = await openPage(browser, spec);
    let problem = null;
    await perform(page, spec, { refused, pace: 0.2 }).catch((err) => (problem = err));
    const shot = args.shot ?? "look.png";
    await page.screenshot({ path: shot });
    console.log(`${await page.title()} — ${page.url()}${signedIn ? " (signed in)" : ""}\n`);
    console.log((await page.locator("body").ariaSnapshot()).split("\n").slice(0, 160).join("\n"));
    console.log(`\nscreenshot: ${shot}`);
    if (problem) throw problem;
  } finally {
    await browser.close();
  }
}

async function cmdRecord(args) {
  const file = args._[1] ?? die("usage: record <steps.json> --out assets/video/demo.mp4");
  const out = args.out ?? die("--out is required");
  if (path.extname(out) !== ".mp4") die("--out must end in .mp4");
  const spec = await readSpec(file);
  if (!spec.steps.length) die("the steps file has no steps");
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-demo-"));
  const browser = await launch({ scale: SIZES[spec.size].scale });
  try {
    const { context, page, refused } = await openPage(browser, spec);
    const { width, height, scale } = SIZES[spec.size];
    const frames = [];
    const writes = [];
    const cdp = await context.newCDPSession(page);
    cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      const last = frames.at(-1);
      if (last && metadata.timestamp - last.at < 0.6 / FPS) return;
      const name = path.join(dir, `${String(frames.length).padStart(6, "0")}.jpg`);
      frames.push({ at: metadata.timestamp, file: name });
      writes.push(fsp.writeFile(name, Buffer.from(data, "base64")));
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: width * scale, maxHeight: height * scale });
    const marks = [];
    const cuts = [];
    await page.waitForTimeout(150);
    const start = Date.now() / 1000;
    await page.waitForTimeout(500);
    await perform(page, spec, { refused, mark: (m) => marks.push(m), cut: (a, b) => cuts.push([a, b]) });
    await page.waitForTimeout(600);
    const end = Date.now() / 1000;
    await cdp.send("Page.stopScreencast");
    await Promise.all(writes);
    const line = timeline(frames, start, end, cuts, FPS);
    if (!line.frames.length) throw new Error("the browser sent no frames");
    if (line.duration > MAX_SECONDS) throw new Error(`the demo is ${line.duration.toFixed(0)}s; keep it under ${MAX_SECONDS}s`);

    const list = path.join(dir, "frames.txt");
    // The concat demuxer drops the last entry's duration unless it is repeated.
    await fsp.writeFile(list, line.frames.map((f) => `file '${f.file}'\nduration ${f.seconds.toFixed(4)}`).join("\n") + `\nfile '${line.frames.at(-1).file}'\n`);
    const meta = out.replace(/\.mp4$/, ".json");
    // Recording again for a cut that is already timed: keep the length it had.
    const before = args.fit && fs.existsSync(meta) ? JSON.parse(await fsp.readFile(meta, "utf8")).seconds : null;
    const seconds = before ?? line.duration;
    await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });
    const tmp = path.join(path.dirname(path.resolve(out)), `.${path.basename(out, ".mp4")}.recording.mp4`);
    await run("ffmpeg", [
      "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list,
      "-vf", `fps=${FPS},tpad=stop_mode=clone:stop_duration=${before ? 30 : 1},scale=${width * scale}:${height * scale}:flags=lanczos,format=yuv420p`,
      "-t", seconds.toFixed(3), "-c:v", "libx264", "-preset", "fast", "-crf", "17",
      "-g", String(FPS), "-keyint_min", String(FPS), "-sc_threshold", "0", "-movflags", "+faststart", tmp,
    ], { timeout: 5 * 60_000 });
    await fsp.rename(tmp, out);
    const round = (n) => Math.round(n * 100) / 100;
    const steps = marks.map((m) => ({
      step: m.step,
      action: m.action,
      ...(m.label ? { label: m.label } : {}),
      start: round(line.at(m.began)),
      end: round(line.at(m.ended)),
      // Where on the frame, 0 to 1, so a zoom can be aimed at it.
      ...(m.box ? { x: round((m.box.x + m.box.width / 2) / m.size.width), y: round((m.box.y + m.box.height / 2) / m.size.height) } : {}),
    }));
    await fsp.writeFile(meta, `${JSON.stringify({ source: file, url: spec.url, seconds: round(seconds), width: width * scale, height: height * scale, steps }, null, 2)}\n`);
    console.log(`recorded ${out} — ${seconds.toFixed(2)}s, ${width * scale}x${height * scale}, ${line.frames.length} frames`);
    if (before && Math.abs(before - line.duration) > 0.5) {
      console.log(`note: this take ran ${line.duration.toFixed(1)}s and was fitted to the ${before}s the video allows. Check the moments still line up.`);
    }
    for (const s of steps) console.log(`  ${s.start.toFixed(2)}–${s.end.toFixed(2)}s  ${s.action}${s.label ? ` — ${s.label}` : ""}${s.x !== undefined ? `  at (${s.x}, ${s.y})` : ""}`);
  } finally {
    await browser.close().catch(() => {});
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

/** Open a window for the person to sign in, and keep the session for later. */
async function cmdLogin(args) {
  const url = args._[1] ?? die("usage: login <url>");
  const host = bare(new URL(url).hostname);
  const browser = await launch({ headed: true });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();
  await page.goto(url);
  console.log(`Sign in to ${host} in the window that opened. Use a demo account if you have one: what it shows can end up in a video.`);
  console.log("Press Enter here when you are signed in.");
  await new Promise((resolve) => process.stdin.once("data", resolve));
  await fsp.mkdir(SESSIONS, { recursive: true, mode: 0o700 });
  const file = path.join(SESSIONS, `${host}.json`);
  await fsp.writeFile(file, JSON.stringify(await context.storageState({ indexedDB: true })), { mode: 0o600 });
  await fsp.chmod(file, 0o600);
  await browser.close();
  console.log(`Saved. Demos of ${host} will be recorded signed in. To forget it, delete ${file}`);
  process.exit(0);
}

const args = { _: [] };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith("--")) args._.push(a);
  else if (process.argv[i + 1] === undefined || process.argv[i + 1].startsWith("--")) args[a.slice(2)] = true;
  else args[a.slice(2)] = process.argv[++i];
}
const COMMANDS = { look: cmdLook, record: cmdRecord, login: cmdLogin };
if (!COMMANDS[args._[0]]) die("usage: demo <look|record|login>");
try {
  await COMMANDS[args._[0]](args);
} catch (err) {
  die(err instanceof Error ? err.message : String(err));
}
