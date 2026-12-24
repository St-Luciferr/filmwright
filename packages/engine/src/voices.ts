import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { DATA_DIR, ROOT } from "./config";
import { SpecError } from "./create";
import { childEnv } from "./env";
import { EDGE_VOICES, KOKORO_VOICES } from "./providers";

/**
 * A few seconds of each voice, so one can be chosen by ear.
 *
 * The on-device voices ship as files in `assets/voices/`, recorded with the same
 * tool a run uses. Edge voices are an online, opt-in service, so theirs is made
 * the first time it is played and kept in `data/voices/`.
 */
const run = promisify(execFile);
const SHIPPED = path.join(ROOT, "assets", "voices");
const MADE = path.join(DATA_DIR, "voices");

const LINES: Record<string, (name: string) => string> = {
  ne: (n) => `नमस्ते, म ${n} हुँ। तपाईंको कथा म यही आवाजमा सुनाउनेछु।`,
  hi: (n) => `नमस्ते, मैं ${n} हूँ। आपकी कहानी मैं इसी आवाज़ में सुनाऊँगी।`,
  en: (n) => `Hi, I'm ${n}. This is how I would sound telling your story, from the first line to the last.`,
};
const SPELT: Record<string, string> = {
  "ne-NP-HemkalaNeural": "हेमकला",
  "ne-NP-SagarNeural": "सागर",
  "hi-IN-SwaraNeural": "स्वरा",
  "hi-IN-MadhurNeural": "मधुर",
};

/** What a voice says in its sample, in its own language. */
export function sampleLine(id: string): string {
  const name = SPELT[id] ?? /-(\w+)Neural$/.exec(id)?.[1] ?? id;
  const line = (LINES[id.slice(0, 2)] ?? LINES.en!)(name);
  // Hindi verbs agree with the speaker.
  return id === "hi-IN-MadhurNeural" ? line.replace("सुनाऊँगी", "सुनाऊँगा") : line;
}

/** Two people pressing play at once make one recording, not two. */
const making = new Map<string, Promise<string>>();

/** The MP3 of a voice's sample. */
export async function voiceSample(id: string): Promise<string> {
  if (KOKORO_VOICES.some((v) => v.id === id)) return path.join(SHIPPED, `${id}.mp3`);
  if (!EDGE_VOICES.some((v) => v.id === id)) throw new SpecError("Unknown voice.");
  const file = path.join(MADE, `${id}.mp3`);
  if (fs.existsSync(file)) return file;
  let job = making.get(id);
  if (!job) {
    job = record(id, file).finally(() => making.delete(id));
    making.set(id, job);
  }
  return job;
}

async function record(id: string, file: string): Promise<string> {
  // The helper writes its records where it runs, so it runs somewhere disposable.
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "filmwright-voice-"));
  try {
    await run(
      process.execPath,
      [path.join(ROOT, "scripts", "free-media.mjs"), "voice", "--provider", "edge", "--voice", id, "--text", sampleLine(id), "--out", "line.wav"],
      { cwd: dir, env: childEnv(), timeout: 45_000, maxBuffer: 1 << 22 },
    );
    await run("ffmpeg", ["-y", "-v", "error", "-i", "line.wav", "-af", "loudnorm=I=-18:TP=-2", "-ar", "24000", "-ac", "1", "-b:a", "48k", "line.mp3"], { cwd: dir, env: childEnv() });
    await fsp.mkdir(MADE, { recursive: true });
    await fsp.copyFile(path.join(dir, "line.mp3"), `${file}.part`);
    await fsp.rename(`${file}.part`, file);
    return file;
  } catch (err) {
    const said = String((err as { stderr?: string }).stderr ?? err);
    throw new SpecError(
      /opt-in/.test(said)
        ? "Edge voices are not installed. Run: npm run setup -- --with-edge"
        : "This voice could not be reached. Edge voices are online, so check the connection.",
    );
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}
