#!/usr/bin/env node
/**
 * blender — short 3D shots, rendered on this machine.
 *
 *   node scripts/blender.mjs setup
 *   node scripts/blender.mjs still  <scene.py> --aspect 9:16 --frame 30 --out shot.png
 *   node scripts/blender.mjs render <scene.py> --aspect 9:16 --seconds 4 --out assets/video/shot.mp4
 *
 * The scene script builds the scene; this decides how it is rendered, so a shot
 * always matches the video's frame and cannot tie the machine up for hours.
 */
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const CACHE = path.join(process.env.FILMWRIGHT_MEDIA_CACHE || path.join(os.homedir(), ".cache", "filmwright"), "blender");
const SITE = "https://download.blender.org/release";
const FPS = 30;
const MAX_SECONDS = 6;
/** Longest a shot may take, judged from one frame. */
const MAX_RENDER_MINUTES = Number(process.env.FILMWRIGHT_BLENDER_MINUTES) || 20;
/**
 * The graphics card draws every frame at full size. Without a usable one, the
 * processor traces a smaller picture and every second frame, shown twice:
 * frames made up in between smear text on a screen.
 */
const CARD = { name: "graphics card", step: 1, scale: 1 };
const PROCESSOR = { name: "processor", step: 2, scale: 2 / 3 };
const ASPECTS = { "9:16": [1080, 1920], "16:9": [1920, 1080], "1:1": [1080, 1080] };

const die = (message) => {
  console.error(`blender: ${message}`);
  process.exit(1);
};

const numbers = (s) => (s.match(/\d+/g) ?? []).map(Number);
const newer = (a, b) => {
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
};

/** The managed copy, or one the person installed. */
export async function findBlender() {
  const declared = process.env.FILMWRIGHT_BLENDER;
  if (declared) return fs.existsSync(declared) ? declared : null;
  if (fs.existsSync(CACHE)) {
    for (const dir of fs.readdirSync(CACHE).filter((d) => d.startsWith("blender-")).sort(newer)) {
      const file = path.join(CACHE, dir, "blender");
      if (fs.existsSync(file)) return file;
    }
  }
  return run("which", ["blender"]).then((r) => r.stdout.trim() || null, () => null);
}

const get = async (url, timeout = 30_000) => {
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      return res;
    } catch (err) {
      if (tries === 4) throw new Error(`could not reach ${url} (${err.cause?.code ?? err.message})`);
      await new Promise((r) => setTimeout(r, tries * 2000));
    }
  }
};

/** Install the newest release into the cache: no root, nothing outside it. */
async function cmdSetup() {
  const have = await findBlender();
  if (have) return console.log(`blender: ready (${have})`);
  if (process.platform !== "linux" || process.arch !== "x64") {
    die("install Blender from https://www.blender.org/download/ and set FILMWRIGHT_BLENDER to it");
  }
  const links = async (url, re) => [...(await (await get(url)).text()).matchAll(re)].map((m) => m[1]);
  const series = (await links(`${SITE}/`, /href="(Blender\d+\.\d+)\/"/g)).sort(newer);
  let found = null;
  for (const dir of series.slice(0, 3)) {
    const [file] = (await links(`${SITE}/${dir}/`, /href="(blender-\d+\.\d+\.\d+-linux-x64\.tar\.xz)"/g)).sort(newer);
    if (file) {
      found = { dir, file };
      break;
    }
  }
  if (!found) die("no release found on download.blender.org");
  const version = numbers(found.file).slice(0, 3).join(".");
  const sums = await (await get(`${SITE}/${found.dir}/blender-${version}.sha256`)).text();
  const expected = sums.split("\n").find((l) => l.includes(found.file))?.trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{64}$/.test(expected ?? "")) die("the release has no checksum to verify against");

  await fsp.mkdir(CACHE, { recursive: true });
  const { bavail, bsize } = await fsp.statfs(CACHE);
  if (bavail * bsize < 4e9) die("needs 4 GB free while installing (about 1.5 GB after)");
  const archive = path.join(CACHE, found.file);
  const unpack = await fsp.mkdtemp(path.join(CACHE, ".unpack-"));
  try {
    const res = await get(`${SITE}/${found.dir}/${found.file}`, 60 * 60_000);
    console.log(`blender: downloading ${version} (${Math.round(Number(res.headers.get("content-length")) / 1e6)} MB)`);
    const hash = crypto.createHash("sha256");
    await pipeline(Readable.fromWeb(res.body), async function* (chunks) {
      for await (const c of chunks) {
        hash.update(c);
        yield c;
      }
    }, fs.createWriteStream(archive));
    if (hash.digest("hex") !== expected) throw new Error("the download does not match Blender's published checksum");
    await run("tar", ["-xJf", archive, "-C", unpack, "--strip-components=1"], { timeout: 10 * 60_000 });
    await fsp.rename(unpack, path.join(CACHE, `blender-${version}`));
  } finally {
    await fsp.rm(archive, { force: true });
    await fsp.rm(unpack, { recursive: true, force: true });
  }
  const { stdout } = await run(path.join(CACHE, `blender-${version}`, "blender"), ["--version"]);
  console.log(`blender: ready (${stdout.split("\n")[0]})`);
}

