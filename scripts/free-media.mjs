#!/usr/bin/env node
/**
 * free-media — every media asset a run needs, from sources that cost nothing.
 *
 * This is the only media fetcher the agent is given. Each provider here is
 * either a local model or a public endpoint that needs no account, no key and
 * no subscription, which is what makes the platform's "free" promise something
 * the code enforces rather than something the prompt asks for politely.
 *
 * Two things it does that a hand-rolled `curl` in the agent's turn does not:
 * results are seeded from the intent, so a re-render fetches the same asset;
 * and every Creative Commons download is written to an attribution ledger, so
 * the licence obligation survives past the turn that incurred it.
 *
 *   node scripts/free-media.mjs voice   --text "..."   --out assets/voice/01.wav [--frame 1 --caption "..."]
 *                                        in an English line, *word* is stressed and [0.4] is a pause; --delivery natural is flatter
 *   node scripts/free-media.mjs music   --intent "..." --out assets/bgm/track.wav --seconds 25
 *   node scripts/free-media.mjs image   --intent "..." --out assets/images/f01.jpg
 *   node scripts/free-media.mjs footage --intent "..." --out assets/video/f01.mp4 --seconds 4
 *   node scripts/free-media.mjs sfx     --intent "..." --out assets/sfx/whoosh.wav
 *   node scripts/free-media.mjs import  "<the person's clip>" --out assets/video/clip1.mp4
 *   node scripts/free-media.mjs import  "<their picture or sound>" --out assets/images/logo.png | assets/bgm/track.wav [--seconds 25]
 *   node scripts/free-media.mjs transcribe assets/video/clip1.mp4
 *   node scripts/free-media.mjs normalize [--dir assets]
 *   node scripts/free-media.mjs doctor
 */
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { alignWords } from "./lib/align-words.mjs";
import { sentenceTimes, withoutMarks } from "./lib/marks.mjs";
import { pronounce, readPronunciations } from "./lib/pronounce.mjs";
import { rankMusic, seconds as lengthOf } from "./lib/music-library.mjs";
import { normalizeClip, normalizeDir, seekProblems } from "./lib/footage.mjs";

const run = promisify(execFile);

/**
 * Load the repo's `.env`, if there is one.
 *
 * The engine does this for anything it spawns; doing it here too means a
 * hand-run script honours the same declared values — the pinned CLI version,
 * and the interpreter `hyperframes tts` needs. Shell variables still win.
 */
function loadDotEnv() {
  const file = path.join(import.meta.dirname, "..", ".env");
  if (!fs.existsSync(file)) return;
  try {
    process.loadEnvFile(file);
  } catch (err) {
    console.warn(`could not read ${file}: ${err.message}`);
  }
}
loadDotEnv();

const UA = "filmwright/0.1 (free-media)";
const OPENVERSE = "https://api.openverse.org/v1";
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const POLLINATIONS = "https://image.pollinations.ai/prompt";
const ARCHIVE = "https://archive.org";
const INCOMPETECH = "https://incompetech.com/music/royalty-free";

/** Where downloaded libraries and synthesised assets are kept between runs. */
const CACHE_DIR =
  process.env.FILMWRIGHT_MEDIA_CACHE ?? path.join(os.homedir(), ".cache", "filmwright");

// ── argv ────────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) out[a.slice(2, eq)] = a.slice(eq + 1);
      else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[a.slice(2)] = argv[++i];
      else out[a.slice(2)] = true;
    } else out._.push(a);
  }
  return out;
}

const die = (message) => {
  console.error(`free-media: ${message}`);
  process.exit(1);
};

/**
 * Stable per-intent seed, so a re-run of the same brief fetches the same asset.
 *
 * Seven hex digits, not eight: Pollinations answers 500 to any seed at or above
 * 2^31, and a 28-bit space is far more than enough to keep frames distinct.
 */
const seedOf = (text) =>
  parseInt(crypto.createHash("sha256").update(text).digest("hex").slice(0, 7), 16);

// ── io ──────────────────────────────────────────────────────────────────────

/**
 * Every request has a ceiling. Without one a host that accepts the connection
 * and then says nothing holds the whole media stage: two measured runs sat on a
 * single Openverse request for 301 s and 602 s. A search answers in seconds; a
 * file gets longer, and longer still when it is footage.
 */
const SEARCH_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
/** One of up to eight interchangeable results: cheaper to move on than to wait. */
const CANDIDATE_TIMEOUT_MS = 30_000;
const LARGE_DOWNLOAD_TIMEOUT_MS = 240_000;

async function timedFetch(url, init, ms) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  } catch (err) {
    throw timeoutError(err, url, ms);
  }
}

const timeoutError = (err, url, ms) =>
  err?.name === "TimeoutError"
    ? new Error(`no answer from ${new URL(url).host} within ${ms / 1000}s`)
    : err;

async function fetchJson(url) {
  const init = { headers: { "user-agent": UA, accept: "application/json" } };
  const attempt = async () => {
    const res = await timedFetch(url, init, SEARCH_TIMEOUT_MS);
    // Read here, so a body that stalls is retried like a request that does.
    const body = await res.text().catch((err) => {
      throw timeoutError(err, url, SEARCH_TIMEOUT_MS);
    });
    return { res, body };
  };
  // One retry: a stalled search is usually a one-off.
  const { res, body } = await attempt().catch(attempt);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} from ${new URL(url).host}`);
  return JSON.parse(body);
}

async function download(url, dest, ms = DOWNLOAD_TIMEOUT_MS) {
  const res = await timedFetch(url, { headers: { "user-agent": UA }, redirect: "follow" }, ms);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} downloading ${url}`);
  const body = await res.arrayBuffer().catch((err) => {
    throw timeoutError(err, url, ms);
  });
  const buf = Buffer.from(body);
  if (buf.length < 1024) throw new Error(`suspiciously small download (${buf.length} bytes)`);
  await fsp.mkdir(path.dirname(path.resolve(dest)), { recursive: true });
  await fsp.writeFile(dest, buf);
  return buf.length;
}

const ffprobe = async (file) => {
  try {
    const { stdout } = await run("ffprobe", [
      "-v", "error", "-show_entries", "format=duration",
      "-of", "default=nw=1:nk=1", file,
    ]);
    const d = Number(stdout.trim());
    return Number.isFinite(d) ? d : null;
  } catch {
    return null;
  }
};

/**
 * Record what was taken and under what licence.
 *
 * CC-BY and CC-BY-SA assets carry a credit obligation that outlives the agent
 * turn that downloaded them, so it goes to disk next to the asset — a ledger
 * line for machines, ATTRIBUTION.md for the human who ships the video.
 */
async function credit(outPath, record) {
  const project = process.cwd();
  const rel = path.relative(project, path.resolve(outPath));
  const entry = { at: new Date().toISOString(), file: rel, ...record };

  const dir = path.join(project, ".media");
  await fsp.mkdir(dir, { recursive: true });
  await fsp.appendFile(path.join(dir, "free-media.jsonl"), `${JSON.stringify(entry)}\n`);

  if (!record.license || record.license === "generated" || record.license === "own") return;

  const md = path.join(project, "ATTRIBUTION.md");
  const line =
    `- \`${rel}\` — "${record.title ?? "untitled"}" by ${record.creator ?? "unknown"}, ` +
    `${String(record.license).toUpperCase()}${record.licenseUrl ? ` (${record.licenseUrl})` : ""}` +
    `${record.source ? ` · ${record.source}` : ""}\n`;
  if (!fs.existsSync(md)) {
    await fsp.writeFile(
      md,
      "# Attribution\n\nCreative Commons media used in this video. These credits are a\n" +
        "licence condition — keep them with the render.\n\n",
    );
  }
  const existing = await fsp.readFile(md, "utf8");
  if (!existing.includes(`\`${rel}\``)) await fsp.appendFile(md, line);
}

const report = (kind, outPath, detail) =>
  console.log(`resolved ${kind} → ${outPath} (${detail})`);

// ── openverse ───────────────────────────────────────────────────────────────

/**
 * Search Openverse for a commercially-usable, modifiable asset.
 *
 * The seed picks which of the top hits to take rather than always the first:
 * the first result for a given phrase is often the same overused photo, and a
 * deterministic offset gives variety across frames without giving up
 * reproducibility.
 */
