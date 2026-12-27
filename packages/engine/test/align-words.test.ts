import { describe, expect, it } from "vitest";
// @ts-expect-error — plain ESM helper with no type declarations
import { alignWords, numberWords, romanized, spoken } from "../../../scripts/lib/align-words.mjs";

type W = { text: string; start: number; end: number };
const heard = (...pairs: [string, number, number][]): W[] =>
  pairs.map(([text, start, end]) => ({ text, start, end }));
const words = (r: W[]) => r.map((w) => w.text).join(" ");

describe("spoken form", () => {
  it("says numbers, URLs and symbols the way TTS reads them", () => {
    expect(numberWords(35000)).toBe("thirtyfivethousand");
    expect(numberWords(2026)).toBe("twothousandtwentysix");
    expect(spoken("35,000")).toBe("thirtyfivethousand");
    expect(spoken("entrance.nepsor.com")).toBe("entrancedotnepsordotcom");
    expect(spoken("90%")).toBe("ninetypercent");
  });
});

describe("Hindi in Latin letters", () => {
  it("is close to how the speech model writes it, and leaves other text alone", () => {
    expect(["नमस्ते", "कहानी", "आवाज़", "मैं", "फ़िल्म"].map(romanized)).toEqual(["namaste", "kahani", "avaz", "main", "film"]);
    // The dotted letters exist as one character too.
    expect(romanized("आवा\u095b")).toBe("avaz");
    expect(romanized("café")).toBe("café");
  });
});

describe("alignWords", () => {
  it("times a Hindi script by a transcript in Latin letters", () => {
    // What was heard of hf_alpha's line, verbatim: seven words for eight.
    const out = alignWords("नमस्ते, आपकी कहानी मैं इसी आवाज़ में सुनाऊँगी।", heard(
      ["Namaste", 0, 0.64], ["Apki", 0.72, 1.12], ["kahani", 1.28, 1.68], ["me", 1.76, 2],
      ["isi", 2.16, 2.56], ["avazme", 2.56, 3.2], ["sungi.", 3.28, 3.92],
    ));
    const at = (text: string) => out.find((w: W) => w.text === text)!.start;
    expect(["आपकी", "कहानी", "मैं", "इसी", "आवाज़", "सुनाऊँगी।"].map(at)).toEqual([0.72, 1.28, 1.76, 2.16, 2.56, 3.28]);
  });

  // The transcript of line 3 of the 15 Oct run, verbatim.
  const line3 = heard(
    ["On", 0, 0.16], ["Nepser,", 0.16, 0.8], ["sit", 0.8, 0.88], ["full", 1.04, 1.36],
    ["M", 1.36, 1.52], ["E", 1.52, 1.6], ["C", 1.68, 1.76], ["E", 1.84, 1.92],
    ["B", 2.16, 2.24], ["L", 2.32, 2.56], ["mock", 2.56, 2.88], ["papers,", 2.88, 3.52],
    ["timed", 3.52, 3.92], ["and", 4, 4.16], ["marked", 4.16, 4.56], ["like", 4.56, 4.72],
    ["the", 4.72, 4.88], ["real", 4.88, 5.04], ["exam.", 5.12, 5.6],
  );

  it("keeps the script's words and the transcript's timings", () => {
    const out = alignWords("On Nepsor, sit full MECEE-BL mock papers — timed and marked like the real exam.", line3);
    expect(words(out)).toBe("On Nepsor, sit full MECEE-BL mock papers — timed and marked like the real exam.");
    const acronym = out.find((w: W) => w.text === "MECEE-BL")!;
    expect([acronym.start, acronym.end]).toEqual([1.36, 2.56]);
    expect(out.find((w: W) => w.text === "full")!.end).toBe(1.36);
  });

  it("spans a number and a URL said as several words", () => {
    const out = alignWords(
      "Over 35,000 questions at entrance.nepsor.com",
      heard(["Over", 0, 0.3], ["thirty", 0.3, 0.6], ["five", 0.6, 0.8], ["thousand", 0.8, 1.2],
        ["questions", 1.2, 1.7], ["at", 1.7, 1.8], ["entrance", 1.8, 2.2], ["dot", 2.2, 2.3],
        ["nepser", 2.3, 2.7], ["dot", 2.7, 2.8], ["com.", 2.8, 3.1]),
    );
    expect(out.map((w: W) => [w.text, w.start, w.end])).toEqual([
      ["Over", 0, 0.3], ["35,000", 0.3, 1.2], ["questions", 1.2, 1.7], ["at", 1.7, 1.8],
      ["entrance.nepsor.com", 1.8, 3.1],
    ]);
  });

  it("gives a word the transcript missed a share of its neighbour's time", () => {
    const out = alignWords("Make every day count", heard(["Make", 0, 0.4], ["day", 0.5, 0.9], ["count", 0.9, 1.3]));
    expect(words(out)).toBe("Make every day count");
    const every = out[1];
    expect(every.start).toBeGreaterThanOrEqual(0);
    expect(every.end).toBeLessThanOrEqual(0.5);
    expect(out[2]).toEqual({ text: "day", start: 0.5, end: 0.9 });
  });

  it("returns nothing without a transcript", () => {
    expect(alignWords("hello", [])).toEqual([]);
  });
});