/** Runs after the scene script, so nothing the script sets here survives. */
const settings = ({ width, height, last, how }) => `
import bpy
s = bpy.context.scene
if s.camera is None:
    cams = [o for o in s.objects if o.type == "CAMERA"]
    if not cams:
        raise SystemExit("FILMWRIGHT: the scene has no camera")
    s.camera = cams[0]
r = s.render
${
  how === CARD
    ? `names = {"BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"}
for name in names:
    try:
        r.engine = name
    except TypeError:
        pass
if r.engine not in names:
    raise SystemExit("FILMWRIGHT: this Blender has no EEVEE")
s.eevee.taa_render_samples = 16`
    : `r.engine = "CYCLES"
s.cycles.device = "CPU"
s.cycles.samples = 24
s.cycles.use_adaptive_sampling = True
s.cycles.adaptive_threshold = 0.08
s.cycles.use_denoising = True
s.cycles.max_bounces = 4
s.cycles.caustics_reflective = False
s.cycles.caustics_refractive = False`
}
# Blender's film-like default turns a white screen grey and shifts brand colours.
s.view_settings.view_transform = "Standard"
s.view_settings.look = "None"
s.view_settings.exposure, s.view_settings.gamma = 0, 1
r.use_persistent_data = True
r.resolution_x, r.resolution_y = ${width}, ${height}
r.resolution_percentage = 100
r.fps, r.fps_base = ${FPS}, 1
r.use_motion_blur = False
r.threads_mode = "FIXED"
r.threads = ${Math.max(1, os.cpus().length - 1)}
r.image_settings.file_format = "PNG"
r.image_settings.color_mode = "RGB"
s.frame_start, s.frame_end = 1, ${last}
`;

/** Resolves to the seconds the last frame took. */
async function blender(script, dir, size, last, how, frames, timeout) {
  const bin = (await findBlender()) ?? die("Blender is not installed. The person can run `npm run setup -- --only blender`.");
  const after = path.join(dir, "settings.py");
  await fsp.writeFile(after, settings({ ...size, last, how }));
  const args = ["--background", "--factory-startup", "--python-exit-code", "3", "--python", script, "--python", after, "-o", path.join(dir, "f_####"), ...frames];
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], timeout });
    let tail = "";
    const began = Date.now();
    for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (tail = (tail + d).slice(-6000)));
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) {
        const took = [...tail.matchAll(/Time: ((?:\d+:)+\d+(?:\.\d+)?)/g)].at(-1)?.[1];
        return resolve(took ? took.split(":").reduce((sum, n) => sum * 60 + Number(n), 0) : (Date.now() - began) / 1000);
      }
      if (signal) return reject(new Error("the render took too long and was stopped"));
      const why = tail.split("\n").filter((l) => /FILMWRIGHT:|Error|line \d+/.test(l)).slice(-4).join("\n");
      reject(new Error(why || tail.slice(-600)));
    });
  });
}

const input = (args) => {
  const script = args._[1] ?? die("name the scene script (blender/<name>.py)");
  if (!fs.existsSync(script)) die(`no such file: ${script}`);
  const size = ASPECTS[args.aspect ?? "9:16"] ?? die(`--aspect must be one of ${Object.keys(ASPECTS).join(", ")}`);
  if (!args.out) die("--out is required");
  return { script: path.resolve(script), out: args.out, width: size[0], height: size[1] };
};

const pngs = (dir) => fs.readdirSync(dir).filter((f) => /^f_\d+\.png$/.test(f)).sort();
const temp = () => fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-blender-"));