async function openverseSearch(type, intent, seed) {
  const query = async (q) => {
    const data = await fetchJson(
      `${OPENVERSE}/${type}/?q=${encodeURIComponent(q)}` +
        `&page_size=20&license_type=commercial,modification`,
    );
    return (data.results ?? []).filter((r) => r.url);
  };

  // Openverse is a keyword search over a catalog far thinner than a stock
  // library's, and the commercial-use filter narrows it again. A four-word
  // phrase often matches nothing while its first two words match plenty, so
  // shorten the query rather than failing the asset.
  const words = intent.split(/\s+/).filter(Boolean);
  for (let take = words.length; take >= 1; take--) {
    const q = words.slice(0, take).join(" ");
    const results = await query(q);
    if (results.length) {
      if (take < words.length) {
        console.error(`free-media: openverse had nothing for "${intent}" — used "${q}"`);
      }
      // Rotate rather than slice: the caller walks this list until one
      // actually downloads, and the seed decides where the walk starts.
      const start = seed % results.length;
      return [...results.slice(start), ...results.slice(0, start)];
    }
  }
  throw new Error(
    `Openverse found no ${type} for "${intent}", even on its first word. ` +
      `Try different keywords, or a provider that generates rather than searches.`,
  );
}

/**
 * Download the first Openverse candidate that actually serves.
 *
 * A hit's `url` points at the original host, and some of them — Freesound's CDN
 * especially — answer 403 to a plain request. Walking the candidates turns that
 * from a failed asset into a slightly different one.
 */
async function openverseDownload(type, intent, seed, dest) {
  const candidates = await openverseSearch(type, intent, seed);
  const tried = [];
  for (const hit of candidates.slice(0, 8)) {
    try {
      const bytes = await download(hit.url, dest, CANDIDATE_TIMEOUT_MS);
      if (tried.length) {
        console.error(`free-media: skipped ${tried.length} unreachable openverse result(s)`);
      }
      return { hit, bytes };
    } catch (err) {
      tried.push(`${new URL(hit.url).host}: ${err.message.slice(0, 40)}`);
    }
  }
  throw new Error(
    `Openverse matched ${type} for "${intent}" but none could be downloaded ` +
      `(${tried.slice(0, 3).join("; ")}).`,
  );
}

const openverseCredit = (hit) => ({
  title: hit.title,
  creator: hit.creator,
  license: `cc-${hit.license}${hit.license_version ? ` ${hit.license_version}` : ""}`,
  licenseUrl: hit.license_url,
  source: hit.foreign_landing_url ?? hit.provider,
  provider: "openverse",
});

// ── image ───────────────────────────────────────────────────────────────────

async function cmdImage(args) {
  const intent = args.intent || die("--intent is required");
  const out = args.out || die("--out is required");
  const provider = args.provider ?? "pollinations";
  const seed = seedOf(intent);

  if (provider === "openverse") {
    const { hit, bytes } = await openverseDownload("images", intent, seed, out);
    await credit(out, openverseCredit(hit));
    report("image", out, `openverse, ${(bytes / 1024).toFixed(0)}KB, ${hit.license} — credited`);
    return;
  }

  if (provider !== "pollinations") die(`unknown image provider "${provider}"`);

  const width = Number(args.width ?? 768);
  const height = Number(args.height ?? 1024);
  const url =
    `${POLLINATIONS}/${encodeURIComponent(intent)}` +
    `?width=${width}&height=${height}&seed=${seed}&nologo=true`;

  // The free tier rate-limits per client and renders on demand, so 429 and 5xx
  // are both routine and both transient. Back off rather than fail the frame —
  // a run authoring six images will trip the limiter at least once.
  const ATTEMPTS = 5;
  let bytes;
  for (let attempt = 1; ; attempt++) {
    try {
      // Generated on demand, so slower to answer than a file on a CDN.
      bytes = await download(url, out, 90_000);
      break;
    } catch (err) {
      if (attempt === ATTEMPTS) {
        throw new Error(
          `${err.message} (after ${ATTEMPTS} attempts). Pollinations is the only free ` +
            `no-key image generator available; if it stays down, switch this run to ` +
            `--provider openverse for real Creative Commons photographs.`,
        );
      }
      const wait = /429/.test(err.message) ? 20_000 * attempt : 5_000 * attempt;
      console.error(
        `free-media: pollinations ${err.message.slice(0, 40)}… retrying in ${wait / 1000}s ` +
          `(${attempt}/${ATTEMPTS - 1})`,
      );
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  await credit(out, { license: "generated", provider: "pollinations", prompt: intent, seed });
  report(
    "image",
    out,
    `pollinations, ${width}x${height}, ${(bytes / 1024).toFixed(0)}KB, AI-generated`,
  );
}

// ── music ───────────────────────────────────────────────────────────────────

const MUSICGEN_PY = `
import sys, torch, soundfile as sf
from transformers import AutoProcessor, MusicgenForConditionalGeneration

prompt, seconds, out, seed = sys.argv[1], float(sys.argv[2]), sys.argv[3], int(sys.argv[4])
model_id = "facebook/musicgen-small"
processor = AutoProcessor.from_pretrained(model_id)
model = MusicgenForConditionalGeneration.from_pretrained(model_id)
model.eval()

sr = model.config.audio_encoder.sampling_rate
# MusicGen emits 50 audio tokens per second and degrades past ~30s, so a long
# bed is built by looping a shorter seed rather than generated end to end.
span = min(max(seconds, 5.0), 20.0)
torch.manual_seed(seed)
inputs = processor(text=[prompt], padding=True, return_tensors="pt")
with torch.no_grad():
    audio = model.generate(**inputs, do_sample=True, guidance_scale=3.0,
                           max_new_tokens=int(span * 50))
sf.write(out, audio[0, 0].numpy(), sr)
print(f"{sr} {span}")
`;

/** The incompetech catalogue, kept for a week, and used for longer when the site is away. */
async function musicLibrary() {
  const file = path.join(CACHE_DIR, "music", "pieces.json");
  const read = async () => JSON.parse(await fsp.readFile(file, "utf8"));
  const age = await fsp.stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  if (age < 7 * 86_400_000) return read();
  try {
    const pieces = (await fetchJson(`${INCOMPETECH}/pieces.json`)).filter(
      (p) => /^[A-Z0-9]{12}$/.test(p.isrc ?? "") && p.filename && p.title && lengthOf(p.length) > 0,
    );
    if (!pieces.length) throw new Error("incompetech returned an empty catalogue");
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(`${file}.${process.pid}`, JSON.stringify(pieces));
    await fsp.rename(`${file}.${process.pid}`, file);
    return pieces;
  } catch (err) {
    if (age < Infinity) return read();
    throw err;
  }
}

/** A track's file, downloaded once. */
async function musicFile(piece) {
  const file = path.join(CACHE_DIR, "music", `${piece.isrc}.mp3`);
  if (fs.existsSync(file)) return file;
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}`;
  try {
    await download(`${INCOMPETECH}/mp3-royaltyfree/${encodeURIComponent(piece.filename)}`, part, LARGE_DOWNLOAD_TIMEOUT_MS);
    await fsp.rename(part, file);
  } finally {
    await fsp.rm(part, { force: true });
  }
  return file;
}

const libraryCredit = (piece) => ({
  title: piece.title,
  creator: "Kevin MacLeod (incompetech.com)",
  license: "cc-by 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  source: `${INCOMPETECH}/index.html?isrc=${piece.isrc}`,
  provider: "incompetech",
});

async function libraryMusic(out, intent, seconds, seed) {
  const fits = rankMusic(await musicLibrary(), intent, { minSeconds: Math.min(seconds, 60) });
  if (!fits.length) {
    throw new Error(`the music library has nothing for "${intent}". Name a mood or an instrument, such as "calm piano".`);
  }
  // The seed chooses among the best few, so two videos asking for the same mood differ.
  const piece = fits[seed % Math.min(5, fits.length)];
  await loopToLength(await musicFile(piece), out, seconds);
  await credit(out, libraryCredit(piece));
  report("music", out, `"${piece.title}" by Kevin MacLeod (${piece.feel}; ${piece.instruments}), ${seconds}s, cc-by — credited`);
}

/** The library as the studio's music picker lists it. */
async function cmdTracks(args) {
  const pieces = await musicLibrary();
  if (args.get) {
    const piece = pieces.find((p) => p.isrc === args.get) ?? die("no such track");
    console.log(JSON.stringify({ file: await musicFile(piece), credit: libraryCredit(piece) }));
    return;
  }
  const found = rankMusic(pieces, typeof args.intent === "string" ? args.intent : "", { minSeconds: 20 });
  console.log(
    JSON.stringify(
      found.slice(0, Number(args.limit ?? 24)).map((p) => ({
        id: p.isrc,
        title: p.title,
        seconds: lengthOf(p.length),
        feel: p.feel ?? "",
        instruments: p.instruments ?? "",
        url: `${INCOMPETECH}/mp3-royaltyfree/${encodeURIComponent(p.filename)}`,
      })),
    ),
  );
}

async function cmdMusic(args) {
  const intent = args.intent || die("--intent is required");
  const out = args.out || die("--out is required");
  const seconds = Number(args.seconds ?? 25);
  const provider = args.provider ?? "incompetech";
  const seed = seedOf(intent);

  if (provider === "incompetech") return libraryMusic(out, intent, seconds, seed);

  if (provider === "openverse") {
    const raw = `${path.resolve(out)}.download`;
    let hit;
    try {
      ({ hit } = await openverseDownload("audio", intent, seed, raw));
    } catch (err) {
      // Its free daily allowance runs out, and a video should not lose its music over it.
      console.error(`free-media: ${err.message} Using the incompetech library instead.`);
      return libraryMusic(out, intent, seconds, seed);
    }
    await loopToLength(raw, out, seconds);
    await fsp.rm(raw, { force: true });
    await credit(out, openverseCredit(hit));
    report("music", out, `openverse, ${seconds}s, ${hit.license} — credited`);
    return;
  }

  if (provider !== "musicgen") die(`unknown music provider "${provider}"`);

  const script = path.join(os.tmpdir(), `musicgen-${seed}.py`);
  await fsp.writeFile(script, MUSICGEN_PY);
  const seedWav = `${path.resolve(out)}.seed.wav`;
  await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });

  const python = await venvPython("musicgen");
  if (!python) {
    await fsp.rm(script, { force: true });
    throw new Error(
      `MusicGen's dependencies are not installed. Run ` +
        `\`node scripts/free-media.mjs setup --only musicgen\` once, ` +
        `or retry with --provider openverse for a Creative Commons track.`,
    );
  }

  try {
    // CPU generation is slow but bounded; the ceiling sits well under the job's
    // own timeout so a stuck model surfaces as a media error, not a dead run.
    await run(python, [script, intent, String(seconds), seedWav, String(seed)], {
      timeout: 20 * 60_000,
      maxBuffer: 1 << 24,
    });
  } catch (err) {
    throw new Error(
      `MusicGen failed: ${String(err.stderr ?? err.message).split("\n").slice(-3).join(" ")}. ` +
        `Retry with --provider openverse for a Creative Commons track.`,
    );
  } finally {
    await fsp.rm(script, { force: true });
  }

  await loopToLength(seedWav, out, seconds);
  await fsp.rm(seedWav, { force: true });
  await credit(out, { license: "generated", provider: "musicgen", prompt: intent, seed });
  report("music", out, `musicgen (local), ${seconds}s, original`);
}

