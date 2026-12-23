import { describe, expect, it } from "vitest";
import { statedSeconds } from "@/lib/brief";

describe("statedSeconds", () => {
  it.each([
    ["- Duration: 30 seconds.", 30],
    ["**Duration:** 45s", 45],
    ["make a 20-second reel about tea", 20],
    ["length of 60 secs", 60],
  ])("reads %j", (prompt, n) => expect(statedSeconds(prompt)).toBe(n));

  it.each([
    "SCENE 1 (0–7 seconds)",
    "a promo for our app",
    "Duration: 900 seconds",
  ])("finds nothing in %j", (prompt) => expect(statedSeconds(prompt)).toBeUndefined());

  it("follows a raised length limit", () => expect(statedSeconds("Duration: 900 seconds", 1200)).toBe(900));
});
