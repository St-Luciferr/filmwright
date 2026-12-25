import { expect, it } from "vitest";
import { titleFrom } from "../src/title";
import { titleOf } from "../src/types";

it("takes the title a script gives itself", () => {
  expect(titleFrom("# SCRIPT: Question 7\n", "15-second-anime")).toBe("Question 7");
  expect(titleFrom('---\na: b\n---\n# SCRIPT — Neo, Part 6: "The Revision Plan"', "home-x-6")).toBe('Neo, Part 6: "The Revision Plan"');
  expect(titleFrom("# SCRIPT — short-engaging-tiktok-reels (Two weeks left)", "short-engaging-tiktok-reels")).toBe("Two weeks left");
  expect(titleFrom("# Test yourself, don't just re-read", "cut-these-two")).toBe("Test yourself, don't just re-read");
});

it("has none when the heading only repeats the project's name", () => {
  expect(titleFrom("# SCRIPT — mcq-trap-hook-90", "mcq-trap-hook-90")).toBeNull();
  expect(titleFrom("# SCRIPT\n", "a-b")).toBeNull();
  expect(titleFrom("no heading", "a-b")).toBeNull();
});

it("shows a readable name either way", () => {
  expect(titleOf({ slug: "cut-these-two-clips" })).toBe("Cut these two clips");
  expect(titleOf({ slug: "x", title: "Question 7" })).toBe("Question 7");
});