// ── internet archive ────────────────────────────────────────────────────────

/**
 * A licence URL as a short credit label. Public-domain marks need no credit
 * at all, but recording one is harmless and keeps the ledger complete.
 */
function licenceLabel(url = "") {
  if (/publicdomain/i.test(url)) return "public domain";
  const m = url.match(/licenses\/([a-z-]+)\/([\d.]+)/i);
  return m ? `cc-${m[1]} ${m[2]}` : "cc";
}

/**
 * Footage from the Internet Archive — NASA and the Prelinger Archives only.
 *
 * An Archive item's licence is whatever its uploader typed. An open search for
 * "ocean waves" filtered to public domain returned a fan-uploaded Disney DVD
 * rip labelled public domain, so the search is restricted to two institutional
 * collections whose rights are genuine: NASA (~13.8k videos) and Prelinger
 * (~10.5k public-domain historical films). Narrower, but safe to automate.
 *
 * Prefers a 720p-or-better MP4 under a size cap, smallest first, so a
 * 4-second beat does not download a feature.
 */
const ARCHIVE_COLLECTIONS = ["nasa", "prelinger"];

async function archiveFootage(intent, seed) {
  // Slashes are escaped: unescaped, Lucene reads `/…/` as a regular
  // expression and the whole query silently matches nothing.
  const licence =
    "(licenseurl:*publicdomain* OR licenseurl:*licenses\\/by\\/* OR licenseurl:*licenses\\/by-sa\\/*)";
  const search = async (terms) => {
    const q = `collection:(${ARCHIVE_COLLECTIONS.join(" OR ")}) AND mediatype:movies AND ${licence} AND (${terms})`;
    const data = await fetchJson(
      `${ARCHIVE}/advancedsearch.php?q=${encodeURIComponent(q)}` +
        "&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=creator&fl%5B%5D=licenseurl" +
        "&rows=25&output=json",
    );
    return data.response?.docs ?? [];
  };
  const words = intent.split(/\s+/).filter(Boolean);
  let docs = [];
  for (let take = words.length; take >= 1 && !docs.length; take--) {
    docs = await search(words.slice(0, take).join(" "));
  }
  if (!docs.length) {
    throw new Error(
      `NASA and the Prelinger Archives have no footage for "${intent}". ` +
        "They cover space, science and vintage film; for anything else use animated stills.",
    );
  }
  const start = seed % docs.length;
  for (const doc of [...docs.slice(start), ...docs.slice(0, start)].slice(0, 6)) {
    const meta = await fetchJson(`${ARCHIVE}/metadata/${encodeURIComponent(doc.identifier)}`).catch(() => null);
    const files = (meta?.files ?? [])
      .filter((f) => /\.mp4$/i.test(f.name))
      .map((f) => ({ ...f, size: Number(f.size) || Infinity, height: Number(f.height) || 0 }))
      .filter((f) => f.size < 150 * 1024 * 1024);
    if (!files.length) continue;
    const good = files.filter((f) => f.height >= 720).sort((a, b) => a.size - b.size);
    const pick = good[0] ?? files.sort((a, b) => b.height - a.height)[0];
    return {
      url: `${ARCHIVE}/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(pick.name)}`,
      title: Array.isArray(doc.title) ? doc.title[0] : doc.title,
      creator: Array.isArray(doc.creator) ? doc.creator[0] : doc.creator,
      licenseUrl: doc.licenseurl,
      source: `${ARCHIVE}/details/${doc.identifier}`,
    };
  }
  throw new Error(`Internet Archive matched "${intent}" but no item had a usable MP4.`);
}

// ── sfx ─────────────────────────────────────────────────────────────────────

/**
 * Kenney's CC0 audio packs: no credit, no account. Downloaded once into the
 * media cache on first use (or by `setup --only sfx`).
 *
 * Kenney's download system issues short-lived signed URLs via a session-cookie
 * API, so we can't hardcode a static zip path. Instead we store the page slug
 * for each pack and resolve the signed URL at download time.
 */
const KENNEY_PACKS = ["ui-audio", "interface-sounds", "impact-sounds", "digital-audio"];
const KENNEY_DIR = path.join(CACHE_DIR, "sfx", "kenney");

/** Words a brief uses, mapped onto the words Kenney's file names use. */
const SFX_SYNONYMS = {
  whoosh: ["swish", "swoosh", "phaser", "maximize", "minimize", "switch"],
  swoosh: ["swish", "phaser", "maximize"],
  transition: ["switch", "phaser", "maximize", "minimize"],
  pop: ["pop", "drop", "click", "plop"],
  ding: ["confirmation", "bong", "select", "chime"],
  chime: ["confirmation", "bong", "select"],
  success: ["confirmation", "select", "powerup"],
  correct: ["confirmation", "select"],
  wrong: ["error", "glitch", "lowdown"],
  error: ["error", "glitch"],
  tick: ["tick", "click"],
  tap: ["click", "tick", "switch"],
  hit: ["impact"],
  thud: ["impact", "drop"],
  punch: ["impact"],
  reveal: ["maximize", "phaser", "powerup"],
  rise: ["phaserup", "powerup", "maximize"],
  typing: ["click", "tick", "switch"],
};

