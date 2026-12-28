import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { retimeCaptions } from "./captions";
import { ROOT } from "./config";
import { SpecError, createRenderJob } from "./create";
import { childEnv } from "./env";
import { projectPath } from "./store";
import { VOICES, voiceLanguage } from "./providers";
import { isStory } from "./story3d";
import type { CaptionWord } from "./captions";
import type { Job, VoiceChange } from "./types";

/**
 * Another voice for a finished video, without a session (ADR-0034).
 *
 * The exact words of every line are in the project's ledger, and each line is a
 * file of its own. So the lines are read again, every sentence where the old one
 * was, and nothing else in the video has to move.
 */
const HELPER = path.join(ROOT, "scripts", "free-media.mjs");

export type VoiceLine = { file: string; voice: string; text: string; start: number };

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

/** Every voice line on the timeline, with what it says. Throws when the video cannot be read again. */
export function voiceLines(projectDir: string): VoiceLine[] {
  const said = new Map<string, { voice?: string; text: string }>();
  const ledger = path.join(projectDir, ".media", "free-media.jsonl");
  for (const row of fs.existsSync(ledger) ? fs.readFileSync(ledger, "utf8").split("\n") : []) {
    try {
      const entry = JSON.parse(row) as { file?: unknown; voice?: string; text?: unknown };
      if (typeof entry.file === "string" && typeof entry.text === "string") said.set(path.normalize(entry.file), { voice: entry.voice, text: entry.text });
    } catch {
      // A line that was cut off says nothing.
    }
  }
  const parts = path.join(projectDir, "compositions");
  const pages = ["index.html", ...(fs.existsSync(parts) ? fs.readdirSync(parts).filter((f) => f.endsWith(".html")).map((f) => `compositions/${f}`) : [])];
  const lines = new Map<string, VoiceLine>();
  for (const page of pages) {
    const file = path.join(projectDir, page);
    const html = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "") : "";
    for (const tag of html.match(/<audio\b[^>]*>/gi) ?? []) {
      const src = path.normalize(/\ssrc=["']([^"']+)["']/i.exec(tag)?.[1] ?? "");
      if (!src.startsWith("assets/voice/")) continue;
      const line = said.get(src);
      if (!line?.voice || !src.endsWith(".wav") || !fs.existsSync(path.join(projectDir, src))) {
        throw new SpecError("The words of this voiceover were not kept, so it cannot be read again. Ask for the new voice in a note instead.");
      }
      // Times inside a scene count from the scene, so only the main page says when a line plays.
      const start = page === "index.html" ? Number(/\sdata-start=["']([\d.]+)["']/i.exec(tag)?.[1] ?? NaN) : NaN;
      lines.set(src, { file: src, voice: line.voice, text: line.text, start });
    }
  }
  if (!lines.size) throw new SpecError("This video has no voiceover that was made here.");
  return [...lines.values()];
}

/** The voices a finished video uses, most lines first, or why they cannot be changed. */
export async function voicesOf(job: Job): Promise<{ voices: { id: string; lines: number }[]; why?: string }> {
  try {
    if (isStory(job.spec) || job.spec.workflow === "character-story") {
      throw new SpecError("The characters' mouths were drawn to these voices. Ask for a new voice in a note instead.");
    }
    if (job.spec.language.slice(0, 2) !== "en") throw new SpecError("Only English voices can be changed here for now.");
    const count = new Map<string, number>();
    for (const { voice } of voiceLines(await projectPath(job.projectDir))) count.set(voice, (count.get(voice) ?? 0) + 1);
    return { voices: [...count].map(([id, lines]) => ({ id, lines })).sort((a, b) => b.lines - a.lines) };
  } catch (err) {
    return { voices: [], why: err instanceof Error ? err.message : String(err) };
  }
}

/** Whether a voice can take over a line: English, and read on this computer. */
export const canTakeOver = (id: string): boolean => VOICES.kokoro!.voices.some((v) => v.id === id) && voiceLanguage(id) === "en";

/** Queue a version of a finished video with other voices. */
export async function createVoiceChange(job: Job, raw: unknown): Promise<Job> {
  const asked = (raw ?? {}) as { voices?: unknown; lively?: unknown };
  const { voices, why } = await voicesOf(job);
  if (why) throw new SpecError(why);
  const change: VoiceChange = { voices: {}, lively: asked.lively !== false };
  for (const [from, to] of Object.entries((asked.voices ?? {}) as Record<string, unknown>)) {
    if (!voices.some((v) => v.id === from)) throw new SpecError(`This video has no voice "${from}".`);
    if (typeof to !== "string" || !canTakeOver(to)) throw new SpecError("Choose one of the English voices.");
    change.voices[from] = to;
  }
  const to = Object.values(change.voices);
  if (!to.length) throw new SpecError("Choose a voice first.");
  const main = change.voices[voices[0]!.id] ?? voices[0]!.id;
  const { delivery: _old, ...providers } = job.spec.providers ?? { voice: "kokoro", music: "none", image: "none", video: "none" };
  const spec = {
    ...job.spec,
    ...(canTakeOver(main) ? { providers: { ...providers, voice: "kokoro", voiceId: main, ...(change.lively ? {} : { delivery: "natural" as const }) } } : {}),
  };
  const name = (id: string) => VOICES.kokoro!.voices.find((v) => v.id === id)!.label.split(" — ")[0]!;
  return createRenderJob(job, `Voice changed to ${[...new Set(to.map(name))].join(" and ")}`, false, undefined, spec, { revoice: change });
}

type Meta = { voices?: { path?: string; words?: Pick<CaptionWord, "text" | "start" | "end">[] }[] };

/**
 * Read the lines again in the project. Returns how to undo it, for a render that
 * fails after it; a failure in here undoes itself.
 */
export async function changeVoices(projectDir: string, change: VoiceChange, log: (message: string) => void, signal: AbortSignal): Promise<() => Promise<void>> {
  const lines = voiceLines(projectDir).filter((l) => change.voices[l.voice]);
  const files = [...lines.map((l) => l.file), "audio_meta.json", "caption_groups.json", "compositions/captions.html", ".media/free-media.jsonl"].filter((f) => fs.existsSync(path.join(projectDir, f)));
  const before = new Map(await Promise.all(files.map(async (f) => [f, await fsp.readFile(path.join(projectDir, f))] as const)));
  const restore = async () => {
    for (const [file, bytes] of before) await fsp.writeFile(path.join(projectDir, file), bytes);
  };
  const words = () => new Map((readJson(path.join(projectDir, "audio_meta.json")) as Meta | null)?.voices?.map((v) => [v.path, v.words ?? []]) ?? []);
  const old = words();
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-voices-"));
  try {
    const plan = path.join(dir, "plan.json");
    await fsp.writeFile(plan, JSON.stringify({ lively: change.lively, lines: lines.map((l) => ({ file: l.file, text: l.text, voice: change.voices[l.voice] })) }));
    log(`Reading ${lines.length} ${lines.length === 1 ? "line" : "lines"} again`);
    await read(plan, projectDir, log, signal);
    const now = words();
    await retimeCaptions(
      projectDir,
      lines.flatMap((l) => {
        const [was, is] = [old.get(l.file) ?? [], now.get(l.file) ?? []];
        return Number.isFinite(l.start) && was.length === is.length ? [{ start: l.start, was, is }] : [];
      }),
    );
    return restore;
  } catch (err) {
    await restore();
    if (signal.aborted) throw err;
    throw new Error(`The voice could not be changed, so the video is as it was. ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

function read(plan: string, cwd: string, log: (message: string) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [HELPER, "revoice", "--plan", plan], { cwd, env: childEnv(), signal });
    let said = "";
    let wrong = "";
    child.stdout.on("data", (d: Buffer) => {
      said += d;
      const done = said.split("\n");
      said = done.pop()!;
      for (const line of done) {
        const [, n, of] = /^recorded (\d+) of (\d+)$/.exec(line) ?? [];
        // Every fifth, so a long video does not fill its log.
        if (!n) log(line.charAt(0).toUpperCase() + line.slice(1));
        else if (Number(n) % 5 === 0 || n === of) log(`Recorded ${n} of ${of} lines`);
      }
    });
    child.stderr.on("data", (d: Buffer) => (wrong += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(wrong.trim().split("\n").pop()?.replace(/^free-media: /, "") || "The recording stopped."))));
  });
}
