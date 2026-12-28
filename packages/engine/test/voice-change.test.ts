import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import { readCaptions, retimeCaptions } from "../src/captions";
import { ROOT } from "../src/config";
import { createJob, parseSpec } from "../src/create";
import { resolveProviders } from "../src/providers";
import { updateJob } from "../src/store";
import { changeVoices, createVoiceChange, voiceLines, voicesOf } from "../src/voice-change";
// @ts-expect-error - a plain script, outside the packages.
import { sentenceTimes, withoutMarks } from "../../../scripts/lib/marks.mjs";

const REPO = path.resolve(__dirname, "../../..");
const HELPER = path.join(REPO, "scripts", "free-media.mjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "filmwright-voice-change-"));
afterAll(() => {
  fs.rmSync(ROOT, { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
});

const word = (text: string, start: number, end: number) => ({ text, start, end });

describe("marks in a line", () => {
  it.each([
    ["This is *not* it.[0.4] Or is it?", "This is not it. Or is it?"],
    ["*Never* again, [1] he said.", "Never again, he said."],
    ["Take list[0] and 2 * 3 * 4.", "Take list[0] and 2 * 3 * 4."],
  ])("%s", (said, shown) => expect(withoutMarks(said)).toBe(shown));

  it("finds each sentence in the timed words", () => {
    const words = [word("Why?", 0, 0.4), word("The", 1, 1.2), word("sky.”", 1.2, 1.9), word("And", 2.5, 2.8)];
    expect(sentenceTimes(words)).toEqual([[0, 0.4], [1, 1.9], [2.5, 2.8]]);
  });
});

describe("the delivery", () => {
  it("is lively unless someone asked for natural", () => {
    expect(resolveProviders({ voice: "kokoro" })).not.toHaveProperty("delivery");
    expect(resolveProviders({ voice: "kokoro", delivery: "natural" }).delivery).toBe("natural");
    expect(resolveProviders({ voice: "edge", delivery: "natural" })).not.toHaveProperty("delivery");
    const spec = (delivery: string) => parseSpec({ prompt: "x", providers: { voice: "kokoro", delivery } });
    expect(spec("lively").providers).not.toHaveProperty("delivery");
    expect(spec("natural").providers!.delivery).toBe("natural");
  });
});

describe("captions of a line that was read again", () => {
  it("follow its words, keep what they cannot find, and never overlap", async () => {
    const dir = fs.mkdtempSync(path.join(tmp, "captions-"));
    fs.mkdirSync(path.join(dir, "compositions"));
    const cue = (n: number, start: number, end: number, words: ReturnType<typeof word>[]) => ({
      id: `caption-group-${n}`, start, end, text: words.map((w) => w.text).join(" "),
      words: words.map((w, i) => ({ id: `caption-word-${n}-${i}`, ...w })),
    });
    const cues = [
      cue(0, 10, 11.2, [word("The", 10, 10.2), word("sky", 10.2, 11)]),
      cue(1, 11.2, 12.5, [word("is", 11.2, 11.4), word("blue.", 11.4, 12.2)]),
      cue(2, 30, 31, [word("the", 30, 31)]),
    ];
    fs.writeFileSync(path.join(dir, "compositions/captions.html"), `<script>var GROUPS = ${JSON.stringify(cues)}; go();</script>`);
    const was = [word("The", 0, 0.2), word("sky", 0.2, 1), word("is", 1.2, 1.4), word("blue.", 1.4, 2.2)];
    const is = [word("The", 0.1, 0.4), word("sky", 0.4, 1.1), word("is", 1.15, 1.5), word("blue.", 1.5, 2)];
    expect(await retimeCaptions(dir, [{ start: 10, was, is }])).toBe(4);
    const [a, b, c] = readCaptions(dir)!;
    expect(a!.words.map((w) => [w.start, w.end])).toEqual([[10.1, 10.4], [10.4, 11.1]]);
    expect([a!.start, a!.end]).toEqual([10.1, 11.15]);
    expect([b!.start, b!.end]).toEqual([11.15, 12.3]);
    expect(c).toEqual(cues[2]);
    expect(fs.readFileSync(path.join(dir, "compositions/captions.html"), "utf8")).toContain("; go();</script>");
  });
});

/** A finished video with two lines by one voice and one by another. */
async function finished(over: { ledger?: boolean; language?: string; workflow?: string } = {}) {
  const job = await createJob(parseSpec({ prompt: "Why the sky is blue", language: over.language, workflow: over.workflow }));
  const dir = path.join(ROOT, job.projectDir);
  fs.mkdirSync(path.join(dir, "assets/voice"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".media"), { recursive: true });
  const voices = ["am_liam", "am_liam", "af_heart"];
  for (const i of [1, 2, 3]) fs.writeFileSync(path.join(dir, `assets/voice/0${i}.wav`), "sound");
  fs.writeFileSync(
    path.join(dir, "index.html"),
    `<!-- <audio id="old" src="assets/voice/00.wav"> -->` +
      [1, 2, 3].map((i) => `<audio id="v${i}"\n src="assets/voice/0${i}.wav" data-start="${i * 10}" data-duration="5"></audio>`).join("") +
      `<audio id="m" src="assets/bgm/track.mp3"></audio>`,
  );
  if (over.ledger !== false) {
    const row = (i: number, text: string) => JSON.stringify({ file: `assets/voice/0${i}.wav`, voice: voices[i - 1], text });
    fs.writeFileSync(path.join(dir, ".media/free-media.jsonl"), [row(1, "An older try."), row(1, "One."), row(2, "Two."), row(3, "Three."), '{"file": "cut'].join("\n"));
  }
  return (await updateJob(job.id, (j) => {
    j.status = "succeeded";
    j.videoPath = `${j.projectDir}/renders/v1.mp4`;
  }))!;
}

describe("another voice for a finished video", () => {
  it("knows its lines, what each says now, and who says it", async () => {
    const job = await finished();
    expect(voiceLines(path.join(ROOT, job.projectDir))).toEqual([
      { file: "assets/voice/01.wav", voice: "am_liam", text: "One.", start: 10 },
      { file: "assets/voice/02.wav", voice: "am_liam", text: "Two.", start: 20 },
      { file: "assets/voice/03.wav", voice: "af_heart", text: "Three.", start: 30 },
    ]);
    expect(await voicesOf(job)).toEqual({ voices: [{ id: "am_liam", lines: 2 }, { id: "af_heart", lines: 1 }] });
  });

  it.each([
    [{ ledger: false }, /words of this voiceover were not kept/],
    [{ language: "hi" }, /Only English/],
    [{ workflow: "character-story" }, /mouths were drawn/],
  ])("says why it cannot: %o", async (over, why) => {
    const job = await finished(over);
    expect((await voicesOf(job)).why).toMatch(why);
    await expect(createVoiceChange(job, { voices: { am_liam: "am_michael" } })).rejects.toThrow(why);
  });

  it("queues a free render that reads them again, and later runs keep the voice", async () => {
    const job = await finished();
    const next = await createVoiceChange(job, { voices: { am_liam: "am_michael" }, lively: false });
    expect(next).toMatchObject({
      kind: "render", version: 2, revisionOf: job.id, renderReason: "Voice changed to Michael",
      revoice: { voices: { am_liam: "am_michael" }, lively: false },
      spec: { providers: { voice: "kokoro", voiceId: "am_michael", delivery: "natural" } },
    });
  });

  it.each([[{}, /Choose a voice/], [{ bm_lewis: "am_michael" }, /no voice/], [{ am_liam: "hf_alpha" }, /English voices/], [{ am_liam: "../x" }, /English voices/]])(
    "refuses %o",
    async (voices, why) => {
      await expect(createVoiceChange(await finished(), { voices })).rejects.toThrow(why);
    },
  );
});

describe("a recording that fails", () => {
  it("leaves every file as it was", async () => {
    const dir = path.join(ROOT, (await finished()).projectDir);
    fs.symlinkSync(path.join(REPO, "scripts"), path.join(ROOT, "scripts"));
    fs.writeFileSync(path.join(dir, "audio_meta.json"), "{}");
    for (const i of [1, 2]) execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=200:d=1", path.join(dir, `assets/voice/0${i}.wav`)]);
    const line = fs.readFileSync(path.join(dir, "assets/voice/01.wav"));
    // A stand-in for the voice model that spoils a line and a file before it stops.
    const python = path.join(tmp, "python");
    const ran = path.join(tmp, "ran");
    fs.writeFileSync(python, `#!/bin/sh\ntouch "${ran}"\necho spoiled > "${dir}/assets/voice/01.wav"\necho spoiled > "${dir}/audio_meta.json"\necho broken >&2\nexit 1\n`, { mode: 0o755 });
    vi.stubEnv("HYPERFRAMES_PYTHON", python);
    try {
      const change = changeVoices(dir, { voices: { am_liam: "am_michael" }, lively: true }, () => {}, new AbortController().signal);
      await expect(change).rejects.toThrow(/so the video is as it was/);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(fs.existsSync(ran)).toBe(true);
    expect(fs.readFileSync(path.join(dir, "assets/voice/01.wav")).equals(line)).toBe(true);
    expect(fs.readFileSync(path.join(dir, "audio_meta.json"), "utf8")).toBe("{}");
  }, 30_000);
});

// The voice model is a 350 MB download, so this only runs where someone has set it up.
const python = path.join(os.homedir(), ".venvs/kokoro/bin/python");
const ready =
  fs.existsSync(path.join(os.homedir(), ".cache/hyperframes/tts/models/kokoro-v1.0.onnx")) &&
  (() => {
    try {
      execFileSync(python, ["-c", "import kokoro_onnx, soundfile, onnx"], { stdio: "ignore", timeout: 30_000 });
      return true;
    } catch {
      return false;
    }
  })();

describe.skipIf(!ready)("reading a line with the real voice", () => {
  const seconds = (file: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }));
  /** When speech starts again after a silence. */
  const speech = (file: string) => {
    const said = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "$0" -af silencedetect=n=-38dB:d=0.25 -f null - 2>&1`, file], { encoding: "utf8" });
    return [...said.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  };
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(tmp, "real-"));
    fs.mkdirSync(path.join(dir, "assets/voice"), { recursive: true });
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=200:d=6", "-ar", "24000", path.join(dir, "assets/voice/01.wav")]);
  });

  it("puts every sentence where the old one was, in a file as long as the old one", () => {
    fs.writeFileSync(
      path.join(dir, "audio_meta.json"),
      JSON.stringify({ voices: [{ path: "assets/voice/01.wav", words: [word("Why?", 0.1, 0.6), word("The", 2, 2.1), word("sky", 2.1, 2.5), word("is", 2.5, 2.7), word("blue.", 2.7, 3.1), word("Look", 4.5, 4.9), word("up.", 4.9, 5.3)] }] }),
    );
    fs.writeFileSync(path.join(dir, "plan.json"), JSON.stringify({ lively: true, lines: [{ file: "assets/voice/01.wav", voice: "am_michael", text: "Why? The *sky* is blue. Look up." }] }));
    execFileSync(process.execPath, [HELPER, "revoice", "--plan", "plan.json"], { cwd: dir, timeout: 100_000 });
    const file = path.join(dir, "assets/voice/01.wav");
    expect(seconds(file)).toBeCloseTo(6, 2);
    for (const start of [2, 4.5]) expect(Math.min(...speech(file).map((t) => Math.abs(t - start)))).toBeLessThan(0.15);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "audio_meta.json"), "utf8")) as { voices: { voice: string; words: { text: string }[] }[] };
    expect(meta.voices[0]!.voice).toBe("am_michael");
    expect(meta.voices[0]!.words.map((w) => w.text).join(" ")).toBe("Why? The sky is blue. Look up.");
  }, 120_000);
});