async function kenneySignedUrl(pack) {
  // Kenney uses a session-cookie-gated API to issue short-lived signed URLs.
  // Step 1: visit the asset page to receive a session cookie.
  const pageUrl = `https://kenney.nl/assets/${pack}`;
  const cookieJar = new Map();
  const pageRes = await timedFetch(
    pageUrl,
    { headers: { "user-agent": UA }, redirect: "follow" },
    SEARCH_TIMEOUT_MS,
  );
  for (const [, name, val] of (pageRes.headers.get("set-cookie") ?? "").matchAll(/([^=;,\s]+)=([^;,]*)/g)) {
    cookieJar.set(name, val);
  }
  const cookie = [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");

  // Step 2: request a signed download URL from the API.
  // The API key is the hex-encoding of "assets/{pack}".
  const id = Buffer.from(`assets/${pack}`).toString("hex");
  const apiRes = await timedFetch(
    `https://kenney.nl/download-link/${id}`,
    { headers: { "user-agent": UA, referer: pageUrl, cookie }, redirect: "follow" },
    SEARCH_TIMEOUT_MS,
  );
  if (!apiRes.ok) throw new Error(`Kenney download-link API returned ${apiRes.status}`);
  const { url } = await apiRes.json();
  if (!url) throw new Error("Kenney download-link API returned no URL");
  return url;
}

async function ensureKenney() {
  const have = fs.existsSync(KENNEY_DIR) ? fs.readdirSync(KENNEY_DIR) : [];
  for (const pack of KENNEY_PACKS) {
    if (have.includes(pack)) continue;
    const signedUrl = await kenneySignedUrl(pack);
    const zip = path.join(os.tmpdir(), `kenney-${pack}.zip`);
    await download(signedUrl, zip, LARGE_DOWNLOAD_TIMEOUT_MS);
    const dir = path.join(KENNEY_DIR, pack);
    await fsp.mkdir(dir, { recursive: true });
    await run("unzip", ["-q", "-o", zip, "-d", dir], { maxBuffer: 1 << 24 });
    await fsp.rm(zip, { force: true });
  }
}

/** Every sound file in the Kenney library, relative to its root. */
function kenneyFiles() {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ogg|wav|mp3)$/i.test(entry.name)) out.push(path.relative(KENNEY_DIR, full));
    }
  };
  if (fs.existsSync(KENNEY_DIR)) walk(KENNEY_DIR);
  return out.sort();
}

/** Rank library files against an intent; ties broken by the seed. */
function rankSfx(files, intent, seed) {
  const words = intent.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1);
  const wanted = new Set(words.flatMap((w) => [w, ...(SFX_SYNONYMS[w] ?? [])]));
  const scored = files.map((file) => {
    const tokens = path
      .basename(file)
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean);
    const score = tokens.reduce((n, t) => n + (wanted.has(t) ? 2 : [...wanted].some((w) => t.startsWith(w)) ? 1 : 0), 0);
    return { file, score };
  });
  const best = Math.max(0, ...scored.map((s) => s.score));
  if (!best) return [];
  const top = scored.filter((s) => s.score === best).map((s) => s.file);
  const start = seed % top.length;
  return [...top.slice(start), ...top.slice(0, start)];
}

async function cmdSfx(args) {
  const intent = args.intent || die("--intent is required");
  const out = args.out || die("--out is required");
  const provider = args.provider ?? "kenney";
  const seed = seedOf(intent);
  const seconds = args.seconds ? Number(args.seconds) : null;
  const toOut = async (src) => {
    await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });
    await run(
      "ffmpeg",
      ["-y", "-i", src, ...(seconds ? ["-t", String(seconds)] : []), "-ar", "44100", "-ac", "2", path.resolve(out)],
      { maxBuffer: 1 << 24 },
    );
  };

  if (provider === "kenney") {
    try {
      await ensureKenney();
    } catch (err) {
      console.error(`free-media: Kenney library unavailable (${err.message.slice(0, 60)}) — trying openverse`);
    }
    const match = rankSfx(kenneyFiles(), intent, seed)[0];
    if (match) {
      await toOut(path.join(KENNEY_DIR, match));
      const pack = match.split(path.sep)[0];
      await credit(out, { license: "cc0", title: path.basename(match), creator: "Kenney", source: `https://kenney.nl/assets/${pack}`, provider: "kenney" });
      report("sfx", out, `kenney ${path.basename(match)}, CC0`);
      return;
    }
    console.error(`free-media: no Kenney sound matches "${intent}" — trying openverse`);
  } else if (provider !== "openverse") {
    die(`unknown sfx provider "${provider}"`);
  }

  const raw = `${path.resolve(out)}.download`;
  const { hit } = await openverseDownload("audio", `${intent} sound effect`, seed, raw);
  await toOut(raw);
  await fsp.rm(raw, { force: true });
  await credit(out, openverseCredit(hit));
  report("sfx", out, `openverse, ${hit.license} — credited`);
}

/** Loop or trim a seed track to exactly `seconds`, with a short fade at each end. */
async function loopToLength(src, dest, seconds) {
  const fade = Math.min(1.5, seconds / 8);
  await fsp.mkdir(path.dirname(path.resolve(dest)), { recursive: true });
  await run(
    "ffmpeg",
    [
      "-y", "-stream_loop", "-1", "-i", src,
      "-t", String(seconds),
      "-af",
      `asetpts=N/SR/TB,afade=t=in:st=0:d=${fade},afade=t=out:st=${(seconds - fade).toFixed(2)}:d=${fade},apad`,
      "-ar", "44100", "-ac", "2",
      dest,
    ],
    { maxBuffer: 1 << 24 },
  );
}

// ── footage ─────────────────────────────────────────────────────────────────

/**
 * Sources serve webm, ogv or arbitrary mp4; the composition needs h264 with no
 * audio track, trimmed to the beat it has to fill.
 */
async function transcodeClip(raw, out, seconds) {
  await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });
  await run(
    "ffmpeg",
    [
      "-y", "-i", raw, "-t", String(seconds), "-an",
      "-c:v", "libx264", "-preset", "medium", "-crf", "20",
      "-pix_fmt", "yuv420p", "-movflags", "+faststart",
      // A keyframe every 30 frames: x264's default GOP is up to 10 s, which
      // the CLI flags as sparse (seek failures, frozen frames).
      "-g", "30", "-keyint_min", "30",
      path.resolve(out),
    ],
    { maxBuffer: 1 << 24, timeout: 10 * 60_000 },
  );
}

async function cmdFootage(args) {
  const intent = args.intent || die("--intent is required");
  const out = args.out || die("--out is required");
  const seconds = Number(args.seconds ?? 5);
  const provider = args.provider ?? "wikimedia";
  const seed = seedOf(intent);

  if (provider === "archive") {
    const found = await archiveFootage(intent, seed);
    const raw = `${path.resolve(out)}.download`;
    await download(found.url, raw, LARGE_DOWNLOAD_TIMEOUT_MS);
    await transcodeClip(raw, out, seconds);
    await fsp.rm(raw, { force: true });
    await credit(out, {
      title: found.title,
      creator: found.creator ?? "unknown",
      license: licenceLabel(found.licenseUrl),
      licenseUrl: found.licenseUrl,
      source: found.source,
      provider: "archive",
    });
    const dur = await ffprobe(out);
    report("footage", out, `internet archive, ${dur ? `${dur.toFixed(1)}s` : `${seconds}s`}, ${licenceLabel(found.licenseUrl)} — credited`);
    return;
  }

  if (provider !== "wikimedia") die(`unknown video provider "${provider}"`);

  const search = await fetchJson(
    `${COMMONS}?action=query&format=json&list=search&srnamespace=6&srlimit=20` +
      `&srsearch=${encodeURIComponent(`filetype:video ${intent}`)}`,
  );
  const hits = search.query?.search ?? [];
  if (!hits.length) {
    throw new Error(
      `Wikimedia Commons has no CC footage for "${intent}". ` +
        `Commons is documentary-grade and thin on b-roll — fall back to animated stills.`,
    );
  }
  const title = hits[seed % hits.length].title;

  const info = await fetchJson(
    `${COMMONS}?action=query&format=json&prop=imageinfo&iiprop=url%7Cextmetadata` +
      `&titles=${encodeURIComponent(title)}`,
  );
  const page = Object.values(info.query?.pages ?? {})[0];
  const ii = page?.imageinfo?.[0];
  if (!ii?.url) throw new Error(`no downloadable URL for ${title}`);
  const meta = ii.extmetadata ?? {};
  const strip = (v) => (v?.value ? String(v.value).replace(/<[^>]*>/g, "").trim() : undefined);

  const raw = `${path.resolve(out)}.download`;
  await download(ii.url, raw, LARGE_DOWNLOAD_TIMEOUT_MS);
  await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });

  await transcodeClip(raw, out, seconds);
  await fsp.rm(raw, { force: true });

  await credit(out, {
    title: title.replace(/^File:/, ""),
    creator: strip(meta.Artist) ?? "unknown",
    license: strip(meta.LicenseShortName) ?? "cc",
    licenseUrl: strip(meta.LicenseUrl),
    source: ii.descriptionurl,
    provider: "wikimedia",
  });
  const dur = await ffprobe(out);
  report("footage", out, `wikimedia, ${dur ? `${dur.toFixed(1)}s` : `${seconds}s`}, CC — credited`);
}

