import { WORKFLOWS } from "@filmwright/engine/types";
import { expect, it } from "vitest";
import { IDEAS, blank } from "../lib/ideas";

it("points at the blanks of an example until they are filled in", () => {
  const quiz = IDEAS.find((i) => i.workflow === "quiz")!;
  expect(blank(quiz.prompt)).toBe("[subject]");
  expect(blank("About physics: [your question]")).toBe("[your question]");
});

it("leaves alone brackets that are not ours", () => {
  expect(blank("Open on [music swells], then cut.")).toBeNull();
});

it("offers only kinds of video that exist", () => {
  for (const idea of IDEAS) expect(WORKFLOWS).toContain(idea.workflow);
});
