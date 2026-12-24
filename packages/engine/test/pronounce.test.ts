import { describe, expect, it } from "vitest";
// @ts-expect-error — plain JS module without types
import { pronounce } from "../../../scripts/lib/pronounce.mjs";

const rows = [
  { write: "MECEE", say: "M E C E E" },
  { write: "MECEE-BL", say: "M E C E E, B L" },
  { write: "E", say: "never" },
  { write: "nepsor.com", say: "nepsor dot com" },
];

describe("pronounce", () => {
  it("replaces whole terms, longest first, in any case", () => {
    expect(pronounce("Ready for mecee-bl? MECEE, at nepsor.com.", rows)).toBe(
      "Ready for M E C E E, B L? M E C E E, at nepsor dot com.",
    );
  });
  it("leaves longer words, and lines with none of them, alone", () => {
    expect(pronounce("MECEEs nepsorXcom", rows)).toBe("MECEEs nepsorXcom");
    expect(pronounce("same", [])).toBe("same");
  });
  it("does not split inside other scripts", () => {
    expect(pronounce("कखग ख", [{ write: "ख", say: "X" }])).toBe("कखग X");
  });
});