// ── voice ───────────────────────────────────────────────────────────────────

/**
 * The two local models keep their Python deps in separate venvs.
 *
 * System Python is externally managed on most distributions (PEP 668), so
 * installing there either refuses or breaks OS packages. Separate venvs rather
 * than one shared venv because the sizes are lopsided: MusicGen pulls torch
 * (hundreds of MB) and is optional — Openverse covers music — while Kokoro is
 * the default voice path and needs a fraction of that. Someone who only wants
 * voice should not download torch to get it.
 */
const VENVS = {
  kokoro: {
    dir: path.join(os.homedir(), ".venvs", "kokoro"),
    /** Install steps, in order. Each is a full argument list for `uv pip install`. */
    // onnx cuts the model in two, once, so a line's delivery can be changed (scripts/kokoro.py).
    steps: [["kokoro-onnx", "soundfile", "onnx"]],
    imports: "import kokoro_onnx, soundfile, onnx",
    /** `hyperframes tts` takes its interpreter from this variable. */
    envVar: "HYPERFRAMES_PYTHON",
    serves: "voice",
  },
  musicgen: {
    dir: path.join(os.homedir(), ".venvs", "musicgen"),
    // torch comes from PyTorch's CPU index deliberately. The default PyPI
    // resolution pulls CUDA wheels — gigabytes of GPU runtime for a model that
    // runs on CPU here anyway.
    steps: [
      ["torch", "--index-url", "https://download.pytorch.org/whl/cpu"],
      ["transformers", "soundfile"],
    ],
    imports: "import torch, transformers, soundfile",
    envVar: "FILMWRIGHT_MUSICGEN_PYTHON",
    serves: "music (local generation)",
  },
  // Opt-in. Microsoft Edge's read-aloud voices: no account or key, but an
  // unofficial online endpoint that can change or be blocked without notice.
  // Kept for what Kokoro cannot do — Nepali, among 300+ voices — and
  // because it reports word boundaries itself, so captions need no transcription.
  edge: {
    dir: path.join(os.homedir(), ".venvs", "edge-tts"),
    steps: [["edge-tts==7.3.1"]],
    imports: "import edge_tts",
    envVar: "FILMWRIGHT_EDGE_PYTHON",
    serves: "voice (Edge, online, opt-in)",
  },
};

/**
 * Resolve the interpreter for one local model: an explicit override, then the
 * managed venv, then bare `python3` — the last so a machine that already has
 * the packages installed globally keeps working without a venv.
 */
async function venvPython(name) {
  const venv = VENVS[name];
  if (process.env[venv.envVar]) return process.env[venv.envVar];

  const managed = path.join(venv.dir, "bin", "python");
  if (fs.existsSync(managed)) return managed;

  const usable = await run("python3", ["-c", venv.imports], { timeout: 180_000 })
    .then(() => true)
    .catch(() => false);
  return usable ? "python3" : null;
}

/** Create one managed venv. Idempotent. */
async function createVenv(name) {
  const venv = VENVS[name];
  const managed = path.join(venv.dir, "bin", "python");

  // Skip if the packages are already reachable at all — an override, a venv
  // from a previous run, or a global install. Building a venv anyway would
  // re-download hundreds of megabytes to reach a state that already works.
  const existing = await venvPython(name);
  const complete = existing && (await run(existing, ["-c", venv.imports], { timeout: 180_000 }).then(() => true).catch(() => false));
  if (existing && (complete || existing !== managed)) {
    console.log(`${name}: already set up (${existing})`);
    return;
  }

  const uv = await run("uv", ["--version"]).then(() => true).catch(() => false);
  if (!uv) {
    const byHand = venv.steps
      .map((step) => `  ${venv.dir}/bin/pip install ${step.join(" ")}`)
      .join("\n");
    throw new Error(
      `uv is not installed. Get it from https://docs.astral.sh/uv/, or build ` +
        `the venv by hand:\n  python3 -m venv ${venv.dir}\n${byHand}`,
    );
  }

  // One from an earlier version may lack a package that has been added since.
  if (!existing) {
    console.log(`${name}: creating ${venv.dir} (serves ${venv.serves}) …`);
    await run("uv", ["venv", venv.dir], { timeout: 5 * 60_000 });
  }
  for (const step of venv.steps) {
    console.log(`${name}: installing ${step[0]} …`);
    await run("uv", ["pip", "install", ...step], {
      timeout: 30 * 60_000,
      maxBuffer: 1 << 24,
      env: { ...process.env, VIRTUAL_ENV: venv.dir },
    });
  }
  console.log(`${name}: ready (${managed})`);
}

/**
 * Install what the default media path needs: Kokoro for voice and the Kenney
 * SFX library.
 *
 * MusicGen is opt-in. It is ~2 GB of CPU torch for a provider that is no longer
 * the default — its weights are non-commercial and it stalls on CPU — so a
 * plain `setup` does not download it.
 *
 *   setup                    kokoro + sfx
 *   setup --with-musicgen    kokoro + sfx + musicgen
 *   setup --with-edge        kokoro + sfx + edge (online Edge voices, e.g. Nepali)
 *   setup --all              everything
 *   setup --only <name>      one component: kokoro | musicgen | edge | sfx
 */
const DEFAULT_SETUP = ["kokoro", "sfx", "speech"];

const HYPERFRAMES = `hyperframes@${process.env.FILMWRIGHT_HYPERFRAMES_VERSION ?? "0.10.66"}`;
const SPEECH_FIX = "run `npm run setup -- --only speech`";

/**
 * Whether the pinned CLI can time words. Asked of the CLI itself, since a model
 * that is on disk may still not load under the version in use.
 */
async function speechReady() {
  const { stdout } = await run("npx", ["--yes", "--prefer-offline", HYPERFRAMES, "models", "list", "--json"], { timeout: 180_000 });
  return JSON.parse(stdout).models.some((m) => m.usedBy === "transcribe" && m.installed);
}

/** The local speech model that times captions to the voice. */
async function installSpeech() {
  if (await speechReady().catch(() => false)) {
    console.log("speech: ready");
    return;
  }
  console.log("speech: installing the local speech model that times captions (~670 MB, once)");
  await run("npx", ["--yes", "--prefer-offline", HYPERFRAMES, "models", "install", "parakeet"], {
    timeout: 30 * 60_000,
    maxBuffer: 1 << 24,
  });
  console.log("speech: ready");
}