async function cmdStill(args) {
  const { script, out, width, height } = input(args);
  const frame = Math.min(MAX_SECONDS * FPS, Math.max(1, Math.round(Number(args.frame ?? 1)) || 1));
  const dir = await temp();
  try {
    const began = Date.now();
    const draw = (how) => blender(script, dir, { width: width / 2, height: height / 2 }, frame, how, ["-f", String(frame)], 5 * 60_000);
    await draw(CARD).catch(() => draw(PROCESSOR));
    await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });
    await fsp.copyFile(path.join(dir, pngs(dir)[0] ?? die("Blender wrote no picture")), out);
    console.log(`still ${out} — frame ${frame} at half size, ${((Date.now() - began) / 1000).toFixed(0)}s`);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

async function cmdRender(args) {
  const { script, out, width, height } = input(args);
  const seconds = Number(args.seconds);
  if (!(seconds >= 0.5 && seconds <= MAX_SECONDS)) die(`--seconds must be between 0.5 and ${MAX_SECONDS}`);
  if (path.extname(out) !== ".mp4") die("--out must end in .mp4");
  const last = Math.round(seconds * FPS);
  const dir = await temp();
  try {
    const began = Date.now();
    const sizeFor = (how) => ({ width: Math.round((width * how.scale) / 2) * 2, height: Math.round((height * how.scale) / 2) * 2 });
    // Two frames, timing the second: the first also prepares the materials.
    const middle = Math.max(1, Math.round(last / 2));
    const estimate = async (how) => {
      const each = await blender(script, dir, sizeFor(how), last, how, ["-f", `${middle},${middle + 1}`], 5 * 60_000);
      return { how, each, frames: Math.ceil(last / how.step), minutes: (each * Math.ceil(last / how.step)) / 60 };
    };
    let plan = await estimate(CARD).catch(() => null);
    if (!plan || plan.minutes > MAX_RENDER_MINUTES) {
      const other = await estimate(PROCESSOR).catch((err) => {
        if (!plan) throw err;
        return plan;
      });
      if (!plan || other.minutes < plan.minutes) plan = other;
    }
    const { how, each, frames, minutes } = plan;
    if (minutes > MAX_RENDER_MINUTES) {
      throw new Error(
        `one frame took ${each.toFixed(0)}s, so this shot would take about ${minutes.toFixed(0)} minutes (limit ${MAX_RENDER_MINUTES}). ` +
          "Use fewer objects and lights, no glass or volume, or a shorter shot.",
      );
    }
    console.log(`one frame took ${each.toFixed(1)}s on the ${how.name}; rendering ${frames} frames, about ${Math.ceil(minutes)} min`);
    await Promise.all(pngs(dir).map((f) => fsp.rm(path.join(dir, f))));
    await blender(script, dir, sizeFor(how), last, how, ["-j", String(how.step), "-a"], (MAX_RENDER_MINUTES + 5) * 60_000);
    const list = pngs(dir);
    if (!list.length) throw new Error("Blender wrote no frames");
    await fsp.writeFile(path.join(dir, "list.txt"), list.map((f) => `file '${path.join(dir, f)}'\nduration ${how.step / FPS}`).join("\n") + `\nfile '${path.join(dir, list.at(-1))}'\n`);
    await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });
    const tmp = path.join(path.dirname(path.resolve(out)), `.${path.basename(out, ".mp4")}.rendering.mp4`);
    await run("ffmpeg", [
      "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"),
      "-vf", `fps=${FPS},tpad=stop_mode=clone:stop_duration=1,scale=${width}:${height}:flags=lanczos,format=yuv420p`,
      "-t", seconds.toFixed(3), "-c:v", "libx264", "-preset", "fast", "-crf", "17",
      "-g", String(FPS), "-keyint_min", String(FPS), "-sc_threshold", "0", "-movflags", "+faststart", tmp,
    ], { timeout: 15 * 60_000 });
    await fsp.rename(tmp, out);
    console.log(`rendered ${out} — ${seconds.toFixed(2)}s, ${width}x${height}, in ${((Date.now() - began) / 60_000).toFixed(1)} min`);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  const args = { _: [] };
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a.startsWith("--")) args[a.slice(2)] = process.argv[++i];
    else args._.push(a);
  }
  const COMMANDS = { setup: cmdSetup, still: cmdStill, render: cmdRender };
  if (!COMMANDS[args._[0]]) die("usage: blender <setup|still|render>");
  try {
    await COMMANDS[args._[0]](args);
  } catch (err) {
    die(err instanceof Error ? err.message : String(err));
  }
}
