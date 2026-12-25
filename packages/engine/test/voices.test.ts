import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import { EDGE_VOICES, KOKORO_VOICES, voiceFor, voiceLanguage } from "../src/providers";
import { sampleLine, voiceSample } from "../src/voices";

const shipped = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../assets/voices");

describe("voice samples", () => {
  it("ship for every on-device voice", async () => {
    for (const { id } of KOKORO_VOICES) {
      expect(path.basename(await voiceSample(id))).toBe(`${id}.mp3`);
      expect(fs.statSync(path.join(shipped, `${id}.mp3`)).size).toBeGreaterThan(10_000);
    }
  });

  it("speak each online voice's own language", () => {
    for (const { id } of EDGE_VOICES) {
      expect(/[\u0900-\u097f]/.test(sampleLine(id))).toBe(/^(ne|hi)/.test(id));
      expect(sampleLine(id)).not.toMatch(/Neural/);
    }
  });

  it("are for voices the studio offers, never a path", async () => {
    await expect(voiceSample("../../.env")).rejects.toThrow(/Unknown voice/);
  });
});

describe("a voice for a language", () => {
  it("prefers one on this computer, and says when there is none", () => {
    expect(voiceFor("en")).toEqual({ voice: "kokoro", voiceId: "af_heart" });
    expect(voiceFor("ne-NP")).toEqual({ voice: "edge", voiceId: "ne-NP-HemkalaNeural" });
    expect(voiceFor("de")).toBeNull();
  });

  it("knows what each voice speaks", () => {
    expect(["bm_george", "zf_xiaobei", "hi-IN-SwaraNeural"].map(voiceLanguage)).toEqual(["en", "zh", "hi"]);
  });
});