/** Run a step whose own progress is worth seeing. */
const runLoud = (cmd, argv) =>
  new Promise((resolve, reject) => {
    spawn(cmd, argv, { stdio: "inherit" })
      .on("error", reject)
      .on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(argv[0])} did not finish`))));
  });

async function cmdSetup(args) {
  const only = typeof args.only === "string" ? args.only : null;
  const known = [...Object.keys(VENVS), "speech", "blender", "sfx"];
  if (only && !known.includes(only)) {
    throw new Error(`unknown component "${only}". Known: ${known.join(", ")}`);
  }
  const plan = only
    ? [only]
    : args.all
      ? known
      : [
          ...DEFAULT_SETUP,
          ...(args["with-blender"] ? ["blender"] : []),
          ...(args["with-musicgen"] ? ["musicgen"] : []),
          ...(args["with-edge"] ? ["edge"] : []),
        ];
  for (const name of plan) {
    if (name === "blender") {
      await runLoud("node", [path.join(import.meta.dirname, "blender.mjs"), "setup"]);
      continue;
    }
    if (name === "speech") {
      await installSpeech();
      continue;
    }
    if (name === "sfx") {
      await ensureKenney();
      console.log(`sfx: Kenney CC0 library ready (${kenneyFiles().length} sounds in ${KENNEY_DIR})`);
      continue;
    }
    await createVenv(name);
  }
  if (!plan.includes("musicgen") && !(await venvPython("musicgen"))) {
    console.log(
      "musicgen: skipped (optional, ~2 GB). Music defaults to Openverse. " +
        "To generate music locally: npm run setup -- --with-musicgen",
    );
  }
}


/**
 * Apply the brand kit's pronunciations to a line. The caption keeps the spelling
 * it had, so what is read stays "SQL-92" however it is said.
 */
function sayAsKit(args, text) {
  const line = String(text).trim();
  const said = pronounce(line, readPronunciations(process.cwd()));
  if (said !== line) {
    args.caption ??= withoutMarks(line);
    console.log(`pronunciation: saying "${said}"`);
  }
  return said;
}

async function cmdVoice(args) {
  if ((args.provider ?? "kokoro") === "edge") return edgeVoice(args);
  if (args.provider && args.provider !== "kokoro") die(`unknown voice provider "${args.provider}" (kokoro | edge)`);
  const out = args.out || die("--out is required");
  const voice = args.voice ?? "af_heart";
  const speed = String(args.speed ?? "1.0");

  let text = args.text;
  if (args["text-file"]) text = await fsp.readFile(args["text-file"], "utf8");
  if (!text || !String(text).trim()) die("--text or --text-file is required");
  text = sayAsKit(args, text);
  args.caption = withoutMarks(String(args.caption ?? text));
  if (/^[ab][fm]_/.test(voice) && (await livelyVoice(args, { out, voice, speed, text }))) return;
  text = withoutMarks(text);

  const version = process.env.FILMWRIGHT_HYPERFRAMES_VERSION ?? "0.10.66";
  await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });

  // Same line, voice, speed and CLI version → same audio. A resumed run or a
  // revision that keeps the narration takes the cached file instead of paying
  // ~12 s a line to synthesise it again.
  const key = crypto
    .createHash("sha256")
    .update(JSON.stringify({ version, voice, speed, text: String(text).trim() }))
    .digest("hex")
    .slice(0, 32);
  const cached = path.join(CACHE_DIR, "voice", `${key}.wav`);
  if (!args["no-cache"] && fs.existsSync(cached) && fs.statSync(cached).size > 1024) {
    await fsp.copyFile(cached, path.resolve(out));
    const dur = await ffprobe(out);
    await credit(out, { license: "generated", provider: "kokoro", voice, text: String(text).trim() });
    report("voice", out, `kokoro ${voice}${dur ? `, ${dur.toFixed(2)}s` : ""}, cached`);
    await voiceWords(args, { out, key, version, voice, speed, text, dur });
    return;
  }

  const python = await venvPython("kokoro");
  if (!python) {
    throw new Error(
      `Kokoro needs the kokoro-onnx package, which is not installed. ` +
        `Run \`node scripts/free-media.mjs setup --only kokoro\` once.`,
    );
  }

  // `hyperframes tts` reports synthesis failures on stdout and still exits 0,
  // so neither the exit code nor stderr can be trusted here. The output file
  // is the only honest signal.
  let output = "";
  try {
    // The first call downloads Kokoro-82M, which is why the timeout is generous.
    const res = await run(
      "npx",
      [
        "--yes", "--prefer-offline", `hyperframes@${version}`, "tts", String(text).trim(),
        "-o", path.resolve(out), "-v", voice, "-s", speed,
      ],
      {
        timeout: 15 * 60_000,
        maxBuffer: 1 << 24,
        env: { ...process.env, HYPERFRAMES_PYTHON: python },
      },
    );
    output = `${res.stdout ?? ""}\n${res.stderr ?? ""}`;
  } catch (err) {
    output = `${err.stdout ?? ""}\n${err.stderr ?? err.message}`;
  }

  if (!fs.existsSync(path.resolve(out))) {
    // Strip the CLI's spinner frames so the real sentence survives.
    const detail = output
      .replace(/\u001b\[[0-9;?]*[a-zA-Z]/g, "")
      .split("\n")
      .map((l) => l.replace(/^[\s│◇◆○●]+/, "").trim())
      .filter(Boolean)
      .slice(-3)
      .join(" ");
    throw new Error(
      `Kokoro TTS produced no file. ${detail || "no output from the CLI"}. ` +
        `It is the only free voice path on this machine — do not substitute a paid one.`,
    );
  }
  const dur = await ffprobe(out);
  await fsp.mkdir(path.dirname(cached), { recursive: true });
  await fsp.copyFile(path.resolve(out), cached).catch(() => {});
  await credit(out, { license: "generated", provider: "kokoro", voice, text: String(text).trim() });
  report("voice", out, `kokoro ${voice}${dur ? `, ${dur.toFixed(2)}s` : ""}`);
  await voiceWords(args, { out, key, version, voice, speed, text, dur });
}

const KOKORO_DIR = path.join(os.homedir(), ".cache", "hyperframes", "tts");

/** Say lines with `kokoro.py`. Null when it cannot run here; `onLine` hears of each one as it is done. */
async function sayLines(lines, onLine = () => {}) {
  const python = await venvPython("kokoro");
  if (!python) return null;
  const child = spawn(python, [path.join(import.meta.dirname, "kokoro.py")], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => {
    out += d;
    const done = out.split("\n");
    out = done.pop();
    for (const line of done) onLine(JSON.parse(line));
  });
  child.stderr.on("data", (d) => (err += d));
  child.stdin.on("error", () => {});
  child.stdin.end(
    JSON.stringify({
      model: path.join(KOKORO_DIR, "models", "kokoro-v1.0.onnx"),
      voices: path.join(KOKORO_DIR, "voices", "voices-v1.0.bin"),
      cache: path.join(CACHE_DIR, "kokoro"),
      lines,
    }),
  );
  const code = await new Promise((resolve) => child.on("error", () => resolve(3)).on("close", resolve));
  if (code === 0) return true;
  return { why: err.trim().split("\n").pop() || `it stopped with code ${code}` };
}

/**
 * An English line with a wider melody, and with its marks heeded (ADR-0034).
 * False when that cannot be done here, so the line is read the plain way: a
 * flatter voice is better than none.
 */
async function livelyVoice(args, { out, voice, speed, text }) {
  const lively = args.delivery !== "natural";
  const key = crypto
    .createHash("sha256")
    .update(JSON.stringify({ reader: 1, lively, voice, speed, text }))
    .digest("hex")
    .slice(0, 32);
  const cached = path.join(CACHE_DIR, "voice", `${key}.wav`);
  await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });
  const kept = !args["no-cache"] && fs.existsSync(cached) && fs.statSync(cached).size > 1024;
  if (kept) await fsp.copyFile(cached, path.resolve(out));
  else {
    const said = await sayLines([{ text, voice, out: path.resolve(out), speed: Number(speed) || 1, lively }]);
    if (said !== true) {
      if (said) console.warn(`voice: read plainly, without its marks (${said.why}). Fix: npm run setup -- --only kokoro`);
      return false;
    }
    await fsp.mkdir(path.dirname(cached), { recursive: true });
    await fsp.copyFile(path.resolve(out), cached).catch(() => {});
  }
  const dur = await ffprobe(out);
  await credit(out, { license: "generated", provider: "kokoro", voice, text });
  report("voice", out, `kokoro ${voice}${dur ? `, ${dur.toFixed(2)}s` : ""}${kept ? ", cached" : ""}`);
  await voiceWords(args, { out, key, voice, speed, text, dur });
  return true;
}

/**
 * Read a finished video's lines again in other voices, each sentence where it was.
 *
 *   revoice --plan plan.json     {"lively": true, "lines": [{"file", "voice", "text"}]}
 *
 * Every new file is as long as the one it replaces, so nothing else in the video
 * has to move. The words are timed again for the captions.
 */
async function cmdRevoice(args) {
  const { lines, lively } = JSON.parse(await fsp.readFile(args.plan || die("--plan is required"), "utf8"));
  const metaPath = path.join(process.cwd(), "audio_meta.json");
  const meta = fs.existsSync(metaPath) ? JSON.parse(await fsp.readFile(metaPath, "utf8")) : {};
  const timed = new Map((meta.voices ?? []).map((v) => [v.path, v]));
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-revoice-"));
  try {
    const jobs = [];
    for (const [i, line] of lines.entries()) {
      const words = timed.get(line.file)?.words;
      jobs.push({
        text: line.text,
        voice: line.voice,
        speed: 1,
        lively,
        out: path.join(dir, `${i}.wav`),
        like: path.resolve(line.file),
        seconds: (await ffprobe(line.file)) ?? die(`${line.file} cannot be read`),
        ...(words?.length ? { sentences: sentenceTimes(words) } : {}),
      });
    }
    let n = 0;
    const said = await sayLines(jobs, () => console.log(`recorded ${++n} of ${jobs.length}`));
    if (said !== true) {
      throw new Error(`The voice is not set up for this (${said ? said.why : "Kokoro is not installed"}). Run \`npm run setup -- --only kokoro\` once.`);
    }
    console.log("timing the words for the captions");
    for (const [i, line] of lines.entries()) {
      const old = timed.get(line.file);
      if (old?.words?.length) {
        const words = alignWords(old.words.map((w) => w.text).join(" "), await hear(jobs[i].out).catch(() => []));
        if (words.length === old.words.length) old.words = words;
      }
      if (old) Object.assign(old, { provider: "kokoro", voice: line.voice, speed: 1 });
      await fsp.copyFile(jobs[i].out, path.resolve(line.file));
      await credit(line.file, { license: "generated", provider: "kokoro", voice: line.voice, text: line.text });
    }
    if (timed.size) await fsp.writeFile(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

/**
 * Word timings for the captions, written into `audio_meta.json` when `--frame`
 * is given.
 *
 * Kokoro's ONNX build reports no timings, so the line is transcribed locally
 * (`hyperframes transcribe`, ~3 s a line) and the transcript is aligned to the
 * text the captions should read — `--caption`, or `--text` when the two are the
 * same. The TTS text is often phonetic ("S-Q-L ninety-two", "thirty-five
 * thousand"); the caption text is how it should look ("SQL-92", "35,000").
 * The raw transcript is cached by the same key as the audio.
 *
 * A failure here never fails the voice line: the audio is already on disk, and
 * captions can still be timed later by hand.
 */
async function voiceWords(args, { out, key, version, voice, speed, text, dur, heard: given, provider = "kokoro" }) {
  if (args.frame === undefined) return;
  const frame = Number(args.frame);
  if (!Number.isInteger(frame) || frame < 1) die("--frame must be the storyboard frame number (1, 2, …)");
  const display = String(args.caption ?? text).trim();

  const cachedWords = path.join(CACHE_DIR, "voice", `${key}.words.json`);
  let heard = given ?? null;
  try {
    if (heard) {
      // The provider timed its own words (Edge's word boundaries).
    } else if (!args["no-cache"] && fs.existsSync(cachedWords)) {
      heard = JSON.parse(await fsp.readFile(cachedWords, "utf8"));
    } else {
      heard = await hear(out);
      await fsp.mkdir(path.dirname(cachedWords), { recursive: true });
      await fsp.writeFile(cachedWords, JSON.stringify(heard));
    }
  } catch (err) {
    // The CLI says why on stdout, as JSON; the error itself only repeats the command.
    const missing = /whisper_unavailable/.test(String(err.stdout));
    const why = missing ? `no speech model: ${SPEECH_FIX}, then this line again` : err.message.split("\n")[0];
    console.warn(`words: transcription failed, no caption timings for frame ${frame} (${why})`);
    return;
  }
  const words = alignWords(display, heard ?? []);
  if (!words.length) {
    console.warn(`words: the transcript was empty, no caption timings for frame ${frame}`);
    return;
  }

  const metaPath = path.join(process.cwd(), "audio_meta.json");
  let meta = {};
  try {
    meta = JSON.parse(await fsp.readFile(metaPath, "utf8"));
  } catch {}
  const voices = Array.isArray(meta.voices) ? meta.voices.filter((v) => v.frame !== frame) : [];
  voices.push({
    frame,
    path: path.relative(process.cwd(), path.resolve(out)),
    ...(dur ? { duration_s: Number(dur.toFixed(3)) } : {}),
    provider,
    voice,
    speed: Number(speed),
    words,
  });
  voices.sort((x, y) => x.frame - y.frame);
  await fsp.writeFile(metaPath, `${JSON.stringify({ ...meta, voices }, null, 2)}\n`);
  const heardText = heard.map((w) => w.text).join(" ");
  console.log(
    `words: frame ${frame}, ${words.length} caption word(s) → audio_meta.json` +
      (norm(heardText) !== norm(display) ? `\n  heard:   ${heardText}\n  showing: ${words.map((w) => w.text).join(" ")}` : ""),
  );
}

const norm = (t) => t.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

/** Synthesise with edge-tts and print its word boundaries as JSON on stdout. */
const EDGE_PY = `
import asyncio, json, sys
import edge_tts
text, voice, rate, out = sys.argv[1:5]
async def main():
    words = []
    c = edge_tts.Communicate(text, voice, rate=rate, boundary="WordBoundary")
    with open(out, "wb") as f:
        async for chunk in c.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                s = chunk["offset"] / 1e7
                words.append({"text": chunk["text"], "start": s, "end": s + chunk["duration"] / 1e7})
    print(json.dumps(words))
asyncio.run(main())
`;

/**
 * `voice --provider edge`: an online Edge voice, opt-in (see VENVS.edge).
 * Writes the same WAV the rest of the pipeline expects; `--speed` maps onto
 * Edge's percentage rate.
 */
async function edgeVoice(args) {
  const out = args.out || die("--out is required");
  const voice = args.voice ?? "en-US-AriaNeural";
  const speed = String(args.speed ?? "1.0");
  let text = args.text;
  if (args["text-file"]) text = await fsp.readFile(args["text-file"], "utf8");
  if (!text || !String(text).trim()) die("--text or --text-file is required");
  text = withoutMarks(sayAsKit(args, text));
  const pct = Math.round((Number(speed) - 1) * 100);
  const rate = `${pct >= 0 ? "+" : ""}${pct}%`;
  await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });

  const key = crypto
    .createHash("sha256")
    .update(JSON.stringify({ provider: "edge", voice, speed, text }))
    .digest("hex")
    .slice(0, 32);
  const cached = path.join(CACHE_DIR, "voice", `${key}.wav`);
  const cachedWords = path.join(CACHE_DIR, "voice", `${key}.words.json`);
  let heard = null;
  let note = "";
  if (!args["no-cache"] && fs.existsSync(cached) && fs.existsSync(cachedWords)) {
    await fsp.copyFile(cached, path.resolve(out));
    heard = JSON.parse(await fsp.readFile(cachedWords, "utf8"));
    note = ", cached";
  } else {
    const python = await venvPython("edge");
    if (!python) {
      throw new Error(
        "Edge voices need the edge-tts package, which is opt-in. " +
          "Run `node scripts/free-media.mjs setup --only edge` once, or use the default Kokoro voice.",
      );
    }
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-edge-"));
    try {
      const mp3 = path.join(dir, "line.mp3");
      let stdout;
      try {
        ({ stdout } = await run(python, ["-I", "-c", EDGE_PY, text, voice, rate, mp3], {
          timeout: 3 * 60_000,
          maxBuffer: 1 << 24,
        }));
      } catch (err) {
        const why = String(err.stderr ?? err.message).trim().split("\n").pop();
        throw new Error(
          `Edge TTS failed (${why}). It is an online service: check the network and the voice name ` +
            "(list them with `edge-tts --list-voices` in the venv). Kokoro remains the offline default.",
        );
      }
      heard = JSON.parse(stdout.trim().split("\n").pop() || "[]");
      await run("ffmpeg", ["-y", "-v", "error", "-i", mp3, "-ar", "24000", "-ac", "1", path.resolve(out)]);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
    await fsp.mkdir(path.dirname(cached), { recursive: true });
    await fsp.copyFile(path.resolve(out), cached).catch(() => {});
    await fsp.writeFile(cachedWords, JSON.stringify(heard)).catch(() => {});
  }
  const dur = await ffprobe(out);
  await credit(out, { license: "generated", provider: "edge-tts", voice, text });
  report("voice", out, `edge ${voice}${dur ? `, ${dur.toFixed(2)}s` : ""}${note}`);
  await voiceWords(args, { out, key, voice, speed, text, dur, heard, provider: "edge-tts" });
}

// ── doctor ──────────────────────────────────────────────────────────────────

const GREEN = "\u001b[32m\u2714\u001b[0m";
const RED = "\u001b[31m\u2718\u001b[0m";

async function cmdDoctor(args) {
  const checks = [];
  // A run can finish without these: the music library covers music, Kokoro is the default
  // voice, and captions can be timed by hand.
  const optional = new Set(["musicgen", "edge", "speech"]);
  const add = (name, ok, detail) => checks.push({ name, ok, detail, optional: optional.has(name) });

  for (const bin of ["ffmpeg", "ffprobe", "python3", "npx"]) {
    try {
      await run(bin, ["-version"]).catch(() => run(bin, ["--version"]));
      add(bin, true, "on PATH");
    } catch {
      add(bin, false, "not found on PATH");
    }
  }

  for (const name of Object.keys(VENVS)) {
    const python = await venvPython(name);
    if (!python) {
      add(name, false, `run \`node scripts/free-media.mjs setup --only ${name}\` (serves ${VENVS[name].serves})`);
      continue;
    }
    try {
      await run(python, ["-c", VENVS[name].imports], { timeout: 180_000 });
      add(name, true, `ready (${python})`);
    } catch {
      add(name, false, `${python} cannot ${VENVS[name].imports} — re-run \`free-media setup --only ${name}\``);
    }
  }

  try {
    const ready = await speechReady();
    add("speech", ready, ready ? "ready, times captions to the voice" : `captions will have no word timings: ${SPEECH_FIX}`);
  } catch (err) {
    add("speech", false, `could not ask HyperFrames: ${err.message.split("\n")[0]}`);
  }

  const ping = async (name, url) => {
    try {
      const res = await fetch(url, {
        headers: { "user-agent": UA },
        signal: AbortSignal.timeout(25_000),
      });
      add(name, res.ok, res.ok ? "reachable, no key needed" : `HTTP ${res.status}`);
    } catch (err) {
      add(name, false, err.message);
    }
  };
  await ping("incompetech", `${INCOMPETECH}/pieces.json`);
  await ping("openverse", `${OPENVERSE}/images/?q=test&page_size=1`);
  await ping("wikimedia", `${COMMONS}?action=query&format=json&list=search&srsearch=test&srlimit=1`);
  await ping("pollinations", `${POLLINATIONS}/test?width=64&height=64&seed=1&nologo=true`);
  await ping("archive", `${ARCHIVE}/advancedsearch.php?q=mediatype%3Amovies&fl%5B%5D=identifier&rows=1&output=json`);
  const sounds = kenneyFiles().length;
  add("kenney-sfx", true, sounds ? `${sounds} CC0 sounds cached` : "downloads on first use (or run `setup --only sfx`)");

  if (args.json) {
    console.log(JSON.stringify({ checks }, null, 2));
  } else {
    for (const c of checks) {
      console.log(`  ${c.ok ? GREEN : RED} ${c.name.padEnd(14)} ${c.detail}`);
    }
  }
  process.exit(checks.some((c) => !c.ok && !c.optional) ? 1 : 0);
}

// ── the person's own footage ────────────────────────────────────────────────

/**
 * Bring a clip the person supplied into the project, re-encoded so the browser
 * can seek it (see lib/footage.mjs). The original is only read.
 */
async function cmdImport(args) {
  const src = args._[1] || args.in || die('usage: import "<source clip>" --out assets/video/name.mp4');
  const out = args.out || die("--out is required");
  const file = src.startsWith("file://") ? decodeURIComponent(new URL(src).pathname) : src.replace(/^~(?=\/)/, os.homedir());
  if (!fs.existsSync(file)) die(`no such file: ${file}`);
  const to = path.extname(out).toLowerCase();
  const from = path.extname(file).toLowerCase().replace(".jpeg", ".jpg");
  const still = [".png", ".jpg", ".webp", ".svg"].includes(from);
  const sound = [".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"].includes(from);
  if (still && to.replace(".jpeg", ".jpg") !== from) die(`--out must end in ${from}, like the picture`);
  if (sound && to !== ".wav") die("--out must end in .wav");
  if (!still && !sound && to !== ".mp4") die("--out must end in .mp4");
  const problems = still || sound ? [] : await seekProblems(file).catch(() => ["unprobeable"]);
  const started = Date.now();
  await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });
  if (still) await fsp.copyFile(file, out);
  else if (sound && args.seconds) await loopToLength(file, out, Number(args.seconds));
  else if (sound) await run("ffmpeg", ["-y", "-v", "error", "-i", file, "-vn", "-ar", "44100", "-ac", "2", out], { maxBuffer: 1 << 24 });
  else await normalizeClip(file, out);
  // The person's own file replaces whatever licence that name had before.
  await credit(out, { license: "own", provider: "own", title: path.basename(file) });
  // So a continued run knows it no longer needs the original (`neededClips`).
  await fsp.mkdir(".media", { recursive: true });
  await fsp.appendFile(
    path.join(".media", "imported.jsonl"),
    `${JSON.stringify({ source: await fsp.realpath(file), file: path.relative(process.cwd(), path.resolve(out)) })}\n`,
  );
  if (still) {
    console.log(`${out} — copied`);
    return;
  }
  const dur = await ffprobe(out);
  console.log(
    `${out} — ${dur?.toFixed(2) ?? "?"}s, re-encoded in ${((Date.now() - started) / 1000).toFixed(0)}s` +
      (problems.length ? ` (source had: ${problems.join(", ")})` : ""),
  );
}

/** Words from a local speech model, timed from the start of the file. */
async function hear(file) {
  const version = process.env.FILMWRIGHT_HYPERFRAMES_VERSION ?? "0.10.66";
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-words-"));
  try {
    await run("npx", ["--yes", "--prefer-offline", `hyperframes@${version}`, "transcribe", path.resolve(file), "--dir", dir, "--json"], { timeout: 20 * 60_000, maxBuffer: 1 << 24 });
    const raw = JSON.parse(await fsp.readFile(path.join(dir, "transcript.json"), "utf8"));
    return (Array.isArray(raw) ? raw : raw.words ?? [])
      .filter((w) => typeof w.start === "number" && typeof w.end === "number")
      .map((w) => ({ text: String(w.text ?? w.word ?? "").trim(), start: w.start, end: w.end }));
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

/** What is said in a clip, beside it as `<clip>.words.json`. */
async function cmdTranscribe(args) {
  const src = args._[1] || die("usage: transcribe assets/video/clip.mp4");
  if (!fs.existsSync(src)) die(`no such file: ${src}`);
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-sound-"));
  let words;
  try {
    const wav = path.join(dir, "sound.wav");
    // Sound can start after the picture; silence is put there so the times still match the clip.
    await run("ffmpeg", ["-v", "error", "-y", "-i", src, "-map", "0:a:0", "-af", "aresample=async=1:first_pts=0", "-ac", "1", "-ar", "16000", wav], { timeout: 10 * 60_000 }).catch(() => die(`${src} has no sound`));
    words = await hear(wav);
  } catch (err) {
    die(/whisper_unavailable/.test(String(err.stdout)) ? `no speech model: ${SPEECH_FIX}` : `transcription failed: ${err.message.split("\n")[0]}`);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
  if (!words.length) return console.log(`${src} — no speech heard`);
  const out = `${src.slice(0, -path.extname(src).length)}.words.json`;
  await fsp.writeFile(out, `${JSON.stringify({ source: src, words }, null, 1)}\n`);
  console.log(`${words.length} words → ${out}`);
  // A line ends with its sentence, or where the speaker stops for breath.
  let line = [];
  words.forEach((w, i) => {
    line.push(w);
    const next = words[i + 1];
    if (next && !/[.?!]$/.test(w.text) && next.start - w.end < 0.7) return;
    console.log(`  ${line[0].start.toFixed(2)}–${w.end.toFixed(2)}  ${line.map((x) => x.text).join(" ")}`);
    line = [];
  });
}

/** Fix, in place, every clip under a directory that is not seekable. */
async function cmdNormalize(args) {
  const dir = args.dir || args._[1] || "assets";
  const { fixed, left } = await normalizeDir(dir);
  for (const l of left) console.warn(`not fixed: ${l}`);
  console.log(fixed.length ? `${fixed.length} clip(s) normalized` : "every clip is already seekable");
}

// ── main ────────────────────────────────────────────────────────────────────

const COMMANDS = {
  image: cmdImage,
  music: cmdMusic,
  tracks: cmdTracks,
  footage: cmdFootage,
  voice: cmdVoice,
  revoice: cmdRevoice,
  sfx: cmdSfx,
  import: cmdImport,
  normalize: cmdNormalize,
  transcribe: cmdTranscribe,
  setup: cmdSetup,
  doctor: cmdDoctor,
};

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (!command || !COMMANDS[command]) {
  console.error(`usage: free-media <${Object.keys(COMMANDS).join("|")}> [options]`);
  process.exit(1);
}

try {
  await COMMANDS[command](args);
} catch (err) {
  die(err instanceof Error ? err.message : String(err));
}
